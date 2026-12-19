import type { RideLog } from '@scarride/geo-core';
import { database } from '../idb';

/** Test rides live in this browser only (IndexedDB). Nothing here talks to a server. */
const STORE = 'rides';
const run = database('sr-rides', [STORE]);

export const saveRide = (r: RideLog) => run(STORE, 'readwrite', (s) => s.put(r));
export const deleteRide = (id: string) => run(STORE, 'readwrite', (s) => s.delete(id));
export const listRides = async () =>
  ((await run(STORE, 'readonly', (s) => s.getAll())) as RideLog[]).sort(
    (a, b) => b.startedAt - a.startedAt,
  );
