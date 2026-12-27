import crypto from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';

export interface TrackedLinkPayload {
  /** Destination URL (http/https only) */
  u: string;
  /** Contact ID in CRM (optional for preview/testing) */
  c?: string;
  /** Human-readable link label (e.g. "form-diagnostico", "pagina-oferta") */
  l?: string;
  /** Funnel ID that generated this link */
  f?: string;
  /** FunnelExecution ID that generated this link */
  e?: string;
}

export interface PixStepInput {
  pixKey?: string;
  pixKeyType?: string;
  pixName?: string;
  pixAmount?: string;
  text?: string;
}

const PIX_KEY_TYPE_LABELS: Record<string, string> = {
  cpf: 'CPF',
  cnpj: 'CNPJ',
  email: 'E-mail',
  phone: 'Telefone / Celular',
  random: 'Chave Aleatória',
  copia_cola: 'PIX Copia e Cola',
};

function deriveLinkTrackerKey(secret?: string): Buffer {
  const base =
    secret ||
    process.env.JWT_SECRET ||
    'dev_secret_only_for_local_development_never_prod';
  return crypto.createHmac('sha256', base).update('link-tracker-v1').digest();
}

export function isSafeRedirectDestination(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (!host || host === 'localhost' || host === '127.0.0.1' || host === '::1') return false;
    return true;
  } catch {
    return false;
  }
}

export function getTrackedLinkBaseUrl(): string {
  const raw = (process.env.WEB_URL || process.env.APP_PUBLIC_URL || 'https://zap.fluxohub.tech')
    .split(',')[0]
    .trim()
    .replace(/\/+$/, '');
  return raw || 'https://zap.fluxohub.tech';
}

export function signTrackedLinkUrl(
  payload: TrackedLinkPayload,
  opts?: { secret?: string; baseUrl?: string },
): string {
  const cleanUrl = payload.u.trim();
  if (!isSafeRedirectDestination(cleanUrl)) {
    return cleanUrl;
  }
  const normalized: TrackedLinkPayload = {
    u: cleanUrl,
    ...(payload.c ? { c: payload.c } : {}),
    ...(payload.l ? { l: payload.l.trim().slice(0, 80) } : {}),
    ...(payload.f ? { f: payload.f } : {}),
    ...(payload.e ? { e: payload.e } : {}),
  };
  const encoded = Buffer.from(JSON.stringify(normalized), 'utf8').toString('base64url');
  const key = deriveLinkTrackerKey(opts?.secret);
  const sig = crypto.createHmac('sha256', key).update(encoded).digest('base64url');
  const baseUrl = (opts?.baseUrl || getTrackedLinkBaseUrl()).replace(/\/+$/, '');
  return `${baseUrl}/api/track-link?t=${encodeURIComponent(encoded)}&s=${encodeURIComponent(sig)}`;
}

export function verifyTrackedLinkToken(
  token: string,
  signature: string,
  secret?: string,
): TrackedLinkPayload | null {
  if (!token || !signature || token.length > 4096 || signature.length > 128) {
    return null;
  }
  try {
    const key = deriveLinkTrackerKey(secret);
    const expected = crypto.createHmac('sha256', key).update(token).digest();
    const received = Buffer.from(signature, 'base64url');
    if (expected.length !== received.length) return null;
    if (!crypto.timingSafeEqual(expected, received)) return null;

    const parsed = JSON.parse(Buffer.from(token, 'base64url').toString('utf8')) as Partial<TrackedLinkPayload>;
    if (!parsed || typeof parsed.u !== 'string' || !isSafeRedirectDestination(parsed.u)) {
      return null;
    }
    return {
      u: parsed.u.trim(),
      c: typeof parsed.c === 'string' && parsed.c.trim() ? parsed.c.trim() : undefined,
      l: typeof parsed.l === 'string' && parsed.l.trim() ? parsed.l.trim().slice(0, 80) : undefined,
      f: typeof parsed.f === 'string' && parsed.f.trim() ? parsed.f.trim() : undefined,
      e: typeof parsed.e === 'string' && parsed.e.trim() ? parsed.e.trim() : undefined,
    };
  } catch {
    return null;
  }
}

const BASE62_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const SHORT_CODE_REGEX = /^[0-9A-Za-z_-]{4,24}$/;
const PREVIEW_BOT_REGEX =
  /whatsapp\/|facebookexternalhit|facebot|slackbot|telegrambot|twitterbot|discordbot|linkedinbot|meta-externalagent|^node(\/|\s|$)|undici/i;

export function generateShortCode(length = 7): string {
  let out = '';
  while (out.length < length) {
    const buf = crypto.randomBytes(length * 2);
    for (let i = 0; i < buf.length && out.length < length; i++) {
      // Rejection sampling (< 248 = 62 * 4) eliminates modulo bias
      if (buf[i] < 248) {
        out += BASE62_ALPHABET[buf[i] % 62];
      }
    }
  }
  return out;
}

export function isValidShortCode(code: string): boolean {
  return SHORT_CODE_REGEX.test(code.trim());
}

export function isLinkPreviewBot(userAgent?: string): boolean {
  if (!userAgent) return false;
  return PREVIEW_BOT_REGEX.test(userAgent);
}

/**
 * Creates a clean, permanent short tracked link (`/l/<7-char-base62>`) in PostgreSQL
 * so 365-day funnels send trustworthy URLs instead of long HMAC query strings.
 * Falls back gracefully to stateless `signTrackedLinkUrl` if the database write fails.
 */
export async function createShortTrackedLinkUrl(
  payload: TrackedLinkPayload,
  opts?: { baseUrl?: string; secret?: string; projectId?: string | null },
): Promise<string> {
  const cleanUrl = payload.u.trim();
  if (!isSafeRedirectDestination(cleanUrl)) {
    return cleanUrl;
  }
  const baseUrl = (opts?.baseUrl || getTrackedLinkBaseUrl()).replace(/\/+$/, '');
  const label = payload.l ? payload.l.trim().slice(0, 80) : null;

  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateShortCode(7);
    try {
      await prisma.shortLink.create({
        data: {
          code,
          projectId: opts?.projectId || null,
          url: cleanUrl,
          contactId: payload.c || null,
          label,
          funnelId: payload.f || null,
          executionId: payload.e || null,
        },
      });
      return `${baseUrl}/l/${code}`;
    } catch (err: unknown) {
      const prismaCode =
        err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';
      if (prismaCode === 'P2002') continue;
      break;
    }
  }

  return signTrackedLinkUrl(payload, opts);
}

/**
 * Formats a PIX key step into the high-converting 2-message Brazilian WhatsApp pattern:
 * 1) Context message (receiver, value, key type, tap-and-hold instruction)
 * 2) Isolated raw key / EMV copy-paste string so leads can copy with 1 tap on iOS/Android/Web.
 * Avoids broken QR-code `sendButtons(type:'pix')` payloads on Evolution API v2.3.x Baileys.
 */
export function formatPixMessages(
  item: PixStepInput,
  render: (template: string) => string,
): { header: string; copyKey: string } {
  const keyType = String(item.pixKeyType || 'random').trim().toLowerCase();
  const typeLabel = PIX_KEY_TYPE_LABELS[keyType] || 'PIX';
  const rawKey = render(String(item.pixKey || '{{pix_copia_cola}}')).trim();
  const receiver = render(String(item.pixName || '')).trim();
  const amount = render(String(item.pixAmount || '')).trim();
  const intro = render(String(item.text || '')).trim();

  const lines: string[] = [];
  lines.push(intro || '💠 *Dados para pagamento via PIX*');
  if (receiver) lines.push(`• *Recebedor:* ${receiver}`);
  if (amount) lines.push(`• *Valor:* ${amount}`);
  lines.push(`• *Tipo:* ${typeLabel}`);
  lines.push('\n👇 _Copie a chave na mensagem abaixo (toque e segure para copiar):_');

  return {
    header: lines.join('\n'),
    copyKey: rawKey,
  };
}

export interface ClickedLinkRecord {
  label: string;
  url: string;
  at: string;
  funnelId?: string;
}

export async function recordTrackedLinkClick(
  payload: TrackedLinkPayload,
  meta?: { userAgent?: string; ipAddress?: string },
): Promise<void> {
  if (!payload.c) return;
  const label = payload.l || payload.u;
  const now = new Date();

  const contact = await prisma.contact.findUnique({
    where: { id: payload.c },
    select: { id: true, customFields: true },
  });
  if (!contact) return;

  const custom =
    contact.customFields && typeof contact.customFields === 'object' && !Array.isArray(contact.customFields)
      ? ({ ...(contact.customFields as Record<string, unknown>) })
      : {};

  const existingClicks = Array.isArray(custom.clickedLinks)
    ? (custom.clickedLinks as ClickedLinkRecord[])
    : [];
  const nextClicks: ClickedLinkRecord[] = [
    {
      label,
      url: payload.u,
      at: now.toISOString(),
      ...(payload.f ? { funnelId: payload.f } : {}),
    },
    ...existingClicks,
  ].slice(0, 50);

  await prisma.contact.update({
    where: { id: contact.id },
    data: {
      customFields: {
        ...custom,
        clickedLinks: nextClicks,
        lastClickedLink: label,
        lastClickedUrl: payload.u,
        lastClickedAt: now.toISOString(),
      } as unknown as Prisma.InputJsonValue,
      lastEventAt: now,
    },
  });

  await prisma.leadEvent.create({
    data: {
      contactId: contact.id,
      eventType: 'link_click',
      title: `Clicou no link: ${label}`,
      source: 'funnel_link',
      url: payload.u,
      metadata: {
        linkLabel: label,
        ...(payload.f ? { funnelId: payload.f } : {}),
        ...(payload.e ? { executionId: payload.e } : {}),
        ...(meta?.userAgent ? { userAgent: meta.userAgent.slice(0, 200) } : {}),
      } as unknown as Prisma.InputJsonValue,
    },
  });

  const { triggerFunnelsByEvent } = await import('../funnels/funnel-engine.js');
  await triggerFunnelsByEvent('link_clicked', contact.id, label).catch(() => {});
}
