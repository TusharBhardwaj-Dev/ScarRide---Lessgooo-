// Starts the production server: node scripts/start.mjs <live|demo> <port> [apiPort]
// Used by Playwright and local previews so both modes can run side by side.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const [mode = 'live', port = '3000', apiPort = '4000'] = process.argv.slice(2);
const require = createRequire(import.meta.url);
const nextBin = require.resolve('next/dist/bin/next');
const env = {
  ...process.env,
  APP_MODE: mode,
  DEPLOY_ENV: process.env.DEPLOY_ENV ?? (mode === 'demo' ? 'demo' : 'test'),
  AUTH_DEV_STUB: process.env.AUTH_DEV_STUB ?? '1',
  // Phase 5 test rides: the GPS recorder at /test-ride, on the Live test server only.
  RIDE_RECORDER: process.env.RIDE_RECORDER ?? (mode === 'live' ? '1' : '0'),
  NEXT_TELEMETRY_DISABLED: '1',
  PUBLIC_API_URL: process.env.PUBLIC_API_URL ?? `http://localhost:${apiPort}`,
  ADMIN_API_URL: process.env.ADMIN_API_URL ?? `http://localhost:${apiPort}`,
  ADMIN_TOKEN: process.env.ADMIN_TOKEN ?? 'local-admin-token',
};
const child = spawn(process.execPath, [nextBin, 'start', '--port', port], {
  env,
  stdio: 'inherit',
  cwd: fileURLToPath(new URL('..', import.meta.url)),
});
child.on('exit', (code) => process.exit(code ?? 0));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
