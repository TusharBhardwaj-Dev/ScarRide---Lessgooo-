import { getTranslations } from 'next-intl/server';
import { Page } from '@/components/Page';

export default async function OfflinePage() {
  const t = await getTranslations('offline');
  return (
    <Page title={t('title')}>
      <p>{t('body')}</p>
    </Page>
  );
}
