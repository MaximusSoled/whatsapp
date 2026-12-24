import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { timingSafeStringEqual, verifyPasswordHash } from '../../lib/crypto.js';
import { isHttpsOrigin } from '../../lib/env.js';
import { authenticate, revokeJwtId } from './auth.guard.js';

const loginSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(256),
});

export async function authRoutes(app: FastifyInstance) {
  app.post(
    '/api/auth/login',
    {
      config: {
        rateLimit: {
          max: 10,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const parsed = loginSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Invalid credentials payload' });
      }

      const adminEmail = (process.env.ADMIN_EMAIL || 'admin@example.com').trim();
      const adminPasswordHash = (process.env.ADMIN_PASSWORD_HASH || '').trim();
      const adminPassword = process.env.ADMIN_PASSWORD || 'admin123';

      const emailMatch = timingSafeStringEqual(
        parsed.data.email.trim().toLowerCase(),
        adminEmail.toLowerCase(),
      );
      const passMatch = adminPasswordHash
        ? verifyPasswordHash(parsed.data.password, adminPasswordHash)
        : timingSafeStringEqual(parsed.data.password, adminPassword);

      if (!emailMatch || !passMatch) {
        return reply.code(401).send({ error: 'E-mail ou senha inválidos' });
      }

      const jti = crypto.randomUUID();
      const token = app.jwt.sign(
        { email: adminEmail, role: 'admin', jti },
        { expiresIn: '7d' },
      );

      reply.setCookie('wa_token', token, {
        path: '/',
        httpOnly: true,
        sameSite: 'lax',
        secure: isHttpsOrigin(),
        maxAge: 60 * 60 * 24 * 7,
      });

      return reply.send({ user: { email: adminEmail, role: 'admin' }, token });
    },
  );

  app.post('/api/auth/logout', async (request, reply) => {
    try {
      await request.jwtVerify();
      const user = request.user as { jti?: string } | undefined;
      if (user?.jti) {
        await revokeJwtId(user.jti);
      }
    } catch {
      // Already logged out or invalid token
    }

    reply.clearCookie('wa_token', {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: isHttpsOrigin(),
    });
    return reply.send({ ok: true });
  });

  app.get('/api/auth/me', { preHandler: [authenticate] }, async (request) => {
    return { user: request.user };
  });
}
