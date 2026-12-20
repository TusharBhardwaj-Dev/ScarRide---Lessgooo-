import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { Journeys } from '@/components/demo/Journeys';
import { Page } from '@/components/Page';
import { getRuntime, publicApiUrl } from '@/lib/server';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('journeys'))('title'), robots: { index: false } };
}
export const dynamic = 'force-dynamic';

/** Scripted demo journeys (brief §9.2). Demo mode only. */
export default async function DemoPage() {
  if (getRuntime().appMode !== 'demo') notFound();
  const t = await getTranslations('journeys');
  return (
    <Page title={t('title')} note={t('intro')}>
      <Journeys apiUrl={publicApiUrl()} />
    </Page>
  );
}
