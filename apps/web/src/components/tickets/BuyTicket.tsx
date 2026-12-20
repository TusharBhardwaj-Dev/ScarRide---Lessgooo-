'use client';

import { FlaskConical, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  confirmTicket,
  offerTicket,
  TripApiError,
  type TicketOffer,
  type TicketWanted,
} from '@/lib/trip/api';
import { putTicket, type KeptTicket } from '@/lib/tickets/store';
import { SourceChip } from '../SourceChip';
import { useMoney } from '../trip/TransitResults';
import { TicketCard } from './TicketCard';

const MAX = 6;

/** Buying on the mock network, Demo mode only. Nothing is paid and nothing personal is asked. */
export function BuyTicket({
  apiUrl,
  sessionId,
  wanted,
}: {
  apiUrl: string;
  sessionId: string;
  wanted: TicketWanted;
}) {
  const t = useTranslations('tickets');
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-dashed border-chip-demo bg-chip-demo-bg px-3 text-sm font-medium text-chip-demo"
        data-testid="buy-ticket"
      >
        <FlaskConical aria-hidden size={15} />
        {wanted.kind === 'cab' ? t('book') : t('buy')}
      </button>
      {open && (
        <Checkout
          apiUrl={apiUrl}
          sessionId={sessionId}
          wanted={wanted}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function Checkout({
  apiUrl,
  sessionId,
  wanted,
  onClose,
}: {
  apiUrl: string;
  sessionId: string;
  wanted: TicketWanted;
  onClose: () => void;
}) {
  const t = useTranslations('tickets');
  const money = useMoney();
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [count, setCount] = useState(1);
  const [offer, setOffer] = useState<TicketOffer | null>(null);
  const [bought, setBought] = useState<KeptTicket | null>(null);
  const [paying, setPaying] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => dialog.current?.showModal(), []);

  const explain = useCallback(
    (e: unknown) => {
      const code = e instanceof TripApiError ? e.code : '';
      setProblem(
        code === 'session-expired'
          ? t('planAgain')
          : code === 'gone'
            ? t('offerGone')
            : t('failed'),
      );
    },
    [t],
  );
  useEffect(() => {
    let gone = false;
    setOffer(null);
    setProblem(null);
    offerTicket(apiUrl, { ...wanted, sessionId, count }).then(
      (o) => !gone && setOffer(o),
      (e: unknown) => !gone && explain(e),
    );
    return () => {
      gone = true;
    };
    // `wanted` is rebuilt on every render; what it says does not change while this is open.
  }, [apiUrl, sessionId, count, attempt]);

  async function pay() {
    if (!offer) return;
    setPaying(true);
    try {
      const ticket = { ...(await confirmTicket(apiUrl, offer.offerId)), boughtAt: Date.now() };
      await putTicket(ticket).catch(() => undefined);
      setBought(ticket);
    } catch (e) {
      explain(e);
    } finally {
      setPaying(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={title}
      onClose={onClose}
      className="m-auto w-[min(100%-2rem,36rem)] rounded-lg bg-bg p-0 text-ink backdrop:bg-black/50"
      data-testid="checkout"
    >
      <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2">
        <h2 id={title} className="m-0 text-lg font-semibold">
          {bought ? t('done') : wanted.kind === 'cab' ? t('bookTitle') : t('buyTitle')}
        </h2>
        <button
          type="button"
          onClick={() => dialog.current?.close()}
          className="grid size-11 place-items-center rounded-md hover:bg-surface-2"
          aria-label={t('close')}
          data-testid="close-checkout"
        >
          <X aria-hidden size={20} />
        </button>
      </div>
      <div className="space-y-3 p-4 text-sm">
        {bought ? (
          <>
            <TicketCard
              ticket={bought}
              apiUrl={apiUrl}
              onChange={(k) => (k ? setBought(k) : dialog.current?.close())}
            />
            <p className="m-0">
              <Link href="/tickets" className="text-link underline">
                {t('seeAll')}
              </Link>
            </p>
          </>
        ) : (
          <>
            <p className="m-0 rounded-md bg-chip-demo-bg px-3 py-2 font-medium text-chip-demo">
              {t('simulated')}
            </p>
            <p className="m-0">{t('route', { from: wanted.from.name, to: wanted.to.name })}</p>
            {wanted.kind === 'metro' && (
              <label className="flex items-center gap-2">
                {t('howMany')}
                <select
                  value={count}
                  onChange={(e) => setCount(Number(e.target.value))}
                  className="h-11 rounded-md border border-line bg-bg px-2"
                  data-testid="ticket-count"
                >
                  {Array.from({ length: MAX }, (_, i) => (
                    <option key={i} value={i + 1}>
                      {i + 1}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div aria-live="polite">
              {problem ? (
                <p role="alert" className="m-0 text-danger" data-testid="checkout-problem">
                  {problem}{' '}
                  <button
                    type="button"
                    className="text-link underline"
                    onClick={() => setAttempt((n) => n + 1)}
                  >
                    {t('tryAgain')}
                  </button>
                </p>
              ) : offer ? (
                <dl className="m-0 space-y-1" data-testid="offer">
                  {offer.lines.map((l) => (
                    <div key={l.title} className="flex justify-between gap-3">
                      <dt>{l.title}</dt>
                      <dd className="m-0 tabular-nums">{money(l.price)}</dd>
                    </div>
                  ))}
                  <div className="flex justify-between gap-3 border-t border-line pt-1 text-base font-semibold">
                    <dt className="flex flex-wrap items-center gap-2">
                      {t('total')} <SourceChip provenance={offer.total.provenance} />
                    </dt>
                    <dd className="m-0 tabular-nums" data-testid="offer-total">
                      {money(offer.total.value ?? 0)}
                    </dd>
                  </div>
                </dl>
              ) : (
                <p className="m-0 text-ink-muted">{t('asking')}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => void pay()}
              disabled={!offer || paying || !!problem}
              className="h-11 w-full rounded-md bg-primary font-semibold text-on-primary disabled:opacity-70"
              data-testid="pay"
            >
              {paying ? t('paying') : t('pay')}
            </button>
            <p className="m-0 text-xs text-ink-muted">{t('payNote')}</p>
          </>
        )}
      </div>
    </dialog>
  );
}
