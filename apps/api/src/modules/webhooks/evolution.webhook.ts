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
  decryptPollVoteOption,
  toByteBuffer,
  type StoredPollContext,
} from './poll-crypto.js';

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

interface EvolutionWebhookPayload {
  event?: string;
  instance?: string;
  data?: {
    state?: string;
    statusReason?: number;
    id?: string;
    action?: string;
    participants?: string[];
    remoteJid?: string;
    key?: {
      id?: string;
      remoteJid?: string;
      remoteJidAlt?: string;
      fromMe?: boolean;
      participant?: string;
      participantAlt?: string;
      senderPn?: string;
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
  };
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
    const data = body.data || {};

    if (!instanceName) {
      return reply.code(200).send({ ignored: true, reason: 'missing_instance' });
    }

    const registeredInstance = await prisma.instance.findFirst({
      where: { apiToken: instanceName, provider: 'evolution' },
      select: { id: true, apiToken: true, phoneNumber: true },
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
          where: { active: true, triggerType: targetTrigger },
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

          if (dbGroup) {
            await trackLeadEvent({
              phone: normPhone,
              eventType: targetTrigger,
              title: isJoin
                ? `Entrou no grupo ${dbGroup.name}`
                : `Saiu do grupo ${dbGroup.name}`,
              origin: 'whatsapp_group',
              metadata: {
                groupJid,
                groupName: dbGroup.name,
                campaignId: dbGroup.campaignId,
              },
            }).catch(() => {});

            // Suppress plain welcome/goodbye message when a 1x1 funnel is already linked to avoid double-send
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
            } else if (!hasLinkedFunnel && isLeave && dbGroup.campaign.goodbyeMessage) {
              const text = renderMessageTemplate(dbGroup.campaign.goodbyeMessage, msgVars);
              await evolution.sendText(instanceName, { to: normPhone, text, delayMs: 2500 }).catch(() => {});
            }
          }

          if (matchingFunnels.length > 0) {
            const existing = await findContactByBrPhone(normPhone);
            const contact =
              existing ||
              (await prisma.contact.create({ data: { phone: normPhone, origin: 'whatsapp_group' } }));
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

    const resolvePollVoteChoice = async (
      pollUpdate: RawPollUpdate | undefined,
      sourceEvent: string,
    ): Promise<string> => {
      if (!pollUpdate) return '';
      const plain =
        pollUpdate.vote?.selectedOptions?.[0]?.name?.trim() ||
        (typeof pollUpdate.name === 'string' ? pollUpdate.name.trim() : '');
      if (plain) return plain;

      const encPayload = toByteBuffer(pollUpdate.vote?.encPayload);
      const encIv = toByteBuffer(pollUpdate.vote?.encIv);
      const rawRemote =
        data.key?.remoteJidAlt ||
        data.key?.participantAlt ||
        data.key?.senderPn ||
        data.key?.remoteJid ||
        data.remoteJid ||
        pollUpdate.pollCreationMessageKey?.remoteJid ||
        '';
      const voterPhone = normalizeBrPhone(rawRemote);
      const contact = voterPhone ? await findContactByBrPhone(voterPhone) : null;
      const waitingExecution = contact
        ? await prisma.funnelExecution.findFirst({
            where: { contactId: contact.id, status: 'waiting_reply' },
            orderBy: { updatedAt: 'desc' },
          })
        : null;

      const execCtx =
        waitingExecution?.context &&
        typeof waitingExecution.context === 'object' &&
        !Array.isArray(waitingExecution.context)
          ? (waitingExecution.context as Record<string, unknown>)
          : {};
      const lastPoll = (execCtx.lastPoll && typeof execCtx.lastPoll === 'object'
        ? execCtx.lastPoll
        : undefined) as StoredPollContext | undefined;

      const secretBuf = toByteBuffer(lastPoll?.messageSecret);
      const pollMsgId =
        pollUpdate.pollCreationMessageKey?.id || lastPoll?.messageId || '';
      const choices = Array.isArray(lastPoll?.choices) ? lastPoll.choices : [];

      if (!encPayload || !encIv || !secretBuf || !pollMsgId || choices.length === 0) {
        app.log.info(
          {
            event: sourceEvent,
            instanceName,
            hasEncPayload: Boolean(encPayload),
            hasEncIv: Boolean(encIv),
            hasSecret: Boolean(secretBuf),
            hasPollMsgId: Boolean(pollMsgId),
            hasWaitingExecution: Boolean(waitingExecution),
          },
          'Poll vote received without sufficient context to decrypt',
        );
        return '';
      }

      const instPnJid = registeredInstance.phoneNumber
        ? `${registeredInstance.phoneNumber.replace(/\D/g, '')}@s.whatsapp.net`
        : '';
      const pollCreatorCandidates = [
        lastPoll?.creatorJid || '',
        pollUpdate.pollCreationMessageKey?.participant || '',
        instPnJid,
      ].filter(Boolean);
      const voterCandidates = [
        data.key?.remoteJid || '',
        data.key?.remoteJidAlt || '',
        data.key?.participant || '',
        data.key?.participantAlt || '',
        data.key?.senderPn || '',
        voterPhone ? `${voterPhone}@s.whatsapp.net` : '',
      ].filter(Boolean);

      const decrypted = decryptPollVoteOption({
        encPayload,
        encIv,
        messageSecret: secretBuf,
        pollMsgId,
        pollCreatorCandidates,
        voterCandidates,
        choices,
      });

      app.log.info(
        {
          event: sourceEvent,
          instanceName,
          matched: Boolean(decrypted),
        },
        decrypted ? 'Decrypted WhatsApp poll vote' : 'Could not decrypt/match WhatsApp poll vote',
      );
      return decrypted?.matchedChoice || '';
    };

    // 2b. Messages Update (Evolution API v2 poll vote updates)
    if (event.includes('messages.update')) {
      const updates = [
        ...(Array.isArray(data.pollUpdates) ? data.pollUpdates : []),
        ...(Array.isArray(data.update?.pollUpdates) ? data.update.pollUpdates : []),
      ];
      if (updates.length > 0 && !data.key?.fromMe) {
        const rawRemote =
          data.key?.remoteJidAlt ||
          data.key?.participantAlt ||
          data.key?.senderPn ||
          data.key?.remoteJid ||
          data.remoteJid ||
          '';
        if (!rawRemote.endsWith('@g.us')) {
          const phone = normalizeBrPhone(rawRemote);
          if (phone) {
            const matchedChoice = await resolvePollVoteChoice(updates[updates.length - 1], event);
            if (matchedChoice) {
              const contact = await findContactByBrPhone(phone);
              if (contact) {
                const waitingExecution = await prisma.funnelExecution.findFirst({
                  where: { contactId: contact.id, status: 'waiting_reply' },
                  orderBy: { updatedAt: 'desc' },
                });
                if (waitingExecution) {
                  await trackLeadEvent({
                    contactId: contact.id,
                    eventType: 'message_received',
                    title: `Votou na enquete: "${matchedChoice.slice(0, 80)}"`,
                    origin: 'whatsapp_poll',
                    metadata: { text: matchedChoice, sourceEvent: event },
                  }).catch(() => {});
                  await stepFunnelExecution(waitingExecution.id, matchedChoice);
                }
              }
            }
          }
        }
      }
    }

    // 3. Messages Upsert (Automation Group Commands + Group Anti-Spam + 1x1 Funnel Engine)
    if (event.includes('messages.upsert') && data.key) {
      const remoteJid = data.key.remoteJid || '';
      const isGroup = remoteJid.endsWith('@g.us');
      const msgAny = data.message as Record<string, unknown> | undefined;
      const pollUpdate = (msgAny?.pollUpdateMessage || data.message?.pollUpdateMessage) as
        | RawPollUpdate
        | undefined;
      const pollChoice = pollUpdate
        ? await resolvePollVoteChoice(pollUpdate, event)
        : '';
      const hasAudio = Boolean(msgAny?.audioMessage);
      const hasMedia = Boolean(
        msgAny?.imageMessage ||
          msgAny?.audioMessage ||
          msgAny?.videoMessage ||
          msgAny?.documentMessage ||
          msgAny?.stickerMessage,
      );
      const text = (
        data.message?.conversation ||
        data.message?.extendedTextMessage?.text ||
        data.message?.imageMessage?.caption ||
        data.message?.videoMessage?.caption ||
        pollChoice ||
        ''
      ).trim();

      if (remoteJid === AUTOMATION_GROUP_JID && instanceName && (text || hasAudio)) {
        await handleAutomationGroupCommand({
          instanceToken: instanceName,
          groupJid: remoteJid,
          messageId: data.key.id || '',
          fromMe: Boolean(data.key.fromMe),
          text,
          hasAudio,
        }).catch((err) => app.log.error({ err }, 'Automation group command failed'));
      }

      if (!data.key.fromMe && isGroup && instanceName) {
        const senderPhone = normalizeBrPhone(data.key.participant || '');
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
      } else if (!data.key.fromMe && !isGroup && (text || hasMedia)) {
        const phone = normalizeBrPhone(
          data.key.remoteJidAlt || data.key.participantAlt || data.key.senderPn || remoteJid,
        );
        if (phone) {
          const existingContact = await findContactByBrPhone(phone);
          const isNewContact = !existingContact;
          const msgTracking = text ? extractTrackingFromMessage(text) : {};
          const contact = existingContact
            ? await prisma.contact.update({
                where: { id: existingContact.id },
                data: {
                  ...(data.pushName && !existingContact.name ? { name: data.pushName } : {}),
                  lastEventAt: new Date(),
                  ...(msgTracking.utmSource && !existingContact.utmSource ? { utmSource: msgTracking.utmSource } : {}),
                  ...(msgTracking.utmMedium && !existingContact.utmMedium ? { utmMedium: msgTracking.utmMedium } : {}),
                  ...(msgTracking.utmCampaign && !existingContact.utmCampaign ? { utmCampaign: msgTracking.utmCampaign } : {}),
                },
              })
            : await prisma.contact.create({
                data: {
                  phone,
                  name: data.pushName,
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
            where: { contactId: contact.id, status: 'waiting_reply' },
            orderBy: { updatedAt: 'desc' },
          });

          if (waitingExecution) {
            await stepFunnelExecution(waitingExecution.id, eventPreview);
          } else {
            const candidateFunnels = await prisma.funnel.findMany({
              where: {
                active: true,
                triggerType: { in: ['keyword', 'welcome', 'media_fallback', 'default_fallback'] },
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

    return reply.code(200).send({ received: true });
  });
}
