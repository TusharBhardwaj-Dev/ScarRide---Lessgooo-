import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { findRepoRoot } from '@scarride/config';

const { cityFinder, countStops } = await import(
  pathToFileURL(join(findRepoRoot(), 'infra/transit/cities.mjs')).href
);

/** Which city a stop belongs to, where several share one timetable (config/areas). */
const square = (w: number, s: number, e: number, n: number) => [
  [w, s],
  [e, s],
  [e, n],
  [w, n],
  [w, s],
];
const area = (level: string, name: string, ...rings: number[][][]) => ({
  properties: { admin_level: level, name },
  geometry: { type: 'Polygon', coordinates: rings },
});
const boundaries = {
  features: [
    area('5', 'District', square(0, 0, 4, 4)),
    area('8', 'Town', square(0, 0, 2, 2)),
    area('4', 'State', square(4, 0, 8, 4), square(5, 1, 6, 2)),
  ],
};
const cities = [
  { id: 'near', center: [4.02, 1], within: { km: 5 } },
  { id: 'town', center: [1, 1], within: { admin: ['8:Town'] } },
  { id: 'rest', center: [3, 3], within: { admin: ['5:District'], except: ['8:Town'] } },
  { id: 'state', center: [7, 1], within: { admin: ['4:State'] } },
];

describe('cities of a shared area', () => {
  const find = cityFinder(cities, boundaries);

  it('keeps a town apart from the district around it', () => {
    expect(find([1, 1])).toBe('town');
    expect(find([3, 3])).toBe('rest');
  });

  it('uses the distance only where no boundary matches, and skips holes', () => {
    expect(find([4.01, 1])).toBe('state');
    expect(find([5.5, 1.5])).toBeNull();
    expect(find([4.02, -0.01])).toBeNull();
  });

  it('refuses a boundary the map does not have', () => {
    expect(() =>
      cityFinder([{ id: 'x', center: [0, 0], within: { admin: ['6:Gone'] } }], boundaries),
    ).toThrow(/No boundary "6:Gone"/);
  });

  it('counts only stops that a trip serves, and says 0 for the others', () => {
    const stop = (stop_id: string, lon: number, lat: number) => ({
      stop_id,
      stop_lon: String(lon),
      stop_lat: String(lat),
    });
    const stops = [stop('a', 1, 1), stop('b', 1.5, 1), stop('c', 3, 3), stop('far', 50, 50)];
    expect(countStops({ cities, find }, stops, new Set(['a', 'c', 'far']))).toEqual({
      near: 0,
      town: 1,
      rest: 1,
      state: 0,
    });
  });
});
