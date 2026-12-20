import type { StateStore } from './admin/state.js';

/**
 * How much the service is used: plain counts per day, per request type and per city. Nothing
 * here can be traced to a person: no address, no identifier, no places, no times of day. Demo
 * and Live run on their own servers with their own counts, and every report says which it is.
 */
const KEEP_DAYS = 90;
/** Groups smaller than this never leave the admin console. */
const SMALL = 10;
/** Upper edges of the answer-time groups, milliseconds. */
export const TIME_STEPS = [100, 300, 1000, 3000, 10_000] as const;

/** What a browser may tell us about a fault: one word from each list. */
export const ERROR_KINDS = ['page', 'script'] as const;
export const ERROR_PAGES = [
  'home',
  'trips',
  'tickets',
  'trains',
  'metro',
  'alerts',
  'meet',
  'kits',
  'commute',
  'safety',
  'shared',
  'partners',
  'cities',
  'other',
] as const;

export interface Count {
  ok: number;
  /** Answers like "unknown code" or "outside the city". */
  refused: number;
  failed: number;
  /** One more group than TIME_STEPS: everything slower. */
  times: number[];
}
interface Day {
  date: string;
  requests: Record<string, Count>;
  cities: Record<string, number>;
  partners: Record<string, Count>;
  /** Faults in visitors' browsers, by page. */
  errors?: Record<string, number>;
}

const empty = (): Count => ({
  ok: 0,
  refused: 0,
  failed: 0,
  times: Array.from({ length: TIME_STEPS.length + 1 }, () => 0),
});
function add(to: Record<string, Count>, key: string, status: number, ms: number) {
  const c = (to[key] ??= empty());
  if (status >= 500) c.failed++;
  else if (status >= 400) c.refused++;
  else c.ok++;
  const i = TIME_STEPS.findIndex((x) => ms <= x);
  const at = i < 0 ? TIME_STEPS.length : i;
  c.times[at] = (c.times[at] ?? 0) + 1;
}

export class UsageMeter {
  private days: Day[];
  private dirty = false;

  constructor(
    private readonly state: StateStore,
    private readonly now: () => number = Date.now,
  ) {
    this.days = state.read<Day[]>('usage', []);
  }

  private today(): Day {
    const date = new Date(this.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
    const last = this.days.at(-1);
    if (last?.date === date) return last;
    const day: Day = { date, requests: {}, cities: {}, partners: {} };
    this.days = [...this.days, day].slice(-KEEP_DAYS);
    return day;
  }

  request(route: string, status: number, ms: number) {
    add(this.today().requests, route, status, ms);
    this.dirty = true;
  }
  city(regionId: string) {
    const { cities } = this.today();
    cities[regionId] = (cities[regionId] ?? 0) + 1;
    this.dirty = true;
  }
  partner(id: string, ok: boolean, ms: number) {
    add(this.today().partners, id, ok ? 200 : 500, ms);
    this.dirty = true;
  }

  clientError(what: string) {
    const errors = (this.today().errors ??= {});
    errors[what] = (errors[what] ?? 0) + 1;
    this.dirty = true;
  }

  save() {
    if (!this.dirty) return;
    this.state.write('usage', this.days);
    this.dirty = false;
  }
  report() {
    return { timeSteps: TIME_STEPS, days: this.days, insights: this.insights() };
  }

  /**
   * What may be given to partners and cities (R20): four weeks added up, and nothing about a
   * group smaller than SMALL.
   */
  insights() {
    const days = this.days.slice(-28);
    const sum = (of: (d: Day) => Record<string, number>) => {
      const all: Record<string, number> = {};
      for (const d of days) for (const [k, n] of Object.entries(of(d))) all[k] = (all[k] ?? 0) + n;
      return Object.fromEntries(Object.entries(all).filter(([, n]) => n >= SMALL));
    };
    return {
      from: days[0]?.date ?? null,
      to: days.at(-1)?.date ?? null,
      smallerThanLeftOut: SMALL,
      mapsOpenedByCity: sum((d) => d.cities),
      answered: sum((d) =>
        Object.fromEntries(Object.entries(d.requests).map(([k, c]) => [k, c.ok])),
      ),
    };
  }
}
