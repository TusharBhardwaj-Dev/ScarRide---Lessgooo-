import { getTranslations } from 'next-intl/server';
import { redirect } from 'next/navigation';
import { Logo } from '@/components/Logo';
import { signInDevStub } from '@/lib/actions';
import { getRuntime, getSession } from '@/lib/server';

export async function generateMetadata() {
  return { title: (await getTranslations('signIn'))('title') };
}

export default async function SignInPage() {
  if (await getSession()) redirect('/');
  const t = await getTranslations('signIn');
  const tc = await getTranslations('common');
  const { devAuthStub } = getRuntime();
  return (
    <div className="mx-auto flex w-full max-w-md flex-col items-center px-4 py-12 text-center">
      <Logo size={72} alt={tc('brandAlt')} />
      <h1 className="mt-4 text-2xl font-bold">{t('title')}</h1>
      {devAuthStub ? (
        <>
          <p className="mt-3 text-ink-muted">{t('stubIntro')}</p>
          <form action={signInDevStub} className="mt-6 w-full">
            <button
              type="submit"
              className="h-11 w-full rounded-md bg-primary px-4 font-semibold text-on-primary hover:opacity-90"
              data-testid="dev-sign-in"
            >
              {t('stubButton')}
            </button>
          </form>
        </>
      ) : (
        <p className="mt-3 text-ink-muted">{t('notAvailable')}</p>
      )}
    </div>
  );
}
