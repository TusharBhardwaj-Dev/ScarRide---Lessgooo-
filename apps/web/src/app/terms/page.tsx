import { getTranslations } from 'next-intl/server';
import { Page } from '@/components/Page';

export async function generateMetadata() {
  return { title: (await getTranslations('terms'))('title') };
}

export default async function TermsPage() {
  const t = await getTranslations('terms');
  const common = await getTranslations('common');
  return (
    <Page title={t('title')} note={common('draftNotice')}>
      <p>{t('p1')}</p>
      <p>{t('p2')}</p>
      <p>{t('p3')}</p>
    </Page>
  );
}
