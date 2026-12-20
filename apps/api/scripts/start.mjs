// Starts the built API for local runs and tests:
//   node apps/api/scripts/start.mjs <live|demo> <port> [google]
// "google" turns on a simulated Google profile (test fixture script, never the real Google),
// so failover and budget behaviour can be shown without billing. Uses the test budget file.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const [mode = 'live', port = '4000', google] = process.argv.slice(2);
const apiDir = fileURLToPath(new URL('..', import.meta.url));
const env = {
  ...process.env,
  APP_MODE: mode,
  DEPLOY_ENV: process.env.DEPLOY_ENV ?? 'test',
  PORT: port,
  WEB_ORIGINS:
    process.env.WEB_ORIGINS ?? 'http://localhost:3000,http://localhost:3100,http://localhost:3101',
  ADMIN_TOKEN: process.env.ADMIN_TOKEN ?? 'local-admin-token',
  // Local public transport engines (docs/maps/region-packs.md), like Valhalla and Photon
  // for roads, named by their data folder (packs/<area>). Live only: the Demo server shows the labelled demo network instead. A region
  // uses its engine only if its timetable pack is built.
  ...(mode === 'live'
    ? {
        OTP_URLS: process.env.OTP_URLS ?? 'in-tg-hyderabad=http://localhost:8081',
        MOTIS_URLS: process.env.MOTIS_URLS ?? 'in-dl-ncr=http://localhost:8083',
      }
    : {}),
  // Admins' changes, the audit log and organizations; a folder of its own per mode.
  SCARRIDE_STATE_DIR: process.env.SCARRIDE_STATE_DIR ?? `data/state/${mode}-${port}`,
  // Local/test budget: high rate limit so parallel browser tests are not throttled.
  SCARRIDE_BUDGETS_FILE:
    process.env.SCARRIDE_BUDGETS_FILE ??
    fileURLToPath(new URL('../fixtures/budgets.test.yaml', import.meta.url)),
};
if (google === 'google') {
  env.GOOGLE_MAPS_BROWSER_KEY = 'simulated-key-not-real';
  env.GOOGLE_MAPS_SCRIPT_URL = `http://localhost:${port}/test-fixtures/fake-google-maps.js`;
  // Simulated Google web services (routes, places): our own stand-in, labelled Demo.
  env.GOOGLE_MAPS_SERVER_KEY = 'simulated-key-not-real';
  env.GOOGLE_SIMULATED = '1';
  env.GOOGLE_ROUTES_URL = `http://localhost:${port}/test-fixtures/google`;
  env.GOOGLE_PLACES_URL = `http://localhost:${port}/test-fixtures/google`;
  env.GOOGLE_GEOCODE_URL = `http://localhost:${port}/test-fixtures/google/geocode/json`;
}
/**
 * Node 24.15.0 on Windows now and then dies in its own native code under load, without a message
 * (exit code 0xC0000409; similar: nodejs/node#62991). Seen three times on 2026-12-20, never with an
 * error from our code. Local runs start again and say so; servers rely on their restart policy.
 */
const NATIVE_CRASH = 0xc0000409;
let restarts = 0;
let child;
function start() {
  child = spawn(process.execPath, ['dist/main.js'], { env, stdio: 'inherit', cwd: apiDir });
  child.on('exit', (code) => {
    if (code !== NATIVE_CRASH || restarts >= 5) process.exit(code ?? 0);
    restarts += 1;
    console.error(`[start] Node crashed natively (0xC0000409). Restart ${restarts} of 5.`);
    start();
  });
}
start();
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
