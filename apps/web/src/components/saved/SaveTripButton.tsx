'use client';

import { Bookmark, BookmarkCheck } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { savePages } from '@/lib/saved/pages';
import {
  listTrips,
  metroOnly,
  putTrip,
  saveTimetable,
  timetableOffers,
  tripKey,
  type SavedTrip,
} from '@/lib/saved/store';

type State = 'idle' | 'saving' | 'saved' | 'not-offline' | 'no-timetable' | 'failed';

/** Keeps a trip on this phone, with the timetable and the pages it needs without a connection. */
export function SaveTripButton({
  trip,
  apiUrl,
}: {
  trip: Omit<SavedTrip, 'id' | 'savedAt'>;
  apiUrl: string;
}) {
  const t = useTranslations('saved');
  const locale = useLocale();
  const [state, setState] = useState<State>('idle');
  const id = tripKey(trip);

  useEffect(() => {
    let gone = false;
    listTrips().then(
      (all) => {
        if (!gone && all.some((x) => x.id === id)) setState('saved');
      },
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [id]);

  async function save() {
    setState('saving');
    try {
      await putTrip({ ...trip, id, savedAt: Date.now() });
    } catch {
      return setState('failed');
    }
    // Asks the browser not to clear the trip when space runs low. It may say no.
    void navigator.storage?.persist?.().catch(() => false);
    const timetable = async () => {
      if (trip.mode !== 'live' || !metroOnly(trip.it)) return true;
      const offer = (await timetableOffers(apiUrl)).find((o) => o.id === trip.regionId);
      if (offer) await saveTimetable(apiUrl, offer);
      return true;
    };
    const [gotTimetable, gotPages] = await Promise.all([
      timetable().catch(() => false),
      savePages(locale),
    ]);
    setState(!gotPages ? 'not-offline' : gotTimetable ? 'saved' : 'no-timetable');
  }

  const done = state !== 'idle' && state !== 'saving' && state !== 'failed';
  return (
    <>
      {!done && (
        <button
          type="button"
          onClick={save}
          disabled={state === 'saving'}
          className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line px-3 text-sm font-medium hover:bg-surface-2 disabled:opacity-70"
          data-testid="save-trip"
        >
          <Bookmark aria-hidden size={15} />
          {state === 'saving' ? t('saving') : t('save')}
        </button>
      )}
      <span role="status" className="text-sm empty:hidden" data-testid="save-status">
        {done && (
          <span className="inline-flex flex-wrap items-center gap-x-1.5">
            <BookmarkCheck aria-hidden size={15} />
            {t(`state.${state}`)}{' '}
            <Link href="/trips" className="text-link underline" data-testid="see-saved">
              {t('see')}
            </Link>
          </span>
        )}
        {state === 'failed' && <span className="text-danger">{t('state.failed')}</span>}
      </span>
    </>
  );
}
