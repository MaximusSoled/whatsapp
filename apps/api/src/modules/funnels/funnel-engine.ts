import { prisma } from '../../lib/prisma.js';
import { getProvider } from '../../providers/provider.factory.js';
import { funnelQueue } from '../../queues/queues.js';
import { formatCentsBRL } from '../webhooks/checkout-platforms.js';
import { applyLeadScoreDelta, getTemperatureLabelPt } from '../leads/lead-scoring.service.js';

export interface FunnelNodeRecord {
  id: string;
  type: string;
  data: Record<string, unknown>;
}

export interface FunnelEdgeRecord {
  sourceNodeId: string;
  targetNodeId: string;
  sourceHandle: string | null;
}

const BRT_DAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'] as const;

/**
 * Computes delay in ms, optionally shifting execution into an allowed [startHour, endHour) window
 * (using BRT UTC-3 by default) and optionally skipping Saturdays/Sundays so follow-ups feel human.
 */
export function computeSmartDelayMs(
  seconds: number,
  windowStartHour?: number,
  windowEndHour?: number,
  now: Date = new Date(),
  tzOffsetHours = -3,
  skipWeekends = false,
): number {
  const baseTargetMs = now.getTime() + Math.max(1, seconds) * 1000;
  const hasWindow =
    windowStartHour !== undefined &&
    windowEndHour !== undefined &&
    windowStartHour !== windowEndHour;

  if (!hasWindow && !skipWeekends) {
    return baseTargetMs - now.getTime();
  }

  const localTarget = new Date(baseTargetMs + tzOffsetHours * 3600 * 1000);
  const adjustedLocal = new Date(localTarget);

  if (hasWindow) {
    const hour = adjustedLocal.getUTCHours();
    if (hour < windowStartHour! || hour >= windowEndHour!) {
      if (hour >= windowEndHour!) {
        adjustedLocal.setUTCDate(adjustedLocal.getUTCDate() + 1);
      }
      adjustedLocal.setUTCHours(windowStartHour!, 0, 0, 0);
    }
  }

  if (skipWeekends) {
    const day = adjustedLocal.getUTCDay(); // 0 = Sun, 6 = Sat
    if (day === 6) {
      adjustedLocal.setUTCDate(adjustedLocal.getUTCDate() + 2);
      adjustedLocal.setUTCHours(hasWindow ? windowStartHour! : 8, 0, 0, 0);
    } else if (day === 0) {
      adjustedLocal.setUTCDate(adjustedLocal.getUTCDate() + 1);
      adjustedLocal.setUTCHours(hasWindow ? windowStartHour! : 8, 0, 0, 0);
    }
  }

  const adjustedUtcMs = adjustedLocal.getTime() - tzOffsetHours * 3600 * 1000;
  return Math.max(1000, adjustedUtcMs - now.getTime());
}

export function pickRandomizerHandle(splitPercent = 50, rand = Math.random()): 'path_a' | 'path_b' {
  return rand * 100 < splitPercent ? 'path_a' : 'path_b';
}

export function validateUserReply(reply: string, validationType?: string): boolean {
  const clean = reply.trim();
  if (!validationType || validationType === 'text') return clean.length > 0;
  if (validationType === 'number') return /^-?\d+([.,]\d+)?$/.test(clean);
  if (validationType === 'email') return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
  if (validationType === 'cpf') return clean.replace(/\D/g, '').length === 11;
  if (validationType === 'date') return /^\d{2}\/\d{2}(\/\d{2,4})?$/.test(clean) || /^\d{4}-\d{2}-\d{2}$/.test(clean);
  return true;
}

export interface ConditionRule {
  field: string;
  operator:
    | 'has'
    | 'not_has'
    | 'equals'
    | 'not_equals'
    | 'contains'
    | 'not_contains'
    | 'starts_with'
    | 'filled'
    | 'not_filled'
    | 'gt'
    | 'gte'
    | 'lt'
    | 'is_true'
    | 'is_false'
    | 'in_hours'
    | 'out_hours';
  value?: string;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function evaluateConditionNode(
  node: FunnelNodeRecord,
  contact: {
    name?: string | null;
    email?: string | null;
    tags: string[];
    customFields?: unknown;
    metadata?: unknown;
    ltvCents?: number;
    leadScore?: number;
    utmSource?: string | null;
  },
  ctx: Record<string, unknown>,
  replyText?: string,
  now: Date = new Date(),
): boolean {
  const rules = Array.isArray(node.data.rules) ? (node.data.rules as ConditionRule[]) : [];
  if (rules.length === 0) {
    const expected = String(node.data.expectedReply || '').trim().toLowerCase();
    const candidate = String(replyText ?? ctx.lastReply ?? '').trim().toLowerCase();
    return Boolean(expected && candidate.includes(expected));
  }

  const custom = asRecord(contact.customFields);
  const meta = asRecord(contact.metadata);

  const evalRule = (r: ConditionRule): boolean => {
    const val = (r.value || '').trim().toLowerCase();

    if (r.field === 'tag') {
      const has = contact.tags.some((t) => t.toLowerCase() === val);
      return r.operator === 'not_has' ? !has : has;
    }

    if (r.field === 'is_buyer') {
      const isBuyer =
        (contact.ltvCents || 0) > 0 ||
        contact.tags.some((t) => t.toLowerCase() === 'comprador');
      return r.operator === 'is_false' ? !isBuyer : isBuyer;
    }

    if (r.field === 'survey_completed') {
      const hasResponses = Array.isArray(custom.surveyResponses)
        ? custom.surveyResponses.length > 0
        : Boolean(custom.surveyResponses);
      const completed = Boolean(
        hasResponses ||
          custom.surveyCompletedAt ||
          contact.tags.some((t) => t.toLowerCase().includes('pesquisa')),
      );
      return r.operator === 'is_false' ? !completed : completed;
    }

    if (r.field === 'clicked_link') {
      const clicks = Array.isArray(custom.clickedLinks)
        ? (custom.clickedLinks as Array<{ label?: string; url?: string }>)
        : [];
      const lastLabel = String(custom.lastClickedLink || '').toLowerCase();
      const lastUrl = String(custom.lastClickedUrl || '').toLowerCase();
      const hasAny = clicks.length > 0 || Boolean(lastLabel || lastUrl);
      if (r.operator === 'is_true') return hasAny;
      if (r.operator === 'is_false') return !hasAny;
      if (!val) return r.operator === 'not_contains' ? true : hasAny;
      const matched =
        lastLabel === val ||
        lastLabel.includes(val) ||
        lastUrl.includes(val) ||
        clicks.some((c) => {
          const lbl = String(c?.label || '').toLowerCase();
          const u = String(c?.url || '').toLowerCase();
          return r.operator === 'equals' ? lbl === val || u === val : lbl.includes(val) || u.includes(val);
        });
      return r.operator === 'not_contains' || r.operator === 'not_equals' ? !matched : matched;
    }

    if (r.field === 'replied_ever') {
      const replied = Boolean(
        String(replyText ?? ctx.lastReply ?? custom.lastReplyText ?? '').trim() ||
          custom.lastReplyAt,
      );
      return r.operator === 'is_false' ? !replied : replied;
    }

    if (r.field === 'lead_score') {
      const score = Number(contact.leadScore ?? custom.leadScore ?? 0);
      const target = Number(String(r.value || '').replace(',', '.'));
      if (!Number.isFinite(target)) return false;
      if (r.operator === 'gt') return score > target;
      if (r.operator === 'gte') return score >= target;
      if (r.operator === 'lt') return score < target;
      if (r.operator === 'not_equals') return score !== target;
      return score === target;
    }

    if (r.field === 'lead_temperature') {
      const tempRaw = String(custom.leadTemperature || '').toLowerCase();
      const mapTemp = (t: string) => {
        if (['hot', 'quente'].includes(t)) return 'hot';
        if (['warm', 'morno'].includes(t)) return 'warm';
        if (['cold', 'frio'].includes(t)) return 'cold';
        return t;
      };
      const cur = mapTemp(tempRaw);
      const expected = mapTemp(val);
      return r.operator === 'not_equals' ? cur !== expected : cur === expected;
    }

    if (r.field === 'ltv_reais') {
      const ltvReais = (contact.ltvCents || 0) / 100;
      const target = Number(String(r.value || '').replace(',', '.'));
      if (!Number.isFinite(target)) return false;
      if (r.operator === 'gt') return ltvReais > target;
      if (r.operator === 'gte') return ltvReais >= target;
      if (r.operator === 'lt') return ltvReais < target;
      if (r.operator === 'not_equals') return ltvReais !== target;
      return ltvReais === target;
    }

    if (r.field === 'business_hours') {
      const [startStr, endStr] = (r.value || '08:00-18:00').split('-');
      const toMin = (hhmm: string) => {
        const [h, m] = hhmm.split(':').map(Number);
        return (h || 0) * 60 + (m || 0);
      };
      const brtNow = new Date(now.getTime() - 3 * 3600 * 1000);
      const curMin = brtNow.getUTCHours() * 60 + brtNow.getUTCMinutes();
      const inside = curMin >= toMin(startStr || '08:00') && curMin < toMin(endStr || '18:00');
      return r.operator === 'out_hours' ? !inside : inside;
    }

    if (r.field === 'day_of_week') {
      const brtNow = new Date(now.getTime() - 3 * 3600 * 1000);
      const dayIdx = brtNow.getUTCDay();
      const todayLabel = BRT_DAYS[dayIdx];
      const isWeekend = dayIdx === 0 || dayIdx === 6;
      const expected = val || 'weekday';
      const matches =
        expected === 'weekend' || expected === 'fim_de_semana'
          ? isWeekend
          : expected === 'weekday' || expected === 'dia_util'
            ? !isWeekend
            : expected
                .split(',')
                .map((d) => d.trim())
                .includes(todayLabel);
      return r.operator === 'not_equals' ? !matches : matches;
    }

    let rawField = '';
    if (r.field === 'last_reply') rawField = String(replyText ?? ctx.lastReply ?? '');
    else if (r.field === 'name') rawField = String(contact.name || '');
    else if (r.field === 'email') rawField = String(contact.email || '');
    else if (r.field === 'produto') rawField = String(meta.produto || '');
    else if (r.field === 'plataforma') rawField = String(meta.plataforma || meta.lastProvider || '');
    else if (r.field === 'crm_stage') rawField = String(custom.crmStage || 'new');
    else if (r.field === 'utm_source') rawField = String(contact.utmSource || '');
    else {
      const key = r.field.replace(/^customFields\./, '');
      rawField = String(custom[key] ?? '');
    }

    const low = rawField.trim().toLowerCase();
    if (r.operator === 'filled') return low.length > 0;
    if (r.operator === 'not_filled') return low.length === 0;
    if (r.operator === 'equals') return low === val;
    if (r.operator === 'not_equals') return low !== val;
    if (r.operator === 'starts_with') return low.startsWith(val);
    if (r.operator === 'not_contains') return !val || !low.includes(val);
    if (r.operator === 'gt' || r.operator === 'gte' || r.operator === 'lt') {
      const left = Number(low.replace(',', '.'));
      const right = Number(val.replace(',', '.'));
      if (!Number.isFinite(left) || !Number.isFinite(right)) return false;
      if (r.operator === 'gt') return left > right;
      if (r.operator === 'gte') return left >= right;
      return left < right;
    }
    return low.includes(val);
  };

  const combinator = String(node.data.combinator || 'AND').toUpperCase();
  return combinator === 'OR' ? rules.some(evalRule) : rules.every(evalRule);
}

export function resolveNextNodeId(
  currentNode: FunnelNodeRecord,
  edges: FunnelEdgeRecord[],
  replyText?: string,
  forcedHandle?: string,
  conditionMatch?: boolean,
): string | null {
  const outgoing = edges.filter((e) => e.sourceNodeId === currentNode.id);
  if (outgoing.length === 0) return null;

  if (forcedHandle) {
    const match = outgoing.find((e) => e.sourceHandle === forcedHandle);
    if (match) return match.targetNodeId;
    if (forcedHandle === 'timeout' || forcedHandle === 'replied') {
      return null;
    }
  }

  if ((currentNode.type === 'menu' || currentNode.type === 'content') && replyText !== undefined) {
    const choices = Array.isArray(currentNode.data.choices)
      ? currentNode.data.choices.map((c) => String(c).trim()).filter(Boolean)
      : [];
    if (choices.length > 0) {
      const normalized = replyText.trim().toLowerCase();
      const numeric = Number(normalized);
      let matchedIndex = -1;
      if (Number.isInteger(numeric) && numeric >= 1 && numeric <= choices.length) {
        matchedIndex = numeric - 1;
      } else {
        matchedIndex = choices.findIndex(
          (c) => c.toLowerCase() === normalized || normalized.includes(c.toLowerCase()),
        );
      }
      if (matchedIndex >= 0) {
        const choiceEdge = outgoing.find((e) => e.sourceHandle === `choice_${matchedIndex}`);
        if (choiceEdge) return choiceEdge.targetNodeId;
      }
      // Do NOT silently route unmatched free-text replies to outgoing[0]
      const invalidEdge = outgoing.find((e) => e.sourceHandle === 'invalid');
      return invalidEdge ? invalidEdge.targetNodeId : null;
    }
  }

  if (currentNode.type === 'condition') {
    const matched =
      conditionMatch !== undefined
        ? conditionMatch
        : Boolean(
            String(currentNode.data.expectedReply || '').trim() &&
              (replyText || '').trim().toLowerCase().includes(String(currentNode.data.expectedReply || '').trim().toLowerCase()),
          );
    const branchHandle = matched ? 'true' : 'false';
    const branchEdge = outgoing.find((e) => e.sourceHandle === branchHandle);
    return branchEdge ? branchEdge.targetNodeId : null;
  }

  if (currentNode.type === 'randomizer') {
    const split = Number(currentNode.data.splitPercent ?? 50);
    const handle = pickRandomizerHandle(split);
    const branchEdge = outgoing.find((e) => e.sourceHandle === handle);
    return branchEdge ? branchEdge.targetNodeId : null;
  }

  return outgoing[0].targetNodeId;
}

export function formatMenuFallbackText(text: string, choices: string[]): string {
  const numbered = choices.map((c, idx) => `${idx + 1}️⃣ ${c}`).join('\n');
  return `${text}\n\n${numbered}`;
}

export async function cancelFunnelExecutionJobs(executionId: string) {
  try {
    const jobs = await funnelQueue.getJobs(['delayed', 'waiting']);
    for (const job of jobs) {
      if ((job.data as { executionId?: string })?.executionId === executionId) {
        await job.remove().catch(() => {});
      }
    }
  } catch {
    // ignore queue cleanup errors
  }
}

async function completeFunnelExecution(execution: {
  id: string;
  contactId: string;
  funnelId: string;
  funnel: { name: string; campaignId?: string | null };
}) {
  await prisma.funnelExecution.update({
    where: { id: execution.id },
    data: { status: 'completed' },
  });
  try {
    const { trackLeadEvent } = await import('../leads/tracking.service.js');
    await trackLeadEvent({
      contactId: execution.contactId,
      eventType: 'funnel_completed',
      title: `Funil concluído: ${execution.funnel.name}`,
      origin: 'funnel_engine',
      metadata: {
        funnelId: execution.funnelId,
        executionId: execution.id,
        ...(execution.funnel.campaignId ? { campaignId: execution.funnel.campaignId } : {}),
      },
    });
  } catch {
    // non-fatal
  }
}

export function normalizeExclusionTags(raw: unknown): string[] {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(',')
      : [];
  const unique = new Set<string>();
  for (const item of list) {
    const clean = String(item || '').trim().toLowerCase();
    if (clean) unique.add(clean);
  }
  return Array.from(unique);
}

/**
 * Pure guard deciding whether a contact MUST be blocked from entering or continuing
 * a funnel based on the start node's `excludeBuyers` and `excludeTags` settings.
 */
export function shouldExcludeContactFromFunnel(
  contactTags: string[] | null | undefined,
  contactCrmStage: string | null | undefined,
  startNodeData: Record<string, unknown> | null | undefined,
  contactLtvCents?: number | null,
): { excluded: boolean; reason?: string; matchedTag?: string } {
  if (!startNodeData) return { excluded: false };

  const normalizedTags = new Set(
    (Array.isArray(contactTags) ? contactTags : [])
      .map((t) => String(t || '').trim().toLowerCase())
      .filter(Boolean),
  );
  const stageLow = String(contactCrmStage || '').trim().toLowerCase();
  const hasPositiveLtv =
    typeof contactLtvCents === 'number' && Number.isFinite(contactLtvCents) && contactLtvCents > 0;

  if (startNodeData.excludeBuyers === true) {
    if (normalizedTags.has('comprador') || stageLow === 'buyer' || hasPositiveLtv) {
      return {
        excluded: true,
        reason: 'Bloqueado: contato já é comprador',
        matchedTag: 'comprador',
      };
    }
  }

  const blockedTags = normalizeExclusionTags(startNodeData.excludeTags);
  for (const blocked of blockedTags) {
    if (normalizedTags.has(blocked)) {
      return {
        excluded: true,
        reason: `Bloqueado pela etiqueta "${blocked}"`,
        matchedTag: blocked,
      };
    }
  }

  return { excluded: false };
}

export async function startFunnelExecution(
  funnelId: string,
  contactId: string,
  instanceId?: string,
  subfunnelDepth = 0,
) {
  const funnel = await prisma.funnel.findUnique({
    where: { id: funnelId },
    include: { nodes: true, edges: true },
  });
  if (!funnel || !funnel.active || funnel.nodes.length === 0) return null;

  const startNode = funnel.nodes.find((n) => n.type === 'start') || funnel.nodes[0];
  const startData = asRecord(startNode.data);

  // Enforce buyer / blocked-tag exclusions before creating execution
  if (startData.excludeBuyers === true || normalizeExclusionTags(startData.excludeTags).length > 0) {
    const contact = await prisma.contact.findUnique({
      where: { id: contactId },
      select: { tags: true, customFields: true, ltvCents: true },
    });
    const cf = asRecord(contact?.customFields);
    const check = shouldExcludeContactFromFunnel(
      contact?.tags,
      typeof cf.crmStage === 'string' ? cf.crmStage : null,
      startData,
      contact?.ltvCents,
    );
    if (check.excluded) {
      await prisma.leadEvent
        .create({
          data: {
            contactId,
            eventType: 'funnel_skipped',
            title: `Fluxo ignorado: ${funnel.name}`,
            source: 'funnel_engine',
            metadata: {
              funnelId,
              reason: check.reason,
              matchedTag: check.matchedTag,
              stage: 'entry',
            },
          },
        })
        .catch(() => {});
      return null;
    }
  }

  const resolvedInstanceId = instanceId || funnel.instanceId || undefined;

  const execution = await prisma.funnelExecution.create({
    data: {
      funnelId,
      contactId,
      currentNodeId: startNode.id,
      status: 'running',
      context: {
        ...(resolvedInstanceId ? { instanceId: resolvedInstanceId } : {}),
        stepCount: 0,
        subfunnelDepth,
      },
    },
  });

  await prisma.leadEvent
    .create({
      data: {
        contactId,
        eventType: 'funnel_started',
        title: `Funil iniciado: ${funnel.name}`,
        source: 'funnel_engine',
        metadata: {
          funnelId,
          executionId: execution.id,
          triggerType: funnel.triggerType,
          ...(funnel.campaignId ? { campaignId: funnel.campaignId } : {}),
        },
      },
    })
    .catch(() => {});

  await funnelQueue.add('step-funnel', { executionId: execution.id });
  return execution;
}

/**
 * Pure helper: computes extra delay (ms) if `now` falls outside an allowed BRT window
 * `[startHour, endHour)`. Supports overnight quiet hours (e.g. start=8, end=21 -> quiet 21:00..07:59).
 */
export function computeQuietHoursDelayMs(
  startHour: number,
  endHour: number,
  now = new Date(),
  tzOffsetHours = -3,
): number {
  const s = Math.max(0, Math.min(23, Math.floor(startHour)));
  const e = Math.max(0, Math.min(23, Math.floor(endHour)));
  if (s === e) return 0;

  const localNow = new Date(now.getTime() + tzOffsetHours * 3600_000);
  const curHour = localNow.getUTCHours();
  const curMin = localNow.getUTCMinutes();
  const curSec = localNow.getUTCSeconds();
  const curTotalSec = curHour * 3600 + curMin * 60 + curSec;
  const startTotalSec = s * 3600;
  const endTotalSec = e * 3600;

  const insideAllowed =
    s < e
      ? curTotalSec >= startTotalSec && curTotalSec < endTotalSec
      : curTotalSec >= startTotalSec || curTotalSec < endTotalSec;

  if (insideAllowed) return 0;

  let waitSec = startTotalSec - curTotalSec;
  if (waitSec <= 0) waitSec += 24 * 3600;
  return Math.max(60_000, waitSec * 1000);
}

/**
 * Fires active funnels matching a CRM lifecycle trigger (e.g. `tag_added`, `stage_changed`,
 * `survey_completed`, `lead_score_threshold`, `link_clicked`, `group_poll_vote`)
 * strictly scoped to the contact/event's `projectId` (MUST-16) and optional `campaignId`.
 */
export async function triggerFunnelsByEvent(
  triggerType: string,
  contactId: string,
  matchKey?: string,
  depth = 0,
  scope?: { projectId?: string | null; campaignId?: string | null },
): Promise<number> {
  if (depth >= 4) return 0;

  let scopedProjectId = scope?.projectId ?? null;
  if (!scopedProjectId) {
    const contact = await prisma.contact
      .findUnique({ where: { id: contactId }, select: { projectId: true } })
      .catch(() => null);
    scopedProjectId = contact?.projectId ?? null;
  }

  const funnels = await prisma.funnel.findMany({
    where: {
      active: true,
      triggerType,
      ...(scopedProjectId ? { projectId: scopedProjectId } : {}),
    },
    orderBy: [{ priority: 'asc' }, { updatedAt: 'desc' }],
    select: { id: true, triggerKey: true, campaignId: true },
  });

  if (funnels.length === 0) return 0;

  const normalizedMatch = (matchKey || '').trim().toLowerCase();
  const dedupeWindowMs =
    triggerType === 'lead_score_threshold'
      ? 7 * 24 * 3600_000
      : triggerType === 'link_clicked' || triggerType === 'group_poll_vote'
        ? 60_000
        : 30_000;
  const dedupeSince = new Date(Date.now() - dedupeWindowMs);
  let triggered = 0;

  for (const funnel of funnels) {
    // If the funnel is pinned to a specific campaign, only fire for events from that campaign
    if (funnel.campaignId && scope?.campaignId && funnel.campaignId !== scope.campaignId) {
      continue;
    }

    const rawKey = (funnel.triggerKey || '').trim().toLowerCase();
    if (rawKey) {
      if (triggerType === 'lead_score_threshold') {
        const threshold = Number(rawKey);
        const currentScore = Number(normalizedMatch);
        if (!Number.isFinite(threshold) || !Number.isFinite(currentScore) || currentScore < threshold) {
          continue;
        }
      } else {
        const allowed = rawKey
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        if (allowed.length > 0 && !allowed.includes(normalizedMatch)) {
          continue;
        }
      }
    }

    const recent = await prisma.funnelExecution.findFirst({
      where: {
        funnelId: funnel.id,
        contactId,
        createdAt: { gte: dedupeSince },
      },
      select: { id: true },
    });
    if (recent) continue;

    const exec = await startFunnelExecution(funnel.id, contactId, undefined, depth);
    if (exec) triggered += 1;
  }

  return triggered;
}

export async function stepFunnelExecution(
  executionId: string,
  incomingReply?: string,
  timeoutCheckNodeId?: string,
) {
  const execution = await prisma.funnelExecution.findUnique({
    where: { id: executionId },
    include: {
      contact: true,
      funnel: { include: { nodes: true, edges: true } },
    },
  });

  if (
    !execution ||
    execution.status === 'completed' ||
    execution.status === 'canceled' ||
    execution.status === 'failed' ||
    execution.status === 'paused'
  ) {
    return;
  }

  const rawCtx = asRecord(execution.context);
  const stepCount = Number(rawCtx.stepCount || 0);
  if (stepCount >= 250) {
    await prisma.funnelExecution.update({
      where: { id: execution.id },
      data: {
        status: 'failed',
        context: { ...rawCtx, error: 'Limite máximo de 250 passos atingido (possível loop no funil).' },
      },
    });
    return;
  }

  if (!execution.funnel.active) {
    return;
  }

  const nextCtx: Record<string, unknown> = { ...rawCtx, stepCount: stepCount + 1 };
  await prisma.funnelExecution.update({
    where: { id: execution.id },
    data: {
      context: nextCtx as object,
    },
  });

  const nodes = execution.funnel.nodes as unknown as FunnelNodeRecord[];
  const edges = execution.funnel.edges as unknown as FunnelEdgeRecord[];
  const currentNode = nodes.find((n) => n.id === execution.currentNodeId);

  if (!currentNode) {
    await completeFunnelExecution(execution);
    return;
  }

  // Timeout callback for wait_reply
  if (timeoutCheckNodeId) {
    if (execution.status !== 'waiting_reply' || execution.currentNodeId !== timeoutCheckNodeId) {
      return; // Lead already replied before timeout
    }
    const timeoutNext = resolveNextNodeId(currentNode, edges, undefined, 'timeout');
    if (!timeoutNext) {
      await completeFunnelExecution(execution);
      return;
    }
    await prisma.funnelExecution.updateMany({
      where: { id: execution.id, status: 'waiting_reply' },
      data: { status: 'running', currentNodeId: timeoutNext },
    });
    await funnelQueue.add('step-funnel', { executionId: execution.id }, { delay: 500 });
    return;
  }

  const ctx = nextCtx;
  const resolvedInstId = ctx.instanceId
    ? String(ctx.instanceId)
    : execution.funnel.instanceId || undefined;
  const instance = resolvedInstId
    ? await prisma.instance.findUnique({ where: { id: resolvedInstId } })
    : await prisma.instance.findFirst({
        where: {
          status: 'connected',
          ...(execution.funnel.projectId ? { projectId: execution.funnel.projectId } : {}),
        },
      });

  // Reply callback for wait_reply, message, menu, or content
  if (incomingReply !== undefined && execution.status === 'waiting_reply') {
    const validationType = currentNode.data.validationType
      ? String(currentNode.data.validationType)
      : undefined;
    const isValid = validateUserReply(incomingReply, validationType);
    if (!isValid) {
      const retries = Number(ctx.replyRetries || 0) + 1;
      const maxRetries = Number(currentNode.data.maxRetries || 3);
      if (retries < maxRetries) {
        if (instance) {
          const provider = getProvider(instance.provider);
          const errMsg = String(
            currentNode.data.errorMessage || 'Resposta inválida. Por favor, tente novamente:',
          );
          await provider
            .sendText(instance.apiToken, { to: execution.contact.phone, text: errMsg })
            .catch(() => {});
        }
        await prisma.funnelExecution.update({
          where: { id: execution.id },
          data: { context: { ...ctx, replyRetries: retries } as object },
        });
        return;
      }
      const fallbackNext = resolveNextNodeId(currentNode, edges, incomingReply, 'timeout');
      if (!fallbackNext) {
        await completeFunnelExecution(execution);
        return;
      }
      await prisma.funnelExecution.update({
        where: { id: execution.id },
        data: {
          status: 'running',
          currentNodeId: fallbackNext,
          context: { ...ctx, replyRetries: 0 } as object,
        },
      });
      await funnelQueue.add('step-funnel', { executionId: execution.id }, { delay: 500 });
      return;
    }

    const cleanReplyVal = incomingReply.trim();
    const saveToField = String(currentNode.data.saveToField || '').trim();
    const curCustom = asRecord(execution.contact.customFields);
    const nextCustom: Record<string, unknown> = {
      ...curCustom,
      lastReplyText: cleanReplyVal.slice(0, 500),
      lastReplyAt: new Date().toISOString(),
    };
    const contactUpdate: Record<string, unknown> = {
      customFields: nextCustom as object,
      lastEventAt: new Date(),
    };
    if (saveToField === 'name') {
      contactUpdate.name = cleanReplyVal;
    } else if (saveToField === 'email') {
      contactUpdate.email = cleanReplyVal;
    } else if (saveToField) {
      const key = saveToField.replace(/^customFields\./, '');
      nextCustom[key] = cleanReplyVal;
    }
    await prisma.contact.update({
      where: { id: execution.contact.id },
      data: contactUpdate,
    });

    const hasChoices =
      Array.isArray(currentNode.data.choices) && currentNode.data.choices.length > 0;
    const forced =
      currentNode.type === 'wait_reply' || currentNode.type === 'message' || !hasChoices
        ? 'replied'
        : undefined;
    const nextId = resolveNextNodeId(currentNode, edges, incomingReply, forced);
    if (!nextId) {
      if ((currentNode.type === 'menu' || currentNode.type === 'content') && hasChoices) {
        const menuRetries = Number(ctx._menuRetries || 0);
        if (menuRetries < 1) {
          if (instance) {
            const choices = (currentNode.data.choices as unknown[]).map((c) => String(c).trim()).filter(Boolean);
            const provider = getProvider(instance.provider);
            await provider
              .sendText(instance.apiToken, {
                to: execution.contact.phone,
                text: formatMenuFallbackText(
                  'Não entendi sua resposta. Por favor, escolha uma das opções abaixo:',
                  choices,
                ),
              })
              .catch(() => {});
          }
          await prisma.funnelExecution.update({
            where: { id: execution.id },
            data: {
              context: { ...ctx, lastReply: incomingReply, _menuRetries: menuRetries + 1 } as object,
            },
          });
          return;
        }
      }
      await completeFunnelExecution(execution);
      return;
    }
    await prisma.funnelExecution.update({
      where: { id: execution.id },
      data: {
        status: 'running',
        currentNodeId: nextId,
        context: { ...ctx, lastReply: incomingReply, replyRetries: 0, _menuRetries: 0 } as object,
      },
    });
    await funnelQueue.add('step-funnel', { executionId: execution.id }, { delay: 500 });
    return;
  }

  const meta = asRecord(execution.contact.metadata);
  const custom = asRecord(execution.contact.customFields);
  const customVars: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(custom)) {
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      customVars[k] = String(v);
    }
  }
  let surveySummary: string | undefined;
  const surveyQuestionVars: Record<string, string | undefined> = {};
  if (Array.isArray(custom.surveyResponses)) {
    const parts: string[] = [];
    for (const entry of custom.surveyResponses) {
      if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
        const rec = entry as Record<string, unknown>;
        const label = typeof rec.label === 'string' ? rec.label : '';
        const answer = rec.answer !== undefined && rec.answer !== null ? String(rec.answer) : '';
        const qid = typeof rec.id === 'string' ? rec.id : '';
        if (label && answer) parts.push(`${label}: ${answer}`);
        if (qid && answer) surveyQuestionVars[`pesquisa_${qid}`] = answer;
      }
    }
    surveySummary = parts.length > 0 ? parts.join(' | ') : undefined;
  } else {
    const surveyResponses = asRecord(custom.surveyResponses);
    const surveySummaryEntries = Object.entries(surveyResponses)
      .filter(([, v]) => v !== undefined && v !== null && typeof v !== 'object')
      .map(([k, v]) => `${k}: ${String(v)}`);
    surveySummary =
      surveySummaryEntries.length > 0 ? surveySummaryEntries.join(' | ') : undefined;
  }
  const { getBrazilDateVars } = await import('../../lib/text-utils.js');
  const dateVars = getBrazilDateVars();
  const fullName = execution.contact.name || 'amigo(a)';
  const firstName = fullName.trim().split(/\s+/)[0] || fullName;
  const valorCentsNum = Number(meta.valor_centavos || 0);
  const valorFormatted = meta.valor
    ? String(meta.valor)
    : valorCentsNum > 0
      ? formatCentsBRL(valorCentsNum)
      : undefined;

  const templateVars: Record<string, string | undefined> = {
    ...customVars,
    ...surveyQuestionVars,
    ...dateVars,
    nome: fullName,
    primeiro_nome: firstName,
    email: execution.contact.email || undefined,
    telefone: execution.contact.phone,
    ltv: formatCentsBRL(execution.contact.ltvCents),
    lead_score: String(execution.contact.leadScore ?? custom.leadScore ?? 0),
    temperatura: getTemperatureLabelPt(
      typeof custom.leadTemperature === 'string' ? custom.leadTemperature : undefined,
    ) || undefined,
    resumo_pesquisa:
      surveySummary || (typeof custom.surveySummary === 'string' ? custom.surveySummary : undefined),
    ultima_resposta: ctx.lastReply ? String(ctx.lastReply) : undefined,
    produto: meta.produto ? String(meta.produto) : undefined,
    valor: valorFormatted,
    valor_centavos: valorCentsNum > 0 ? String(valorCentsNum) : undefined,
    plataforma: meta.plataforma
      ? String(meta.plataforma)
      : meta.lastProvider
        ? String(meta.lastProvider)
        : undefined,
    status_pagamento: meta.status_pagamento ? String(meta.status_pagamento) : undefined,
    metodo_pagamento: meta.metodo_pagamento ? String(meta.metodo_pagamento) : undefined,
    parcelas: meta.parcelas ? String(meta.parcelas) : undefined,
    codigo_pedido: meta.codigo_pedido ? String(meta.codigo_pedido) : undefined,
    oferta: meta.oferta ? String(meta.oferta) : undefined,
    cupom: meta.cupom ? String(meta.cupom) : undefined,
    pix_copia_cola: meta.pix_copia_cola ? String(meta.pix_copia_cola) : undefined,
    link_boleto: meta.link_boleto ? String(meta.link_boleto) : undefined,
    checkout_url: meta.checkout_url ? String(meta.checkout_url) : undefined,
    utm_source: execution.contact.utmSource || undefined,
    utm_campaign: execution.contact.utmCampaign || undefined,
    etapa_crm: custom.crmStage ? String(custom.crmStage) : 'new',
  };

  if (currentNode.type === 'end') {
    await completeFunnelExecution(execution);
    return;
  }

  // Enforce buyer / blocked-tag exclusions with a fresh DB read AND optional quiet hours on outbound steps
  const OUTBOUND_NODE_TYPES = new Set(['content', 'message', 'audio', 'menu', 'group_action']);
  if (OUTBOUND_NODE_TYPES.has(currentNode.type)) {
    const startNode = nodes.find((n) => n.type === 'start');
    const startData = asRecord(startNode?.data);
    if (
      startData.excludeBuyers === true ||
      normalizeExclusionTags(startData.excludeTags).length > 0
    ) {
      const freshContact = await prisma.contact.findUnique({
        where: { id: execution.contactId },
        select: { tags: true, customFields: true, ltvCents: true },
      });
      const freshCf = asRecord(freshContact?.customFields);
      const exclCheck = shouldExcludeContactFromFunnel(
        freshContact?.tags,
        typeof freshCf.crmStage === 'string' ? freshCf.crmStage : null,
        startData,
        freshContact?.ltvCents,
      );
      if (exclCheck.excluded) {
        await prisma.funnelExecution.update({
          where: { id: execution.id },
          data: { status: 'canceled' },
        });
        await cancelFunnelExecutionJobs(execution.id);
        await prisma.leadEvent
          .create({
            data: {
              contactId: execution.contactId,
              eventType: 'funnel_skipped',
              title: `Fluxo interrompido: ${execution.funnel.name}`,
              source: 'funnel_engine',
              metadata: {
                funnelId: execution.funnelId,
                executionId: execution.id,
                reason: exclCheck.reason,
                matchedTag: exclCheck.matchedTag,
                stage: 'before_send',
              },
            },
          })
          .catch(() => {});
        return;
      }
    }

    if (startData.quietHoursEnabled) {
      const qStart = Number(startData.quietStartHour ?? 8);
      const qEnd = Number(startData.quietEndHour ?? 21);
      const deferMs = computeQuietHoursDelayMs(qStart, qEnd, new Date(), -3);
      if (deferMs > 0) {
        const updated = await prisma.funnelExecution.updateMany({
          where: { id: execution.id, status: { notIn: ['canceled', 'paused', 'completed'] } },
          data: { status: 'waiting_delay', currentNodeId: currentNode.id },
        });
        if (updated.count > 0) {
          await funnelQueue.add('step-funnel', { executionId: execution.id }, { delay: deferMs });
        }
        return;
      }
    }
  }

  if (currentNode.type === 'content' && instance) {
    const provider = getProvider(instance.provider);
    const { renderMessageTemplate } = await import('../../lib/text-utils.js');
    const items = Array.isArray(currentNode.data.items)
      ? (currentNode.data.items as Array<Record<string, unknown>>)
      : [];
    for (let itemIdx = 0; itemIdx < items.length; itemIdx++) {
      if (itemIdx > 0) {
        const freshExec = await prisma.funnelExecution.findUnique({
          where: { id: execution.id },
          select: { status: true },
        });
        if (!freshExec || ['canceled', 'paused', 'completed'].includes(freshExec.status)) {
          return;
        }
      }
      const item = items[itemIdx];
      const kind = String(item.kind || 'text');
      if (kind === 'text') {
        const text = renderMessageTemplate(String(item.text || ''), templateVars);
        await provider.sendText(instance.apiToken, { to: execution.contact.phone, text });
      } else if (kind === 'link') {
        const { createShortTrackedLinkUrl } = await import('../redirector/link-tracker.js');
        const rawDest = renderMessageTemplate(String(item.url || '').trim(), templateVars);
        if (rawDest) {
          const label = renderMessageTemplate(String(item.label || rawDest), templateVars).trim();
          const trackedUrl = await createShortTrackedLinkUrl(
            {
              u: rawDest,
              c: execution.contact.id,
              l: label,
              f: execution.funnelId,
              e: execution.id,
            },
            { projectId: execution.funnel.projectId ?? null },
          );
          const intro = item.text
            ? renderMessageTemplate(String(item.text), templateVars).trim()
            : '';
          const msg = intro ? `${intro}\n\n${trackedUrl}` : trackedUrl;
          await provider.sendText(instance.apiToken, { to: execution.contact.phone, text: msg });
        }
      } else if (kind === 'pix') {
        const { formatPixMessages } = await import('../redirector/link-tracker.js');
        const { header, copyKey } = formatPixMessages(
          {
            pixKey: item.pixKey ? String(item.pixKey) : undefined,
            pixKeyType: item.pixKeyType ? String(item.pixKeyType) : undefined,
            pixName: item.pixName ? String(item.pixName) : undefined,
            pixAmount: item.pixAmount ? String(item.pixAmount) : undefined,
            text: item.text ? String(item.text) : undefined,
          },
          (tpl) => renderMessageTemplate(tpl, templateVars),
        );
        if (copyKey) {
          await provider.sendText(instance.apiToken, { to: execution.contact.phone, text: header });
          await new Promise((r) => setTimeout(r, 900));
          await provider.sendText(instance.apiToken, { to: execution.contact.phone, text: copyKey });
        }
      } else if (
        kind === 'audio' ||
        kind === 'ptt' ||
        kind === 'image' ||
        kind === 'video' ||
        kind === 'document' ||
        kind === 'file'
      ) {
        const { resolveMediaForProvider } = await import('../../lib/media-resolver.js');
        const resolved = await resolveMediaForProvider(String(item.fileUrl || ''));
        await provider.sendMedia(instance.apiToken, {
          to: execution.contact.phone,
          type:
            kind === 'audio'
              ? 'ptt'
              : kind === 'file'
                ? 'document'
                : (kind as 'ptt' | 'image' | 'video' | 'document'),
          fileUrl: resolved.source,
          mimeType: resolved.mimeType,
          docName: resolved.fileName,
          caption: item.text ? renderMessageTemplate(String(item.text), templateVars) : undefined,
        });
      } else if (kind === 'delay') {
        const ms = Math.min(15000, Number(item.seconds || 3) * 1000);
        await new Promise((r) => setTimeout(r, ms));
      }
    }
    const choices = Array.isArray(currentNode.data.choices)
      ? currentNode.data.choices
          .map((c) => renderMessageTemplate(String(c), templateVars))
          .filter(Boolean)
      : [];
    let lastPoll: Record<string, unknown> | undefined;
    if (choices.length > 0) {
      const mode = String(currentNode.data.buttonMode || 'poll');
      const promptText = renderMessageTemplate(
        String(currentNode.data.choicePrompt || 'Escolha uma opção:'),
        templateVars,
      );
      if (mode === 'text_menu') {
        await provider.sendText(instance.apiToken, {
          to: execution.contact.phone,
          text: formatMenuFallbackText(promptText, choices),
        });
      } else {
        const sent = await provider.sendMenu(instance.apiToken, {
          to: execution.contact.phone,
          type: mode === 'native_buttons' ? 'button' : 'poll',
          text: promptText,
          choices,
        });
        if (mode !== 'native_buttons') {
          lastPoll = {
            messageId: sent?.messageId,
            messageSecret: sent?.messageSecret,
            creatorJid:
              sent?.creatorJid ||
              (instance.phoneNumber ? `${instance.phoneNumber.replace(/\D/g, '')}@s.whatsapp.net` : undefined),
            choices,
          };
        }
      }
    }
    if (currentNode.data.waitForReply || choices.length > 0) {
      const timeoutSeconds = Number(currentNode.data.timeoutSeconds || 7200);
      const updated = await prisma.funnelExecution.updateMany({
        where: { id: execution.id, status: { notIn: ['canceled', 'paused', 'completed'] } },
        data: {
          status: 'waiting_reply',
          currentNodeId: currentNode.id,
          ...(lastPoll ? { context: { ...ctx, lastPoll } as object } : {}),
        },
      });
      if (updated.count > 0) {
        await funnelQueue.add(
          'step-funnel',
          { executionId: execution.id, timeoutCheckNodeId: currentNode.id },
          { delay: timeoutSeconds * 1000 },
        );
      }
      return;
    }
  } else if (currentNode.type === 'message' && instance) {
    const provider = getProvider(instance.provider);
    const { renderMessageTemplate } = await import('../../lib/text-utils.js');
    const text = renderMessageTemplate(String(currentNode.data.text || ''), templateVars);
    await provider.sendText(instance.apiToken, { to: execution.contact.phone, text });
    if (currentNode.data.waitForReply) {
      const timeoutSeconds = Number(currentNode.data.timeoutSeconds || 7200);
      const updated = await prisma.funnelExecution.updateMany({
        where: { id: execution.id, status: { notIn: ['canceled', 'paused', 'completed'] } },
        data: { status: 'waiting_reply', currentNodeId: currentNode.id },
      });
      if (updated.count > 0) {
        await funnelQueue.add(
          'step-funnel',
          { executionId: execution.id, timeoutCheckNodeId: currentNode.id },
          { delay: timeoutSeconds * 1000 },
        );
      }
      return;
    }
  } else if (currentNode.type === 'audio' && instance) {
    const provider = getProvider(instance.provider);
    const { resolveMediaForProvider } = await import('../../lib/media-resolver.js');
    const resolved = await resolveMediaForProvider(String(currentNode.data.fileUrl || ''));
    await provider.sendMedia(instance.apiToken, {
      to: execution.contact.phone,
      type: 'ptt',
      fileUrl: resolved.source,
      mimeType: resolved.mimeType,
      docName: resolved.fileName,
    });
  } else if (currentNode.type === 'menu' && instance) {
    const provider = getProvider(instance.provider);
    const { renderMessageTemplate } = await import('../../lib/text-utils.js');
    const text = renderMessageTemplate(String(currentNode.data.text || ''), templateVars);
    const choices = Array.isArray(currentNode.data.choices)
      ? currentNode.data.choices.map((c) => renderMessageTemplate(String(c), templateVars))
      : [];
    const mode = String(currentNode.data.buttonMode || 'poll');
    let lastPoll: Record<string, unknown> | undefined;

    if (mode === 'text_menu') {
      await provider.sendText(instance.apiToken, {
        to: execution.contact.phone,
        text: formatMenuFallbackText(text, choices),
      });
    } else {
      const sent = await provider.sendMenu(instance.apiToken, {
        to: execution.contact.phone,
        type: mode === 'native_buttons' ? 'button' : 'poll',
        text,
        choices,
      });
      if (mode !== 'native_buttons') {
        lastPoll = {
          messageId: sent?.messageId,
          messageSecret: sent?.messageSecret,
          creatorJid:
            sent?.creatorJid ||
            (instance.phoneNumber ? `${instance.phoneNumber.replace(/\D/g, '')}@s.whatsapp.net` : undefined),
          choices,
        };
      }
    }

    if (currentNode.data.waitForReply || choices.length > 0) {
      const timeoutSeconds = Number(currentNode.data.timeoutSeconds || 7200);
      const updated = await prisma.funnelExecution.updateMany({
        where: { id: execution.id, status: { notIn: ['canceled', 'paused', 'completed'] } },
        data: {
          status: 'waiting_reply',
          currentNodeId: currentNode.id,
          ...(lastPoll ? { context: { ...ctx, lastPoll } as object } : {}),
        },
      });
      if (updated.count > 0) {
        await funnelQueue.add(
          'step-funnel',
          { executionId: execution.id, timeoutCheckNodeId: currentNode.id },
          { delay: timeoutSeconds * 1000 },
        );
      }
      return;
    }
  } else if (currentNode.type === 'wait_reply') {
    const timeoutSeconds = Number(currentNode.data.timeoutSeconds || 7200);
    const updated = await prisma.funnelExecution.updateMany({
      where: { id: execution.id, status: { notIn: ['canceled', 'paused', 'completed'] } },
      data: { status: 'waiting_reply', currentNodeId: currentNode.id },
    });
    if (updated.count > 0) {
      await funnelQueue.add(
        'step-funnel',
        { executionId: execution.id, timeoutCheckNodeId: currentNode.id },
        { delay: timeoutSeconds * 1000 },
      );
    }
    return;
  } else if (currentNode.type === 'delay') {
    const delaySeconds = Number(currentNode.data.seconds || 60);
    const winStart =
      currentNode.data.windowStartHour !== undefined && currentNode.data.windowStartHour !== ''
        ? Number(currentNode.data.windowStartHour)
        : undefined;
    const winEnd =
      currentNode.data.windowEndHour !== undefined && currentNode.data.windowEndHour !== ''
        ? Number(currentNode.data.windowEndHour)
        : undefined;
    const skipWeekends = Boolean(currentNode.data.skipWeekends);

    const nextNodeId = resolveNextNodeId(currentNode, edges);
    if (!nextNodeId) {
      await completeFunnelExecution(execution);
      return;
    }

    const delayMs = computeSmartDelayMs(delaySeconds, winStart, winEnd, new Date(), -3, skipWeekends);
    const updated = await prisma.funnelExecution.updateMany({
      where: { id: execution.id, status: { notIn: ['canceled', 'paused', 'completed'] } },
      data: { status: 'waiting_delay', currentNodeId: nextNodeId },
    });
    if (updated.count > 0) {
      await funnelQueue.add('step-funnel', { executionId: execution.id }, { delay: delayMs });
    }
    return;
  } else if (currentNode.type === 'tag') {
    const actionsList = Array.isArray(currentNode.data.actions)
      ? (currentNode.data.actions as Array<{ type: string; key?: string; value?: string }>)
      : [];
    const legacyTag = String(currentNode.data.tag || '').trim();
    const ops =
      actionsList.length > 0
        ? actionsList
        : legacyTag
          ? [{ type: 'add_tag', value: legacyTag }]
          : [];

    const { renderMessageTemplate } = await import('../../lib/text-utils.js');
    const depth = Number(ctx.subfunnelDepth || 0);
    let tags = [...execution.contact.tags];
    const customFields: Record<string, unknown> = { ...custom };
    let contactChanged = false;
    let shouldPauseBot = false;
    const newlyAddedTags: string[] = [];
    let stageChangedTo: string | null = null;
    let totalScoreDelta = 0;

    for (const op of ops) {
      const val = String(op.value || '').trim();
      if (op.type === 'add_tag' && val && !tags.includes(val)) {
        tags.push(val);
        newlyAddedTags.push(val);
        contactChanged = true;
      } else if (op.type === 'remove_tag' && val) {
        tags = tags.filter((t) => t.toLowerCase() !== val.toLowerCase());
        contactChanged = true;
      } else if (op.type === 'set_stage' && val) {
        if (customFields.crmStage !== val) {
          customFields.crmStage = val;
          stageChangedTo = val;
          contactChanged = true;
        }
      } else if (op.type === 'add_lead_score' && val) {
        const parsedDelta = Number(val.replace(',', '.'));
        if (Number.isFinite(parsedDelta) && parsedDelta !== 0) {
          totalScoreDelta += Math.round(parsedDelta);
        }
      } else if (op.type === 'set_temperature' && val) {
        const normTemp = ['hot', 'quente'].includes(val.toLowerCase())
          ? 'hot'
          : ['warm', 'morno'].includes(val.toLowerCase())
            ? 'warm'
            : ['cold', 'frio'].includes(val.toLowerCase())
              ? 'cold'
              : null;
        if (normTemp) {
          customFields.leadTemperature = normTemp;
          const nextTempTag =
            normTemp === 'hot' ? 'lead-quente' : normTemp === 'warm' ? 'lead-morno' : 'lead-frio';
          tags = tags.filter(
            (t) => !['lead-quente', 'lead-morno', 'lead-frio'].includes(t.toLowerCase()),
          );
          if (!tags.includes(nextTempTag)) tags.push(nextTempTag);
          contactChanged = true;
        }
      } else if (op.type === 'set_field' && op.key) {
        const key = String(op.key).replace(/^customFields\./, '').trim();
        if (key) {
          customFields[key] = renderMessageTemplate(val, templateVars);
          contactChanged = true;
        }
      } else if (op.type === 'clear_field' && op.key) {
        const key = String(op.key).replace(/^customFields\./, '').trim();
        if (key && key in customFields) {
          delete customFields[key];
          contactChanged = true;
        }
      } else if (op.type === 'stop_other_funnels') {
        const others = await prisma.funnelExecution.findMany({
          where: {
            contactId: execution.contact.id,
            id: { not: execution.id },
            status: { in: ['running', 'waiting_delay', 'waiting_reply', 'paused'] },
          },
          select: { id: true },
        });
        if (others.length > 0) {
          await prisma.funnelExecution.updateMany({
            where: { id: { in: others.map((o) => o.id) } },
            data: { status: 'canceled' },
          });
          await Promise.all(others.map((o) => cancelFunnelExecutionJobs(o.id)));
        }
      } else if (op.type === 'remove_from_campaign_group' && val) {
        const campaign = await prisma.campaign.findFirst({
          where: {
            id: val,
            ...(execution.funnel.projectId ? { projectId: execution.funnel.projectId } : {}),
          },
          include: { instance: true, groups: true },
        }).catch(() => null);
        if (campaign && campaign.instance && campaign.groups.length > 0) {
          const groupProvider = getProvider(campaign.instance.provider);
          for (const g of campaign.groups) {
            await groupProvider
              .removeGroupParticipant(campaign.instance.apiToken, g.groupJid, execution.contact.phone)
              .catch(() => {});
          }
        }
      } else if (op.type === 'pause_bot') {
        shouldPauseBot = true;
      } else if (op.type === 'notify_team' && val && instance) {
        const provider = getProvider(instance.provider);
        const noteRendered = renderMessageTemplate(
          op.key || 'Lead solicitou atenção humana',
          templateVars,
        );
        const alertText = `🔔 *Alerta ZapLaunch*\nLead: ${execution.contact.name || execution.contact.phone} (${execution.contact.phone})\nFunil: ${execution.funnel.name}\nNota: ${noteRendered}`;
        await provider
          .sendText(instance.apiToken, { to: val.replace(/\D/g, ''), text: alertText })
          .catch(() => {});
      }
    }

    if (contactChanged) {
      await prisma.contact.update({
        where: { id: execution.contact.id },
        data: { tags, customFields: customFields as object },
      });
    }

    if (totalScoreDelta !== 0) {
      await applyLeadScoreDelta(execution.contact.id, totalScoreDelta, {
        bucket: 'manual',
        preserveTemp: ops.some((o) => o.type === 'set_temperature'),
        onScoreCrossed: async (newScore) => {
          await triggerFunnelsByEvent('lead_score_threshold', execution.contact.id, String(newScore), depth + 1);
        },
      }).catch(() => {});
    }

    if (stageChangedTo) {
      const { trackLeadEvent } = await import('../leads/tracking.service.js');
      await trackLeadEvent({
        contactId: execution.contact.id,
        eventType: 'stage_changed',
        title: `Funil moveu etapa no Kanban para ${stageChangedTo}`,
        origin: 'funnel_action',
        metadata: { funnelId: execution.funnelId, toStage: stageChangedTo },
      }).catch(() => {});
      await triggerFunnelsByEvent('stage_changed', execution.contact.id, stageChangedTo, depth + 1).catch(() => {});
    }

    for (const addedTag of newlyAddedTags) {
      await triggerFunnelsByEvent('tag_added', execution.contact.id, addedTag, depth + 1).catch(() => {});
    }

    if (shouldPauseBot) {
      await prisma.funnelExecution.update({
        where: { id: execution.id },
        data: { status: 'paused' },
      });
      await cancelFunnelExecutionJobs(execution.id);
      return;
    }
  } else if (currentNode.type === 'webhook') {
    const url = String(currentNode.data.webhookUrl || '').trim();
    if (url) {
      try {
        const { assertSafeExternalUrl } = await import('../../lib/url-safety.js');
        await assertSafeExternalUrl(url, { allowHttp: false });
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        const authHeader = String(currentNode.data.authHeader || '').trim();
        if (authHeader) {
          headers.Authorization = authHeader;
        }
        await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            eventName: String(currentNode.data.webhookEvent || currentNode.data.label || 'funnel_webhook'),
            funnelId: execution.funnelId,
            funnelName: execution.funnel.name,
            executionId: execution.id,
            nodeId: currentNode.id,
            nodeLabel: currentNode.data.label || undefined,
            lastReply: ctx.lastReply ?? custom.lastReplyText ?? undefined,
            lastClickedLink: custom.lastClickedLink ?? undefined,
            lastClickedAt: custom.lastClickedAt ?? undefined,
            clickedLinks: Array.isArray(custom.clickedLinks) ? custom.clickedLinks.slice(0, 15) : [],
            surveyCompleted: Boolean(
              (Array.isArray(custom.surveyResponses)
                ? custom.surveyResponses.length > 0
                : Boolean(custom.surveyResponses)) || custom.surveyCompletedAt,
            ),
            contact: {
              id: execution.contact.id,
              phone: execution.contact.phone,
              name: execution.contact.name,
              email: execution.contact.email,
              ltvCents: execution.contact.ltvCents,
              leadScore: execution.contact.leadScore,
              utmSource: execution.contact.utmSource,
              tags: execution.contact.tags,
              customFields: execution.contact.customFields,
              metadata: execution.contact.metadata,
            },
            purchase: {
              plataforma: templateVars.plataforma,
              produto: templateVars.produto,
              valor: templateVars.valor,
              status: templateVars.status_pagamento,
              codigo_pedido: templateVars.codigo_pedido,
              metodo_pagamento: templateVars.metodo_pagamento,
            },
          }),
          redirect: 'error',
          signal: AbortSignal.timeout(10000),
        });
      } catch {
        // Blocked unsafe URL or network timeout — fail silently without crashing funnel
      }
    }
  } else if (currentNode.type === 'subfunnel') {
    const targetFunnelId = String(currentNode.data.targetFunnelId || '').trim();
    const depth = Number(ctx.subfunnelDepth || 0);
    await prisma.funnelExecution.update({
      where: { id: execution.id },
      data: { status: 'completed' },
    });
    if (targetFunnelId && depth < 5) {
      const targetFunnel = await prisma.funnel.findFirst({
        where: {
          id: targetFunnelId,
          ...(execution.funnel.projectId ? { projectId: execution.funnel.projectId } : {}),
        },
        select: { id: true },
      });
      if (targetFunnel) {
        await startFunnelExecution(
          targetFunnel.id,
          execution.contactId,
          ctx.instanceId ? String(ctx.instanceId) : undefined,
          depth + 1,
        );
      }
    }
    return;
  } else if (currentNode.type === 'group_action') {
    const campaignId = String(currentNode.data.campaignId || '').trim();
    const campaign = campaignId
      ? await prisma.campaign.findFirst({
          where: {
            id: campaignId,
            ...(execution.funnel.projectId ? { projectId: execution.funnel.projectId } : {}),
          },
          include: { instance: true, groups: { orderBy: { sortOrder: 'asc' } } },
        })
      : await prisma.campaign.findFirst({
          where: {
            status: 'active',
            ...(execution.funnel.projectId ? { projectId: execution.funnel.projectId } : {}),
          },
          include: { instance: true, groups: { orderBy: { sortOrder: 'asc' } } },
          orderBy: { createdAt: 'desc' },
        });

    if (campaign && campaign.instance && campaign.groups.length > 0) {
      const { resolveExecutionInstance } = await import('../campaigns/auto-provision.service.js');
      const { instance: execInstance } = await resolveExecutionInstance({
        instance: campaign.instance,
        autoProvisionConfig: campaign.autoProvisionConfig,
      });
      const provider = getProvider(execInstance.provider);
      const groupAction = String(currentNode.data.groupAction || 'send_message');
      const { renderMessageTemplate } = await import('../../lib/text-utils.js');
      const text = renderMessageTemplate(String(currentNode.data.text || ''), templateVars);
      const mediaUrl = String(currentNode.data.fileUrl || '').trim();
      const rawMediaType = String(currentNode.data.mediaType || 'image');
      // MUST-18: every audio is always sent as a native voice note (ptt)
      const mediaType = (rawMediaType === 'audio' ? 'ptt' : rawMediaType) as
        | 'image'
        | 'video'
        | 'ptt'
        | 'document';

      for (const group of campaign.groups) {
        if (groupAction === 'open_group' || groupAction === 'close_group') {
          const close = groupAction === 'close_group';
          await provider.setGroupAnnounce(execInstance.apiToken, group.groupJid, close).catch(() => {});
          await prisma.whatsappGroup.update({ where: { id: group.id }, data: { isClosed: close } });
        } else if (groupAction === 'remove_lead') {
          await provider
            .removeGroupParticipant(execInstance.apiToken, group.groupJid, execution.contact.phone)
            .catch(() => {});
        } else if (mediaUrl) {
          const { resolveMediaForProvider } = await import('../../lib/media-resolver.js');
          const resolved = await resolveMediaForProvider(mediaUrl);
          // Uses official Evolution API v2 mentionsEveryOne: true via provider (never sends raw mentions: 'all')
          await provider
            .sendMedia(execInstance.apiToken, {
              to: group.groupJid,
              type: mediaType,
              fileUrl: resolved.source,
              mimeType: resolved.mimeType,
              docName: resolved.fileName,
              caption: text || undefined,
              mentions: currentNode.data.mentionAll ? 'all' : undefined,
            })
            .catch(() => {});
        } else if (text) {
          // Uses official Evolution API v2 mentionsEveryOne: true via provider (never sends raw mentions: 'all')
          await provider
            .sendText(execInstance.apiToken, {
              to: group.groupJid,
              text,
              mentions: currentNode.data.mentionAll ? 'all' : undefined,
            })
            .catch(() => {});
        }
        await new Promise((r) => setTimeout(r, 1500));
      }
    }
  }

  const condMatch =
    currentNode.type === 'condition'
      ? evaluateConditionNode(currentNode, execution.contact, ctx, incomingReply)
      : undefined;
  const nextNodeId = resolveNextNodeId(currentNode, edges, incomingReply, undefined, condMatch);
  if (!nextNodeId) {
    await completeFunnelExecution(execution);
    return;
  }

  const updated = await prisma.funnelExecution.updateMany({
    where: { id: execution.id, status: { notIn: ['canceled', 'paused', 'completed'] } },
    data: { status: 'running', currentNodeId: nextNodeId },
  });

  if (updated.count > 0) {
    await funnelQueue.add('step-funnel', { executionId: execution.id }, { delay: 1000 });
  }
}
