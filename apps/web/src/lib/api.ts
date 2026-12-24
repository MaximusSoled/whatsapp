const ENV_API_URL = process.env.NEXT_PUBLIC_API_URL || '';

let redirectingToLogin = false;

export function getApiBaseUrl(): string {
  if (typeof window !== 'undefined' && window.location.protocol === 'https:') {
    return '';
  }
  return ENV_API_URL;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { timeoutMs?: number } = {},
): Promise<T> {
  const { timeoutMs = 30_000, ...fetchOptions } = options;
  const headers: Record<string, string> = {
    'X-Requested-With': 'ZapLaunch',
  };

  if (fetchOptions.body !== undefined && !(fetchOptions.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }

  const controller = !fetchOptions.signal ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  let res: Response;
  try {
    res = await fetch(`${getApiBaseUrl()}${path}`, {
      ...fetchOptions,
      credentials: 'include',
      signal: fetchOptions.signal ?? controller?.signal,
      headers: {
        ...headers,
        ...fetchOptions.headers,
      },
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Tempo limite excedido ao comunicar com o servidor.');
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }

  if (res.status === 401 && typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
    if (!redirectingToLogin) {
      redirectingToLogin = true;
      window.location.href = '/login';
    }
    throw new Error('Unauthorized');
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Erro HTTP ${res.status}`);
  }

  return data as T;
}
