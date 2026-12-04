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
    await redis.del(`redirect:${slug}`);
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
  return payload;
}

export async function resolveRedirectTarget(slug: string): Promise<string | null> {
  let payload: CachedRedirectPayload | null = null;
  const cached = await redis.get(`redirect:${slug}`);

  if (cached) {
    payload = JSON.parse(cached) as CachedRedirectPayload;
  } else {
    payload = await refreshRedirectCache(slug);
  }

  if (!payload) return null;

  const group = selectNextAvailableGroup(payload.groups);
  const targetUrl = group?.inviteUrl || payload.fallbackUrl;
  if (!targetUrl) return null;

  if (group) {
    // Update in-memory/Redis click count immediately so traffic spikes rotate accurately
    group.clickCount += 1;
    await redis.set(`redirect:${slug}`, JSON.stringify(payload), 'EX', 60);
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
