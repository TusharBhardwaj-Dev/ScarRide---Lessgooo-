import { NextResponse, type NextRequest } from 'next/server';

/** Hosts of the Google map, which the API may hand out (profile G). Scripts load by nonce. */
const GOOGLE = 'https://*.googleapis.com https://*.gstatic.com';

/**
 * The content security policy. Every page gets a new nonce, and only scripts that carry it, or
 * that such a script loads, may run. Text a visitor types can therefore never become a script.
 * Styles allow inline use: line colours are style attributes, and both maps add styles.
 */
export function policy(nonce: string, apiOrigin: string, dev: boolean): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com`,
    `img-src 'self' data: blob: ${apiOrigin} ${GOOGLE}`,
    `font-src 'self' https://fonts.gstatic.com`,
    `connect-src 'self' ${apiOrigin} ${GOOGLE}${dev ? ' ws:' : ''}`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "frame-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64');
  const api = new URL(process.env.PUBLIC_API_URL ?? 'http://localhost:4000').origin;
  const csp = policy(nonce, api, process.env.NODE_ENV === 'development');
  const headers = new Headers(request.headers);
  headers.set('x-nonce', nonce);
  // Next.js reads the nonce from here and puts it on its own scripts.
  headers.set('content-security-policy', csp);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set('Content-Security-Policy', csp);
  // Decided when the server runs, unlike next.config.ts, whose headers are fixed by the build.
  if (['production', 'staging'].includes(process.env.DEPLOY_ENV ?? ''))
    res.headers.set('Strict-Transport-Security', 'max-age=31536000');
  return res;
}

/** Pages only: files need no policy of their own. */
export const config = {
  matcher: ['/((?!_next/static|_next/image|brand/|vendor/|sw.js|.*\\.(?:png|svg|ico|js|css)$).*)'],
};
