import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Page } from '@/components/Page';
import { SharedTripView } from '@/components/share/SharedTripView';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('share'))('pageTitle'), robots: { index: false } };
}

export default async function SharedPage() {
  const t = await getTranslations('share');
  return (
    <Page title={t('pageTitle')}>
      <SharedTripView />
    </Page>
  );
}
