import type { FastifyInstance } from 'fastify';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { timingSafeStringEqual } from '../../lib/crypto.js';
import { prisma } from '../../lib/prisma.js';
import { sanitizeCsvCell } from '../../lib/text-utils.js';
import { authenticate } from '../auth/auth.guard.js';
import { isValidUuid, resolveRequestProject } from '../projects/project-context.js';
import {
  createDefaultLaunchSurveyConfig,
  extractExternalSurveyPayload,
  processSurveySubmission,
  slugifySurveyBase,
  surveyConfigSchema,
  TEMPERATURE_LABELS,
  type LeadTemperature,
  type StructuredSurveyAnswer,
  type SurveyConfig,
} from './survey.service.js';

const saveSurveySchema = z.object({
  surveySlug: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9-]+$/i, 'Use apenas letras, números e hífen no link da pesquisa')
    .optional(),
  surveyConfig: surveyConfigSchema,
});

const publicSubmitSchema = z.object({
  name: z.string().trim().min(1, 'Informe seu nome').max(120),
  phone: z.string().trim().min(8, 'Informe seu WhatsApp com DDD').max(32),
  email: z.string().trim().email('E-mail inválido').max(254).optional().or(z.literal('')),
  answers: z.record(z.string(), z.string().max(1000)).default({}),
  utm: z
    .object({
      utmSource: z.string().max(120).optional(),
      utmMedium: z.string().max(120).optional(),
      utmCampaign: z.string().max(120).optional(),
      utmContent: z.string().max(120).optional(),
    })
    .optional(),
});

function parseStoredSurveyConfig(raw: unknown, campaignName: string): SurveyConfig {
  const parsed = surveyConfigSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  return createDefaultLaunchSurveyConfig(campaignName);
}

function readCustomFields(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  return {};
}

export async function surveyRoutes(app: FastifyInstance) {
  // ── Protected Campaign Survey Endpoints ──────────────────────────
  app.get('/api/campaigns/:id/survey', { preHandler: [authenticate] }, async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;
    const { id } = request.params as { id: string };
    if (!isValidUuid(id)) return reply.code(400).send({ error: 'Identificador de campanha inválido.' });

    const campaign = await prisma.campaign.findFirst({
      where: { id, projectId: project.id },
      select: { id: true, name: true, surveySlug: true, surveyConfig: true },
    });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });

    const rawSurveyConfig = parseStoredSurveyConfig(campaign.surveyConfig, campaign.name);
    const hasWebhookSecret = Boolean(rawSurveyConfig.webhookSecret?.trim());
    const surveyConfig = {
      ...rawSurveyConfig,
      webhookSecret: hasWebhookSecret ? '********' : undefined,
      hasWebhookSecret,
    };
    const suggestedSlug = campaign.surveySlug || `${slugifySurveyBase(campaign.name)}-${campaign.id.slice(0, 4)}`;

    const surveyEvents = await prisma.leadEvent.findMany({
      where: {
        eventType: 'survey_completed',
        metadata: { path: ['campaignId'], equals: id },
      },
      select: { contactId: true, metadata: true },
      orderBy: { createdAt: 'desc' },
      take: 1000,
    });

    const latestByContact = new Map<string, LeadTemperature>();
    for (const ev of surveyEvents) {
      if (!ev.contactId || latestByContact.has(ev.contactId)) continue;
      const meta = readCustomFields(ev.metadata);
      const t = meta.temperature;
      if (t === 'hot' || t === 'warm' || t === 'cold') {
        latestByContact.set(ev.contactId, t);
      }
    }

    let hotCount = 0;
    let warmCount = 0;
    let coldCount = 0;
    for (const temp of latestByContact.values()) {
      if (temp === 'hot') hotCount++;
      else if (temp === 'warm') warmCount++;
      else coldCount++;
    }

    return {
      surveySlug: campaign.surveySlug,
      suggestedSlug,
      surveyConfig,
      stats: {
        totalResponses: latestByContact.size,
        hotCount,
        warmCount,
        coldCount,
      },
    };
  });

  app.put('/api/campaigns/:id/survey', { preHandler: [authenticate] }, async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;
    const { id } = request.params as { id: string };
    if (!isValidUuid(id)) return reply.code(400).send({ error: 'Identificador de campanha inválido.' });

    const parsed = saveSurveySchema.safeParse(request.body || {});
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const campaign = await prisma.campaign.findFirst({
      where: { id, projectId: project.id },
      select: { id: true, name: true, surveySlug: true, surveyConfig: true },
    });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });

    const prevConfig = parseStoredSurveyConfig(campaign.surveyConfig, campaign.name);
    const incomingSecret = parsed.data.surveyConfig.webhookSecret?.trim();
    const preservedSecret =
      incomingSecret === '********' ? prevConfig.webhookSecret : parsed.data.surveyConfig.webhookSecret;

    const targetSlug = (
      parsed.data.surveySlug ||
      campaign.surveySlug ||
      `${slugifySurveyBase(campaign.name)}-${campaign.id.slice(0, 4)}`
    ).toLowerCase();

    const conflict = await prisma.campaign.findFirst({
      where: { surveySlug: targetSlug, NOT: { id } },
      select: { id: true },
    });
    if (conflict) {
      return reply.code(409).send({
        error: `O endereço "/p/${targetSlug}" já está em uso por outra campanha.`,
      });
    }

    const updated = await prisma.campaign.update({
      where: { id },
      data: {
        surveySlug: targetSlug,
        surveyConfig: {
          ...parsed.data.surveyConfig,
          webhookSecret: preservedSecret,
        } as unknown as Prisma.InputJsonValue,
      },
      select: { id: true, surveySlug: true, surveyConfig: true },
    });

    const savedCfg = parseStoredSurveyConfig(updated.surveyConfig, campaign.name);
    return {
      surveySlug: updated.surveySlug,
      surveyConfig: {
        ...savedCfg,
        webhookSecret: savedCfg.webhookSecret?.trim() ? '********' : undefined,
      },
    };
  });

  app.get('/api/campaigns/:id/survey/responses', { preHandler: [authenticate] }, async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;
    const { id } = request.params as { id: string };
    if (!isValidUuid(id)) return reply.code(400).send({ error: 'Identificador de campanha inválido.' });

    const campaign = await prisma.campaign.findFirst({
      where: { id, projectId: project.id },
      select: { id: true },
    });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });

    const events = await prisma.leadEvent.findMany({
      where: {
        eventType: { in: ['group_join', 'group_leave', 'message_received', 'funnel_completed', 'purchase', 'purchase_approved', 'survey_completed'] },
        metadata: { path: ['campaignId'], equals: id },
      },
      orderBy: { createdAt: 'desc' },
      take: 1500,
      include: {
        contact: {
          select: {
            id: true,
            phone: true,
            name: true,
            email: true,
            tags: true,
            leadScore: true,
            ltvCents: true,
            customFields: true,
            lastEventAt: true,
          },
        },
      },
    });

    interface CampaignLeadRow {
      contactId: string;
      phone: string;
      name: string | null;
      email: string | null;
      leadScore: number;
      surveyScore: number | null;
      surveyMaxScore: number | null;
      temperature: LeadTemperature | null;
      surveyCompleted: boolean;
      surveyCompletedAt: string | null;
      surveySummary: string | null;
      surveyResponses: StructuredSurveyAnswer[];
      tags: string[];
      ltvCents: number;
      groupStatus: 'joined' | 'left' | 'survey_only';
      eventsCount: number;
      lastAction: string;
      lastActionAt: string;
    }

    const byContact = new Map<string, CampaignLeadRow>();

    for (const ev of events) {
      if (!ev.contact) continue;
      const cf = readCustomFields(ev.contact.customFields);
      const evMeta = readCustomFields(ev.metadata);

      let row = byContact.get(ev.contact.id);
      if (!row) {
        const isSurveyEvent = ev.eventType === 'survey_completed';
        const hasSurveyForCampaign = isSurveyEvent || cf.surveyCampaignId === id;
        const storedTemp = isSurveyEvent && evMeta.temperature ? evMeta.temperature : cf.leadTemperature;
        const temp: LeadTemperature | null =
          storedTemp === 'hot' || storedTemp === 'warm' || storedTemp === 'cold'
            ? storedTemp
            : null;
        const responses =
          isSurveyEvent && Array.isArray(evMeta.answers)
            ? (evMeta.answers as StructuredSurveyAnswer[])
            : Array.isArray(cf.surveyResponses)
              ? (cf.surveyResponses as StructuredSurveyAnswer[])
              : [];
        const scoreVal =
          isSurveyEvent && typeof evMeta.surveyScore === 'number'
            ? evMeta.surveyScore
            : typeof cf.surveyScore === 'number'
              ? cf.surveyScore
              : null;
        const maxScoreVal =
          isSurveyEvent && typeof evMeta.surveyMaxScore === 'number'
            ? evMeta.surveyMaxScore
            : typeof cf.surveyMaxScore === 'number'
              ? cf.surveyMaxScore
              : null;
        const summaryVal =
          isSurveyEvent && typeof evMeta.summary === 'string'
            ? evMeta.summary
            : typeof cf.surveySummary === 'string'
              ? cf.surveySummary
              : null;

        row = {
          contactId: ev.contact.id,
          phone: ev.contact.phone,
          name: ev.contact.name,
          email: ev.contact.email,
          leadScore: ev.contact.leadScore || (typeof cf.leadScore === 'number' ? cf.leadScore : 0),
          surveyScore: hasSurveyForCampaign ? scoreVal : null,
          surveyMaxScore: hasSurveyForCampaign ? maxScoreVal : null,
          temperature: hasSurveyForCampaign ? temp : null,
          surveyCompleted: hasSurveyForCampaign && responses.length > 0,
          surveyCompletedAt:
            hasSurveyForCampaign
              ? (isSurveyEvent ? ev.createdAt.toISOString() : typeof cf.surveyCompletedAt === 'string' ? cf.surveyCompletedAt : null)
              : null,
          surveySummary: hasSurveyForCampaign ? summaryVal : null,
          surveyResponses: hasSurveyForCampaign ? responses : [],
          tags: ev.contact.tags || [],
          ltvCents: ev.contact.ltvCents || 0,
          groupStatus: 'survey_only',
          eventsCount: 0,
          lastAction: ev.title,
          lastActionAt: ev.createdAt.toISOString(),
        };
        byContact.set(ev.contact.id, row);
      }

      row.eventsCount += 1;
      if (ev.eventType === 'group_leave' && row.groupStatus === 'survey_only') {
        row.groupStatus = 'left';
      } else if (ev.eventType === 'group_join' && row.groupStatus !== 'left') {
        row.groupStatus = 'joined';
      }
      if (ev.eventType === 'survey_completed') {
        row.surveyCompleted = true;
        if (typeof evMeta.surveyScore === 'number' && row.surveyScore === null) {
          row.surveyScore = evMeta.surveyScore;
        }
        const t = evMeta.temperature;
        if (!row.temperature && (t === 'hot' || t === 'warm' || t === 'cold')) {
          row.temperature = t;
        }
        if (Array.isArray(evMeta.answers) && row.surveyResponses.length === 0) {
          row.surveyResponses = evMeta.answers as StructuredSurveyAnswer[];
        }
        if (typeof evMeta.summary === 'string' && !row.surveySummary) {
          row.surveySummary = evMeta.summary;
        }
      }
    }

    const leads = Array.from(byContact.values()).sort((a, b) => {
      if (b.leadScore !== a.leadScore) return b.leadScore - a.leadScore;
      return b.eventsCount - a.eventsCount;
    });

    return {
      leads,
      stats: {
        totalLeads: leads.length,
        surveyCompletedCount: leads.filter((l) => l.surveyCompleted).length,
        hotCount: leads.filter((l) => l.temperature === 'hot').length,
        warmCount: leads.filter((l) => l.temperature === 'warm').length,
        coldCount: leads.filter((l) => l.temperature === 'cold').length,
        leftCount: leads.filter((l) => l.groupStatus === 'left').length,
      },
    };
  });

  app.get('/api/campaigns/:id/survey/export', { preHandler: [authenticate] }, async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;
    const { id } = request.params as { id: string };
    if (!isValidUuid(id)) return reply.code(400).send({ error: 'Identificador de campanha inválido.' });

    const campaign = await prisma.campaign.findFirst({
      where: { id, projectId: project.id },
      select: { id: true, name: true, surveyConfig: true },
    });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });

    const surveyConfig = parseStoredSurveyConfig(campaign.surveyConfig, campaign.name);
    const events = await prisma.leadEvent.findMany({
      where: {
        eventType: 'survey_completed',
        metadata: { path: ['campaignId'], equals: id },
      },
      orderBy: { createdAt: 'desc' },
      take: 2000,
      include: { contact: true },
    });

    const seen = new Set<string>();
    const questionHeaders = surveyConfig.questions.map((q) => q.label);
    const header = [
      'Nome',
      'WhatsApp',
      'Email',
      'Lead Score',
      'Nota Pesquisa',
      'Temperatura',
      'Tags',
      'Respondido Em',
      ...questionHeaders,
    ].map(sanitizeCsvCell);

    const rows = [header.join(',')];

    for (const ev of events) {
      if (!ev.contact || seen.has(ev.contact.id)) continue;
      seen.add(ev.contact.id);
      const cf = readCustomFields(ev.contact.customFields);
      const evMeta = readCustomFields(ev.metadata);
      const responses = Array.isArray(evMeta.answers)
        ? (evMeta.answers as StructuredSurveyAnswer[])
        : Array.isArray(cf.surveyResponses)
          ? (cf.surveyResponses as StructuredSurveyAnswer[])
          : [];
      const answerMap = new Map(responses.map((r) => [r.label, r.answer]));
      const rawTemp = evMeta.temperature ?? cf.leadTemperature;
      const temp =
        rawTemp === 'hot' || rawTemp === 'warm' || rawTemp === 'cold'
          ? TEMPERATURE_LABELS[rawTemp]
          : '';
      const scoreVal = typeof evMeta.surveyScore === 'number' ? evMeta.surveyScore : cf.surveyScore;

      rows.push(
        [
          ev.contact.name || '',
          ev.contact.phone,
          ev.contact.email || '',
          String(ev.contact.leadScore || 0),
          typeof scoreVal === 'number' ? String(scoreVal) : '',
          temp,
          ev.contact.tags.join('; '),
          ev.createdAt.toISOString(),
          ...questionHeaders.map((lbl) => answerMap.get(lbl) || ''),
        ]
          .map(sanitizeCsvCell)
          .join(','),
      );
    }

    const safeName = campaign.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32);
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="pesquisa-score-${safeName}.csv"`)
      .send(rows.join('\n'));
  });

  // ── Public Survey Form Endpoints (No Auth, Rate-Limited) ──────────
  app.get(
    '/api/public/surveys/:slug',
    {
      config: { rateLimit: { max: 120, timeWindow: '1 minute' } },
    },
    async (request, reply) => {
      const { slug } = request.params as { slug: string };
      const campaign = await prisma.campaign.findUnique({
        where: { surveySlug: slug.toLowerCase() },
        select: { id: true, name: true, surveySlug: true, surveyConfig: true },
      });
      if (!campaign || !campaign.surveyConfig) {
        return reply.code(404).send({ error: 'Pesquisa não encontrada ou indisponível.' });
      }
      const config = parseStoredSurveyConfig(campaign.surveyConfig, campaign.name);
      if (!config.enabled) {
        return reply.code(410).send({ error: 'Esta pesquisa já foi encerrada.' });
      }

      // Public-safe subset (no points/thresholds/internal tags exposed)
      return {
        survey: {
          slug: campaign.surveySlug,
          campaignName: campaign.name,
          title: config.title,
          subtitle: config.subtitle,
          buttonText: config.buttonText,
          thankYouTitle: config.thankYouTitle,
          thankYouMessage: config.thankYouMessage,
          redirectUrl: config.redirectUrl || null,
          questions: config.questions.map((q) => ({
            id: q.id,
            label: q.label,
            type: q.type,
            required: q.required,
            placeholder: q.placeholder,
            options: q.options?.map((o) => ({ id: o.id, label: o.label })),
          })),
        },
      };
    },
  );

  app.post(
    '/api/public/surveys/:slug/submit',
    {
      bodyLimit: 32 * 1024,
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
    },
    async (request, reply) => {
      const { slug } = request.params as { slug: string };
      const parsed = publicSubmitSchema.safeParse(request.body || {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'Verifique os campos obrigatórios (Nome e WhatsApp com DDD).',
          details: parsed.error.flatten(),
        });
      }

      const campaign = await prisma.campaign.findUnique({
        where: { surveySlug: slug.toLowerCase() },
        select: { id: true, name: true, surveyConfig: true, projectId: true },
      });
      if (!campaign || !campaign.surveyConfig) {
        return reply.code(404).send({ error: 'Pesquisa não encontrada.' });
      }
      const config = parseStoredSurveyConfig(campaign.surveyConfig, campaign.name);
      if (!config.enabled) {
        return reply.code(410).send({ error: 'Esta pesquisa já foi encerrada.' });
      }

      try {
        const result = await processSurveySubmission({
          campaign: {
            id: campaign.id,
            name: campaign.name,
            surveyConfig: config,
            projectId: campaign.projectId,
          },
          name: parsed.data.name,
          phone: parsed.data.phone,
          email: parsed.data.email || undefined,
          answers: parsed.data.answers,
          source: 'native_survey',
          utm: parsed.data.utm,
        });
        return reply.code(201).send({
          ok: true,
          thankYouTitle: result.thankYouTitle,
          thankYouMessage: result.thankYouMessage,
          redirectUrl: result.redirectUrl,
        });
      } catch (err) {
        return reply.code(400).send({
          error: err instanceof Error ? err.message : 'Não foi possível enviar suas respostas.',
        });
      }
    },
  );

  // ── External Survey Webhook (Typeform / Tally / Google Forms / Generic) ──
  app.post(
    '/api/webhooks/survey/:slug',
    {
      bodyLimit: 64 * 1024,
      config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
    },
    async (request, reply) => {
      const { slug } = request.params as { slug: string };
      const campaign = await prisma.campaign.findUnique({
        where: { surveySlug: slug.toLowerCase() },
        select: { id: true, name: true, surveyConfig: true, projectId: true },
      });
      if (!campaign) {
        return reply.code(404).send({ error: 'Campanha / pesquisa não encontrada.' });
      }

      const config = parseStoredSurveyConfig(campaign.surveyConfig, campaign.name);
      if (config.webhookSecret && config.webhookSecret.trim()) {
        const query = (request.query || {}) as Record<string, unknown>;
        const providedSecret =
          String(request.headers['x-webhook-secret'] || query.secret || '').trim();
        if (!providedSecret || !timingSafeStringEqual(providedSecret, config.webhookSecret.trim())) {
          return reply.code(401).send({ error: 'Segredo do webhook inválido.' });
        }
      }
      const body = (request.body && typeof request.body === 'object' ? request.body : {}) as Record<
        string,
        unknown
      >;
      const extracted = extractExternalSurveyPayload(body);

      if (!extracted.phone || extracted.phone.length < 10) {
        return reply.code(400).send({
          error: 'Nenhum número de WhatsApp válido encontrado no payload (envie phone/whatsapp/telefone).',
        });
      }

      try {
        const result = await processSurveySubmission({
          campaign: {
            id: campaign.id,
            name: campaign.name,
            surveyConfig: config,
            projectId: campaign.projectId,
          },
          name: extracted.name,
          phone: extracted.phone,
          email: extracted.email,
          answers: extracted.answers,
          source: 'external_webhook',
        });

        return reply.code(201).send({
          ok: true,
          contactId: result.contactId,
          matchedExisting: result.matchedExisting,
          surveyScore: result.surveyScore,
          leadScore: result.leadScore,
          temperature: result.temperature,
        });
      } catch (err) {
        return reply.code(400).send({
          error: err instanceof Error ? err.message : 'Erro ao processar resposta da pesquisa.',
        });
      }
    },
  );
}
