import type { FastifyReply, FastifyRequest } from 'fastify';
import { timingSafeStringEqual } from '../../lib/crypto.js';

/**
 * Verifies an incoming webhook secret when configured via env var.
 * Backwards-compatible: if the secret env var is NOT configured, logs a warning once
 * and allows the request so live Evolution/Uazapi/Checkout integrations keep running
 * without downtime until secrets are provisioned. Once set, enforces constant-time match.
 */
const warnedKeys = new Set<string>();

export function verifyWebhookSecret(
  request: FastifyRequest,
  reply: FastifyReply,
  envVarNames: string[],
  headerNames: string[] = ['x-webhook-secret', 'x-hotmart-hottok', 'apikey'],
): boolean {
  const configuredSecrets = envVarNames
    .map((name) => (process.env[name] || '').trim())
    .filter(Boolean);

  if (configuredSecrets.length === 0) {
    if (process.env.STRICT_WEBHOOK_AUTH === 'true') {
      request.log.error(
        { envVarNames },
        'Rejected webhook request because STRICT_WEBHOOK_AUTH=true and secret env var is not configured',
      );
      void reply.code(401).send({ error: 'Webhook authentication secret not configured' });
      return false;
    }
    const warnKey = envVarNames.join(',');
    if (!warnedKeys.has(warnKey)) {
      warnedKeys.add(warnKey);
      request.log.warn(
        { envVarNames },
        'Webhook secret env var not configured; configure it to enforce strict webhook authentication (or set STRICT_WEBHOOK_AUTH=true to fail closed)',
      );
    }
    return true;
  }

  const query = (request.query || {}) as Record<string, unknown>;
  const candidates: string[] = [];

  for (const h of headerNames) {
    const val = request.headers[h.toLowerCase()];
    if (typeof val === 'string' && val.trim()) {
      candidates.push(val.trim());
    }
  }

  const authHeader = request.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    candidates.push(authHeader.slice(7).trim());
  }

  if (typeof query.secret === 'string' && query.secret.trim()) {
    candidates.push(query.secret.trim());
  }
  if (typeof query.token === 'string' && query.token.trim()) {
    candidates.push(query.token.trim());
  }

  const matched = candidates.some((candidate) =>
    configuredSecrets.some((expected) => timingSafeStringEqual(candidate, expected)),
  );

  if (!matched) {
    request.log.warn(
      { route: request.routeOptions?.url || request.url.split('?')[0] },
      'Rejected webhook request with invalid secret',
    );
    void reply.code(401).send({ error: 'Invalid webhook secret' });
    return false;
  }

  return true;
}
