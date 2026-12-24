const WEAK_SECRETS = new Set([
  'dev_secret_change_in_production',
  'changeme',
  'change_me',
  'secret',
  'admin123',
  'whatsapp_secret',
]);

export function isProduction(): boolean {
  return process.env.NODE_ENV === 'production';
}

export function isHttpsOrigin(): boolean {
  return Boolean(
    isProduction() ||
      process.env.WEB_URL?.startsWith('https://') ||
      process.env.APP_PUBLIC_URL?.startsWith('https://'),
  );
}

/**
 * Validates critical runtime environment configuration at boot.
 * Fails fast in production if insecure fallback secrets are used.
 */
export function validateRuntimeEnv(): {
  jwtSecret: string;
  port: number;
  corsOrigins: string[];
  trustProxy: boolean;
} {
  const prod = isProduction();
  const rawJwtSecret = (process.env.JWT_SECRET || '').trim();

  if (prod) {
    if (!rawJwtSecret || rawJwtSecret.length < 24 || WEAK_SECRETS.has(rawJwtSecret)) {
      throw new Error(
        'FATAL: JWT_SECRET must be set to a strong secret (>= 24 chars, non-default) in production.',
      );
    }

    const adminEmail = (process.env.ADMIN_EMAIL || '').trim();
    const adminPassword = (process.env.ADMIN_PASSWORD || '').trim();
    const adminPasswordHash = (process.env.ADMIN_PASSWORD_HASH || '').trim();
    if (!adminEmail || adminEmail === 'admin@example.com') {
      throw new Error('FATAL: ADMIN_EMAIL must be configured in production.');
    }
    if (!adminPasswordHash && (!adminPassword || WEAK_SECRETS.has(adminPassword))) {
      throw new Error(
        'FATAL: ADMIN_PASSWORD or ADMIN_PASSWORD_HASH must be configured to a non-default value in production.',
      );
    }
  }

  const jwtSecret = rawJwtSecret || 'dev_secret_only_for_local_development_never_prod';

  const rawOrigins = (process.env.WEB_URL || 'http://localhost:3000')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  const port = Number(process.env.PORT || 3333);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`FATAL: Invalid PORT "${process.env.PORT}".`);
  }

  const trustProxy = process.env.TRUST_PROXY !== 'false';

  return {
    jwtSecret,
    port,
    corsOrigins: rawOrigins,
    trustProxy,
  };
}
