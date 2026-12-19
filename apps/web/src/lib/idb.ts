/** A small wrapper over the browser's own database. Nothing here talks to a server. */
export function database(name: string, stores: readonly string[]) {
  const open = () =>
    new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(name, 1);
      req.onupgradeneeded = () => {
        for (const s of stores) req.result.createObjectStore(s, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('IndexedDB refused'));
    });

  return async function run<T>(
    store: string,
    mode: IDBTransactionMode,
    fn: (s: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> {
    const db = await open();
    try {
      return await new Promise<T>((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const req = fn(tx.objectStore(store));
        const fail = () => reject(tx.error ?? new Error('IndexedDB write failed'));
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = fail;
        tx.onabort = fail;
      });
    } finally {
      db.close();
    }
  };
}
