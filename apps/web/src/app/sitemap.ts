import type { MetadataRoute } from 'next';
import { citySlug } from '@/lib/cities';
import { getPopularRoutes, getRegions, siteUrl } from '@/lib/server';

export const dynamic = 'force-dynamic';

const PAGES = [
  '',
  '/trains',
  '/metro',
  '/alerts',
  '/meet',
  '/kits',
  '/safety',
  '/coverage',
  '/trust',
];
const MORE = ['/commute', '/help', '/partners', '/limits', '/privacy', '/terms', '/attributions'];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  return [
    ...[...PAGES, ...MORE].map((p) => ({ url: `${base}${p}` })),
    ...getRegions().regions.map((r) => ({ url: `${base}/cities/${citySlug(r.id)}` })),
    ...(await getPopularRoutes()).map((r) => ({
      url: `${base}/cities/${citySlug(r.region)}/${r.id}`,
      changeFrequency: 'daily' as const,
    })),
  ];
}
