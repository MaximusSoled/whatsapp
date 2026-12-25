import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';

export type LeadTemperature = 'hot' | 'warm' | 'cold';

export const EVENT_SCORE_DELTAS: Record<string, number> = {
  link_click: 3,
  page_view: 1,
  group_join: 5,
  group_leave: -10,
  message_received: 8,
  funnel_completed: 15,
  abandoned_cart: 10,
  pix_pending: 15,
  boleto_pending: 15,
  purchase_approved: 50,
  purchase_refunded: -30,
};

export function deriveTemperature(
  score: number,
  hotThreshold = 70,
  warmThreshold = 35,
): LeadTemperature {
  if (score >= hotThreshold) return 'hot';
  if (score >= warmThreshold) return 'warm';
  return 'cold';
}

export function getTemperatureLabelPt(temp?: string | null): string {
  if (temp === 'hot') return 'Quente';
  if (temp === 'warm') return 'Morno';
  if (temp === 'cold') return 'Frio';
  return '';
}

function readJsonObject(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
}

/**
 * Dynamically updates Contact.leadScore, customFields.leadTemperature,
 * scoreBreakdown, and synchronized temperature tags (lead-quente/morno/frio).
 * Caps repeated message_received points per day to avoid score spam.
 */
export async function applyLeadScoreDelta(
  contactId: string,
  delta: number,
  opts?: {
    eventType?: string;
    bucket?: 'engagement' | 'purchase' | 'survey' | 'manual';
    preserveTemp?: boolean;
    onScoreCrossed?: (newScore: number, previousScore: number, temperature: LeadTemperature) => Promise<void>;
  },
): Promise<{ previousScore: number; newScore: number; temperature: LeadTemperature } | null> {
  if (!delta) return null;

  const contact = await prisma.contact.findUnique({
    where: { id: contactId },
    select: { id: true, leadScore: true, tags: true, customFields: true },
  });
  if (!contact) return null;

  // Daily cap for message_received so a single long chat doesn't max out score
  if (opts?.eventType === 'message_received' && delta > 0) {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const todayMsgCount = await prisma.leadEvent.count({
      where: {
        contactId,
        eventType: 'message_received',
        createdAt: { gte: startOfDay },
      },
    });
    if (todayMsgCount > 2) {
      return {
        previousScore: contact.leadScore,
        newScore: contact.leadScore,
        temperature: deriveTemperature(contact.leadScore),
      };
    }
  }

  const previousScore = contact.leadScore || 0;
  const newScore = Math.max(0, previousScore + delta);
  const cf = readJsonObject(contact.customFields);

  const prevBreakdown = readJsonObject(cf.scoreBreakdown);
  const bucketKey = opts?.bucket || 'engagement';
  const nextBreakdown = {
    survey: Number(prevBreakdown.survey || 0),
    engagement: Number(prevBreakdown.engagement || 0),
    purchase: Number(prevBreakdown.purchase || 0),
    manual: Number(prevBreakdown.manual || 0),
  };
  nextBreakdown[bucketKey] = Math.max(0, (nextBreakdown[bucketKey] || 0) + delta);

  const temperature: LeadTemperature =
    opts?.preserveTemp &&
    (cf.leadTemperature === 'hot' || cf.leadTemperature === 'warm' || cf.leadTemperature === 'cold')
      ? cf.leadTemperature
      : deriveTemperature(newScore);

  const nextTempTag =
    temperature === 'hot'
      ? 'lead-quente'
      : temperature === 'warm'
        ? 'lead-morno'
        : 'lead-frio';

  const baseTags = (contact.tags || []).filter(
    (t) => !['lead-quente', 'lead-morno', 'lead-frio'].includes(t.toLowerCase()),
  );
  const nextTags = Array.from(new Set([...baseTags, nextTempTag]));

  await prisma.contact.update({
    where: { id: contactId },
    data: {
      leadScore: newScore,
      tags: nextTags,
      customFields: {
        ...cf,
        leadScore: newScore,
        leadTemperature: temperature,
        scoreBreakdown: nextBreakdown,
      } as Prisma.InputJsonValue,
    },
  });

  if (newScore > previousScore && opts?.onScoreCrossed) {
    await opts.onScoreCrossed(newScore, previousScore, temperature).catch(() => {});
  }

  return { previousScore, newScore, temperature };
}
