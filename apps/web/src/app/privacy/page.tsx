import { getTranslations } from 'next-intl/server';
import { ContactDetails } from '@/components/ContactDetails';
import { Page } from '@/components/Page';
import { getContact } from '@/lib/server';

export async function generateMetadata() {
  return { title: (await getTranslations('privacy'))('title') };
}

export default async function PrivacyPage() {
  const t = await getTranslations('privacy');
  const tc = await getTranslations('contact');
  const common = await getTranslations('common');
  return (
    <Page title={t('title')} note={common('draftNotice')}>
      <h2>{t('nowTitle')}</h2>
      <p>{t('now')}</p>
      <h2>{t('laterTitle')}</h2>
      <p>{t('later')}</p>
      <h2>{t('grievanceTitle')}</h2>
      <p>{t('grievance')}</p>
      <div className="mt-3">
        <ContactDetails contact={getContact()} phoneLabel={tc('phone')} emailLabel={tc('email')} />
      </div>
    </Page>
  );
}
