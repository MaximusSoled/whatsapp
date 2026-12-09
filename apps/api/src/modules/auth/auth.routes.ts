import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticate } from './auth.guard.js';

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function authRoutes(app: FastifyInstance) {
  app.post('/api/auth/login', async (request, reply) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid credentials payload' });
    }

    const adminEmail = process.env.ADMIN_EMAIL || 'admin@example.com';
    const adminPassword = process.env.ADMIN_PASSWORD || 'admin123';

    const emailMatch = safeEqual(parsed.data.email.toLowerCase(), adminEmail.toLowerCase());
    const passMatch = safeEqual(parsed.data.password, adminPassword);

    if (!emailMatch || !passMatch) {
      return reply.code(401).send({ error: 'E-mail ou senha inválidos' });
    }

    const token = app.jwt.sign(
      { email: adminEmail, role: 'admin' },
      { expiresIn: '7d' },
    );

    reply.setCookie('wa_token', token, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: Boolean(process.env.WEB_URL?.startsWith('https://')),
      maxAge: 60 * 60 * 24 * 7,
    });

    return reply.send({ user: { email: adminEmail, role: 'admin' }, token });
  });

  app.post('/api/auth/logout', async (_request, reply) => {
    reply.clearCookie('wa_token', { path: '/' });
    return reply.send({ ok: true });
  });

  app.get('/api/auth/me', { preHandler: [authenticate] }, async (request) => {
    return { user: request.user };
  });
}
