import { createHmac } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { timingSafeStringEqual } from '../../lib/crypto.js';
import { prisma } from '../../lib/prisma.js';
import { redis } from '../../lib/redis.js';
import { renderMessageTemplate } from '../../lib/text-utils.js';
import { findContactByBrPhone, matchesKeywordList, normalizeBrPhone } from '../../lib/phone-utils.js';
import { startFunnelExecution, stepFunnelExecution } from '../funnels/funnel-engine.js';
import { extractTrackingFromMessage, trackLeadEvent } from '../leads/tracking.service.js';

interface MetaWebhookMessage {
  id?: string;
  from?: string;
  timestamp?: string;
  type?: string;
  text?: { body?: string };
  button?: { text?: string; payload?: string };
  interactive?: {
    type?: string;
    button_reply?: { id?: string; title?: string };
    list_reply?: { id?: string; title?: string };
  };
}

interface MetaWebhookValue {
  messaging_product?: string;
  metadata?: {
    display_phone_number?: string;
    phone_number_id?: string;
  };
  contacts?: Array<{
    wa_id?: string;
    profile?: { name?: string };
  }>;
  messages?: MetaWebhookMessage[];
}

interface MetaWebhookPayload {
  object?: string;
  entry?: Array<{
    id?: string;
    changes?: Array<{
      field?: string;
      value?: MetaWebhookValue;
    }>;
  }>;
}

const rawBodyByRequest = new WeakMap<FastifyRequest, Buffer>();
let warnedMissingSecret = false;

export function verifyMetaSignature(
  rawBody: Buffer,
  signatureHeader: string | undefined,
  appSecret: string,
): boolean {
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) {
    return false;
  }
  const provided = signatureHeader.slice(7).trim();
  if (!provided) return false;
  const expected = createHmac('sha256', appSecret).update(rawBody).digest('hex');
  return timingSafeStringEqual(provided, expected);
}

export function extractMetaMessageText(msg: MetaWebhookMessage): { text: string; hasMedia: boolean } {
  const msgType = (msg.type || '').toLowerCase();
  const text = (
    msg.text?.body ||
    msg.button?.text ||
    msg.interactive?.button_reply?.title ||
    msg.interactive?.list_reply?.title ||
    ''
  ).trim();
  const hasMedia = ['image', 'video', 'audio', 'document', 'sticker'].includes(msgType);
  return { text, hasMedia };
}

export async function metaWebhookRoutes(app: FastifyInstance) {
  app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (req, body, done) => {
    const buf = Buffer.isBuffer(body) ? body : Buffer.from(body);
    rawBodyByRequest.set(req, buf);
    try {
      const parsed = buf.length > 0 ? JSON.parse(buf.toString('utf8')) : {};
      done(null, parsed);
    } catch (err) {
      done(err as Error, undefined);
    }
  });

  app.get('/api/webhooks/meta', async (request, reply) => {
    const query = (request.query || {}) as Record<string, string | undefined>;
    const mode = query['hub.mode'];
    const token = (query['hub.verify_token'] || '').trim();
    const challenge = query['hub.challenge'] || '';

    const expectedToken = (process.env.META_VERIFY_TOKEN || 'zaplaunch_meta_verify').trim();

    if (mode === 'subscribe' && token && timingSafeStringEqual(token, expectedToken)) {
      return reply.code(200).type('text/plain').send(challenge);
    }

    return reply.code(403).send({ error: 'Invalid Meta verify token' });
  });

  app.post('/api/webhooks/meta', async (request, reply) => {
    const appSecret = (process.env.META_APP_SECRET || '').trim();
    const rawBody =
      rawBodyByRequest.get(request) ?? Buffer.from(JSON.stringify(request.body ?? {}), 'utf8');

    if (!appSecret) {
      if (process.env.STRICT_WEBHOOK_AUTH === 'true') {
        request.log.error('Rejected Meta webhook because STRICT_WEBHOOK_AUTH=true and META_APP_SECRET is not set');
        return reply.code(401).send({ error: 'META_APP_SECRET not configured' });
      }
      if (!warnedMissingSecret) {
        warnedMissingSecret = true;
        request.log.warn('META_APP_SECRET not configured; signature verification skipped in non-strict mode');
      }
    } else {
      const sigHeader = request.headers['x-hub-signature-256'];
      const sig = Array.isArray(sigHeader) ? sigHeader[0] : sigHeader;
      if (!verifyMetaSignature(rawBody, sig, appSecret)) {
        request.log.warn('Rejected Meta webhook with invalid X-Hub-Signature-256');
        return reply.code(401).send({ error: 'Invalid Meta webhook signature' });
      }
    }

    const payload = (request.body || {}) as MetaWebhookPayload;
    if (payload.object && payload.object !== 'whatsapp_business_account') {
      return reply.code(200).send({ ignored: true });
    }

    for (const entry of payload.entry ?? []) {
      for (const change of entry.changes ?? []) {
        if (change.field && change.field !== 'messages') continue;
        const value = change.value;
        if (!value) continue;

        const phoneNumberId = (value.metadata?.phone_number_id || '').trim();
        if (!phoneNumberId || !Array.isArray(value.messages) || value.messages.length === 0) {
          continue;
        }

        const registeredInstance = await prisma.instance.findFirst({
          where: { provider: 'meta_cloud', externalId: phoneNumberId },
          select: { id: true, phoneNumber: true, projectId: true },
        });

        if (!registeredInstance) {
          app.log.warn({ phoneNumberId }, 'Ignoring Meta webhook for unregistered phone_number_id');
          continue;
        }

        await prisma.instance
          .update({
            where: { id: registeredInstance.id },
            data: { status: 'connected', lastSeenAt: new Date() },
          })
          .catch(() => {});

        const contactNames = new Map<string, string>();
        for (const c of value.contacts ?? []) {
          if (c.wa_id && c.profile?.name) {
            contactNames.set(c.wa_id, c.profile.name);
          }
        }

        for (const msg of value.messages) {
          const msgId = (msg.id || '').trim();
          if (msgId) {
            const acquired = await redis
              .set(`dedupe:meta:${msgId}`, '1', 'EX', 60, 'NX')
              .catch(() => 'OK');
            if (!acquired) continue;
          }

          const rawFrom = (msg.from || '').trim();
          const phone = normalizeBrPhone(rawFrom);
          if (!phone) continue;

          const { text, hasMedia } = extractMetaMessageText(msg);
          if (!text && !hasMedia) continue;

          const senderName = contactNames.get(rawFrom);
          const existingContact = await findContactByBrPhone(phone);
          const isNewContact = !existingContact;
          const msgTracking = text ? extractTrackingFromMessage(text) : {};

          const contact = existingContact
            ? await prisma.contact.update({
                where: { id: existingContact.id },
                data: {
                  ...(senderName && !existingContact.name ? { name: senderName } : {}),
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
                  name: senderName,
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
            metadata: { text, hasMedia, provider: 'meta_cloud' },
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
            continue;
          }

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
          } else if (
            registeredInstance.projectId &&
            existingContact?.projectId &&
            existingContact.projectId !== registeredInstance.projectId
          ) {
            void renderMessageTemplate; // keep import parity if needed
          }
        }
      }
    }

    return reply.code(200).send({ received: true });
  });
}
