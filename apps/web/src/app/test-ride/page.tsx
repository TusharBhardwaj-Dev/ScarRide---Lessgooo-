import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { Page } from '@/components/Page';
import { RideRecorder } from '@/components/ride/RideRecorder';
import { getRuntime } from '@/lib/server';

export async function generateMetadata() {
  return { title: (await getTranslations('testRide'))('title'), robots: { index: false } };
}

/** GPS recorder for the Phase 5 test rides. Exists only where RIDE_RECORDER=1. */
export default async function TestRidePage() {
  if (!getRuntime().rideRecorder) notFound();
  const t = await getTranslations('testRide');
  return (
    <Page title={t('title')} note={t('intro')}>
      <RideRecorder />
    </Page>
  );
}
