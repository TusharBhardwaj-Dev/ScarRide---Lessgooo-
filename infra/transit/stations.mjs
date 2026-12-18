/**
 * Station guides for a region pack (Phase 5), built only from the operator's GTFS file:
 * lines and platform numbers by direction, and street entrances with stairs, escalator or lift.
 *
 * Nothing is added that the file does not say. Entrances whose position looks wrong keep
 * their details but carry a `doubt`, so the app can warn instead of sending someone there.
 */

/** An entrance further than this from the station's centre needs a check on the spot. */
export const FAR_M = 200;

const metres = (a, b) => {
  const lat = ((a[1] + b[1]) / 2) * (Math.PI / 180);
  return Math.hypot((a[1] - b[1]) * 110_574, (a[0] - b[0]) * 111_320 * Math.cos(lat));
};
const at = (s) => [Number(s.stop_lon), Number(s.stop_lat)];

/** "AME Arm B Combined Staircase & Escalator" -> arm B, stairs and escalator. */
export function parseEntrance(name) {
  const arm = /\bArm\s+([A-Z]\d?)\b/.exec(name)?.[1];
  const kinds = [
    /stair/i.test(name) && 'stairs',
    /escalator/i.test(name) && 'escalator',
    /\blift\b/i.test(name) && 'lift',
  ].filter(Boolean);
  if (!arm || kinds.length === 0) throw new Error(`Cannot read the entrance name "${name}"`);
  return { arm, kinds };
}

export function buildStationGuides({ stops, stopTimes, trips, routes }) {
  const stop = new Map(stops.map((s) => [s.stop_id, s]));
  const trip = new Map(trips.map((t) => [t.trip_id, t]));
  const route = new Map(routes.map((r) => [r.route_id, r]));

  // The usual terminal of each line and direction. Short runs ("Ameerpet") are left out.
  const ends = new Map();
  for (const t of trips) {
    const k = `${t.route_id}|${t.direction_id}`;
    const c = ends.get(k) ?? new Map();
    c.set(t.trip_headsign, (c.get(t.trip_headsign) ?? 0) + 1);
    ends.set(k, c);
  }
  const terminal = new Map(
    [...ends].map(([k, c]) => [k, [...c].sort((a, b) => b[1] - a[1])[0][0]]),
  );

  // Where a train goes after it stops: the last stop of a run is not a boarding platform.
  const last = new Map();
  for (const st of stopTimes) {
    const n = Number(st.stop_sequence);
    if (n > (last.get(st.trip_id) ?? -1)) last.set(st.trip_id, n);
  }
  const boarding = new Map(); // station -> "route|direction" -> platform -> departures
  for (const st of stopTimes) {
    if (Number(st.stop_sequence) === last.get(st.trip_id)) continue;
    const s = stop.get(st.stop_id);
    const t = trip.get(st.trip_id);
    if (!s.platform_code) throw new Error(`No platform number for ${st.stop_id}`);
    const station = s.parent_station || s.stop_id;
    const lines = boarding.get(station) ?? new Map();
    const k = `${t.route_id}|${t.direction_id}`;
    const p = lines.get(k) ?? new Map();
    p.set(s.platform_code, (p.get(s.platform_code) ?? 0) + 1);
    lines.set(k, p);
    boarding.set(station, lines);
  }

  return stops
    .filter((s) => s.location_type === '1')
    .map((s) => {
      const mine = stops.filter((x) => x.parent_station === s.stop_id);
      const raw = mine
        .filter((x) => x.location_type === '2')
        .map((x) => ({ id: x.stop_id, ...parseEntrance(x.stop_name), location: at(x) }));
      const entrances = raw.map((e) => {
        const shared = raw.some((o) => o.arm !== e.arm && metres(o.location, e.location) < 1);
        const far = metres(e.location, at(s)) > FAR_M;
        const doubt = shared ? 'shared position' : far ? 'far from station' : null;
        return doubt ? { ...e, doubt } : e;
      });
      const byRoute = new Map();
      for (const [k, platforms] of boarding.get(s.stop_id) ?? []) {
        const [routeId] = k.split('|');
        const list = byRoute.get(routeId) ?? [];
        list.push({ towards: terminal.get(k), platforms: [...platforms.keys()].sort() });
        byRoute.set(routeId, list);
      }
      const lines = [...byRoute].map(([id, directions]) => {
        const r = route.get(id);
        return {
          name: r.route_long_name || r.route_short_name,
          color: `#${r.route_color}`,
          textColor: `#${r.route_text_color}`,
          directions: directions.sort((a, b) => a.towards.localeCompare(b.towards)),
        };
      });
      return {
        id: s.stop_id,
        name: s.stop_name,
        location: at(s),
        lines: lines.sort((a, b) => a.name.localeCompare(b.name)),
        platforms: Object.fromEntries(
          mine.filter((x) => x.location_type === '0').map((x) => [x.stop_id, x.platform_code]),
        ),
        entrances,
      };
    });
}

/** Counts for the build log and the Coverage notes. */
export function guideFacts(guides) {
  const entrances = guides.flatMap((g) => g.entrances);
  return {
    stations: guides.length,
    entrances: entrances.length,
    shared: entrances.filter((e) => e.doubt === 'shared position').length,
    far: entrances.filter((e) => e.doubt === 'far from station').length,
    noLift: guides.filter((g) => !g.entrances.some((e) => e.kinds.includes('lift'))).length,
  };
}
