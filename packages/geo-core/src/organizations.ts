import type { LngLat } from './maps.js';
import { haversine } from './polyline.js';

/**
 * Employers and campuses (R17). An organization publishes its shuttles and working hours; nobody's
 * name or address is in here. Members keep the code on their own phone.
 */
export interface OrgShift {
  id: string;
  name: string;
  /** "09:00", India time. */
  start: string;
  end: string;
  /** How many people, as the organization says. Only its own dashboard shows this. */
  people: number;
}
export interface OrgShuttle {
  id: string;
  name: string;
  seats: number;
  /** 0 is Sunday. */
  days: number[];
  /** On the way to work; the last one is the gate. The way home runs them backwards. */
  stops: { name: string; at: LngLat }[];
  /** One time per stop, in travel order. */
  trips: { direction: 'to' | 'from'; times: string[] }[];
}
export interface Organization {
  code: string;
  name: string;
  region: string;
  gate: { name: string; at: LngLat };
  shifts: OrgShift[];
  shuttles: OrgShuttle[];
  updatedAt: string;
  demo?: true;
}

const minutes = (hhmm: string) => {
  const [h = 0, m = 0] = hhmm.split(':').map(Number);
  return h * 60 + m;
};
/** An India-time clock on a day, as ISO. */
export const onDay = (date: string, hhmm: string) =>
  new Date(`${date}T${hhmm}:00+05:30`).toISOString();

/** Be at the gate this long before the shift, and leave this long after it. */
export const GATE_MIN = 5;
/** Nobody should wait at work longer than this for the shift to begin, or for the ride home. */
const MAX_IDLE = 75;

export interface ShuttleRide {
  shuttle: { id: string; name: string };
  direction: 'to' | 'from';
  board: { name: string; at: LngLat };
  alight: { name: string; at: LngLat };
  departAt: string;
  arriveAt: string;
  /** From the rider's place to the stop, in a straight line. */
  stopDistanceM: number;
}

/** For every shuttle of that day: the best trip for the shift, at the stop nearest the rider. */
export function shuttleRides(
  org: Pick<Organization, 'shuttles'>,
  q: { home: LngLat; direction: 'to' | 'from'; date: string; shift: OrgShift },
): ShuttleRide[] {
  const weekday = new Date(`${q.date}T12:00:00Z`).getUTCDay();
  const limit =
    q.direction === 'to' ? minutes(q.shift.start) - GATE_MIN : minutes(q.shift.end) + GATE_MIN;
  return org.shuttles
    .filter((s) => s.days.includes(weekday))
    .flatMap((s): ShuttleRide[] => {
      const stops = q.direction === 'to' ? s.stops : [...s.stops].reverse();
      const near = s.stops
        .slice(0, -1)
        .map((stop) => ({ stop, d: haversine(stop.at, q.home) }))
        .sort((a, b) => a.d - b.d)[0];
      const gate = s.stops.at(-1);
      if (!near || !gate) return [];
      const [board, alight] = q.direction === 'to' ? [near.stop, gate] : [gate, near.stop];
      const [i, j] = [stops.indexOf(board), stops.indexOf(alight)];
      const runs = s.trips
        .filter((t) => t.direction === q.direction)
        .flatMap((t) => {
          const [dep, arr] = [t.times[i], t.times[j]];
          if (!dep || !arr) return [];
          const idle = q.direction === 'to' ? limit - minutes(arr) : minutes(dep) - limit;
          return idle >= 0 && idle <= MAX_IDLE ? [{ dep, arr, idle }] : [];
        })
        .sort((a, b) => a.idle - b.idle);
      const run = runs[0];
      return run
        ? [
            {
              shuttle: { id: s.id, name: s.name },
              direction: q.direction,
              board,
              alight,
              departAt: onDay(q.date, run.dep),
              arriveAt: onDay(q.date, run.arr),
              stopDistanceM: Math.round(near.d),
            },
          ]
        : [];
    })
    .sort((a, b) => a.stopDistanceM - b.stopDistanceM);
}

// ---------------------------------------------------------------------------
// The organization's dashboard
// ---------------------------------------------------------------------------

export interface ShiftLoad {
  shift: OrgShift;
  /** Seats on shuttles that reach the gate in time for it. */
  seats: number;
  short: number;
}
export interface OrgReport {
  /** People who have to pass the gate, by quarter of an hour before a shift starts. */
  arrivals: { at: string; people: number }[];
  shifts: ShiftLoad[];
  /** Starting this shift half later would lower the peak most. */
  stagger?: { shiftId: string; people: number; start: string; peakNow: number; peakThen: number };
}

const clock = (m: number) =>
  `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

function arrivalsOf(shifts: readonly { start: string; people: number }[]) {
  const at = new Map<number, number>();
  // People arrive in the half hour before: a third first, two thirds in the last quarter.
  for (const s of shifts) {
    const first = Math.round(s.people / 3);
    const q = Math.floor(minutes(s.start) / 15) * 15;
    at.set(q - 30, (at.get(q - 30) ?? 0) + first);
    at.set(q - 15, (at.get(q - 15) ?? 0) + s.people - first);
  }
  return [...at].sort((a, b) => a[0] - b[0]).map(([m, people]) => ({ at: clock(m), people }));
}
const peak = (xs: { people: number }[]) => Math.max(0, ...xs.map((x) => x.people));

export function orgReport(org: Pick<Organization, 'shifts' | 'shuttles'>): OrgReport {
  // A trip's seats go to the first shift it is in time for, and only once.
  const left = new Map<string, number>();
  const runs = org.shuttles
    .flatMap((s) =>
      s.trips
        .filter((t) => t.direction === 'to')
        .map((t, i) => ({
          id: `${s.id}-${i}`,
          seats: s.seats,
          at: minutes(t.times.at(-1) ?? '00:00'),
        })),
    )
    .sort((a, b) => a.at - b.at);
  for (const r of runs) left.set(r.id, r.seats);
  const shifts = [...org.shifts]
    .sort((a, b) => minutes(a.start) - minutes(b.start))
    .map((shift) => {
      const start = minutes(shift.start);
      let seats = 0;
      for (const r of runs) {
        const idle = start - GATE_MIN - r.at;
        const have = left.get(r.id) ?? 0;
        if (idle < 0 || idle > MAX_IDLE || !have) continue;
        const take = Math.min(have, Math.max(0, shift.people - seats));
        left.set(r.id, have - take);
        seats += take;
      }
      return { shift, seats, short: Math.max(0, shift.people - seats) };
    });
  const arrivals = arrivalsOf(org.shifts);
  const now = peak(arrivals);
  const best = org.shifts
    .map((s) => {
      const moved = Math.floor(s.people / 2);
      const start = clock(minutes(s.start) + 30);
      const then = peak(
        arrivalsOf([
          ...org.shifts.map((x) => (x === s ? { ...x, people: x.people - moved } : x)),
          { start, people: moved },
        ]),
      );
      return { shiftId: s.id, people: moved, start, peakNow: now, peakThen: then };
    })
    .sort((a, b) => a.peakThen - b.peakThen)[0];
  return {
    arrivals,
    shifts,
    ...(best && best.people > 0 && best.peakThen <= now * 0.85 ? { stagger: best } : {}),
  };
}

/** What is wrong with a schedule, as a path and a reason. Empty when it can be published. */
export function orgProblems(
  org: Pick<Organization, 'shifts' | 'shuttles' | 'gate'>,
): { where: string; problem: 'times-count' | 'times-order' | 'last-stop' | 'same-id' }[] {
  const out: ReturnType<typeof orgProblems> = [];
  const ids = (xs: { id: string }[], where: string) => {
    if (new Set(xs.map((x) => x.id)).size !== xs.length) out.push({ where, problem: 'same-id' });
  };
  ids(org.shifts, 'shifts');
  ids(org.shuttles, 'shuttles');
  for (const s of org.shuttles) {
    const last = s.stops.at(-1);
    if (last && haversine(last.at, org.gate.at) > 500)
      out.push({ where: s.name, problem: 'last-stop' });
    for (const t of s.trips) {
      if (t.times.length !== s.stops.length) out.push({ where: s.name, problem: 'times-count' });
      else if (t.times.some((x, i) => i > 0 && minutes(x) <= minutes(t.times[i - 1] ?? '')))
        out.push({ where: s.name, problem: 'times-order' });
    }
  }
  return out;
}
