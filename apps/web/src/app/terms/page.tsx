import { getTranslations } from 'next-intl/server';
import { Page } from '@/components/Page';

const SECTIONS = [
  'service',
  'accuracy',
  'safety',
  'price',
  'partners',
  'use',
  'data',
  'liability',
  'law',
] as const;

export async function generateMetadata() {
  return { title: (await getTranslations('terms'))('title') };
}

export default async function TermsPage() {
  const t = await getTranslations('terms');
  const common = await getTranslations('common');
  return (
    <Page title={t('title')} note={common('draftNotice')}>
      {SECTIONS.map((s) => (
        <section key={s}>
          <h2>{t(`${s}.title`)}</h2>
          <p>{t(`${s}.text`)}</p>
        </section>
      ))}
    </Page>
  );
}
