import { describe, expect, it } from 'vitest';
import type { LngLat } from './maps.js';
import { haversine } from './polyline.js';
import { TRIM_M, trimRide, type RideEvent, type RideLog } from './ride-log.js';

/** One point every 10 s, about 100 m apart, heading east. */
const ride = (n: number, events: RideEvent[] = []): RideLog => ({
  format: 'scarride-ride/1',
  id: 'r1',
  ride: 'other',
  startedAt: 0,
  endedAt: n * 10_000,
  phone: {},
  points: Array.from({ length: n }, (_, i) => ({
    t: i * 10_000,
    at: [78.4 + i * 0.00094, 17.4] as LngLat,
    accuracyM: 10,
    speed: null,
    heading: null,
  })),
  events,
});

describe('trimming a test ride before it is shared', () => {
  it('keeps only what lies between the entrance and exit marks', () => {
    const r = trimRide(
      ride(30, [
        { t: 1_000, kind: 'screen-off' },
        { t: 55_000, kind: 'entrance' },
        { t: 120_000, kind: 'train-left' },
        { t: 205_000, kind: 'exit' },
        { t: 250_000, kind: 'screen-off' },
      ]),
    );
    expect(r.points.map((p) => p.t / 10_000)).toEqual([
      6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20,
    ]);
    expect(r.events.map((e) => e.kind)).toEqual(['entrance', 'train-left', 'exit']);
    expect([r.startedAt, r.endedAt]).toEqual([60_000, 200_000]);
  });

  it('removes 200 m at each end when the marks were forgotten', () => {
    const full = ride(30);
    const r = trimRide(full);
    const ends = [full.points[0], full.points[29]].flatMap((p) => (p ? [p.at] : []));
    expect(ends).toHaveLength(2);
    expect(r.points.length).toBeGreaterThan(20);
    for (const p of r.points)
      for (const end of ends) expect(haversine(p.at, end)).toBeGreaterThan(TRIM_M);
  });

  it('hands over no position at all when the whole ride is within 200 m', () => {
    expect(trimRide(ride(2)).points).toEqual([]);
  });
});
