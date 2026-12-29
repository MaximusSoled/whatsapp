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
