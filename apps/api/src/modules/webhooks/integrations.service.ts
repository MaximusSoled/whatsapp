import crypto from 'node:crypto';
import { redis } from '../../lib/redis.js';
import {
  PAYMENT_PLATFORMS,
  resolvePlatformId,
  type CheckoutEventType,
  type PaymentPlatformId,
  type PaymentPlatformMeta,
} from './checkout-platforms.js';

export interface StoredIntegrationConfig {
  enabled: boolean;
  secret?: string;
  eventsCount: number;
  lastEventAt?: string;
  lastEventType?: CheckoutEventType;
  updatedAt?: string;
}

export type IntegrationLogStatus = 'processed' | 'duplicate' | 'ignored' | 'unauthorized';

export interface WebhookLogEntry {
  id: string;
  provider: PaymentPlatformId;
  providerLabel: string;
  eventType: CheckoutEventType;
  status: IntegrationLogStatus;
  phone?: string;
  contactId?: string;
  contactName?: string;
  productName?: string;
  amountCents?: number;
  amountFormatted?: string;
  transactionId?: string;
  funnelsTriggered: number;
  isSimulation?: boolean;
  reason?: string;
  createdAt: string;
}

export interface IntegrationView extends PaymentPlatformMeta {
  enabled: boolean;
  hasSecret: boolean;
  secretHint?: string;
  webhookUrl: string;
  eventsCount: number;
  lastEventAt?: string;
  lastEventType?: CheckoutEventType;
  connected: boolean;
  updatedAt?: string;
}

export interface IntegrationStorage {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<unknown>;
  setNxEx?(key: string, value: string, ttlSeconds: number): Promise<boolean>;
}

const CONFIG_REDIS_KEY = 'zaplaunch:integrations:config:v1';
const LOGS_REDIS_KEY = 'zaplaunch:integrations:logs:v1';
const TX_PREFIX = 'zaplaunch:checkout:tx:';
const TX_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days
const MAX_LOGS = 60;

const defaultStorage: IntegrationStorage = {
  get: (key) => redis.get(key),
  set: (key, value) => redis.set(key, value),
  setNxEx: async (key, value, ttlSeconds) => {
    const res = await redis.set(key, value, 'EX', ttlSeconds, 'NX');
    return res === 'OK';
  },
};

function maskSecret(secret?: string): string | undefined {
  if (!secret || !secret.trim()) return undefined;
  const trimmed = secret.trim();
  if (trimmed.length <= 4) return '••••';
  return `•••${trimmed.slice(-4)}`;
}

export async function getIntegrationRawConfig(
  storage: IntegrationStorage = defaultStorage,
): Promise<Partial<Record<PaymentPlatformId, StoredIntegrationConfig>>> {
  try {
    const raw = await storage.get(CONFIG_REDIS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Partial<Record<PaymentPlatformId, StoredIntegrationConfig>>;
    }
  } catch {
    // ignore malformed or unavailable cache
  }
  return {};
}

async function saveIntegrationRawConfig(
  config: Partial<Record<PaymentPlatformId, StoredIntegrationConfig>>,
  storage: IntegrationStorage = defaultStorage,
): Promise<void> {
  await storage.set(CONFIG_REDIS_KEY, JSON.stringify(config)).catch(() => {});
}

export async function getIntegrationConfig(
  provider: string,
  storage: IntegrationStorage = defaultStorage,
): Promise<StoredIntegrationConfig> {
  const id = resolvePlatformId(provider);
  const all = await getIntegrationRawConfig(storage);
  return (
    all[id] || {
      enabled: true,
      eventsCount: 0,
    }
  );
}

export async function getIntegrationSecret(
  provider: string,
  storage: IntegrationStorage = defaultStorage,
): Promise<string | null> {
  const cfg = await getIntegrationConfig(provider, storage);
  return cfg.secret?.trim() || null;
}

export async function listIntegrations(
  apiBaseUrl: string,
  storage: IntegrationStorage = defaultStorage,
  projectId?: string | null,
): Promise<{
  platforms: IntegrationView[];
  summary: { connectedCount: number; totalEvents: number; lastEventAt: string | null };
}> {
  const cleanBase = apiBaseUrl.replace(/\/+$/, '');
  const cleanProjectId = typeof projectId === 'string' && projectId.trim() ? projectId.trim() : null;
  const querySuffix = cleanProjectId ? `?projectId=${encodeURIComponent(cleanProjectId)}` : '';
  const rawConfig = await getIntegrationRawConfig(storage);

  let connectedCount = 0;
  let totalEvents = 0;
  let lastEventAt: string | null = null;

  const platforms: IntegrationView[] = PAYMENT_PLATFORMS.map((meta) => {
    const cfg = rawConfig[meta.id] || { enabled: true, eventsCount: 0 };
    const hasSecret = Boolean(cfg.secret && cfg.secret.trim());
    const eventsCount = Number(cfg.eventsCount || 0);
    const connected = eventsCount > 0 || hasSecret;

    if (connected) connectedCount += 1;
    totalEvents += eventsCount;
    if (cfg.lastEventAt && (!lastEventAt || cfg.lastEventAt > lastEventAt)) {
      lastEventAt = cfg.lastEventAt;
    }

    return {
      ...meta,
      enabled: cfg.enabled !== false,
      hasSecret,
      secretHint: maskSecret(cfg.secret),
      webhookUrl: `${cleanBase}/api/webhooks/checkout/${meta.id}${querySuffix}`,
      eventsCount,
      lastEventAt: cfg.lastEventAt,
      lastEventType: cfg.lastEventType,
      connected,
      updatedAt: cfg.updatedAt,
    };
  });

  return {
    platforms,
    summary: { connectedCount, totalEvents, lastEventAt },
  };
}

export async function updateIntegrationConfig(
  provider: string,
  patch: { enabled?: boolean; secret?: string },
  storage: IntegrationStorage = defaultStorage,
): Promise<StoredIntegrationConfig> {
  const id = resolvePlatformId(provider);
  const all = await getIntegrationRawConfig(storage);
  const current: StoredIntegrationConfig = all[id] || {
    enabled: true,
    eventsCount: 0,
  };

  const next: StoredIntegrationConfig = {
    ...current,
    ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
    updatedAt: new Date().toISOString(),
  };

  if (patch.secret !== undefined) {
    const trimmed = patch.secret.trim();
    if (trimmed === '') {
      delete next.secret;
    } else {
      next.secret = trimmed;
    }
  }

  all[id] = next;
  await saveIntegrationRawConfig(all, storage);
  return next;
}

export async function recordIntegrationEvent(
  entry: Omit<WebhookLogEntry, 'id' | 'provider' | 'providerLabel' | 'createdAt'> & {
    provider: string;
  },
  storage: IntegrationStorage = defaultStorage,
): Promise<WebhookLogEntry> {
  const providerId = resolvePlatformId(entry.provider);
  const meta = PAYMENT_PLATFORMS.find((p) => p.id === providerId) || PAYMENT_PLATFORMS[PAYMENT_PLATFORMS.length - 1];
  const nowIso = new Date().toISOString();

  const logEntry: WebhookLogEntry = {
    id: crypto.randomUUID(),
    provider: providerId,
    providerLabel: meta.name,
    eventType: entry.eventType,
    status: entry.status,
    phone: entry.phone,
    contactId: entry.contactId,
    contactName: entry.contactName,
    productName: entry.productName,
    amountCents: entry.amountCents,
    amountFormatted: entry.amountFormatted,
    transactionId: entry.transactionId,
    funnelsTriggered: entry.funnelsTriggered,
    isSimulation: entry.isSimulation,
    reason: entry.reason,
    createdAt: nowIso,
  };

  // Update per-platform counters when event reached processing
  if (entry.status === 'processed' || entry.status === 'duplicate') {
    const all = await getIntegrationRawConfig(storage);
    const current: StoredIntegrationConfig = all[providerId] || {
      enabled: true,
      eventsCount: 0,
    };
    all[providerId] = {
      ...current,
      eventsCount: Number(current.eventsCount || 0) + 1,
      lastEventAt: nowIso,
      lastEventType: entry.eventType,
    };
    await saveIntegrationRawConfig(all, storage);
  }

  let logs: WebhookLogEntry[] = [];
  try {
    const rawLogs = await storage.get(LOGS_REDIS_KEY);
    if (rawLogs) {
      const parsed = JSON.parse(rawLogs);
      if (Array.isArray(parsed)) logs = parsed as WebhookLogEntry[];
    }
  } catch {
    logs = [];
  }

  logs.unshift(logEntry);
  if (logs.length > MAX_LOGS) {
    logs = logs.slice(0, MAX_LOGS);
  }

  await storage.set(LOGS_REDIS_KEY, JSON.stringify(logs)).catch(() => {});
  return logEntry;
}

export async function listWebhookLogs(
  provider?: string,
  limit = 50,
  storage: IntegrationStorage = defaultStorage,
): Promise<WebhookLogEntry[]> {
  let logs: WebhookLogEntry[] = [];
  try {
    const rawLogs = await storage.get(LOGS_REDIS_KEY);
    if (rawLogs) {
      const parsed = JSON.parse(rawLogs);
      if (Array.isArray(parsed)) logs = parsed as WebhookLogEntry[];
    }
  } catch {
    return [];
  }

  const cleanLimit = Math.max(1, Math.min(limit, MAX_LOGS));
  const filtered = provider
    ? logs.filter((item) => item.provider === resolvePlatformId(provider))
    : logs;

  return filtered.slice(0, cleanLimit);
}

/**
 * Claims a transaction idempotency key for 30 days.
 * Returns true on first sight, false on duplicate retry.
 */
export async function claimTransactionKey(
  key: string,
  storage: IntegrationStorage = defaultStorage,
): Promise<boolean> {
  const cleanKey = `${TX_PREFIX}${key.trim().toLowerCase().slice(0, 180)}`;
  try {
    if (storage.setNxEx) {
      return await storage.setNxEx(cleanKey, '1', TX_TTL_SECONDS);
    }
    const existing = await storage.get(cleanKey);
    if (existing) return false;
    await storage.set(cleanKey, '1');
    return true;
  } catch {
    // Allow fallback check against Contact.metadata.purchases when Redis is unreachable
    return true;
  }
}
