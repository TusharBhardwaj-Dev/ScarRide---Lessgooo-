import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { findRepoRoot, loadRegions, loadStationGuides, loadTimetables } from '@scarride/config';
import type { OfflineTimetable } from '@scarride/geo-core';

/** The timetable phones save (Phase 5, R9). */
const root = findRepoRoot();
const packs = join(root, 'packs');
const { regions } = loadRegions(root);
const tables = loadTimetables(regions, packs);

const { buildTimetable } = (await import(
  pathToFileURL(join(root, 'infra/transit/timetable.mjs')).href
)) as { buildTimetable: (t: Record<string, Record<string, string>[]>) => OfflineTimetable };

describe('the timetable file for phones', () => {
  it('exists only for Hyderabad: no other licence lets us pass the data on', () => {
    expect([...tables.keys()]).toEqual(['in-tg-hyderabad']);
    expect(tables.get('in-tg-hyderabad')?.path).toMatch(
      /^in-tg-hyderabad\/[\d.]+\/timetable\.json\?v=[0-9a-f]{12}$/,
    );
  });

  it('carries the credit, and knows every station and platform in the station guides', () => {
    const file = tables.get('in-tg-hyderabad');
    const tt = JSON.parse(
      readFileSync(join(packs, file?.path.split('?')[0] ?? ''), 'utf8'),
    ) as OfflineTimetable;
    expect(tt.attribution).toBe('Contains data provided by Hyderabad Metro Rail Ltd.');
    const guides = loadStationGuides(regions, packs).get('in-tg-hyderabad');
    const called = new Set(tt.patterns.flatMap((p) => p.stops.map(([s]) => s)));
    expect([...called].sort()).toEqual(guides?.stations.map((s) => s.id).sort());
    const platforms = new Map(
      guides?.stations.map((s) => [s.id, Object.values(s.platforms)] as const),
    );
    for (const p of tt.patterns) {
      expect(guides?.lines.map((l) => l.name)).toContain(p.line);
      for (const [s, platform] of p.stops) expect(platforms.get(s)).toContain(platform);
    }
    for (const r of tt.runs) expect(r.times.length).toBe((tt.patterns[r.p]?.stops.length ?? 0) * 2);
  });
});

describe('building it', () => {
  const base = {
    stops: [
      { stop_id: 'A1', parent_station: 'A', platform_code: '1' },
      { stop_id: 'B1', parent_station: 'B', platform_code: '1' },
    ],
    routes: [{ route_id: 'R', route_long_name: 'Red Line' }],
    trips: [
      { trip_id: 't1', route_id: 'R', service_id: 'WK', trip_headsign: 'B' },
      { trip_id: 't2', route_id: 'R', service_id: 'WK', trip_headsign: 'B' },
    ],
    stopTimes: ['t1|06:00:00|06:02:00', 't2|24:10:00|24:12:00'].flatMap((x) => {
      const [trip_id = '', a = '', b = ''] = x.split('|');
      return [
        { trip_id, stop_id: 'A1', stop_sequence: '1', arrival_time: a, departure_time: a },
        { trip_id, stop_id: 'B1', stop_sequence: '2', arrival_time: b, departure_time: b },
      ];
    }),
    calendar: [
      {
        service_id: 'WK',
        ...{ monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1' },
        ...{ saturday: '0', sunday: '0', start_date: '20261201', end_date: '20261231' },
      },
    ],
    calendarDates: [],
  };

  it('puts trains with the same stops and running times together', () => {
    const tt = buildTimetable(base);
    expect(tt.patterns).toEqual([
      { line: 'Red Line', to: 'B', stops: [['A', '1'], ['B', '1']] }, // prettier-ignore
    ]);
    expect(tt.runs).toEqual([{ p: 0, times: [0, 0, 120, 120], starts: { WK: [21_600, 87_000] } }]);
    expect(tt.services.WK).toEqual({
      days: [1, 1, 1, 1, 1, 0, 0],
      from: '2026-12-01',
      to: '2026-12-31',
    });
  });

  it('stops the build for special service days and unknown platforms', () => {
    const special = [{ service_id: 'WK', date: '20261225', exception_type: '2' }];
    expect(() => buildTimetable({ ...base, calendarDates: special })).toThrow(/special service/);
    const stops = [{ stop_id: 'A1', parent_station: 'A', platform_code: '' }];
    expect(() => buildTimetable({ ...base, stops })).toThrow(/No platform number/);
  });
});
