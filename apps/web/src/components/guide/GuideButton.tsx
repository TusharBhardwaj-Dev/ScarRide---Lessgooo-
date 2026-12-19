'use client';

import type { TicketRules } from '@scarride/config';
import { guideSteps, type TransitItinerary, type TransitSource } from '@scarride/geo-core';
import { ListOrdered, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { TripGuide } from './TripGuide';

interface Guide {
  it: TransitItinerary;
  sources: TransitSource[];
  tickets?: TicketRules[] | undefined;
  /** The rider is already at the first station. */
  atStation?: boolean;
}

/** Call just before showing a GuideDialog: gives the phone's Back button something to undo. */
export function openGuide() {
  // Same page and router state: only an entry for Back to remove.
  history.pushState(history.state, '');
}

export function GuideButton(props: Guide) {
  const t = useTranslations('guide');
  const [open, setOpen] = useState(false);
  if (!guideSteps(props.it)) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => {
          openGuide();
          setOpen(true);
        }}
        className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-on-primary"
        data-testid="open-guide"
      >
        <ListOrdered aria-hidden size={15} />
        {t('open')}
      </button>
      {open && <GuideDialog {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

/** The trip guide over the page. The phone's Back button closes it again. */
export function GuideDialog({ onClose, ...props }: Guide & { onClose: () => void }) {
  const t = useTranslations('guide');
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    dialog.current?.showModal();
    const onBack = () => close.current();
    window.addEventListener('popstate', onBack);
    return () => window.removeEventListener('popstate', onBack);
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="guide-title"
      onCancel={(e) => {
        e.preventDefault();
        history.back();
      }}
      className="m-0 h-dvh max-h-none w-full max-w-none overflow-y-auto overscroll-contain bg-bg p-0 text-ink backdrop:bg-black/50 sm:m-auto sm:h-[92dvh] sm:max-w-2xl sm:rounded-lg"
      data-testid="guide-dialog"
    >
      <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-line bg-bg px-4 py-2">
        <h2 id="guide-title" className="m-0 text-lg">
          {t('title')}
        </h2>
        <button
          type="button"
          onClick={() => history.back()}
          className="grid size-11 place-items-center rounded-md hover:bg-surface-2"
          aria-label={t('close')}
          data-testid="close-guide"
        >
          <X aria-hidden size={20} />
        </button>
      </div>
      <div className="px-4 py-4">
        <TripGuide {...props} />
      </div>
    </dialog>
  );
}
