import { describe, expect, it } from 'vitest';
import {
  breakEvenValueOfHour,
  decodePolyline,
  distanceToLine,
  encodePolyline,
  haversine,
  inBBox,
  moneyFor,
  rankOptions,
} from './index.js';

describe('polyline', () => {
  it('decodes the reference example from the format documentation', () => {
    expect(decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@', 5)).toEqual([
      [-120.2, 38.5],
      [-120.95, 40.7],
      [-126.453, 43.252],
    ]);
  });
  it('round-trips at precision 5 and 6', () => {
    const pts = [
      [77.209, 28.6139],
      [77.2167, 28.6448],
      [77.1025, 28.7041],
    ] as const;
    for (const p of [5, 6] as const) {
      const back = decodePolyline(encodePolyline(pts, p), p);
      back.forEach((q, i) => {
        const want = pts[i] ?? [NaN, NaN];
        expect(q[0]).toBeCloseTo(want[0], p);
        expect(q[1]).toBeCloseTo(want[1], p);
      });
    }
  });
});

describe('geometry helpers', () => {
  it('haversine: Connaught Place to India Gate is about 2.4 km', () => {
    expect(haversine([77.2167, 28.6315], [77.2295, 28.6129])).toBeGreaterThan(2300);
    expect(haversine([77.2167, 28.6315], [77.2295, 28.6129])).toBeLessThan(2500);
  });
  it('distance to a line is ~0 on the line and grows away from it', () => {
    const line = [
      [77.0, 28.6],
      [77.1, 28.6],
    ] as const;
    expect(distanceToLine([77.05, 28.6], line)).toBeLessThan(1);
    const d = distanceToLine([77.05, 28.601], line);
    expect(d).toBeGreaterThan(100);
    expect(d).toBeLessThan(120);
  });
  it('bbox check', () => {
    expect(inBBox([77.2, 28.6], [76.8, 28.2, 77.75, 28.95])).toBe(true);
    expect(inBBox([72.8, 19.0], [76.8, 28.2, 77.75, 28.95])).toBe(false);
  });
});

describe('cost-versus-time ranking (R7)', () => {
  const tollRoad = { id: 'toll', minutes: 40, money: 85 };
  const free = { id: 'free', minutes: 49, money: 0 };

  it('at ₹0 per hour the cheapest wins; at a high value the fastest wins', () => {
    expect(rankOptions([tollRoad, free], { valueOfHour: 0 }).find((r) => r.rank === 1)?.id).toBe(
      'free',
    );
    expect(rankOptions([tollRoad, free], { valueOfHour: 1200 }).find((r) => r.rank === 1)?.id).toBe(
      'toll',
    );
  });

  it('shows exactly what each extra minute saves', () => {
    const r = rankOptions([tollRoad, free], { valueOfHour: 300 }).find((x) => x.id === 'free');
    expect(r?.vsFastest).toEqual({ extraMinutes: 9, saves: 85, perMinute: 9.4 });
  });

  it('break-even value of time is consistent with the ranking', () => {
    const be = breakEvenValueOfHour(tollRoad, free);
    expect(be).toBe(567);
    expect(rankOptions([tollRoad, free], { valueOfHour: 560 }).find((r) => r.rank === 1)?.id).toBe(
      'free',
    );
    expect(rankOptions([tollRoad, free], { valueOfHour: 570 }).find((r) => r.rank === 1)?.id).toBe(
      'toll',
    );
    expect(breakEvenValueOfHour(free, tollRoad)).toBeNull();
  });

  it('never ranks an option with an unknown fee as if it were free', () => {
    const unknown = { id: 'unknown', minutes: 30, money: null };
    const out = rankOptions([tollRoad, free, unknown], { valueOfHour: 0 });
    expect(out.find((r) => r.id === 'unknown')).toMatchObject({ rank: null, costToYou: null });
    expect(out.find((r) => r.id === 'toll')?.vsFastest).toBeUndefined();
    expect(
      out
        .filter((r) => r.rank !== null)
        .map((r) => r.rank)
        .sort(),
    ).toEqual([1, 2]);
  });

  it('adds running cost per km only when set', () => {
    expect(moneyFor(85, 20_000)).toBe(85);
    expect(moneyFor(85, 20_000, 5)).toBe(185);
    expect(moneyFor(null, 20_000, 5)).toBeNull();
  });

  it('rejects a negative value of time', () => {
    expect(() => rankOptions([free], { valueOfHour: -1 })).toThrow(RangeError);
  });
});
