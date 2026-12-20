'use client';

import type { SafetyNumber } from '@scarride/config';
import { MessageSquareWarning, Phone, ShieldAlert, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import {
  cleanPhone,
  CONTACTS_CHANGED,
  deleteContact,
  listContacts,
  MAX_CONTACTS,
  putContact,
  smsLink,
  type TrustedContact,
} from '@/lib/safety/contacts';
import { Sheet } from '../Sheet';

export function useContacts(): TrustedContact[] | null {
  const [all, setAll] = useState<TrustedContact[] | null>(null);
  useEffect(() => {
    const look = () => listContacts().then(setAll, () => setAll([]));
    void look();
    window.addEventListener(CONTACTS_CHANGED, look);
    return () => window.removeEventListener(CONTACTS_CHANGED, look);
  }, []);
  return all;
}

export function Contacts() {
  const t = useTranslations('safety');
  const all = useContacts();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [problem, setProblem] = useState<'' | 'bad-phone' | 'failed'>('');

  async function add(e: FormEvent) {
    e.preventDefault();
    const number = cleanPhone(phone);
    if (!number || !name.trim()) return setProblem('bad-phone');
    try {
      await putContact({ id: crypto.randomUUID(), name: name.trim().slice(0, 60), phone: number });
      setName('');
      setPhone('');
      setProblem('');
    } catch {
      setProblem('failed');
    }
  }
  const field = 'mt-1 block h-11 w-full rounded-md border border-line bg-bg px-3';
  return (
    <div className="space-y-3" data-testid="contacts">
      <ul className="m-0 list-none space-y-2 p-0">
        {all?.map((c) => (
          <li
            key={c.id}
            className="flex items-center justify-between gap-3 rounded-md border border-line px-3 py-1"
            data-testid="trusted"
          >
            <span>
              {c.name}, {c.phone}
            </span>
            <button
              type="button"
              onClick={() => void deleteContact(c.id)}
              className="grid size-11 place-items-center rounded-md hover:bg-surface-2"
              aria-label={t('remove', { name: c.name })}
            >
              <Trash2 aria-hidden size={17} />
            </button>
          </li>
        ))}
      </ul>
      {(all?.length ?? 0) < MAX_CONTACTS && (
        <form
          onSubmit={(e) => void add(e)}
          className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
        >
          <label className="block text-sm font-medium">
            {t('name')}
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={60}
              autoComplete="off"
              className={field}
              data-testid="trusted-name"
            />
          </label>
          <label className="block text-sm font-medium">
            {t('phone')}
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              maxLength={20}
              autoComplete="off"
              className={field}
              data-testid="trusted-phone"
            />
          </label>
          <button
            type="submit"
            className="h-11 rounded-md bg-primary px-4 font-semibold text-on-primary"
            data-testid="trusted-add"
          >
            {t('add')}
          </button>
        </form>
      )}
      <p role="alert" className="text-danger empty:hidden">
        {problem && t(problem)}
      </p>
      <p className="text-sm text-ink-muted">{t('contactsNote')}</p>
    </div>
  );
}

/** SOS: call 112, or a ready message to the trusted contacts. The rider presses send. */
export function SosButton({
  number,
  demo,
  className,
  size = 22,
}: {
  number: SafetyNumber;
  demo: boolean;
  className: string;
  size?: number;
}) {
  const t = useTranslations('safety');
  const common = useTranslations('common');
  const lang = useLocale() === 'hi' ? 'hi' : 'en';
  const contacts = useContacts();
  const [open, setOpen] = useState(false);
  const [where, setWhere] = useState<'' | 'looking' | 'none' | [number, number]>('');

  // The position is looked up only once the sheet is open, and only goes into the message.
  useEffect(() => {
    if (!open) return;
    if (!('geolocation' in navigator)) return setWhere('none');
    setWhere('looking');
    navigator.geolocation.getCurrentPosition(
      (p) => setWhere([p.coords.latitude, p.coords.longitude]),
      () => setWhere('none'),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 15_000 },
    );
  }, [open]);

  const place = Array.isArray(where)
    ? t('messageAt', {
        link: `https://www.openstreetmap.org/?mlat=${where[0].toFixed(5)}&mlon=${where[1].toFixed(5)}#map=17/${where[0].toFixed(5)}/${where[1].toFixed(5)}`,
      })
    : '';
  const message = `${t('message')} ${place}`.trim();

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className} data-testid="sos">
        <ShieldAlert aria-hidden size={size} />
        {t('sos')}
      </button>
      <Sheet
        open={open}
        onOpenChange={setOpen}
        title={t('sosTitle')}
        closeLabel={common('close')}
        testId="sos-sheet"
      >
        <div className="mx-auto max-w-lg space-y-3">
          {demo && (
            <p className="rounded-md bg-chip-demo-bg px-3 py-2 text-sm font-medium text-chip-demo">
              {t('demoReal')}
            </p>
          )}
          <a
            href={`tel:${number.number}`}
            className="flex min-h-16 items-center justify-center gap-3 rounded-lg bg-danger px-4 text-xl font-bold text-bg no-underline"
            data-testid="sos-call"
          >
            <Phone aria-hidden size={24} />
            {t('call', { number: number.number })}
          </a>
          <p className="text-center text-sm">{number.name[lang]}</p>
          {contacts?.length ? (
            <a
              href={smsLink(
                contacts.map((c) => c.phone),
                message,
              )}
              className="flex min-h-14 items-center justify-center gap-3 rounded-lg border-2 border-line px-4 text-center font-semibold text-ink no-underline hover:bg-surface-2"
              data-testid="sos-message"
            >
              <MessageSquareWarning aria-hidden size={20} />
              {t('messageTo', { names: contacts.map((c) => c.name).join(', ') })}
            </a>
          ) : (
            <p className="text-sm">
              {t('noContacts')}{' '}
              <Link href="/safety#contacts" onClick={() => setOpen(false)}>
                {t('addContacts')}
              </Link>
            </p>
          )}
          <p role="status" className="text-sm text-ink-muted" data-testid="sos-where">
            {t(Array.isArray(where) ? 'where.found' : `where.${where || 'looking'}`)}
          </p>
          <p className="text-sm text-ink-muted">{t('sosNote')}</p>
        </div>
      </Sheet>
    </>
  );
}
