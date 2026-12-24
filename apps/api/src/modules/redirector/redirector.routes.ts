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

    // Prevent Open Redirect: only honor cookie URL if it is a valid WhatsApp invite or belongs to this campaign
    let existingGroupUrl: string | undefined;
    if (rawCookieUrl) {
      const allowedUrls = await getAllowedRedirectUrls(slug);
      if (isTrustedRedirectTarget(rawCookieUrl, allowedUrls)) {
        existingGroupUrl = rawCookieUrl;
      }
    }

    const resolvedUrl = existingGroupUrl || (await resolveRedirectTarget(slug));
    const targetUrl =
      resolvedUrl && isTrustedRedirectTarget(resolvedUrl, resolvedUrl ? [resolvedUrl] : [])
        ? resolvedUrl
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

    // Fire-and-forget tracking so redirect stays sub-10ms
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
      metadata: { slug, targetFound: Boolean(targetUrl), returningCookie: Boolean(existingGroupUrl) },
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
