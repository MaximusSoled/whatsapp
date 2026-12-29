import { prisma } from '../../lib/prisma.js';
import { redis } from '../../lib/redis.js';
import {
  parseAutoProvisionConfig,
  requestAutoProvisionIfNeeded,
  shouldTriggerAutoProvision,
} from '../campaigns/auto-provision.service.js';

export interface CachedGroupSlot {
  id: string;
  inviteUrl: string;
  memberCount: number;
  maxMembers: number;
  clickCount: number;
  maxClicks: number;
  isFull: boolean;
  sortOrder: number;
}

export interface CachedRedirectPayload {
  linkId: string;
  campaignId: string;
  groupDisplayName?: string;
  description?: string | null;
  photoUrl?: string | null;
  fallbackUrl: string | null;
  autoProvisionEnabled?: boolean;
  bufferThresholdPct?: number;
  maxAutoGroups?: number;
  groups: CachedGroupSlot[];
}

export function selectNextAvailableGroup(
  groups: CachedGroupSlot[],
): CachedGroupSlot | null {
  const sorted = [...groups].sort((a, b) => a.sortOrder - b.sortOrder);
  return (
    sorted.find(
      (g) =>
        !g.isFull &&
        g.memberCount < g.maxMembers &&
        g.clickCount < g.maxClicks &&
        Boolean(g.inviteUrl),
    ) || null
  );
}

function clickHashKey(slug: string): string {
  return `redirect_clicks:${slug}`;
}

export async function refreshRedirectCache(slug: string): Promise<CachedRedirectPayload | null> {
  const link = await prisma.redirectLink.findUnique({
    where: { slug },
    include: {
      campaign: {
        include: {
          groups: {
            orderBy: { sortOrder: 'asc' },
          },
        },
      },
    },
  });

  if (!link || !link.active) {
    await redis.del(`redirect:${slug}`, clickHashKey(slug));
    return null;
  }

  const autoCfg = parseAutoProvisionConfig(link.campaign.autoProvisionConfig);
  const rawDisplayName = (autoCfg.groupNamePrefix || link.campaign.name || '').trim();
  const groupDisplayName = rawDisplayName.replace(/\s*#\d+\s*$/i, '').trim() || rawDisplayName;

  const payload: CachedRedirectPayload = {
    linkId: link.id,
    campaignId: link.campaignId,
    groupDisplayName,
    description: link.campaign.description ?? null,
    photoUrl: link.campaign.photoUrl ?? null,
    fallbackUrl: link.fallbackUrl,
    autoProvisionEnabled: autoCfg.enabled,
    bufferThresholdPct: autoCfg.bufferThresholdPct,
    maxAutoGroups: autoCfg.maxAutoGroups,
    groups: link.campaign.groups.map((g) => ({
      id: g.id,
      inviteUrl: g.inviteUrl,
      memberCount: g.memberCount,
      maxMembers: link.campaign.maxMembersPerGroup,
      clickCount: g.clickCount,
      maxClicks: link.campaign.maxClicksPerGroup,
      isFull: g.isFull,
      sortOrder: g.sortOrder,
    })),
  };

  await redis.set(`redirect:${slug}`, JSON.stringify(payload), 'EX', 60);
  return payload;
}

async function loadRedirectPayload(slug: string): Promise<CachedRedirectPayload | null> {
  const cached = await redis.get(`redirect:${slug}`);
  if (cached) {
    try {
      return JSON.parse(cached) as CachedRedirectPayload;
    } catch {
      // fall through to DB refresh
    }
  }
  return refreshRedirectCache(slug);
}

/**
 * Only returns URLs for NON-FULL available groups (plus fallbackUrl) so a
 * 30-day sticky cookie never sends a returning lead into a group that filled up.
 */
export async function getAllowedRedirectUrls(slug: string): Promise<string[]> {
  const payload = await loadRedirectPayload(slug);
  if (!payload) return [];

  const deltas = await redis.hgetall(clickHashKey(slug)).catch(() => ({} as Record<string, string>));
  const urls = payload.groups
    .filter((g) => {
      const effectiveClicks = g.clickCount + Math.max(0, Number(deltas[g.id] || 0));
      return !g.isFull && g.memberCount < g.maxMembers && effectiveClicks < g.maxClicks && Boolean(g.inviteUrl);
    })
    .map((g) => g.inviteUrl);

  if (payload.fallbackUrl) urls.push(payload.fallbackUrl);
  return urls;
}

export interface RedirectResolution {
  targetUrl: string | null;
  campaignId: string | null;
  provisioning: boolean;
  groupDisplayName?: string;
  description?: string | null;
  photoUrl?: string | null;
}

export async function resolveRedirectTarget(slug: string): Promise<RedirectResolution> {
  const payload = await loadRedirectPayload(slug);
  if (!payload) {
    return {
      targetUrl: null,
      campaignId: null,
      provisioning: false,
      groupDisplayName: undefined,
      description: null,
      photoUrl: null,
    };
  }

  // Apply atomic Redis click deltas so concurrent spikes never lose increments
  const deltas = await redis.hgetall(clickHashKey(slug)).catch(() => ({} as Record<string, string>));
  const hydratedGroups = payload.groups.map((g) => ({
    ...g,
    clickCount: g.clickCount + Math.max(0, Number(deltas[g.id] || 0)),
  }));

  const group = selectNextAvailableGroup(hydratedGroups);
  const targetUrl = group?.inviteUrl || payload.fallbackUrl || null;

  if (group) {
    await redis
      .multi()
      .hincrby(clickHashKey(slug), group.id, 1)
      .expire(clickHashKey(slug), 120)
      .exec()
      .catch(() => {});
  }

  // Proactive auto-scale check (80% buffer) — fire-and-forget so 302 redirect stays sub-10ms
  const autoEnabled = payload.autoProvisionEnabled !== false;
  const maxAutoGroups = payload.maxAutoGroups ?? 50;
  const bufferPct = payload.bufferThresholdPct ?? 80;
  const maxMembers = hydratedGroups[0]?.maxMembers ?? 1000;
  const maxClicks = hydratedGroups[0]?.maxClicks ?? 1800;

  const projectedGroups = group
    ? hydratedGroups.map((g) => (g.id === group.id ? { ...g, clickCount: g.clickCount + 1 } : g))
    : hydratedGroups;

  const shouldProvision = shouldTriggerAutoProvision(projectedGroups, maxMembers, maxClicks, {
    enabled: autoEnabled,
    bufferThresholdPct: bufferPct,
    maxAutoGroups,
  });

  if (shouldProvision) {
    void requestAutoProvisionIfNeeded(payload.campaignId, 'click').catch(() => {});
  }

  // Track click in Postgres asynchronously without blocking the 302 redirect
  void (async () => {
    try {
      await prisma.redirectLink.update({
        where: { id: payload.linkId },
        data: { totalClicks: { increment: 1 } },
      });
      if (group) {
        await prisma.whatsappGroup.update({
          where: { id: group.id },
          data: { clickCount: { increment: 1 } },
        });
        await redis.hincrby(clickHashKey(slug), group.id, -1).catch(() => {});
      }
    } catch {
      // Non-critical metric write
    }
  })();

  const provisioning = !targetUrl && autoEnabled && hydratedGroups.length < maxAutoGroups;
  return {
    targetUrl,
    campaignId: payload.campaignId,
    provisioning,
    groupDisplayName: payload.groupDisplayName,
    description: payload.description ?? null,
    photoUrl: payload.photoUrl ?? null,
  };
}
