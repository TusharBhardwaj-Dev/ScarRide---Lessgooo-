'use client';

import { CircleUserRound, House, LifeBuoy, Phone } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import type { Contact, SafetyNumber } from '@scarride/config';
import { ContactDetails, FooterLinks, type FooterLink } from './ContactDetails';
import { NavMenu } from './NavMenu';
import { SosButton } from './safety/Safety';
import { Sheet } from './Sheet';

/**
 * Phones only: a compact "Contact us" bar sitting above the bottom navigation
 * (brief §4.5), and the account sheet holding the full menu (brief §4.4).
 */
export function MobileDock({
  contact,
  links,
  signedIn,
  admin = false,
  accountLabel,
  sos,
  demo,
}: {
  contact: Contact;
  links: FooterLink[];
  signedIn: boolean;
  admin?: boolean;
  accountLabel: string;
  sos: SafetyNumber;
  demo: boolean;
}) {
  const t = useTranslations('common');
  const tc = useTranslations('contact');
  const pathname = usePathname();
  const [contactOpen, setContactOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  // Close the account sheet when the user signs in or out.
  const [lastSignedIn, setLastSignedIn] = useState(signedIn);
  if (lastSignedIn !== signedIn) {
    setLastSignedIn(signedIn);
    setAccountOpen(false);
  }

  const tab =
    'flex flex-1 flex-col items-center justify-center gap-0.5 text-xs text-ink-muted aria-[current=page]:text-ink aria-[current=page]:font-semibold';

  return (
    <div className="fixed inset-x-0 bottom-0 z-30 lg:hidden" data-testid="mobile-dock">
      <button
        type="button"
        onClick={() => setContactOpen(true)}
        className="flex h-10 w-full items-center justify-center gap-2 border-t border-line bg-surface text-sm font-medium text-ink"
        data-testid="contact-bar"
      >
        <Phone aria-hidden size={16} />
        {tc('bar')}
      </button>
      <nav
        aria-label={t('menu')}
        className="flex min-h-14 border-t border-line bg-bg pb-[env(safe-area-inset-bottom)]"
        style={{ height: 'calc(56px + env(safe-area-inset-bottom))' }}
      >
        <Link href="/" className={tab} aria-current={pathname === '/' ? 'page' : undefined}>
          <House aria-hidden size={22} />
          {t('home')}
        </Link>
        <Link href="/help" className={tab} aria-current={pathname === '/help' ? 'page' : undefined}>
          <LifeBuoy aria-hidden size={22} />
          {t('help')}
        </Link>
        <SosButton
          number={sos}
          demo={demo}
          className="flex flex-1 flex-col items-center justify-center gap-0.5 text-xs font-bold text-danger"
        />
        <button
          type="button"
          className={tab}
          onClick={() => setAccountOpen(true)}
          data-testid="account-button"
        >
          <CircleUserRound aria-hidden size={22} />
          {t('account')}
        </button>
      </nav>

      <Sheet
        open={contactOpen}
        onOpenChange={setContactOpen}
        title={tc('title')}
        closeLabel={t('close')}
        testId="contact-sheet"
      >
        <ContactDetails contact={contact} phoneLabel={tc('phone')} emailLabel={tc('email')} />
        <div className="mt-5 border-t border-line pt-4">
          <FooterLinks links={links} />
        </div>
      </Sheet>

      <Sheet
        open={accountOpen}
        onOpenChange={setAccountOpen}
        title={t('account')}
        closeLabel={t('close')}
        testId="account-sheet"
      >
        <p className="mb-3 text-sm text-ink-muted">{accountLabel}</p>
        <div className="min-h-[340px]">
          <NavMenu signedIn={signedIn} admin={admin} onNavigate={() => setAccountOpen(false)} />
        </div>
      </Sheet>
    </div>
  );
}
