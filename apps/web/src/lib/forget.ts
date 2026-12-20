/** The databases the site keeps in a browser. A new one must be added here. */
export const DATABASES = ['sr-tickets', 'sr-reminders', 'sr-trips', 'sr-rides', 'sr-contacts'];

const drop = (name: string) =>
  new Promise<boolean>((done) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = () => done(true);
    req.onerror = () => done(false);
    // Still open somewhere. This page lets go within moments; another tab may not.
    req.onblocked = () => setTimeout(() => done(false), 3000);
  });

/**
 * Removes everything ScarRide has kept in this browser: trips, tickets, contacts, reminders, codes,
 * choices, saved maps and pages. False when another open tab still holds something.
 */
export async function forgetEverything(): Promise<boolean> {
  localStorage.clear();
  sessionStorage.clear();
  document.cookie = 'sr_locale=; path=/; max-age=0';
  const gone = await Promise.all(DATABASES.map(drop));
  if ('caches' in window) for (const key of await caches.keys()) await caches.delete(key);
  // It is set up again, empty, when the next page opens.
  for (const r of (await navigator.serviceWorker?.getRegistrations()) ?? []) await r.unregister();
  return gone.every(Boolean);
}
