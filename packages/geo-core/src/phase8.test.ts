import { describe, expect, it } from 'vitest';
import { alertsForTrip, distanceToPath, toAvoid, type TravelAlert } from './alerts.js';
import {
  bandOf,
  meetCandidates,
  meetScore,
  readSharedTrip,
  reliability,
  sharedPosition,
  shareTrip,
  type RideRecord,
} from './community.js';
import { alertsAt, changesOf, serviceAt, tripChange, type Scenario } from './replay.js';
import type { TransitItinerary } from './transit.js';

const T0 = Date.parse('2026-12-21T18:00:00+05:30');
const iso = (min: number) => new Date(T0 + min * 60_000).toISOString();
const name = { en: 'x', hi: 'x' };
const alert = (over: Partial<TravelAlert>): TravelAlert => ({
  id: 'a',
  kind: 'waterlogging',
  severity: 'warn',
  title: name,
  text: name,
  from: iso(0),
  until: iso(120),
  source: { name: 'test' },
  provenance: 'live',
  ...over,
});

describe('alerts', () => {
  const path = [
    [77.2, 28.6],
    [77.3, 28.6],
  ] as const;
  it('measures to the line between points, not only to the points', () => {
    expect(distanceToPath([77.25, 28.601], path)).toBeCloseTo(111, 0);
    expect(distanceToPath([77.2, 28.61], path)).toBeCloseTo(1113, 0);
  });
  it('keeps what is near, on a line of the trip, or city-wide, and in time', () => {
    const near = (id: string, lat: number) =>
      alert({ id, near: { at: [77.25, lat], radiusM: 300 } });
    const found = alertsForTrip(
      [
        near('near', 28.602),
        near('far', 28.65),
        alert({ id: 'line', lines: ['Red'], severity: 'severe' }),
        alert({ id: 'other-line', lines: ['Blue'] }),
        alert({ id: 'city', severity: 'info' }),
        alert({ id: 'over', until: iso(5) }),
      ],
      { path, lines: ['Red'], from: T0 + 10 * 60_000, until: T0 + 60 * 60_000 },
    );
    expect(found.map((a) => a.id)).toEqual(['line', 'near', 'city']);
  });
  it('gives roads only the points to keep away from', () => {
    const at: [number, number] = [77.2, 28.6];
    const all = [
      alert({ avoid: true, near: { at, radiusM: 100 } }),
      alert({ near: { at, radiusM: 100 } }),
    ];
    expect(toAvoid(all, T0)).toEqual([at]);
    expect(toAvoid(all, T0 + 3 * 3_600_000)).toEqual([]);
  });
});

const ride = (line: string, dep: number, arr: number): TransitItinerary =>
  ({
    id: line,
    departAt: iso(dep - 5),
    arriveAt: iso(arr + 5),
    legs: [
      {
        kind: 'walk',
        from: { name: 'Home' },
        to: { name: 'S' },
        departAt: iso(dep - 5),
        arriveAt: iso(dep),
        distanceM: 300,
      },
      {
        kind: 'ride',
        line: { name: `Line ${line}`, shortName: line, color: '#112233' },
        from: { name: 'S' },
        to: { name: 'E' },
        departAt: { value: iso(dep) },
        arriveAt: { value: iso(arr) },
      },
    ],
  }) as unknown as TransitItinerary;

describe('replay engine', () => {
  const s: Scenario = {
    id: 'rain',
    title: name,
    about: name,
    startAt: '18:00',
    events: [
      { type: 'delay', line: 'A', minutes: 8, from: 5, until: 30 },
      { type: 'cancel', line: 'C', from: 20 },
      { type: 'crowd', line: 'A', level: 'high', from: 0 },
      {
        type: 'alert',
        id: 'flood',
        kind: 'waterlogging',
        severity: 'severe',
        title: name,
        text: name,
        place: { along: 0.5, radiusM: 400 },
        avoid: true,
        from: 10,
        until: 40,
      },
    ],
  };
  it('is the same every time, and only shows what is on at that minute', () => {
    expect(serviceAt(s, 0)).toEqual({ delayMin: {}, cancelled: [], crowd: { A: 'high' } });
    expect(serviceAt(s, 25)).toEqual({
      delayMin: { A: 8 },
      cancelled: ['C'],
      crowd: { A: 'high' },
    });
    expect(serviceAt(s, 30).delayMin).toEqual({});
    expect(changesOf(s)).toEqual([0, 5, 10, 20, 30, 40]);
  });
  it('puts a flooded road on the way, and labels it Demo', () => {
    const trip = { from: [77, 28] as const, to: [78, 29] as const };
    expect(alertsAt(s, 9, T0, trip)).toEqual([]);
    expect(alertsAt(s, 10, T0, trip)[0]).toMatchObject({
      provenance: 'demo',
      near: { at: [77.5, 28.5] },
      avoid: true,
      from: iso(10),
      until: iso(40),
    });
  });
  it('says what a change means for the chosen trip', () => {
    const chosen = ride('A', 10, 40);
    expect(tripChange(chosen, [ride('A', 11, 41), ride('C', 10, 60)])).toBeNull();
    expect(tripChange(chosen, [ride('A', 18, 48), ride('C', 10, 60)])).toMatchObject({
      kind: 'moved',
      minutes: 8,
    });
    expect(tripChange(chosen, [ride('A', 30, 60), ride('C', 10, 45)])).toMatchObject({
      better: { id: 'C' },
    });
    expect(tripChange(chosen, [ride('C', 10, 60)])).toMatchObject({
      kind: 'gone',
      instead: { id: 'C' },
    });
    expect(tripChange(chosen, [])).toEqual({ kind: 'gone' });
  });
});

describe('reliability score', () => {
  const some = (n: number, lateMin: number): RideRecord[] =>
    Array.from({ length: n }, () => ({ line: 'A', band: 'evening', lateMin }));
  it('stays hidden until there are 30 rides', () => {
    expect(reliability(some(29, 0), 'A', 'evening')).toBeNull();
    expect(reliability(some(60, 0), 'A', 'morning')).toBeNull();
    expect(reliability(some(30, 0), 'A', 'evening')?.verdict).toBe('usually-on-time');
  });
  it('tells often from sometimes', () => {
    expect(reliability([...some(70, 1), ...some(30, 9)], 'A', 'evening')).toMatchObject({
      verdict: 'sometimes-late',
      onTime: 0.7,
      typicalLateMin: 9,
    });
    expect(reliability([...some(20, 1), ...some(30, 12)], 'A', 'evening')?.verdict).toBe(
      'often-late',
    );
  });
  it('knows the hour in India', () => {
    expect(bandOf(Date.parse('2026-12-21T18:30:00+05:30'))).toBe('evening');
    expect(bandOf(Date.parse('2026-12-21T07:00:00+05:30'))).toBe('morning');
    expect(bandOf(Date.parse('2026-12-21T00:10:00+05:30'))).toBe('night');
  });
});

describe('meeting in the middle', () => {
  const p = (id: string, x: number) => ({ id, name: { en: id }, at: [x, 17] as const });
  it('looks between the friends first, and not at neighbours twice', () => {
    const found = meetCandidates(
      [
        [78, 17],
        [78.2, 17],
      ],
      [p('end', 78), p('middle', 78.1), p('beside', 78.101), p('almost', 78.13)],
      2,
    );
    expect(found.map((x) => x.id)).toEqual(['middle', 'almost']);
  });
  it('prefers fair to short for one', () => {
    expect(meetScore([30, 32], [20, 20])).toBeLessThan(meetScore([5, 50], [10, 40]));
  });
});

describe('shared trips', () => {
  const t = shareTrip(ride('A', 10, 40), { from: 'Home', to: 'Work' }, true);
  it('survive the link, and end two hours after arrival', () => {
    expect(readSharedTrip(JSON.parse(JSON.stringify(t)))).toEqual(t);
    expect(t.expires).toBe(iso(165));
    expect(readSharedTrip({ ...t, expires: iso(9999) })?.expires).toBe(iso(165));
  });
  it('refuses anything else', () => {
    for (const bad of [
      null,
      {},
      { ...t, v: 2 },
      { ...t, from: 'x'.repeat(200) },
      { ...t, departAt: 'now' },
      { ...t, legs: [{ line: 1 }] },
      { ...t, legs: Array.from({ length: 30 }, () => t.legs[0]) },
    ])
      expect(readSharedTrip(bad)).toBeNull();
    expect(
      readSharedTrip({ ...t, legs: [{ ...t.legs[0], color: 'url(x)' }] })?.legs[0],
    ).not.toHaveProperty('color');
  });
  it('say where the trip should be', () => {
    expect(sharedPosition(t, T0)).toEqual({ state: 'before' });
    expect(sharedPosition(t, T0 + 20 * 60_000)).toEqual({ state: 'on', leg: 1, waiting: false });
    expect(sharedPosition(t, T0 + 50 * 60_000)).toEqual({ state: 'after' });
    expect(sharedPosition(t, T0 + 999 * 60_000)).toEqual({ state: 'expired' });
  });
});
