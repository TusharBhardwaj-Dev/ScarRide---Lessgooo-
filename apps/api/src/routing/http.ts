import { RoutingError } from '@scarride/geo-core';

/** JSON over HTTP with a hard timeout. Network failures become RoutingError('provider-down'). */
export async function fetchJson(
  url: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<{ status: number; body: unknown }> {
  const { timeoutMs = 10_000, ...rest } = init;
  let res: Response;
  let text: string;
  try {
    res = await fetch(url, { ...rest, signal: AbortSignal.timeout(timeoutMs) });
    // Reading can fail too, when the engine stops half way.
    text = await res.text();
  } catch (err) {
    throw new RoutingError('provider-down', `${new URL(url).host}: ${(err as Error).message}`);
  }
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { raw: text.slice(0, 200) };
  }
  if (res.status >= 500)
    throw new RoutingError('provider-down', `${new URL(url).host}: HTTP ${res.status}`);
  return { status: res.status, body };
}

export const nowIso = () => new Date().toISOString();
