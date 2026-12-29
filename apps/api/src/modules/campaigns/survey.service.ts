import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { isValidHttpUrl } from '../../lib/url-safety.js';
import { buildBrPhoneVariants, normalizeBrPhone } from '../../lib/phone-utils.js';
import { triggerFunnelsByEvent } from '../funnels/funnel-engine.js';

export { buildBrPhoneVariants, normalizeBrPhone };

export const surveyOptionSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().trim().min(1).max(160),
  points: z.number().int().min(0).max(200).default(0),
  tag: z.string().trim().max(50).optional(),
});

export const surveyQuestionSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().trim().min(1).max(240),
  type: z.enum(['single_choice', 'short_text', 'long_text']),
  required: z.boolean().default(true),
  placeholder: z.string().max(160).optional(),
  options: z.array(surveyOptionSchema).max(15).optional(),
});

export const surveyConfigSchema = z.object({
  enabled: z.boolean().default(true),
  title: z.string().trim().min(2).max(160),
  subtitle: z.string().trim().max(400).default('Leva menos de 1 minuto e nos ajuda a personalizar o evento para você.'),
  buttonText: z.string().trim().min(1).max(60).default('Enviar minhas respostas'),
  thankYouTitle: z.string().trim().min(1).max(120).default('Respostas recebidas!'),
  thankYouMessage: z.string().trim().max(400).default('Obrigado por responder! Fique atento(a) ao grupo do WhatsApp para não perder os próximos avisos.'),
  redirectUrl: z
    .string()
    .trim()
    .url()
    .refine(isValidHttpUrl, 'Use um link http:// ou https:// válido')
    .optional()
    .or(z.literal('')),
  webhookSecret: z.string().trim().max(120).optional().or(z.literal('')),
  hotThreshold: z.number().int().min(1).max(1000).default(70),
  warmThreshold: z.number().int().min(1).max(1000).default(40),
  questions: z.array(surveyQuestionSchema).min(1).max(20),
});

export type SurveyOption = z.infer<typeof surveyOptionSchema>;
export type SurveyQuestion = z.infer<typeof surveyQuestionSchema>;
export type SurveyConfig = z.infer<typeof surveyConfigSchema>;
export type LeadTemperature = 'hot' | 'warm' | 'cold';

export interface StructuredSurveyAnswer {
  questionId: string;
  label: string;
  answer: string;
  points: number;
}

export const TEMPERATURE_LABELS: Record<LeadTemperature, string> = {
  hot: 'Quente',
  warm: 'Morno',
  cold: 'Frio',
};

export function createDefaultLaunchSurveyConfig(campaignName: string): SurveyConfig {
  return {
    enabled: true,
    title: `Pesquisa Rápida — ${campaignName}`,
    subtitle: 'Responda em menos de 1 minuto para prepararmos os conteúdos e bônus ideais para o seu momento.',
    buttonText: 'Enviar e Confirmar Participação',
    thankYouTitle: 'Obrigado por responder!',
    thankYouMessage: 'Suas respostas foram registradas com sucesso. Volte ao grupo do WhatsApp e deixe as notificações ativadas!',
    redirectUrl: '',
    hotThreshold: 70,
    warmThreshold: 40,
    questions: [
      {
        id: 'q_moment',
        label: 'Qual é o seu momento atual?',
        type: 'single_choice',
        required: true,
        options: [
          { id: 'm_ready', label: 'Já atuo e quero escalar rápido', points: 30, tag: 'perfil-escala' },
          { id: 'm_start', label: 'Estou começando agora e quero o caminho certo', points: 20, tag: 'perfil-iniciante' },
          { id: 'm_study', label: 'Ainda estou só pesquisando sobre o tema', points: 5, tag: 'perfil-curioso' },
        ],
      },
      {
        id: 'q_revenue',
        label: 'Qual é a sua faixa de faturamento / renda mensal hoje?',
        type: 'single_choice',
        required: true,
        options: [
          { id: 'r_high', label: 'Acima de R$ 20.000 / mês', points: 40, tag: 'renda-alta' },
          { id: 'r_mid', label: 'Entre R$ 5.000 e R$ 20.000 / mês', points: 28, tag: 'renda-media' },
          { id: 'r_low', label: 'Até R$ 5.000 / mês', points: 15, tag: 'renda-inicial' },
          { id: 'r_none', label: 'Ainda não faturo com isso', points: 5 },
        ],
      },
      {
        id: 'q_urgency',
        label: 'Quão urgente é resolver isso para você?',
        type: 'single_choice',
        required: true,
        options: [
          { id: 'u_now', label: 'Para agora (próximos 30 dias)', points: 30, tag: 'urgencia-alta' },
          { id: 'u_quarter', label: 'Nos próximos 3 meses', points: 18 },
          { id: 'u_later', label: 'Sem pressa, só quero conhecer', points: 5 },
        ],
      },
      {
        id: 'q_pain',
        label: 'Qual é a sua maior dificuldade ou dúvida hoje?',
        type: 'long_text',
        required: false,
        placeholder: 'Conte brevemente o que mais está travando seus resultados...',
      },
    ],
  };
}

export function slugifySurveyBase(name: string): string {
  const base = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 42);
  return base || 'pesquisa-lancamento';
}

export function resolveTemperature(
  score: number,
  config: Pick<SurveyConfig, 'hotThreshold' | 'warmThreshold'>,
): LeadTemperature {
  if (score >= config.hotThreshold) return 'hot';
  if (score >= config.warmThreshold) return 'warm';
  return 'cold';
}

export function calculateSurveyResult(
  config: SurveyConfig,
  rawAnswers: Record<string, string>,
): {
  surveyScore: number;
  maxPossibleScore: number;
  temperature: LeadTemperature;
  structuredAnswers: StructuredSurveyAnswer[];
  autoTags: string[];
  summary: string;
} {
  let surveyScore = 0;
  let maxPossibleScore = 0;
  const structuredAnswers: StructuredSurveyAnswer[] = [];
  const tagSet = new Set<string>(['respondeu-pesquisa']);

  for (const q of config.questions) {
    const answerVal = String(rawAnswers[q.id] ?? rawAnswers[q.label] ?? '').trim();
    if (q.type === 'single_choice' && Array.isArray(q.options) && q.options.length > 0) {
      const qMax = q.options.reduce((m, o) => Math.max(m, o.points || 0), 0);
      maxPossibleScore += qMax;

      const matched = q.options.find(
        (o) =>
          o.id === answerVal ||
          o.label.trim().toLowerCase() === answerVal.toLowerCase(),
      );

      if (matched) {
        surveyScore += matched.points || 0;
        if (matched.tag?.trim()) {
          tagSet.add(matched.tag.trim().toLowerCase().replace(/\s+/g, '-'));
        }
        structuredAnswers.push({
          questionId: q.id,
          label: q.label,
          answer: matched.label,
          points: matched.points || 0,
        });
      } else if (answerVal) {
        structuredAnswers.push({
          questionId: q.id,
          label: q.label,
          answer: answerVal,
          points: 0,
        });
      }
    } else if (answerVal) {
      structuredAnswers.push({
        questionId: q.id,
        label: q.label,
        answer: answerVal,
        points: 0,
      });
    }
  }

  const temperature = resolveTemperature(surveyScore, config);
  tagSet.add(
    temperature === 'hot'
      ? 'lead-quente'
      : temperature === 'warm'
        ? 'lead-morno'
        : 'lead-frio',
  );

  const summary = structuredAnswers
    .slice(0, 2)
    .map((a) => a.answer)
    .filter(Boolean)
    .join(' · ')
    .slice(0, 140);

  return {
    surveyScore,
    maxPossibleScore,
    temperature,
    structuredAnswers,
    autoTags: Array.from(tagSet),
    summary,
  };
}

/**
 * Extracts normalized contact fields & answers from generic, Tally, or Typeform webhook payloads.
 */
export function extractExternalSurveyPayload(body: Record<string, unknown>): {
  name?: string;
  phone: string;
  email?: string;
  answers: Record<string, string>;
} {
  const answers: Record<string, string> = {};
  let phone = '';
  let name = '';
  let email = '';

  const pickMeta = (key: string, value: string) => {
    const k = key.toLowerCase();
    const v = value.trim();
    if (!v) return;
    if (!phone && /(whats|phone|tel|cel|numero|número|fone)/.test(k)) {
      const digits = normalizeBrPhone(v);
      if (digits.length >= 10) phone = digits;
    } else if (!email && /(mail|e-mail)/.test(k) && v.includes('@')) {
      email = v;
    } else if (!name && /(^|[^a-z0-9])(nome|name|primeiro)([^a-z0-9]|$)/.test(k)) {
      name = v;
    }
  };

  // 1. Tally webhook format: { data: { fields: [{ label, value, options? }] } }
  const tallyData = body.data as { fields?: Array<Record<string, unknown>> } | undefined;
  if (tallyData && Array.isArray(tallyData.fields)) {
    for (const f of tallyData.fields) {
      const label = String(f.label || f.key || '');
      let rawVal = f.value;
      if (Array.isArray(rawVal) && Array.isArray(f.options)) {
        const opts = f.options as Array<{ id?: string; text?: string }>;
        rawVal = rawVal
          .map((id) => opts.find((o) => o.id === id)?.text || String(id))
          .join(', ');
      }
      const val = rawVal == null ? '' : String(rawVal);
      if (label && val) {
        answers[label] = val;
        pickMeta(label, val);
      }
    }
    return { name: name || undefined, phone, email: email || undefined, answers };
  }

  // 2. Typeform webhook format: { form_response: { definition: { fields }, answers } }
  const tf = body.form_response as
    | {
        definition?: { fields?: Array<{ id?: string; title?: string }> };
        answers?: Array<Record<string, unknown>>;
      }
    | undefined;
  if (tf && Array.isArray(tf.answers)) {
    const fieldTitles = new Map<string, string>();
    for (const df of tf.definition?.fields || []) {
      if (df.id && df.title) fieldTitles.set(df.id, df.title);
    }
    for (const ans of tf.answers) {
      const field = ans.field as { id?: string; ref?: string; type?: string } | undefined;
      const title =
        (field?.id && fieldTitles.get(field.id)) ||
        field?.ref ||
        String(field?.type || 'campo');
      const choice = ans.choice as { label?: string } | undefined;
      const choices = ans.choices as { labels?: string[] } | undefined;
      const val = String(
        ans.phone_number ??
          ans.email ??
          ans.text ??
          choice?.label ??
          (Array.isArray(choices?.labels) ? choices.labels.join(', ') : '') ??
          ans.number ??
          '',
      ).trim();
      if (val) {
        answers[title] = val;
        if (ans.type === 'phone_number' && !phone) phone = normalizeBrPhone(val);
        else if (ans.type === 'email' && !email) email = val;
        else pickMeta(title, val);
      }
    }
    return { name: name || undefined, phone, email: email || undefined, answers };
  }

  // 3. Generic / Elementor / Google Forms JSON
  if (typeof body.phone === 'string' || typeof body.whatsapp === 'string' || typeof body.telefone === 'string') {
    phone = normalizeBrPhone(String(body.phone || body.whatsapp || body.telefone || ''));
  }
  if (typeof body.name === 'string' || typeof body.nome === 'string') {
    name = String(body.name || body.nome || '').trim();
  }
  if (typeof body.email === 'string') {
    email = body.email.trim();
  }

  const nestedAnswers =
    body.answers && typeof body.answers === 'object' && !Array.isArray(body.answers)
      ? (body.answers as Record<string, unknown>)
      : null;

  const sourceObj = nestedAnswers || body;
  for (const [key, rawVal] of Object.entries(sourceObj)) {
    if (['phone', 'whatsapp', 'telefone', 'name', 'nome', 'email', 'answers', 'utm', 'source'].includes(key)) {
      continue;
    }
    if (rawVal === null || rawVal === undefined || typeof rawVal === 'object') continue;
    const val = String(rawVal).trim();
    if (!val) continue;
    answers[key] = val;
    pickMeta(key, val);
  }

  return { name: name || undefined, phone, email: email || undefined, answers };
}

export async function processSurveySubmission(params: {
  campaign: { id: string; name: string; surveyConfig: SurveyConfig; projectId?: string | null };
  name?: string;
  phone: string;
  email?: string;
  answers: Record<string, string>;
  source: 'native_survey' | 'external_webhook';
  utm?: {
    utmSource?: string;
    utmMedium?: string;
    utmCampaign?: string;
    utmContent?: string;
  };
}) {
  const { campaign, name, phone, email, answers, source, utm } = params;
  const normalizedPhone = normalizeBrPhone(phone);
  if (normalizedPhone.length < 10) {
    throw new Error('Informe um número de WhatsApp válido com DDD.');
  }

  const variants = buildBrPhoneVariants(normalizedPhone);
  const existing = await prisma.contact.findFirst({
    where: { phone: { in: variants } },
  });
  if (
    existing &&
    campaign.projectId &&
    existing.projectId &&
    existing.projectId !== campaign.projectId
  ) {
    throw new Error('Este número já está vinculado a outro projeto/cliente.');
  }

  const result = calculateSurveyResult(campaign.surveyConfig, answers);

  // Compute small engagement bonus from existing campaign activity / purchases
  let engagementBonus = 0;
  if (existing) {
    if (existing.ltvCents > 0) engagementBonus += 25;
    const priorEvents = await prisma.leadEvent.count({
      where: {
        contactId: existing.id,
        eventType: { in: ['group_join', 'message_received', 'funnel_completed'] },
      },
    });
    engagementBonus += Math.min(20, priorEvents * 3);
  }

  const totalLeadScore = result.surveyScore + engagementBonus;

  const existingCustomFields =
    existing?.customFields && typeof existing.customFields === 'object' && !Array.isArray(existing.customFields)
      ? (existing.customFields as Record<string, unknown>)
      : {};

  // Replace previous temperature tag so re-submission updates cleanly
  const prevTags = (existing?.tags || []).filter(
    (t) => !['lead-quente', 'lead-morno', 'lead-frio'].includes(t.toLowerCase()),
  );
  const nextTags = Array.from(new Set([...prevTags, ...result.autoTags]));
  const addedTags = result.autoTags.filter(
    (t) => !(existing?.tags || []).some((prev) => prev.toLowerCase() === t.toLowerCase()),
  );

  const prevBreakdown =
    existingCustomFields.scoreBreakdown && typeof existingCustomFields.scoreBreakdown === 'object'
      ? (existingCustomFields.scoreBreakdown as Record<string, unknown>)
      : {};
  const nextBreakdown = {
    survey: result.surveyScore,
    engagement: Number(prevBreakdown.engagement || engagementBonus),
    purchase: Number(prevBreakdown.purchase || (existing?.ltvCents ? 50 : 0)),
    manual: Number(prevBreakdown.manual || 0),
  };

  const nextCustomFields: Record<string, unknown> = {
    ...existingCustomFields,
    leadScore: totalLeadScore,
    surveyScore: result.surveyScore,
    surveyMaxScore: result.maxPossibleScore,
    leadTemperature: result.temperature,
    scoreBreakdown: nextBreakdown,
    surveyCompletedAt: new Date().toISOString(),
    surveyCampaignId: campaign.id,
    surveyCampaignName: campaign.name,
    surveySummary: result.summary,
    surveyResponses: result.structuredAnswers,
  };

  const contact = existing
    ? await prisma.contact.update({
        where: { id: existing.id },
        data: {
          ...(name?.trim() ? { name: name.trim() } : {}),
          ...(email?.trim() ? { email: email.trim() } : {}),
          ...(utm?.utmSource && !existing.utmSource ? { utmSource: utm.utmSource } : {}),
          ...(utm?.utmMedium && !existing.utmMedium ? { utmMedium: utm.utmMedium } : {}),
          ...(utm?.utmCampaign && !existing.utmCampaign ? { utmCampaign: utm.utmCampaign } : {}),
          ...(utm?.utmContent && !existing.utmContent ? { utmContent: utm.utmContent } : {}),
          tags: nextTags,
          leadScore: totalLeadScore,
          customFields: nextCustomFields as Prisma.InputJsonValue,
          lastEventAt: new Date(),
        },
      })
    : await prisma.contact.create({
        data: {
          projectId: campaign.projectId ?? undefined,
          phone: normalizedPhone,
          name: name?.trim() || null,
          email: email?.trim() || null,
          origin: source === 'native_survey' ? 'launch_survey' : 'survey_webhook',
          utmSource: utm?.utmSource || null,
          utmMedium: utm?.utmMedium || null,
          utmCampaign: utm?.utmCampaign || null,
          utmContent: utm?.utmContent || null,
          tags: nextTags,
          leadScore: totalLeadScore,
          customFields: nextCustomFields as Prisma.InputJsonValue,
          lastEventAt: new Date(),
        },
      });

  const tempLabel = TEMPERATURE_LABELS[result.temperature];
  await prisma.leadEvent.create({
    data: {
      contactId: contact.id,
      eventType: 'survey_completed',
      title: `Respondeu pesquisa: ${result.surveyScore} pts (${tempLabel})`,
      source: campaign.name,
      utmSource: utm?.utmSource || null,
      utmMedium: utm?.utmMedium || null,
      utmCampaign: utm?.utmCampaign || null,
      utmContent: utm?.utmContent || null,
      metadata: {
        campaignId: campaign.id,
        campaignName: campaign.name,
        surveyScore: result.surveyScore,
        leadScore: totalLeadScore,
        temperature: result.temperature,
        summary: result.summary,
        answers: result.structuredAnswers,
        source,
      } as unknown as Prisma.InputJsonValue,
    },
  });

  // Always fire dedicated survey_completed funnels (even on re-submission or 2nd launch!)
  await triggerFunnelsByEvent('survey_completed', contact.id, result.temperature).catch(() => {});

  // Allow 1x1 funnels triggered by tag_added (e.g. "lead-quente") to fire automatically
  for (const tag of addedTags) {
    await triggerFunnelsByEvent('tag_added', contact.id, tag).catch(() => {});
  }

  return {
    contactId: contact.id,
    matchedExisting: Boolean(existing),
    phone: contact.phone,
    surveyScore: result.surveyScore,
    leadScore: totalLeadScore,
    temperature: result.temperature,
    autoTags: result.autoTags,
    thankYouTitle: campaign.surveyConfig.thankYouTitle,
    thankYouMessage: campaign.surveyConfig.thankYouMessage,
    redirectUrl: campaign.surveyConfig.redirectUrl || null,
  };
}
