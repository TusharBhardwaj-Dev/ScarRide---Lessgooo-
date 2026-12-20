import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AlertsPage } from '@/components/alerts/AlertsPage';
import { Page } from '@/components/Page';
import { getRegions, publicApiUrl } from '@/lib/server';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('alerts'))('title') };
}
export const dynamic = 'force-dynamic';

export default async function Alerts() {
  const t = await getTranslations('alerts');
  const { regions, defaultId } = getRegions();
  return (
    <Page title={t('title')} note={t('intro')}>
      <AlertsPage apiUrl={publicApiUrl()} regions={regions} defaultRegionId={defaultId} />
    </Page>
  );
}
