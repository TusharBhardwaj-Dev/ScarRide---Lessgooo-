import type { LngLat, RoadMode, TransitItinerary, TransitMode, TripTime } from '@scarride/geo-core';
import { planRoutes, planTransit } from '../trip/api';
import { demoNow } from '../demo/replay';
import { database } from '../idb';
import { requestSession } from '../maps/api';

/**
 * Leave-by reminders (R4). They live in this browser only. Asking again whether the time has
 * moved sends From, To and the time, like planning the trip did.
 */
const run = database('sr-reminders', ['reminders']);
export const REMINDERS_CHANGED = 'sr-reminders-changed';

export interface Reminder {
  id: string;
  from: string;
  to: string;
  leaveAt: string;
  arriveAt: string;
  alertMin: number;
  demo: boolean;
  /** The first train or bus. */
  catch?: { line: string; stop: string; departAt: string };
  /** The question to ask again. */
  ask: {
    regionId: string;
    from: LngLat;
    to: LngLat;
    time: TripTime;
    road?: RoadMode;
    modes?: TransitMode[];
    lift?: boolean;
  };
  checkedAt: number;
  /** Set when the leaving time moved: what it was before. */
  wasLeaveAt?: string;
  /** Leaving times already spoken about, so that nobody is told twice. */
  told: string[];
}

const changed = () => window.dispatchEvent(new Event(REMINDERS_CHANGED));
export const listReminders = async () =>
  ((await run('reminders', 'readonly', (s) => s.getAll())) as Reminder[]).sort((a, b) =>
    a.leaveAt.localeCompare(b.leaveAt),
  );
export async function putReminder(r: Reminder) {
  await run('reminders', 'readwrite', (s) => s.put(r));
  changed();
}
export async function deleteReminder(id: string) {
  await run('reminders', 'readwrite', (s) => s.delete(id));
  changed();
}

export function firstCatch(it: TransitItinerary): Reminder['catch'] {
  const ride = it.legs.find((l) => l.kind === 'ride');
  return ride?.kind === 'ride' && ride.departAt.value
    ? {
        line: ride.line.shortName ?? ride.line.name,
        stop: ride.from.name,
        departAt: ride.departAt.value,
      }
    : undefined;
}

/** Asks again and returns the reminder with today's times; null when there is no answer. */
export async function recheck(apiUrl: string, r: Reminder): Promise<Reminder | null> {
  const { sessionId } = await requestSession(apiUrl, { region: r.ask.regionId, exclude: ['G'] });
  if (!sessionId) return null;
  const now = r.demo ? demoNow() : Date.now();
  const move = (leaveAt: string, arriveAt: string, next?: Reminder['catch']): Reminder => ({
    ...r,
    checkedAt: now,
    leaveAt,
    arriveAt,
    ...(next ? { catch: next } : {}),
    ...(Math.abs(Date.parse(leaveAt) - Date.parse(r.leaveAt)) >= 120_000
      ? { wasLeaveAt: r.leaveAt }
      : {}),
  });
  if (r.ask.road) {
    const { options } = await planRoutes(apiUrl, {
      sessionId,
      stops: [r.ask.from, r.ask.to],
      mode: r.ask.road,
      time: r.ask.time,
      avoidTolls: false,
      lang: 'en',
    });
    const o = options[0];
    return o?.leaveAt ? move(o.leaveAt, r.arriveAt) : null;
  }
  const { itineraries } = await planTransit(apiUrl, {
    sessionId,
    from: r.ask.from,
    to: r.ask.to,
    time: r.ask.time,
    modes: r.ask.modes ?? ['metro', 'bus', 'rail'],
    lift: !!r.ask.lift,
  });
  // The same line from the same stop, nearest in time to the one picked.
  const same = itineraries
    .flatMap((it) => {
      const c = firstCatch(it);
      return c && r.catch && c.line === r.catch.line && c.stop === r.catch.stop
        ? [{ it, c, off: Math.abs(Date.parse(c.departAt) - Date.parse(r.catch.departAt)) }]
        : [];
    })
    .sort((a, b) => a.off - b.off)[0];
  return same ? move(same.it.departAt, same.it.arriveAt, same.c) : null;
}
