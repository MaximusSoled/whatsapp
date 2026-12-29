import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { findContactByBrPhone, normalizeBrPhone } from '../../lib/phone-utils.js';
import { applyLeadScoreDelta, EVENT_SCORE_DELTAS } from './lead-scoring.service.js';

export interface TrackingParams {
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  fbclid?: string;
  gclid?: string;
  referrer?: string;
  landingUrl?: string;
  ipAddress?: string;
  userAgent?: string;
}

export function extractTrackingParams(
  raw: Record<string, unknown>,
  headers?: Record<string, string | string[] | undefined>,
  ipAddress?: string,
): TrackingParams {
  const str = (key: string): string | undefined => {
    const val = raw[key];
    return typeof val === 'string' && val.trim() ? val.trim() : undefined;
  };

  const referrer =
    str('referrer') ||
    str('referer') ||
    (typeof headers?.referer === 'string' ? headers.referer : undefined);

  const userAgent =
    str('userAgent') ||
    (typeof headers?.['user-agent'] === 'string' ? headers['user-agent'] : undefined);

  return {
    utmSource: str('utm_source') || str('utmSource') || str('src'),
    utmMedium: str('utm_medium') || str('utmMedium'),
    utmCampaign: str('utm_campaign') || str('utmCampaign') || str('sck'),
    utmContent: str('utm_content') || str('utmContent'),
    utmTerm: str('utm_term') || str('utmTerm'),
    fbclid: str('fbclid') || str('ctwa_clid'),
    gclid: str('gclid'),
    referrer,
    landingUrl: str('landing_url') || str('landingUrl') || str('url'),
    ipAddress,
    userAgent,
  };
}

/**
 * Extracts UTM/Ref tracking from pre-filled WhatsApp messages, e.g.:
 * "Olá! Quero saber mais [utm_source=meta&utm_campaign=vip]" or "#ref:meta_ads"
 */
export function extractTrackingFromMessage(text: string): TrackingParams {
  const tracking: TrackingParams = {};
  if (!text) return tracking;

  const bracketMatch = text.match(/\[([^\]]+)\]/);
  if (bracketMatch) {
    const inside = bracketMatch[1];
    const params = new URLSearchParams(inside.includes('=') ? inside : '');
    if (params.get('utm_source')) tracking.utmSource = params.get('utm_source') || undefined;
    if (params.get('utm_medium')) tracking.utmMedium = params.get('utm_medium') || undefined;
    if (params.get('utm_campaign')) tracking.utmCampaign = params.get('utm_campaign') || undefined;
    if (params.get('utm_content')) tracking.utmContent = params.get('utm_content') || undefined;
    if (params.get('utm_term')) tracking.utmTerm = params.get('utm_term') || undefined;
    if (params.get('ref') && !tracking.utmSource) tracking.utmSource = params.get('ref') || undefined;
  }

  const hashRef = text.match(/#ref:([a-zA-Z0-9_-]+)/i);
  if (hashRef && !tracking.utmSource) {
    tracking.utmSource = hashRef[1];
  }

  return tracking;
}

export interface TrackEventInput {
  phone?: string;
  contactId?: string;
  sessionId?: string;
  eventType: string;
  title: string;
  origin?: string;
  name?: string;
  email?: string;
  ltvAddCents?: number;
  tracking?: TrackingParams;
  url?: string;
  metadata?: Record<string, unknown>;
}

export async function trackLeadEvent(input: TrackEventInput) {
  const t = input.tracking || {};
  let contactId = input.contactId;

  const cleanPhone = input.phone ? normalizeBrPhone(input.phone) : undefined;

  if (!contactId && cleanPhone) {
    const existing = await findContactByBrPhone(cleanPhone);

    if (existing) {
      const updated = await prisma.contact.update({
        where: { id: existing.id },
        data: {
          ...(input.name && !existing.name ? { name: input.name } : {}),
          ...(input.email && !existing.email ? { email: input.email } : {}),
          ...(input.origin && !existing.origin ? { origin: input.origin } : {}),
          ...(t.utmSource && !existing.utmSource ? { utmSource: t.utmSource } : {}),
          ...(t.utmMedium && !existing.utmMedium ? { utmMedium: t.utmMedium } : {}),
          ...(t.utmCampaign && !existing.utmCampaign ? { utmCampaign: t.utmCampaign } : {}),
          ...(t.utmContent && !existing.utmContent ? { utmContent: t.utmContent } : {}),
          ...(t.utmTerm && !existing.utmTerm ? { utmTerm: t.utmTerm } : {}),
          ...(t.fbclid && !existing.fbclid ? { fbclid: t.fbclid } : {}),
          ...(t.gclid && !existing.gclid ? { gclid: t.gclid } : {}),
          ...(t.referrer && !existing.referrer ? { referrer: t.referrer } : {}),
          ...(t.landingUrl && !existing.landingUrl ? { landingUrl: t.landingUrl } : {}),
          ...(t.ipAddress && !existing.ipAddress ? { ipAddress: t.ipAddress } : {}),
          ...(t.userAgent && !existing.userAgent ? { userAgent: t.userAgent } : {}),
          ...(input.ltvAddCents ? { ltvCents: { increment: input.ltvAddCents } } : {}),
          lastEventAt: new Date(),
        },
      });
      contactId = updated.id;
    } else {
      const created = await prisma.contact.create({
        data: {
          phone: cleanPhone,
          name: input.name,
          email: input.email,
          origin: input.origin || (t.utmSource ? 'utm_link' : undefined),
          utmSource: t.utmSource,
          utmMedium: t.utmMedium,
          utmCampaign: t.utmCampaign,
          utmContent: t.utmContent,
          utmTerm: t.utmTerm,
          fbclid: t.fbclid,
          gclid: t.gclid,
          referrer: t.referrer,
          landingUrl: t.landingUrl,
          ipAddress: t.ipAddress,
          userAgent: t.userAgent,
          ltvCents: input.ltvAddCents || 0,
          lastEventAt: new Date(),
        },
      });
      contactId = created.id;
    }

    // Stitch any anonymous session events to this contact
    if (input.sessionId && contactId) {
      const anonEvents = await prisma.leadEvent.findMany({
        where: { sessionId: input.sessionId, contactId: null },
        orderBy: { createdAt: 'asc' },
      });

      if (anonEvents.length > 0) {
        await prisma.leadEvent.updateMany({
          where: { sessionId: input.sessionId, contactId: null },
          data: { contactId },
        });

        const firstWithUtm = anonEvents.find((e) => e.utmSource || e.fbclid || e.gclid);
        if (firstWithUtm) {
          const current = await prisma.contact.findUnique({ where: { id: contactId } });
          if (current && !current.utmSource) {
            await prisma.contact.update({
              where: { id: contactId },
              data: {
                utmSource: firstWithUtm.utmSource,
                utmMedium: firstWithUtm.utmMedium,
                utmCampaign: firstWithUtm.utmCampaign,
                utmContent: firstWithUtm.utmContent,
                utmTerm: firstWithUtm.utmTerm,
                fbclid: firstWithUtm.fbclid,
                gclid: firstWithUtm.gclid,
              },
            });
          }
        }
      }
    }
  } else if (contactId) {
    const existing = await prisma.contact.findUnique({ where: { id: contactId } }).catch(() => null);
    if (existing) {
      await prisma.contact.update({
        where: { id: contactId },
        data: {
          ...(input.name && !existing.name ? { name: input.name } : {}),
          ...(input.email && !existing.email ? { email: input.email } : {}),
          ...(input.origin && !existing.origin ? { origin: input.origin } : {}),
          ...(t.utmSource && !existing.utmSource ? { utmSource: t.utmSource } : {}),
          ...(t.utmMedium && !existing.utmMedium ? { utmMedium: t.utmMedium } : {}),
          ...(t.utmCampaign && !existing.utmCampaign ? { utmCampaign: t.utmCampaign } : {}),
          ...(t.utmContent && !existing.utmContent ? { utmContent: t.utmContent } : {}),
          ...(t.utmTerm && !existing.utmTerm ? { utmTerm: t.utmTerm } : {}),
          ...(t.fbclid && !existing.fbclid ? { fbclid: t.fbclid } : {}),
          ...(t.gclid && !existing.gclid ? { gclid: t.gclid } : {}),
          ...(t.referrer && !existing.referrer ? { referrer: t.referrer } : {}),
          ...(t.landingUrl && !existing.landingUrl ? { landingUrl: t.landingUrl } : {}),
          ...(input.ltvAddCents ? { ltvCents: { increment: input.ltvAddCents } } : {}),
          lastEventAt: new Date(),
        },
      }).catch(() => {});
    }
  }

  // Propagate campaignId into metadata so campaign analytics never miss 1x1 or checkout events
  let enrichedMetadata: Record<string, unknown> = input.metadata ? { ...input.metadata } : {};
  if (
    contactId &&
    !enrichedMetadata.campaignId &&
    ['message_received', 'purchase_approved', 'purchase', 'pix_pending', 'abandoned_cart', 'funnel_completed'].includes(
      input.eventType,
    )
  ) {
    try {
      if (t.utmCampaign) {
        const matchedLink = await prisma.redirectLink.findUnique({
          where: { slug: t.utmCampaign.toLowerCase() },
          select: { campaignId: true },
        });
        if (matchedLink) enrichedMetadata.campaignId = matchedLink.campaignId;
      }
      if (!enrichedMetadata.campaignId) {
        const recentCampaignEvent = await prisma.leadEvent.findFirst({
          where: {
            contactId,
            eventType: { in: ['group_join', 'survey_completed', 'link_click'] },
          },
          orderBy: { createdAt: 'desc' },
          select: { metadata: true },
        });
        const meta =
          recentCampaignEvent?.metadata &&
          typeof recentCampaignEvent.metadata === 'object' &&
          !Array.isArray(recentCampaignEvent.metadata)
            ? (recentCampaignEvent.metadata as Record<string, unknown>)
            : null;
        if (typeof meta?.campaignId === 'string') {
          enrichedMetadata.campaignId = meta.campaignId;
        }
      }
    } catch {
      // non-fatal
    }
  }

  const createdEvent = await prisma.leadEvent.create({
    data: {
      contactId: contactId || null,
      sessionId: input.sessionId || null,
      eventType: input.eventType,
      title: input.title,
      source: t.utmSource || input.origin || null,
      utmSource: t.utmSource || null,
      utmMedium: t.utmMedium || null,
      utmCampaign: t.utmCampaign || null,
      utmContent: t.utmContent || null,
      utmTerm: t.utmTerm || null,
      fbclid: t.fbclid || null,
      gclid: t.gclid || null,
      url: input.url || t.landingUrl || null,
      metadata: Object.keys(enrichedMetadata).length > 0 ? (enrichedMetadata as Prisma.InputJsonValue) : undefined,
    },
  });

  // Update dynamic Lead Score 360° automatically for meaningful lifecycle events
  // Buyers leaving a free launch group must NOT be penalized with -10 pts
  const isBuyerLeave =
    input.eventType === 'group_leave' && enrichedMetadata.isBuyer === true;
  const scoreDelta = isBuyerLeave ? 0 : EVENT_SCORE_DELTAS[input.eventType];
  if (contactId && scoreDelta) {
    const bucket = ['purchase_approved', 'purchase_refunded', 'pix_pending', 'boleto_pending', 'abandoned_cart'].includes(
      input.eventType,
    )
      ? 'purchase'
      : 'engagement';
    void applyLeadScoreDelta(contactId, scoreDelta, {
      eventType: input.eventType,
      bucket,
      onScoreCrossed: async (newScore) => {
        const { triggerFunnelsByEvent } = await import('../funnels/funnel-engine.js');
        await triggerFunnelsByEvent('lead_score_threshold', contactId!, String(newScore));
      },
    }).catch(() => {});
  }

  return createdEvent;
}
