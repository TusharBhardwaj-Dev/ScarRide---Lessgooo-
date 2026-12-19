import { describe, expect, it } from 'vitest';
import { timeTrip } from './times.js';
import { nextTrips, timetableEnded, type OfflineTimetable } from './timetable.js';
import type { Sourced } from './provenance.js';
import type { TransitItinerary, TransitLeg } from './transit.js';

const all = [1, 1, 1, 1, 1, 1, 1];
const weekdays = [1, 1, 1, 1, 1, 0, 0];
const H = 3600;
/** Two lines that meet at X. Red: A > X > B. Blue: X > C. Two minutes between stations. */
const tt: OfflineTimetable = {
  format: 1,
  area: 'test',
  feed: 'T',
  publisher: 'Test Metro',
  attribution: 'Test',
  feedDate: '2026-12-01',
  from: '2026-12-01',
  to: '2026-12-31',
  services: {
    ALL: { days: all, from: '2026-12-01', to: '2026-12-31' },
    WK: { days: weekdays, from: '2026-12-01', to: '2026-12-31' },
  },
  patterns: [
    { line: 'Red Line', to: 'B', stops: [['A', '1'], ['X', '1'], ['B', '1']] }, // prettier-ignore
    {
      line: 'Red Line',
      to: 'X',
      stops: [
        ['A', '3'],
        ['X', '1'],
      ],
    },
    {
      line: 'Blue Line',
      to: 'C',
      stops: [
        ['X', '4'],
        ['C', '2'],
      ],
    },
    { line: 'Red Line', to: 'A', stops: [['B', '2'], ['X', '2'], ['A', '2']] }, // prettier-ignore
  ],
  runs: [
    {
      p: 0,
      times: [0, 0, 110, 120, 230, 240],
      starts: { ALL: [10 * H, 10 * H + 600, 24 * H + 600] },
    },
    { p: 1, times: [0, 0, 110, 120], starts: { WK: [10 * H + 300] } },
    {
      p: 2,
      times: [0, 0, 120, 120],
      starts: { ALL: [10 * H + 200, 10 * H + 600, 10 * H + 1200, 24 * H + 1200] },
    },
    { p: 3, times: [0, 0, 110, 120, 230, 240], starts: { ALL: [10 * H] } },
  ],
};

const s = (value: string): Sourced<string> => ({
  value,
  provenance: 'scheduled',
  source: 'x',
  asOf: '2026-11-01',
});
const stop = (station: string, platform: string) => ({
  name: `Station ${station}`,
  station,
  platform,
  id: `T:${station}${platform}`,
  location: [0, 0] as [number, number],
});
const geometry = { polyline: '', precision: 5 as const };
const walk = (min: number): TransitLeg => ({
  kind: 'walk',
  from: stop('home', '0'),
  to: stop('A', '1'),
  departAt: '2026-12-18T09:00:00+05:30',
  arriveAt: `2026-12-18T09:${String(min).padStart(2, '0')}:00+05:30`,
  distanceM: min * 75,
  geometry,
});
const ride = (line: string, a: string, pa: string, b: string, pb: string): TransitLeg => ({
  kind: 'ride',
  mode: 'metro',
  line: { name: line, operator: 'Test Metro', headsign: 'old' },
  from: stop(a, pa),
  to: stop(b, pb),
  departAt: s('2026-12-18T09:30:00+05:30'),
  arriveAt: s('2026-12-18T09:32:00+05:30'),
  intermediateStops: [],
  distanceM: 1000,
  geometry,
});
const change = (min: number): TransitLeg => ({
  ...walk(min),
  from: stop('X', '1'),
  to: stop('X', '4'),
});
const trip = (...legs: TransitLeg[]): TransitItinerary => ({
  id: 'saved',
  transfers: 1,
  fare: { value: 30, provenance: 'official', source: 'x', asOf: '2026-12-18' },
  ...timeTrip(legs, (_, v) => ({ value: v, provenance: 'scheduled', source: 'x', asOf: 'x' })),
});
const red = ride('Red Line', 'A', '1', 'X', '1');
const blue = ride('Blue Line', 'X', '4', 'C', '2');
const saved = trip(walk(5), red, change(1), blue);
const ms = (t: string) => Date.parse(`${t}:00+05:30`);
const board = (its: TransitItinerary[] | null) =>
  its?.map((it) =>
    it.legs.flatMap((l) => (l.kind === 'ride' ? [l.departAt.value?.slice(8, 19)] : [])),
  );

describe('next trains for a saved trip, on the phone', () => {
  it('leaves time for the walk, the ticket and the way to the platform', () => {
    // 5 min walk + 4 min in the station + 2 min for the ticket: ready at 10:05 exactly.
    const next = nextTrips(saved, tt, { afterMs: ms('2026-12-18T09:54'), limit: 1 });
    expect(board(next)).toEqual([['18T10:05:00', '18T10:10:00']]);
    expect(next?.[0]?.departAt).toBe('2026-12-18T09:54:00+05:30');
    const late = nextTrips(saved, tt, { afterMs: ms('2026-12-18T09:55'), limit: 1 });
    expect(board(late)).toEqual([['18T10:10:00', '18T10:20:00']]);
  });

  it('keeps two minutes on top of the walk at a change, and skips waiting for nothing', () => {
    // Off the 10:00 train at 10:01:50; the 10:03:20 is too tight. The 10:05 reaches the 10:10 too.
    const next = nextTrips(saved, tt, {
      afterMs: ms('2026-12-18T10:00'),
      atStation: true,
      limit: 2,
    });
    expect(board(next)).toEqual([
      ['18T10:05:00', '18T10:10:00'],
      ['18T10:10:00', '18T10:20:00'],
    ]);
  });

  it('allows six minutes where the trip lists no walk at the change', () => {
    const next = nextTrips(trip(red, blue), tt, {
      afterMs: ms('2026-12-18T10:00'),
      atStation: true,
      limit: 1,
    });
    // Off at 10:01:50, ready at 10:07:50: the 10:10 is the first to catch.
    expect(board(next)).toEqual([['18T10:00:00', '18T10:10:00']]);
  });

  it('uses the platform and direction of the train found', () => {
    const [it0, it1] =
      nextTrips(saved, tt, { afterMs: ms('2026-12-18T10:00'), atStation: true, limit: 2 }) ?? [];
    const first = (it?: TransitItinerary) => it?.legs.find((l) => l.kind === 'ride');
    expect(first(it0)).toMatchObject({ from: { platform: '3' }, line: { headsign: 'X' } });
    expect(first(it0)?.from.id).toBeUndefined();
    expect(first(it1)).toMatchObject({
      from: { platform: '1', id: 'T:A1' },
      line: { headsign: 'B' },
    });
    expect(first(it1)).toMatchObject({ departAt: { provenance: 'scheduled', asOf: '2026-12-01' } });
  });

  it('runs weekday trains on weekdays only', () => {
    // 19 December 2026 is a Saturday.
    const next = nextTrips(saved, tt, {
      afterMs: ms('2026-12-19T10:00'),
      atStation: true,
      limit: 1,
    });
    expect(board(next)).toEqual([['19T10:00:00', '19T10:10:00']]);
  });

  it('finds trains after midnight from the day before, then the next morning', () => {
    const next = nextTrips(saved, tt, {
      afterMs: ms('2026-12-19T00:05'),
      atStation: true,
      limit: 2,
    });
    expect(board(next)?.[0]).toEqual(['19T00:10:00', '19T00:20:00']);
    expect(board(next)?.[1]).toEqual(['19T10:00:00', '19T10:10:00']);
  });

  it('does not offer trains in the wrong direction', () => {
    const back = trip(ride('Red Line', 'X', '2', 'A', '2'));
    const next = nextTrips(back, tt, {
      afterMs: ms('2026-12-18T09:00'),
      atStation: true,
      limit: 1,
    });
    expect(board(next)).toEqual([['18T10:02:00']]);
  });

  it('offers nothing after the file ends, and null for a trip it does not cover', () => {
    const after = ms('2027-01-02T09:00');
    expect(nextTrips(saved, tt, { afterMs: after, limit: 3 })).toEqual([]);
    expect(timetableEnded(tt, after)).toBe(true);
    expect(timetableEnded(tt, ms('2026-12-31T23:00'))).toBe(false);
    const other = trip(ride('Green Line', 'A', '1', 'B', '1'));
    expect(nextTrips(other, tt, { afterMs: after, limit: 3 })).toBeNull();
    const bus = trip({
      ...(ride('Red Line', 'A', '1', 'B', '1') as object),
      mode: 'bus',
    } as TransitLeg);
    expect(nextTrips(bus, tt, { afterMs: after, limit: 3 })).toBeNull();
  });
});
