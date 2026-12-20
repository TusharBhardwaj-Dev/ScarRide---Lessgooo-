import type { PackStations, StationGuide } from '@scarride/config';
import type {
  LineWay,
  ListedLift,
  OfflineTimetable,
  RideHelp,
  TransitStopRef,
} from '@scarride/geo-core';

/** Looks things up in a region's station guides (ADR-008). Says nothing it cannot find. */
export class StationBook {
  private readonly byId: Map<string, StationGuide>;
  private readonly byStop: Map<string, { platform: string; station: string }>;
  private readonly lines: Map<string, string[]>;

  /** Seconds from one station to the next, stop included: "Blue Line|AME|BEG". */
  private readonly runSec = new Map<string, number>();

  constructor(guides: PackStations, timetable?: OfflineTimetable) {
    this.byId = new Map(guides.stations.map((s) => [s.id, s]));
    this.byStop = new Map(
      guides.stations.flatMap((s) =>
        Object.entries(s.platforms).map(
          ([stop, platform]) => [`${guides.feed}:${stop}`, { platform, station: s.id }] as const,
        ),
      ),
    );
    this.lines = new Map(guides.lines.map((l) => [l.name, l.stations]));
    for (const run of timetable?.runs ?? []) {
      const pattern = timetable?.patterns[run.p];
      pattern?.stops.forEach(([stop], i) => {
        const next = pattern.stops[i + 1];
        const from = run.times[i * 2];
        const to = run.times[(i + 1) * 2];
        const key = `${pattern.line}|${stop}|${next?.[0]}`;
        if (next && from !== undefined && to !== undefined && !this.runSec.has(key))
          this.runSec.set(key, to - from);
      });
    }
  }

  /** Platform and station for a feed-scoped stop id. */
  platform(stopId: string) {
    return this.byStop.get(stopId);
  }

  /** Entrances whose position is not in doubt. */
  entrances(station: string) {
    return this.byId.get(station)?.entrances.filter((e) => !e.doubt) ?? [];
  }

  /** Arms of a station with a lift, in order. In doubt when every position given looks wrong. */
  lifts(station: string): ListedLift[] {
    const all = (this.byId.get(station)?.entrances ?? []).filter((e) => e.kinds.includes('lift'));
    return [...new Set(all.map((e) => e.arm))].sort().map((arm) => ({
      arm,
      ...(all.every((e) => e.arm !== arm || e.doubt) ? { doubt: true as const } : {}),
    }));
  }

  /** What to do after a missed stop or a train the wrong way. */
  help(line: string, from: TransitStopRef, to: TransitStopRef): RideHelp | undefined {
    const order = this.lines.get(line);
    const a = order?.indexOf(from.station ?? '') ?? -1;
    const b = order?.indexOf(to.station ?? '') ?? -1;
    if (!order || a < 0 || b < 0 || a === b) return undefined;
    const step = a < b ? 1 : -1;
    const ahead = order[step > 0 ? order.length - 1 : 0];
    const behind = order[step > 0 ? 0 : order.length - 1];
    const firstStop = this.name(order[a + step]);
    if (!firstStop) return undefined;
    const missed = this.turnBack(line, order[b + step], behind);
    const wrongWay = this.turnBack(line, order[a - step], ahead);
    return {
      firstStop,
      ...(to.station === ahead ? { lastStation: true as const } : {}),
      ...(missed ? { missed } : {}),
      ...(wrongWay ? { wrongWay } : {}),
    };
  }

  /** The whole line in the direction of a ride, for live guidance. Absent if any part is unknown. */
  way(line: string, from: TransitStopRef, to: TransitStopRef): LineWay | undefined {
    const known = this.lines.get(line) ?? [];
    const forwards = known.indexOf(from.station ?? '') < known.indexOf(to.station ?? '');
    const order = forwards ? known : [...known].reverse();
    const board = order.indexOf(from.station ?? '');
    const alight = order.indexOf(to.station ?? '');
    const ahead = this.name(order.at(-1));
    const back = this.name(order[0]);
    if (board < 0 || alight <= board || !ahead || !back) return undefined;
    const stops: LineWay['stops'] = [];
    const runSec: number[] = [];
    for (const [i, id] of order.entries()) {
      const station = this.byId.get(id);
      if (!station) return undefined;
      const platforms = (towards: string) =>
        station.lines.find((l) => l.name === line)?.directions.find((d) => d.towards === towards)
          ?.platforms;
      const a = platforms(ahead);
      const b = platforms(back);
      stops.push({
        name: station.name,
        location: station.location,
        platforms: { ...(a ? { ahead: a } : {}), ...(b ? { back: b } : {}) },
      });
      const next = order[i + 1];
      if (!next) continue;
      const sec = this.runSec.get(`${line}|${id}|${next}`);
      if (!sec) return undefined;
      runSec.push(sec);
    }
    return { stops, board, alight, runSec, dwellSec: 0, towards: { ahead, back } };
  }

  private name(id: string | undefined) {
    return id ? this.byId.get(id)?.name : undefined;
  }

  private turnBack(line: string, at: string | undefined, terminal: string | undefined) {
    const stop = this.name(at);
    const towards = this.name(terminal);
    const platforms = this.byId
      .get(at ?? '')
      ?.lines.find((l) => l.name === line)
      ?.directions.find((d) => d.towards === towards)?.platforms;
    return stop && towards && platforms ? { stop, towards, platforms } : undefined;
  }
}
