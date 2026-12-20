import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type { Region } from '@scarride/config';
import {
  GATE_MIN,
  haversine,
  inBBox,
  onDay,
  orgProblems,
  orgReport,
  RoutingError,
  shuttleRides,
  TRANSIT_MODES,
  type LngLat,
  type Organization,
  type ShuttleRide,
  type TransitItinerary,
} from '@scarride/geo-core';
import type { StateStore } from '../admin/state.js';
import type { MapPlatformService } from '../maps/map-platform.service.js';
import type { TransitService } from '../transit/transit.service.js';
import { demoOrg, DEMO_ORG_KEY } from './demo-org.js';

type Schedule = Pick<Organization, 'gate' | 'shifts' | 'shuttles'>;
type Stored = Organization & { keyHash: string };

const hash = (key: string) => createHash('sha256').update(key).digest('hex');
const sameHash = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Without 0, O, 1 and I, which people mix up. */
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join('');

/** A longer walk to a shuttle is not offered; public transport may reach it then. */
const WALK_M = 1200;
const MPS = 1.2;
const DETOUR = 1.3;
/** Time to find the stop before the shuttle leaves. */
const SPARE_MIN = 3;

export interface CommuteOption {
  kind: 'shuttle' | 'transit' | 'transit-shuttle';
  leaveAt: string;
  arriveAt: string;
  shuttle?: ShuttleRide;
  /** The walk between home and the shuttle stop, worked out from the straight line. */
  walkMin?: number;
  itinerary?: TransitItinerary;
}
export interface CommuteResult {
  mode: 'live' | 'demo';
  options: CommuteOption[];
  /** False where we have no timetables, so only shuttles are shown. */
  transitKnown: boolean;
}
export interface CommuteQuery {
  home: LngLat;
  shiftId: string;
  direction: 'to' | 'from';
  date: string;
}

const later = (iso: string, min: number) => new Date(Date.parse(iso) + min * 60_000).toISOString();

export class OrgService {
  private readonly orgs: Map<string, Stored>;
  private readonly now: () => number;

  constructor(
    private readonly deps: {
      demo: boolean;
      regions: readonly Region[];
      state: StateStore;
      maps: MapPlatformService;
      transit: TransitService;
      now?: () => number;
    },
  ) {
    this.now = deps.now ?? Date.now;
    this.orgs = new Map(deps.state.read<Stored[]>('orgs', []).map((o) => [o.code, o]));
    this.resetDemo();
  }

  resetDemo() {
    if (!this.deps.demo) return;
    const o = demoOrg();
    this.orgs.set(o.code, { ...o, keyHash: hash(DEMO_ORG_KEY) });
  }
  private save() {
    this.deps.state.write(
      'orgs',
      [...this.orgs.values()].filter((o) => !o.demo),
    );
  }

  list() {
    return [...this.orgs.values()].map((o) => ({
      code: o.code,
      name: o.name,
      region: o.region,
      shifts: o.shifts.length,
      shuttles: o.shuttles.length,
      updatedAt: o.updatedAt,
      demo: !!o.demo,
    }));
  }

  /** Makes an organization. The key is shown once and only its hash is kept. */
  create(o: { name: string; region: string; gate: Organization['gate'] }) {
    const region = this.deps.regions.find((r) => r.id === o.region);
    if (!region || !inBBox(o.gate.at, region.bbox)) return null;
    const key = randomBytes(24).toString('base64url');
    const code = newCode();
    const updatedAt = new Date(this.now()).toISOString();
    this.orgs.set(code, { ...o, code, shifts: [], shuttles: [], updatedAt, keyHash: hash(key) });
    this.save();
    return { code, key };
  }
  remove(code: string) {
    const gone = !this.orgs.get(code)?.demo && this.orgs.delete(code);
    if (gone) this.save();
    return gone;
  }

  /** What members see: no head counts, and nothing about the key. */
  view(code: string) {
    const o = this.orgs.get(code);
    if (!o) return null;
    return {
      code: o.code,
      name: o.name,
      region: o.region,
      gate: o.gate,
      shifts: o.shifts.map(({ id, name, start, end }) => ({ id, name, start, end })),
      shuttles: o.shuttles,
      updatedAt: o.updatedAt,
      demo: !!o.demo,
    };
  }

  private own(code: string, key: string | undefined): Stored | null {
    const o = this.orgs.get(code);
    return o && key && sameHash(o.keyHash, hash(key)) ? o : null;
  }
  dashboard(code: string, key: string | undefined) {
    const o = this.own(code, key);
    if (!o) return null;
    const org: Partial<Stored> = { ...o };
    delete org.keyHash;
    return { org: org as Organization, report: orgReport(o) };
  }
  publish(code: string, key: string | undefined, s: Schedule) {
    const o = this.own(code, key);
    if (!o) return null;
    const region = this.deps.regions.find((r) => r.id === o.region);
    const outside = [s.gate, ...s.shuttles.flatMap((x) => x.stops)].filter(
      (p) => !region || !inBBox(p.at, region.bbox),
    );
    const problems = [
      ...outside.map((p) => ({ where: p.name, problem: 'outside-city' as const })),
      ...orgProblems(s),
    ];
    if (problems.length) return { problems };
    this.orgs.set(code, { ...o, ...s, updatedAt: new Date(this.now()).toISOString() });
    this.save();
    return this.dashboard(code, key);
  }

  async commute(code: string, sessionId: string, q: CommuteQuery): Promise<CommuteResult | null> {
    const org = this.orgs.get(code);
    const shift = org?.shifts.find((s) => s.id === q.shiftId);
    if (!org || !shift) return null;
    const s = this.deps.maps.lookupSession(sessionId);
    if (!s) throw new RoutingError('session-expired', 'Unknown or expired map session');
    if (s.region.id !== org.region || !inBBox(q.home, s.region.bbox))
      throw new RoutingError('outside-region', 'Outside the city of this organization');

    const to = q.direction === 'to';
    const { mode, coverage } = this.deps.transit.status(org.region);
    const transitKnown = coverage === 'timetables' && !(mode === 'live' && s.profile === 'G');
    const plan = async (
      from: LngLat,
      dest: LngLat,
      time: { type: 'arrive' | 'depart'; at: string },
    ): Promise<TransitItinerary[]> => {
      if (!transitKnown) return [];
      try {
        const modes = [...TRANSIT_MODES];
        const found = await this.deps.transit.plan(sessionId, { from, to: dest, time, modes });
        return found.itineraries;
      } catch {
        // Shuttles are still worth showing when the planner is down.
        return [];
      }
    };
    const beAtGate = later(onDay(q.date, shift.start), -GATE_MIN);
    const direct = to
      ? plan(q.home, org.gate.at, { type: 'arrive', at: beAtGate })
      : plan(org.gate.at, q.home, {
          type: 'depart',
          at: later(onDay(q.date, shift.end), GATE_MIN),
        });

    const viaShuttle = async (r: ShuttleRide): Promise<CommuteOption[]> => {
      const stop = to ? r.board : r.alight;
      if (r.stopDistanceM <= WALK_M) {
        const walkMin = Math.ceil((haversine(stop.at, q.home) * DETOUR) / MPS / 60);
        const leaveAt = to ? later(r.departAt, -walkMin - SPARE_MIN) : r.departAt;
        const arriveAt = to ? r.arriveAt : later(r.arriveAt, walkMin);
        return [{ kind: 'shuttle', shuttle: r, walkMin, leaveAt, arriveAt }];
      }
      const beAtStop = later(to ? r.departAt : r.arriveAt, to ? -SPARE_MIN : SPARE_MIN);
      const its = to
        ? await plan(q.home, stop.at, { type: 'arrive', at: beAtStop })
        : await plan(stop.at, q.home, { type: 'depart', at: beAtStop });
      const it = to
        ? its
            .filter((x) => Date.parse(x.arriveAt) <= Date.parse(r.departAt))
            .sort((a, b) => Date.parse(b.departAt) - Date.parse(a.departAt))[0]
        : its[0];
      if (!it) return [];
      const leaveAt = to ? it.departAt : r.departAt;
      const arriveAt = to ? r.arriveAt : it.arriveAt;
      return [{ kind: 'transit-shuttle', shuttle: r, itinerary: it, leaveAt, arriveAt }];
    };
    const rides = shuttleRides(org, { home: q.home, direction: q.direction, date: q.date, shift });
    const [ways, ...shuttles] = await Promise.all([direct, ...rides.slice(0, 3).map(viaShuttle)]);
    const options: CommuteOption[] = [
      ...shuttles.flat(),
      ...ways
        .filter((it) => !to || Date.parse(it.arriveAt) <= Date.parse(beAtGate))
        .slice(0, 2)
        .map((it) => ({
          kind: 'transit' as const,
          itinerary: it,
          leaveAt: it.departAt,
          arriveAt: it.arriveAt,
        })),
    ];
    // To work: whoever may leave home last comes first. Home: whoever is there first.
    options.sort((a, b) =>
      to
        ? Date.parse(b.leaveAt) - Date.parse(a.leaveAt)
        : Date.parse(a.arriveAt) - Date.parse(b.arriveAt),
    );
    return { mode: org.demo ? 'demo' : 'live', options, transitKnown };
  }
}
