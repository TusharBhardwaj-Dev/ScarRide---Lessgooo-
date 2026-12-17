// Starts the production server in a given mode: node scripts/start.mjs <live|demo> <port>
// Used by Playwright and local previews so both modes can run side by side.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const [mode = 'live', port = '3000'] = process.argv.slice(2);
const require = createRequire(import.meta.url);
const nextBin = require.resolve('next/dist/bin/next');
const env = {
  ...process.env,
  APP_MODE: mode,
  DEPLOY_ENV: process.env.DEPLOY_ENV ?? (mode === 'demo' ? 'demo' : 'test'),
  AUTH_DEV_STUB: process.env.AUTH_DEV_STUB ?? '1',
  NEXT_TELEMETRY_DISABLED: '1',
};
const child = spawn(process.execPath, [nextBin, 'start', '--port', port], {
  env,
  stdio: 'inherit',
  cwd: fileURLToPath(new URL('..', import.meta.url)),
});
child.on('exit', (code) => process.exit(code ?? 0));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
