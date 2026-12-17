import type { MetadataRoute } from 'next';
import { brand, light } from '@scarride/design-tokens';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'ScarRide - Lessgooo!',
    short_name: 'ScarRide',
    description: 'Plan journeys across India by metro, bus, train, auto and cab.',
    id: '/',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: light.bg,
    theme_color: brand.navy,
    lang: 'en-IN',
    categories: ['travel', 'navigation'],
    // Supplied logo files, unchanged. A maskable variant waits on owner approval (plan Q2).
    icons: [
      { src: '/brand/logo_192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/brand/logo_512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/brand/logo.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    ],
  };
}
