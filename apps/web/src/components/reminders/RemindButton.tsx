'use client';

import { calendarFile } from '@scarride/geo-core';
import { Bell, BellRing, CalendarPlus, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';
import {
  deleteReminder,
  listReminders,
  putReminder,
  REMINDERS_CHANGED,
  type Reminder,
} from '@/lib/reminders/store';
import { demoNow } from '@/lib/demo/replay';
import { useClock } from '../trip/TransitResults';

const LEAD = [5, 10, 15, 30];

export type NewReminder = Omit<Reminder, 'alertMin' | 'checkedAt' | 'told' | 'wasLeaveAt'>;

/** "Remind me to leave": a calendar entry, a notice while ScarRide is open, or both. */
export function RemindButton({ trip }: { trip: NewReminder }) {
  const t = useTranslations('remind');
  const clock = useClock();
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [open, setOpen] = useState(false);
  const [lead, setLead] = useState(10);
  const [set, setSet] = useState(false);
  const [note, setNote] = useState<'' | 'calendar' | 'on' | 'on-page' | 'failed'>('');

  useEffect(() => {
    const look = () =>
      listReminders().then(
        (all) => setSet(all.some((r) => r.id === trip.id)),
        () => undefined,
      );
    void look();
    window.addEventListener(REMINDERS_CHANGED, look);
    return () => window.removeEventListener(REMINDERS_CHANGED, look);
  }, [trip.id]);
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);

  if (Date.parse(trip.leaveAt) < (trip.demo ? demoNow() : Date.now())) return null;
  const heading = t('eventTitle', { place: trip.to });

  function calendar() {
    const body = [
      trip.demo ? t('demoEvent') : '',
      t('eventBody', { from: trip.from, to: trip.to, time: clock(trip.arriveAt) }),
      trip.catch
        ? t('eventCatch', {
            line: trip.catch.line,
            stop: trip.catch.stop,
            time: clock(trip.catch.departAt),
          })
        : '',
      t('eventCheck'),
    ];
    const ics = calendarFile({
      id: trip.id.replace(/[^\w-]+/g, '').slice(-60) || 'trip',
      title: trip.demo ? `${t('demoMark')} ${heading}` : heading,
      body: body.filter(Boolean).join('\n'),
      leaveAt: trip.leaveAt,
      arriveAt: trip.arriveAt,
      alertMin: lead,
      place: trip.from,
    });
    const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'scarride-leave-by.ics';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setNote('calendar');
  }
  async function notify() {
    try {
      const allowed =
        'Notification' in window ? await Notification.requestPermission() : 'unsupported';
      await putReminder({ ...trip, alertMin: lead, checkedAt: Date.now(), told: [] });
      setNote(allowed === 'granted' ? 'on' : 'on-page');
    } catch {
      setNote('failed');
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-line px-3 text-sm font-medium hover:bg-surface-2"
        data-testid="remind"
      >
        {set ? <BellRing aria-hidden size={15} /> : <Bell aria-hidden size={15} />}
        {set ? t('isSet') : t('open')}
      </button>
      {open && (
        <dialog
          ref={dialog}
          aria-labelledby={title}
          onClose={() => {
            setOpen(false);
            setNote('');
          }}
          className="m-auto w-[min(100%-2rem,28rem)] rounded-lg bg-bg p-0 text-ink backdrop:bg-black/50"
          data-testid="remind-dialog"
        >
          <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2">
            <h2 id={title} className="m-0 text-lg font-semibold">
              {t('title')}
            </h2>
            <button
              type="button"
              onClick={() => dialog.current?.close()}
              className="grid size-11 place-items-center rounded-md hover:bg-surface-2"
              aria-label={t('close')}
            >
              <X aria-hidden size={20} />
            </button>
          </div>
          <div className="space-y-3 p-4 text-sm">
            <p className="m-0 text-base font-semibold">
              {t('leaveAt', { time: clock(trip.leaveAt), place: trip.to })}
            </p>
            <label className="flex flex-wrap items-center gap-2">
              {t('lead')}
              <select
                value={lead}
                onChange={(e) => setLead(Number(e.target.value))}
                className="h-11 rounded-md border border-line bg-bg px-2"
                data-testid="remind-lead"
              >
                {LEAD.map((m) => (
                  <option key={m} value={m}>
                    {t('minutes', { m })}
                  </option>
                ))}
              </select>
            </label>
            <div className="space-y-1">
              <button
                type="button"
                onClick={calendar}
                className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-md bg-primary font-semibold text-on-primary"
                data-testid="remind-calendar"
              >
                <CalendarPlus aria-hidden size={17} />
                {t('calendar')}
              </button>
              <p className="m-0 text-xs text-ink-muted">{t('calendarNote')}</p>
            </div>
            <div className="space-y-1">
              {set ? (
                <button
                  type="button"
                  onClick={() => void deleteReminder(trip.id)}
                  className="h-11 w-full rounded-md border border-line font-medium hover:bg-surface-2"
                  data-testid="remind-off"
                >
                  {t('off')}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void notify()}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-md border border-line font-medium hover:bg-surface-2"
                  data-testid="remind-on"
                >
                  <Bell aria-hidden size={17} />
                  {t('notify')}
                </button>
              )}
              <p className="m-0 text-xs text-ink-muted">{t('notifyNote')}</p>
            </div>
            <p role="status" className="m-0 font-medium empty:hidden" data-testid="remind-note">
              {note && t(`note.${note}`)}
            </p>
          </div>
        </dialog>
      )}
    </>
  );
}
