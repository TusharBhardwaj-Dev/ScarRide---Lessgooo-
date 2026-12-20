import type { MetadataRoute } from 'next';
import { isIndexed, siteUrl } from '@/lib/server';

export const dynamic = 'force-dynamic';

/** Demo and test servers ask search engines to stay away, so simulated values never end up there. */
export default function robots(): MetadataRoute.Robots {
  if (!isIndexed()) return { rules: { userAgent: '*', disallow: '/' } };
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/admin', '/commute/manage', '/shared', '/sign-in', '/trips', '/tickets'],
    },
    sitemap: `${siteUrl()}/sitemap.xml`,
  };
}
