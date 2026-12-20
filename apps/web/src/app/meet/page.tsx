import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { MeetForm } from '@/components/meet/MeetForm';
import { Page } from '@/components/Page';
import { getRegions, publicApiUrl } from '@/lib/server';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('meet'))('title') };
}
export const dynamic = 'force-dynamic';

/** Meet in the middle (R10). */
export default async function MeetPage() {
  const t = await getTranslations('meet');
  const { regions, defaultId } = getRegions();
  return (
    <Page title={t('title')} note={t('intro')}>
      <MeetForm apiUrl={publicApiUrl()} regions={regions} defaultRegionId={defaultId} />
    </Page>
  );
}
