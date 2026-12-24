import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { sanitizeCsvCell } from '../../lib/text-utils.js';
import { isValidHttpUrl } from '../../lib/url-safety.js';
import { authenticate } from '../auth/auth.guard.js';
import { groupOpsQueue } from '../../queues/queues.js';
import { refreshRedirectCache } from '../redirector/redirector.service.js';
import { getProvider } from '../../providers/provider.factory.js';
import { EvolutionProvider } from '../../providers/evolution.provider.js';

const httpUrlSchema = z.string().url().refine(isValidHttpUrl, 'Apenas URLs http:// ou https:// são permitidas');

const createCampaignSchema = z.object({
  name: z.string().min(2).max(100),
  instanceId: z.string().uuid(),
  maxMembersPerGroup: z.number().int().min(10).max(1024).default(1000),
  maxClicksPerGroup: z.number().int().min(10).max(10000).default(1800),
  slug: z.string().min(2).max(60).regex(/^[a-z0-9-]+$/i).optional(),
  fallbackUrl: httpUrlSchema.optional(),
  welcomeMessage: z.string().optional(),
  goodbyeMessage: z.string().optional(),
  antiSpamEnabled: z.boolean().default(false),
});

const updateCampaignSettingsSchema = z.object({
  maxMembersPerGroup: z.number().int().min(10).max(1024).optional(),
  maxClicksPerGroup: z.number().int().min(10).max(10000).optional(),
  welcomeMessage: z.string().nullable().optional(),
  goodbyeMessage: z.string().nullable().optional(),
  antiSpamEnabled: z.boolean().optional(),
  whitelistPhones: z.array(z.string()).optional(),
  blacklistPhones: z.array(z.string()).optional(),
});

const batchCreateGroupsSchema = z.object({
  prefix: z.string().min(1).max(80),
  count: z.number().int().min(1).max(100),
  startIndex: z.number().int().min(1).default(1),
  description: z.string().max(512).optional(),
  photoUrl: httpUrlSchema.optional(),
  announceOnlyAdmins: z.boolean().default(true),
  participants: z.array(z.string()).default([]),
});

const batchActionSchema = z.object({
  action: z.enum(['open', 'close', 'rename', 'description', 'photo']),
  value: z.string().optional(),
});

const removeDuplicateSchema = z.object({
  phone: z.string().min(5).max(40),
  groupJid: z.string().min(5).max(120),
});

const updateListsSchema = z.object({
  whitelistPhones: z.array(z.string().max(40)).max(500).optional(),
  blacklistPhones: z.array(z.string().max(40)).max(500).optional(),
  antiSpamEnabled: z.boolean().optional(),
});

export async function campaignsRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

  app.get('/api/campaigns', async () => {
    const campaigns = await prisma.campaign.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        instance: { select: { id: true, name: true, status: true } },
        redirectLinks: true,
        _count: { select: { groups: true, scheduledActions: true } },
      },
    });
    return { campaigns };
  });

  app.get('/api/campaigns/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const campaign = await prisma.campaign.findUnique({
      where: { id },
      include: {
        instance: { select: { id: true, name: true, status: true } },
        groups: { orderBy: { sortOrder: 'asc' } },
        redirectLinks: true,
        scheduledActions: { orderBy: { scheduledFor: 'asc' } },
      },
    });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });
    return { campaign };
  });

  app.get('/api/campaigns/:id/analytics', async (request, reply) => {
    const { id } = request.params as { id: string };
    const campaign = await prisma.campaign.findUnique({
      where: { id },
      include: { groups: true, redirectLinks: true },
    });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });

    const totalClicks = campaign.groups.reduce((acc, g) => acc + g.clickCount, 0);
    const activeMembers = campaign.groups.reduce((acc, g) => acc + g.memberCount, 0);

    const events = await prisma.leadEvent.findMany({
      where: {
        eventType: { in: ['group_join', 'group_leave', 'message_received', 'funnel_completed', 'purchase'] },
      },
      orderBy: { createdAt: 'desc' },
      take: 300,
      include: {
        contact: {
          select: { id: true, phone: true, name: true, tags: true, ltvCents: true },
        },
      },
    });

    const campaignEvents = events.filter((ev) => {
      const meta = (ev.metadata || {}) as Record<string, unknown>;
      return meta.campaignId === id;
    });

    const joins = campaignEvents.filter((e) => e.eventType === 'group_join');
    const leaves = campaignEvents.filter((e) => e.eventType === 'group_leave');

    const scoreMap = new Map<
      string,
      { contactId: string; phone: string; name: string | null; score: number; events: number; lastAction: string }
    >();

    for (const ev of campaignEvents) {
      if (!ev.contact) continue;
      const pts =
        ev.eventType === 'purchase'
          ? 50
          : ev.eventType === 'funnel_completed'
            ? 20
            : ev.eventType === 'message_received'
              ? 10
              : ev.eventType === 'group_join'
                ? 5
                : -5;
      const prev = scoreMap.get(ev.contact.id) || {
        contactId: ev.contact.id,
        phone: ev.contact.phone,
        name: ev.contact.name,
        score: 0,
        events: 0,
        lastAction: ev.title,
      };
      prev.score += pts;
      prev.events += 1;
      scoreMap.set(ev.contact.id, prev);
    }

    const topLeads = Array.from(scoreMap.values())
      .sort((a, b) => b.score - a.score)
      .slice(0, 15);

    return {
      funnel: {
        clicks: totalClicks,
        joins: joins.length,
        leaves: leaves.length,
        activeMembers,
      },
      joinPhones: Array.from(new Set(joins.map((e) => e.contact?.phone).filter(Boolean) as string[])),
      leavePhones: Array.from(new Set(leaves.map((e) => e.contact?.phone).filter(Boolean) as string[])),
      recentActivities: campaignEvents.slice(0, 25).map((e) => ({
        id: e.id,
        eventType: e.eventType,
        title: e.title,
        phone: e.contact?.phone || '',
        name: e.contact?.name || null,
        createdAt: e.createdAt,
      })),
      topLeads,
    };
  });

  app.post('/api/campaigns', async (request, reply) => {
    const parsed = createCampaignSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const {
      name,
      instanceId,
      maxMembersPerGroup,
      maxClicksPerGroup,
      slug,
      fallbackUrl,
      welcomeMessage,
      goodbyeMessage,
      antiSpamEnabled,
    } = parsed.data;

    const generatedSlug =
      slug?.toLowerCase() ||
      `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now().toString(36).slice(-4)}`;

    const campaign = await prisma.campaign.create({
      data: {
        name,
        instanceId,
        maxMembersPerGroup,
        maxClicksPerGroup,
        welcomeMessage,
        goodbyeMessage,
        antiSpamEnabled,
        status: 'active',
        redirectLinks: {
          create: {
            slug: generatedSlug,
            fallbackUrl,
          },
        },
      },
      include: { redirectLinks: true },
    });

    await refreshRedirectCache(generatedSlug);
    return reply.code(201).send({ campaign });
  });

  app.patch('/api/campaigns/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = updateCampaignSettingsSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const campaign = await prisma.campaign.update({
      where: { id },
      data: parsed.data,
      include: { redirectLinks: true },
    });

    for (const link of campaign.redirectLinks) {
      await refreshRedirectCache(link.slug);
    }

    return { campaign };
  });

  app.post('/api/campaigns/:id/groups/batch', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = batchCreateGroupsSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const campaign = await prisma.campaign.findUnique({
      where: { id },
      include: { instance: true },
    });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });

    await groupOpsQueue.add('batch-create-groups', {
      campaignId: id,
      ...parsed.data,
    });

    return reply.code(202).send({
      queued: true,
      message: `Criação de ${parsed.data.count} grupo(s) enfileirada com delay anti-ban.`,
    });
  });

  app.post('/api/campaigns/:id/groups/batch-action', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = batchActionSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const campaign = await prisma.campaign.findUnique({ where: { id } });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });

    await groupOpsQueue.add('batch-update-groups', {
      campaignId: id,
      action: parsed.data.action,
      value: parsed.data.value,
    });

    return reply.code(202).send({ queued: true });
  });

  app.post('/api/campaigns/:id/groups/import', async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { groupJids?: string[] };
    const campaign = await prisma.campaign.findUnique({
      where: { id },
      include: { instance: true, groups: true, redirectLinks: true },
    });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });

    const provider = getProvider(campaign.instance.provider);
    if (!(provider instanceof EvolutionProvider)) {
      return reply.code(400).send({
        error: 'Importação automática de grupos disponível para instâncias Evolution API v2',
      });
    }

    const remoteGroups = await provider.fetchAllGroups(campaign.instance.apiToken);
    const existingJids = new Set(campaign.groups.map((g) => g.groupJid));
    const filterSet =
      Array.isArray(body.groupJids) && body.groupJids.length > 0 ? new Set(body.groupJids) : null;

    let imported = 0;
    let sortOrder = campaign.groups.length + 1;

    for (const rg of remoteGroups) {
      if (filterSet && !filterSet.has(rg.groupJid)) continue;
      if (existingJids.has(rg.groupJid)) continue;

      const inviteUrl = await provider
        .getGroupInviteLink(campaign.instance.apiToken, rg.groupJid)
        .catch(() => '');

      await prisma.whatsappGroup.create({
        data: {
          campaignId: id,
          groupJid: rg.groupJid,
          name: rg.name,
          inviteUrl,
          memberCount: rg.memberCount,
          isClosed: rg.isClosed,
          isFull: rg.memberCount >= campaign.maxMembersPerGroup,
          sortOrder: sortOrder++,
        },
      });
      imported++;
    }

    for (const link of campaign.redirectLinks) {
      await refreshRedirectCache(link.slug);
    }

    return { imported, totalRemote: remoteGroups.length };
  });

  app.post('/api/campaigns/:id/groups/sync', async (request, reply) => {
    const { id } = request.params as { id: string };
    const campaign = await prisma.campaign.findUnique({
      where: { id },
      include: { instance: true, groups: true, redirectLinks: true },
    });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });

    const provider = getProvider(campaign.instance.provider);
    let updated = 0;
    for (const group of campaign.groups) {
      try {
        const info = await provider.getGroupInfo(campaign.instance.apiToken, group.groupJid);
        await prisma.whatsappGroup.update({
          where: { id: group.id },
          data: {
            memberCount: info.memberCount,
            isClosed: info.isClosed,
            isFull: info.memberCount >= campaign.maxMembersPerGroup,
            inviteUrl: info.inviteUrl || group.inviteUrl,
          },
        });
        updated++;
      } catch (err) {
        request.log.warn({ err, groupJid: group.groupJid }, 'Failed to sync group');
      }
    }

    for (const link of campaign.redirectLinks) {
      await refreshRedirectCache(link.slug);
    }

    return { synced: updated, total: campaign.groups.length };
  });

  app.get('/api/campaigns/:id/export-contacts', async (request, reply) => {
    const { id } = request.params as { id: string };
    const campaign = await prisma.campaign.findUnique({
      where: { id },
      include: { instance: true, groups: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });

    const provider = getProvider(campaign.instance.provider);
    const rows: string[] = ['phone,group_name'];
    const seen = new Set<string>();

    for (const group of campaign.groups) {
      const phones = await provider
        .getGroupParticipants(campaign.instance.apiToken, group.groupJid)
        .catch(() => [] as string[]);
      for (const phone of phones) {
        if (!seen.has(phone)) {
          seen.add(phone);
          rows.push(`${sanitizeCsvCell(phone)},${sanitizeCsvCell(group.name)}`);
        }
      }
    }

    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="contatos-${campaign.id.slice(0, 8)}.csv"`)
      .send(rows.join('\n'));
  });

  app.get('/api/campaigns/:id/duplicates', async (request, reply) => {
    const { id } = request.params as { id: string };
    const campaign = await prisma.campaign.findUnique({
      where: { id },
      include: { instance: true, groups: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });

    const provider = getProvider(campaign.instance.provider);
    const phoneGroups = new Map<string, Array<{ groupId: string; groupJid: string; name: string }>>();

    for (const group of campaign.groups) {
      const phones = await provider
        .getGroupParticipants(campaign.instance.apiToken, group.groupJid)
        .catch(() => [] as string[]);
      for (const phone of phones) {
        const list = phoneGroups.get(phone) || [];
        list.push({ groupId: group.id, groupJid: group.groupJid, name: group.name });
        phoneGroups.set(phone, list);
      }
    }

    const duplicates = Array.from(phoneGroups.entries())
      .filter(([, groups]) => groups.length > 1)
      .map(([phone, groups]) => ({ phone, groups }));

    return { duplicates, totalDuplicates: duplicates.length };
  });

  app.post('/api/campaigns/:id/duplicates/remove', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = removeDuplicateSchema.safeParse(request.body || {});
    if (!parsed.success) {
      return reply.code(400).send({ error: 'phone e groupJid obrigatórios' });
    }
    const { phone, groupJid } = parsed.data;

    const campaign = await prisma.campaign.findUnique({
      where: { id },
      include: { instance: true, groups: { select: { groupJid: true } } },
    });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });

    const ownsGroup = campaign.groups.some((g) => g.groupJid === groupJid);
    if (!ownsGroup) {
      return reply.code(403).send({ error: 'Este grupo não pertence à campanha informada' });
    }

    const provider = getProvider(campaign.instance.provider);
    await provider.removeGroupParticipant(campaign.instance.apiToken, groupJid, phone);
    return { ok: true };
  });

  app.patch('/api/campaigns/:id/lists', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = updateListsSchema.safeParse(request.body || {});
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    const { whitelistPhones, blacklistPhones, antiSpamEnabled } = parsed.data;
    const updated = await prisma.campaign.update({
      where: { id },
      data: {
        ...(whitelistPhones !== undefined ? { whitelistPhones } : {}),
        ...(blacklistPhones !== undefined ? { blacklistPhones } : {}),
        ...(antiSpamEnabled !== undefined ? { antiSpamEnabled } : {}),
      },
    });
    return { campaign: updated };
  });

  app.delete('/api/campaigns/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = await prisma.campaign.findUnique({
      where: { id },
      include: { redirectLinks: true },
    });
    if (!existing) return reply.code(404).send({ error: 'Campanha não encontrada' });

    await prisma.campaign.delete({ where: { id } });
    for (const link of existing.redirectLinks) {
      await refreshRedirectCache(link.slug);
    }
    return { ok: true };
  });
}
