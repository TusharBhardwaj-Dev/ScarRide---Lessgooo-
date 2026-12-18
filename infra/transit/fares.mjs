/**
 * Station-to-station fare tables from the operators' published fares (ADR-007).
 *
 * Two kinds of hand-typed file in packs/<region>/fares/<feed>.yaml:
 *   - `fares`: every station pair, read from the operator's calculator;
 *   - `zones`: the operator's current fare per distance zone. The pairs come from the fare
 *     files in the timetable zip, repriced to the current fare, with the gaps and faults
 *     listed in the yaml put right.
 *
 * A zone table is checked against the track distance of every pair. This is what found the
 * 25 pairs the Hyderabad file prices the long way round, so a new file cannot bring such a
 * fault back unnoticed: the build stops and lists the pairs.
 */

/** Our distances and the operator's differ by up to about 0.3 km. */
const TOLERANCE_KM = 0.4;

const key = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** Shortest track distance in km between stations, by name. */
export function trackDistances(tables, interchanges = []) {
  const name = new Map(tables.stops.map((s) => [s.stop_id, s.stop_name]));
  const trips = new Map();
  for (const st of tables.stopTimes) {
    if (!trips.has(st.trip_id)) trips.set(st.trip_id, []);
    trips.get(st.trip_id).push(st);
  }
  const graph = new Map();
  const link = (a, b, km) => {
    if (!graph.has(a)) graph.set(a, new Map());
    graph.get(a).set(b, Math.min(km, graph.get(a).get(b) ?? Infinity));
  };
  for (const sts of trips.values()) {
    sts.sort((x, y) => Number(x.stop_sequence) - Number(y.stop_sequence));
    for (let i = 1; i < sts.length; i++) {
      const [a, b] = [name.get(sts[i - 1].stop_id), name.get(sts[i].stop_id)];
      const km =
        Math.abs(Number(sts[i].shape_dist_traveled) - Number(sts[i - 1].shape_dist_traveled)) /
        1000;
      link(a, b, km);
      link(b, a, km);
    }
  }
  for (const [a, b] of interchanges) (link(a, b, 0), link(b, a, 0));
  const out = new Map();
  for (const start of graph.keys()) {
    const dist = new Map([[start, 0]]);
    const todo = new Set([start]);
    while (todo.size) {
      const u = [...todo].reduce((x, y) => (dist.get(y) < dist.get(x) ? y : x));
      todo.delete(u);
      for (const [v, km] of graph.get(u) ?? []) {
        const d = dist.get(u) + km;
        if (d < (dist.get(v) ?? Infinity)) (dist.set(v, d), todo.add(v));
      }
    }
    for (const [v, d] of dist) out.set(key(start, v), d);
  }
  return out;
}

/** Pairs whose fare zone does not fit the track distance. `price` picks the column used. */
export function zoneFaults(pairs, zones, distances) {
  const faults = [];
  for (const [k, fare] of pairs) {
    if (fare === null) continue;
    const km = distances.get(k);
    const i = zones.findIndex((z) => z.fare === fare);
    if (i < 0 || km === undefined) {
      faults.push({ pair: k, fare, km: km ?? null });
      continue;
    }
    const from = i === 0 ? 0 : zones[i - 1].upToKm;
    const to = zones[i].upToKm ?? Infinity;
    if (km < from - TOLERANCE_KM || km > to + TOLERANCE_KM)
      faults.push({ pair: k, fare, km: Math.round(km * 10) / 10 });
  }
  return faults;
}

/**
 * @param def    the parsed packs/<region>/fares/<feed>.yaml
 * @param tables the feed's stops, stopTimes, fareAttributes and fareRules
 */
export function buildFareTable(def, tables) {
  const served = new Set(tables.stopTimes.map((st) => st.stop_id));
  const stations = [
    ...new Set(tables.stops.filter((s) => served.has(s.stop_id)).map((s) => s.stop_name)),
  ].sort();
  const known = new Set(stations);
  const pairs = new Map();
  const set = (a, b, fare, replace = false) => {
    for (const n of [a, b]) if (!known.has(n)) throw new Error(`${def.feed}: no station "${n}"`);
    const k = key(a, b);
    if (!replace && pairs.has(k) && pairs.get(k) !== fare)
      throw new Error(`${def.feed}: two fares for ${k}: ${pairs.get(k)} and ${fare}`);
    pairs.set(k, fare);
  };

  if (def.zones) {
    const now = (before) => {
      const z = def.zones.find((x) => x.before === Number(before));
      if (!z) throw new Error(`${def.feed}: ₹${before} is not in the operator's fare zones`);
      return z.fare;
    };
    const price = new Map(tables.fareAttributes.map((f) => [f.fare_id, f.price]));
    const names = new Map();
    for (const s of tables.stops) {
      if (!s.zone_id || !served.has(s.stop_id)) continue;
      if (!names.has(s.zone_id)) names.set(s.zone_id, new Set());
      names.get(s.zone_id).add(s.stop_name);
    }
    for (const r of tables.fareRules)
      for (const a of names.get(r.origin_id) ?? [])
        for (const b of names.get(r.destination_id) ?? [])
          if (a !== b) set(a, b, now(price.get(r.fare_id)));
    for (const [a, row] of Object.entries(def.missingBefore ?? {}))
      for (const [b, before] of Object.entries(row)) set(a, b, now(before));
    for (const [a, b, fare] of def.corrected ?? []) set(a, b, fare, true);
    for (const [a, b] of def.unknown ?? []) set(a, b, null, true);
    const confirmed = new Set((def.confirmed ?? []).map(([a, b]) => key(a, b)));
    const faults = zoneFaults(pairs, def.zones, trackDistances(tables, def.interchanges)).filter(
      (f) => !confirmed.has(f.pair),
    );
    if (faults.length)
      throw new Error(
        `${def.feed}: ${faults.length} fares do not fit the track distance. Check each with the operator:\n${faults
          .map((f) => `  ${f.pair.replace('|', ' - ')}: ₹${f.fare}, ${f.km} km`)
          .join('\n')}`,
      );
  } else for (const [a, b, fare] of def.fares) set(a, b, fare);

  // One row per station: fares to the stations after it, in the order of `stations`.
  const rows = stations.map((a, i) =>
    stations.slice(i + 1).map((b) => pairs.get(key(a, b)) ?? null),
  );
  return {
    feed: def.feed,
    source: def.source,
    url: def.url,
    effectiveFrom: def.effectiveFrom ?? null,
    checkedOn: def.checkedOn,
    interchanges: def.interchanges ?? [],
    stations,
    rows,
  };
}
