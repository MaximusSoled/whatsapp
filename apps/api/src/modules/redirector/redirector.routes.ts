import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { isHttpsOrigin } from '../../lib/env.js';
import { isTrustedRedirectTarget } from '../../lib/url-safety.js';
import { getAllowedRedirectUrls, resolveRedirectTarget } from './redirector.service.js';
import { extractTrackingParams, trackLeadEvent } from '../leads/tracking.service.js';

const SAFE_SID_REGEX = /^[a-zA-Z0-9_-]{8,64}$/;

export async function redirectorRoutes(app: FastifyInstance) {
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
      ? { targetUrl: existingGroupUrl, campaignId: null as string | null, provisioning: false }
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

    if (!targetUrl && resolution.provisioning) {
      return reply.code(200).type('text/html; charset=utf-8').send(`
        <!doctype html>
        <html lang="pt-BR">
          <head>
            <meta charset="utf-8">
            <meta name="viewport" content="width=device-width,initial-scale=1">
            <meta http-equiv="refresh" content="2">
            <title>Preparando sua vaga...</title>
            <style>
              body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: #09090b; color: #f4f4f5; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; text-align: center; }
              .card { max-width: 380px; border: 1px solid #27272a; background: #111114; border-radius: 16px; padding: 28px 24px; }
              .spinner { width: 34px; height: 34px; border: 3px solid #27272a; border-top-color: #10b981; border-radius: 50%; margin: 0 auto 16px; animation: spin 0.9s linear infinite; }
              @keyframes spin { to { transform: rotate(360deg); } }
              h2 { font-size: 16px; margin: 0 0 8px; }
              p { font-size: 13px; color: #a1a1aa; margin: 0; line-height: 1.5; }
            </style>
          </head>
          <body>
            <div class="card">
              <div class="spinner"></div>
              <h2>Preparando sua vaga no próximo grupo...</h2>
              <p>O grupo anterior acabou de lotar! Estamos abrindo um novo grupo automaticamente e você será redirecionado em instantes.</p>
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
          <head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Grupo indisponível</title></head>
          <body style="font-family:sans-serif;background:#09090b;color:#f4f4f5;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center;">
            <div>
              <h2>Link de grupo indisponível ou esgotado</h2>
              <p style="color:#a1a1aa;">Entre em contato com o suporte para receber um novo convite.</p>
            </div>
          </body>
        </html>
      `);
    }

    return reply.redirect(targetUrl, 302);
  });
}
