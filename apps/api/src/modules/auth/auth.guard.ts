import type { FastifyReply, FastifyRequest } from 'fastify';
import { redis } from '../../lib/redis.js';

const REVOKED_JTI_PREFIX = 'auth:revoked:';

export async function revokeJwtId(jti: string, ttlSeconds = 60 * 60 * 24 * 7): Promise<void> {
  if (!jti) return;
  await redis.set(`${REVOKED_JTI_PREFIX}${jti}`, '1', 'EX', ttlSeconds).catch(() => {});
}

export async function authenticate(request: FastifyRequest, reply: FastifyReply) {
  try {
    await request.jwtVerify();
    const user = request.user as { jti?: string } | undefined;
    if (user?.jti) {
      const revoked = await redis.get(`${REVOKED_JTI_PREFIX}${user.jti}`).catch(() => null);
      if (revoked) {
        return reply.code(401).send({ error: 'Sessão expirada ou revogada' });
      }
    }
  } catch {
    return reply.code(401).send({ error: 'Unauthorized' });
  }
}
