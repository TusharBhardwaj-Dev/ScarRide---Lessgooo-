/**
 * The operator's timetable as one small file for phones (Phase 5, R9), so that a saved trip
 * can find its next trains without a connection. Built only for feeds whose licence lets us
 * pass the data on (`offlineTimetable: true` in feeds.yaml).
 *
 * Trains that call at the same platforms with the same running times share one entry, which
 * lists their start times. Times are seconds from the start of the service day and can pass
 * 24 hours. The app reads it with packages/geo-core/src/timetable.ts.
 */

const sec = (t) => {
  const m = /^(\d{1,2}):(\d\d):(\d\d)$/.exec(t);
  if (!m) throw new Error(`Cannot read the time "${t}"`);
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
};
const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const iso = (d) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;

export function buildTimetable({ stops, stopTimes, trips, routes, calendar, calendarDates }) {
  // The phone would not know about special days, so refuse rather than show wrong trains.
  if (calendarDates.length)
    throw new Error('The file has special service days (calendar_dates.txt): add support first');
  const stop = new Map(stops.map((s) => [s.stop_id, s]));
  const route = new Map(routes.map((r) => [r.route_id, r]));
  const calls = new Map();
  for (const st of stopTimes) {
    const list = calls.get(st.trip_id) ?? [];
    list.push(st);
    calls.set(st.trip_id, list);
  }

  const patterns = new Map();
  const runs = new Map();
  for (const t of trips) {
    const list = (calls.get(t.trip_id) ?? []).sort(
      (a, b) => Number(a.stop_sequence) - Number(b.stop_sequence),
    );
    if (list.length < 2) throw new Error(`Trip ${t.trip_id} has fewer than two stops`);
    const r = route.get(t.route_id);
    const pattern = {
      line: r.route_long_name || r.route_short_name,
      to: t.trip_headsign,
      stops: list.map((c) => {
        const s = stop.get(c.stop_id);
        if (!s?.platform_code) throw new Error(`No platform number for ${c.stop_id}`);
        return [s.parent_station || s.stop_id, s.platform_code];
      }),
    };
    const pk = JSON.stringify(pattern);
    if (!patterns.has(pk)) patterns.set(pk, { index: patterns.size, pattern });
    const p = patterns.get(pk).index;
    const start = sec(list[0].departure_time);
    const times = list.flatMap((c) => [sec(c.arrival_time) - start, sec(c.departure_time) - start]);
    if (times.some((x, i) => i > 1 && x < times[i - 1]))
      throw new Error(`Trip ${t.trip_id} goes back in time`);
    const rk = `${p}|${times}`;
    const run = runs.get(rk) ?? { p, times, starts: {} };
    (run.starts[t.service_id] ??= []).push(start);
    runs.set(rk, run);
  }

  return {
    services: Object.fromEntries(
      calendar.map((c) => [
        c.service_id,
        { days: DAYS.map((d) => Number(c[d])), from: iso(c.start_date), to: iso(c.end_date) },
      ]),
    ),
    patterns: [...patterns.values()].map((x) => x.pattern),
    runs: [...runs.values()].map((r) => ({
      ...r,
      starts: Object.fromEntries(
        Object.entries(r.starts).map(([id, s]) => [id, s.sort((a, b) => a - b)]),
      ),
    })),
  };
}
