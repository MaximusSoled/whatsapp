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
    const query = (request.query || {}) as Record<string, unknown>;
    const skipConfirm = String(query.skip || '') === '1';
    const cleanCode = String(code || '').trim();
    if (!isValidShortCode(cleanCode)) {
      return reply.code(404).type('text/html; charset=utf-8').send(INVALID_LINK_HTML);
    }

    const link = await prisma.shortLink.findUnique({ where: { code: cleanCode } });
    if (!link || !isSafeRedirectDestination(link.url)) {
      return reply.code(404).type('text/html; charset=utf-8').send(INVALID_LINK_HTML);
    }

    const linkMeta =
      link.metadata && typeof link.metadata === 'object' && !Array.isArray(link.metadata)
        ? (link.metadata as Record<string, unknown>)
        : {};
    const campaignId = typeof linkMeta.campaignId === 'string' ? linkMeta.campaignId : undefined;
    const groupId = typeof linkMeta.groupId === 'string' ? linkMeta.groupId : undefined;
    const groupName = typeof linkMeta.groupName === 'string' ? linkMeta.groupName : undefined;
    const requirePhoneConfirm = Boolean(linkMeta.requirePhoneConfirm);

    const userAgent =
      typeof request.headers['user-agent'] === 'string' ? request.headers['user-agent'] : undefined;
    const isBot = isLinkPreviewBot(userAgent);

    if (!isBot && requirePhoneConfirm && !skipConfirm && !link.contactId) {
      const safeCode = escapeHtml(cleanCode);
      const safeTitle = escapeHtml(link.label || 'Continuar para a oferta');
      const skipHref = `/l/${encodeURIComponent(cleanCode)}?skip=1`;
      return reply.code(200).type('text/html; charset=utf-8').send(`<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${safeTitle}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: #09090b; color: #f4f4f5; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; }
    .card { width: 100%; max-width: 400px; border: 1px solid #27272a; background: #111114; border-radius: 20px; padding: 28px 24px; box-shadow: 0 24px 60px rgba(0,0,0,0.45); }
    .badge { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px; background: rgba(16,185,129,0.12); border: 1px solid rgba(16,185,129,0.3); color: #6ee7b7; font-size: 11px; font-weight: 600; margin-bottom: 14px; }
    h1 { font-size: 19px; font-weight: 700; margin: 0 0 8px; letter-spacing: -0.02em; color: #fafafa; }
    p { font-size: 13px; color: #a1a1aa; margin: 0 0 18px; line-height: 1.5; }
    label { display: block; font-size: 11.5px; color: #d4d4d8; margin-bottom: 6px; font-weight: 500; }
    input { width: 100%; padding: 12px 14px; border-radius: 12px; border: 1px solid #27272a; background: #09090b; color: #fafafa; font-size: 14px; outline: none; margin-bottom: 12px; }
    input:focus { border-color: rgba(16,185,129,0.65); }
    button { width: 100%; padding: 13px 16px; border: 0; border-radius: 12px; background: #10b981; color: #09090b; font-size: 14px; font-weight: 700; cursor: pointer; }
    button:disabled { opacity: 0.6; cursor: wait; }
    .err { display: none; margin: 0 0 12px; padding: 9px 12px; border-radius: 10px; background: rgba(244,63,94,0.12); border: 1px solid rgba(244,63,94,0.3); color: #fda4af; font-size: 12px; }
    .skip { display: block; text-align: center; margin-top: 14px; font-size: 12px; color: #71717a; text-decoration: none; }
    .skip:hover { color: #d4d4d8; }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">Acesso verificado</div>
    <h1>Confirme seu WhatsApp</h1>
    <p>Informe seu número para liberar o acesso e receber suporte caso precise de ajuda no pagamento.</p>
    <form id="f">
      <div id="err" class="err"></div>
      <label for="phone">Seu WhatsApp com DDD</label>
      <input id="phone" name="phone" type="tel" inputmode="tel" placeholder="(11) 99999-9999" required />
      <label for="name">Seu nome (opcional)</label>
      <input id="name" name="name" type="text" placeholder="Como podemos te chamar?" />
      <button id="btn" type="submit">Continuar para o pagamento</button>
    </form>
    <a class="skip" href="${skipHref}">Ir direto sem informar</a>
  </div>
  <script>
    const f = document.getElementById('f');
    const btn = document.getElementById('btn');
    const err = document.getElementById('err');
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      err.style.display = 'none';
      const phone = document.getElementById('phone').value.trim();
      const name = document.getElementById('name').value.trim();
      btn.disabled = true;
      btn.textContent = 'Abrindo...';
      try {
        const res = await fetch('/l/${safeCode}/confirm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
          body: JSON.stringify({ phone, name })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Verifique seu número.');
        window.location.href = data.redirectUrl;
      } catch (ex) {
        err.textContent = ex.message || 'Erro ao confirmar número.';
        err.style.display = 'block';
        btn.disabled = false;
        btn.textContent = 'Continuar para o pagamento';
      }
    });
  </script>
</body>
</html>`);
    }

    if (!isBot) {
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
        {
          userAgent,
          ipAddress: request.ip,
          projectId: link.projectId,
          campaignId,
          groupId,
          groupName,
          shortCode: cleanCode,
        },
      ).catch(() => {});
    }

    return reply.redirect(link.url, 302);
  });

  app.post(
    '/l/:code/confirm',
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { code } = request.params as { code: string };
      const cleanCode = String(code || '').trim();
      if (!isValidShortCode(cleanCode)) {
        return reply.code(404).send({ error: 'Link inválido ou expirado.' });
      }

      const link = await prisma.shortLink.findUnique({ where: { code: cleanCode } });
      if (!link || !isSafeRedirectDestination(link.url)) {
        return reply.code(404).send({ error: 'Link inválido ou expirado.' });
      }

      const body = (request.body || {}) as { phone?: unknown; name?: unknown };
      const rawPhone = String(body.phone || '').replace(/\D/g, '');
      if (rawPhone.length < 10 || rawPhone.length > 15) {
        return reply.code(400).send({ error: 'Informe um número de WhatsApp válido com DDD.' });
      }
      const { findContactByBrPhone, normalizeBrPhone } = await import('../../lib/phone-utils.js');
      const normPhone = normalizeBrPhone(rawPhone);
      const cleanName = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : undefined;

      const linkMeta =
        link.metadata && typeof link.metadata === 'object' && !Array.isArray(link.metadata)
          ? (link.metadata as Record<string, unknown>)
          : {};
      const campaignId = typeof linkMeta.campaignId === 'string' ? linkMeta.campaignId : undefined;
      const groupId = typeof linkMeta.groupId === 'string' ? linkMeta.groupId : undefined;
      const groupName = typeof linkMeta.groupName === 'string' ? linkMeta.groupName : undefined;
      const userAgent =
        typeof request.headers['user-agent'] === 'string' ? request.headers['user-agent'] : undefined;

      await prisma.shortLink
        .update({
          where: { code: cleanCode },
          data: { clickCount: { increment: 1 }, lastClickAt: new Date() },
        })
        .catch(() => {});

      const existing = await findContactByBrPhone(normPhone);
      // MUST-16 + Contact.phone @unique safety: NEVER overwrite/trigger across different projects
      if (existing && link.projectId && existing.projectId && existing.projectId !== link.projectId) {
        void recordTrackedLinkClick(
          { u: link.url, l: link.label || undefined },
          {
            userAgent,
            ipAddress: request.ip,
            projectId: link.projectId,
            campaignId,
            groupId,
            groupName,
            shortCode: cleanCode,
          },
        ).catch(() => {});
        return reply.code(200).send({ redirectUrl: link.url });
      }

      const contact = existing
        ? await prisma.contact.update({
            where: { id: existing.id },
            data: {
              ...(cleanName && !existing.name ? { name: cleanName } : {}),
              lastEventAt: new Date(),
            },
          })
        : await prisma.contact.create({
            data: {
              projectId: link.projectId ?? undefined,
              phone: normPhone,
              name: cleanName || undefined,
              origin: 'group_checkout_link',
              lastEventAt: new Date(),
            },
          });

      await recordTrackedLinkClick(
        {
          u: link.url,
          c: contact.id,
          l: link.label || undefined,
          f: link.funnelId || undefined,
          e: link.executionId || undefined,
        },
        {
          userAgent,
          ipAddress: request.ip,
          projectId: link.projectId ?? contact.projectId,
          campaignId,
          groupId,
          groupName,
          shortCode: cleanCode,
        },
      ).catch(() => {});

      const accept = String(request.headers.accept || '');
      if (accept.includes('application/json')) {
        return reply.code(200).send({ redirectUrl: link.url });
      }
      return reply.redirect(link.url, 302);
    },
  );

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
