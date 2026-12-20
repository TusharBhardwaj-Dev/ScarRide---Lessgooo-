'use client';

import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { listTickets, type KeptTicket } from '@/lib/tickets/store';
import { TicketCard } from './TicketCard';

export function MyTickets({ apiUrl }: { apiUrl: string }) {
  const t = useTranslations('tickets');
  const [tickets, setTickets] = useState<KeptTicket[] | 'loading' | 'broken'>('loading');
  useEffect(() => {
    listTickets().then(setTickets, () => setTickets('broken'));
  }, []);
  if (typeof tickets === 'string') return <p aria-live="polite">{t(tickets)}</p>;
  if (!tickets.length)
    return (
      <p data-testid="no-tickets">
        {t('none')} <Link href="/">{t('planOne')}</Link>
      </p>
    );
  return (
    <div className="space-y-4" data-testid="my-tickets">
      {tickets.map((k) => (
        <TicketCard
          key={k.id}
          ticket={k}
          apiUrl={apiUrl}
          onChange={(next) =>
            setTickets(tickets.flatMap((x) => (x.id !== k.id ? [x] : next ? [next] : [])))
          }
        />
      ))}
    </div>
  );
}
