import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { Worker } from 'bullmq';
import { prisma } from '../lib/prisma.js';
import { createBullMqConnection, redis } from '../lib/redis.js';
import {
  getInstanceDailyCount,
  incrementInstanceDailyCount,
} from '../lib/daily-limit.js';
import { getProvider } from '../providers/provider.factory.js';
import { refreshRedirectCache } from '../modules/redirector/redirector.service.js';
import { resolveMediaForProvider } from '../lib/media-resolver.js';
import { getBrazilDateVars, renderMessageTemplate } from '../lib/text-utils.js';
import { blastQueue, closeQueues } from './queues.js';
import {
  computeQuietHoursDelayMs,
  formatMenuFallbackText,
  stepFunnelExecution,
} from '../modules/funnels/funnel-engine.js';
import { runScheduledAzaMonitor } from '../modules/external/aza-monitor.service.js';
import { processFollowupTasks } from '../modules/external/followup-tasks.service.js';
import { pollAutomationGroupCommands } from '../modules/external/group-command.service.js';
import { resolveAbVariant } from '../modules/campaigns/campaign-growth.js';
import {
  applyIdentityPatchToGroup,
  formatGroupNameFromTemplate,
} from '../modules/campaigns/group-identity.service.js';
import {
  autoProvisionLockKey,
  provisionSingleCampaignGroup,
  resolveExecutionInstance,
} from '../modules/campaigns/auto-provision.service.js';
import { getTemperatureLabelPt } from '../modules/leads/lead-scoring.service.js';
import {
  computeNextRecurrenceDate,
  isScheduleExpired,
  isScheduleHeldByCanvasOrPause,
  normalizeScheduleBlocks,
  resolveTargetGroupsByFilter,
} from '../modules/campaigns/scheduler-enhancements.js';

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
    if (job.name === 'auto-create-next-group') {
      const { campaignId } = job.data as { campaignId: string };
      try {
        const created = await provisionSingleCampaignGroup({ campaignId });
        if (created) {
          console.log(`[AutoProvision] Created "${created.name}" via "${created.usedInstanceName}"`);
        }
      } catch (err) {
        console.error(`[AutoProvision] Failed creating backup group for ${campaignId}:`, err);
      } finally {
        await redis.del(autoProvisionLockKey(campaignId)).catch(() => {});
      }
      return;
    }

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

      const resolvedPhoto = photoUrl ? await resolveMediaForProvider(photoUrl).catch(() => null) : null;

      for (let i = 0; i < count; i++) {
        const num = String(startIndex + i).padStart(2, '0');
        const groupName = `${prefix} #${num}`;
        try {
          await provisionSingleCampaignGroup({
            campaignId,
            groupName,
            sortOrder: startIndex + i,
            description,
            announceOnlyAdmins,
            extraParticipants: participants,
            resolvedPhotoSource: resolvedPhoto?.source || null,
          });
        } catch (err) {
          console.error(`[GroupOps] Failed creating "${groupName}":`, err);
        }

        // Anti-ban pause between group creations
        if (i < count - 1) {
          await sleepRandom(3000, 5000);
        }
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
        include: {
          instance: true,
          groups: { orderBy: { sortOrder: 'asc' } },
          redirectLinks: true,
        },
      });
      if (!campaign || !campaign.instance) return;
      const { instance: execInstance } = await resolveExecutionInstance({
        instance: campaign.instance,
        autoProvisionConfig: campaign.autoProvisionConfig,
      });
      const provider = getProvider(execInstance.provider);
      const resolvedPhoto =
        action === 'photo' && value ? await resolveMediaForProvider(value).catch(() => null) : null;

      for (let i = 0; i < campaign.groups.length; i++) {
        const group = campaign.groups[i];
        try {
          if (action === 'open' || action === 'close') {
            const close = action === 'close';
            await provider.setGroupAnnounce(execInstance.apiToken, group.groupJid, close);
            await prisma.whatsappGroup.update({
              where: { id: group.id },
              data: { isClosed: close },
            });
          } else if (action === 'rename' && value) {
            const newName = formatGroupNameFromTemplate(value, group, campaign.name, i + 1);
            await provider.updateGroupName(execInstance.apiToken, group.groupJid, newName);
            await prisma.whatsappGroup.update({
              where: { id: group.id },
              data: { name: newName },
            });
          } else if (action === 'description' && value) {
            await provider.updateGroupDescription(execInstance.apiToken, group.groupJid, value);
          } else if (action === 'photo' && resolvedPhoto?.source) {
            await provider.updateGroupPhoto(execInstance.apiToken, group.groupJid, resolvedPhoto.source);
          }
        } catch (err) {
          console.error(`[GroupOps] Failed action "${action}" on "${group.name}":`, err);
        }
        if (i < campaign.groups.length - 1) {
          await sleepRandom(1500, 2600);
        }
      }

      for (const link of campaign.redirectLinks) {
        await refreshRedirectCache(link.slug);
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

    const payload = (action.payload && typeof action.payload === 'object'
      ? action.payload
      : {}) as Record<string, unknown>;

    // Hold execution honestly when disconnected on canvas or explicitly paused (NO-07)
    if (isScheduleHeldByCanvasOrPause(payload)) {
      return;
    }

    await prisma.scheduledAction.update({
      where: { id: action.id },
      data: { status: 'processing', errorMessage: null },
    });

    // Prefer retryGroupIds (one-time retry) without mutating recurring targetGroupIds
    const retryGroupIds = Array.isArray(payload.retryGroupIds)
      ? payload.retryGroupIds.map(String).filter(Boolean)
      : null;
    const targetGroupIds = Array.isArray(payload.targetGroupIds)
      ? payload.targetGroupIds.map(String).filter(Boolean)
      : null;
    const targetGroups = resolveTargetGroupsByFilter({
      groups: action.campaign.groups,
      targetGroupIds,
      retryGroupIds,
      targetFilter: payload.targetFilter,
    });

    const scheduleNextRecurrence = async () => {
      const nextDate = computeNextRecurrenceDate(
        action.scheduledFor,
        action.recurrenceRule,
        payload.weekdays,
      );
      if (!nextDate) return;
      const { executionReport: _prevReport, retryGroupIds: _prevRetry, ...cleanPayload } = payload;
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
    };

    try {
      if (isScheduleExpired(payload.expiresAt)) {
        const { retryGroupIds: _discardRetry, ...payloadWithoutRetry } = payload;
        const expiredResults = targetGroups.map((g) => ({
          groupId: g.id,
          groupName: g.name,
          ok: false,
          error: 'Expirado antes do envio',
        }));
        await prisma.scheduledAction.update({
          where: { id: action.id },
          data: {
            status: 'failed',
            executedAt: new Date(),
            errorMessage: 'Expirado antes do envio (passou da data/hora limite).',
            payload: {
              ...payloadWithoutRetry,
              executionReport: {
                total: targetGroups.length,
                delivered: 0,
                failed: targetGroups.length,
                partial: false,
                expired: true,
                finishedAt: new Date().toISOString(),
                results: expiredResults,
              },
            } as object,
          },
        });
        await scheduleNextRecurrence();
        return;
      }

      if (!action.campaign.instance) {
        throw new Error('Conecte um WhatsApp a este lançamento antes de executar disparos.');
      }
      // Failover strictly to explicitly selected backup admin chip if primary is down
      const { instance: execInstance, isFailover } = await resolveExecutionInstance({
        instance: action.campaign.instance,
        autoProvisionConfig: action.campaign.autoProvisionConfig,
      });
      if (isFailover) {
        console.log(`[Scheduler] Failover active for "${action.campaign.name}" -> using backup chip "${execInstance.name}"`);
      }
      const provider = getProvider(execInstance.provider);
      const token = execInstance.apiToken;

      const results: Array<{ groupId: string; groupName: string; ok: boolean; error?: string }> = [];
      const [delayMin, delayMax] = getSchedulerDelayRange(
        typeof payload.speed === 'string' ? payload.speed : undefined,
      );

      if (targetGroups.length === 0) {
        throw new Error('Nenhum grupo encontrado nesta campanha para executar a ação.');
      }

      const sendBlocks =
        action.actionType === 'send_message' ? normalizeScheduleBlocks(payload) : [];
      const mediaCache = new Map<string, Awaited<ReturnType<typeof resolveMediaForProvider>>>();

      if (action.actionType === 'send_message') {
        for (let bIdx = 0; bIdx < sendBlocks.length; bIdx++) {
          const block = sendBlocks[bIdx];
          if (block.type === 'text' || block.type === 'poll') continue;
          if (!block.fileUrl) {
            throw new Error(
              sendBlocks.length > 1
                ? `Bloco ${bIdx + 1}: Mídia obrigatória não encontrada para este envio.`
                : 'Mídia obrigatória não encontrada para este envio.',
            );
          }
          if (!mediaCache.has(block.fileUrl)) {
            try {
              const resolved = await resolveMediaForProvider(block.fileUrl);
              mediaCache.set(block.fileUrl, resolved);
            } catch (mediaErr) {
              const detail =
                mediaErr instanceof Error ? mediaErr.message : 'Falha ao carregar mídia.';
              throw new Error(
                sendBlocks.length > 1 ? `Bloco ${bIdx + 1}: ${detail}` : detail,
              );
            }
          }
        }
      }

      const mediaFileUrl = String(payload.fileUrl || payload.photoUrl || '');
      const needsMetaMedia =
        action.actionType === 'update_meta' &&
        (payload.metaKind === 'photo' || payload.metaKind === 'bundle' || Boolean(payload.photoUrl)) &&
        Boolean(payload.photoUrl || payload.fileUrl);

      const resolvedMedia =
        needsMetaMedia && mediaFileUrl ? await resolveMediaForProvider(mediaFileUrl) : null;

      const webOrigin = (process.env.WEB_URL || 'https://zap.fluxohub.tech').replace(/\/+$/, '');
      const surveyLink = action.campaign.surveySlug ? `${webOrigin}/p/${action.campaign.surveySlug}` : '';
      const dateVars = getBrazilDateVars();

      for (let i = 0; i < targetGroups.length; i++) {
        const group = targetGroups[i];
        const groupVars: Record<string, string> = {
          grupo: group.name,
          campanha: action.campaign.name,
          numero: String(group.sortOrder > 0 ? group.sortOrder : i + 1).padStart(2, '0'),
          membros: String(group.memberCount ?? 0),
          link_grupo: group.inviteUrl || '',
          link_pesquisa: surveyLink,
          ...dateVars,
        };
        try {
          if (action.actionType === 'open_group' || action.actionType === 'close_group') {
            const close = action.actionType === 'close_group';
            await provider.setGroupAnnounce(token, group.groupJid, close);
            await prisma.whatsappGroup.update({ where: { id: group.id }, data: { isClosed: close } });
            const accompanyingText = String(payload.text || payload.followUpText || '').trim();
            if (accompanyingText) {
              const renderedFollowUp = renderMessageTemplate(accompanyingText, groupVars);
              await provider.sendText(token, { to: group.groupJid, text: renderedFollowUp });
            }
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
            const autoTrackLinks = payload.autoTrackLinks !== false;
            const requirePhoneConfirm = Boolean(payload.requirePhoneConfirm);
            const abEnabled =
              Boolean(payload.abTestEnabled) &&
              typeof payload.abVariantBText === 'string' &&
              payload.abVariantBText.trim().length > 0;
            const abVariant: 'A' | 'B' | undefined = abEnabled
              ? resolveAbVariant(group.sortOrder, i)
              : undefined;
            const { rewriteMessageUrlsWithTrackedLinks } = await import(
              '../modules/redirector/link-tracker.js'
            );
            for (let bIdx = 0; bIdx < sendBlocks.length; bIdx++) {
              const block = sendBlocks[bIdx];
              const rawBlockText =
                abEnabled && abVariant === 'B' && bIdx === 0
                  ? String(payload.abVariantBText)
                  : block.text || '';
              let renderedText = renderMessageTemplate(rawBlockText, groupVars);
              if (autoTrackLinks && renderedText && block.type !== 'poll') {
                renderedText = await rewriteMessageUrlsWithTrackedLinks(renderedText, {
                  projectId: action.campaign.projectId ?? null,
                  campaignId: action.campaignId,
                  groupId: group.id,
                  groupName: group.name,
                  labelPrefix: typeof payload.title === 'string' && payload.title.trim() ? payload.title.trim() : group.name,
                  requirePhoneConfirm,
                  abVariant,
                  scheduleId: action.id,
                }).catch(() => renderedText);
              }
              const mentions = block.mentionAll ? 'all' : undefined;

              try {
                // Uses official Evolution API v2 mentionsEveryOne: true via provider (never sends raw mentions: 'all')
                if (block.type === 'text') {
                  await provider.sendText(token, { to: group.groupJid, text: renderedText, mentions });
                } else if (block.type === 'poll') {
                  const sentPoll = await provider.sendMenu(token, {
                    to: group.groupJid,
                    type: 'poll',
                    text: renderedText,
                    choices: block.choices,
                  });
                  // Persist group poll metadata in Redis (14d TTL) so @g.us votes can be decrypted & routed to X1
                  if (sentPoll?.messageId) {
                    await redis
                      .set(
                        `poll_ctx:${sentPoll.messageId}`,
                        JSON.stringify({
                          messageId: sentPoll.messageId,
                          messageSecret: sentPoll.messageSecret,
                          creatorJid:
                            sentPoll.creatorJid ||
                            (execInstance.phoneNumber
                              ? `${execInstance.phoneNumber.replace(/\D/g, '')}@s.whatsapp.net`
                              : undefined),
                          choices: block.choices,
                          campaignId: action.campaignId,
                          groupId: group.id,
                          groupName: group.name,
                          question: renderedText.slice(0, 240),
                          projectId: action.campaign.projectId ?? null,
                        }),
                        'EX',
                        14 * 24 * 3600,
                      )
                      .catch(() => {});
                  }
                } else {
                  const blockResolved = block.fileUrl ? mediaCache.get(block.fileUrl) : undefined;
                  if (!blockResolved?.source) {
                    throw new Error('Mídia obrigatória não encontrada para este envio.');
                  }
                  const forcedType = block.type === 'audio' ? 'ptt' : block.type;
                  await provider.sendMedia(token, {
                    to: group.groupJid,
                    type: forcedType,
                    fileUrl: blockResolved.source,
                    mimeType: blockResolved.mimeType,
                    docName: block.fileName || blockResolved.fileName,
                    caption: renderedText || undefined,
                    mentions,
                  });
                }
              } catch (blockErr) {
                const detail =
                  blockErr instanceof Error ? blockErr.message : 'Falha ao enviar para o grupo';
                throw new Error(sendBlocks.length > 1 ? `Bloco ${bIdx + 1}: ${detail}` : detail);
              }

              if (bIdx < sendBlocks.length - 1) {
                await sleep(block.delaySec * 1000);
              }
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
        partial: delivered > 0 && failed > 0,
        usedInstanceName: execInstance.name,
        finishedAt: new Date().toISOString(),
        results,
      };

      const { retryGroupIds: _discardRetry, ...payloadWithoutRetry } = payload;
      await prisma.scheduledAction.update({
        where: { id: action.id },
        data: {
          status: finalStatus,
          executedAt: new Date(),
          errorMessage:
            failed > 0 ? `${failed} de ${results.length} grupo(s) falharam no envio.` : null,
          payload: { ...payloadWithoutRetry, executionReport } as object,
        },
      });

      await scheduleNextRecurrence();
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

// 3. 1x1 Broadcast Worker
export const blastWorker = new Worker(
  'blast-1x1',
  async (job) => {
    const { broadcastId } = job.data as { broadcastId: string };
    const broadcast = await prisma.broadcast.findUnique({ where: { id: broadcastId } });
    if (!broadcast || (broadcast.status !== 'running' && broadcast.status !== 'scheduled')) return;

    // Optional quiet hours guard for 1x1 broadcasts (default off)
    const rawPayload =
      broadcast.messagePayload && typeof broadcast.messagePayload === 'object' && !Array.isArray(broadcast.messagePayload)
        ? (broadcast.messagePayload as Record<string, unknown>)
        : {};
    if (rawPayload.quietHoursEnabled) {
      const qStart = Number(rawPayload.quietStartHour ?? 8);
      const qEnd = Number(rawPayload.quietEndHour ?? 21);
      const deferMs = computeQuietHoursDelayMs(qStart, qEnd, new Date(), -3);
      if (deferMs > 0) {
        await blastQueue.add(
          'process-broadcast',
          { broadcastId },
          { delay: deferMs, jobId: `blast-qh-${broadcastId}-${Date.now()}` },
        );
        return;
      }
    }

    // Transition scheduled broadcast -> running on first execution tick
    if (broadcast.status === 'scheduled') {
      await prisma.broadcast.update({ where: { id: broadcastId }, data: { status: 'running' } });
    }

    // Find next queued item whose assigned instance has not hit its BRT daily limit
    const queuedCandidates = await prisma.broadcastItem.findMany({
      where: { broadcastId, status: 'queued' },
      include: { contact: true, instance: true },
      orderBy: { createdAt: 'asc' },
      take: 25,
    });

    if (queuedCandidates.length === 0) {
      await prisma.broadcast.update({ where: { id: broadcastId }, data: { status: 'completed' } });
      return;
    }

    const dailyCountCache = new Map<string, number>();
    let nextItem: (typeof queuedCandidates)[number] | null = null;
    for (const candidate of queuedCandidates) {
      if (!candidate.instance) {
        nextItem = candidate;
        break;
      }
      if (candidate.instance.dailyLimit <= 0) {
        nextItem = candidate;
        break;
      }
      let cnt = dailyCountCache.get(candidate.instance.id);
      if (cnt === undefined) {
        cnt = await getInstanceDailyCount(candidate.instance.id);
        dailyCountCache.set(candidate.instance.id, cnt);
      }
      if (cnt < candidate.instance.dailyLimit) {
        nextItem = candidate;
        break;
      }
    }

    if (!nextItem) {
      // Every sampled queued item's chip reached its BRT daily limit; pause safely
      await prisma.broadcast.update({ where: { id: broadcastId }, data: { status: 'paused' } });
      console.warn(`[Blast] All active chips for broadcast ${broadcastId} reached dailyLimit; paused.`);
      return;
    }

    // Prevent concurrent workers from sending the same broadcast item twice (token-validated lock)
    const itemLockKey = `lock:blast_item:${nextItem.id}`;
    const itemLockToken = randomUUID();
    const itemLock = await redis.set(itemLockKey, itemLockToken, 'EX', 120, 'NX').catch(() => null);
    if (!itemLock) return;

    try {
      if (!nextItem.instance) throw new Error('Nenhuma instância atribuída');

      const provider = getProvider(nextItem.instance.provider);
      const payload = broadcast.messagePayload as Record<string, unknown>;
      const cf =
        nextItem.contact.customFields && typeof nextItem.contact.customFields === 'object' && !Array.isArray(nextItem.contact.customFields)
          ? (nextItem.contact.customFields as Record<string, unknown>)
          : {};
      const meta =
        nextItem.contact.metadata && typeof nextItem.contact.metadata === 'object' && !Array.isArray(nextItem.contact.metadata)
          ? (nextItem.contact.metadata as Record<string, unknown>)
          : {};

      const customVars: Record<string, string> = {};
      for (const [k, v] of Object.entries(cf)) {
        if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
          customVars[k] = String(v);
        }
      }
      let surveySummary = typeof cf.surveySummary === 'string' ? cf.surveySummary : '';
      if (!surveySummary && Array.isArray(cf.surveyResponses)) {
        surveySummary = cf.surveyResponses
          .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object')
          .map((rec) => `${String(rec.label || '')}: ${String(rec.answer || '')}`)
          .filter((s) => s.length > 2)
          .join(' | ');
      }
      const rawText = renderMessageTemplate(String(payload.text || ''), {
        ...customVars,
        ...getBrazilDateVars(),
        nome: nextItem.contact.name || 'amigo(a)',
        primeiro_nome: (nextItem.contact.name || 'amigo(a)').split(/\s+/)[0],
        email: nextItem.contact.email || '',
        telefone: nextItem.contact.phone,
        ltv: ((nextItem.contact.ltvCents || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }),
        produto: typeof meta.produto === 'string' ? meta.produto : '',
        valor: typeof meta.valor === 'string' ? meta.valor : '',
        lead_score: String(nextItem.contact.leadScore || 0),
        temperatura: getTemperatureLabelPt(typeof cf.leadTemperature === 'string' ? cf.leadTemperature : null),
        resumo_pesquisa: surveySummary,
        utm_source: nextItem.contact.utmSource || '',
        utm_campaign: nextItem.contact.utmCampaign || '',
        etapa_crm: typeof cf.crmStage === 'string' ? cf.crmStage : 'new',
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
        const forcedBlastType = (msgType === 'audio' ? 'ptt' : msgType) as
          | 'image'
          | 'video'
          | 'ptt'
          | 'document';
        await provider.sendMedia(nextItem.instance.apiToken, {
          to: nextItem.contact.phone,
          type: forcedBlastType,
          fileUrl: resolved.source,
          mimeType: resolved.mimeType,
          docName:
            typeof payload.fileName === 'string' && payload.fileName.trim()
              ? payload.fileName.trim()
              : resolved.fileName,
          caption: rawText,
        });
      }

      await incrementInstanceDailyCount(nextItem.instance.id);

      await prisma.broadcastItem.update({
        where: { id: nextItem.id },
        data: { status: 'sent', sentAt: new Date() },
      });

      // Log 360° LeadEvent for broadcast visibility in Lead profile
      await prisma.leadEvent.create({
        data: {
          contactId: nextItem.contactId,
          eventType: 'broadcast_sent',
          title: `Recebeu disparo 1x1: ${broadcast.name}`,
          source: broadcast.name,
          metadata: { broadcastId, itemId: nextItem.id, messageType: msgType },
        },
      }).catch(() => {});
    } catch (err) {
      await prisma.broadcastItem.update({
        where: { id: nextItem.id },
        data: {
          status: 'failed',
          errorMessage: err instanceof Error ? err.message : 'Erro no envio',
        },
      });
    } finally {
      await releaseRedisLock(itemLockKey, itemLockToken);
    }

    // Re-enqueue next item with random send-pace jitter (no ':' in BullMQ jobId)
    const min = broadcast.minDelaySec * 1000;
    const max = broadcast.maxDelaySec * 1000;
    const jitter = Math.floor(Math.random() * (max - min + 1)) + min;
    await blastQueue.add(
      'process-broadcast',
      { broadcastId },
      { delay: jitter, jobId: `blast-${broadcastId}-${Date.now()}` },
    );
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

const RELEASE_LOCK_LUA = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
else
  return 0
end
`;

async function releaseRedisLock(lockKey: string, token: string): Promise<void> {
  await redis.eval(RELEASE_LOCK_LUA, 1, lockKey, token).catch(() => {});
}

async function withDistributedLock(lockKey: string, ttlMs: number, fn: () => Promise<void>) {
  const token = randomUUID();
  const acquired = await redis.set(lockKey, token, 'PX', ttlMs, 'NX').catch(() => null);
  if (!acquired) return;
  try {
    await fn();
  } finally {
    await releaseRedisLock(lockKey, token);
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



