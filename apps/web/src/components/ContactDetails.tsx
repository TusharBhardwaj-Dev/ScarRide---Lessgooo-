import { Mail, Phone } from 'lucide-react';
import Link from 'next/link';
import type { Contact } from '@scarride/config';

export function ContactDetails({
  contact,
  phoneLabel,
  emailLabel,
}: {
  contact: Contact;
  phoneLabel: string;
  emailLabel: string;
}) {
  return (
    <ul className="space-y-2" data-testid="contact-details">
      <li className="flex items-center gap-2">
        <Phone aria-hidden size={18} className="text-ink-muted" />
        <span className="sr-only">{phoneLabel}: </span>
        <a href={`tel:${contact.phone.e164}`} className="font-medium" data-testid="contact-phone">
          {contact.phone.display}
        </a>
      </li>
      <li className="flex items-center gap-2">
        <Mail aria-hidden size={18} className="text-ink-muted" />
        <span className="sr-only">{emailLabel}: </span>
        <a
          href={`mailto:${contact.email}`}
          className="font-medium break-all"
          data-testid="contact-email"
        >
          {contact.email}
        </a>
      </li>
    </ul>
  );
}

export interface FooterLink {
  href: string;
  label: string;
}

export function FooterLinks({ links }: { links: FooterLink[] }) {
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
      {links.map((l) => (
        <li key={l.href}>
          <Link href={l.href}>{l.label}</Link>
        </li>
      ))}
    </ul>
  );
}
