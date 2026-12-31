export type ScheduleBlockMessageType =
  | 'text'
  | 'image'
  | 'video'
  | 'audio'
  | 'ptt'
  | 'document'
  | 'poll';

export interface ScheduleBlock {
  type: ScheduleBlockMessageType;
  text?: string;
  fileUrl?: string;
  fileName?: string;
  choices?: string[];
  mentionAll?: boolean;
  delaySec?: number;
}

export interface NormalizedScheduleBlock {
  type: ScheduleBlockMessageType;
  text: string;
  fileUrl: string;
  fileName?: string;
  choices: string[];
  mentionAll: boolean;
  delaySec: number;
}

const ALLOWED_BLOCK_TYPES = new Set<ScheduleBlockMessageType>([
  'text',
  'image',
  'video',
  'audio',
  'ptt',
  'document',
  'poll',
]);

/**
 * Checks whether a scheduled action has passed its optional `expiresAt` cutoff.
 * Malformed values are safely ignored (returns false) so legacy rows never crash.
 */
export function isScheduleExpired(expiresAt: unknown, nowMs = Date.now()): boolean {
  if (typeof expiresAt !== 'string' || !expiresAt.trim()) return false;
  const parsed = Date.parse(expiresAt);
  if (!Number.isFinite(parsed)) return false;
  return nowMs > parsed;
}

export function clampBlockDelaySec(raw: unknown): number {
  const n = typeof raw === 'number' && Number.isFinite(raw) ? Math.round(raw) : 2;
  return Math.max(1, Math.min(15, n));
}

export function normalizeAudioToPtt(type: ScheduleBlockMessageType): ScheduleBlockMessageType {
  return type === 'audio' ? 'ptt' : type;
}

/**
 * Returns true only for external http(s) URLs that should be rewritten through `/l/:code`.
 * Explicitly skips internal `/l/`, `/g/`, `/p/`, WhatsApp invite links, and non-http schemes
 * to prevent double-shortening or breaking group/survey invites.
 */
export function shouldRewriteUrlForTracking(rawUrl: string, ownBaseUrl?: string): boolean {
  const clean = String(rawUrl || '').trim();
  if (!clean) return false;
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (!host || host === 'localhost' || host === '127.0.0.1' || host === '::1') return false;
    if (host === 'chat.whatsapp.com' || host === 'wa.me' || host.endsWith('.wa.me')) return false;
    if (host === 'api.whatsapp.com' && parsed.pathname.toLowerCase().startsWith('/send')) return false;
    const path = parsed.pathname.toLowerCase();
    if (ownBaseUrl) {
      try {
        const ownHost = new URL(ownBaseUrl).hostname.toLowerCase();
        if (host === ownHost && (path.startsWith('/l/') || path.startsWith('/g/') || path.startsWith('/p/'))) {
          return false;
        }
      } catch {
        // ignore invalid ownBaseUrl
      }
    }
    if (path.startsWith('/l/') || path.startsWith('/api/track-link')) return false;
    return true;
  } catch {
    return false;
  }
}

export function extractTrackableUrls(text: string, ownBaseUrl?: string): string[] {
  if (!text) return [];
  const matches = text.match(/https?:\/\/[^\s<>"')\]]+/gi) || [];
  const unique = new Set<string>();
  for (const raw of matches) {
    const cleaned = raw.replace(/[.,;:!?]+$/, '');
    if (shouldRewriteUrlForTracking(cleaned, ownBaseUrl)) {
      unique.add(cleaned);
    }
  }
  return Array.from(unique);
}

/**
 * Normalizes `payload.blocks[]` when present, or falls back cleanly to the legacy
 * single-message fields (`messageType`, `text`, `fileUrl`, `fileName`, `choices`, `mentionAll`).
 * Always coerces `audio` -> `ptt` so every audio leaves as a native voice note (MUST-18).
 */
export function normalizeScheduleBlocks(payload: Record<string, unknown>): NormalizedScheduleBlock[] {
  const rawBlocks = payload.blocks;
  if (Array.isArray(rawBlocks) && rawBlocks.length > 0) {
    const out: NormalizedScheduleBlock[] = [];
    for (const item of rawBlocks.slice(0, 8)) {
      if (!item || typeof item !== 'object') continue;
      const b = item as Record<string, unknown>;
      const rawType = String(b.type || 'text') as ScheduleBlockMessageType;
      const type: ScheduleBlockMessageType = normalizeAudioToPtt(
        ALLOWED_BLOCK_TYPES.has(rawType) ? rawType : 'text',
      );
      const choices = Array.isArray(b.choices)
        ? b.choices.map((c) => String(c || '').trim()).filter(Boolean).slice(0, 12)
        : [];
      out.push({
        type,
        text: typeof b.text === 'string' ? b.text : '',
        fileUrl: typeof b.fileUrl === 'string' ? b.fileUrl.trim() : '',
        fileName: typeof b.fileName === 'string' && b.fileName.trim() ? b.fileName.trim() : undefined,
        choices,
        mentionAll: Boolean(b.mentionAll ?? payload.mentionAll),
        delaySec: clampBlockDelaySec(b.delaySec),
      });
    }
    if (out.length > 0) return out;
  }

  const rawLegacyType = String(payload.messageType || 'text');
  const legacyType: ScheduleBlockMessageType = normalizeAudioToPtt(
    rawLegacyType === 'menu'
      ? 'poll'
      : ALLOWED_BLOCK_TYPES.has(rawLegacyType as ScheduleBlockMessageType)
        ? (rawLegacyType as ScheduleBlockMessageType)
        : 'text',
  );
  const legacyChoices = Array.isArray(payload.choices)
    ? payload.choices.map((c) => String(c || '').trim()).filter(Boolean).slice(0, 12)
    : [];

  return [
    {
      type: legacyType,
      text: typeof payload.text === 'string' ? payload.text : '',
      fileUrl: typeof payload.fileUrl === 'string' ? payload.fileUrl.trim() : '',
      fileName:
        typeof payload.fileName === 'string' && payload.fileName.trim()
          ? payload.fileName.trim()
          : undefined,
      choices: legacyChoices,
      mentionAll: Boolean(payload.mentionAll),
      delaySec: 2,
    },
  ];
}

/**
 * Computes compact `[pending, delivered, failed]` counts for a schedule item,
 * matching the SellFlux traffic-light pattern while respecting ZapLaunch statuses.
 */
export function getScheduleTrafficCounts(params: {
  status: string;
  targetGroupCount: number;
  executionReport?: { delivered?: number; failed?: number } | null;
}): { pending: number; delivered: number; failed: number } {
  const { status, targetGroupCount, executionReport } = params;
  const safeTarget = Math.max(0, Math.floor(targetGroupCount || 0));

  if (executionReport && (typeof executionReport.delivered === 'number' || typeof executionReport.failed === 'number')) {
    const delivered = Math.max(0, Math.floor(executionReport.delivered || 0));
    const failed = Math.max(0, Math.floor(executionReport.failed || 0));
    const pending = status === 'pending' || status === 'processing' ? safeTarget : 0;
    return { pending, delivered, failed };
  }

  if (status === 'pending' || status === 'processing') {
    return { pending: safeTarget, delivered: 0, failed: 0 };
  }
  if (status === 'failed') {
    return { pending: 0, delivered: 0, failed: Math.max(0, safeTarget) };
  }
  if (status === 'done') {
    return { pending: 0, delivered: safeTarget, failed: 0 };
  }
  return { pending: 0, delivered: 0, failed: 0 };
}

export type ScheduleTargetFilter = 'inherit' | 'only_open' | 'only_first' | 'paused';

export function isScheduleHeldByCanvasOrPause(payload: Record<string, unknown>): boolean {
  return payload.disconnected === true || payload.targetFilter === 'paused';
}

/**
 * Deterministically filters target groups for a scheduled action.
 * Respects one-time `retryGroupIds`, `targetGroupIds`, and `targetFilter` (`inherit`, `only_open`, `only_first`, `paused`).
 * `only_first` sorts by `sortOrder` ascending so `#01` is always chosen deterministically.
 */
export function resolveTargetGroupsByFilter<
  T extends { id: string; isClosed?: boolean; sortOrder?: number },
>(params: {
  groups: T[];
  targetGroupIds?: string[] | null;
  retryGroupIds?: string[] | null;
  targetFilter?: unknown;
}): T[] {
  const { groups, targetGroupIds, retryGroupIds, targetFilter } = params;
  const sorted = [...groups].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));

  if (Array.isArray(retryGroupIds) && retryGroupIds.length > 0) {
    const retrySet = new Set(retryGroupIds.map(String).filter(Boolean));
    return sorted.filter((g) => retrySet.has(g.id));
  }

  const filter: ScheduleTargetFilter =
    targetFilter === 'only_open' ||
    targetFilter === 'only_first' ||
    targetFilter === 'paused' ||
    targetFilter === 'inherit'
      ? targetFilter
      : 'inherit';

  if (filter === 'paused') return [];

  const base =
    Array.isArray(targetGroupIds) && targetGroupIds.length > 0
      ? (() => {
          const idSet = new Set(targetGroupIds.map(String).filter(Boolean));
          return sorted.filter((g) => idSet.has(g.id));
        })()
      : sorted;

  if (filter === 'only_open') return base.filter((g) => !g.isClosed);
  if (filter === 'only_first') return base.length > 0 ? [base[0]] : [];
  return base;
}

/**
 * Computes the next recurrence timestamp evaluating day-of-week strictly in BRT (`UTC-3`),
 * so late-evening Brazil launches (`21h+ BRT`) never roll over to the wrong weekday.
 */
export function computeNextRecurrenceDate(
  currentDate: Date,
  recurrenceRule: string | null | undefined,
  weekdays?: unknown,
): Date | null {
  if (recurrenceRule !== 'daily' && recurrenceRule !== 'weekdays' && recurrenceRule !== 'weekly') {
    return null;
  }

  const getBrtDay = (d: Date) => new Date(d.getTime() - 3 * 60 * 60 * 1000).getUTCDay();
  const validWeekdays = Array.isArray(weekdays)
    ? Array.from(
        new Set(
          weekdays
            .map((n) => Number(n))
            .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6),
        ),
      )
    : [];

  const nextDate = new Date(currentDate.getTime());

  if (validWeekdays.length > 0 && validWeekdays.length < 7) {
    const allowed = new Set(validWeekdays);
    for (let step = 1; step <= 14; step += 1) {
      nextDate.setUTCDate(nextDate.getUTCDate() + 1);
      if (allowed.has(getBrtDay(nextDate))) return nextDate;
    }
    return nextDate;
  }

  if (recurrenceRule === 'weekly') {
    nextDate.setUTCDate(nextDate.getUTCDate() + 7);
    return nextDate;
  }

  nextDate.setUTCDate(nextDate.getUTCDate() + 1);
  if (recurrenceRule === 'weekdays') {
    while (getBrtDay(nextDate) === 0 || getBrtDay(nextDate) === 6) {
      nextDate.setUTCDate(nextDate.getUTCDate() + 1);
    }
  }
  return nextDate;
}

/**
 * Returns true if setting `nodeId.relativeToId = candidateParentId` would create a cycle.
 */
export function wouldCreateRelativeCycle(
  nodeId: string,
  candidateParentId: string,
  parentMap: Map<string, string>,
): boolean {
  if (!nodeId || !candidateParentId) return false;
  if (nodeId === candidateParentId) return true;
  const visited = new Set<string>([nodeId]);
  let cur: string | undefined = candidateParentId;
  while (cur) {
    if (visited.has(cur)) return true;
    visited.add(cur);
    cur = parentMap.get(cur);
  }
  return false;
}

/**
 * Computes which scheduled action IDs are disconnected from the `campaign` origin node
 * given ordered action IDs (same grouping logic as the canvas default chain),
 * `removedDefaultEdges`, and `customEdges`.
 */
export function computeDisconnectedActionIds(params: {
  actions: Array<{ id: string; scheduledFor: Date; standaloneAction?: boolean; standaloneTimer?: boolean }>;
  removedDefaultEdges: string[];
  customEdges: Array<{ from: string; to: string }>;
}): Set<string> {
  const { actions, removedDefaultEdges, customEdges } = params;
  const removed = new Set(removedDefaultEdges);

  const sorted = [...actions].sort((a, b) => a.scheduledFor.getTime() - b.scheduledFor.getTime());
  const byDay = new Map<string, Array<{ id: string; scheduledFor: Date; standaloneAction?: boolean; standaloneTimer?: boolean }>>();
  for (const act of sorted) {
    if (act.standaloneAction || act.standaloneTimer) continue;
    const brt = new Date(act.scheduledFor.getTime() - 3 * 60 * 60 * 1000);
    const key = `${brt.getUTCFullYear()}-${String(brt.getUTCMonth() + 1).padStart(2, '0')}-${String(brt.getUTCDate()).padStart(2, '0')}`;
    const list = byDay.get(key) || [];
    list.push(act);
    byDay.set(key, list);
  }

  const adj = new Map<string, string[]>();
  const addEdge = (from: string, to: string) => {
    const list = adj.get(from) || [];
    list.push(to);
    adj.set(from, list);
  };

  for (const dayItems of byDay.values()) {
    const first = dayItems[0];
    if (first) {
      const edgeId = `def_camp__timer_${first.id}`;
      if (!removed.has(edgeId)) addEdge('campaign', `timer_${first.id}`);
    }
    dayItems.forEach((item, idx) => {
      const pairId = `def_timer_${item.id}__action_${item.id}`;
      if (!removed.has(pairId)) addEdge(`timer_${item.id}`, `action_${item.id}`);
      const next = dayItems[idx + 1];
      if (next) {
        const chainId = `def_action_${item.id}__timer_${next.id}`;
        if (!removed.has(chainId)) addEdge(`action_${item.id}`, `timer_${next.id}`);
      }
    });
  }

  for (const ce of customEdges) {
    addEdge(ce.from, ce.to);
  }

  const reachable = new Set<string>(['campaign']);
  const stack = ['campaign'];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    for (const next of adj.get(cur) || []) {
      if (!reachable.has(next)) {
        reachable.add(next);
        stack.push(next);
      }
    }
  }

  const disconnected = new Set<string>();
  for (const act of actions) {
    if (!reachable.has(`action_${act.id}`)) {
      disconnected.add(act.id);
    }
  }
  return disconnected;
}

/**
 * Guards BullMQ re-enqueueing triggered by canvas-state reconnects (NO-07/NO-09):
 * never auto-fires disconnected, paused, expired, or already-past schedules with delay: 0.
 */
export function shouldEnqueueOnCanvasSync(params: {
  shouldDisconnect: boolean;
  targetFilter?: unknown;
  expiresAt?: unknown;
  scheduledFor: Date;
  now?: number;
}): boolean {
  const { shouldDisconnect, targetFilter, expiresAt, scheduledFor, now = Date.now() } = params;
  if (shouldDisconnect) return false;
  if (targetFilter === 'paused') return false;
  if (isScheduleExpired(expiresAt, now)) return false;
  if (scheduledFor.getTime() <= now) return false;
  return true;
}

/**
 * Walks forward through canvas `customEdges` (cycle-safe) from a `timer_<id>` node
 * and returns IDs of downstream `pending` `standaloneAction` schedules only (NO-09).
 * Never mutates legacy, done, or failed actions.
 */
export function collectDownstreamStandaloneActionIds(params: {
  sourceNodeId: string;
  customEdges: Array<{ from: string; to: string }>;
  actions: Array<{ id: string; status: string; standaloneAction: boolean }>;
}): string[] {
  const { sourceNodeId, customEdges, actions } = params;
  const byId = new Map(actions.map((a) => [a.id, a]));
  const adj = new Map<string, string[]>();
  for (const e of customEdges) {
    if (!e || typeof e.from !== 'string' || typeof e.to !== 'string') continue;
    const list = adj.get(e.from) || [];
    list.push(e.to);
    adj.set(e.from, list);
  }

  const visited = new Set<string>([sourceNodeId]);
  const queue = [sourceNodeId];
  const result: string[] = [];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const next of adj.get(cur) || []) {
      if (visited.has(next)) continue;
      visited.add(next);
      if (next.startsWith('action_')) {
        const act = byId.get(next.slice(7));
        if (act && act.status === 'pending' && act.standaloneAction) {
          result.push(act.id);
          queue.push(next);
        }
      }
    }
  }

  return result;
}

