import { getTranslations } from 'next-intl/server';
import { Page } from '@/components/Page';

export async function generateMetadata() {
  return { title: (await getTranslations('attributions'))('title') };
}

export default async function AttributionsPage() {
  const t = await getTranslations('attributions');
  return (
    <Page title={t('title')}>
      <h2>{t('dataTitle')}</h2>
      <p>{t('data')}</p>
      <h2>{t('softwareTitle')}</h2>
      <p>{t('software')}</p>
    </Page>
  );
}
