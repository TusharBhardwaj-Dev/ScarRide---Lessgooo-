import { describe, expect, it } from 'vitest';
import { simulateRide, type GpsProfile, type SimScenario } from './gps-sim.js';
import { encodePolyline } from './polyline.js';
import { canTrack, RideTracker, type Guidance } from './track.js';
import type { TransitItinerary } from './transit.js';

/** A made-up metro trip with one change: a straight line east, then one north. */
const STOP_DEG = 0.011;
const T0 = Date.parse('2026-12-21T10:00:00+05:30');
const iso = (sec: number) => new Date(T0 + sec * 1000).toISOString();
const sourced = (sec: number) => ({
  value: iso(sec),
  provenance: 'scheduled' as const,
  source: 't',
});

const east = Array.from({ length: 8 }, (_, i) => ({
  name: `E${i}`,
  location: [78.4 + i * STOP_DEG, 17.4] as [number, number],
  platforms: { ahead: ['1'], back: ['2'] },
}));
const north = Array.from({ length: 7 }, (_, i) => ({
  name: `N${i}`,
  location: [78.4 + 5 * STOP_DEG, 17.4 + (i - 1) * STOP_DEG] as [number, number],
  platforms: { ahead: ['3'], back: ['4'] },
}));

function ride(
  stops: typeof east,
  board: number,
  alight: number,
  dep: number,
  arr: number,
  name: string,
) {
  const at = (i: number) => stops[i] as (typeof east)[number];
  return {
    kind: 'ride' as const,
    mode: 'metro' as const,
    line: { name, headsign: at(stops.length - 1).name, color: '#0066cc' },
    from: { ...at(board), platform: at(board).platforms.ahead[0] },
    to: { ...at(alight) },
    departAt: sourced(dep),
    arriveAt: sourced(arr),
    intermediateStops: stops.slice(board + 1, alight).map((s) => ({ name: s.name })),
    geometry: {
      polyline: encodePolyline(
        stops.slice(board, alight + 1).map((s) => s.location),
        5,
      ),
      precision: 5,
    },
    way: {
      stops,
      board,
      alight,
      runSec: stops.slice(1).map(() => 115),
      dwellSec: 0,
      towards: { ahead: at(stops.length - 1).name, back: at(0).name },
    },
  };
}
function walk(from: [number, number], to: [number, number], dep: number, arr: number) {
  return {
    kind: 'walk' as const,
    from: { name: 'a', location: from },
    to: { name: 'b', location: to },
    departAt: iso(dep),
    arriveAt: iso(arr),
    distanceM: 250,
    geometry: { polyline: encodePolyline([from, to], 5), precision: 5 },
  };
}
const trip = {
  id: 'test',
  departAt: iso(0),
  arriveAt: iso(1900),
  legs: [
    walk([78.4 + STOP_DEG, 17.402], [78.4 + STOP_DEG, 17.4003], 0, 200),
    ride(east, 1, 5, 420, 880, 'East Line'),
    ride(north, 1, 5, 1200, 1660, 'North Line'),
    walk([78.4 + 5 * STOP_DEG, 17.4443], [78.4 + 5 * STOP_DEG, 17.446], 1700, 1900),
  ],
} as unknown as TransitItinerary;

function follow(scenario: SimScenario, profile: GpsProfile, seed: number) {
  const sim = simulateRide(trip, { scenario, profile, seed });
  if (!sim) throw new Error('no such ride');
  const tracker = new RideTracker(trip, sim.from);
  const said: { t: number; g: Guidance }[] = [];
  let i = 0;
  for (let t = sim.from; t <= sim.to; t += 2000) {
    for (let f = sim.fixes[i]; f && f.t <= t; f = sim.fixes[++i]) tracker.fix(f);
    said.push({ t, g: tracker.tick(t) });
  }
  return { sim, said };
}
const kinds = (said: { g: Guidance }[]) =>
  said.map((x) => x.g.prompt.kind).filter((k, i, all) => k !== all[i - 1]);

describe('live guidance on simulated GPS', () => {
  it('only follows metro trips whose line is known', () => {
    expect(canTrack(trip)).toBe(true);
    const legs = trip.legs.map((l) => (l.kind === 'ride' ? { ...l, mode: 'bus' as const } : l));
    expect(canTrack({ ...trip, legs } as TransitItinerary)).toBe(false);
    const bare = trip.legs.map((l) => (l.kind === 'ride' ? { ...l, way: undefined } : l));
    expect(canTrack({ ...trip, legs: bare } as TransitItinerary)).toBe(false);
  });

  it.each([1, 2, 3])('tells a rider what to do all the way, seed %i', (seed) => {
    const { sim, said } = follow('plan', 'train', seed);
    const seen = kinds(said);
    expect(seen[0]).toBe('walk');
    expect(seen.at(-1)).toBe('arrive');
    expect(seen).not.toContain('missed');
    expect(seen).not.toContain('wrong-way');
    for (const train of [0, 1]) {
      const left = sim.truth.events.filter((e) => e.train === train && e.kind === 'left').at(-1);
      const doors = sim.truth.events
        .filter((e) => e.train === train && e.kind === 'arrived')
        .at(-1);
      const call = said.find((x) => x.g.train === train && x.g.prompt.kind === 'next-stop');
      expect(call?.t).toBeGreaterThan(left?.t ?? Infinity);
      expect(call?.t).toBeLessThan(doors?.t ?? 0);
    }
    const change = said.find((x) => x.g.train === 1 && x.g.prompt.kind === 'wait');
    expect(change?.g.prompt).toMatchObject({
      board: { station: 'N1', platform: '3', line: { name: 'North Line', headsign: 'N6' } },
    });
  });

  it('notices a missed stop and sends the rider back', () => {
    const { said } = follow('missed', 'train', 1);
    const missed = said.find((x) => x.g.prompt.kind === 'missed');
    expect(missed?.g.prompt).toMatchObject({
      station: 'E5',
      back: { stop: 'E6', towards: 'E0', platforms: ['2'] },
    });
    expect(said.at(-1)?.g.prompt.kind).toBe('arrive');
  });

  it('notices a train the wrong way', () => {
    const { said } = follow('wrong-train', 'train', 1);
    const wrong = said.find((x) => x.g.prompt.kind === 'wrong-way');
    expect(wrong?.g.prompt).toMatchObject({ back: { stop: 'E0', towards: 'E7' } });
  });

  it('never guesses a stop without positions', () => {
    const { said } = follow('plan', 'tunnel', 1);
    const under = said.filter((x) => x.g.position === 'timetable');
    expect(under.some((x) => x.g.prompt.kind === 'check-signs')).toBe(true);
    for (const x of under.filter((y) => y.g.prompt.kind === 'check-signs'))
      expect(x.g.at).toBeNull();
    expect(kinds(said)).not.toContain('missed');
  });

  it("takes the rider's word", () => {
    const tracker = new RideTracker(trip, T0);
    expect(tracker.say('at-station', T0 + 60_000).prompt.kind).toBe('wait');
    const on = tracker.say('on-train', T0 + 420_000);
    expect(on.prompt.kind).toBe('ride');
    expect(on.ride?.stops[0]).toBe('E1');
    const off = tracker.say('off-train', T0 + 880_000);
    expect(off).toMatchObject({ train: 1, prompt: { kind: 'wait', board: { station: 'N1' } } });
  });

  it('says when the planned train is late, and goes on after a reload', () => {
    const tracker = new RideTracker(trip, T0 + 1_000_000, { train: 1 });
    expect(tracker.tick(T0 + 1_000_000)).toMatchObject({ train: 1, prompt: { kind: 'wait' } });
    const at = east[5]?.location ?? [0, 0];
    let g: Guidance | undefined;
    for (let t = T0 + 1_001_000; t < T0 + 1_330_000; t += 2000) {
      tracker.fix({ t, at, accuracyM: 12 });
      g = tracker.tick(t);
    }
    expect(g).toMatchObject({ late: true, prompt: { kind: 'wait' } });
  });

  it('gives the same answers for the same positions', () => {
    const a = follow('plan', 'poor', 5).said.map((x) => x.g.prompt.kind);
    const b = follow('plan', 'poor', 5).said.map((x) => x.g.prompt.kind);
    expect(a).toEqual(b);
  });
});
