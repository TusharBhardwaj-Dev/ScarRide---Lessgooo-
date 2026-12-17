import { getTranslations } from 'next-intl/server';
import { ContactDetails } from '@/components/ContactDetails';
import { Page } from '@/components/Page';
import { getContact } from '@/lib/server';

export async function generateMetadata() {
  return { title: (await getTranslations('partners'))('title') };
}

export default async function PartnersPage() {
  const t = await getTranslations('partners');
  const tc = await getTranslations('contact');
  return (
    <Page title={t('title')}>
      <p>{t('intro')}</p>
      <h2>{t('whoTitle')}</h2>
      <ul className="list-disc space-y-1 pl-5">
        {(['transit', 'mobility', 'rail', 'maps', 'cities'] as const).map((k) => (
          <li key={k}>{t(k)}</li>
        ))}
      </ul>
      <h2>{t('promiseTitle')}</h2>
      <p>{t('promise')}</p>
      <h2>{t('contactTitle')}</h2>
      <ContactDetails contact={getContact()} phoneLabel={tc('phone')} emailLabel={tc('email')} />
    </Page>
  );
}
