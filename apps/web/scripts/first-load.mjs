// First visit on a simulated mid-range phone: 4G (9 Mbit/s, 170 ms) and a processor 4 times slower.
//   node scripts/first-load.mjs [http://localhost:3100] [visits]
// These are the settings Lighthouse calls "slow 4G/mobile" for the processor, with a typical Indian
// 4G line. A simulation on a desktop, not a measurement on a real phone.
import { chromium, devices } from '@playwright/test';

const [base = 'http://localhost:3100', visits = '5'] = process.argv.slice(2);
const browser = await chromium.launch();
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
for (const path of ['/', '/cities/hyderabad/miyapur-to-ameerpet', '/help']) {
  const runs = [];
  for (let i = 0; i < Number(visits); i++) {
    const context = await browser.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block' });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 170,
      downloadThroughput: (9e6 / 8) | 0,
      uploadThroughput: (3e6 / 8) | 0,
    });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await page.addInitScript(() => {
      window.seen = { lcp: 0, cls: 0 };
      new PerformanceObserver((l) => {
        for (const e of l.getEntries()) window.seen.lcp = e.startTime;
      }).observe({ type: 'largest-contentful-paint', buffered: true });
      new PerformanceObserver((l) => {
        for (const e of l.getEntries()) if (!e.hadRecentInput) window.seen.cls += e.value;
      }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.goto(base + path, { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    runs.push(
      await page.evaluate(() => ({
        ...window.seen,
        bytes: performance
          .getEntriesByType('resource')
          .concat(performance.getEntriesByType('navigation'))
          .reduce((a, e) => a + (e.transferSize ?? 0), 0),
      })),
    );
    await context.close();
  }
  const of = (k) => median(runs.map((r) => r[k]));
  console.log(
    `${path}: main content after ${Math.round(of('lcp'))} ms (worst ${Math.round(Math.max(...runs.map((r) => r.lcp)))}), layout shift ${of('cls').toFixed(3)}, ${Math.round(of('bytes') / 1024)} KB`,
  );
}
await browser.close();
