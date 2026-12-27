import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { isHttpsOrigin } from '../../lib/env.js';
import { isTrustedRedirectTarget } from '../../lib/url-safety.js';
import { getAllowedRedirectUrls, resolveRedirectTarget } from './redirector.service.js';
import {
  isLinkPreviewBot,
  isSafeRedirectDestination,
  isValidShortCode,
  recordTrackedLinkClick,
  verifyTrackedLinkToken,
} from './link-tracker.js';
import { prisma } from '../../lib/prisma.js';
import { extractTrackingParams, trackLeadEvent } from '../leads/tracking.service.js';

const SAFE_SID_REGEX = /^[a-zA-Z0-9_-]{8,64}$/;

const INVALID_LINK_HTML =
  '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Link inválido</title></head><body style="font-family:sans-serif;background:#09090b;color:#e4e4e7;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center;"><div><h2 style="font-size:16px;margin:0 0 6px;">Link inválido ou expirado</h2><p style="font-size:13px;color:#71717a;margin:0;">Verifique o endereço recebido no WhatsApp.</p></div></body></html>';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeImageSrc(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (trimmed.startsWith('/api/uploads/')) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return null;
}

export async function redirectorRoutes(app: FastifyInstance) {
  app.get('/l/:code', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const { code } = request.params as { code: string };
    const cleanCode = String(code || '').trim();
    if (!isValidShortCode(cleanCode)) {
      return reply.code(404).type('text/html; charset=utf-8').send(INVALID_LINK_HTML);
    }

    const link = await prisma.shortLink.findUnique({ where: { code: cleanCode } });
    if (!link || !isSafeRedirectDestination(link.url)) {
      return reply.code(404).type('text/html; charset=utf-8').send(INVALID_LINK_HTML);
    }

    const userAgent =
      typeof request.headers['user-agent'] === 'string' ? request.headers['user-agent'] : undefined;

    if (!isLinkPreviewBot(userAgent)) {
      void prisma.shortLink
        .update({
          where: { code: cleanCode },
          data: { clickCount: { increment: 1 }, lastClickAt: new Date() },
        })
        .catch(() => {});

      void recordTrackedLinkClick(
        {
          u: link.url,
          c: link.contactId || undefined,
          l: link.label || undefined,
          f: link.funnelId || undefined,
          e: link.executionId || undefined,
        },
        { userAgent, ipAddress: request.ip },
      ).catch(() => {});
    }

    return reply.redirect(link.url, 302);
  });

  app.get('/api/track-link', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const query = (request.query || {}) as Record<string, unknown>;
    const token = typeof query.t === 'string' ? query.t : '';
    const sig = typeof query.s === 'string' ? query.s : '';
    const payload = verifyTrackedLinkToken(token, sig);
    if (!payload) {
      return reply.code(400).type('text/html; charset=utf-8').send(INVALID_LINK_HTML);
    }

    const userAgent =
      typeof request.headers['user-agent'] === 'string' ? request.headers['user-agent'] : undefined;

    if (!isLinkPreviewBot(userAgent)) {
      // Fire-and-forget click recording + trigger so redirect stays instant
      void recordTrackedLinkClick(payload, { userAgent, ipAddress: request.ip }).catch(() => {});
    }

    return reply.redirect(payload.u, 302);
  });

  app.get('/g/:slug', async (request, reply) => {
    const { slug } = request.params as { slug: string };
    const query = (request.query || {}) as Record<string, unknown>;
    const cookieKey = `zl_grp_${slug.replace(/[^a-z0-9_-]/gi, '')}`;
    const rawCookieUrl = request.cookies?.[cookieKey];

    // Only honor sticky cookie URL if it belongs to a NON-FULL available group of this campaign
    let existingGroupUrl: string | undefined;
    if (rawCookieUrl) {
      const allowedUrls = await getAllowedRedirectUrls(slug);
      if (isTrustedRedirectTarget(rawCookieUrl, allowedUrls)) {
        existingGroupUrl = rawCookieUrl;
      }
    }

    const resolution = existingGroupUrl
      ? {
          targetUrl: existingGroupUrl,
          campaignId: null as string | null,
          provisioning: false,
          groupDisplayName: undefined as string | undefined,
          description: null as string | null,
          photoUrl: null as string | null,
        }
      : await resolveRedirectTarget(slug);

    const targetUrl =
      resolution.targetUrl && isTrustedRedirectTarget(resolution.targetUrl, [resolution.targetUrl])
        ? resolution.targetUrl
        : null;

    const rawQuerySid = typeof query.sid === 'string' ? query.sid : '';
    const rawCookieSid = request.cookies?.zl_sid || '';
    const sessionId =
      (SAFE_SID_REGEX.test(rawQuerySid) ? rawQuerySid : '') ||
      (SAFE_SID_REGEX.test(rawCookieSid) ? rawCookieSid : '') ||
      crypto.randomUUID();

    const tracking = extractTrackingParams(query, request.headers, request.ip);
    const phone = typeof query.phone === 'string' ? query.phone : undefined;
    const email = typeof query.email === 'string' ? query.email : undefined;
    const name = typeof query.name === 'string' ? query.name : undefined;

    // Fire-and-forget tracking so redirect stays sub-10ms (includes campaignId!)
    trackLeadEvent({
      phone,
      email,
      name,
      sessionId,
      eventType: 'link_click',
      title: `Clicou no link de grupo /g/${slug}`,
      origin: tracking.utmSource ? 'utm_link' : 'group_invite',
      tracking,
      url: request.url,
      metadata: {
        slug,
        ...(resolution.campaignId ? { campaignId: resolution.campaignId } : {}),
        targetFound: Boolean(targetUrl),
        provisioning: resolution.provisioning,
        returningCookie: Boolean(existingGroupUrl),
      },
    }).catch(() => {});

    const secureCookie = isHttpsOrigin();

    reply.setCookie('zl_sid', sessionId, {
      path: '/',
      maxAge: 60 * 60 * 24 * 30,
      httpOnly: true,
      sameSite: 'lax',
      secure: secureCookie,
    });

    if (targetUrl && !existingGroupUrl) {
      reply.setCookie(cookieKey, targetUrl, {
        path: '/',
        maxAge: 60 * 60 * 24 * 30,
        httpOnly: true,
        sameSite: 'lax',
        secure: secureCookie,
      });
    }

    const displayTitle = resolution.groupDisplayName
      ? escapeHtml(resolution.groupDisplayName)
      : '';
    const displayDesc = resolution.description
      ? escapeHtml(resolution.description)
      : '';
    const imgSrc = safeImageSrc(resolution.photoUrl);

    if (!targetUrl && resolution.provisioning) {
      return reply.code(200).type('text/html; charset=utf-8').send(`
        <!doctype html>
        <html lang="pt-BR">
          <head>
            <meta charset="utf-8">
            <meta name="viewport" content="width=device-width,initial-scale=1">
            <meta http-equiv="refresh" content="2">
            <title>${displayTitle ? `${displayTitle} — Preparando sua vaga...` : 'Preparando sua vaga...'}</title>
            <style>
              body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: #09090b; color: #f4f4f5; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; text-align: center; }
              .card { width: 100%; max-width: 400px; border: 1px solid #27272a; background: #111114; border-radius: 18px; padding: 28px 24px; box-shadow: 0 24px 60px rgba(0,0,0,0.45); }
              .avatar { width: 72px; height: 72px; border-radius: 9999px; object-fit: cover; border: 2px solid rgba(16, 185, 129, 0.55); margin: 0 auto 14px; display: block; background: #18181b; }
              .group-name { font-size: 17px; font-weight: 700; color: #fafafa; margin: 0 0 6px; letter-spacing: -0.01em; }
              .group-desc { font-size: 13px; color: #a1a1aa; margin: 0 0 18px; line-height: 1.5; white-space: pre-line; }
              .divider { height: 1px; background: #27272a; margin: 0 0 18px; }
              .spinner { width: 30px; height: 30px; border: 3px solid #27272a; border-top-color: #10b981; border-radius: 50%; margin: 0 auto 12px; animation: spin 0.9s linear infinite; }
              @keyframes spin { to { transform: rotate(360deg); } }
              h2 { font-size: 15px; margin: 0 0 6px; color: #e4e4e7; }
              p.status { font-size: 12.5px; color: #71717a; margin: 0; line-height: 1.5; }
            </style>
          </head>
          <body>
            <div class="card">
              ${imgSrc ? `<img class="avatar" src="${escapeHtml(imgSrc)}" alt="${displayTitle || 'Grupo'}" />` : ''}
              ${displayTitle ? `<div class="group-name">${displayTitle}</div>` : ''}
              ${displayDesc ? `<p class="group-desc">${displayDesc}</p>` : ''}
              ${imgSrc || displayTitle || displayDesc ? '<div class="divider"></div>' : ''}
              <div class="spinner"></div>
              <h2>Preparando sua vaga no próximo grupo...</h2>
              <p class="status">O grupo anterior acabou de lotar! Estamos abrindo um novo grupo automaticamente e você será redirecionado em instantes.</p>
            </div>
            <script>
              setTimeout(function() { window.location.reload(); }, 2000);
            </script>
          </body>
        </html>
      `);
    }

    if (!targetUrl) {
      return reply.code(404).type('text/html; charset=utf-8').send(`
        <!doctype html>
        <html lang="pt-BR">
          <head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${displayTitle ? `${displayTitle} — Grupo indisponível` : 'Grupo indisponível'}</title></head>
          <body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#09090b;color:#f4f4f5;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center;">
            <div style="width:100%;max-width:380px;border:1px solid #27272a;background:#111114;border-radius:18px;padding:28px 24px;">
              ${imgSrc ? `<img src="${escapeHtml(imgSrc)}" alt="${displayTitle || 'Grupo'}" style="width:68px;height:68px;border-radius:9999px;object-fit:cover;border:2px solid rgba(16,185,129,0.5);margin:0 auto 12px;display:block;" />` : ''}
              ${displayTitle ? `<div style="font-size:16px;font-weight:700;margin-bottom:6px;">${displayTitle}</div>` : ''}
              ${displayDesc ? `<p style="font-size:13px;color:#a1a1aa;margin:0 0 16px;line-height:1.5;white-space:pre-line;">${displayDesc}</p>` : ''}
              <h2 style="font-size:15px;margin:0 0 6px;">Link de grupo indisponível ou esgotado</h2>
              <p style="font-size:12.5px;color:#71717a;margin:0;">Entre em contato com o suporte para receber um novo convite.</p>
            </div>
          </body>
        </html>
      `);
    }

    return reply.redirect(targetUrl, 302);
  });
}
