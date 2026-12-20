'use client';

import { shareTrip, type TransitItinerary } from '@scarride/geo-core';
import { Copy, ImageDown, MessageCircle, Share2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { drawCard } from '@/lib/share/card';
import { shareLink } from '@/lib/share/link';
import { Sheet } from '../Sheet';
import { useClock } from '../trip/TransitResults';

const button =
  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-line px-3 text-sm font-medium text-ink no-underline hover:bg-surface-2';

/** One tap sends the plan as text, a picture, or a link that stops working after the trip (R18). */
export function ShareButton({
  it,
  from,
  to,
  demo,
}: {
  it: TransitItinerary;
  from: string;
  to: string;
  demo: boolean;
}) {
  const t = useTranslations('share');
  const common = useTranslations('common');
  const clock = useClock();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<'' | 'copied' | 'failed' | 'drawing'>('');

  const trip = shareTrip(it, { from, to }, demo);
  const rows = trip.legs.map((l) => ({
    line: l.line,
    color: l.color,
    text: l.line
      ? t('ride', { from: l.from, to: l.to, leave: clock(l.departAt), arrive: clock(l.arriveAt) })
      : t('walk', { to: l.to }),
  }));
  const title = t('title', { from, to });
  const times = t('times', { leave: clock(trip.departAt), arrive: clock(trip.arriveAt) });
  const link = () => shareLink(trip, location.origin);
  const text = () =>
    [
      demo ? t('demoMark') : '',
      title,
      times,
      ...rows.map((r) => (r.line ? `${r.line}: ${r.text}` : r.text)),
      t('linkUntil', { time: clock(trip.expires) }),
      link(),
    ]
      .filter(Boolean)
      .join('\n');

  async function send() {
    setState('');
    if (!navigator.share) return copy();
    // Closing the share window without a choice is not a failure.
    await navigator.share({ title, text: text() }).catch(() => undefined);
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(text());
      setState('copied');
    } catch {
      setState('failed');
    }
  }
  async function picture() {
    setState('drawing');
    try {
      const file = await drawCard(trip, {
        title,
        times,
        rows,
        note: t('cardNote'),
        demo: demo ? t('demoMark') : undefined,
      });
      setState('');
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title }).catch(() => undefined);
        return;
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file);
      a.download = file.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    } catch {
      setState('failed');
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line px-3 text-sm font-medium hover:bg-surface-2"
        data-testid="share-trip"
      >
        <Share2 aria-hidden size={15} />
        {t('share')}
      </button>
      <Sheet
        open={open}
        onOpenChange={setOpen}
        title={t('share')}
        closeLabel={common('close')}
        testId="share-sheet"
      >
        <div className="mx-auto max-w-xl space-y-3">
          <p className="text-sm">{t('intro')}</p>
          {open && (
            <pre
              className="max-h-56 overflow-auto rounded-md border border-line bg-surface p-3 font-sans text-sm break-words whitespace-pre-wrap"
              data-testid="share-text"
              tabIndex={0}
              aria-label={t('preview')}
            >
              {text()}
            </pre>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void send()} className={button}>
              <Share2 aria-hidden size={16} />
              {t('send')}
            </button>
            {open && (
              <a
                href={`https://wa.me/?text=${encodeURIComponent(text())}`}
                target="_blank"
                rel="noopener noreferrer"
                className={button}
                data-testid="share-whatsapp"
              >
                <MessageCircle aria-hidden size={16} />
                WhatsApp
              </a>
            )}
            <button
              type="button"
              onClick={() => void copy()}
              className={button}
              data-testid="share-copy"
            >
              <Copy aria-hidden size={16} />
              {t('copy')}
            </button>
            <button
              type="button"
              onClick={() => void picture()}
              className={button}
              data-testid="share-picture"
            >
              <ImageDown aria-hidden size={16} />
              {t('picture')}
            </button>
          </div>
          <p role="status" className="text-sm font-medium empty:hidden">
            {state && t(`state.${state}`)}
          </p>
          <p className="text-sm text-ink-muted">{t('notLive')}</p>
        </div>
      </Sheet>
    </>
  );
}
