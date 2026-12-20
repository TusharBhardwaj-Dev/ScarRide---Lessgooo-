import { getTranslations } from 'next-intl/server';
import { Page } from '@/components/Page';
import { SavedTripsLink } from '@/components/saved/SavedTripsLink';

export async function generateMetadata() {
  return { title: (await getTranslations('offline'))('title') };
}

export default async function OfflinePage() {
  const t = await getTranslations('offline');
  return (
    <Page title={t('title')}>
      <p>{t('body')}</p>
      <SavedTripsLink />
    </Page>
  );
}
