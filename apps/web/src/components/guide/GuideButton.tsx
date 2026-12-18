'use client';

import type { TicketRules } from '@scarride/config';
import { guideSteps, type TransitItinerary, type TransitSource } from '@scarride/geo-core';
import { ListOrdered, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { TripGuide } from './TripGuide';

/** Opens the trip guide over the results. The phone's Back button closes it again. */
export function GuideButton(props: {
  it: TransitItinerary;
  sources: TransitSource[];
  tickets?: TicketRules[] | undefined;
}) {
  const t = useTranslations('guide');
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    dialog.current?.showModal();
    const onBack = () => setOpen(false);
    window.addEventListener('popstate', onBack);
    return () => window.removeEventListener('popstate', onBack);
  }, [open]);

  if (!guideSteps(props.it)) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => {
          // Same page and router state: only an entry for Back to remove.
          history.pushState(history.state, '');
          setOpen(true);
        }}
        className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-on-primary"
        data-testid="open-guide"
      >
        <ListOrdered aria-hidden size={15} />
        {t('open')}
      </button>
      {open && (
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
      )}
    </>
  );
}
