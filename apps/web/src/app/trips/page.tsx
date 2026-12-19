import { getTranslations } from 'next-intl/server';
import { Page } from '@/components/Page';
import { SavedTrips } from '@/components/saved/SavedTrips';
import { publicApiUrl } from '@/lib/server';

export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  return { title: (await getTranslations('saved'))('title') };
}

/** Saved trips (R9). Everything shown comes from the phone itself. */
export default async function TripsPage() {
  const t = await getTranslations('saved');
  return (
    <Page title={t('title')} note={t('intro')}>
      <SavedTrips apiUrl={publicApiUrl()} />
    </Page>
  );
}
