/**
 * Wrapper around native fetch() that always enforces an AbortSignal timeout so
 * stalled third-party sockets can never hang Fastify routes or BullMQ workers.
 */
export async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 15_000,
): Promise<Response> {
  const signal = init.signal
    ? AbortSignal.any([init.signal, AbortSignal.timeout(timeoutMs)])
    : AbortSignal.timeout(timeoutMs);

  return fetch(url, {
    ...init,
    signal,
  });
}
