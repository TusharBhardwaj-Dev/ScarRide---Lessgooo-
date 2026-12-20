import { ConfigError, type Runtime } from '@scarride/config';
import { RateLimiter } from '@scarride/map-platform';
import type { FastifyInstance } from 'fastify';
import { isAdminToken } from './admin.js';

type Env = Record<string, string | undefined>;

/** Bytes. The largest honest request is an organization's schedule, far below this. */
export const BODY_LIMIT = 128 * 1024;
/** Milliseconds a visitor may take to send a request. */
export const REQUEST_TIMEOUT = 15_000;
const WRONG_TOKENS_PER_MINUTE = 10;

/**
 * How many proxies of ours stand in front (TRUST_PROXY=1, 2 …). A number, never "all": with "all"
 * anyone can send their own X-Forwarded-For and get a fresh rate limit with every request.
 */
export function trustedProxies(env: Env): false | ((address: string, hop: number) => boolean) {
  const n = Number(env.TRUST_PROXY ?? 0);
  if (!Number.isInteger(n) || n < 0 || n > 5)
    throw new ConfigError('TRUST_PROXY must be the number of proxies in front, 0 to 5');
  return n > 0 && ((_address, hop) => hop < n);
}

/** A public server must not start with settings meant for this computer. */
export function checkPublicSettings(env: Env, runtime: Runtime) {
  if (runtime.deployEnv !== 'production' && runtime.deployEnv !== 'staging') return;
  const wrong: string[] = [];
  if (env.ADMIN_TOKEN !== undefined && env.ADMIN_TOKEN.length < 32)
    wrong.push('ADMIN_TOKEN must have at least 32 characters (or be left out)');
  const origins = (env.WEB_ORIGINS ?? '').split(',').map((s) => s.trim());
  if (!origins.every((o) => /^https:\/\/[^/*]+$/.test(o)))
    wrong.push('WEB_ORIGINS must list the site addresses, each with https and no path');
  if (!env.SCARRIDE_STATE_DIR)
    wrong.push('SCARRIDE_STATE_DIR must be set, or the audit log is lost at every restart');
  if (wrong.length)
    throw new ConfigError(`Refusing to start (${runtime.deployEnv}): ${wrong.join('; ')}.`);
}

/** Security headers, a limit for everything that isn't a plain read, and no guessing of tokens. */
export function harden(http: FastifyInstance, env: Env, runtime: Runtime, writesPerMinute: number) {
  const writes = new RateLimiter(writesPerMinute, 60_000);
  const wrongTokens = new RateLimiter(WRONG_TOKENS_PER_MINUTE, 60_000);
  const isPublic = runtime.deployEnv === 'production' || runtime.deployEnv === 'staging';

  http.addHook('onRequest', (req, reply, next) => {
    void reply.headers({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      // Answers are data. If a browser ever opens one as a page, it may do nothing.
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
      ...(isPublic ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}),
    });
    const path = req.url.split('?')[0] ?? '';
    const data = path.startsWith('/v1/') || path.startsWith('/partner-sandbox/');
    // Plans and places say where someone goes: no shared cache may keep them.
    if (data) void reply.header('Cache-Control', 'no-store');

    const token = req.headers['x-admin-token'];
    const guessing =
      token !== undefined && !(typeof token === 'string' && isAdminToken(env, token));
    const reads = ['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    const now = Date.now();
    if (
      (guessing && !wrongTokens.allow(req.ip, now)) ||
      (data && !reads && !writes.allow(req.ip, now))
    )
      void reply
        .status(429)
        .header('Retry-After', '60')
        .send({ code: 'rate-limited', message: 'Too many requests. Try again in a minute.' });
    else next();
  });
}
