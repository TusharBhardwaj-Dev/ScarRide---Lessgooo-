import type { LongTrain, RailProvider, Sourced, TrainClass, TrainSearch } from '@scarride/geo-core';

/**
 * Made-up long-distance trains for Demo mode. Station and train names are invented, and the
 * numbers don't look like Indian Railways numbers, so nothing here can be taken for a real train.
 */
const SOURCE = 'ScarRide demo railway (simulated)';

const STATIONS = [
  { code: 'D-CEN', name: 'Demo Central', km: 0 },
  { code: 'D-JN', name: 'Demo Junction', km: 92 },
  { code: 'D-RIV', name: 'Demo Riverside', km: 214 },
  { code: 'D-HIL', name: 'Demo Hill Town', km: 371 },
  { code: 'D-PRT', name: 'Demo Port', km: 528 },
] as const;

interface Service {
  number: string;
  name: string;
  /** Minutes after midnight at the first station. */
  start: number;
  kmh: number;
  skips: string[];
  classes: TrainClass['code'][];
  /** Weekdays it runs, 0 = Sunday. */
  days: number[];
}
const DAILY = [0, 1, 2, 3, 4, 5, 6];
const SERVICES: Service[] = [
  {
    number: 'DEMO 1',
    name: 'Demo Morning Express',
    start: 375,
    kmh: 68,
    skips: [],
    classes: ['GEN', 'SL', '3A', '2A'],
    days: DAILY,
  },
  {
    number: 'DEMO 3',
    name: 'Demo Chair Car',
    start: 420,
    kmh: 88,
    skips: ['D-RIV'],
    classes: ['CC'],
    days: [1, 2, 3, 4, 5],
  },
  {
    number: 'DEMO 5',
    name: 'Demo Passenger',
    start: 690,
    kmh: 41,
    skips: [],
    classes: ['GEN'],
    days: DAILY,
  },
  {
    number: 'DEMO 7',
    name: 'Demo Night Mail',
    start: 1290,
    kmh: 62,
    skips: ['D-JN'],
    classes: ['GEN', 'SL', '3A', '2A'],
    days: DAILY,
  },
];
const PER_KM: Record<TrainClass['code'], number> = {
  GEN: 0.35,
  SL: 0.6,
  '3A': 1.6,
  '2A': 2.3,
  CC: 1.9,
};
const BASE: Record<TrainClass['code'], number> = { GEN: 10, SL: 60, '3A': 150, '2A': 220, CC: 130 };

/** The same question always gets the same answer. */
function roll(text: string): number {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ (c.codePointAt(0) ?? 0), 16777619);
  return (h >>> 0) / 2 ** 32;
}

export class DemoRailProvider implements RailProvider {
  readonly id = 'demo-railway';

  stations() {
    return STATIONS.map(({ code, name }) => ({ code, name }));
  }

  trains(q: TrainSearch): Promise<LongTrain[]> {
    const from = STATIONS.find((s) => s.code === q.from);
    const to = STATIONS.find((s) => s.code === q.to);
    if (!from || !to || from === to) return Promise.resolve([]);
    const asOf = new Date().toISOString();
    const demo = <T>(value: T): Sourced<T> => ({
      value,
      provenance: 'demo',
      source: SOURCE,
      asOf,
      method: '/trust#demo-mode',
    });
    const km = Math.abs(to.km - from.km);
    const back = to.km < from.km;
    const midnight = Date.parse(`${q.date}T00:00:00+05:30`);
    const weekday = new Date(`${q.date}T12:00:00Z`).getUTCDay();
    return Promise.resolve(
      SERVICES.filter(
        (s) =>
          s.days.includes(weekday) && !s.skips.includes(from.code) && !s.skips.includes(to.code),
      )
        .map((s): LongTrain => {
          // The way back leaves 25 minutes later, so the two directions differ.
          const before = back ? 528 - from.km : from.km;
          const at = (kmDone: number) =>
            midnight + Math.round(s.start + (back ? 25 : 0) + (kmDone / s.kmh) * 60) * 60_000;
          const between = STATIONS.filter(
            (x) =>
              x.km > Math.min(from.km, to.km) &&
              x.km < Math.max(from.km, to.km) &&
              !s.skips.includes(x.code),
          ).length;
          const key = `${s.number}|${from.code}|${to.code}|${q.date}`;
          return {
            number: back ? s.number.replace(/\d+$/, (n) => String(Number(n) + 1)) : s.number,
            name: s.name,
            from: {
              code: from.code,
              name: from.name,
              platform: demo(String(1 + Math.floor(roll(`${key}|p`) * 6))),
            },
            to: { code: to.code, name: to.name },
            departAt: demo(new Date(at(before)).toISOString()),
            arriveAt: demo(new Date(at(before + km)).toISOString()),
            stops: between,
            classes: s.classes.map((code) => ({
              code,
              fare: demo(Math.round((BASE[code] + PER_KM[code] * km) / 5) * 5),
              // Unreserved coaches have no seat count to give.
              seats:
                code === 'GEN'
                  ? { value: null, provenance: 'unavailable', source: SOURCE, asOf }
                  : demo(Math.round(roll(`${key}|${code}`) * 90) - 25),
            })),
          };
        })
        .sort((a, b) => (a.departAt.value ?? '').localeCompare(b.departAt.value ?? '')),
    );
  }
}
