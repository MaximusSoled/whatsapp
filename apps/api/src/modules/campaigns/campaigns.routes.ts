import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { isAllowedMediaRef } from '../../lib/media-resolver.js';
import { prisma } from '../../lib/prisma.js';
import { sanitizeCsvCell } from '../../lib/text-utils.js';
import { isValidHttpUrl } from '../../lib/url-safety.js';
import { authenticate } from '../auth/auth.guard.js';
import { groupOpsQueue, schedulerQueue } from '../../queues/queues.js';
import { refreshRedirectCache } from '../redirector/redirector.service.js';
import { getProvider } from '../../providers/provider.factory.js';
import { EvolutionProvider } from '../../providers/evolution.provider.js';
import { identityPresetSchema } from './group-identity.service.js';
import {
  autoProvisionConfigSchema,
  collectAllCampaignAdminPhones,
  requestAutoProvisionIfNeeded,
} from './auto-provision.service.js';
import {
  computeDisconnectedActionIds,
  prepareDuplicatedCampaignFlow,
  shouldEnqueueOnCanvasSync,
} from './scheduler-enhancements.js';
import { filterInstanceIdsForProject, resolveRequestProject } from '../projects/project-context.js';
import { startFunnelExecution } from '../funnels/funnel-engine.js';
import {
  RETARGET_MAX_BATCH,
  computeConversionInsights,
  selectRetargetCandidates,
  type RetargetSegment,
} from './campaign-growth.js';

const httpUrlSchema = z.string().url().refine(isValidHttpUrl, 'Apenas URLs http:// ou https:// são permitidas');
const mediaRefSchema = z
  .string()
  .min(1)
  .refine(isAllowedMediaRef, 'Envie um arquivo ou informe uma URL http(s) válida');

const slugSchema = z
  .string()
  .trim()
  .min(2)
  .max(60)
  .regex(/^[a-z0-9-]+$/i, 'Use apenas letras, números e hífen no final do link');

const createCampaignSchema = z.object({
  name: z.string().trim().min(2).max(100),
  instanceId: z.string().uuid().nullable().optional(),
  maxMembersPerGroup: z.number().int().min(10).max(1024).default(1000),
  maxClicksPerGroup: z.number().int().min(10).max(10000).default(1800),
  slug: slugSchema.optional(),
  fallbackUrl: httpUrlSchema.optional(),
  description: z.string().max(512).optional(),
  photoUrl: mediaRefSchema.optional(),
  welcomeMessage: z.string().optional(),
  goodbyeMessage: z.string().optional(),
  antiSpamEnabled: z.boolean().default(false),
  autoProvisionConfig: autoProvisionConfigSchema.optional(),
  createInitialGroup: z.boolean().default(false),
});

const updateCampaignSettingsSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  instanceId: z.string().uuid().optional(),
  status: z.enum(['draft', 'active', 'finished']).optional(),
  description: z.string().max(512).nullable().optional(),
  photoUrl: mediaRefSchema.nullable().optional(),
  maxMembersPerGroup: z.number().int().min(10).max(1024).optional(),
  maxClicksPerGroup: z.number().int().min(10).max(10000).optional(),
  welcomeMessage: z.string().nullable().optional(),
  goodbyeMessage: z.string().nullable().optional(),
  antiSpamEnabled: z.boolean().optional(),
  whitelistPhones: z.array(z.string()).optional(),
  blacklistPhones: z.array(z.string()).optional(),
  identityPresets: z.array(identityPresetSchema).max(20).optional(),
  autoProvisionConfig: autoProvisionConfigSchema.optional(),
  slug: slugSchema.optional(),
  fallbackUrl: httpUrlSchema.nullable().or(z.literal('')).optional(),
  redirectActive: z.boolean().optional(),
});

const batchCreateGroupsSchema = z.object({
  prefix: z.string().trim().min(1).max(80),
  count: z.number().int().min(1).max(100),
  startIndex: z.number().int().min(1).optional(),
  description: z.string().max(512).optional(),
  photoUrl: mediaRefSchema.optional(),
  announceOnlyAdmins: z.boolean().default(true),
  participants: z.array(z.string()).default([]),
});

const batchActionSchema = z.object({
  action: z.enum(['open', 'close', 'rename', 'description', 'photo']),
  value: z.string().optional(),
});

const updateSingleGroupSchema = z.object({
  isClosed: z.boolean().optional(),
  isFull: z.boolean().optional(),
  name: z.string().trim().min(1).max(100).optional(),
  refreshInvite: z.boolean().optional(),
});

const reorderGroupsSchema = z.object({
  groupIds: z.array(z.string().uuid()).min(1).max(500),
});

const funnelLinksSchema = z.object({
  joinFunnelId: z.string().uuid().nullable().optional(),
  leaveFunnelId: z.string().uuid().nullable().optional(),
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

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function campaignsRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

  app.get('/api/campaigns', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const campaigns = await prisma.campaign.findMany({
      where: { projectId: project.id },
      orderBy: { createdAt: 'desc' },
      include: {
        instance: { select: { id: true, name: true, status: true, phoneNumber: true } },
        redirectLinks: true,
        groups: {
          select: {
            id: true,
            name: true,
            memberCount: true,
            clickCount: true,
            isFull: true,
            isClosed: true,
            sortOrder: true,
          },
          orderBy: { sortOrder: 'asc' },
        },
        scheduledActions: {
          where: { status: 'pending' },
          select: { id: true, scheduledFor: true, actionType: true },
          orderBy: { scheduledFor: 'asc' },
          take: 5,
        },
        _count: { select: { groups: true, scheduledActions: true } },
      },
    });
    return { campaigns };
  });

  app.get('/api/campaigns/:id', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const oneMinAgo = new Date(Date.now() - 60_000);
    const [
      campaign,
      linkedFunnels,
      availableFunnels,
      totalChips,
      connectedChips,
      recentScheduledActions,
      recentBroadcastSends,
    ] = await Promise.all([
      prisma.campaign.findFirst({
        where: { id, projectId: project.id },
        include: {
          instance: { select: { id: true, name: true, status: true, phoneNumber: true } },
          groups: { orderBy: { sortOrder: 'asc' } },
          redirectLinks: true,
          scheduledActions: { orderBy: { scheduledFor: 'asc' } },
        },
      }),
      prisma.funnel.findMany({
        where: { campaignId: id, projectId: project.id },
        select: { id: true, name: true, triggerType: true, active: true },
      }),
      prisma.funnel.findMany({
        where: {
          projectId: project.id,
          triggerType: { in: ['group_join', 'group_leave', 'manual', 'welcome'] },
        },
        select: { id: true, name: true, triggerType: true, campaignId: true, active: true },
        orderBy: { updatedAt: 'desc' },
      }),
      prisma.instance.count({ where: { projectId: project.id } }),
      prisma.instance.count({ where: { projectId: project.id, status: 'connected' } }),
      prisma.scheduledAction.findMany({
        where: {
          status: 'done',
          executedAt: { gte: oneMinAgo },
          campaign: { projectId: project.id },
        },
        select: { payload: true },
      }),
      prisma.broadcastItem.count({
        where: {
          status: 'sent',
          sentAt: { gte: oneMinAgo },
          broadcast: { projectId: project.id },
        },
      }),
    ]);

    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });

    const scheduledSendsLastMinute = recentScheduledActions.reduce((acc, row) => {
      const p =
        row.payload && typeof row.payload === 'object' && !Array.isArray(row.payload)
          ? (row.payload as Record<string, unknown>)
          : {};
      const report =
        p.executionReport && typeof p.executionReport === 'object' && !Array.isArray(p.executionReport)
          ? (p.executionReport as Record<string, unknown>)
          : null;
      const delivered =
        report && typeof report.delivered === 'number' && Number.isFinite(report.delivered)
          ? Math.max(0, Math.floor(report.delivered))
          : 1;
      return acc + delivered;
    }, 0);

    const health = {
      connectedChips,
      totalChips,
      sendsLastMinute: scheduledSendsLastMinute + recentBroadcastSends,
    };

    return { campaign, linkedFunnels, availableFunnels, health };
  });

  app.get('/api/campaigns/:id/analytics', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const campaign = await prisma.campaign.findFirst({
      where: { id, projectId: project.id },
      include: { groups: true, redirectLinks: true },
    });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });

    const totalGroupClicks = campaign.groups.reduce((acc, g) => acc + g.clickCount, 0);
    const totalLinkClicks = campaign.redirectLinks.reduce((acc, l) => acc + l.totalClicks, 0);
    const totalClicks = Math.max(totalLinkClicks, totalGroupClicks);
    const activeMembers = campaign.groups.reduce((acc, g) => acc + g.memberCount, 0);

    const [campaignEvents, shortLinks] = await Promise.all([
      prisma.leadEvent.findMany({
        where: {
          eventType: {
            in: [
              'group_join',
              'group_leave',
              'link_click',
              'message_received',
              'funnel_completed',
              'purchase',
              'purchase_approved',
              'survey_completed',
            ],
          },
          metadata: { path: ['campaignId'], equals: id },
        },
        orderBy: { createdAt: 'desc' },
        take: 5000,
        include: {
          contact: {
            select: { id: true, phone: true, name: true, tags: true, ltvCents: true, leadScore: true, customFields: true },
          },
        },
      }),
      prisma.shortLink.findMany({
        where: {
          projectId: project.id,
          metadata: { path: ['campaignId'], equals: id },
        },
        select: { code: true, label: true, clickCount: true, metadata: true },
        take: 500,
      }),
    ]);

    const joins = campaignEvents.filter((e) => e.eventType === 'group_join');
    const leaves = campaignEvents.filter((e) => e.eventType === 'group_leave');
    const retentionRate =
      joins.length > 0
        ? Math.max(0, Math.min(100, Math.round(((joins.length - leaves.length) / joins.length) * 100)))
        : 100;

    const conversion = computeConversionInsights({
      entryClicks: totalClicks,
      joins: joins.length,
      shortLinks: shortLinks.map((l) => ({
        code: l.code,
        label: l.label,
        clickCount: l.clickCount,
        metadata:
          l.metadata && typeof l.metadata === 'object' && !Array.isArray(l.metadata)
            ? (l.metadata as Record<string, unknown>)
            : null,
      })),
      events: campaignEvents.map((ev) => ({
        eventType: ev.eventType,
        contactId: ev.contactId,
        createdAt: ev.createdAt,
        metadata:
          ev.metadata && typeof ev.metadata === 'object' && !Array.isArray(ev.metadata)
            ? (ev.metadata as Record<string, unknown>)
            : null,
      })),
    });

    const scoreMap = new Map<
      string,
      {
        contactId: string;
        phone: string;
        name: string | null;
        score: number;
        leadScore: number;
        surveyScore: number | null;
        temperature: 'hot' | 'warm' | 'cold' | null;
        surveyCompleted: boolean;
        surveySummary: string | null;
        events: number;
        lastAction: string;
      }
    >();

    for (const ev of campaignEvents) {
      if (!ev.contact) continue;
      const evMeta =
        ev.metadata && typeof ev.metadata === 'object' && !Array.isArray(ev.metadata)
          ? (ev.metadata as Record<string, unknown>)
          : {};
      const cf =
        ev.contact.customFields && typeof ev.contact.customFields === 'object' && !Array.isArray(ev.contact.customFields)
          ? (ev.contact.customFields as Record<string, unknown>)
          : {};

      const rawTemp = cf.leadTemperature ?? evMeta.temperature;
      const temp: 'hot' | 'warm' | 'cold' | null =
        rawTemp === 'hot' || rawTemp === 'warm' || rawTemp === 'cold' ? rawTemp : null;

      const unifiedScore = ev.contact.leadScore || (typeof cf.leadScore === 'number' ? cf.leadScore : 0);

      const prev = scoreMap.get(ev.contact.id) || {
        contactId: ev.contact.id,
        phone: ev.contact.phone,
        name: ev.contact.name,
        score: unifiedScore,
        leadScore: unifiedScore,
        surveyScore: typeof cf.surveyScore === 'number' ? cf.surveyScore : null,
        temperature: temp,
        surveyCompleted: ev.eventType === 'survey_completed' || cf.surveyCampaignId === id,
        surveySummary: typeof cf.surveySummary === 'string' ? cf.surveySummary : null,
        events: 0,
        lastAction: ev.title,
      };
      prev.events += 1;
      if (ev.eventType === 'survey_completed') {
        prev.surveyCompleted = true;
        if (typeof evMeta.surveyScore === 'number' && prev.surveyScore === null) {
          prev.surveyScore = evMeta.surveyScore;
        }
      }
      scoreMap.set(ev.contact.id, prev);
    }

    const allScored = Array.from(scoreMap.values());
    const topLeads = allScored
      .sort((a, b) => b.leadScore - a.leadScore)
      .slice(0, 25);

    const surveyStats = {
      totalResponses: allScored.filter((l) => l.surveyCompleted).length,
      hotCount: allScored.filter((l) => l.surveyCompleted && l.temperature === 'hot').length,
      warmCount: allScored.filter((l) => l.surveyCompleted && l.temperature === 'warm').length,
      coldCount: allScored.filter((l) => l.surveyCompleted && l.temperature === 'cold').length,
    };

    return {
      funnel: {
        clicks: totalClicks,
        joins: joins.length,
        leaves: leaves.length,
        activeMembers,
        retentionRate,
        checkoutClicks: conversion.checkoutClicks,
        checkoutLeads: conversion.checkoutLeads,
        purchases: conversion.purchases,
        revenueCents: conversion.revenueCents,
        clickToJoinRate: conversion.clickToJoinRate,
        joinToCheckoutRate: conversion.joinToCheckoutRate,
        checkoutToPurchaseRate: conversion.checkoutToPurchaseRate,
      },
      bestMessages: conversion.bestMessages,
      bestHours: conversion.bestHours,
      abComparison: conversion.abComparison,
      surveyStats,
      joinPhones: Array.from(new Set(joins.map((e) => e.contact?.phone).filter(Boolean) as string[])),
      leavePhones: Array.from(new Set(leaves.map((e) => e.contact?.phone).filter(Boolean) as string[])),
      recentActivities: campaignEvents.slice(0, 40).map((e) => ({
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

  const retargetSegmentSchema = z.enum([
    'not_surveyed',
    'no_checkout_click',
    'clicked_not_bought',
    'hot_not_bought',
    'left_group',
  ]);

  async function loadRetargetPool(
    projectId: string,
    campaignId: string,
    segment: RetargetSegment,
    excludeBuyers: boolean,
    funnelId?: string,
  ) {
    const events = await prisma.leadEvent.findMany({
      where: {
        contactId: { not: null },
        contact: { projectId },
        eventType: {
          in: ['group_join', 'group_leave', 'survey_completed', 'link_click', 'purchase', 'purchase_approved'],
        },
        metadata: { path: ['campaignId'], equals: campaignId },
      },
      select: { contactId: true, eventType: true },
      take: 5000,
    });

    const joinedContactIds = new Set<string>();
    const leftContactIds = new Set<string>();
    const surveyedContactIds = new Set<string>();
    const clickedCheckoutContactIds = new Set<string>();
    const purchasedContactIds = new Set<string>();
    const allContactIds = new Set<string>();

    for (const ev of events) {
      if (!ev.contactId) continue;
      allContactIds.add(ev.contactId);
      if (ev.eventType === 'group_join') joinedContactIds.add(ev.contactId);
      else if (ev.eventType === 'group_leave') leftContactIds.add(ev.contactId);
      else if (ev.eventType === 'survey_completed') surveyedContactIds.add(ev.contactId);
      else if (ev.eventType === 'link_click') clickedCheckoutContactIds.add(ev.contactId);
      else if (ev.eventType === 'purchase' || ev.eventType === 'purchase_approved') {
        purchasedContactIds.add(ev.contactId);
      }
    }

    const ids = Array.from(allContactIds);
    const [contacts, activeExecs] = ids.length
      ? await Promise.all([
          prisma.contact.findMany({
            where: { id: { in: ids }, projectId },
            select: { id: true, phone: true, name: true, tags: true, ltvCents: true, customFields: true },
          }),
          funnelId
            ? prisma.funnelExecution.findMany({
                where: {
                  funnelId,
                  contactId: { in: ids },
                  status: { in: ['running', 'waiting_reply', 'waiting_delay', 'paused'] },
                },
                select: { contactId: true },
              })
            : Promise.resolve([]),
        ])
      : [[], []];

    const activeInFunnelContactIds = new Set(activeExecs.map((e) => e.contactId));

    return selectRetargetCandidates({
      segment,
      excludeBuyers,
      joinedContactIds,
      leftContactIds,
      surveyedContactIds,
      clickedCheckoutContactIds,
      purchasedContactIds,
      activeInFunnelContactIds,
      contacts: contacts.map((c) => ({
        id: c.id,
        phone: c.phone,
        name: c.name,
        tags: c.tags,
        ltvCents: c.ltvCents,
        customFields:
          c.customFields && typeof c.customFields === 'object' && !Array.isArray(c.customFields)
            ? (c.customFields as Record<string, unknown>)
            : null,
      })),
      limit: RETARGET_MAX_BATCH,
    });
  }

  app.get('/api/campaigns/:id/retarget-preview', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const campaign = await prisma.campaign.findFirst({
      where: { id, projectId: project.id },
      select: { id: true },
    });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });

    const querySchema = z.object({
      segment: retargetSegmentSchema.default('no_checkout_click'),
      excludeBuyers: z
        .enum(['true', 'false'])
        .optional()
        .transform((v) => v !== 'false'),
      funnelId: z.string().uuid().optional(),
    });
    const parsed = querySchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    let funnelInfo: { id: string; name: string; active: boolean } | null = null;
    if (parsed.data.funnelId) {
      const f = await prisma.funnel.findFirst({
        where: { id: parsed.data.funnelId, projectId: project.id },
        select: { id: true, name: true, active: true },
      });
      if (!f) return reply.code(404).send({ error: 'Fluxo não encontrado neste projeto.' });
      funnelInfo = f;
    }

    const pool = await loadRetargetPool(
      project.id,
      id,
      parsed.data.segment,
      parsed.data.excludeBuyers,
      funnelInfo?.id,
    );

    return {
      segment: parsed.data.segment,
      eligibleCount: pool.eligible.length,
      skippedBuyers: pool.skippedBuyers,
      skippedAlreadyActive: pool.skippedAlreadyActive,
      cappedCount: pool.cappedCount,
      maxBatch: RETARGET_MAX_BATCH,
      funnel: funnelInfo,
    };
  });

  app.post('/api/campaigns/:id/retarget-funnel', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const campaign = await prisma.campaign.findFirst({
      where: { id, projectId: project.id },
      select: { id: true, name: true },
    });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });

    const bodySchema = z.object({
      funnelId: z.string().uuid(),
      segment: retargetSegmentSchema,
      excludeBuyers: z.boolean().default(true),
      instanceId: z.string().uuid().optional(),
    });
    const parsed = bodySchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const funnel = await prisma.funnel.findFirst({
      where: { id: parsed.data.funnelId, projectId: project.id },
      select: { id: true, name: true, active: true, instanceId: true },
    });
    if (!funnel) return reply.code(404).send({ error: 'Fluxo não encontrado neste projeto.' });
    if (!funnel.active) {
      return reply.code(409).send({
        error: `O fluxo "${funnel.name}" está pausado. Ative-o antes de disparar para os leads do grupo.`,
      });
    }

    let resolvedInstanceId = parsed.data.instanceId;
    if (resolvedInstanceId) {
      const validInst = await prisma.instance.findFirst({
        where: { id: resolvedInstanceId, projectId: project.id },
        select: { id: true, status: true, provider: true },
      });
      if (!validInst) {
        return reply.code(400).send({ error: 'Chip selecionado não pertence a este projeto.' });
      }
    } else if (funnel.instanceId) {
      // Strictly respect configured instance (including meta_cloud Option A — NO-07 / MUST-24)
      resolvedInstanceId = funnel.instanceId;
    }

    const pool = await loadRetargetPool(
      project.id,
      id,
      parsed.data.segment,
      parsed.data.excludeBuyers,
      funnel.id,
    );

    if (pool.eligible.length === 0) {
      return reply.code(400).send({
        error: 'Nenhum lead elegível encontrado para este público no momento.',
      });
    }

    let started = 0;
    let skipped = 0;
    for (const contact of pool.eligible) {
      const exec = await startFunnelExecution(funnel.id, contact.id, resolvedInstanceId);
      if (exec) started += 1;
      else skipped += 1;
    }

    return {
      funnelId: funnel.id,
      funnelName: funnel.name,
      segment: parsed.data.segment,
      started,
      skipped,
      skippedBuyers: pool.skippedBuyers,
      skippedAlreadyActive: pool.skippedAlreadyActive,
      cappedCount: pool.cappedCount,
    };
  });

  app.post('/api/campaigns', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const parsed = createCampaignSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const {
      name,
      instanceId,
      maxMembersPerGroup,
      maxClicksPerGroup,
      slug,
      fallbackUrl,
      description,
      photoUrl,
      welcomeMessage,
      goodbyeMessage,
      antiSpamEnabled,
      autoProvisionConfig,
      createInitialGroup,
    } = parsed.data;

    const generatedSlug =
      slug?.toLowerCase() ||
      `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now().toString(36).slice(-4)}`;

    const slugTaken = await prisma.redirectLink.findUnique({ where: { slug: generatedSlug } });
    if (slugTaken) {
      return reply.code(409).send({ error: `O endereço "${generatedSlug}" já está em uso por outro lançamento.` });
    }

    let primaryInst: { id: string; phoneNumber: string | null } | null = null;
    if (instanceId) {
      primaryInst = await prisma.instance.findFirst({
        where: { id: instanceId, projectId: project.id },
        select: { id: true, phoneNumber: true },
      });
      if (!primaryInst) {
        return reply.code(404).send({ error: 'Instância principal não encontrada neste cliente/projeto.' });
      }
    } else if (createInitialGroup) {
      return reply.code(400).send({
        error: 'Conecte e selecione um WhatsApp para criar o Grupo #01 agora, ou desmarque essa opção para salvar como rascunho.',
      });
    }

    if (autoProvisionConfig?.backupInstanceIds?.length) {
      const { foreign } = await filterInstanceIdsForProject(
        autoProvisionConfig.backupInstanceIds,
        project.id,
      );
      if (foreign.length > 0) {
        return reply.code(400).send({
          error: 'Um ou mais chips reservas selecionados não pertencem a este cliente/projeto.',
        });
      }
    }

    const adminPhonesForWhitelist = await collectAllCampaignAdminPhones({
      projectId: project.id,
      instance: primaryInst,
      autoProvisionConfig,
    });

    const campaign = await prisma.campaign.create({
      data: {
        projectId: project.id,
        name,
        instanceId: primaryInst?.id ?? null,
        maxMembersPerGroup,
        maxClicksPerGroup,
        description,
        photoUrl,
        welcomeMessage,
        goodbyeMessage,
        antiSpamEnabled,
        whitelistPhones: adminPhonesForWhitelist,
        ...(autoProvisionConfig ? { autoProvisionConfig } : {}),
        status: primaryInst ? 'active' : 'draft',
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
    if (createInitialGroup && primaryInst) {
      void requestAutoProvisionIfNeeded(campaign.id, 'initial').catch(() => {});
    }
    return reply.code(201).send({ campaign });
  });

  const duplicateCampaignSchema = z.object({
    name: z.string().trim().min(2).max(100),
    groupNamePrefix: z.string().trim().min(2).max(80),
    description: z.string().trim().min(1).max(512),
    photoUrl: mediaRefSchema,
    slug: slugSchema,
    fallbackUrl: httpUrlSchema.nullable().or(z.literal('')).optional(),
    instanceId: z.string().uuid().nullable().optional(),
    backupInstanceIds: z.array(z.string().uuid()).max(20).default([]),
    adminPhones: z.array(z.string().max(40)).max(100).default([]),
    maxMembersPerGroup: z.number().int().min(10).max(1024).default(1000),
    maxClicksPerGroup: z.number().int().min(10).max(10000).default(1800),
    autoProvisionEnabled: z.boolean().default(true),
    bufferThresholdPct: z.number().int().min(30).max(100).default(80),
    folder: z.string().trim().max(60).default('Geral'),
    newStartDateBrt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    startPaused: z.boolean().default(true),
    createInitialGroup: z.boolean().default(false),
  });

  app.post('/api/campaigns/:id/duplicate', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const idCheck = z.string().uuid().safeParse(id);
    if (!idCheck.success) return reply.code(400).send({ error: 'ID de campanha inválido.' });

    const parsed = duplicateCampaignSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const source = await prisma.campaign.findFirst({
      where: { id, projectId: project.id },
      include: {
        redirectLinks: true,
        scheduledActions: { orderBy: { scheduledFor: 'asc' } },
      },
    });
    if (!source) return reply.code(404).send({ error: 'Campanha de origem não encontrada neste projeto.' });

    const normalizedSlug = parsed.data.slug.toLowerCase();
    const slugTaken = await prisma.redirectLink.findUnique({ where: { slug: normalizedSlug } });
    if (slugTaken) {
      return reply.code(409).send({
        error: `O endereço "/g/${normalizedSlug}" já está em uso por outro lançamento. Escolha outro final para o link.`,
      });
    }

    let primaryInst: { id: string; phoneNumber: string | null; provider: string } | null = null;
    if (parsed.data.instanceId) {
      primaryInst = await prisma.instance.findFirst({
        where: { id: parsed.data.instanceId, projectId: project.id },
        select: { id: true, phoneNumber: true, provider: true },
      });
      if (!primaryInst) {
        return reply.code(404).send({ error: 'Chip principal não encontrado neste cliente/projeto.' });
      }
      if (primaryInst.provider === 'meta_cloud') {
        return reply.code(400).send({
          error: 'A API Oficial não cria grupos de WhatsApp. Selecione um chip WhatsApp Web ou deixe sem chip para salvar como rascunho.',
        });
      }
    } else if (parsed.data.createInitialGroup) {
      return reply.code(400).send({
        error: 'Conecte e selecione um WhatsApp para criar o Grupo #01 agora, ou desmarque essa opção para salvar como rascunho.',
      });
    }

    const safeBackupIds = Array.from(
      new Set(parsed.data.backupInstanceIds.filter((bid) => bid !== primaryInst?.id)),
    );
    if (safeBackupIds.length > 0) {
      const { foreign } = await filterInstanceIdsForProject(safeBackupIds, project.id);
      if (foreign.length > 0) {
        return reply.code(400).send({
          error: 'Um ou mais chips reservas selecionados não pertencem a este cliente/projeto.',
        });
      }
      const metaBackups = await prisma.instance.count({
        where: { id: { in: safeBackupIds }, projectId: project.id, provider: 'meta_cloud' },
      });
      if (metaBackups > 0) {
        return reply.code(400).send({
          error: 'Chips da API Oficial não podem ser selecionados como administradores reserva de grupos.',
        });
      }
    }

    const cleanedAdminPhones = Array.from(
      new Set(
        parsed.data.adminPhones
          .map((p) => p.replace(/\D/g, ''))
          .filter((p) => p.length >= 10),
      ),
    );

    const sourceCfg =
      source.autoProvisionConfig && typeof source.autoProvisionConfig === 'object' && !Array.isArray(source.autoProvisionConfig)
        ? (source.autoProvisionConfig as Record<string, unknown>)
        : {};

    const idMap = new Map<string, string>();
    for (const act of source.scheduledActions) {
      idMap.set(act.id, randomUUID());
    }

    const prepared = prepareDuplicatedCampaignFlow({
      sourceActions: source.scheduledActions.map((act) => ({
        id: act.id,
        actionType: act.actionType,
        scheduledFor: act.scheduledFor,
        recurrenceRule: act.recurrenceRule,
        payload:
          act.payload && typeof act.payload === 'object' && !Array.isArray(act.payload)
            ? (act.payload as Record<string, unknown>)
            : {},
      })),
      idMap,
      newStartDateBrt: parsed.data.newStartDateBrt,
      startPaused: parsed.data.startPaused,
      sourceCanvasState: sourceCfg.canvasState,
    });

    const disconnectedIds = computeDisconnectedActionIds({
      actions: prepared.actions.map((a) => ({
        id: a.id,
        scheduledFor: a.scheduledFor,
        standaloneAction: a.standaloneAction,
        standaloneTimer: a.standaloneTimer,
      })),
      removedDefaultEdges: prepared.canvasState?.removedDefaultEdges || [],
      customEdges: prepared.canvasState?.customEdges || [],
    });

    const nextAutoProvisionConfig = {
      enabled: parsed.data.autoProvisionEnabled,
      bufferThresholdPct: parsed.data.bufferThresholdPct,
      maxAutoGroups: typeof sourceCfg.maxAutoGroups === 'number' ? sourceCfg.maxAutoGroups : 50,
      groupNamePrefix: parsed.data.groupNamePrefix,
      announceOnlyAdmins:
        typeof sourceCfg.announceOnlyAdmins === 'boolean' ? sourceCfg.announceOnlyAdmins : true,
      backupInstanceIds: safeBackupIds,
      adminPhones: cleanedAdminPhones,
      folder: parsed.data.folder.trim() || 'Geral',
      ...(prepared.canvasState ? { canvasState: prepared.canvasState } : {}),
    };

    const adminPhonesForWhitelist = await collectAllCampaignAdminPhones({
      projectId: project.id,
      instance: primaryInst,
      autoProvisionConfig: nextAutoProvisionConfig as never,
    });

    const cleanFallback = parsed.data.fallbackUrl ? parsed.data.fallbackUrl : undefined;

    const campaign = await prisma.$transaction(async (tx) => {
      const created = await tx.campaign.create({
        data: {
          projectId: project.id,
          name: parsed.data.name,
          instanceId: primaryInst?.id ?? null,
          maxMembersPerGroup: parsed.data.maxMembersPerGroup,
          maxClicksPerGroup: parsed.data.maxClicksPerGroup,
          description: parsed.data.description,
          photoUrl: parsed.data.photoUrl,
          welcomeMessage: source.welcomeMessage,
          goodbyeMessage: source.goodbyeMessage,
          antiSpamEnabled: source.antiSpamEnabled,
          whitelistPhones: adminPhonesForWhitelist,
          ...(Array.isArray(source.identityPresets)
            ? { identityPresets: source.identityPresets as object }
            : {}),
          autoProvisionConfig: nextAutoProvisionConfig as object,
          status: primaryInst && !parsed.data.startPaused ? 'active' : 'draft',
          redirectLinks: {
            create: {
              slug: normalizedSlug,
              fallbackUrl: cleanFallback,
            },
          },
        },
        include: { redirectLinks: true },
      });

      if (prepared.actions.length > 0) {
        await tx.scheduledAction.createMany({
          data: prepared.actions.map((act) => ({
            id: act.id,
            campaignId: created.id,
            actionType: act.actionType,
            scheduledFor: act.scheduledFor,
            recurrenceRule: act.recurrenceRule,
            status: 'pending',
            payload: {
              ...act.payload,
              disconnected: disconnectedIds.has(act.id),
            } as object,
          })),
        });
      }

      return created;
    });

    await refreshRedirectCache(normalizedSlug);

    if (!parsed.data.startPaused) {
      for (const act of prepared.actions) {
        const shouldDisconnect = disconnectedIds.has(act.id);
        if (
          shouldEnqueueOnCanvasSync({
            shouldDisconnect,
            targetFilter: act.payload.targetFilter,
            expiresAt: act.payload.expiresAt,
            scheduledFor: act.scheduledFor,
          })
        ) {
          await schedulerQueue.add(
            'execute-scheduled-action',
            { scheduledActionId: act.id },
            {
              delay: Math.max(0, act.scheduledFor.getTime() - Date.now()),
              jobId: `sched_${act.id}`,
            },
          );
        }
      }
    }

    if (parsed.data.createInitialGroup && primaryInst) {
      void requestAutoProvisionIfNeeded(campaign.id, 'initial').catch(() => {});
    }

    return reply.code(201).send({
      campaign,
      duplicatedSchedules: prepared.actions.length,
    });
  });

  app.patch('/api/campaigns/:id', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const parsed = updateCampaignSettingsSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const existing = await prisma.campaign.findFirst({
      where: { id, projectId: project.id },
      include: {
        redirectLinks: true,
        instance: { select: { id: true, phoneNumber: true } },
      },
    });
    if (!existing) return reply.code(404).send({ error: 'Campanha não encontrada' });

    const { slug, fallbackUrl, redirectActive, ...campaignFields } = parsed.data;
    const oldSlugs = existing.redirectLinks.map((l) => l.slug);

    if (slug !== undefined) {
      const normalizedSlug = slug.toLowerCase();
      const conflict = await prisma.redirectLink.findFirst({
        where: { slug: normalizedSlug, NOT: { campaignId: id } },
      });
      if (conflict) {
        return reply.code(409).send({ error: `O endereço "${normalizedSlug}" já está em uso por outra campanha.` });
      }
    }

    let nextPrimaryInstance = existing.instance;
    if (campaignFields.instanceId !== undefined && campaignFields.instanceId !== existing.instanceId) {
      const candidate = await prisma.instance.findFirst({
        where: { id: campaignFields.instanceId, projectId: project.id },
        select: { id: true, phoneNumber: true },
      });
      if (!candidate) {
        return reply.code(400).send({ error: 'Instância principal não encontrada neste cliente/projeto.' });
      }
      nextPrimaryInstance = candidate;
    }

    if (campaignFields.status === 'active' && !nextPrimaryInstance) {
      return reply.code(400).send({
        error: 'Conecte e selecione um WhatsApp principal antes de ativar este lançamento.',
      });
    }

    if (campaignFields.autoProvisionConfig?.backupInstanceIds?.length) {
      const { foreign } = await filterInstanceIdsForProject(
        campaignFields.autoProvisionConfig.backupInstanceIds,
        project.id,
      );
      if (foreign.length > 0) {
        return reply.code(400).send({
          error: 'Um ou mais chips reservas selecionados não pertencem a este cliente/projeto.',
        });
      }
    }

    if (campaignFields.autoProvisionConfig !== undefined) {
      const existingCfg =
        existing.autoProvisionConfig && typeof existing.autoProvisionConfig === 'object'
          ? (existing.autoProvisionConfig as Record<string, unknown>)
          : {};
      if (existingCfg.canvasState !== undefined) {
        (campaignFields.autoProvisionConfig as Record<string, unknown>).canvasState =
          existingCfg.canvasState;
      }
      const adminPhones = await collectAllCampaignAdminPhones({
        projectId: project.id,
        instance: nextPrimaryInstance,
        autoProvisionConfig: campaignFields.autoProvisionConfig,
      });
      const baseWhitelist = campaignFields.whitelistPhones ?? existing.whitelistPhones ?? [];
      campaignFields.whitelistPhones = Array.from(new Set([...baseWhitelist, ...adminPhones]));
    }

    const campaign = await prisma.campaign.update({
      where: { id },
      data: campaignFields,
      include: { redirectLinks: true },
    });

    if (slug !== undefined || fallbackUrl !== undefined || redirectActive !== undefined) {
      const primaryLink = existing.redirectLinks[0];
      const cleanFallback = fallbackUrl === '' ? null : fallbackUrl;
      if (primaryLink) {
        await prisma.redirectLink.update({
          where: { id: primaryLink.id },
          data: {
            ...(slug !== undefined ? { slug: slug.toLowerCase() } : {}),
            ...(cleanFallback !== undefined ? { fallbackUrl: cleanFallback } : {}),
            ...(redirectActive !== undefined ? { active: redirectActive } : {}),
          },
        });
      } else {
        const createdSlug =
          slug?.toLowerCase() ||
          `${campaign.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now().toString(36).slice(-4)}`;
        await prisma.redirectLink.create({
          data: {
            campaignId: id,
            slug: createdSlug,
            fallbackUrl: cleanFallback ?? null,
            active: redirectActive ?? true,
          },
        });
      }
    }

    const refreshed = await prisma.campaign.findUnique({
      where: { id },
      include: {
        instance: { select: { id: true, name: true, status: true, phoneNumber: true } },
        groups: { orderBy: { sortOrder: 'asc' } },
        redirectLinks: true,
        scheduledActions: { orderBy: { scheduledFor: 'asc' } },
      },
    });

    const allSlugs = new Set([...oldSlugs, ...(refreshed?.redirectLinks.map((l) => l.slug) || [])]);
    for (const s of allSlugs) {
      await refreshRedirectCache(s);
    }

    return { campaign: refreshed };
  });

  app.put('/api/campaigns/:id/funnel-links', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const parsed = funnelLinksSchema.safeParse(request.body || {});
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const campaign = await prisma.campaign.findFirst({
      where: { id, projectId: project.id },
      select: { id: true },
    });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });

    const { joinFunnelId, leaveFunnelId } = parsed.data;

    if (joinFunnelId !== undefined) {
      if (joinFunnelId) {
        const target = await prisma.funnel.findFirst({
          where: { id: joinFunnelId, projectId: project.id },
        });
        if (!target) return reply.code(404).send({ error: 'Funil de entrada não encontrado' });
      }
      await prisma.funnel.updateMany({
        where: { campaignId: id, projectId: project.id, triggerType: 'group_join' },
        data: { campaignId: null },
      });
      if (joinFunnelId) {
        await prisma.funnel.update({
          where: { id: joinFunnelId },
          data: { campaignId: id, triggerType: 'group_join' },
        });
      }
    }

    if (leaveFunnelId !== undefined) {
      if (leaveFunnelId) {
        const target = await prisma.funnel.findFirst({
          where: { id: leaveFunnelId, projectId: project.id },
        });
        if (!target) return reply.code(404).send({ error: 'Funil de saída não encontrado' });
      }
      await prisma.funnel.updateMany({
        where: { campaignId: id, projectId: project.id, triggerType: 'group_leave' },
        data: { campaignId: null },
      });
      if (leaveFunnelId) {
        await prisma.funnel.update({
          where: { id: leaveFunnelId },
          data: { campaignId: id, triggerType: 'group_leave' },
        });
      }
    }

    const linkedFunnels = await prisma.funnel.findMany({
      where: { campaignId: id, projectId: project.id },
      select: { id: true, name: true, triggerType: true, active: true },
    });
    return { linkedFunnels };
  });

  app.post('/api/campaigns/:id/groups/batch', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const parsed = batchCreateGroupsSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const campaign = await prisma.campaign.findFirst({
      where: { id, projectId: project.id },
      include: { instance: true, groups: { select: { sortOrder: true } } },
    });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });
    if (!campaign.instance) {
      return reply.code(400).send({ error: 'Conecte e selecione um WhatsApp principal antes de criar grupos.' });
    }

    const cleanedParticipants = parsed.data.participants
      .map((p) => p.replace(/\D/g, ''))
      .filter((p) => p.length >= 10);

    if (cleanedParticipants.length === 0) {
      const instPhone = (campaign.instance.phoneNumber || '').replace(/\D/g, '');
      if (instPhone.length >= 10) {
        cleanedParticipants.push(instPhone);
      } else {
        return reply.code(400).send({
          error:
            'O WhatsApp exige pelo menos 1 número inicial (admin/equipe com DDI, ex: 5511999999999) para criar grupos automaticamente.',
        });
      }
    }

    const maxSortOrder = campaign.groups.reduce((max, g) => Math.max(max, g.sortOrder), 0);
    const startIndex = parsed.data.startIndex ?? maxSortOrder + 1;

    await groupOpsQueue.add('batch-create-groups', {
      campaignId: id,
      ...parsed.data,
      startIndex,
      participants: cleanedParticipants,
    });

    return reply.code(202).send({
      queued: true,
      startIndex,
      message: `Criação de ${parsed.data.count} grupo(s) a partir de #${String(startIndex).padStart(2, '0')} enfileirada com pausa anti-ban.`,
    });
  });

  app.post('/api/campaigns/:id/groups/batch-action', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const parsed = batchActionSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    if (parsed.data.action === 'photo' && (!parsed.data.value || !isAllowedMediaRef(parsed.data.value))) {
      return reply.code(400).send({ error: 'Envie uma imagem válida ou informe uma URL http(s) de foto.' });
    }

    const campaign = await prisma.campaign.findFirst({ where: { id, projectId: project.id } });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });

    await groupOpsQueue.add('batch-update-groups', {
      campaignId: id,
      action: parsed.data.action,
      value: parsed.data.value,
    });

    return reply.code(202).send({ queued: true });
  });

  app.post('/api/campaigns/:id/groups/reorder', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const parsed = reorderGroupsSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const campaign = await prisma.campaign.findFirst({
      where: { id, projectId: project.id },
      include: { groups: { select: { id: true } }, redirectLinks: { select: { slug: true } } },
    });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });

    const validIds = new Set(campaign.groups.map((g) => g.id));
    const orderedIds = parsed.data.groupIds.filter((gid) => validIds.has(gid));
    if (orderedIds.length === 0) {
      return reply.code(400).send({ error: 'Nenhum grupo válido para reordenar.' });
    }

    await prisma.$transaction(
      orderedIds.map((gid, idx) =>
        prisma.whatsappGroup.update({
          where: { id: gid },
          data: { sortOrder: idx + 1 },
        }),
      ),
    );

    for (const link of campaign.redirectLinks) {
      await refreshRedirectCache(link.slug);
    }

    return { ok: true };
  });

  app.patch('/api/campaigns/:id/groups/:groupId', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id, groupId } = request.params as { id: string; groupId: string };
    const parsed = updateSingleGroupSchema.safeParse(request.body || {});
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const group = await prisma.whatsappGroup.findFirst({
      where: { id: groupId, campaignId: id, campaign: { projectId: project.id } },
      include: { campaign: { include: { instance: true, redirectLinks: true } } },
    });
    if (!group) return reply.code(404).send({ error: 'Grupo não encontrado nesta campanha.' });
    if (!group.campaign.instance) {
      return reply.code(400).send({ error: 'Conecte um WhatsApp principal a este lançamento antes de alterar grupos.' });
    }

    const provider = getProvider(group.campaign.instance.provider);
    const token = group.campaign.instance.apiToken;
    const dataToUpdate: { isClosed?: boolean; isFull?: boolean; name?: string; inviteUrl?: string } = {};

    try {
      if (parsed.data.isClosed !== undefined && parsed.data.isClosed !== group.isClosed) {
        await provider.setGroupAnnounce(token, group.groupJid, parsed.data.isClosed);
        dataToUpdate.isClosed = parsed.data.isClosed;
      }

      if (parsed.data.name !== undefined && parsed.data.name !== group.name) {
        await provider.updateGroupName(token, group.groupJid, parsed.data.name);
        dataToUpdate.name = parsed.data.name;
      }

      if (parsed.data.isFull !== undefined) {
        dataToUpdate.isFull = parsed.data.isFull;
      }

      if (parsed.data.refreshInvite) {
        const invite = await provider.getGroupInviteLink(token, group.groupJid);
        if (invite) dataToUpdate.inviteUrl = invite;
      }
    } catch (err) {
      return reply.code(502).send({
        error: err instanceof Error ? err.message : 'Erro ao atualizar grupo no WhatsApp',
      });
    }

    const updated =
      Object.keys(dataToUpdate).length > 0
        ? await prisma.whatsappGroup.update({ where: { id: groupId }, data: dataToUpdate })
        : group;

    for (const link of group.campaign.redirectLinks) {
      await refreshRedirectCache(link.slug);
    }

    return { group: updated };
  });

  app.delete('/api/campaigns/:id/groups/:groupId', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id, groupId } = request.params as { id: string; groupId: string };
    const group = await prisma.whatsappGroup.findFirst({
      where: { id: groupId, campaignId: id, campaign: { projectId: project.id } },
      include: { campaign: { include: { redirectLinks: { select: { slug: true } } } } },
    });
    if (!group) return reply.code(404).send({ error: 'Grupo não encontrado nesta campanha.' });

    await prisma.whatsappGroup.delete({ where: { id: groupId } });
    for (const link of group.campaign.redirectLinks) {
      await refreshRedirectCache(link.slug);
    }

    return { ok: true };
  });

  app.post('/api/campaigns/:id/groups/import', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { groupJids?: string[] };
    const campaign = await prisma.campaign.findFirst({
      where: { id, projectId: project.id },
      include: { instance: true, groups: true, redirectLinks: true },
    });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });
    if (!campaign.instance) {
      return reply.code(400).send({ error: 'Conecte um WhatsApp principal antes de importar grupos.' });
    }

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
    let sortOrder = campaign.groups.reduce((max, g) => Math.max(max, g.sortOrder), 0) + 1;

    for (const rg of remoteGroups) {
      if (filterSet && !filterSet.has(rg.groupJid)) continue;
      if (existingJids.has(rg.groupJid)) continue;

      const inviteUrl = await provider
        .getGroupInviteLink(campaign.instance.apiToken, rg.groupJid)
        .catch(() => '');

      try {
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
      } catch (err) {
        if ((err as { code?: string })?.code === 'P2002') continue;
        throw err;
      }
    }

    for (const link of campaign.redirectLinks) {
      await refreshRedirectCache(link.slug);
    }

    return { imported, totalRemote: remoteGroups.length };
  });

  app.post('/api/campaigns/:id/groups/sync', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const campaign = await prisma.campaign.findFirst({
      where: { id, projectId: project.id },
      include: { instance: true, groups: true, redirectLinks: true },
    });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });
    if (!campaign.instance) {
      return reply.code(400).send({ error: 'Conecte um WhatsApp principal antes de sincronizar grupos.' });
    }

    const provider = getProvider(campaign.instance.provider);
    let updated = 0;
    for (const group of campaign.groups) {
      try {
        const info = await provider.getGroupInfo(campaign.instance.apiToken, group.groupJid);
        await prisma.whatsappGroup.update({
          where: { id: group.id },
          data: {
            name: info.name || group.name,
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
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const campaign = await prisma.campaign.findFirst({
      where: { id, projectId: project.id },
      include: { instance: true, groups: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });
    if (!campaign.instance) {
      return reply.code(400).send({ error: 'Conecte um WhatsApp principal antes de exportar contatos.' });
    }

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
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const campaign = await prisma.campaign.findFirst({
      where: { id, projectId: project.id },
      include: { instance: true, groups: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });
    if (!campaign.instance) {
      return reply.code(400).send({ error: 'Conecte um WhatsApp principal antes de verificar duplicados.' });
    }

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
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const parsed = removeDuplicateSchema.safeParse(request.body || {});
    if (!parsed.success) {
      return reply.code(400).send({ error: 'phone e groupJid obrigatórios' });
    }
    const { phone, groupJid } = parsed.data;

    const campaign = await prisma.campaign.findFirst({
      where: { id, projectId: project.id },
      include: { instance: true, groups: { select: { groupJid: true } } },
    });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });

    const ownsGroup = campaign.groups.some((g) => g.groupJid === groupJid);
    if (!ownsGroup) {
      return reply.code(403).send({ error: 'Este grupo não pertence à campanha informada' });
    }
    if (!campaign.instance) {
      return reply.code(400).send({ error: 'Conecte um WhatsApp principal antes de remover participantes.' });
    }

    const provider = getProvider(campaign.instance.provider);
    try {
      await provider.removeGroupParticipant(campaign.instance.apiToken, groupJid, phone);
    } catch (err) {
      return reply.code(502).send({
        error: err instanceof Error ? err.message : 'Erro ao remover participante no WhatsApp',
      });
    }
    return { ok: true };
  });

  app.post('/api/campaigns/:id/duplicates/remove-all', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const campaign = await prisma.campaign.findFirst({
      where: { id, projectId: project.id },
      include: { instance: true, groups: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });
    if (!campaign.instance) {
      return reply.code(400).send({ error: 'Conecte um WhatsApp principal antes de limpar duplicados.' });
    }

    const provider = getProvider(campaign.instance.provider);
    const seen = new Map<string, string>();
    let removed = 0;
    let failed = 0;

    for (const group of campaign.groups) {
      const phones = await provider
        .getGroupParticipants(campaign.instance.apiToken, group.groupJid)
        .catch(() => [] as string[]);
      for (const phone of phones) {
        if (!seen.has(phone)) {
          seen.set(phone, group.groupJid);
          continue;
        }
        try {
          await provider.removeGroupParticipant(campaign.instance.apiToken, group.groupJid, phone);
          removed++;
        } catch {
          failed++;
        }
        await sleep(800);
      }
    }

    return { removed, failed };
  });

  app.patch('/api/campaigns/:id/lists', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const parsed = updateListsSchema.safeParse(request.body || {});
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    const existing = await prisma.campaign.findFirst({
      where: { id, projectId: project.id },
      select: { id: true },
    });
    if (!existing) return reply.code(404).send({ error: 'Campanha não encontrada' });

    const { whitelistPhones, blacklistPhones, antiSpamEnabled } = parsed.data;
    const normList = (list: string[]) =>
      Array.from(new Set(list.map((p) => p.replace(/\D/g, '')).filter((p) => p.length >= 10)));
    const updated = await prisma.campaign.update({
      where: { id },
      data: {
        ...(whitelistPhones !== undefined ? { whitelistPhones: normList(whitelistPhones) } : {}),
        ...(blacklistPhones !== undefined ? { blacklistPhones: normList(blacklistPhones) } : {}),
        ...(antiSpamEnabled !== undefined ? { antiSpamEnabled } : {}),
      },
    });
    return { campaign: updated };
  });

  app.get('/api/campaigns/:id/tracked-links', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const campaign = await prisma.campaign.findFirst({
      where: { id, projectId: project.id },
      include: { groups: { select: { id: true, name: true, sortOrder: true }, orderBy: { sortOrder: 'asc' } } },
    });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });

    const { getTrackedLinkBaseUrl } = await import('../redirector/link-tracker.js');
    const baseUrl = getTrackedLinkBaseUrl();

    const links = await prisma.shortLink.findMany({
      where: {
        projectId: project.id,
        metadata: { path: ['campaignId'], equals: id },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });

    const identifiedEvents = await prisma.leadEvent.findMany({
      where: {
        eventType: 'link_click',
        contactId: { not: null },
        metadata: { path: ['campaignId'], equals: id },
      },
      select: { contactId: true, metadata: true },
      take: 2000,
    });

    const identifiedByCode = new Map<string, Set<string>>();
    const identifiedContacts = new Set<string>();
    for (const ev of identifiedEvents) {
      if (!ev.contactId) continue;
      identifiedContacts.add(ev.contactId);
      const m =
        ev.metadata && typeof ev.metadata === 'object' && !Array.isArray(ev.metadata)
          ? (ev.metadata as Record<string, unknown>)
          : {};
      if (typeof m.shortCode === 'string') {
        const set = identifiedByCode.get(m.shortCode) || new Set<string>();
        set.add(ev.contactId);
        identifiedByCode.set(m.shortCode, set);
      }
    }

    const byGroupMap = new Map<string, { groupId: string; groupName: string; clicks: number; links: number }>();
    for (const g of campaign.groups) {
      byGroupMap.set(g.id, { groupId: g.id, groupName: g.name, clicks: 0, links: 0 });
    }

    const formatted = links.map((l) => {
      const m =
        l.metadata && typeof l.metadata === 'object' && !Array.isArray(l.metadata)
          ? (l.metadata as Record<string, unknown>)
          : {};
      const groupId = typeof m.groupId === 'string' ? m.groupId : null;
      const groupName = typeof m.groupName === 'string' ? m.groupName : null;
      if (groupId) {
        const entry = byGroupMap.get(groupId) || {
          groupId,
          groupName: groupName || 'Grupo removido',
          clicks: 0,
          links: 0,
        };
        entry.clicks += l.clickCount;
        entry.links += 1;
        byGroupMap.set(groupId, entry);
      }
      return {
        code: l.code,
        shortUrl: `${baseUrl}/l/${l.code}`,
        url: l.url,
        label: l.label || 'Link de checkout',
        clickCount: l.clickCount,
        identifiedClicks: identifiedByCode.get(l.code)?.size || 0,
        lastClickAt: l.lastClickAt,
        createdAt: l.createdAt,
        groupId,
        groupName,
        requirePhoneConfirm: Boolean(m.requirePhoneConfirm),
      };
    });

    return {
      links: formatted,
      totalClicks: formatted.reduce((acc, l) => acc + l.clickCount, 0),
      identifiedLeads: identifiedContacts.size,
      byGroup: Array.from(byGroupMap.values()),
    };
  });

  app.post('/api/campaigns/:id/tracked-links', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const createLinkSchema = z.object({
      url: httpUrlSchema,
      label: z.string().trim().min(2).max(80),
      requirePhoneConfirm: z.boolean().default(false),
      groupId: z.string().uuid().optional(),
    });
    const parsed = createLinkSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const campaign = await prisma.campaign.findFirst({
      where: { id, projectId: project.id },
      include: { groups: { select: { id: true, name: true } } },
    });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });

    const group = parsed.data.groupId
      ? campaign.groups.find((g) => g.id === parsed.data.groupId)
      : undefined;

    const { createShortTrackedLinkUrl } = await import('../redirector/link-tracker.js');
    const shortUrl = await createShortTrackedLinkUrl(
      { u: parsed.data.url, l: parsed.data.label },
      {
        projectId: project.id,
        metadata: {
          campaignId: id,
          isGroupLink: true,
          ...(group ? { groupId: group.id, groupName: group.name } : {}),
          ...(parsed.data.requirePhoneConfirm ? { requirePhoneConfirm: true } : {}),
        },
      },
    );

    return reply.code(201).send({
      shortUrl,
      label: parsed.data.label,
      url: parsed.data.url,
      requirePhoneConfirm: parsed.data.requirePhoneConfirm,
    });
  });

  const canvasNodePosSchema = z.object({
    x: z.number().finite().min(-50000).max(50000),
    y: z.number().finite().min(-50000).max(50000),
  });

  const canvasStateSchema = z.object({
    positions: z.record(z.string().max(120), canvasNodePosSchema).optional(),
    removedDefaultEdges: z.array(z.string().max(220)).max(500).default([]),
    customEdges: z
      .array(
        z.object({
          id: z.string().max(120),
          from: z.string().max(120),
          to: z.string().max(120),
        }),
      )
      .max(500)
      .default([]),
    notes: z
      .array(
        z.object({
          id: z.string().max(120),
          x: z.number().finite().min(-50000).max(50000),
          y: z.number().finite().min(-50000).max(50000),
          text: z.string().max(2000),
        }),
      )
      .max(100)
      .default([]),
  });

  app.get('/api/campaigns/:id/canvas-state', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const idCheck = z.string().uuid().safeParse(id);
    if (!idCheck.success) return reply.code(400).send({ error: 'ID de campanha inválido.' });

    const campaign = await prisma.campaign.findFirst({
      where: { id, projectId: project.id },
      select: { autoProvisionConfig: true },
    });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });

    const cfg =
      campaign.autoProvisionConfig && typeof campaign.autoProvisionConfig === 'object'
        ? (campaign.autoProvisionConfig as Record<string, unknown>)
        : {};
    const canvasState =
      cfg.canvasState && typeof cfg.canvasState === 'object' ? cfg.canvasState : null;

    return { canvasState };
  });

  app.put('/api/campaigns/:id/canvas-state', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const idCheck = z.string().uuid().safeParse(id);
    if (!idCheck.success) return reply.code(400).send({ error: 'ID de campanha inválido.' });

    const parsed = canvasStateSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    // Cap positions keys to avoid oversized JSON blobs
    const rawPos = parsed.data.positions || {};
    const posEntries = Object.entries(rawPos).slice(0, 600);
    const cleanPositions = Object.fromEntries(posEntries);

    const existing = await prisma.campaign.findFirst({
      where: { id, projectId: project.id },
      select: {
        id: true,
        autoProvisionConfig: true,
        scheduledActions: {
          select: { id: true, scheduledFor: true, status: true, payload: true },
        },
      },
    });
    if (!existing) return reply.code(404).send({ error: 'Campanha não encontrada' });

    const canvasState = {
      positions: cleanPositions,
      removedDefaultEdges: parsed.data.removedDefaultEdges,
      customEdges: parsed.data.customEdges,
      notes: parsed.data.notes,
      updatedAt: new Date().toISOString(),
    };

    const existingCfg =
      existing.autoProvisionConfig && typeof existing.autoProvisionConfig === 'object'
        ? (existing.autoProvisionConfig as Record<string, unknown>)
        : {};

    await prisma.campaign.update({
      where: { id },
      data: {
        autoProvisionConfig: {
          ...existingCfg,
          canvasState,
        } as object,
      },
    });

    // Sync real payload.disconnected flag strictly on pending actions + BullMQ queue (NO-07/NO-09)
    const disconnectedIds = computeDisconnectedActionIds({
      actions: existing.scheduledActions.map((a) => {
        const p =
          a.payload && typeof a.payload === 'object' ? (a.payload as Record<string, unknown>) : {};
        return {
          id: a.id,
          scheduledFor: a.scheduledFor,
          standaloneAction: p.standaloneAction === true,
          standaloneTimer: p.standaloneTimer === true,
        };
      }),
      removedDefaultEdges: parsed.data.removedDefaultEdges,
      customEdges: parsed.data.customEdges,
    });

    let updatedCount = 0;
    for (const act of existing.scheduledActions) {
      if (act.status !== 'pending') continue;
      const p =
        act.payload && typeof act.payload === 'object'
          ? (act.payload as Record<string, unknown>)
          : {};
      const shouldDisconnect = disconnectedIds.has(act.id);
      const wasDisconnected = p.disconnected === true;
      if (shouldDisconnect === wasDisconnected) continue;

      const nextPayload = { ...p, disconnected: shouldDisconnect };
      await prisma.scheduledAction.update({
        where: { id: act.id },
        data: { payload: nextPayload as object },
      });
      updatedCount += 1;

      const existingJob = await schedulerQueue.getJob(`sched_${act.id}`).catch(() => null);
      if (
        !shouldEnqueueOnCanvasSync({
          shouldDisconnect,
          targetFilter: p.targetFilter,
          expiresAt: p.expiresAt,
          scheduledFor: act.scheduledFor,
        })
      ) {
        if (existingJob) await existingJob.remove().catch(() => {});
      } else {
        if (existingJob) await existingJob.remove().catch(() => {});
        await schedulerQueue.add(
          'execute-scheduled-action',
          { scheduledActionId: act.id },
          {
            delay: Math.max(0, act.scheduledFor.getTime() - Date.now()),
            jobId: `sched_${act.id}`,
          },
        );
      }
    }

    return { ok: true, canvasState, disconnectedCount: disconnectedIds.size, updatedCount };
  });

  app.delete('/api/campaigns/:id', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const existing = await prisma.campaign.findFirst({
      where: { id, projectId: project.id },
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
