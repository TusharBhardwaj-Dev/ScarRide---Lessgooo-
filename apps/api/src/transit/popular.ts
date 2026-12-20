import type { PopularRoute, Region } from '@scarride/config';
import type { LngLat } from '@scarride/geo-core';
import type { TransitResult, TransitService } from './transit.service.js';

const DAY = 86_400_000;
const IST = 5.5 * 3_600_000;

/** 10:00 India time on the next working day: an ordinary trip, not a Sunday or a night one. */
export function typicalTime(now: number): string {
  let day = Math.floor((now + IST) / DAY) + 1;
  // Day 0 of the epoch was a Thursday, so day 3 was a Sunday.
  if (day % 7 === 3) day += 1;
  return new Date(day * DAY - IST + 10 * 3_600_000).toISOString();
}

export interface PopularPlace {
  name: string;
  at: LngLat;
}
export interface PopularTrip extends PopularRoute {
  start: PopularPlace;
  end: PopularPlace;
}

/** Times and fares for the pages about well-known trips. Worked out once a day each. */
export class PopularRoutes {
  private readonly trips: PopularTrip[];
  private readonly kept = new Map<string, { at: string; plan: Promise<TransitResult> }>();

  constructor(
    routes: readonly PopularRoute[],
    private readonly regions: readonly Region[],
    private readonly transit: TransitService,
    private readonly now: () => number = Date.now,
  ) {
    this.trips = routes.flatMap((r) => {
      const guide = transit.stationGuides(r.region);
      // The city's data isn't on this server: no page, rather than an empty one.
      if (!guide) return [];
      const find = (name: string): PopularPlace => {
        const s = guide.stations.find((x) => x.name === name);
        if (!s?.location)
          throw new Error(`config/popular-routes.yaml: no station "${name}" in ${r.region}`);
        return { name, at: s.location as LngLat };
      };
      return [{ ...r, start: find(r.from), end: find(r.to) }];
    });
  }

  list(): PopularTrip[] {
    return this.trips;
  }

  async plan(region: string, id: string) {
    const trip = this.trips.find((t) => t.region === region && t.id === id);
    const r = this.regions.find((x) => x.id === region);
    if (!trip || !r) return null;
    const at = typicalTime(this.now());
    const key = `${region}/${id}`;
    let kept = this.kept.get(key);
    if (kept?.at !== at) {
      const plan = this.transit.planIn(r, 'O', {
        from: trip.start.at,
        to: trip.end.at,
        time: { type: 'depart', at },
        modes: ['metro'],
      });
      kept = { at, plan };
      this.kept.set(key, kept);
      // A failed plan is tried again by the next visitor.
      plan.catch(() => this.kept.delete(key));
    }
    return { trip, at, ...(await kept.plan) };
  }
}
