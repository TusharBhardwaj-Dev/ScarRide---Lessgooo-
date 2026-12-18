import {
  decodePolyline,
  distanceToLine,
  type RoadMode,
  type RoadRoute,
  type Sourced,
  type TollPlazaCrossing,
} from '@scarride/geo-core';
import type { TollPlaza, TollTable } from '@scarride/config';

/** A plaza counts as crossed when the route passes within this many metres of it. */
export const PLAZA_MATCH_M = 60;

/**
 * Attaches toll plazas and fees to an open-map route from the cited fee table
 * (config/tolls). A fee we have no official figure for is shown as unavailable,
 * and then the route total is unavailable too: never a guess, never zero.
 */
export class TollService {
  constructor(private readonly tables: Map<string, TollTable>) {}

  plazas(regionId: string): TollPlaza[] {
    return this.tables.get(regionId)?.plazas ?? [];
  }

  apply(route: RoadRoute, regionId: string, mode: RoadMode, lang: string, asOf: string): RoadRoute {
    if (mode === 'walk') {
      return {
        ...route,
        tollPlazas: [],
        tolls: { value: 0, provenance: 'official', source: 'No tolls on foot', asOf },
      };
    }
    const line = decodePolyline(route.geometry.polyline, route.geometry.precision);
    // Only look for plazas when the router says the route uses a toll road,
    // so a plaza on a parallel road is never charged by mistake.
    const crossed = route.usesTolls
      ? this.plazas(regionId).filter((p) => distanceToLine(p.location, line) <= PLAZA_MATCH_M)
      : [];
    const tollPlazas: TollPlazaCrossing[] = crossed.map((p) => {
      const fee = mode === 'car' ? p.fees.car : p.fees.twoWheeler;
      const sourced: Sourced<number> =
        fee === null
          ? {
              value: null,
              provenance: 'unavailable',
              source: `${p.operator}: fee not available`,
              asOf,
            }
          : {
              value: fee,
              provenance: 'official',
              source: `${p.source.title} (${p.validity})`,
              asOf: p.source.checkedOn,
              method: p.source.url,
            };
      return {
        id: p.id,
        name: (lang === 'hi' && p.name.hi) || p.name.en,
        location: p.location,
        fee: sourced,
      };
    });

    let tolls: Sourced<number>;
    if (!route.usesTolls) {
      tolls = {
        value: 0,
        provenance: 'estimated',
        source: 'No toll roads on this route (OpenStreetMap)',
        asOf,
      };
    } else if (tollPlazas.length === 0 || tollPlazas.some((t) => t.fee.value === null)) {
      tolls = {
        value: null,
        provenance: 'unavailable',
        source: 'Toll road: fee not available',
        asOf,
      };
    } else {
      tolls = {
        value: tollPlazas.reduce((sum, t) => sum + (t.fee.value ?? 0), 0),
        provenance: 'official',
        source: tollPlazas.map((t) => t.fee.source).join('; '),
        asOf: tollPlazas.map((t) => t.fee.asOf).sort()[0] ?? asOf,
      };
    }
    return { ...route, tollPlazas, tolls };
  }
}
