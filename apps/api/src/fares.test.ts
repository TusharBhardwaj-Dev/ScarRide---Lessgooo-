import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { findRepoRoot, loadFareTables, loadRegions } from '@scarride/config';
import type { EngineLeg } from './transit/compose.js';
import { FareBook } from './transit/fares.js';

const root = findRepoRoot();
const { regions } = loadRegions(root);
const tables = loadFareTables(regions, join(root, 'packs'));
const book = new FareBook([...tables.values()].flat());

const ride = (feed: string, from: string, to: string): EngineLeg => ({
  mode: 'SUBWAY',
  transitLeg: true,
  distance: 1000,
  start: { scheduledTime: '2026-12-21T10:00:00+05:30' },
  end: { scheduledTime: '2026-12-21T10:10:00+05:30' },
  from: { name: from, lat: 17.4, lon: 78.4 },
  to: { name: to, lat: 17.4, lon: 78.5 },
  route: { gtfsId: `${feed}:X` },
});
const asOf = '2026-12-18T00:00:00.000Z';
const values = (rides: EngineLeg[]) => {
  const t = book.tickets(rides, asOf);
  return rides.map((r) => {
    const f = t.get(r);
    return f === undefined || f === 'included' ? f : f.value;
  });
};

describe('operator fare tables', () => {
  it("has the operator's current fares, the same in both directions", () => {
    expect(book.lookup('hmrl', 'Miyapur', 'Ameerpet')).toBe(47);
    expect(book.lookup('hmrl', 'Ameerpet', 'Miyapur')).toBe(47);
    expect(book.lookup('hmrl', 'JBS Parade Ground', 'Mahatma Gandhi Bus Station')).toBe(37);
    // The operator's file prices this short trip at ₹66.
    expect(book.lookup('hmrl', 'RTC Cross Roads', 'Osmania Medical College')).toBe(28);
    expect(book.lookup('ncrtc', 'Sahibabad', 'Modinagar North')).toBe(90);
    expect(book.lookup('hmrl', 'Miyapur', 'Nowhere')).toBeNull();
  });

  it('sells one ticket across a change of line, also over the listed walkway', () => {
    const viaStation = [ride('hmrl', 'Miyapur', 'Ameerpet'), ride('hmrl', 'Ameerpet', 'Raidurg')];
    expect(values(viaStation)).toEqual([book.lookup('hmrl', 'Miyapur', 'Raidurg'), 'included']);
    const viaWalkway = [
      ride('hmrl', 'Nagole', 'Parade Ground'),
      ride('hmrl', 'JBS Parade Ground', 'Musheerabad'),
    ];
    expect(values(viaWalkway)).toEqual([book.lookup('hmrl', 'Nagole', 'Musheerabad'), 'included']);
  });

  it('charges again when the rider leaves one station and enters another', () => {
    expect(
      values([ride('hmrl', 'Miyapur', 'Ameerpet'), ride('hmrl', 'Begumpet', 'Nagole')]),
    ).toEqual([47, book.lookup('hmrl', 'Begumpet', 'Nagole')]);
  });

  it('never adds up shorter tickets when the through fare is unknown', () => {
    expect(
      values([
        ride('hmrl', 'Secunderabad West', 'Mahatma Gandhi Bus Station'),
        ride('hmrl', 'Mahatma Gandhi Bus Station', 'Osmania Medical College'),
      ]),
    ).toEqual([null, 'included']);
  });

  it('leaves operators without a table alone', () => {
    const t = values([ride('dtc', 'A', 'B'), ride('ncrtc', 'Sahibabad', 'Ghaziabad')]);
    expect(t).toEqual([undefined, 30]);
  });
});

describe('building a zone fare table', () => {
  // Three stations 3 km apart; the file still has the old fares.
  const stops = ['A', 'B', 'C'].map((n) => ({ stop_id: n, stop_name: n, zone_id: n }));
  const stopTimes = stops.map((s, i) => ({
    trip_id: 't',
    stop_id: s.stop_id,
    stop_sequence: String(i),
    shape_dist_traveled: String(i * 3000),
  }));
  const fareAttributes = [
    { fare_id: 'short', price: '20' },
    { fare_id: 'long', price: '30' },
  ];
  const rule = (a: string, b: string, f: string) => ({
    origin_id: a,
    destination_id: b,
    fare_id: f,
  });
  const def = {
    feed: 'x',
    source: 's',
    url: 'https://example.org/',
    checkedOn: '2026-12-18',
    zones: [
      { upToKm: 4, before: 20, fare: 18 },
      { upToKm: null, before: 30, fare: 27 },
    ],
  };
  const build = async (d: object, rules: object[]) => {
    const url = pathToFileURL(join(root, 'infra/transit/fares.mjs')).href;
    const { buildFareTable } = (await import(url)) as {
      buildFareTable: (d: object, t: object) => { rows: (number | null)[][] };
    };
    return buildFareTable(d, { stops, stopTimes, fareAttributes, fareRules: rules }).rows;
  };

  it('reprices the file to the current fare', async () => {
    const rules = [rule('A', 'B', 'short'), rule('B', 'C', 'short'), rule('A', 'C', 'long')];
    expect(await build(def, rules)).toEqual([[18, 27], [18], []]);
  });

  it('stops when a fare does not fit the track distance, unless it was put right', async () => {
    const rules = [rule('A', 'B', 'long'), rule('B', 'C', 'short'), rule('A', 'C', 'long')];
    await expect(build(def, rules)).rejects.toThrow(/A - B: ₹27, 3 km/);
    expect(await build({ ...def, corrected: [['A', 'B', 18]] }, rules)).toEqual([
      [18, 27],
      [18],
      [],
    ]);
    expect(await build({ ...def, unknown: [['A', 'B']] }, rules)).toEqual([[null, 27], [18], []]);
  });

  it('stops on a fare that is not in the published zones', async () => {
    await expect(
      build({ ...def, zones: [{ upToKm: null, before: 30, fare: 27 }] }, [rule('A', 'B', 'short')]),
    ).rejects.toThrow(/₹20 is not in/);
  });
});
