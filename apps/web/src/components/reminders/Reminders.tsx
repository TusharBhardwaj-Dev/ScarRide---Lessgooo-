'use client';

import { reminderState } from '@scarride/geo-core';
import { BellRing, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  deleteReminder,
  listReminders,
  putReminder,
  recheck,
  REMINDERS_CHANGED,
  type Reminder,
} from '@/lib/reminders/store';
import { demoNow, REPLAY_CHANGED } from '@/lib/demo/replay';
import { SourceChip } from '../SourceChip';
import { useClock } from '../trip/TransitResults';

/** Ask again this often, from this long before leaving. */
const RECHECK_MS = 5 * 60_000;
const WATCH_MS = 90 * 60_000;

/**
 * Watches the reminders while any page is open. Browsers stop pages in the background sooner or
 * later and we run no push server, so the dialog recommends the calendar entry as the sure way.
 */
export function Reminders({ apiUrl }: { apiUrl: string }) {
  const t = useTranslations('remind');
  const clock = useClock();
  const [due, setDue] = useState<Reminder[]>([]);
  const busy = useRef(false);

  const say = useCallback(
    async (r: Reminder) => {
      if (!('Notification' in window) || Notification.permission !== 'granted') return;
      const title = `${r.demo ? `${t('demoMark')} ` : ''}${t('leaveAt', { time: clock(r.leaveAt), place: r.to })}`;
      const options = {
        body: r.wasLeaveAt ? t('moved', { time: clock(r.wasLeaveAt) }) : t('timeToGo'),
        tag: `leave-${r.id}`,
        icon: '/brand/logo_192x192.png',
      };
      const sw = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
      // Phones only show notices through the service worker.
      if (sw) await sw.showNotification(title, options);
      else new Notification(title, options);
    },
    [t, clock],
  );

  const look = useCallback(
    async (moved = false) => {
      if (busy.current) return;
      busy.current = true;
      try {
        const shown: Reminder[] = [];
        for (let r of await listReminders()) {
          // A reminder for a simulated trip runs on the scenario's clock.
          const now = r.demo ? demoNow() : Date.now();
          if (reminderState(r, now) === 'past') {
            await deleteReminder(r.id);
            continue;
          }
          const soon = Date.parse(r.leaveAt) - now < WATCH_MS;
          if (
            soon &&
            navigator.onLine &&
            ((moved && r.demo) || Math.abs(now - r.checkedAt) >= RECHECK_MS)
          ) {
            const next = await recheck(apiUrl, r).catch(() => null);
            r = next ?? { ...r, checkedAt: now };
            await putReminder(r);
          }
          const movedNews = r.wasLeaveAt && !r.told.includes(`moved ${r.leaveAt}`);
          const isDue = reminderState(r, now) === 'due';
          if (isDue || r.wasLeaveAt) shown.push(r);
          if ((isDue && !r.told.includes(r.leaveAt)) || movedNews) {
            await say(r).catch(() => undefined);
            await putReminder({
              ...r,
              told: [...r.told, `moved ${r.leaveAt}`, ...(isDue ? [r.leaveAt] : [])],
            });
          }
        }
        setDue(shown);
      } catch {
        // No storage in this browser: nothing was ever set.
      } finally {
        busy.current = false;
      }
    },
    [apiUrl, say],
  );

  useEffect(() => {
    void look();
    const timer = setInterval(() => void look(), 20_000);
    const again = () => void look();
    document.addEventListener('visibilitychange', again);
    const script = () => void look(true);
    window.addEventListener(REPLAY_CHANGED, script);
    window.addEventListener(REMINDERS_CHANGED, again);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', again);
      window.removeEventListener(REPLAY_CHANGED, script);
      window.removeEventListener(REMINDERS_CHANGED, again);
    };
  }, [look]);

  return (
    <div role="status" className="space-y-2 px-4 pt-3 empty:hidden lg:px-8">
      {due.map((r) => (
        <div
          key={r.id}
          className="mx-auto flex max-w-6xl items-start gap-3 rounded-lg border-2 border-link bg-surface p-3 text-sm"
          data-testid="leave-now"
        >
          <BellRing aria-hidden size={18} className="mt-0.5 shrink-0" />
          <p className="m-0 max-w-none flex-1">
            <span className="block text-base font-semibold">
              {t('leaveAt', { time: clock(r.leaveAt), place: r.to })}
            </span>
            {r.wasLeaveAt && (
              <span className="block" data-testid="leave-moved">
                {t('moved', { time: clock(r.wasLeaveAt) })}
              </span>
            )}
            {r.catch && (
              <span className="block">
                {t('eventCatch', {
                  line: r.catch.line,
                  stop: r.catch.stop,
                  time: clock(r.catch.departAt),
                })}
              </span>
            )}
            {r.demo && (
              <span className="mt-1 block">
                <SourceChip provenance="demo" />
              </span>
            )}
          </p>
          <button
            type="button"
            onClick={() => void deleteReminder(r.id)}
            className="grid size-11 shrink-0 place-items-center rounded-md hover:bg-surface-2"
            aria-label={t('dismiss')}
            data-testid="leave-dismiss"
          >
            <X aria-hidden size={18} />
          </button>
        </div>
      ))}
    </div>
  );
}
