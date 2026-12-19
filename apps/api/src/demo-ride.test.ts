import { findRepoRoot, loadRegions } from '@scarride/config';
import {
  demoRide,
  guideSteps,
  isUrgent,
  RIDE_SCENARIOS,
  type RideMoment,
  type RideScenario,
  type TransitItinerary,
} from '@scarride/geo-core';
import { describe, expect, it } from 'vitest';
import { DemoTransitProvider } from './transit/demo-transit.js';

/** Phase 5 slice 9: the simulated ride on the made-up Demo network. */

const region = loadRegions(findRepoRoot()).regions.find((r) => r.id === 'in-dl-delhi');
if (!region) throw new Error('no region');
const [lng, lat] = region.center;

async function trips(km: number): Promise<TransitItinerary[]> {
  const demo = new DemoTransitProvider(region as NonNullable<typeof region>);
  const { itineraries } = await demo.plan({
    from: [lng, lat],
    to: [lng + km / 98, lat],
    time: { type: 'depart', at: '2026-12-18T04:30:00Z' },
    modes: ['metro', 'bus'],
    limit: 5,
  });
  return itineraries;
}
const isMetro = (t: TransitItinerary) =>
  t.legs.every((l) => l.kind === 'walk' || l.mode === 'metro');
const pick = async (km: number, transfers: number) => {
  const t = (await trips(km)).find((x) => isMetro(x) && x.transfers === transfers);
  if (!t) throw new Error('no such demo trip');
  return t;
};
const play = (t: TransitItinerary, s: RideScenario): RideMoment[] => {
  const m = demoRide(t, s);
  if (!m) throw new Error('not playable');
  return m;
};
const kinds = (m: RideMoment[]) =>
  m.map((x) => x.prompt.kind).filter((k, i, all) => k !== 'ride' || all[i - 1] !== 'ride');
const late = (m: RideMoment[]) => {
  const p = m.at(-1)?.prompt;
  return p?.kind === 'arrive' ? p.lateSec : NaN;
};

describe('demo network', () => {
  it('goes on past both ends of a ride, so that a stop can be missed', async () => {
    const t = await pick(8, 1);
    for (const l of t.legs) {
      if (l.kind !== 'ride') continue;
      const line = l.demoLine;
      expect(line?.stops[line.board]?.name).toBe(l.from.name);
      expect(line?.stops[line.alight]?.name).toBe(l.to.name);
      expect(line?.board).toBeGreaterThan(0);
      expect(line?.alight).toBeLessThan((line?.stops.length ?? 0) - 1);
      expect(line?.stops.slice(line.board + 1, line.alight).map((s) => s.name)).toEqual(
        l.intermediateStops,
      );
      expect(l.help?.missed?.stop).toBe(line?.stops[line.alight + 1]?.name);
      expect(l.help?.wrongWay?.stop).toBe(line?.stops[line.board - 1]?.name);
    }
  });

  it('changes trains inside one station, with time to do it', async () => {
    const change = guideSteps(await pick(8, 1))?.find((s) => s.kind === 'change');
    expect(change).toMatchObject({ station: 'Demo Junction' });
    expect(change).not.toHaveProperty('walkTo');
    expect(change?.kind === 'change' && change.minutes).toBeGreaterThanOrEqual(2);
  });
});

describe('demoRide', () => {
  it.each([3, 8, 20])('goes to plan and ends on time (%i km)', async (km) => {
    for (const transfers of [0, 1]) {
      const t = await pick(km, transfers);
      const m = play(t, 'plan');
      expect(m[0]?.at).toBe(t.departAt);
      expect(m.at(-1)?.at).toBe(t.arriveAt);
      expect(late(m)).toBe(0);
      expect(m.every((x) => x.position === 'gps')).toBe(true);
    }
  });

  it('says "get off at the next stop" once per ride, after the stop before', async () => {
    const t = await pick(8, 1);
    const m = play(t, 'plan');
    const rides = t.legs.flatMap((l) => (l.kind === 'ride' ? [l] : []));
    const next = m.filter((x) => x.prompt.kind === 'next-stop');
    expect(next.map((x) => x.prompt.kind === 'next-stop' && x.prompt.station)).toEqual(
      rides.map((r) => r.to.name),
    );
    for (const [i, x] of next.entries())
      expect(x.ride?.stops[x.ride.at]).toBe(
        rides[i]?.intermediateStops.at(-1) ?? rides[i]?.from.name,
      );
  });

  it('missed stop: notices, turns back and arrives late', async () => {
    const t = await pick(8, 0);
    const m = play(t, 'missed');
    const k = kinds(m);
    expect(k.slice(k.indexOf('get-off'))).toEqual([
      'get-off',
      'missed',
      'wait',
      'next-stop',
      'get-off',
      'exit',
      'arrive',
    ]);
    const missed = m.find((x) => x.prompt.kind === 'missed');
    expect(missed?.prompt).toMatchObject({ back: { platforms: ['2'] } });
    expect(late(m)).toBeGreaterThan(0);
  });

  it('wrong train: notices before the first stop and goes back past the start', async () => {
    const t = await pick(8, 1);
    const m = play(t, 'wrong-train');
    expect(kinds(m).slice(0, 5)).toEqual(['walk', 'wait', 'wrong-way', 'wait', 'ride']);
    const first = t.legs.find((l) => l.kind === 'ride');
    const back = m.find((x) => x.ride);
    expect(back?.ride?.stops[1]).toBe(first?.kind === 'ride' && first.from.name);
    expect(late(m)).toBeGreaterThan(0);
  });

  it('lost signal: the timetable carries it through the prompt to get off', async () => {
    for (const km of [3, 8, 20]) {
      const t = await pick(km, 0);
      const m = play(t, 'signal');
      expect(m.find((x) => x.prompt.kind === 'next-stop')?.position).toBe('timetable');
      expect(m.find((x) => x.prompt.kind === 'get-off')?.position).toBe('gps');
      expect(late(m)).toBe(0);
    }
  });

  it('never goes back in time, jumps, or leaves a figure without a Demo label', async () => {
    for (const scenario of RIDE_SCENARIOS)
      for (const transfers of [0, 1])
        for (const km of [3, 8, 20]) {
          const m = play(await pick(km, transfers), scenario);
          m.forEach((x, i) => {
            const before = m[i - 1];
            if (x.prompt.kind === 'wait') expect(x.prompt.board.departAt.provenance).toBe('demo');
            if (!before) return;
            expect(Date.parse(x.at)).toBeGreaterThanOrEqual(Date.parse(before.at));
            const a = before.path.at(-1) ?? [0, 0];
            const b = x.path[0] ?? [1, 1];
            expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(1e-4);
          });
          expect(m.some((x) => isUrgent(x.prompt))).toBe(true);
        }
  });

  it('refuses buses and any trip that is not on the Demo network', async () => {
    const bus = (await trips(8)).find((x) => !isMetro(x));
    expect(bus && demoRide(bus, 'plan')).toBeNull();
    const t = await pick(8, 0);
    const real: TransitItinerary = {
      ...t,
      legs: t.legs.map((l) =>
        l.kind === 'ride'
          ? { ...l, departAt: { ...l.departAt, provenance: 'scheduled' as const } }
          : l,
      ),
    };
    expect(demoRide(real, 'plan')).toBeNull();
  });
});
