import 'dotenv/config';
import { Worker } from 'bullmq';
import { prisma } from '../lib/prisma.js';
import { createBullMqConnection, redis } from '../lib/redis.js';
import { getProvider } from '../providers/provider.factory.js';
import { refreshRedirectCache } from '../modules/redirector/redirector.service.js';
import { resolveMediaForProvider } from '../lib/media-resolver.js';
import { renderMessageTemplate } from '../lib/text-utils.js';
import { blastQueue, closeQueues } from './queues.js';
import { formatMenuFallbackText, stepFunnelExecution } from '../modules/funnels/funnel-engine.js';
import { runScheduledAzaMonitor } from '../modules/external/aza-monitor.service.js';
import { processFollowupTasks } from '../modules/external/followup-tasks.service.js';
import { pollAutomationGroupCommands } from '../modules/external/group-command.service.js';
import {
  applyIdentityPatchToGroup,
  formatGroupNameFromTemplate,
} from '../modules/campaigns/group-identity.service.js';

const workerConnections = [
  createBullMqConnection(),
  createBullMqConnection(),
  createBullMqConnection(),
  createBullMqConnection(),
];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const sleepRandom = (minMs: number, maxMs: number) =>
  sleep(Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs);

function getSchedulerDelayRange(speed?: string): [number, number] {
  if (speed === 'safe') return [4000, 6500];
  if (speed === 'fast') return [1000, 1800];
  return [2000, 3500];
}

// 1. Group Operations Worker (Batch Create & Batch Update)
export const groupOpsWorker = new Worker(
  'group-ops',
  async (job) => {
    if (job.name === 'batch-create-groups') {
      const { campaignId, prefix, count, startIndex, description, photoUrl, announceOnlyAdmins, participants } =
        job.data as {
          campaignId: string;
          prefix: string;
          count: number;
          startIndex: number;
          description?: string;
          photoUrl?: string;
          announceOnlyAdmins: boolean;
          participants: string[];
        };

      const campaign = await prisma.campaign.findUnique({
        where: { id: campaignId },
        include: { instance: true, redirectLinks: true },
      });
      if (!campaign) return;
      const provider = getProvider(campaign.instance.provider);
      const resolvedPhoto = photoUrl ? await resolveMediaForProvider(photoUrl).catch(() => null) : null;

      for (let i = 0; i < count; i++) {
        const num = String(startIndex + i).padStart(2, '0');
        const groupName = `${prefix} #${num}`;
        try {
          const created = await provider.createGroup(campaign.instance.apiToken, {
            name: groupName,
            participants,
          });

          if (description) {
            await provider
              .updateGroupDescription(campaign.instance.apiToken, created.groupJid, description)
              .catch(() => {});
          }
          if (resolvedPhoto?.source) {
            await provider
              .updateGroupPhoto(campaign.instance.apiToken, created.groupJid, resolvedPhoto.source)
              .catch(() => {});
          }
          if (announceOnlyAdmins) {
            await provider
              .setGroupAnnounce(campaign.instance.apiToken, created.groupJid, true)
              .catch(() => {});
          }

          const inviteUrl =
            created.inviteUrl ||
            (await provider.getGroupInviteLink(campaign.instance.apiToken, created.groupJid).catch(() => ''));

          await prisma.whatsappGroup.create({
            data: {
              campaignId,
              groupJid: created.groupJid,
              name: groupName,
              inviteUrl,
              isClosed: announceOnlyAdmins,
              sortOrder: startIndex + i,
            },
          });
        } catch (err) {
          console.error(`[GroupOps] Failed creating "${groupName}":`, err);
        }

        // Anti-ban pause between group creations
        if (i < count - 1) {
          await sleepRandom(3000, 5000);
        }
      }

      for (const link of campaign.redirectLinks) {
        await refreshRedirectCache(link.slug);
      }
    }

    if (job.name === 'batch-update-groups') {
      const { campaignId, action, value } = job.data as {
        campaignId: string;
        action: 'open' | 'close' | 'rename' | 'description' | 'photo';
        value?: string;
      };

      const campaign = await prisma.campaign.findUnique({
        where: { id: campaignId },
        include: { instance: true, groups: { orderBy: { sortOrder: 'asc' } } },
      });
      if (!campaign) return;
      const provider = getProvider(campaign.instance.provider);
      const resolvedPhoto =
        action === 'photo' && value ? await resolveMediaForProvider(value).catch(() => null) : null;

      for (let i = 0; i < campaign.groups.length; i++) {
        const group = campaign.groups[i];
        try {
          if (action === 'open' || action === 'close') {
            const close = action === 'close';
            await provider.setGroupAnnounce(campaign.instance.apiToken, group.groupJid, close);
            await prisma.whatsappGroup.update({
              where: { id: group.id },
              data: { isClosed: close },
            });
          } else if (action === 'rename' && value) {
            const newName = formatGroupNameFromTemplate(value, group, campaign.name, i + 1);
            await provider.updateGroupName(campaign.instance.apiToken, group.groupJid, newName);
            await prisma.whatsappGroup.update({
              where: { id: group.id },
              data: { name: newName },
            });
          } else if (action === 'description' && value) {
            await provider.updateGroupDescription(campaign.instance.apiToken, group.groupJid, value);
          } else if (action === 'photo' && resolvedPhoto?.source) {
            await provider.updateGroupPhoto(campaign.instance.apiToken, group.groupJid, resolvedPhoto.source);
          }
        } catch (err) {
          console.error(`[GroupOps] Failed action "${action}" on "${group.name}":`, err);
        }
        if (i < campaign.groups.length - 1) {
          await sleepRandom(1500, 2600);
        }
      }
    }
  },
  { connection: workerConnections[0] as never },
);

// 2. Launch Phase Scheduler Worker
export const schedulerWorker = new Worker(
  'scheduler',
  async (job) => {
    const { scheduledActionId } = job.data as { scheduledActionId: string };
    const action = await prisma.scheduledAction.findUnique({
      where: { id: scheduledActionId },
      include: {
        campaign: {
          include: { instance: true, groups: { orderBy: { sortOrder: 'asc' } } },
        },
      },
    });
    if (!action || action.status !== 'pending') return;

    await prisma.scheduledAction.update({
      where: { id: action.id },
      data: { status: 'processing', errorMessage: null },
    });

    const payload = (action.payload && typeof action.payload === 'object'
      ? action.payload
      : {}) as Record<string, unknown>;
    const provider = getProvider(action.campaign.instance.provider);
    const token = action.campaign.instance.apiToken;

    const targetGroupIds = Array.isArray(payload.targetGroupIds)
      ? new Set(payload.targetGroupIds.map(String).filter(Boolean))
      : null;
    const targetGroups =
      targetGroupIds && targetGroupIds.size > 0
        ? action.campaign.groups.filter((g) => targetGroupIds.has(g.id))
        : action.campaign.groups;

    const results: Array<{ groupId: string; groupName: string; ok: boolean; error?: string }> = [];
    const [delayMin, delayMax] = getSchedulerDelayRange(
      typeof payload.speed === 'string' ? payload.speed : undefined,
    );

    try {
      if (targetGroups.length === 0) {
        throw new Error('Nenhum grupo encontrado nesta campanha para executar a ação.');
      }

      const msgType = String(payload.messageType || 'text');
      const mediaFileUrl = String(payload.fileUrl || payload.photoUrl || '');
      const needsMedia =
        (action.actionType === 'send_message' && msgType !== 'text' && msgType !== 'poll' && msgType !== 'menu') ||
        (action.actionType === 'update_meta' &&
          (payload.metaKind === 'photo' || payload.metaKind === 'bundle' || Boolean(payload.photoUrl)) &&
          Boolean(payload.photoUrl || payload.fileUrl));

      const resolvedMedia =
        needsMedia && mediaFileUrl ? await resolveMediaForProvider(mediaFileUrl) : null;

      for (let i = 0; i < targetGroups.length; i++) {
        const group = targetGroups[i];
        try {
          if (action.actionType === 'open_group' || action.actionType === 'close_group') {
            const close = action.actionType === 'close_group';
            await provider.setGroupAnnounce(token, group.groupJid, close);
            await prisma.whatsappGroup.update({ where: { id: group.id }, data: { isClosed: close } });
          } else if (action.actionType === 'update_meta') {
            const metaKind = String(payload.metaKind || '');
            const rawNameTemplate = String(payload.nameTemplate || payload.namePrefix || '').trim();
            const description = String(payload.description || '').trim();
            const followUpText = String(payload.followUpText || '').trim();
            const groupAccessRaw = String(payload.groupAccess || 'keep');
            const groupAccess =
              groupAccessRaw === 'open' || groupAccessRaw === 'close' ? groupAccessRaw : 'keep';

            const shouldApplyName = Boolean(rawNameTemplate) && (!metaKind || metaKind === 'rename' || metaKind === 'bundle');
            const shouldApplyDesc = Boolean(description) && (!metaKind || metaKind === 'description' || metaKind === 'bundle');
            const shouldApplyPhoto = Boolean(resolvedMedia?.source) && (!metaKind || metaKind === 'photo' || metaKind === 'bundle');
            const shouldApplyAccess = metaKind === 'bundle' && groupAccess !== 'keep';
            const shouldSendFollowUp = Boolean(followUpText) && (!metaKind || metaKind === 'bundle');

            await applyIdentityPatchToGroup({
              provider,
              token,
              group,
              campaignName: action.campaign.name,
              fallbackIndex: i + 1,
              patch: {
                nameTemplate: shouldApplyName ? rawNameTemplate : undefined,
                description: shouldApplyDesc ? description : undefined,
                groupAccess: shouldApplyAccess ? groupAccess : 'keep',
                followUpText: shouldSendFollowUp ? followUpText : undefined,
              },
              resolvedPhotoSource: shouldApplyPhoto ? resolvedMedia?.source : null,
              onPersistGroupUpdate: async (groupId, data) => {
                await prisma.whatsappGroup.update({ where: { id: groupId }, data });
              },
            });
          } else if (action.actionType === 'send_message') {
            const rawText = String(payload.text || '');
            const renderedText = renderMessageTemplate(rawText, {
              grupo: group.name,
              campanha: action.campaign.name,
            });

            // Never send mentions: 'all' on Evolution API v2 (prevents WhatsApp Web message disappearing bug)
            if (msgType === 'text') {
              await provider.sendText(token, { to: group.groupJid, text: renderedText });
            } else if (msgType === 'poll' || msgType === 'menu') {
              await provider.sendMenu(token, {
                to: group.groupJid,
                type: msgType === 'poll' ? 'poll' : 'button',
                text: renderedText,
                choices: Array.isArray(payload.choices) ? payload.choices.map(String).filter(Boolean) : [],
              });
            } else {
              if (!resolvedMedia?.source) {
                throw new Error('Mídia obrigatória não encontrada para este envio.');
              }
              await provider.sendMedia(token, {
                to: group.groupJid,
                type: msgType as 'image' | 'video' | 'audio' | 'ptt' | 'document',
                fileUrl: resolvedMedia.source,
                mimeType: resolvedMedia.mimeType,
                docName: (typeof payload.fileName === 'string' && payload.fileName) || resolvedMedia.fileName,
                caption: renderedText || undefined,
              });
            }
          }

          results.push({ groupId: group.id, groupName: group.name, ok: true });
        } catch (groupErr) {
          results.push({
            groupId: group.id,
            groupName: group.name,
            ok: false,
            error: groupErr instanceof Error ? groupErr.message : 'Falha ao enviar para o grupo',
          });
        }

        if (i < targetGroups.length - 1) {
          await sleepRandom(delayMin, delayMax);
        }
      }

      const delivered = results.filter((r) => r.ok).length;
      const failed = results.length - delivered;
      const finalStatus = delivered > 0 ? 'done' : 'failed';
      const executionReport = {
        total: results.length,
        delivered,
        failed,
        finishedAt: new Date().toISOString(),
        results,
      };

      await prisma.scheduledAction.update({
        where: { id: action.id },
        data: {
          status: finalStatus,
          executedAt: new Date(),
          errorMessage:
            failed > 0 ? `${failed} de ${results.length} grupo(s) falharam no envio.` : null,
          payload: { ...payload, executionReport } as object,
        },
      });

      if (action.recurrenceRule === 'daily' || action.recurrenceRule === 'weekdays') {
        const nextDate = new Date(action.scheduledFor);
        nextDate.setDate(nextDate.getDate() + 1);
        if (action.recurrenceRule === 'weekdays') {
          while (nextDate.getDay() === 0 || nextDate.getDay() === 6) {
            nextDate.setDate(nextDate.getDate() + 1);
          }
        }
        const { executionReport: _prevReport, ...cleanPayload } = payload;
        const nextAction = await prisma.scheduledAction.create({
          data: {
            campaignId: action.campaignId,
            actionType: action.actionType,
            payload: cleanPayload as object,
            scheduledFor: nextDate,
            recurrenceRule: action.recurrenceRule,
            status: 'pending',
          },
        });
        const { schedulerQueue } = await import('./queues.js');
        const delay = Math.max(1000, nextDate.getTime() - Date.now());
        await schedulerQueue.add(
          'execute-scheduled-action',
          { scheduledActionId: nextAction.id },
          { delay, jobId: `sched_${nextAction.id}` },
        );
      }
    } catch (err) {
      await prisma.scheduledAction.update({
        where: { id: action.id },
        data: {
          status: 'failed',
          errorMessage: err instanceof Error ? err.message : 'Erro desconhecido',
        },
      });
    }
  },
  { connection: workerConnections[1] as never },
);

// 3. Anti-Ban 1x1 Broadcast Worker
export const blastWorker = new Worker(
  'blast-1x1',
  async (job) => {
    const { broadcastId } = job.data as { broadcastId: string };
    const broadcast = await prisma.broadcast.findUnique({ where: { id: broadcastId } });
    if (!broadcast || broadcast.status !== 'running') return;

    const nextItem = await prisma.broadcastItem.findFirst({
      where: { broadcastId, status: 'queued' },
      include: { contact: true, instance: true },
      orderBy: { createdAt: 'asc' },
    });

    if (!nextItem) {
      await prisma.broadcast.update({ where: { id: broadcastId }, data: { status: 'completed' } });
      return;
    }

    // Prevent concurrent workers from sending the same broadcast item twice
    const itemLock = await redis.set(`lock:blast_item:${nextItem.id}`, '1', 'EX', 120, 'NX').catch(() => 'OK');
    if (!itemLock) return;

    try {
      if (!nextItem.instance) throw new Error('Nenhuma instância atribuída');

      // Enforce per-instance dailyLimit (anti-ban protection)
      const dayKey = new Date().toISOString().slice(0, 10);
      const dailyKey = `instance_daily:${nextItem.instance.id}:${dayKey}`;
      const currentCount = Number((await redis.get(dailyKey).catch(() => '0')) || '0');
      if (nextItem.instance.dailyLimit > 0 && currentCount >= nextItem.instance.dailyLimit) {
        await prisma.broadcast.update({ where: { id: broadcastId }, data: { status: 'paused' } });
        console.warn(`[Blast] Instance ${nextItem.instance.name} reached dailyLimit (${nextItem.instance.dailyLimit}); broadcast paused.`);
        return;
      }

      const provider = getProvider(nextItem.instance.provider);
      const payload = broadcast.messagePayload as Record<string, unknown>;
      const { renderMessageTemplate } = await import('../lib/text-utils.js');
      const rawText = renderMessageTemplate(String(payload.text || ''), {
        nome: nextItem.contact.name || 'amigo(a)',
      });
      const msgType = String(payload.type || 'text');

      if (msgType === 'funnel' && payload.funnelId) {
        const { startFunnelExecution } = await import('../modules/funnels/funnel-engine.js');
        await startFunnelExecution(String(payload.funnelId), nextItem.contactId, nextItem.instance.id);
      } else if (msgType === 'text') {
        await provider.sendText(nextItem.instance.apiToken, {
          to: nextItem.contact.phone,
          text: rawText,
        });
      } else if (msgType === 'menu' || msgType === 'poll') {
        const choices = Array.isArray(payload.choices) ? payload.choices.map(String) : [];
        const buttonMode = String(payload.buttonMode || 'poll');
        if (buttonMode === 'text_menu') {
          await provider.sendText(nextItem.instance.apiToken, {
            to: nextItem.contact.phone,
            text: formatMenuFallbackText(rawText, choices),
          });
        } else {
          await provider.sendMenu(nextItem.instance.apiToken, {
            to: nextItem.contact.phone,
            type: buttonMode === 'native_buttons' ? 'button' : 'poll',
            text: rawText,
            choices,
          });
        }
      } else {
        const resolved = await resolveMediaForProvider(String(payload.fileUrl || ''));
        await provider.sendMedia(nextItem.instance.apiToken, {
          to: nextItem.contact.phone,
          type: msgType as 'image' | 'video' | 'audio' | 'ptt' | 'document',
          fileUrl: resolved.source,
          mimeType: resolved.mimeType,
          docName: resolved.fileName,
          caption: rawText,
        });
      }

      await redis.multi().incr(dailyKey).expire(dailyKey, 60 * 60 * 36).exec().catch(() => {});

      await prisma.broadcastItem.update({
        where: { id: nextItem.id },
        data: { status: 'sent', sentAt: new Date() },
      });
    } catch (err) {
      await prisma.broadcastItem.update({
        where: { id: nextItem.id },
        data: {
          status: 'failed',
          errorMessage: err instanceof Error ? err.message : 'Erro no envio',
        },
      });
    }

    // Re-enqueue next item with random anti-ban jitter
    const min = broadcast.minDelaySec * 1000;
    const max = broadcast.maxDelaySec * 1000;
    const jitter = Math.floor(Math.random() * (max - min + 1)) + min;
    await blastQueue.add('process-broadcast', { broadcastId }, { delay: jitter });
  },
  { connection: workerConnections[2] as never },
);

// 4. Funnel Engine Worker
export const funnelWorker = new Worker(
  'funnel-engine',
  async (job) => {
    const { executionId, timeoutCheckNodeId } = job.data as {
      executionId: string;
      timeoutCheckNodeId?: string;
    };
    await stepFunnelExecution(executionId, undefined, timeoutCheckNodeId);
  },
  { connection: workerConnections[3] as never },
);

const allWorkers = [groupOpsWorker, schedulerWorker, blastWorker, funnelWorker];
for (const w of allWorkers) {
  w.on('error', (err) => {
    console.error(`[Worker:${w.name}] Error:`, err.message);
  });
  w.on('failed', (job, err) => {
    console.error(`[Worker:${w.name}] Job ${job?.id ?? 'unknown'} failed:`, err.message);
  });
}

console.log('BullMQ workers started: group-ops, scheduler, blast-1x1, funnel-engine');

async function withDistributedLock(lockKey: string, ttlMs: number, fn: () => Promise<void>) {
  const acquired = await redis.set(lockKey, '1', 'PX', ttlMs, 'NX').catch(() => null);
  if (!acquired) return;
  try {
    await fn();
  } finally {
    await redis.del(lockKey).catch(() => {});
  }
}

const timers: Array<ReturnType<typeof setInterval> | ReturnType<typeof setTimeout>> = [];

// 5. AZA Group AI Monitor (runs every 10 min; enforces 40m business / 3h off-hours / immediate urgent)
const AZA_MONITOR_INTERVAL_MS = 10 * 60 * 1000;
const executeAzaMonitor = () =>
  void withDistributedLock('lock:worker:aza_monitor', 8 * 60 * 1000, async () => {
    try {
      const res = await runScheduledAzaMonitor(false);
      if ((res as { sent?: boolean }).sent) {
        console.log(
          '[AZA Monitor] Alert sent:',
          JSON.stringify({
            urgentCount: (res as { urgentCount?: number }).urgentCount,
            normalSent: (res as { normalSent?: boolean }).normalSent,
          }),
        );
      }
    } catch (err) {
      console.error('[AZA Monitor] Failed:', err);
    }
  });

timers.push(setTimeout(executeAzaMonitor, 30_000));
timers.push(setInterval(executeAzaMonitor, AZA_MONITOR_INTERVAL_MS));

// 6. Flexible AI Follow-up Tasks (checks every 3 min for replies & sends natural follow-ups)
const FOLLOWUP_CHECK_INTERVAL_MS = 3 * 60 * 1000;
const executeFollowupCheck = () =>
  void withDistributedLock('lock:worker:followups', 2 * 60 * 1000, async () => {
    try {
      const res = await processFollowupTasks();
      if (res.answered > 0 || res.sent > 0) {
        console.log('[Followup Tasks]', JSON.stringify(res));
      }
    } catch (err) {
      console.error('[Followup Tasks] Failed:', err);
    }
  });

timers.push(setTimeout(executeFollowupCheck, 20_000));
timers.push(setInterval(executeFollowupCheck, FOLLOWUP_CHECK_INTERVAL_MS));

// 7. Automation Group Audio/Text Command Poller (every 15s, backup for Evolution webhook)
const executeGroupCommandPoll = () =>
  void withDistributedLock('lock:worker:group_cmd_poll', 45_000, async () => {
    try {
      await pollAutomationGroupCommands();
    } catch (err) {
      console.error('[Group Command Poller] Failed:', err);
    }
  });

timers.push(setTimeout(executeGroupCommandPoll, 10_000));
timers.push(setInterval(executeGroupCommandPoll, 15_000));

let shuttingDown = false;
async function gracefulShutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[Worker] Received ${signal}, shutting down gracefully...`);
  for (const t of timers) {
    clearInterval(t);
    clearTimeout(t);
  }
  await Promise.allSettled([
    ...allWorkers.map((w) => w.close()),
    closeQueues(),
    ...workerConnections.map((c) => c.quit()),
    prisma.$disconnect(),
    redis.quit(),
  ]);
  process.exit(0);
}

process.on('SIGTERM', () => void gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => void gracefulShutdown('SIGINT'));



