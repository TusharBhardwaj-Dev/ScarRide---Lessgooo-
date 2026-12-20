import { getTranslations } from 'next-intl/server';
import { ContactDetails } from '@/components/ContactDetails';
import { Page } from '@/components/Page';
import { SupportInfo } from '@/components/SupportInfo';
import { getContact, getRuntime } from '@/lib/server';

export async function generateMetadata() {
  return { title: (await getTranslations('help'))('title') };
}

export default async function HelpPage() {
  const t = await getTranslations('help');
  const tc = await getTranslations('contact');
  const contact = getContact();
  return (
    <Page title={t('title')}>
      <p>{t('intro')}</p>
      <div className="mt-4">
        <ContactDetails contact={contact} phoneLabel={tc('phone')} emailLabel={tc('email')} />
      </div>
      <h2>{t('faqTitle')}</h2>
      <div className="space-y-2">
        {(['1', '2', '3', '4', '5', '6', '7'] as const).map((n) => (
          <details key={n} className="rounded-md border border-line p-3">
            <summary className="cursor-pointer font-medium">{t(`q${n}`)}</summary>
            <p className="mt-2">{t(`a${n}`)}</p>
          </details>
        ))}
      </div>
      <h2>{t('supportTitle')}</h2>
      <SupportInfo mode={getRuntime().appMode} version={process.env.APP_VERSION ?? 'local'} />
    </Page>
  );
}
