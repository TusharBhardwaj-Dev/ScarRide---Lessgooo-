import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { Suspense } from 'react';
import { Commute } from '@/components/commute/Commute';
import { Page } from '@/components/Page';
import { getRuntime, publicApiUrl } from '@/lib/server';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('commute'))('title') };
}
export const dynamic = 'force-dynamic';

/** Employer and campus shuttles, for their members (R17). */
export default async function CommutePage() {
  const t = await getTranslations('commute');
  return (
    <Page title={t('title')} note={t('intro')}>
      <Suspense>
        <Commute apiUrl={publicApiUrl()} />
      </Suspense>
      {getRuntime().appMode === 'demo' && <p className="mt-6">{t('demoCode')}</p>}
      <p className="mt-6">
        <Link href="/commute/manage">{t('manage')}</Link>
      </p>
    </Page>
  );
}
