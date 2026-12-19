import { describe, expect, it } from 'vitest';
import type { LngLat } from './maps.js';
import { encodePolyline } from './polyline.js';
import { alongLine, previewScenes } from './preview.js';
import type { Sourced } from './provenance.js';
import type { TransitItinerary, TransitLeg } from './transit.js';

const at = '2026-12-19T10:00:00+05:30';
const time: Sourced<string> = { value: at, provenance: 'scheduled', source: 'test', asOf: at };
const line = (points: LngLat[]) => ({ polyline: encodePolyline(points), precision: 5 as const });
const P: Record<string, LngLat> = {
  home: [78.45, 17.43],
  A: [78.46, 17.43],
  B: [78.46, 17.45],
  C: [78.46, 17.47],
  end: [78.47, 17.47],
};
const ref = (name: string) => ({ name, location: P[name.replace(/\d/, '')] as LngLat });
const walk = (from: string, to: string, distanceM: number): TransitLeg => ({
  kind: 'walk',
  from: ref(from),
  to: ref(to),
  departAt: at,
  arriveAt: at,
  distanceM,
  geometry: line([ref(from).location, ref(to).location]),
});
const ride = (from: string, to: string, between: string[] = [], points?: LngLat[]): TransitLeg => ({
  kind: 'ride',
  mode: 'metro',
  line: { name: 'Red Line', operator: 'Test' },
  from: ref(from),
  to: ref(to),
  departAt: time,
  arriveAt: time,
  intermediateStops: between,
  distanceM: 2000,
  geometry: line(points ?? [ref(from).location, ref(to).location]),
});
const trip = (...legs: TransitLeg[]) => ({ legs }) as TransitItinerary;
const kinds = (it: TransitItinerary) => previewScenes(it).map((s) => s.kind);

describe('previewScenes', () => {
  it('shows a change inside one station as the change, not as a walk', () => {
    const it = trip(
      walk('home', 'A', 400),
      ride('A', 'B'),
      walk('B', 'B', 240),
      ride('B', 'C'),
      walk('C', 'end', 10),
    );
    expect(kinds(it)).toEqual(['start', 'walk', 'board', 'ride', 'board', 'ride', 'arrive']);
    const boards = previewScenes(it).filter((s) => s.kind === 'board');
    expect(boards.map((s) => s.change)).toEqual([false, true]);
  });

  it('keeps a real walk between two different stops', () => {
    const scenes = previewScenes(
      trip(ride('A', 'B'), walk('B', 'B2', 180), ride('B2', 'C'), walk('C', 'end', 500)),
    );
    const walks = scenes.flatMap((s) => (s.kind === 'walk' ? [s.to] : []));
    expect(walks).toEqual(['B2', null]);
  });

  it('starts and ends where the trip does, and never makes up a missing line', () => {
    const scenes = previewScenes(trip(walk('home', 'A', 400), ride('A', 'B', [], [])));
    expect(scenes[0]?.path).toEqual([P.home]);
    expect(scenes.at(-1)?.path).toEqual([P.B]);
    expect(scenes.find((s) => s.kind === 'ride')?.path).toEqual([P.B]);
  });

  it('gives long rides more time, up to a limit', () => {
    const sec = (n: number) =>
      previewScenes(trip(ride('A', 'B', Array(n).fill('x')))).find((s) => s.kind === 'ride')
        ?.showSec;
    expect(sec(0)).toBe(3);
    expect(sec(5)).toBeGreaterThan(3);
    expect(sec(60)).toBe(10);
  });

  it('is empty for a trip without legs', () => {
    expect(previewScenes(trip())).toEqual([]);
  });
});

describe('alongLine', () => {
  it('moves by distance, not by point', () => {
    const f = alongLine([
      [78, 17],
      [78, 17.001],
      [78, 17.01],
    ]);
    expect(f(0)).toEqual([78, 17]);
    expect(f(0.5)[1]).toBeCloseTo(17.005, 6);
    expect(f(1)[1]).toBeCloseTo(17.01, 9);
    expect(f(7)[1]).toBeCloseTo(17.01, 9);
  });

  it('copes with one point and repeated points', () => {
    expect(alongLine([[78, 17]])(0.4)).toEqual([78, 17]);
    const same = alongLine([
      [78, 17],
      [78, 17],
      [78, 17.01],
      [78, 17.01],
    ]);
    for (const x of [0, 0.5, 1]) expect(same(x).every(Number.isFinite)).toBe(true);
  });
});
