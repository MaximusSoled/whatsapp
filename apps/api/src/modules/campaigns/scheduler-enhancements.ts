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
 * Computes which scheduled action IDs have no connected path from any `timer_<id>` root node.
 * Every `timer_<id>` node (legacy paired schedule or `standaloneTimer`) is a natural time root —
 * there is no redundant `'campaign'` origin node in the canvas.
 * Legacy `'campaign'` entries in `removedDefaultEdges` / `customEdges` are safely ignored (`NO-09`).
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
    if (from === 'campaign' || to === 'campaign') return;
    const list = adj.get(from) || [];
    list.push(to);
    adj.set(from, list);
  };

  for (const dayItems of byDay.values()) {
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
    if (ce && typeof ce.from === 'string' && typeof ce.to === 'string') {
      addEdge(ce.from, ce.to);
    }
  }

  // Every timer node (legacy schedule timer or standaloneTimer) is a natural time root
  const reachable = new Set<string>();
  const stack: string[] = [];
  for (const act of actions) {
    if (!act.standaloneAction) {
      const timerNodeId = `timer_${act.id}`;
      reachable.add(timerNodeId);
      stack.push(timerNodeId);
    }
  }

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

export interface DuplicableScheduleInput<TActionType extends string = string> {
  id: string;
  actionType: TActionType;
  scheduledFor: Date;
  recurrenceRule: string | null;
  payload: Record<string, unknown>;
}

export interface DuplicatedScheduleOutput<TActionType extends string = string> {
  id: string;
  oldId: string;
  actionType: TActionType;
  scheduledFor: Date;
  recurrenceRule: string | null;
  payload: Record<string, unknown>;
  standaloneAction: boolean;
  standaloneTimer: boolean;
}

export interface PreparedDuplicatedFlow<TActionType extends string = string> {
  deltaMs: number;
  actions: Array<DuplicatedScheduleOutput<TActionType>>;
  canvasState: {
    positions: Record<string, { x: number; y: number }>;
    removedDefaultEdges: string[];
    customEdges: Array<{ id: string; from: string; to: string }>;
    notes: Array<{ id: string; x: number; y: number; text: string }>;
    updatedAt: string;
  } | null;
}

/**
 * Pure helper to clone a campaign's scheduled actions + visual canvasState into a new campaign:
 * - Shifts dates by exact BRT (`UTC-3`) calendar days so every node preserves its exact `HH:mm`;
 * - Strips old `executionReport`, `retryGroupIds`, and `targetGroupIds` (no cross-campaign group leakage);
 * - Remaps `oldId -> newId` in `payload.relativeToId`, `positions`, `customEdges`, and `removedDefaultEdges`;
 * - Strips legacy `'campaign'` node/wires cleanly;
 * - Forces `targetFilter: 'paused'` when `startPaused` is true (default safe mode, `NO-09`).
 */
export function prepareDuplicatedCampaignFlow<TActionType extends string = string>(params: {
  sourceActions: Array<DuplicableScheduleInput<TActionType>>;
  idMap: Map<string, string>;
  newStartDateBrt?: string | null;
  startPaused?: boolean;
  sourceCanvasState?: unknown;
  nowIso?: string;
}): PreparedDuplicatedFlow<TActionType> {
  const {
    sourceActions,
    idMap,
    newStartDateBrt,
    startPaused = true,
    sourceCanvasState,
    nowIso = new Date().toISOString(),
  } = params;

  let deltaMs = 0;
  if (
    typeof newStartDateBrt === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(newStartDateBrt.trim()) &&
    sourceActions.length > 0
  ) {
    const [yStr, mStr, dStr] = newStartDateBrt.trim().split('-');
    const dstMid = Date.UTC(Number(yStr), Number(mStr) - 1, Number(dStr));
    if (Number.isFinite(dstMid)) {
      let earliestMs = Number.POSITIVE_INFINITY;
      for (const a of sourceActions) {
        const ms = a.scheduledFor.getTime();
        if (Number.isFinite(ms) && ms < earliestMs) earliestMs = ms;
      }
      if (Number.isFinite(earliestMs)) {
        const brt = new Date(earliestMs - 3 * 60 * 60 * 1000);
        const srcMid = Date.UTC(brt.getUTCFullYear(), brt.getUTCMonth(), brt.getUTCDate());
        deltaMs = dstMid - srcMid;
      }
    }
  }

  const actions: Array<DuplicatedScheduleOutput<TActionType>> = [];
  for (const src of sourceActions) {
    const newId = idMap.get(src.id);
    if (!newId) continue;

    const nextPayload: Record<string, unknown> = { ...(src.payload || {}) };
    delete nextPayload.executionReport;
    delete nextPayload.retryGroupIds;
    delete nextPayload.targetGroupIds;

    if (typeof nextPayload.relativeToId === 'string') {
      const mappedRel = idMap.get(nextPayload.relativeToId);
      if (mappedRel) nextPayload.relativeToId = mappedRel;
      else delete nextPayload.relativeToId;
    }

    if (typeof nextPayload.expiresAt === 'string' && nextPayload.expiresAt.trim()) {
      const expMs = Date.parse(nextPayload.expiresAt);
      if (Number.isFinite(expMs)) {
        nextPayload.expiresAt = new Date(expMs + deltaMs).toISOString();
      }
    }

    const standaloneAction = nextPayload.standaloneAction === true;
    const standaloneTimer = nextPayload.standaloneTimer === true;

    if (startPaused || standaloneTimer || nextPayload.disconnected === true) {
      nextPayload.targetFilter = 'paused';
    }

    actions.push({
      id: newId,
      oldId: src.id,
      actionType: src.actionType,
      scheduledFor: new Date(src.scheduledFor.getTime() + deltaMs),
      recurrenceRule: src.recurrenceRule,
      payload: nextPayload,
      standaloneAction,
      standaloneTimer,
    });
  }

  const remapNodeToken = (token: string): string | null => {
    if (!token || token === 'campaign') return null;
    if (token.startsWith('timer_')) {
      const mapped = idMap.get(token.slice(6));
      return mapped ? `timer_${mapped}` : null;
    }
    if (token.startsWith('action_')) {
      const mapped = idMap.get(token.slice(7));
      return mapped ? `action_${mapped}` : null;
    }
    return null;
  };

  let canvasState: PreparedDuplicatedFlow['canvasState'] = null;
  if (sourceCanvasState && typeof sourceCanvasState === 'object' && !Array.isArray(sourceCanvasState)) {
    const raw = sourceCanvasState as Record<string, unknown>;
    const positions: Record<string, { x: number; y: number }> = {};
    if (raw.positions && typeof raw.positions === 'object' && !Array.isArray(raw.positions)) {
      for (const [key, val] of Object.entries(raw.positions as Record<string, unknown>)) {
        const mappedKey = remapNodeToken(key);
        if (!mappedKey || !val || typeof val !== 'object') continue;
        const p = val as { x?: unknown; y?: unknown };
        if (typeof p.x === 'number' && Number.isFinite(p.x) && typeof p.y === 'number' && Number.isFinite(p.y)) {
          positions[mappedKey] = { x: p.x, y: p.y };
        }
      }
    }

    const customEdges: Array<{ id: string; from: string; to: string }> = [];
    if (Array.isArray(raw.customEdges)) {
      raw.customEdges.forEach((entry, idx) => {
        if (!entry || typeof entry !== 'object') return;
        const e = entry as { from?: unknown; to?: unknown };
        if (typeof e.from !== 'string' || typeof e.to !== 'string') return;
        const from = remapNodeToken(e.from);
        const to = remapNodeToken(e.to);
        if (from && to && from !== to) {
          customEdges.push({ id: `ce_dup_${idx + 1}`, from, to });
        }
      });
    }

    const removedDefaultEdges: string[] = [];
    if (Array.isArray(raw.removedDefaultEdges)) {
      for (const entry of raw.removedDefaultEdges) {
        if (typeof entry !== 'string' || entry.startsWith('def_camp__')) continue;
        const match = entry.match(/^def_((?:timer|action)_.+)__((?:timer|action)_.+)$/);
        if (!match) continue;
        const left = remapNodeToken(match[1]);
        const right = remapNodeToken(match[2]);
        if (left && right) {
          removedDefaultEdges.push(`def_${left}__${right}`);
        }
      }
    }

    const notes: Array<{ id: string; x: number; y: number; text: string }> = [];
    if (Array.isArray(raw.notes)) {
      raw.notes.forEach((entry, idx) => {
        if (!entry || typeof entry !== 'object') return;
        const n = entry as { id?: unknown; x?: unknown; y?: unknown; text?: unknown };
        if (
          typeof n.x === 'number' &&
          Number.isFinite(n.x) &&
          typeof n.y === 'number' &&
          Number.isFinite(n.y) &&
          typeof n.text === 'string'
        ) {
          notes.push({
            id: typeof n.id === 'string' && n.id ? n.id : `note_${idx + 1}`,
            x: n.x,
            y: n.y,
            text: n.text.slice(0, 2000),
          });
        }
      });
    }

    canvasState = {
      positions,
      removedDefaultEdges,
      customEdges,
      notes,
      updatedAt: nowIso,
    };
  }

  return { deltaMs, actions, canvasState };
}


