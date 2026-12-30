import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { redis } from '../../lib/redis.js';
import { resolveMediaForProvider } from '../../lib/media-resolver.js';
import { normalizeBrPhone } from '../../lib/phone-utils.js';
import { getProvider } from '../../providers/provider.factory.js';
import { groupOpsQueue } from '../../queues/queues.js';
import { refreshRedirectCache } from '../redirector/redirector.service.js';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const autoProvisionConfigSchema = z.object({
  enabled: z.boolean().default(true),
  bufferThresholdPct: z.number().int().min(50).max(99).default(80),
  maxAutoGroups: z.number().int().min(1).max(200).default(50),
  groupNamePrefix: z.string().trim().max(80).optional(),
  announceOnlyAdmins: z.boolean().default(true),
  /**
   * Explicit opt-in ONLY: MUST default to [] so chips from other projects
   * are NEVER silently added to a campaign's groups.
   */
  backupInstanceIds: z.array(z.string().uuid()).max(20).default([]),
  /** Extra human/team admin WhatsApp numbers explicitly selected for this campaign */
  adminPhones: z.array(z.string().max(32)).max(30).default([]),
  /** Optional campaign (same project) to invite buyers into after purchase_approved */
  postPurchaseInviteCampaignId: z.string().uuid().nullable().optional(),
  /** Optional custom invite text when sending buyer to the students/VIP group */
  postPurchaseInviteText: z.string().max(1200).nullable().optional(),
  /** Optional folder name for organizing campaigns in /campaigns hub (mirrors /funnels) */
  folder: z.string().trim().max(60).optional(),
});

export type AutoProvisionConfig = z.infer<typeof autoProvisionConfigSchema>;

export interface GroupCapacitySnapshot {
  memberCount: number;
  clickCount: number;
  isFull: boolean;
}

export function parseAutoProvisionConfig(raw: unknown): AutoProvisionConfig {
  const parsed = autoProvisionConfigSchema.safeParse(raw);
  if (parsed.success) {
    return {
      ...parsed.data,
      backupInstanceIds: Array.from(new Set(parsed.data.backupInstanceIds)),
      adminPhones: Array.from(
        new Set(
          parsed.data.adminPhones
            .map((p) => normalizeBrPhone(p))
            .filter((p) => p.length >= 10),
        ),
      ),
    };
  }
  return {
    enabled: true,
    bufferThresholdPct: 80,
    maxAutoGroups: 50,
    announceOnlyAdmins: true,
    backupInstanceIds: [],
    adminPhones: [],
  };
}

/**
 * Pure decision function for proactive auto-scaling:
 * Triggers when no available group remains (emergency) OR when only 1 available
 * group remains and it crossed the configured fill buffer (default 80%) on
 * either members OR clicks.
 */
export function shouldTriggerAutoProvision(
  groups: GroupCapacitySnapshot[],
  maxMembers: number,
  maxClicks: number,
  config: Pick<AutoProvisionConfig, 'enabled' | 'bufferThresholdPct' | 'maxAutoGroups'>,
): boolean {
  if (!config.enabled) return false;
  if (groups.length >= config.maxAutoGroups) return false;

  const safeMaxMembers = Math.max(1, maxMembers);
  const safeMaxClicks = Math.max(1, maxClicks);
  const threshold = Math.min(0.99, Math.max(0.5, config.bufferThresholdPct / 100));

  const available = groups.filter(
    (g) => !g.isFull && g.memberCount < safeMaxMembers && g.clickCount < safeMaxClicks,
  );

  // Emergency: every existing group is full (or none exist yet)
  if (available.length === 0) return true;

  // Healthy buffer: 2 or more open groups already exist in the queue
  if (available.length >= 2) return false;

  // Exactly 1 open group left — trigger proactive creation once it reaches threshold
  const last = available[0];
  return last.memberCount / safeMaxMembers >= threshold || last.clickCount / safeMaxClicks >= threshold;
}

export function autoProvisionLockKey(campaignId: string): string {
  return `auto_provision_lock:${campaignId}`;
}

export async function isAutoProvisionInProgress(campaignId: string): Promise<boolean> {
  try {
    const val = await redis.get(autoProvisionLockKey(campaignId));
    return Boolean(val);
  } catch {
    return false;
  }
}

export interface CampaignInstanceRecord {
  id: string;
  name: string;
  provider: 'uazapi' | 'meta_cloud' | 'evolution';
  status: string;
  apiToken: string;
  phoneNumber: string | null;
}

/**
 * Loads ONLY the backup instances explicitly selected by the user for this campaign,
 * optionally scoped to a projectId so chips never cross clients (NO-04).
 */
export async function loadExplicitBackupInstances(
  backupInstanceIds: string[],
  excludeInstanceId?: string,
  projectId?: string | null,
): Promise<CampaignInstanceRecord[]> {
  const ids = Array.from(new Set(backupInstanceIds)).filter((id) => id && id !== excludeInstanceId);
  if (ids.length === 0) return [];
  const rows = await prisma.instance.findMany({
    where: {
      id: { in: ids },
      ...(projectId ? { projectId } : {}),
    },
    select: {
      id: true,
      name: true,
      provider: true,
      status: true,
      apiToken: true,
      phoneNumber: true,
    },
  });
  return rows as CampaignInstanceRecord[];
}

/**
 * Returns the primary instance if connected; otherwise fails over ONLY to a
 * connected backup instance explicitly selected in `autoProvisionConfig.backupInstanceIds`.
 */
export async function resolveExecutionInstance(campaign: {
  projectId?: string | null;
  instance: CampaignInstanceRecord;
  autoProvisionConfig?: unknown;
}): Promise<{ instance: CampaignInstanceRecord; isFailover: boolean; backupInstances: CampaignInstanceRecord[] }> {
  const config = parseAutoProvisionConfig(campaign.autoProvisionConfig);
  const backupInstances = await loadExplicitBackupInstances(
    config.backupInstanceIds,
    campaign.instance.id,
    campaign.projectId,
  );

  if (campaign.instance.status === 'connected') {
    return { instance: campaign.instance, isFailover: false, backupInstances };
  }

  const connectedBackup = backupInstances.find((b) => b.status === 'connected');
  if (connectedBackup) {
    return { instance: connectedBackup, isFailover: true, backupInstances };
  }

  return { instance: campaign.instance, isFailover: false, backupInstances };
}

/**
 * Collects deduplicated normalized BR phones for ALL admins explicitly configured
 * on this campaign (selected backup chip phones + extra admin phones), excluding
 * the group creator's own phone since the creator is already owner/admin.
 */
export function resolveGroupAdminPhones(params: {
  primaryInstancePhone?: string | null;
  backupInstances: Array<{ phoneNumber?: string | null }>;
  explicitAdminPhones: string[];
  creatorPhone?: string | null;
}): string[] {
  const creatorNorm = params.creatorPhone ? normalizeBrPhone(params.creatorPhone) : '';
  const all = new Set<string>();

  if (params.primaryInstancePhone) {
    const p = normalizeBrPhone(params.primaryInstancePhone);
    if (p.length >= 10) all.add(p);
  }
  for (const bi of params.backupInstances) {
    if (bi.phoneNumber) {
      const p = normalizeBrPhone(bi.phoneNumber);
      if (p.length >= 10) all.add(p);
    }
  }
  for (const raw of params.explicitAdminPhones) {
    const p = normalizeBrPhone(raw);
    if (p.length >= 10) all.add(p);
  }

  if (creatorNorm) {
    all.delete(creatorNorm);
  }
  return Array.from(all);
}

/**
 * Returns every normalized phone that belongs to this campaign's team/admin pool
 * (primary chip + explicitly selected backup chips + explicit adminPhones).
 */
export async function collectAllCampaignAdminPhones(campaign: {
  projectId?: string | null;
  instance: { id: string; phoneNumber?: string | null } | null;
  autoProvisionConfig?: unknown;
}): Promise<string[]> {
  const config = parseAutoProvisionConfig(campaign.autoProvisionConfig);
  const backups = await loadExplicitBackupInstances(
    config.backupInstanceIds,
    campaign.instance?.id || '',
    campaign.projectId,
  );
  const set = new Set<string>();

  if (campaign.instance?.phoneNumber) {
    const p = normalizeBrPhone(campaign.instance.phoneNumber);
    if (p.length >= 10) set.add(p);
  }
  for (const b of backups) {
    if (b.phoneNumber) {
      const p = normalizeBrPhone(b.phoneNumber);
      if (p.length >= 10) set.add(p);
    }
  }
  for (const p of config.adminPhones) {
    if (p.length >= 10) set.add(p);
  }
  return Array.from(set);
}

/**
 * Enqueues proactive creation of the next numbered group under a distributed Redis lock
 * so traffic spikes (e.g. 500 concurrent clicks at 80%) create at most ONE backup group.
 */
export async function requestAutoProvisionIfNeeded(
  campaignId: string,
  reason: 'click' | 'member_join' | 'initial',
): Promise<boolean> {
  try {
    const campaign = await prisma.campaign.findUnique({
      where: { id: campaignId },
      select: {
        id: true,
        status: true,
        maxMembersPerGroup: true,
        maxClicksPerGroup: true,
        autoProvisionConfig: true,
        groups: {
          select: { memberCount: true, clickCount: true, isFull: true, sortOrder: true },
        },
      },
    });
    if (!campaign || campaign.status === 'finished') return false;

    const config = parseAutoProvisionConfig(campaign.autoProvisionConfig);
    if (!config.enabled) return false;

    if (reason !== 'initial') {
      const needed = shouldTriggerAutoProvision(
        campaign.groups,
        campaign.maxMembersPerGroup,
        campaign.maxClicksPerGroup,
        config,
      );
      if (!needed) return false;
    } else if (campaign.groups.length > 0) {
      return false;
    }

    const lockKey = autoProvisionLockKey(campaignId);
    const locked = await redis.set(lockKey, reason, 'EX', 45, 'NX');
    if (!locked) return false;

    const nextOrder = campaign.groups.reduce((m, g) => Math.max(m, g.sortOrder), 0) + 1;
    await groupOpsQueue.add(
      'auto-create-next-group',
      { campaignId, reason },
      { jobId: `auto_prov_${campaignId}_${nextOrder}` },
    );
    return true;
  } catch (err) {
    console.error(`[AutoProvision] Failed enqueue for campaign ${campaignId}:`, err);
    return false;
  }
}

/**
 * Creates a single campaign group using the primary connected instance (or fails over
 * to an explicitly selected backup admin chip), adds all explicitly selected backup
 * admin chips and team admin phones, promotes them to Group Admin, applies description,
 * photo and announce setting, persists the group, and refreshes redirect cache.
 */
export async function provisionSingleCampaignGroup(params: {
  campaignId: string;
  groupName?: string;
  sortOrder?: number;
  description?: string | null;
  photoUrl?: string | null;
  announceOnlyAdmins?: boolean;
  extraParticipants?: string[];
  resolvedPhotoSource?: string | null;
}): Promise<{ groupId: string; groupJid: string; name: string; inviteUrl: string; usedInstanceName: string } | null> {
  const campaign = await prisma.campaign.findUnique({
    where: { id: params.campaignId },
    include: {
      instance: {
        select: {
          id: true,
          name: true,
          provider: true,
          status: true,
          apiToken: true,
          phoneNumber: true,
        },
      },
      redirectLinks: true,
      groups: { select: { sortOrder: true } },
    },
  });
  if (!campaign || !campaign.instance) return null;

  const config = parseAutoProvisionConfig(campaign.autoProvisionConfig);
  const { instance: chosenInstance, backupInstances } = await resolveExecutionInstance({
    projectId: campaign.projectId,
    instance: campaign.instance as CampaignInstanceRecord,
    autoProvisionConfig: config,
  });

  // Build ordered candidate list: chosen instance first, then other connected explicitly selected backups
  const candidates: CampaignInstanceRecord[] = [
    chosenInstance,
    ...[campaign.instance as CampaignInstanceRecord, ...backupInstances].filter(
      (i) => i.id !== chosenInstance.id && i.status === 'connected',
    ),
  ];

  const nextSortOrder =
    params.sortOrder ?? campaign.groups.reduce((m, g) => Math.max(m, g.sortOrder), 0) + 1;
  const padded = String(nextSortOrder).padStart(2, '0');
  const prefix = (config.groupNamePrefix || campaign.name).trim();
  const groupName = params.groupName || `${prefix} #${padded}`;
  const description = params.description ?? campaign.description ?? undefined;
  const announceOnlyAdmins = params.announceOnlyAdmins ?? config.announceOnlyAdmins;
  const resolvedPhotoSource =
    params.resolvedPhotoSource !== undefined
      ? params.resolvedPhotoSource
      : campaign.photoUrl
        ? (await resolveMediaForProvider(campaign.photoUrl).catch(() => null))?.source || null
        : null;

  let lastError: unknown = null;

  for (const execInstance of candidates) {
    const provider = getProvider(execInstance.provider);

    // Self-heal missing phoneNumber from provider (e.g. Evolution v2 connectionState omits owner)
    if (!execInstance.phoneNumber) {
      const liveStatus = await provider.getStatus(execInstance.apiToken).catch(() => null);
      if (liveStatus?.phoneNumber) {
        const cleanLivePhone = normalizeBrPhone(liveStatus.phoneNumber);
        if (cleanLivePhone.length >= 10) {
          execInstance.phoneNumber = cleanLivePhone;
          if (execInstance.id === campaign.instance.id) {
            campaign.instance.phoneNumber = cleanLivePhone;
          }
          await prisma.instance
            .update({ where: { id: execInstance.id }, data: { phoneNumber: cleanLivePhone } })
            .catch(() => {});
        }
      }
    }

    const adminPhones = resolveGroupAdminPhones({
      primaryInstancePhone: campaign.instance.phoneNumber,
      backupInstances,
      explicitAdminPhones: config.adminPhones,
      creatorPhone: execInstance.phoneNumber,
    });

    const extraClean = (params.extraParticipants || [])
      .map((p) => normalizeBrPhone(p))
      .filter((p) => p.length >= 10);
    const initialParticipants = Array.from(new Set([...adminPhones, ...extraClean]));

    // WhatsApp requires >= 1 participant on group creation
    if (initialParticipants.length === 0 && execInstance.phoneNumber) {
      const own = normalizeBrPhone(execInstance.phoneNumber);
      if (own.length >= 10) initialParticipants.push(own);
    }

    if (initialParticipants.length === 0) {
      lastError = new Error(
        'Cadastre ao menos 1 chip reserva ou número de administrador para criar grupos automaticamente.',
      );
      continue;
    }

    try {
      const created = await provider.createGroup(execInstance.apiToken, {
        name: groupName,
        participants: initialParticipants,
      });

      // Allow WhatsApp propagation before promoting admins and applying metadata
      await sleep(1500);

      if (adminPhones.length > 0 && provider.promoteGroupParticipants) {
        await provider
          .promoteGroupParticipants(execInstance.apiToken, created.groupJid, adminPhones)
          .catch((err) => {
            console.warn(`[AutoProvision] Admin promote failed on "${groupName}":`, err);
          });
      }

      if (description) {
        await provider
          .updateGroupDescription(execInstance.apiToken, created.groupJid, description)
          .catch(() => {});
      }

      if (resolvedPhotoSource) {
        await provider
          .updateGroupPhoto(execInstance.apiToken, created.groupJid, resolvedPhotoSource)
          .catch(() => {});
      }

      if (announceOnlyAdmins) {
        await provider
          .setGroupAnnounce(execInstance.apiToken, created.groupJid, true)
          .catch(() => {});
      }

      const inviteUrl =
        created.inviteUrl ||
        (await provider.getGroupInviteLink(execInstance.apiToken, created.groupJid).catch(() => ''));

      const saved = await prisma.whatsappGroup.create({
        data: {
          campaignId: campaign.id,
          groupJid: created.groupJid,
          name: groupName,
          inviteUrl,
          isClosed: announceOnlyAdmins,
          sortOrder: nextSortOrder,
        },
      });

      for (const link of campaign.redirectLinks) {
        await refreshRedirectCache(link.slug);
      }

      return {
        groupId: saved.id,
        groupJid: saved.groupJid,
        name: saved.name,
        inviteUrl: saved.inviteUrl,
        usedInstanceName: execInstance.name,
      };
    } catch (err) {
      lastError = err;
      console.error(
        `[AutoProvision] Failed creating "${groupName}" via "${execInstance.name}", trying backup if available:`,
        err,
      );
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Não foi possível criar o grupo no WhatsApp.');
}
