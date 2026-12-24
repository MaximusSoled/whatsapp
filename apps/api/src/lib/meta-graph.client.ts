import { fetchWithTimeout } from './http.js';

interface MetaGraphErrorBody {
  error?: {
    message?: string;
    error_user_title?: string;
    error_user_msg?: string;
    code?: number;
    error_subcode?: number;
  };
}

function getMetaToken(): string {
  const token = (process.env.META_ACCESS_TOKEN || '').trim();
  if (!token) {
    throw new Error('META_ACCESS_TOKEN não configurado no servidor.');
  }
  return token;
}

function formatMetaError(data: MetaGraphErrorBody | null, status: number): string {
  const details = [data?.error?.error_user_title, data?.error?.error_user_msg].filter(Boolean).join(': ');
  if (details) {
    return `${data?.error?.message || 'Erro Meta'} (${details})`;
  }
  return data?.error?.message || `Meta Graph API HTTP ${status}`;
}

/**
 * Performs a GET against Meta Graph API v21.0 using the Authorization: Bearer header
 * (never placing the token in URL query strings).
 */
export async function metaGraphGet<T>(path: string, timeoutMs = 20_000): Promise<T> {
  const token = getMetaToken();
  const url = `https://graph.facebook.com/v21.0/${path.replace(/^\//, '')}`;
  const res = await fetchWithTimeout(
    url,
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
    timeoutMs,
  );
  const data = (await res.json().catch(() => ({}))) as T & MetaGraphErrorBody;
  if (!res.ok) {
    throw new Error(formatMetaError(data, res.status));
  }
  return data;
}

/**
 * Performs a POST against Meta Graph API v21.0 using Authorization: Bearer header.
 */
export async function metaGraphPost<T>(
  path: string,
  body: Record<string, string | number>,
  timeoutMs = 20_000,
): Promise<T> {
  const token = getMetaToken();
  const form = new URLSearchParams();
  for (const [k, v] of Object.entries(body)) {
    form.set(k, String(v));
  }

  const url = `https://graph.facebook.com/v21.0/${path.replace(/^\//, '')}`;
  const res = await fetchWithTimeout(
    url,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: `Bearer ${token}`,
      },
      body: form.toString(),
    },
    timeoutMs,
  );
  const data = (await res.json().catch(() => ({}))) as T & MetaGraphErrorBody;
  if (!res.ok) {
    throw new Error(formatMetaError(data, res.status));
  }
  return data;
}
