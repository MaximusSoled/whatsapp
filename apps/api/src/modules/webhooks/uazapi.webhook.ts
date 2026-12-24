import type { FastifyInstance } from 'fastify';
import { prisma } from '../../lib/prisma.js';
import { renderMessageTemplate } from '../../lib/text-utils.js';
import { UazapiProvider } from '../../providers/uazapi.provider.js';
import { startFunnelExecution, stepFunnelExecution } from '../funnels/funnel-engine.js';
import { extractTrackingFromMessage, trackLeadEvent } from '../leads/tracking.service.js';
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
    text?: string;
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
      select: { id: true },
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
          phoneNumber: body.instance?.owner,
          lastSeenAt: isConnected ? new Date() : undefined,
        },
      });
    }

    // 2. Group participant join/leave (Boas-vindas e Saída Automática + Blacklist)
    if (token && body.group?.jid && Array.isArray(body.group.participants)) {
      const dbGroup = await prisma.whatsappGroup.findFirst({
        where: { groupJid: body.group.jid },
        include: { campaign: true },
      });

      if (dbGroup) {
        const action = (body.group.action || eventType).toLowerCase();
        const isJoin = action.includes('add') || action.includes('join');
        const isLeave = action.includes('remove') || action.includes('leave');

        for (const rawParticipant of body.group.participants) {
          const phone = String(rawParticipant).replace(/@.*$/, '').replace(/\D/g, '');
          if (!phone) continue;

          if (isJoin && dbGroup.campaign.blacklistPhones.includes(phone)) {
            await uazapi.removeGroupParticipant(token, dbGroup.groupJid, phone).catch(() => {});
            continue;
          }

          if (isJoin) {
            await trackLeadEvent({
              phone,
              eventType: 'group_join',
              title: `Entrou no grupo ${dbGroup.name}`,
              origin: 'whatsapp_group',
              metadata: { groupJid: dbGroup.groupJid, groupName: dbGroup.name, campaignId: dbGroup.campaignId },
            }).catch(() => {});
          } else if (isLeave) {
            await trackLeadEvent({
              phone,
              eventType: 'group_leave',
              title: `Saiu do grupo ${dbGroup.name}`,
              origin: 'whatsapp_group',
              metadata: { groupJid: dbGroup.groupJid, groupName: dbGroup.name, campaignId: dbGroup.campaignId },
            }).catch(() => {});
          }

          if (isJoin && dbGroup.campaign.welcomeMessage) {
            const text = renderMessageTemplate(dbGroup.campaign.welcomeMessage, {
              grupo: dbGroup.name,
            });
            await uazapi.sendText(token, { to: phone, text, delayMs: 2500 }).catch(() => {});
          } else if (isLeave && dbGroup.campaign.goodbyeMessage) {
            const text = renderMessageTemplate(dbGroup.campaign.goodbyeMessage, {
              grupo: dbGroup.name,
            });
            await uazapi.sendText(token, { to: phone, text, delayMs: 2500 }).catch(() => {});
          }
        }
      }
    }

    // 3. Guardiã Anti-Golpe (Group messages moderation)
    if (token && body.message && body.message.isGroup && !body.message.fromMe) {
      const groupJid = body.message.chatid || '';
      const senderPhone = (body.message.sender || '').replace(/@.*$/, '').replace(/\D/g, '');
      const text = body.message.text || '';

      if (groupJid && senderPhone) {
        const dbGroup = await prisma.whatsappGroup.findFirst({
          where: { groupJid },
          include: { campaign: true },
        });

        if (dbGroup && dbGroup.campaign.antiSpamEnabled) {
          const isWhitelisted = dbGroup.campaign.whitelistPhones.includes(senderPhone);
          const isBlacklisted = dbGroup.campaign.blacklistPhones.includes(senderPhone);
          const hasLink = URL_REGEX.test(text);

          if (!isWhitelisted && (isBlacklisted || hasLink || dbGroup.isClosed)) {
            await uazapi.removeGroupParticipant(token, groupJid, senderPhone).catch(() => {});
          }
        }
      }
    }

    // 4. Incoming 1x1 message for Funnel Engine
    if (body.message && !body.message.fromMe && !body.message.isGroup && body.message.text) {
      const rawSender = body.message.sender || body.message.chatid || '';
      const phone = rawSender.replace(/@.*$/, '').replace(/\D/g, '');
      const text = body.message.text.trim();

      if (phone) {
        const msgTracking = extractTrackingFromMessage(text);
        const contact = await prisma.contact.upsert({
          where: { phone },
          update: {
            lastEventAt: new Date(),
            ...(msgTracking.utmSource ? { utmSource: msgTracking.utmSource } : {}),
            ...(msgTracking.utmMedium ? { utmMedium: msgTracking.utmMedium } : {}),
            ...(msgTracking.utmCampaign ? { utmCampaign: msgTracking.utmCampaign } : {}),
          },
          create: {
            phone,
            origin: msgTracking.utmSource ? 'whatsapp_utm_msg' : 'whatsapp_direct',
            utmSource: msgTracking.utmSource,
            utmMedium: msgTracking.utmMedium,
            utmCampaign: msgTracking.utmCampaign,
            lastEventAt: new Date(),
          },
        });

        await trackLeadEvent({
          contactId: contact.id,
          eventType: 'message_received',
          title: `Mensagem recebida: "${text.slice(0, 80)}${text.length > 80 ? '...' : ''}"`,
          origin: msgTracking.utmSource ? 'whatsapp_utm_msg' : 'whatsapp_direct',
          tracking: msgTracking,
          metadata: { text },
        }).catch(() => {});

        const waitingExecution = await prisma.funnelExecution.findFirst({
          where: { contactId: contact.id, status: 'waiting_reply' },
          orderBy: { updatedAt: 'desc' },
        });

        if (waitingExecution) {
          await stepFunnelExecution(waitingExecution.id, text);
        } else {
          const keywordFunnels = await prisma.funnel.findMany({
            where: { active: true, triggerType: 'keyword' },
          });
          const matched = keywordFunnels.find(
            (f) => f.triggerKey && text.toLowerCase().includes(f.triggerKey.toLowerCase()),
          );
          if (matched) {
            const inst = token
              ? await prisma.instance.findFirst({ where: { apiToken: token } })
              : null;
            await startFunnelExecution(matched.id, contact.id, inst?.id);
            await trackLeadEvent({
              contactId: contact.id,
              eventType: 'funnel_started',
              title: `Funil iniciado por palavra-chave: ${matched.name}`,
              metadata: { funnelId: matched.id, keyword: matched.triggerKey },
            }).catch(() => {});
          }
        }
      }
    }

    return reply.code(200).send({ received: true });
  });
}
