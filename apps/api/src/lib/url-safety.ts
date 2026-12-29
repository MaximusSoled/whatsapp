import dns from 'node:dns/promises';
import net from 'node:net';

/**
 * Checks whether an IPv4 or IPv6 address belongs to a private, loopback,
 * link-local, cloud-metadata, or otherwise non-routable range.
 */
export function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1 or ::ffff:7f00:1
  if (normalized.startsWith('::ffff:')) {
    const rest = normalized.slice(7);
    if (net.isIPv4(rest)) return isPrivateOrReservedIp(rest);
    const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(rest);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      const v4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      return isPrivateOrReservedIp(v4);
    }
    return true;
  }

  if (net.isIPv4(normalized)) {
    const parts = normalized.split('.').map(Number);
    if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8 (RFC1918)
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
    if (a === 127) return true; // 127.0.0.0/8 (Loopback)
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 (Link-local / AWS/GCP metadata)
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (RFC1918 / Docker)
    if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
    if (a === 192 && b === 168) return true; // 192.168.0.0/16 (RFC1918)
    if (a === 198 && (b === 18 || b === 19)) return true; // Benchmark
    if (a >= 224) return true; // Multicast & Reserved
    return false;
  }

  if (net.isIPv6(normalized)) {
    if (normalized === '::' || normalized === '::1') return true; // Unspecified / Loopback
    if (normalized.startsWith('::') && !normalized.startsWith('::1')) return true; // IPv4-compatible / reserved
    if (normalized.startsWith('64:ff9b:')) return true; // NAT64 RFC6052/RFC8215
    if (normalized.startsWith('100:')) return true; // Discard-only 100::/64
    if (normalized.startsWith('2002:')) return true; // 6to4 (can embed private IPv4)
    if (normalized.startsWith('2001:0:') || normalized.startsWith('2001:0000:')) return true; // Teredo
    if (normalized.startsWith('2001:db8:')) return true; // Documentation
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // ULA fc00::/7
    if (
      normalized.startsWith('fe8') ||
      normalized.startsWith('fe9') ||
      normalized.startsWith('fea') ||
      normalized.startsWith('feb')
    ) {
      return true; // Link-local fe80::/10
    }
    if (normalized.startsWith('ff')) return true; // Multicast
    return false;
  }

  return true;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata',
  'postgres',
  'redis',
  'evolution_api',
  'api',
  'worker',
  'web',
  'caddy',
]);

export interface SafeUrlOptions {
  allowHttp?: boolean;
  skipDnsLookup?: boolean;
}

/**
 * Validates that an outbound URL is safe from SSRF (no non-HTTP schemes,
 * no internal hostnames, no loopback/RFC1918/metadata IP resolution).
 */
export async function assertSafeExternalUrl(
  rawUrl: string,
  options: SafeUrlOptions = {},
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('URL externa inválida.');
  }

  const allowedProtocols = options.allowHttp ? ['https:', 'http:'] : ['https:'];
  if (!allowedProtocols.includes(parsed.protocol)) {
    throw new Error(`Protocolo não permitido: ${parsed.protocol}`);
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname || BLOCKED_HOSTNAMES.has(hostname) || hostname.endsWith('.internal') || hostname.endsWith('.local')) {
    throw new Error(`Host não permitido para requisições externas: ${hostname}`);
  }

  if (net.isIP(hostname)) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error('Endereço IP interno/privado bloqueado.');
    }
    return parsed;
  }

  if (!options.skipDnsLookup) {
    let records: Array<{ address: string }>;
    try {
      records = await dns.lookup(hostname, { all: true });
    } catch {
      throw new Error(`Não foi possível resolver DNS para ${hostname}`);
    }
    if (!records.length) {
      throw new Error(`DNS sem registros para ${hostname}`);
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        throw new Error('Destino resolve para endereço IP interno/privado bloqueado.');
      }
    }
  }

  return parsed;
}

/**
 * Validates an HTTP(S) URL string synchronously (for Zod schemas like fallbackUrl/checkoutUrl).
 */
export function isValidHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Validates a redirector target URL against WhatsApp invite links or explicitly allowed campaign URLs.
 */
export function isTrustedRedirectTarget(targetUrl: string, allowedExactUrls: string[]): boolean {
  if (!isValidHttpUrl(targetUrl)) return false;
  if (allowedExactUrls.includes(targetUrl)) return true;
  try {
    const parsed = new URL(targetUrl);
    return parsed.protocol === 'https:' && parsed.hostname === 'chat.whatsapp.com';
  } catch {
    return false;
  }
}
