import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';
import { resolveRuntime } from '@scarride/config';

// Fail the build/start early if the mode combination is not allowed (ADR-004 §2).
resolveRuntime();
const isPublic = ['production', 'staging'].includes(process.env.DEPLOY_ENV ?? '');
if (isPublic)
  for (const name of ['SITE_URL', 'PUBLIC_API_URL'])
    if (!process.env[name]?.startsWith('https://'))
      throw new Error(`Refusing to start: ${name} must be an https address on a public server.`);

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=(self)' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
];

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  serverExternalPackages: ['@scarride/config'],
  async rewrites() {
    return [{ source: '/favicon.ico', destination: '/brand/logo.ico' }];
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default createNextIntlPlugin('./src/i18n/request.ts')(config);
