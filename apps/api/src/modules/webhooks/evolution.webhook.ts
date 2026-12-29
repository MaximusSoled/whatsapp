import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { prisma } from '../../lib/prisma.js';
import { renderMessageTemplate } from '../../lib/text-utils.js';
import { findContactByBrPhone, matchesKeywordList, normalizeBrPhone } from '../../lib/phone-utils.js';
import { EvolutionProvider } from '../../providers/evolution.provider.js';
import { startFunnelExecution, stepFunnelExecution } from '../funnels/funnel-engine.js';
import { extractTrackingFromMessage, trackLeadEvent } from '../leads/tracking.service.js';
import { AUTOMATION_GROUP_JID, handleAutomationGroupCommand } from '../external/group-command.service.js';
import { refreshRedirectCache } from '../redirector/redirector.service.js';
import {
  collectAllCampaignAdminPhones,
  requestAutoProvisionIfNeeded,
} from '../campaigns/auto-provision.service.js';
import { verifyWebhookSecret } from './webhook-auth.js';
import {
  decryptPollVoteWithDiagnostics,
  toByteBuffer,
  type StoredPollContext,
} from './poll-crypto.js';

/**
 * Builds a Redis deduplication key combining event name, messageId, and payload hash
 * so distinct event types (e.g. messages.upsert vs messages.update / poll votes)
 * sharing the same messageId are never dropped.
 */
export function buildEvolutionDedupeKey(
  event: string,
  messageId: string,
  payload: unknown,
): string {
  const cleanEvent = String(event || '').trim().toLowerCase() || 'unknown';
  const cleanId = String(messageId || '').trim();
  const payloadHash = createHash('sha256')
    .update(JSON.stringify(payload ?? {}))
    .digest('hex')
    .slice(0, 16);
  return `evo:dedupe:${cleanEvent}:${cleanId}:${payloadHash}`;
}

interface RawPollUpdate {
  name?: string;
  pollCreationMessageKey?: {
    id?: string;
    remoteJid?: string;
    participant?: string;
    fromMe?: boolean;
  };
  vote?: {
    encPayload?: unknown;
    encIv?: unknown;
    selectedOptions?: Array<{ name?: string }>;
  };
}

interface EvolutionDataItem {
  state?: string;
  statusReason?: number;
  id?: string;
  keyId?: string;
  action?: string;
  participants?: string[];
  remoteJid?: string;
  sender?: string;
  senderLid?: string;
  addressingMode?: string;
  key?: {
    id?: string;
    remoteJid?: string;
    remoteJidAlt?: string;
    fromMe?: boolean;
    participant?: string;
    participantAlt?: string;
    senderPn?: string;
    senderLid?: string;
  };
  pushName?: string;
  pollUpdates?: RawPollUpdate[];
  update?: {
    pollUpdates?: RawPollUpdate[];
  };
  message?: {
    conversation?: string;
    extendedTextMessage?: { text?: string };
    imageMessage?: { caption?: string };
    videoMessage?: { caption?: string };
    pollUpdateMessage?: RawPollUpdate;
  };
}

interface EvolutionWebhookPayload {
  event?: string;
  instance?: string;
  sender?: string;
  data?: EvolutionDataItem | EvolutionDataItem[];
}

function jidDomain(jid?: string | null): string | null {
  const clean = String(jid || '').trim();
  if (!clean) return null;
  if (clean.endsWith('@lid')) return '@lid';
  if (clean.endsWith('@s.whatsapp.net')) return '@s.whatsapp.net';
  if (clean.endsWith('@g.us')) return '@g.us';
  return 'other';
}

async function recordSanitizedPollTrace(entry: Record<string, unknown>): Promise<void> {
  try {
    const { redis } = await import('../../lib/redis.js');
    const serialized = JSON.stringify({
      at: new Date().toISOString(),
      ...entry,
    });
    await redis.lpush('debug:evolution:poll_events', serialized);
    await redis.ltrim('debug:evolution:poll_events', 0, 19);
    await redis.expire('debug:evolution:poll_events', 24 * 3600);
  } catch {
    // Non-blocking diagnostic trace
  }
}

const evolution = new EvolutionProvider();
const URL_REGEX = /(https?:\/\/|chat\.whatsapp\.com\/|wa\.me\/)/i;

export async function evolutionWebhookRoutes(app: FastifyInstance) {
  app.post('/api/webhooks/evolution', async (request, reply) => {
    if (!verifyWebhookSecret(request, reply, ['EVOLUTION_WEBHOOK_SECRET'])) {
      return;
    }

    const body = (request.body || {}) as EvolutionWebhookPayload;
    const event = (body.event || '').toLowerCase();
    const instanceName = (body.instance || '').trim();
    const dataItems: EvolutionDataItem[] = Array.isArray(body.data)
      ? body.data.filter((x): x is EvolutionDataItem => Boolean(x && typeof x === 'object'))
      : body.data && typeof body.data === 'object'
        ? [body.data]
        : [];
    const data: EvolutionDataItem = dataItems[0] || {};

    if (!instanceName) {
      return reply.code(200).send({ ignored: true, reason: 'missing_instance' });
    }

    const registeredInstance = await prisma.instance.findFirst({
      where: { apiToken: instanceName, provider: 'evolution' },
      select: { id: true, apiToken: true, phoneNumber: true, projectId: true },
    });

    if (!registeredInstance) {
      app.log.warn({ event, instanceName }, 'Ignoring Evolution webhook for unregistered instance');
      return reply.code(200).send({ ignored: true, reason: 'unknown_instance' });
    }

    app.log.info({ event, instanceName }, 'Received Evolution webhook');

    // 1. Connection status sync
    if (event.includes('connection') || data.state) {
      const isConnected = data.state === 'open';
      await prisma.instance.update({
        where: { id: registeredInstance.id },
        data: {
          status: isConnected ? 'connected' : data.state === 'connecting' ? 'qr_pending' : 'disconnected',
          lastSeenAt: isConnected ? new Date() : undefined,
        },
      });
    }

    // 2. Group participant join/leave (Welcome/Goodbye + Blacklist + LeadEvent + Group Funnels)
    if (instanceName && event.includes('group-participants') && data.id && Array.isArray(data.participants)) {
      const groupJid = data.id;
      const [dbGroup, inst] = await Promise.all([
        prisma.whatsappGroup.findFirst({
          where: { groupJid },
          include: { campaign: { include: { redirectLinks: { select: { slug: true } } } } },
        }),
        prisma.instance.findFirst({ where: { apiToken: instanceName } }),
      ]);

      const action = (data.action || '').toLowerCase();
      const isJoin = action === 'add';
      const isLeave = action === 'remove';

      if (isJoin || isLeave) {
        const validPhones = Array.from(
          new Set(
            data.participants
              .map((raw) => {
                const val =
                  typeof raw === 'object' && raw !== null
                    ? (raw as { phoneNumber?: string; id?: string }).phoneNumber ||
                      (raw as { id?: string }).id ||
                      ''
                    : String(raw);
                return val.replace(/@.*$/, '').replace(/\D/g, '');
              })
              .filter(Boolean),
          ),
        );

        let deltaMembers = 0;

        const targetTrigger = isJoin ? 'group_join' : 'group_leave';
        const candidateFunnels = await prisma.funnel.findMany({
          where: {
            active: true,
            triggerType: targetTrigger,
            ...(registeredInstance.projectId ? { projectId: registeredInstance.projectId } : {}),
          },
        });
        // Scope: only fire group funnels for registered campaign groups (unless funnel explicitly targets this groupJid)
        const matchingFunnels = candidateFunnels.filter(
          (f) =>
            f.triggerKey === groupJid ||
            (dbGroup && f.campaignId === dbGroup.campaignId) ||
            (dbGroup && !f.campaignId && !f.triggerKey),
        );

        for (const phone of validPhones) {
          const normPhone = normalizeBrPhone(phone);
          if (isJoin && dbGroup?.campaign.blacklistPhones.map((p) => normalizeBrPhone(p)).includes(normPhone)) {
            await evolution.removeGroupParticipant(instanceName, dbGroup.groupJid, normPhone).catch(() => {});
            await trackLeadEvent({
              phone: normPhone,
              eventType: 'spam_removed',
              title: `Removido pela Guardiã (Blacklist) de ${dbGroup.name}`,
              origin: 'guardian_anti_spam',
              metadata: { groupJid, campaignId: dbGroup.campaignId, reason: 'blacklist' },
            }).catch(() => {});
            continue;
          }

          deltaMembers += isJoin ? 1 : -1;

          const existingContactForEvent = await findContactByBrPhone(normPhone);
          const existingCf =
            existingContactForEvent?.customFields &&
            typeof existingContactForEvent.customFields === 'object' &&
            !Array.isArray(existingContactForEvent.customFields)
              ? (existingContactForEvent.customFields as Record<string, unknown>)
              : {};
          const isBuyerLeaving =
            isLeave &&
            Boolean(
              existingContactForEvent?.tags?.some((t) => t.toLowerCase() === 'comprador') ||
                existingCf.crmStage === 'buyer',
            );

          if (dbGroup) {
            await trackLeadEvent({
              phone: normPhone,
              contactId: existingContactForEvent?.id,
              eventType: targetTrigger,
              title: isJoin
                ? `Entrou no grupo ${dbGroup.name}`
                : isBuyerLeaving
                  ? `Aluna/compradora saiu do grupo ${dbGroup.name}`
                  : `Saiu do grupo ${dbGroup.name}`,
              origin: 'whatsapp_group',
              metadata: {
                groupJid,
                groupName: dbGroup.name,
                campaignId: dbGroup.campaignId,
                ...(isBuyerLeaving ? { isBuyer: true } : {}),
              },
            }).catch(() => {});

            // Suppress plain welcome/goodbye message when a 1x1 funnel is already linked OR when a buyer leaves
            const hasLinkedFunnel = matchingFunnels.length > 0;
            const webOrigin = (process.env.WEB_URL || 'https://zap.fluxohub.tech').replace(/\/+$/, '');
            const { getBrazilDateVars } = await import('../../lib/text-utils.js');
            const msgVars = {
              grupo: dbGroup.name,
              campanha: dbGroup.campaign.name,
              link_grupo: dbGroup.inviteUrl || '',
              link_pesquisa: dbGroup.campaign.surveySlug ? `${webOrigin}/p/${dbGroup.campaign.surveySlug}` : '',
              ...getBrazilDateVars(),
            };
            if (!hasLinkedFunnel && isJoin && dbGroup.campaign.welcomeMessage) {
              const text = renderMessageTemplate(dbGroup.campaign.welcomeMessage, msgVars);
              await evolution.sendText(instanceName, { to: normPhone, text, delayMs: 2500 }).catch(() => {});
            } else if (!hasLinkedFunnel && isLeave && !isBuyerLeaving && dbGroup.campaign.goodbyeMessage) {
              const text = renderMessageTemplate(dbGroup.campaign.goodbyeMessage, msgVars);
              await evolution.sendText(instanceName, { to: normPhone, text, delayMs: 2500 }).catch(() => {});
            }
          }

          if (matchingFunnels.length > 0 && !isBuyerLeaving) {
            const contact =
              existingContactForEvent ||
              (await prisma.contact.create({
                data: {
                  phone: normPhone,
                  origin: 'whatsapp_group',
                  projectId: dbGroup?.campaign.projectId ?? registeredInstance.projectId ?? undefined,
                },
              }));
            for (const f of matchingFunnels) {
              await startFunnelExecution(f.id, contact.id, inst?.id).catch(() => {});
            }
          }
        }

        if (dbGroup && deltaMembers !== 0) {
          const nextCount = Math.max(0, dbGroup.memberCount + deltaMembers);
          const nextIsFull = nextCount >= dbGroup.campaign.maxMembersPerGroup;
          await prisma.whatsappGroup
            .update({
              where: { id: dbGroup.id },
              data: { memberCount: nextCount, isFull: nextIsFull },
            })
            .catch(() => {});
          for (const link of dbGroup.campaign.redirectLinks) {
            await refreshRedirectCache(link.slug).catch(() => {});
          }
          if (isJoin) {
            void requestAutoProvisionIfNeeded(dbGroup.campaignId, 'member_join').catch(() => {});
          }
        }
      }
    }

    const findWaitingExecForPoll = async (
      pollMsgId: string,
      voterPhone: string,
    ) => {
      if (pollMsgId) {
        const waitingForInstance = await prisma.funnelExecution.findMany({
          where: {
            status: 'waiting_reply',
            ...(registeredInstance.projectId
              ? { funnel: { projectId: registeredInstance.projectId } }
              : {}),
          },
          orderBy: { updatedAt: 'desc' },
          take: 250,
          include: { funnel: { select: { instanceId: true } } },
        });
        const byPollId = waitingForInstance.find((ex) => {
          const ctx =
            ex.context && typeof ex.context === 'object' && !Array.isArray(ex.context)
              ? (ex.context as Record<string, unknown>)
              : {};
          const instMatch =
            ctx.instanceId === registeredInstance.id ||
            ex.funnel.instanceId === registeredInstance.id;
          const lp =
            ctx.lastPoll && typeof ctx.lastPoll === 'object'
              ? (ctx.lastPoll as StoredPollContext)
              : undefined;
          return instMatch && lp?.messageId === pollMsgId;
        });
        if (byPollId) return byPollId;
      }

      if (voterPhone) {
        const contact = await findContactByBrPhone(voterPhone);
        if (contact) {
          return prisma.funnelExecution.findFirst({
            where: { contactId: contact.id, status: 'waiting_reply' },
            orderBy: { updatedAt: 'desc' },
            include: { funnel: { select: { instanceId: true } } },
          });
        }
      }
      return null;
    };

    const resolvePollVoteFromItem = async (
      item: EvolutionDataItem,
      pollUpdate: RawPollUpdate | undefined,
      sourceEvent: string,
    ): Promise<{ choice: string; executionId?: string; contactId?: string }> => {
      const topKeys = Object.keys(item || {}).slice(0, 20);
      const keyKeys = item.key && typeof item.key === 'object' ? Object.keys(item.key).slice(0, 15) : [];
      const pollMsgIdHint =
        pollUpdate?.pollCreationMessageKey?.id || item.keyId || item.key?.id || '';
      const rawRemote =
        item.key?.remoteJidAlt ||
        item.key?.participantAlt ||
        item.key?.senderPn ||
        item.key?.remoteJid ||
        item.remoteJid ||
        pollUpdate?.pollCreationMessageKey?.remoteJid ||
        '';
      const voterPhone = normalizeBrPhone(rawRemote);

      const waitingExecution = await findWaitingExecForPoll(pollMsgIdHint, voterPhone);
      if (!pollUpdate) {
        await recordSanitizedPollTrace({
          event: sourceEvent,
          dataIsArray: Array.isArray(body.data),
          topKeys,
          keyKeys,
          fromMe: Boolean(item.key?.fromMe),
          remoteDomain: jidDomain(item.key?.remoteJid || item.remoteJid),
          altDomain: jidDomain(item.key?.remoteJidAlt || item.key?.participantAlt),
          hasPollUpdate: false,
          foundExec: Boolean(waitingExecution),
          reason: 'no_poll_update_object',
        });
        return { choice: '' };
      }

      const execCtx =
        waitingExecution?.context &&
        typeof waitingExecution.context === 'object' &&
        !Array.isArray(waitingExecution.context)
          ? (waitingExecution.context as Record<string, unknown>)
          : {};
      const lastPoll = (execCtx.lastPoll && typeof execCtx.lastPoll === 'object'
        ? execCtx.lastPoll
        : undefined) as StoredPollContext | undefined;
      const choices = Array.isArray(lastPoll?.choices) ? lastPoll.choices : [];

      const rawSelOpts = pollUpdate.vote?.selectedOptions as unknown;
      const firstSel = Array.isArray(rawSelOpts) ? rawSelOpts[0] : undefined;
      const selectedOptionsType = Array.isArray(rawSelOpts)
        ? firstSel === undefined
          ? 'empty'
          : typeof firstSel
        : 'none';
      const selectedOptionsLen = Array.isArray(rawSelOpts) ? rawSelOpts.length : 0;

      const candidatePlain =
        (firstSel && typeof firstSel === 'object' && 'name' in firstSel
          ? String((firstSel as { name?: unknown }).name || '').trim()
          : typeof firstSel === 'string'
            ? firstSel.trim()
            : '') ||
        (typeof pollUpdate.name === 'string' ? pollUpdate.name.trim() : '');

      // Only accept plain text if it actually matches a valid poll choice (never a raw hash/base64 — NO-07)
      const matchedPlain =
        candidatePlain && choices.length > 0
          ? choices.find((c) => c.trim().toLowerCase() === candidatePlain.toLowerCase()) || ''
          : candidatePlain && !/^[A-Za-z0-9+/=]{32,}$/.test(candidatePlain) && !/^[0-9a-f]{40,}$/i.test(candidatePlain)
            ? candidatePlain
            : '';

      if (matchedPlain) {
        await recordSanitizedPollTrace({
          event: sourceEvent,
          dataIsArray: Array.isArray(body.data),
          topKeys,
          keyKeys,
          fromMe: Boolean(item.key?.fromMe),
          hasPollUpdate: true,
          plainMatch: true,
          selectedOptionsLen,
          selectedOptionsType,
          foundExec: Boolean(waitingExecution),
          matched: true,
        });
        return {
          choice: matchedPlain,
          executionId: waitingExecution?.id,
          contactId: waitingExecution?.contactId,
        };
      }

      const encPayload = toByteBuffer(pollUpdate.vote?.encPayload);
      const encIv = toByteBuffer(pollUpdate.vote?.encIv);
      const secretBuf = toByteBuffer(lastPoll?.messageSecret);
      const pollMsgId =
        pollUpdate.pollCreationMessageKey?.id || lastPoll?.messageId || item.keyId || item.key?.id || '';

      const itemPollUpdates = Array.isArray(item.pollUpdates) ? item.pollUpdates : [];
      const pollUpdatesKeys =
        itemPollUpdates[0] && typeof itemPollUpdates[0] === 'object'
          ? Object.keys(itemPollUpdates[0]).slice(0, 12)
          : [];

      if (!encPayload || !encIv || !secretBuf || !pollMsgId || choices.length === 0) {
        await recordSanitizedPollTrace({
          event: sourceEvent,
          dataIsArray: Array.isArray(body.data),
          topKeys,
          keyKeys,
          pollUpdateKeys: Object.keys(pollUpdate).slice(0, 15),
          voteKeys: pollUpdate.vote ? Object.keys(pollUpdate.vote).slice(0, 10) : [],
          selectedOptionsLen,
          selectedOptionsType,
          pollUpdatesLen: itemPollUpdates.length,
          pollUpdatesKeys,
          fromMe: Boolean(item.key?.fromMe),
          remoteDomain: jidDomain(item.key?.remoteJid || item.remoteJid),
          altDomain: jidDomain(item.key?.remoteJidAlt || item.key?.participantAlt),
          bodySenderDomain: jidDomain(body.sender),
          hasEncPayload: Boolean(encPayload),
          encPayloadLen: encPayload?.length || 0,
          hasEncIv: Boolean(encIv),
          encIvLen: encIv?.length || 0,
          hasSecret: Boolean(secretBuf),
          hasPollMsgId: Boolean(pollMsgId),
          foundExec: Boolean(waitingExecution),
          choicesCount: choices.length,
          reason: 'missing_decrypt_context',
        });
        return { choice: '' };
      }

      const instPnJid = registeredInstance.phoneNumber
        ? `${registeredInstance.phoneNumber.replace(/\D/g, '')}@s.whatsapp.net`
        : '';
      // Union all normalized PN/LID JIDs seen in this event so Baileys #2342
      // (PNxPN, LIDxPN, PNxLID, LIDxLID) are all attempted; GCM-128 rejects wrong pairs.
      const allCandidates = Array.from(
        new Set(
          [
            lastPoll?.creatorJid || '',
            pollUpdate.pollCreationMessageKey?.participant || '',
            pollUpdate.pollCreationMessageKey?.remoteJid || '',
            body.sender || '',
            item.sender || '',
            item.senderLid || '',
            instPnJid,
            item.key?.remoteJid || '',
            item.key?.remoteJidAlt || '',
            item.key?.participant || '',
            item.key?.participantAlt || '',
            item.key?.senderPn || '',
            item.key?.senderLid || '',
            item.remoteJid || '',
            voterPhone ? `${voterPhone}@s.whatsapp.net` : '',
          ].filter(Boolean),
        ),
      );

      const diag = decryptPollVoteWithDiagnostics({
        encPayload,
        encIv,
        messageSecret: secretBuf,
        pollMsgId,
        pollCreatorCandidates: allCandidates,
        voterCandidates: allCandidates,
        choices,
      });
      const decrypted = diag.result;

      await recordSanitizedPollTrace({
        event: sourceEvent,
        dataIsArray: Array.isArray(body.data),
        topKeys,
        keyKeys,
        selectedOptionsLen,
        selectedOptionsType,
        pollUpdatesLen: itemPollUpdates.length,
        pollUpdatesKeys,
        fromMe: Boolean(item.key?.fromMe),
        remoteDomain: jidDomain(item.key?.remoteJid || item.remoteJid),
        altDomain: jidDomain(item.key?.remoteJidAlt || item.key?.participantAlt),
        bodySenderDomain: jidDomain(body.sender),
        candidateDomains: Array.from(new Set(allCandidates.map(jidDomain).filter(Boolean))),
        candidateCount: allCandidates.length,
        pairsTried: diag.pairsTried,
        hasEncPayload: true,
        encPayloadLen: encPayload.length,
        hasEncIv: true,
        encIvLen: encIv.length,
        hasSecret: true,
        foundExec: Boolean(waitingExecution),
        matched: Boolean(decrypted),
        failureStage: diag.status,
        plaintextLen: diag.plaintextLen,
        hashesCount: diag.hashesCount,
        matchedCreatorDomain: jidDomain(decrypted?.pollCreatorJid),
        matchedVoterDomain: jidDomain(decrypted?.voterJid),
        reason: decrypted ? 'ok' : diag.status,
      });

      app.log.info(
        {
          event: sourceEvent,
          instanceName,
          matched: Boolean(decrypted),
          stage: diag.status,
        },
        decrypted ? 'Decrypted WhatsApp poll vote' : 'Could not decrypt/match WhatsApp poll vote',
      );

      return {
        choice: decrypted?.matchedChoice || '',
        executionId: waitingExecution?.id,
        contactId: waitingExecution?.contactId,
      };
    };

    const handleGroupPollVote = async (
      item: EvolutionDataItem,
      pollUpdate: RawPollUpdate | undefined,
      sourceEvent: string,
    ): Promise<boolean> => {
      if (!pollUpdate || item.key?.fromMe) return false;
      const pollMsgId =
        pollUpdate.pollCreationMessageKey?.id || item.keyId || item.key?.id || '';
      if (!pollMsgId) return false;

      let ctxRaw: string | null = null;
      try {
        const { redis } = await import('../../lib/redis.js');
        ctxRaw = await redis.get(`poll_ctx:${pollMsgId}`);
      } catch {
        ctxRaw = null;
      }
      if (!ctxRaw) return false;

      let pollCtx: {
        messageId?: string;
        messageSecret?: string;
        creatorJid?: string;
        choices?: string[];
        campaignId?: string;
        groupId?: string;
        groupName?: string;
        question?: string;
        projectId?: string | null;
      };
      try {
        pollCtx = JSON.parse(ctxRaw) as typeof pollCtx;
      } catch {
        return false;
      }
      const choices = Array.isArray(pollCtx.choices)
        ? pollCtx.choices.map((c) => String(c || '').trim()).filter(Boolean)
        : [];
      if (choices.length === 0) return false;

      // Resolve voter strictly from participant fields (never the group JID itself)
      const voterRaw =
        item.key?.participantAlt ||
        item.key?.senderPn ||
        item.key?.participant ||
        item.sender ||
        '';
      const voterPhone = normalizeBrPhone(voterRaw);
      if (!voterPhone || voterPhone.length < 10) return false;

      // Strictly match plain text (`string[]` or `{ name }`) against valid choices — never accept hashes/base64 (NO-07 / ad5ce0e)
      const rawSelOpts = pollUpdate.vote?.selectedOptions as unknown;
      const firstSel = Array.isArray(rawSelOpts) ? rawSelOpts[0] : undefined;
      const candidatePlain =
        (firstSel && typeof firstSel === 'object' && 'name' in firstSel
          ? String((firstSel as { name?: unknown }).name || '').trim()
          : typeof firstSel === 'string'
            ? firstSel.trim()
            : '') ||
        (typeof pollUpdate.name === 'string' ? pollUpdate.name.trim() : '');

      let matchedChoice = candidatePlain
        ? choices.find((c) => c.toLowerCase() === candidatePlain.toLowerCase()) || ''
        : '';

      if (!matchedChoice) {
        const encPayload = toByteBuffer(pollUpdate.vote?.encPayload);
        const encIv = toByteBuffer(pollUpdate.vote?.encIv);
        const secretBuf = toByteBuffer(pollCtx.messageSecret);
        if (encPayload && encIv && secretBuf) {
          const instPnJid = registeredInstance.phoneNumber
            ? `${registeredInstance.phoneNumber.replace(/\D/g, '')}@s.whatsapp.net`
            : '';
          const allCandidates = Array.from(
            new Set(
              [
                pollCtx.creatorJid || '',
                pollUpdate.pollCreationMessageKey?.participant || '',
                pollUpdate.pollCreationMessageKey?.remoteJid || '',
                body.sender || '',
                item.sender || '',
                item.senderLid || '',
                instPnJid,
                item.key?.participant || '',
                item.key?.participantAlt || '',
                item.key?.senderPn || '',
                item.key?.senderLid || '',
                `${voterPhone}@s.whatsapp.net`,
              ].filter(Boolean),
            ),
          );
          const diag = decryptPollVoteWithDiagnostics({
            encPayload,
            encIv,
            messageSecret: secretBuf,
            pollMsgId,
            pollCreatorCandidates: allCandidates,
            voterCandidates: allCandidates,
            choices,
          });
          matchedChoice = diag.result?.matchedChoice || '';
        }
      }

      if (!matchedChoice) return false;

      const existing = await findContactByBrPhone(voterPhone);
      const scopedProjectId = pollCtx.projectId ?? registeredInstance.projectId ?? null;
      // MUST-16 safety: never mutate a contact belonging to another project
      if (existing && scopedProjectId && existing.projectId && existing.projectId !== scopedProjectId) {
        return false;
      }

      const contact = existing
        ? await prisma.contact.update({
            where: { id: existing.id },
            data: { lastEventAt: new Date() },
          })
        : await prisma.contact.create({
            data: {
              projectId: scopedProjectId ?? undefined,
              phone: voterPhone,
              origin: 'group_poll_vote',
              lastEventAt: new Date(),
            },
          });

      await trackLeadEvent({
        contactId: contact.id,
        eventType: 'group_poll_vote',
        title: `Votou na enquete do grupo${pollCtx.groupName ? ` (${pollCtx.groupName})` : ''}: "${matchedChoice.slice(0, 80)}"`,
        origin: 'whatsapp_group_poll',
        metadata: {
          campaignId: pollCtx.campaignId,
          groupId: pollCtx.groupId,
          groupName: pollCtx.groupName,
          question: pollCtx.question,
          choice: matchedChoice,
          sourceEvent: sourceEvent,
        },
      }).catch(() => {});

      const { applyLeadScoreDelta } = await import('../leads/lead-scoring.service.js');
      await applyLeadScoreDelta(contact.id, 8, {
        eventType: 'message_received',
        bucket: 'engagement',
      }).catch(() => {});

      const { triggerFunnelsByEvent } = await import('../funnels/funnel-engine.js');
      await triggerFunnelsByEvent('group_poll_vote', contact.id, matchedChoice, 0, {
        projectId: scopedProjectId,
        campaignId: pollCtx.campaignId,
      }).catch(() => {});

      return true;
    };

    // 2b. Messages Update (Evolution API v2 poll vote updates — supports array data, @g.us & fromMe poll key)
    if (event.includes('messages.update') || event.includes('poll')) {
      for (const item of dataItems) {
        const updates = [
          ...(Array.isArray(item.pollUpdates) ? item.pollUpdates : []),
          ...(Array.isArray(item.update?.pollUpdates) ? item.update.pollUpdates : []),
          ...(item.message?.pollUpdateMessage ? [item.message.pollUpdateMessage] : []),
        ];
        if (updates.length === 0) {
          if (event.includes('poll') || item.update) {
            await recordSanitizedPollTrace({
              event,
              dataIsArray: Array.isArray(body.data),
              topKeys: Object.keys(item).slice(0, 20),
              updateKeys: item.update ? Object.keys(item.update).slice(0, 15) : [],
              hasPollUpdate: false,
              reason: 'messages_update_without_poll_updates',
            });
          }
          continue;
        }
        const rawRemote = item.key?.remoteJid || item.remoteJid || '';
        const lastUpdate = updates[updates.length - 1];
        if (rawRemote.endsWith('@g.us')) {
          await handleGroupPollVote(item, lastUpdate, event).catch(() => {});
          continue;
        }

        const resolved = await resolvePollVoteFromItem(item, lastUpdate, event);
        if (resolved.choice && resolved.executionId && resolved.contactId) {
          await trackLeadEvent({
            contactId: resolved.contactId,
            eventType: 'message_received',
            title: `Votou na enquete: "${resolved.choice.slice(0, 80)}"`,
            origin: 'whatsapp_poll',
            metadata: { text: resolved.choice, sourceEvent: event },
          }).catch(() => {});
          await stepFunnelExecution(resolved.executionId, resolved.choice);
        }
      }
    }

    // 3. Messages Upsert (Automation Group Commands + Group Anti-Spam + 1x1 Funnel Engine)
    if (event.includes('messages.upsert') && dataItems.length > 0) {
      const { redis } = await import('../../lib/redis.js');
      for (const item of dataItems) {
        if (!item.key) continue;

        if (item.key.id) {
          const dedupeKey = buildEvolutionDedupeKey(event, item.key.id, item);
          try {
            const acquired = await redis.set(dedupeKey, '1', 'EX', 300, 'NX');
            if (!acquired) continue;
          } catch {
            // Skip dedupe if Redis is temporarily unavailable to avoid dropping legit messages
          }
        }

        const remoteJid = item.key.remoteJid || '';
        const isGroup = remoteJid.endsWith('@g.us');
        const msgAny = item.message as Record<string, unknown> | undefined;
        const upsertPollUpdates = Array.isArray(item.pollUpdates) ? item.pollUpdates : [];
        const pollUpdate = (msgAny?.pollUpdateMessage ||
          item.message?.pollUpdateMessage ||
          (upsertPollUpdates.length > 0 ? upsertPollUpdates[upsertPollUpdates.length - 1] : undefined)) as
          | RawPollUpdate
          | undefined;
        const pollResolved = pollUpdate
          ? await resolvePollVoteFromItem(item, pollUpdate, event)
          : { choice: '' };
        const pollChoice = pollResolved.choice;
        if (pollUpdate && !item.key.fromMe && !isGroup && pollChoice && pollResolved.executionId && pollResolved.contactId) {
          await trackLeadEvent({
            contactId: pollResolved.contactId,
            eventType: 'message_received',
            title: `Votou na enquete: "${pollChoice.slice(0, 80)}"`,
            origin: 'whatsapp_poll',
            metadata: { text: pollChoice, sourceEvent: event },
          }).catch(() => {});
          await stepFunnelExecution(pollResolved.executionId, pollChoice);
          continue;
        }
        const hasAudio = Boolean(msgAny?.audioMessage);
        const hasMedia = Boolean(
          msgAny?.imageMessage ||
            msgAny?.audioMessage ||
            msgAny?.videoMessage ||
            msgAny?.documentMessage ||
            msgAny?.stickerMessage,
        );
        const text = (
          item.message?.conversation ||
          item.message?.extendedTextMessage?.text ||
          item.message?.imageMessage?.caption ||
          item.message?.videoMessage?.caption ||
          pollChoice ||
          ''
        ).trim();

        if (remoteJid === AUTOMATION_GROUP_JID && instanceName && (text || hasAudio)) {
          const senderPhone = normalizeBrPhone(
            item.key.participantAlt || item.key.senderPn || item.key.participant || '',
          );
          await handleAutomationGroupCommand({
            instanceToken: instanceName,
            groupJid: remoteJid,
            messageId: item.key.id || '',
            fromMe: Boolean(item.key.fromMe),
            senderPhone: senderPhone || undefined,
            text,
            hasAudio,
          }).catch((err) => app.log.error({ err }, 'Automation group command failed'));
        }

        if (!item.key.fromMe && isGroup && instanceName) {
          const senderPhone = normalizeBrPhone(item.key.participant || '');
          if (senderPhone) {
            const dbGroup = await prisma.whatsappGroup.findFirst({
              where: { groupJid: remoteJid },
              include: {
                campaign: { include: { instance: { select: { id: true, phoneNumber: true } } } },
              },
            });
            if (dbGroup && dbGroup.campaign.antiSpamEnabled) {
              const adminPhones = await collectAllCampaignAdminPhones(dbGroup.campaign);
              const whitelistSet = new Set([
                ...dbGroup.campaign.whitelistPhones.map((p) => normalizeBrPhone(p)),
                ...adminPhones,
              ]);
              const isWhitelisted = whitelistSet.has(senderPhone);
              const isBlacklisted = dbGroup.campaign.blacklistPhones
                .map((p) => normalizeBrPhone(p))
                .includes(senderPhone);
              const hasLink = URL_REGEX.test(text);
              if (!isWhitelisted && (isBlacklisted || hasLink || dbGroup.isClosed)) {
                await evolution.removeGroupParticipant(instanceName, remoteJid, senderPhone).catch(() => {});
                await trackLeadEvent({
                  phone: senderPhone,
                  eventType: 'spam_removed',
                  title: `Removido pela Guardiã de ${dbGroup.name}`,
                  origin: 'guardian_anti_spam',
                  metadata: {
                    groupJid: remoteJid,
                    campaignId: dbGroup.campaignId,
                    reason: isBlacklisted ? 'blacklist' : hasLink ? 'spam_link' : 'closed_group',
                  },
                }).catch(() => {});
              }
            }
          }
        } else if (!item.key.fromMe && !isGroup && (text || hasMedia)) {
          const phone = normalizeBrPhone(
            item.key.remoteJidAlt || item.key.participantAlt || item.key.senderPn || remoteJid,
          );
          if (phone) {
            const existingContact = await findContactByBrPhone(phone);
            const isNewContact = !existingContact;
            const msgTracking = text ? extractTrackingFromMessage(text) : {};
            const contact = existingContact
              ? await prisma.contact.update({
                  where: { id: existingContact.id },
                  data: {
                    ...(item.pushName && !existingContact.name ? { name: item.pushName } : {}),
                    lastEventAt: new Date(),
                    ...(msgTracking.utmSource && !existingContact.utmSource ? { utmSource: msgTracking.utmSource } : {}),
                    ...(msgTracking.utmMedium && !existingContact.utmMedium ? { utmMedium: msgTracking.utmMedium } : {}),
                    ...(msgTracking.utmCampaign && !existingContact.utmCampaign ? { utmCampaign: msgTracking.utmCampaign } : {}),
                  },
                })
              : await prisma.contact.create({
                  data: {
                    projectId: registeredInstance.projectId ?? undefined,
                    phone,
                    name: item.pushName,
                    origin: msgTracking.utmSource ? 'whatsapp_utm_msg' : 'whatsapp_direct',
                    utmSource: msgTracking.utmSource,
                    utmMedium: msgTracking.utmMedium,
                    utmCampaign: msgTracking.utmCampaign,
                    lastEventAt: new Date(),
                  },
                });

            const eventPreview = text || '[mídia recebida]';
            await trackLeadEvent({
              contactId: contact.id,
              eventType: 'message_received',
              title: `Mensagem recebida: "${eventPreview.slice(0, 80)}${eventPreview.length > 80 ? '...' : ''}"`,
              origin: msgTracking.utmSource ? 'whatsapp_utm_msg' : 'whatsapp_direct',
              tracking: msgTracking,
              metadata: { text, hasMedia },
            }).catch(() => {});

            const waitingExecution = await prisma.funnelExecution.findFirst({
              where: {
                contactId: contact.id,
                status: 'waiting_reply',
                ...(registeredInstance.projectId
                  ? { funnel: { projectId: registeredInstance.projectId } }
                  : {}),
              },
              orderBy: { updatedAt: 'desc' },
            });

            if (waitingExecution) {
              await stepFunnelExecution(waitingExecution.id, eventPreview);
            } else {
              const candidateFunnels = await prisma.funnel.findMany({
                where: {
                  active: true,
                  triggerType: { in: ['keyword', 'welcome', 'media_fallback', 'default_fallback'] },
                  ...(registeredInstance.projectId ? { projectId: registeredInstance.projectId } : {}),
                },
                orderBy: [{ priority: 'asc' }, { updatedAt: 'desc' }],
              });

              // Hierarquia estrita: 1) Palavra-chave (suporta lista separada por vírgula) -> 2) Boas-vindas -> 3) Mídia -> 4) Resposta padrão
              let matched = text
                ? candidateFunnels.find(
                    (f) => f.triggerType === 'keyword' && matchesKeywordList(text, f.triggerKey),
                  )
                : undefined;

              if (!matched && isNewContact) {
                matched = candidateFunnels.find((f) => f.triggerType === 'welcome');
              }
              if (!matched && hasMedia && !text) {
                matched = candidateFunnels.find((f) => f.triggerType === 'media_fallback');
              }
              if (!matched) {
                matched = candidateFunnels.find(
                  (f) =>
                    f.triggerType === 'default_fallback' ||
                    (f.triggerType === 'keyword' && !f.triggerKey?.trim()),
                );
              }

              if (matched) {
                const inst = instanceName
                  ? await prisma.instance.findFirst({ where: { apiToken: instanceName } })
                  : null;
                await startFunnelExecution(matched.id, contact.id, inst?.id);
              }
            }
          }
        }
      }
    }

    return reply.code(200).send({ received: true });
  });
}
