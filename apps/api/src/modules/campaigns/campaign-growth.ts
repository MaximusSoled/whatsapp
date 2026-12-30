export type RetargetSegment =
  | 'not_surveyed'
  | 'no_checkout_click'
  | 'clicked_not_bought'
  | 'hot_not_bought'
  | 'left_group';

export const RETARGET_MAX_BATCH = 200;

export interface RetargetCandidateContact {
  id: string;
  phone: string;
  name: string | null;
  tags: string[];
  ltvCents: number;
  customFields: Record<string, unknown> | null;
}

export interface RetargetSelectionInput {
  segment: RetargetSegment;
  excludeBuyers: boolean;
  joinedContactIds: Set<string>;
  leftContactIds: Set<string>;
  surveyedContactIds: Set<string>;
  clickedCheckoutContactIds: Set<string>;
  purchasedContactIds: Set<string>;
  activeInFunnelContactIds: Set<string>;
  contacts: RetargetCandidateContact[];
  limit?: number;
}

export function isContactBuyer(
  contact: Pick<RetargetCandidateContact, 'tags' | 'ltvCents'>,
  purchasedContactIds?: Set<string>,
  contactId?: string,
): boolean {
  if (contact.ltvCents > 0) return true;
  if (contact.tags.some((t) => String(t).trim().toLowerCase() === 'comprador')) return true;
  if (contactId && purchasedContactIds?.has(contactId)) return true;
  return false;
}

export function getLeadTemperature(
  contact: Pick<RetargetCandidateContact, 'customFields'>,
): 'hot' | 'warm' | 'cold' | null {
  const raw = contact.customFields?.leadTemperature;
  return raw === 'hot' || raw === 'warm' || raw === 'cold' ? raw : null;
}

export function selectRetargetCandidates(input: RetargetSelectionInput): {
  eligible: RetargetCandidateContact[];
  skippedBuyers: number;
  skippedAlreadyActive: number;
  cappedCount: number;
} {
  const limit = Math.max(1, Math.min(RETARGET_MAX_BATCH, input.limit ?? RETARGET_MAX_BATCH));
  const eligible: RetargetCandidateContact[] = [];
  let skippedBuyers = 0;
  let skippedAlreadyActive = 0;
  let totalMatches = 0;

  for (const contact of input.contacts) {
    const joined = input.joinedContactIds.has(contact.id);
    const left = input.leftContactIds.has(contact.id);
    const surveyed = input.surveyedContactIds.has(contact.id);
    const clicked = input.clickedCheckoutContactIds.has(contact.id);
    const buyer = isContactBuyer(contact, input.purchasedContactIds, contact.id);
    const temp = getLeadTemperature(contact);

    let matchesSegment = false;
    switch (input.segment) {
      case 'not_surveyed':
        matchesSegment = joined && !surveyed;
        break;
      case 'no_checkout_click':
        matchesSegment = joined && !clicked;
        break;
      case 'clicked_not_bought':
        matchesSegment = clicked;
        break;
      case 'hot_not_bought':
        matchesSegment = (joined || surveyed || clicked) && temp === 'hot';
        break;
      case 'left_group':
        matchesSegment = left;
        break;
    }

    if (!matchesSegment) continue;

    const mustExcludeBuyer =
      input.excludeBuyers ||
      input.segment === 'clicked_not_bought' ||
      input.segment === 'hot_not_bought';
    if (mustExcludeBuyer && buyer) {
      skippedBuyers += 1;
      continue;
    }

    if (input.activeInFunnelContactIds.has(contact.id)) {
      skippedAlreadyActive += 1;
      continue;
    }

    totalMatches += 1;
    if (eligible.length < limit) {
      eligible.push(contact);
    }
  }

  return {
    eligible,
    skippedBuyers,
    skippedAlreadyActive,
    cappedCount: Math.max(0, totalMatches - eligible.length),
  };
}

export function resolveAbVariant(sortOrder: number, fallbackIndex: number): 'A' | 'B' {
  const num = sortOrder > 0 ? sortOrder : fallbackIndex + 1;
  return num % 2 === 1 ? 'A' : 'B';
}

export function getBrtHour(dt: Date): number {
  const brt = new Date(dt.getTime() - 3 * 3600 * 1000);
  return brt.getUTCHours();
}

export function extractRevenueCents(metadata: Record<string, unknown> | null | undefined): number {
  if (!metadata) return 0;
  const cents = metadata.amountCents ?? metadata.valueCents;
  if (typeof cents === 'number' && Number.isFinite(cents) && cents > 0) {
    return Math.round(cents);
  }
  const amount = metadata.amount ?? metadata.value;
  if (typeof amount === 'number' && Number.isFinite(amount) && amount > 0) {
    return Math.round(amount * 100);
  }
  if (typeof amount === 'string') {
    const cleaned = amount.replace(/[^\d.,]/g, '');
    const normalized =
      cleaned.includes(',') && cleaned.includes('.')
        ? cleaned.replace(/\./g, '').replace(',', '.')
        : cleaned.replace(',', '.');
    const parsed = Number(normalized);
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.round(parsed * 100);
    }
  }
  return 0;
}

export interface ShortLinkAnalyticsRow {
  code: string;
  label: string | null;
  clickCount: number;
  metadata: Record<string, unknown> | null;
}

export interface CampaignEventAnalyticsRow {
  eventType: string;
  contactId: string | null;
  createdAt: Date;
  metadata: Record<string, unknown> | null;
}

export function computeConversionInsights(input: {
  entryClicks: number;
  joins: number;
  shortLinks: ShortLinkAnalyticsRow[];
  events: CampaignEventAnalyticsRow[];
}) {
  const checkoutClicks = input.shortLinks.reduce((acc, l) => acc + Math.max(0, l.clickCount), 0);
  const checkoutLeadIds = new Set<string>();
  const purchaseLeadIds = new Set<string>();
  let revenueCents = 0;

  const hourCounts = new Map<number, { clicks: number; joins: number }>();

  for (const ev of input.events) {
    if (ev.eventType === 'link_click') {
      if (ev.contactId) checkoutLeadIds.add(ev.contactId);
      const h = getBrtHour(ev.createdAt);
      const cur = hourCounts.get(h) || { clicks: 0, joins: 0 };
      cur.clicks += 1;
      hourCounts.set(h, cur);
    } else if (ev.eventType === 'group_join') {
      const h = getBrtHour(ev.createdAt);
      const cur = hourCounts.get(h) || { clicks: 0, joins: 0 };
      cur.joins += 1;
      hourCounts.set(h, cur);
    } else if (ev.eventType === 'purchase' || ev.eventType === 'purchase_approved') {
      if (ev.contactId) purchaseLeadIds.add(ev.contactId);
      revenueCents += extractRevenueCents(ev.metadata);
    }
  }

  // Group short links by human message label (stripping trailing " · domain" for cleaner grouping)
  const msgMap = new Map<
    string,
    { label: string; clicks: number; links: number; variant: 'A' | 'B' | null }
  >();
  let abA = { groups: new Set<string>(), clicks: 0, links: 0 };
  let abB = { groups: new Set<string>(), clicks: 0, links: 0 };

  for (const link of input.shortLinks) {
    const rawLabel = (link.label || 'Link de checkout').trim();
    const baseLabel = rawLabel.split(' · ')[0]?.trim() || rawLabel;
    const rawVariant = link.metadata?.abVariant;
    const variant: 'A' | 'B' | null =
      rawVariant === 'A' || rawVariant === 'B' ? rawVariant : null;
    const groupId = typeof link.metadata?.groupId === 'string' ? link.metadata.groupId : link.code;

    const msgKey = variant ? `${baseLabel} [${variant}]` : baseLabel;
    const cur = msgMap.get(msgKey) || { label: baseLabel, clicks: 0, links: 0, variant };
    cur.clicks += Math.max(0, link.clickCount);
    cur.links += 1;
    msgMap.set(msgKey, cur);

    if (variant === 'A') {
      abA.groups.add(groupId);
      abA.clicks += Math.max(0, link.clickCount);
      abA.links += 1;
    } else if (variant === 'B') {
      abB.groups.add(groupId);
      abB.clicks += Math.max(0, link.clickCount);
      abB.links += 1;
    }
  }

  const bestMessages = Array.from(msgMap.values())
    .filter((m) => m.clicks > 0)
    .sort((a, b) => b.clicks - a.clicks)
    .slice(0, 5);

  const bestHours = Array.from(hourCounts.entries())
    .map(([hour, data]) => ({
      hour,
      label: `${String(hour).padStart(2, '0')}h–${String((hour + 1) % 24).padStart(2, '0')}h`,
      clicks: data.clicks,
      joins: data.joins,
      score: data.clicks * 2 + data.joins,
    }))
    .filter((h) => h.clicks > 0 || h.joins > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);

  const hasAb = abA.links > 0 || abB.links > 0;
  const abWinner: 'A' | 'B' | 'tie' | null = hasAb
    ? abA.clicks > abB.clicks
      ? 'A'
      : abB.clicks > abA.clicks
        ? 'B'
        : 'tie'
    : null;

  const pct = (num: number, den: number) =>
    den > 0 ? Math.max(0, Math.min(100, Math.round((num / den) * 100))) : 0;

  return {
    checkoutClicks,
    checkoutLeads: checkoutLeadIds.size,
    purchases: purchaseLeadIds.size,
    revenueCents,
    clickToJoinRate: pct(input.joins, input.entryClicks),
    joinToCheckoutRate: pct(checkoutLeadIds.size || checkoutClicks, input.joins),
    checkoutToPurchaseRate: pct(purchaseLeadIds.size, checkoutLeadIds.size || checkoutClicks),
    bestMessages,
    bestHours,
    abComparison: hasAb
      ? {
          variantA: { groups: abA.groups.size, clicks: abA.clicks, links: abA.links },
          variantB: { groups: abB.groups.size, clicks: abB.clicks, links: abB.links },
          winner: abWinner,
        }
      : null,
  };
}

export function classifyInstanceHealth(input: {
  status: string;
  dailyUsed: number;
  dailyLimit: number;
  sent24h: number;
  failed24h: number;
}): {
  dailyPct: number;
  errorRate24h: number;
  healthStatus: 'healthy' | 'warning' | 'critical';
} {
  const dailyPct =
    input.dailyLimit > 0 ? Math.min(100, Math.round((input.dailyUsed / input.dailyLimit) * 100)) : 0;
  const total24h = input.sent24h + input.failed24h;
  const errorRate24h = total24h > 0 ? Math.round((input.failed24h / total24h) * 100) : 0;

  let healthStatus: 'healthy' | 'warning' | 'critical' = 'healthy';
  if (input.status !== 'connected') {
    healthStatus = 'critical';
  } else if (dailyPct >= 90 || (total24h >= 5 && errorRate24h >= 20)) {
    healthStatus = 'warning';
  }

  return { dailyPct, errorRate24h, healthStatus };
}
