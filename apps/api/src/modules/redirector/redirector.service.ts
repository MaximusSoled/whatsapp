import { prisma } from '../../lib/prisma.js';
import { redis } from '../../lib/redis.js';

export interface CachedGroupSlot {
  id: string;
  inviteUrl: string;
  memberCount: number;
  maxMembers: number;
  clickCount: number;
  maxClicks: number;
  isFull: boolean;
  sortOrder: number;
}

export interface CachedRedirectPayload {
  linkId: string;
  campaignId: string;
  fallbackUrl: string | null;
  groups: CachedGroupSlot[];
}

export function selectNextAvailableGroup(
  groups: CachedGroupSlot[],
): CachedGroupSlot | null {
  const sorted = [...groups].sort((a, b) => a.sortOrder - b.sortOrder);
  return (
    sorted.find(
      (g) =>
        !g.isFull &&
        g.memberCount < g.maxMembers &&
        g.clickCount < g.maxClicks &&
        Boolean(g.inviteUrl),
    ) || null
  );
}

function clickHashKey(slug: string): string {
  return `redirect_clicks:${slug}`;
}

export async function refreshRedirectCache(slug: string): Promise<CachedRedirectPayload | null> {
  const link = await prisma.redirectLink.findUnique({
    where: { slug },
    include: {
      campaign: {
        include: {
          groups: {
            orderBy: { sortOrder: 'asc' },
          },
        },
      },
    },
  });

  if (!link || !link.active) {
    await redis.del(`redirect:${slug}`, clickHashKey(slug));
    return null;
  }

  const payload: CachedRedirectPayload = {
    linkId: link.id,
    campaignId: link.campaignId,
    fallbackUrl: link.fallbackUrl,
    groups: link.campaign.groups.map((g) => ({
      id: g.id,
      inviteUrl: g.inviteUrl,
      memberCount: g.memberCount,
      maxMembers: link.campaign.maxMembersPerGroup,
      clickCount: g.clickCount,
      maxClicks: link.campaign.maxClicksPerGroup,
      isFull: g.isFull,
      sortOrder: g.sortOrder,
    })),
  };

  await redis.set(`redirect:${slug}`, JSON.stringify(payload), 'EX', 60);
  await redis.del(clickHashKey(slug));
  return payload;
}

export async function getAllowedRedirectUrls(slug: string): Promise<string[]> {
  let payload: CachedRedirectPayload | null = null;
  const cached = await redis.get(`redirect:${slug}`);
  if (cached) {
    try {
      payload = JSON.parse(cached) as CachedRedirectPayload;
    } catch {
      payload = null;
    }
  }
  if (!payload) {
    payload = await refreshRedirectCache(slug);
  }
  if (!payload) return [];

  const urls = payload.groups.map((g) => g.inviteUrl).filter(Boolean);
  if (payload.fallbackUrl) urls.push(payload.fallbackUrl);
  return urls;
}

export async function resolveRedirectTarget(slug: string): Promise<string | null> {
  let payload: CachedRedirectPayload | null = null;
  const cached = await redis.get(`redirect:${slug}`);

  if (cached) {
    try {
      payload = JSON.parse(cached) as CachedRedirectPayload;
    } catch {
      payload = null;
    }
  }
  if (!payload) {
    payload = await refreshRedirectCache(slug);
  }

  if (!payload) return null;

  // Apply atomic Redis click deltas so concurrent spikes never lose increments
  const deltas = await redis.hgetall(clickHashKey(slug)).catch(() => ({} as Record<string, string>));
  const hydratedGroups = payload.groups.map((g) => ({
    ...g,
    clickCount: g.clickCount + Number(deltas[g.id] || 0),
  }));

  const group = selectNextAvailableGroup(hydratedGroups);
  const targetUrl = group?.inviteUrl || payload.fallbackUrl;
  if (!targetUrl) return null;

  if (group) {
    await redis
      .multi()
      .hincrby(clickHashKey(slug), group.id, 1)
      .expire(clickHashKey(slug), 120)
      .exec()
      .catch(() => {});
  }

  // Track click in Postgres asynchronously without blocking the 302 redirect
  void (async () => {
    try {
      await prisma.redirectLink.update({
        where: { id: payload.linkId },
        data: { totalClicks: { increment: 1 } },
      });
      if (group) {
        await prisma.whatsappGroup.update({
          where: { id: group.id },
          data: { clickCount: { increment: 1 } },
        });
      }
    } catch {
      // Non-critical metric write
    }
  })();

  return targetUrl;
}
