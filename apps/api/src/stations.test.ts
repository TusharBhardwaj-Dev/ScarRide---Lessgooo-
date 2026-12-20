import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  findRepoRoot,
  loadRegions,
  loadStationGuides,
  loadTimetables,
  PackStationsSchema,
} from '@scarride/config';
import type { OfflineTimetable } from '@scarride/geo-core';
import { ItineraryComposer, type EngineItinerary, type EngineLeg } from './transit/compose.js';
import { StationBook } from './transit/stations.js';

/** Station guides and the last-train rule (Phase 5), from the operator's file. */
const root = findRepoRoot();
const infra = (file: string) => import(pathToFileURL(join(root, 'infra/transit', file)).href);
const guides = loadStationGuides(loadRegions(root).regions, join(root, 'packs'));
const hyd = guides.get('in-tg-hyderabad');
const book = () => {
  if (!hyd) throw new Error('no Hyderabad guides');
  return new StationBook(hyd);
};
const station = (id: string) => {
  const s = hyd?.stations.find((x) => x.id === id);
  if (!s) throw new Error(`no station ${id}`);
  return s;
};

describe('Hyderabad station guides', () => {
  it('cover all 57 stations and 531 entrances, with the credit the licence asks for', () => {
    expect(hyd?.stations).toHaveLength(57);
    expect(hyd?.stations.flatMap((s) => s.entrances)).toHaveLength(531);
    expect(hyd?.attribution).toBe('Contains data provided by Hyderabad Metro Rail Ltd.');
    expect(PackStationsSchema.safeParse({ ...hyd, attribution: '' }).success).toBe(false);
  });

  it('give the platform by direction', () => {
    const directions = station('AME').lines.flatMap((l) =>
      l.directions.map((d) => `${l.name} > ${d.towards}: ${d.platforms.join('/')}`),
    );
    expect(directions).toEqual([
      'Blue Line > Nagole: 4',
      'Blue Line > Raidurg: 3',
      'Red Line > L. B. Nagar: 1',
      'Red Line > Miyapur: 2',
    ]);
  });

  it('never send a rider to a terminal platform where trains only arrive', () => {
    expect(station('MYP').lines[0]?.directions.map((d) => d.towards)).toEqual(['L. B. Nagar']);
  });

  it('mark entrances whose position looks wrong, and only those', () => {
    expect(station('AME').entrances.filter((e) => e.doubt)).toHaveLength(9);
    expect(station('MYP').entrances.filter((e) => e.doubt)).toEqual([]);
  });

  it('exist only where the licence allows passing the data on (not Delhi)', () => {
    expect([...guides.keys()]).toEqual(['in-tg-hyderabad']);
  });
});

describe('reading entrance names', () => {
  it('finds the arm and what is there, and refuses a name it cannot read', async () => {
    const { parseEntrance } = await infra('stations.mjs');
    expect(parseEntrance('AME Arm B Combined Staircase & Escalator')).toEqual({
      arm: 'B',
      kinds: ['stairs', 'escalator'],
    });
    expect(parseEntrance('MYP Arm A  Lift')).toEqual({ arm: 'A', kinds: ['lift'] });
    expect(() => parseEntrance('Main gate')).toThrow(/Cannot read/);
  });
});

describe('last-train rule', () => {
  const files = () => {
    const enc = (s: string) => new TextEncoder().encode(s);
    return {
      'trips.txt': enc('route_id,trip_id\nGREEN,ok\nGREEN,late\nRED,red-late\n'),
      'stop_times.txt': enc(
        [
          'trip_id,stop_sequence,departure_time',
          'ok,1,23:36:00',
          'ok,2,23:50:00',
          'late,1,23:42:00',
          'late,2,23:55:00',
          'red-late,1,23:59:00',
          '',
        ].join('\n'),
      ),
    };
  };
  const text = (b: Uint8Array) => new TextDecoder().decode(b);

  it('leaves out trains that start after the published last train, on that line only', async () => {
    const { dropLateTrains } = await infra('build-transit.mjs');
    const out = files();
    const change = dropLateTrains(out, { route: 'GREEN', published: '23:35' });
    expect(change).toContain('Left out 1 GREEN train');
    expect(text(out['trips.txt'])).toBe('route_id,trip_id\nGREEN,ok\nRED,red-late\n');
    expect(text(out['stop_times.txt'])).not.toContain('\nlate,');
    expect(text(out['stop_times.txt'])).toContain('ok,2,23:50:00');
  });

  it('stops the build when it no longer applies, so a corrected file is noticed', async () => {
    const { dropLateTrains } = await infra('build-transit.mjs');
    expect(() => dropLateTrains(files(), { route: 'GREEN', published: '23:50' })).toThrow(
      /no GREEN train/,
    );
  });
});

describe('platform numbers on a trip', () => {
  const stop = (gtfsId: string, name: string) => ({ name, lat: 17.4, lon: 78.4, stop: { gtfsId } });
  const ride: EngineLeg = {
    mode: 'SUBWAY',
    transitLeg: true,
    distance: 12_000,
    headsign: 'L. B. Nagar',
    start: { scheduledTime: '2026-12-18T10:00:00+05:30' },
    end: { scheduledTime: '2026-12-18T10:22:00+05:30' },
    from: stop('hmrl:MYP1', 'Miyapur'),
    to: stop('hmrl:AME1', 'Ameerpet'),
    route: { gtfsId: 'hmrl:RED', shortName: 'Red Line', longName: 'Red Line' },
  };
  const answer: EngineItinerary = {
    start: ride.start.scheduledTime,
    end: ride.end.scheduledTime,
    duration: 1320,
    numberOfTransfers: 0,
    walkDistance: 0,
    waitingTime: 0,
    legs: [ride],
  };
  const leg = (stations?: StationBook) =>
    new ItineraryComposer({
      engine: 'test',
      precision: 5,
      mode: () => 'metro',
      sources: [],
      faresInFeed: {},
      ...(stations ? { stations } : {}),
    }).plan([answer], '2026-12-18').itineraries[0]?.legs[0];

  it('come from the guide for that exact stop', () => {
    expect(leg(book())?.from).toMatchObject({ platform: '1', station: 'MYP' });
  });

  it('are left out, not guessed, where there is no guide', () => {
    expect(leg()?.from.platform).toBeUndefined();
  });
});

describe('the line around a ride, for live guidance', () => {
  const file = loadTimetables(loadRegions(root).regions, join(root, 'packs')).get(
    'in-tg-hyderabad',
  );
  const timetable = JSON.parse(
    readFileSync(join(root, 'packs', file?.path.split('?')[0] ?? ''), 'utf8'),
  ) as OfflineTimetable;
  if (!hyd) throw new Error('no Hyderabad guides');
  const full = new StationBook(hyd, timetable);
  const stop = (id: string) => ({ name: id, station: id }) as never;

  it('has every stop in the direction of travel, with run times and platforms', () => {
    const way = full.way('Blue Line', stop('AME'), stop('BEG'));
    expect(way?.stops).toHaveLength(23);
    expect(way?.towards).toEqual({ ahead: 'Nagole', back: 'Raidurg' });
    expect(way && way.alight - way.board).toBe(1);
    expect(way?.runSec).toHaveLength(22);
    expect(Math.min(...(way?.runSec ?? []))).toBeGreaterThan(40);
    expect(way?.stops[way.board]).toMatchObject({
      name: 'Ameerpet',
      platforms: { ahead: ['4'], back: ['3'] },
    });
  });

  it('turns round with the rider', () => {
    const way = full.way('Blue Line', stop('BEG'), stop('AME'));
    expect(way?.towards).toEqual({ ahead: 'Raidurg', back: 'Nagole' });
    expect(way && way.alight - way.board).toBe(1);
  });

  it('is absent rather than guessed without run times or for another line', () => {
    expect(book().way('Blue Line', stop('AME'), stop('BEG'))).toBeUndefined();
    expect(full.way('Green Line', stop('AME'), stop('BEG'))).toBeUndefined();
  });
});
