'use client';

import { CarTaxiFront, TicketX, TramFront, Trash2 } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import { followTicket, TripApiError } from '@/lib/trip/api';
import { deleteTicket, putTicket, type KeptTicket } from '@/lib/tickets/store';
import { SourceChip } from '../SourceChip';
import { useMoney } from '../trip/TransitResults';
import { QrCode } from './QrCode';

const button =
  'inline-flex min-h-11 items-center gap-1.5 rounded-md border border-line px-3 text-sm font-medium hover:bg-surface-2 disabled:opacity-70';

/** A ticket from the mock network. It says on its face, its code and its edge that it isn't real. */
export function TicketCard({
  ticket: k,
  apiUrl,
  onChange,
}: {
  ticket: KeptTicket;
  apiUrl: string;
  onChange: (t: KeptTicket | null) => void;
}) {
  const t = useTranslations('tickets');
  const f = useFormatter();
  const money = useMoney();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const over = !!k.validTo && Date.parse(k.validTo) < Date.now();
  const state = k.status === 'active' && over ? 'ended' : k.status;
  const Icon = k.kind === 'cab' ? CarTaxiFront : TramFront;

  async function cancel() {
    setBusy(true);
    setProblem(null);
    try {
      const next = { ...k, ...(await followTicket(apiUrl, k.id, 'cancel')) };
      await putTicket(next);
      onChange(next);
    } catch (e) {
      setProblem(e instanceof TripApiError && e.code === 'gone' ? t('gone') : t('failed'));
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    await deleteTicket(k.id);
    onChange(null);
  }

  return (
    <article
      className="overflow-hidden rounded-lg border-2 border-dashed border-chip-demo bg-surface"
      aria-label={t('ticketLabel', { from: k.from, to: k.to })}
      data-testid="ticket"
      data-status={state}
    >
      <p
        className="m-0 max-w-none bg-chip-demo-bg px-3 py-2 text-center text-sm font-bold text-chip-demo"
        data-testid="ticket-note"
      >
        {t('notValid')}
      </p>
      <div className="grid gap-4 p-4 sm:grid-cols-[1fr_11rem]">
        <div className="min-w-0 space-y-1 text-sm">
          <p className="m-0 flex flex-wrap items-center gap-2 text-base font-semibold">
            <Icon aria-hidden size={18} />
            {k.seller}
            <SourceChip provenance="demo" />
          </p>
          <p className="m-0">{t('route', { from: k.from, to: k.to })}</p>
          <p className="m-0">
            {k.kind === 'metro' ? t('count', { count: k.count }) : t('oneRide')} ·{' '}
            <span className="font-semibold">{money(k.total.value ?? 0)}</span> ·{' '}
            {t(`payment.${k.payment}`)}
          </p>
          <p className="m-0" data-testid="ticket-status">
            {t(`status.${state}`)}
            {state === 'active' &&
              k.validTo &&
              ` · ${t('until', { time: f.dateTime(new Date(k.validTo), { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }) })}`}
          </p>
          <p className="m-0 text-xs text-ink-muted">{k.id}</p>
          {problem && (
            <p role="alert" className="m-0 text-danger">
              {problem}
            </p>
          )}
          <div className="flex flex-wrap gap-2 pt-2">
            {state === 'active' && (
              <button
                type="button"
                className={button}
                disabled={busy}
                onClick={() => void cancel()}
                data-testid="cancel-ticket"
              >
                <TicketX aria-hidden size={15} />
                {busy ? t('cancelling') : t('cancel')}
              </button>
            )}
            {state !== 'active' && (
              <button
                type="button"
                className={button}
                onClick={() => void remove()}
                data-testid="delete-ticket"
              >
                <Trash2 aria-hidden size={15} />
                {t('remove')}
              </button>
            )}
          </div>
        </div>
        {k.code && state === 'active' && (
          <figure className="relative m-0 mx-auto w-44">
            <QrCode text={k.code} label={t('qrLabel')} />
            {/* Across the code on purpose: a screenshot of it alone still says what it is. */}
            <figcaption className="mt-1 text-center text-xs font-semibold text-chip-demo">
              {t('qrCaption')}
            </figcaption>
          </figure>
        )}
      </div>
    </article>
  );
}
