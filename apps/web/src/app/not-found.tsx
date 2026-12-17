import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { Logo } from '@/components/Logo';

export default async function NotFound() {
  const t = await getTranslations('notFound');
  const tc = await getTranslations('common');
  return (
    <div
      className="mx-auto flex w-full max-w-md flex-col items-center px-4 py-16 text-center"
      data-testid="not-found"
    >
      <Logo size={72} alt={tc('brandAlt')} />
      <h1 className="mt-4 text-2xl font-bold">{t('title')}</h1>
      <p className="mt-2 text-ink-muted">{t('body')}</p>
      <Link
        href="/"
        className="mt-6 inline-flex h-11 items-center rounded-md bg-primary px-5 font-semibold text-on-primary no-underline"
      >
        {t('home')}
      </Link>
    </div>
  );
}
