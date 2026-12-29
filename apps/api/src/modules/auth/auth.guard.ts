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
      let revoked: string | null = null;
      try {
        revoked = await redis.get(`${REVOKED_JTI_PREFIX}${user.jti}`);
      } catch (redisErr) {
        request.log.error(
          { err: redisErr },
          'Failed to verify JWT revocation list in Redis',
        );
        if (process.env.STRICT_REDIS_AUTH === 'true') {
          return reply.code(503).send({ error: 'Serviço de autenticação temporariamente indisponível' });
        }
      }
      if (revoked) {
        return reply.code(401).send({ error: 'Sessão expirada ou revogada' });
      }
    }
  } catch {
    return reply.code(401).send({ error: 'Unauthorized' });
  }
}
