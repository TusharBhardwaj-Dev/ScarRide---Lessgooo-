import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findRepoRoot, loadRegions, loadStationGuides, loadTicketRules } from '@scarride/config';
import { guideSteps, liftEnds, type LngLat, type TransitItinerary } from '@scarride/geo-core';
import type { Walker } from './routing/walker.js';
import { ItineraryComposer, type EngineLeg } from './transit/compose.js';
import { useEntrances } from './transit/entrances.js';
import { StationBook } from './transit/stations.js';

/** Trip steps (Phase 5 slice 4) on the real Hyderabad station guides. */
const root = findRepoRoot();
const { regions } = loadRegions(root);
const guides = loadStationGuides(regions, join(root, 'packs')).get('in-tg-hyderabad');
if (!guides) throw new Error('no Hyderabad guides');
const book = new StationBook(guides);
const day = (hm: string) => `2026-12-18T${hm}:00+05:30`;
const ms = (iso: string | null | undefined) => Date.parse(iso ?? '');

const HOME: LngLat = [78.46, 17.4405];
const stop = (id: string, name: string) => {
  const at = guides.stations.find((s) => s.name === name)?.location ?? [0, 0];
  return { name, lat: at[1], lon: at[0], stop: { gtfsId: `hmrl:${id}` } };
};
const here = (name: string, [lon, lat]: LngLat) => ({ name, lon, lat });
const ride = (
  line: string,
  a: ReturnType<typeof stop>,
  b: ReturnType<typeof stop>,
  t: [string, string],
): EngineLeg => ({
  mode: 'SUBWAY',
  transitLeg: true,
  distance: 1000,
  headsign: null,
  start: { scheduledTime: day(t[0]) },
  end: { scheduledTime: day(t[1]) },
  from: a,
  to: b,
  route: { gtfsId: `hmrl:${line}`, longName: `${line} Line` },
  intermediateStops: [],
});

/** Begumpet to Nampally, changing at Ameerpet, the way the engine answers it. */
function trip(): TransitItinerary {
  const legs: EngineLeg[] = [
    {
      mode: 'WALK',
      transitLeg: false,
      distance: 500,
      start: { scheduledTime: day('11:03') },
      end: { scheduledTime: day('11:09') },
      from: here('Start', HOME),
      to: stop('BEG1', 'Begumpet'),
    },
    ride('Blue', stop('BEG1', 'Begumpet'), stop('AME3', 'Ameerpet'), ['11:09', '11:12']),
    ride('Red', stop('AME1', 'Ameerpet'), stop('NAM1', 'Nampally'), ['11:22', '11:33']),
  ];
  const plan = new ItineraryComposer({
    engine: 'test',
    precision: 5,
    mode: () => 'metro',
    sources: [],
    faresInFeed: {},
    stations: book,
  }).plan(
    [
      {
        start: day('11:03'),
        end: day('11:33'),
        duration: 1800,
        numberOfTransfers: 1,
        walkDistance: 500,
        waitingTime: 600,
        legs,
      },
    ],
    day('08:00'),
  );
  const [first] = plan.itineraries;
  if (!first) throw new Error('no trip');
  return first;
}

describe('trip times', () => {
  it('leave early enough to buy a ticket and reach the platform', () => {
    const it0 = trip();
    // Train 11:09, less 4 min in the station, 2 min for a ticket and a 6 min walk.
    expect(it0.departAt).toBe(day('10:57'));
    expect(it0.legs[0]).toMatchObject({ departAt: day('10:57'), arriveAt: day('11:03') });
  });

  it('add up to exactly the time between leaving and arriving', () => {
    const it0 = trip();
    expect(it0.doorToDoor.totalSec.value).toBe((ms(it0.arriveAt) - ms(it0.departAt)) / 1000);
    // A 10 min gap at Ameerpet: 4 in the station, 6 waiting.
    expect(it0.doorToDoor.inStationSec.value).toBe(8 * 60);
    expect(it0.doorToDoor.waitSec.value).toBe(6 * 60);
  });

  it('never call a walking time a timetable time', () => {
    expect(trip().doorToDoor.walkSec.provenance).toBe('estimated');
  });
});

describe('street entrances', () => {
  const asked: LngLat[][] = [];
  /** Walks in a straight line at 1 m per second, so the nearest entrance wins. */
  const walker: Walker = {
    times: async (one, many) => {
      asked.push(many);
      return many.map((p) => Math.hypot(p[0] - one[0], p[1] - one[1]) * 111_000);
    },
    path: async () => ({ sec: 300, distanceM: 400, geometry: { polyline: 'x', precision: 6 } }),
  };

  it('end the walk at the nearest entrance whose position is certain', async () => {
    const [out] = await useEntrances([trip()], book, walker);
    const walk = out?.legs[0];
    expect(walk?.to.entrance?.arm).toMatch(/^[AB]$/);
    expect(walk).toMatchObject({ distanceM: 400, arriveAt: day('11:03'), departAt: day('10:58') });
    const doubtful = guides.stations
      .find((s) => s.id === 'BEG')
      ?.entrances.filter((e) => e.doubt)
      .map((e) => e.location);
    expect(doubtful?.length).toBeGreaterThan(0);
    for (const d of doubtful ?? []) expect(asked.flat()).not.toContainEqual(d);
  });

  it('name no entrance, and keep the trip, when walking times are not available', async () => {
    const broken: Walker = {
      times: async () => {
        throw new Error('down');
      },
      path: async () => null,
    };
    const before = trip();
    const [out] = await useEntrances([before], book, broken);
    expect(out?.legs[0]?.to.entrance).toBeUndefined();
    expect(out?.departAt).toBe(before.departAt);
  });
});

describe('trips that need a lift', () => {
  const walks: (boolean | undefined)[] = [];
  const walker: Walker = {
    times: async (one, many, _way, o) => {
      walks.push(o?.avoidSteps);
      return many.map((p) => Math.hypot(p[0] - one[0], p[1] - one[1]) * 111_000);
    },
    path: async (_from, _to, o) => {
      walks.push(o?.avoidSteps);
      return {
        sec: 420,
        distanceM: 450,
        geometry: { polyline: 'x', precision: 6 },
        steps: true,
      };
    },
  };

  it('end the walk at an entrance with a lift whose position is certain', async () => {
    const [out] = await useEntrances([trip()], book, walker, { lift: true });
    const used = out?.legs[0]?.to.entrance;
    expect(used?.kinds).toEqual(['lift']);
    const match = guides.stations
      .find((s) => s.id === 'BEG')
      ?.entrances.find((e) => e.location[0] === used?.location[0] && e.kinds.includes('lift'));
    expect(match).toMatchObject({ arm: used?.arm });
    expect(match?.doubt).toBeUndefined();
    expect(walks.every(Boolean)).toBe(true);
  });

  it('say what is known at both ends, and own up to steps on the way', async () => {
    const [out] = await useEntrances([trip()], book, walker, { lift: true });
    if (!out) throw new Error('no trip');
    const [into, from] = liftEnds(out);
    expect(into).toMatchObject({ way: 'in', station: 'Begumpet', steps: true });
    expect(into?.arm).toBeTruthy();
    // This trip ends at the station itself, so every lift there is listed.
    expect(from).toEqual({ way: 'out', station: 'Nampally', lifts: book.lifts('NAM') });
    expect(from?.lifts?.length).toBeGreaterThan(0);
    const steps = guideSteps(out) ?? [];
    expect(steps[0]).toMatchObject({ kind: 'enter', walk: { steps: true } });
    expect(steps.find((s) => s.kind === 'change')).toMatchObject({ lift: true });
    expect(steps.at(-1)).toMatchObject({ kind: 'exit', lifts: book.lifts('NAM') });
  });

  it('never send anyone to a lift whose position looks wrong', async () => {
    // Every lift at Chaitanyapuri shares its position with another arm.
    expect(book.lifts('CHP').length).toBeGreaterThan(0);
    expect(book.lifts('CHP').every((l) => l.doubt)).toBe(true);
    const before = trip();
    const [walk, ride, ...rest] = before.legs;
    if (walk?.kind !== 'walk' || ride?.kind !== 'ride') throw new Error('unexpected trip');
    const legs = [walk, { ...ride, from: { ...ride.from, station: 'CHP' } }, ...rest];
    const [out] = await useEntrances([{ ...before, legs }], book, walker, { lift: true });
    expect(out?.legs[0]?.to.entrance).toBeUndefined();
    expect(out && liftEnds(out)[0]).toMatchObject({ lifts: book.lifts('CHP') });
  });

  it('leave other trips as they were', async () => {
    const [out] = await useEntrances([trip()], book, { ...walker });
    expect(out).not.toHaveProperty('lift');
    expect(out && liftEnds(out)).toEqual([]);
  });

  it('every station with a guide lists a lift', () => {
    expect(guides.stations.filter((s) => book.lifts(s.id).length === 0)).toEqual([]);
  });
});

describe('help on the way', () => {
  const help = (id: number) => {
    const l = trip().legs[id];
    return l?.kind === 'ride' ? l.help : undefined;
  };

  it('says how to come back after a missed stop, from the platform list', () => {
    expect(help(1)).toEqual({
      firstStop: 'Ameerpet',
      missed: { stop: 'Madhura Nagar', towards: 'Nagole', platforms: ['2'] },
      wrongWay: { stop: 'Prakash Nagar', towards: 'Raidurg', platforms: ['1'] },
    });
  });

  it('says when the stop is the end of the line, and nothing about a train that cannot exist', () => {
    const at = (station: string) => ({ name: station, location: [0, 0] as LngLat, station });
    expect(book.help('Green Line', at('MGB'), at('JBS'))).toEqual({
      firstStop: 'Sultan Bazar',
      lastStation: true,
    });
  });
});

describe('guide steps', () => {
  it('cover the trip from the entrance to the exit, in order', () => {
    const steps = guideSteps(trip()) ?? [];
    expect(steps.map((s) => s.kind)).toEqual([
      'enter',
      'ticket',
      'platform',
      'ride',
      'change',
      'ride',
      'exit',
    ]);
    expect(steps[4]).toMatchObject({
      station: 'Ameerpet',
      minutes: 10,
      board: { platform: '1', line: { name: 'Red Line' } },
    });
    expect(steps[4]).not.toHaveProperty('walkTo');
  });

  it('are not offered when a platform is unknown', () => {
    const t = trip();
    const legs = t.legs.map((l) =>
      l.kind === 'ride' ? { ...l, from: { name: l.from.name, location: l.from.location } } : l,
    );
    expect(guideSteps({ ...t, legs })).toBeNull();
  });
});

describe('ticket rules', () => {
  it('carry the page they come from and the day it was checked', () => {
    const [rules] = loadTicketRules(regions, join(root, 'packs')).get('in-tg-hyderabad') ?? [];
    expect(rules).toMatchObject({
      feed: 'hmrl',
      url: 'https://ltmetro.com/faqs/',
      checkedOn: '2026-12-18',
      exitWithinMin: 90,
      photography: false,
    });
  });
});
