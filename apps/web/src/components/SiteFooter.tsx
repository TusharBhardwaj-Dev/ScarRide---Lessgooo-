import { getTranslations } from 'next-intl/server';
import type { Contact } from '@scarride/config';
import { Logo } from './Logo';
import { ContactDetails, FooterLinks, type FooterLink } from './ContactDetails';

export async function footerLinks(contact: Contact): Promise<FooterLink[]> {
  const t = await getTranslations('common');
  return [
    { href: contact.links.privacy, label: t('privacy') },
    { href: contact.links.terms, label: t('terms') },
    { href: contact.links.help, label: t('help') },
    { href: contact.links.limits, label: t('limits') },
    { href: contact.links.attributions, label: t('attributions') },
  ];
}

/** Desktop/tablet footer. On phones the ContactBar in MobileDock takes its place. */
export async function SiteFooter({ contact }: { contact: Contact }) {
  const t = await getTranslations('contact');
  const tc = await getTranslations('common');
  const links = await footerLinks(contact);
  return (
    <footer className="hidden border-t border-line bg-surface lg:block" data-testid="site-footer">
      <div className="mx-auto grid max-w-6xl gap-8 px-8 py-8 md:grid-cols-[1fr_auto]">
        <div>
          <h2 className="mb-3 text-base font-semibold">{t('title')}</h2>
          <ContactDetails contact={contact} phoneLabel={t('phone')} emailLabel={t('email')} />
        </div>
        <div className="flex flex-col gap-4 md:items-end">
          <FooterLinks links={links} />
          <div className="flex items-center gap-2 text-sm text-ink-muted">
            <Logo size={24} alt={tc('brandAlt')} />
            <span>{t('rights', { year: new Date().getFullYear() })}</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
