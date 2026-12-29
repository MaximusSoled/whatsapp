import type { FastifyInstance } from 'fastify';
import { prisma } from '../../lib/prisma.js';
import { renderMessageTemplate } from '../../lib/text-utils.js';
import { findContactByBrPhone, matchesKeywordList, normalizeBrPhone } from '../../lib/phone-utils.js';
import { UazapiProvider } from '../../providers/uazapi.provider.js';
import { startFunnelExecution, stepFunnelExecution } from '../funnels/funnel-engine.js';
import { extractTrackingFromMessage, trackLeadEvent } from '../leads/tracking.service.js';
import { refreshRedirectCache } from '../redirector/redirector.service.js';
import {
  collectAllCampaignAdminPhones,
  requestAutoProvisionIfNeeded,
} from '../campaigns/auto-provision.service.js';
import { verifyWebhookSecret } from './webhook-auth.js';

interface UazapiWebhookPayload {
  event?: string;
  EventType?: string;
  token?: string;
  instance?: {
    id?: string;
    token?: string;
    status?: string;
    owner?: string;
  };
  status?: {
    connected?: boolean;
    loggedIn?: boolean;
  };
  message?: {
    chatid?: string;
    sender?: string;
    senderName?: string;
    text?: string;
    messageType?: string;
    mediaType?: string;
    fromMe?: boolean;
    isGroup?: boolean;
  };
  group?: {
    jid?: string;
    action?: string;
    participants?: string[];
  };
}

const uazapi = new UazapiProvider();
const URL_REGEX = /(https?:\/\/|chat\.whatsapp\.com\/|wa\.me\/)/i;

export async function uazapiWebhookRoutes(app: FastifyInstance) {
  app.post('/api/webhooks/uazapi', async (request, reply) => {
    if (!verifyWebhookSecret(request, reply, ['UAZAPI_WEBHOOK_SECRET'])) {
      return;
    }

    const body = (request.body || {}) as UazapiWebhookPayload;
    const eventType = (body.EventType || body.event || '').toLowerCase();
    const token = (body.token || body.instance?.token || '').trim();

    if (!token) {
      return reply.code(200).send({ ignored: true, reason: 'missing_token' });
    }

    const registeredInstance = await prisma.instance.findFirst({
      where: { apiToken: token, provider: 'uazapi' },
      select: { id: true, phoneNumber: true, projectId: true },
    });

    if (!registeredInstance) {
      app.log.warn({ eventType }, 'Ignoring Uazapi webhook for unregistered token');
      return reply.code(200).send({ ignored: true, reason: 'unknown_instance' });
    }

    app.log.info({ eventType, instanceId: registeredInstance.id }, 'Received Uazapi webhook');

    // 1. Connection status sync
    if (eventType.includes('connection') || body.status || body.instance?.status) {
      const isConnected =
        Boolean(body.status?.connected) ||
        Boolean(body.status?.loggedIn) ||
        body.instance?.status === 'connected';

      await prisma.instance.update({
        where: { id: registeredInstance.id },
        data: {
          status: isConnected ? 'connected' : 'disconnected',
          ...(body.instance?.owner ? { phoneNumber: normalizeBrPhone(body.instance.owner) } : {}),
          lastSeenAt: isConnected ? new Date() : undefined,
        },
      });
    }

    // 2. Group participant join/leave (Rotation + Auto-Provision + Welcome/Goodbye + 1x1 Funnels + Blacklist)
    if (token && body.group?.jid && Array.isArray(body.group.participants)) {
      const groupJid = body.group.jid;
      const dbGroup = await prisma.whatsappGroup.findFirst({
        where: { groupJid },
        include: {
          campaign: {
            include: { redirectLinks: true, instance: { select: { id: true, phoneNumber: true } } },
          },
        },
      });

      const action = (body.group.action || eventType).toLowerCase();
      const isJoin = action.includes('add') || action.includes('join');
      const isLeave = action.includes('remove') || action.includes('leave');

      if (isJoin || isLeave) {
        const validPhones = Array.from(
          new Set(
            body.group.participants
              .map((raw) => normalizeBrPhone(String(raw)))
              .filter((p) => p.length >= 10),
          ),
        );

        const targetTrigger = isJoin ? 'group_join' : 'group_leave';
        const candidateFunnels = await prisma.funnel.findMany({
          where: {
            active: true,
            triggerType: targetTrigger,
            ...(registeredInstance.projectId ? { projectId: registeredInstance.projectId } : {}),
          },
        });
        const matchingFunnels = candidateFunnels.filter(
          (f) =>
            f.triggerKey === groupJid ||
            (dbGroup && f.campaignId === dbGroup.campaignId) ||
            (dbGroup && !f.campaignId && !f.triggerKey),
        );

        let deltaMembers = 0;

        for (const phone of validPhones) {
          if (
            isJoin &&
            dbGroup?.campaign.blacklistPhones.map((p) => normalizeBrPhone(p)).includes(phone)
          ) {
            await uazapi.removeGroupParticipant(token, dbGroup.groupJid, phone).catch(() => {});
            await trackLeadEvent({
              phone,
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
              phone,
              eventType: targetTrigger,
              title: isJoin
                ? `Entrou no grupo ${dbGroup.name}`
                : `Saiu do grupo ${dbGroup.name}`,
              origin: 'whatsapp_group',
              metadata: {
                groupJid: dbGroup.groupJid,
                groupName: dbGroup.name,
                campaignId: dbGroup.campaignId,
              },
            }).catch(() => {});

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
            const existingLeaveContact = isLeave ? await findContactByBrPhone(phone) : null;
            const isBuyerLeave = Boolean(
              existingLeaveContact &&
                ((Array.isArray(existingLeaveContact.tags) &&
                  existingLeaveContact.tags.some((t) => String(t).trim().toLowerCase() === 'comprador')) ||
                  (typeof existingLeaveContact.ltvCents === 'number' && existingLeaveContact.ltvCents > 0)),
            );

            if (!hasLinkedFunnel && isJoin && dbGroup.campaign.welcomeMessage) {
              const text = renderMessageTemplate(dbGroup.campaign.welcomeMessage, msgVars);
              await uazapi.sendText(token, { to: phone, text, delayMs: 2500 }).catch(() => {});
            } else if (!hasLinkedFunnel && isLeave && dbGroup.campaign.goodbyeMessage && !isBuyerLeave) {
              const text = renderMessageTemplate(dbGroup.campaign.goodbyeMessage, msgVars);
              await uazapi.sendText(token, { to: phone, text, delayMs: 2500 }).catch(() => {});
            }
          }

          if (matchingFunnels.length > 0) {
            const existing = await findContactByBrPhone(phone);
            const contact =
              existing ||
              (await prisma.contact.create({
                data: {
                  phone,
                  origin: 'whatsapp_group',
                  projectId: dbGroup?.campaign.projectId ?? registeredInstance.projectId ?? undefined,
                },
              }));
            for (const f of matchingFunnels) {
              await startFunnelExecution(f.id, contact.id, registeredInstance.id).catch(() => {});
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

    // 3. Guardiã Anti-Golpe (Group messages moderation)
    if (token && body.message && body.message.isGroup && !body.message.fromMe) {
      const groupJid = body.message.chatid || '';
      const senderPhone = normalizeBrPhone(body.message.sender || '');
      const text = body.message.text || '';

      if (groupJid && senderPhone) {
        const dbGroup = await prisma.whatsappGroup.findFirst({
          where: { groupJid },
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
            await uazapi.removeGroupParticipant(token, groupJid, senderPhone).catch(() => {});
            await trackLeadEvent({
              phone: senderPhone,
              eventType: 'spam_removed',
              title: `Removido pela Guardiã de ${dbGroup.name}`,
              origin: 'guardian_anti_spam',
              metadata: {
                groupJid,
                campaignId: dbGroup.campaignId,
                reason: isBlacklisted ? 'blacklist' : hasLink ? 'spam_link' : 'closed_group',
              },
            }).catch(() => {});
          }
        }
      }
    }

    // 4. Incoming 1x1 message for Funnel Engine (Full Evolution Parity)
    if (body.message && !body.message.fromMe && !body.message.isGroup) {
      const rawSender = body.message.sender || body.message.chatid || '';
      const phone = normalizeBrPhone(rawSender);
      const text = (body.message.text || '').trim();
      const rawMsgType = String(body.message.mediaType || body.message.messageType || '').toLowerCase();
      const hasMedia =
        /image|video|audio|ptt|document|sticker|media/.test(rawMsgType) &&
        rawMsgType !== 'extendedtextmessage';

      if (phone && (text || hasMedia)) {
        const existingContact = await findContactByBrPhone(phone);
        const isNewContact = !existingContact;
        const msgTracking = text ? extractTrackingFromMessage(text) : {};

        const contact = existingContact
          ? await prisma.contact.update({
              where: { id: existingContact.id },
              data: {
                ...(body.message.senderName && !existingContact.name
                  ? { name: body.message.senderName }
                  : {}),
                lastEventAt: new Date(),
                ...(msgTracking.utmSource && !existingContact.utmSource
                  ? { utmSource: msgTracking.utmSource }
                  : {}),
                ...(msgTracking.utmMedium && !existingContact.utmMedium
                  ? { utmMedium: msgTracking.utmMedium }
                  : {}),
                ...(msgTracking.utmCampaign && !existingContact.utmCampaign
                  ? { utmCampaign: msgTracking.utmCampaign }
                  : {}),
              },
            })
          : await prisma.contact.create({
              data: {
                projectId: registeredInstance.projectId ?? undefined,
                phone,
                name: body.message.senderName,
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
              ...(registeredInstance.projectId ? { projectId: registeredInstance.projectId } : {}),
            },
            orderBy: [{ priority: 'asc' }, { updatedAt: 'desc' }],
          });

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
            await startFunnelExecution(matched.id, contact.id, registeredInstance.id);
          }
        }
      }
    }

    return reply.code(200).send({ received: true });
  });
}
