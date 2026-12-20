import { ConfigError } from '@scarride/config';
import { createApp } from './bootstrap.js';
import type { EngineHealth } from './health.js';
import { HEALTH } from './partners/partners.controller.js';

try {
  const app = await createApp();
  const port = Number(process.env.PORT ?? 4000);
  await app.listen(port, '0.0.0.0');
  console.log(`ScarRide API listening on :${port}`);
  app.get<EngineHealth>(HEALTH).keepAwake();
} catch (err) {
  if (err instanceof ConfigError) {
    console.error(err.message);
    process.exit(1);
  }
  throw err;
}
