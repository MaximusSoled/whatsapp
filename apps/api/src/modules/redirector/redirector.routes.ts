import type { FastifyInstance } from 'fastify';
import { resolveRedirectTarget } from './redirector.service.js';

export async function redirectorRoutes(app: FastifyInstance) {
  app.get('/g/:slug', async (request, reply) => {
    const { slug } = request.params as { slug: string };
    const targetUrl = await resolveRedirectTarget(slug);

    if (!targetUrl) {
      return reply.code(404).type('text/html; charset=utf-8').send(`
        <!doctype html>
        <html lang="pt-BR">
          <head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Grupo indisponível</title></head>
          <body style="font-family:sans-serif;background:#0f172a;color:#e2e8f0;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center;">
            <div>
              <h2>Link de grupo indisponível ou esgotado</h2>
              <p style="color:#94a3b8;">Entre em contato com o suporte para receber um novo convite.</p>
            </div>
          </body>
        </html>
      `);
    }

    return reply.redirect(targetUrl, 302);
  });
}
