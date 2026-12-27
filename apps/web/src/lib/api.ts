const ENV_API_URL = process.env.NEXT_PUBLIC_API_URL || '';

export const PROJECT_STORAGE_KEY = 'zaplaunch_project_id';

let redirectingToLogin = false;

export function getApiBaseUrl(): string {
  if (typeof window !== 'undefined' && window.location.protocol === 'https:') {
    return '';
  }
  return ENV_API_URL;
}

export function getStoredProjectId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PROJECT_STORAGE_KEY);
    const trimmed = raw?.trim();
    return trimmed ? trimmed : null;
  } catch {
    return null;
  }
}

export function setStoredProjectId(id: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = id?.trim();
    if (trimmed) {
      window.localStorage.setItem(PROJECT_STORAGE_KEY, trimmed);
    } else {
      window.localStorage.removeItem(PROJECT_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors (private mode / quota restrictions)
  }
}

function shouldSkipProjectHeader(path: string): boolean {
  const pathname = (path.split('?')[0] ?? path).trim();
  return (
    pathname.startsWith('/api/auth/') ||
    pathname === '/api/projects' ||
    pathname.startsWith('/api/projects/') ||
    pathname.startsWith('/api/public/')
  );
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { timeoutMs?: number } = {},
): Promise<T> {
  const { timeoutMs = 30_000, ...fetchOptions } = options;
  const headers = new Headers(fetchOptions.headers);

  if (!headers.has('X-Requested-With')) {
    headers.set('X-Requested-With', 'ZapLaunch');
  }

  if (
    fetchOptions.body !== undefined &&
    !(fetchOptions.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json');
  }

  if (
    typeof window !== 'undefined' &&
    !shouldSkipProjectHeader(path) &&
    !headers.has('x-project-id')
  ) {
    const activeProjectId = getStoredProjectId();
    if (activeProjectId) {
      headers.set('x-project-id', activeProjectId);
    }
  }

  const controller = !fetchOptions.signal ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  let res: Response;
  try {
    res = await fetch(`${getApiBaseUrl()}${path}`, {
      ...fetchOptions,
      credentials: 'include',
      signal: fetchOptions.signal ?? controller?.signal,
      headers,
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
      const next = `${window.location.pathname}${window.location.search}`;
      window.location.href = `/login?next=${encodeURIComponent(next)}`;
    }
    throw new Error('Unauthorized');
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const raw = (data as { error?: unknown }).error;
    let msg = '';
    if (typeof raw === 'string') msg = raw;
    else if (raw && typeof raw === 'object') {
      const r = raw as { formErrors?: string[]; fieldErrors?: Record<string, string[] | undefined> };
      const parts = [
        ...(r.formErrors ?? []),
        ...Object.entries(r.fieldErrors ?? {}).map(([k, v]) => `${k}: ${(v ?? []).join(', ')}`),
      ];
      msg = parts.length ? `Dados inválidos — ${parts.join('; ')}` : 'Dados inválidos.';
    }
    throw new Error(msg || `Erro HTTP ${res.status}`);
  }

  return data as T;
}
