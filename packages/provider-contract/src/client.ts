export interface Target {
  /** Without the `/v1`. */
  baseUrl: string;
  key: string;
}
export interface Reply {
  status: number;
  body: unknown;
  ms: number;
}
export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

const MAX_BYTES = 1_000_000;

/** One call to a partner. Redirects are refused: they could carry the key to another site. */
export async function call(
  target: Target,
  method: 'GET' | 'POST',
  path: string,
  opts: {
    body?: unknown;
    key?: string | null;
    idempotencyKey?: string;
    timeoutMs?: number;
    fetch?: Fetch;
  } = {},
): Promise<Reply> {
  const key = opts.key === undefined ? target.key : opts.key;
  const started = performance.now();
  const res = await (opts.fetch ?? fetch)(`${target.baseUrl.replace(/\/$/, '')}/v1${path}`, {
    method,
    redirect: 'error',
    signal: AbortSignal.timeout(opts.timeoutMs ?? 10_000),
    headers: {
      Accept: 'application/json',
      ...(opts.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(key === null ? {} : { 'X-Api-Key': key }),
      ...(opts.idempotencyKey ? { 'Idempotency-Key': opts.idempotencyKey } : {}),
    },
    ...(opts.body === undefined ? {} : { body: JSON.stringify(opts.body) }),
  });
  const text = await res.text();
  if (text.length > MAX_BYTES) throw new Error('The answer is larger than 1 MB');
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    // Not JSON; the checks say so.
  }
  return { status: res.status, body, ms: performance.now() - started };
}
