import type { RideLog } from '@scarride/geo-core';

/** Test rides live in this browser only (IndexedDB). Nothing here talks to a server. */
const DB = 'sr-rides';
const STORE = 'rides';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB refused'));
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      const fail = () => reject(tx.error ?? new Error('IndexedDB write failed'));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = fail;
      tx.onabort = fail;
    });
  } finally {
    db.close();
  }
}

export const saveRide = (r: RideLog) => run('readwrite', (s) => s.put(r));
export const deleteRide = (id: string) => run('readwrite', (s) => s.delete(id));
export const listRides = async () =>
  ((await run('readonly', (s) => s.getAll())) as RideLog[]).sort(
    (a, b) => b.startedAt - a.startedAt,
  );
