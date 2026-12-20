import { database } from '../idb';

/** Trusted contacts (R5). They stay in this browser; a message to them is sent by the rider. */
const run = database('sr-contacts', ['contacts']);
export const CONTACTS_CHANGED = 'sr-contacts-changed';

export interface TrustedContact {
  id: string;
  name: string;
  phone: string;
}
export const MAX_CONTACTS = 5;

const changed = () => window.dispatchEvent(new Event(CONTACTS_CHANGED));

/** Indian mobile or landline, or any number with a country code. */
export function cleanPhone(raw: string): string | null {
  const s = raw.replace(/[\s().-]/g, '');
  return /^(\+\d{8,15}|0?\d{10})$/.test(s) ? s : null;
}

export const listContacts = async () =>
  (await run('contacts', 'readonly', (s) => s.getAll())) as TrustedContact[];
export async function putContact(c: TrustedContact) {
  await run('contacts', 'readwrite', (s) => s.put(c));
  changed();
}
export async function deleteContact(id: string) {
  await run('contacts', 'readwrite', (s) => s.delete(id));
  changed();
}

/** Opens the phone's own message app. iPhones and Android want the text attached differently. */
export function smsLink(phones: readonly string[], body: string): string {
  const apple = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent);
  const to = apple ? `/open?addresses=${phones.join(',')}` : phones.join(',');
  return `sms:${to}${apple ? '&' : '?'}body=${encodeURIComponent(body)}`;
}
