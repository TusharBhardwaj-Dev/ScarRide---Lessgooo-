import type { Page } from '@playwright/test';
import { simulateRide, type TransitItinerary } from '@scarride/geo-core';
import { expect, expectNoA11yViolations, planTransit, test } from './fixtures';

/**
 * Phase 5 slice 7: live guidance. Positions come from simulated riders, so this shows that the
 * page works, not that guidance is right on a real train.
 */

interface FakePhone {
  fix: (at: readonly [number, number], accuracy: number) => void;
  deny: () => void;
  watching: () => number;
}
type W = Window & { phone: FakePhone };

/** A phone whose position the test decides. */
async function fakePhone(page: Page) {
  await page.addInitScript(() => {
    const watchers = new Map<number, [PositionCallback, PositionErrorCallback | undefined]>();
    let n = 0;
    Object.defineProperty(navigator, 'geolocation', {
      value: {
        watchPosition: (ok: PositionCallback, no?: PositionErrorCallback) => {
          watchers.set(++n, [ok, no]);
          return n;
        },
        clearWatch: (id: number) => watchers.delete(id),
        getCurrentPosition: () => undefined,
      },
    });
    (window as unknown as W).phone = {
      fix: ([longitude, latitude], accuracy) =>
        watchers.forEach(([ok]) =>
          ok({ timestamp: Date.now(), coords: { longitude, latitude, accuracy } } as never),
        ),
      deny: () => watchers.forEach(([, no]) => no?.({ code: 1, PERMISSION_DENIED: 1 } as never)),
      watching: () => watchers.size,
    };
  });
}

/** Plans a real Hyderabad metro trip and opens guidance on its first trackable option. */
async function openLive(page: Page) {
  await fakePhone(page);
  await page.clock.install();
  await page.goto('/');
  await page.getByTestId('region-select').selectOption('in-tg-hyderabad');
  const answer = page.waitForResponse((r) => r.url().includes('/transit/plan') && r.ok());
  await planTransit(page, 'Begumpet railway station', 'Nampally railway station');
  const { itineraries } = (await (await answer).json()) as { itineraries: TransitItinerary[] };
  const card = page
    .getByTestId('transit-card')
    .filter({ has: page.getByTestId('start-live-ride') })
    .first();
  const id = await card.getAttribute('data-itinerary-id');
  const it = itineraries.find((x) => x.id === id);
  if (!it) throw new Error('no such option');
  await card.getByTestId('start-live-ride').click();
  return { it, card };
}
const run = (page: Page) => page.getByTestId('live-ride-run');
const banner = (page: Page) => page.getByTestId('live-ride-banner');

test.describe('live guidance on a real trip', () => {
  test.setTimeout(150_000);
  test.beforeEach(({ appMode }) => test.skip(appMode !== 'live', 'real trips'));

  test('asks first, guides a simulated rider to the end, sends nothing', async ({
    page,
    consoleErrors,
  }, info) => {
    const { it } = await openLive(page);
    const intro = page.getByTestId('live-ride-intro');
    await expect(intro).toContainText('never on a real train');
    await expect(intro).toContainText("It isn't saved or sent.");
    await expect(page.getByTestId('trial-chip')).toBeVisible();
    // Tomorrow's trip can't start now.
    await expect(page.getByTestId('live-ride-not-now')).toContainText('This trip starts at');
    expect(await page.evaluate(() => (window as unknown as W).phone.watching())).toBe(0);

    const sim = simulateRide(it, { scenario: 'plan', profile: 'train', seed: 21 });
    if (!sim) throw new Error('cannot simulate');
    await page.clock.pauseAt(sim.from);
    await page.getByTestId('close-live-ride').click();
    await page.getByTestId('start-live-ride').first().click();
    await page.getByTestId('begin-live-ride').click();
    await expect(run(page)).toHaveAttribute('data-prompt', 'walk');

    const sent: string[] = [];
    page.on('request', (r) => {
      if (r.method() !== 'GET' || /position|lat=|lng=/.test(r.url())) sent.push(r.url());
    });
    const seen: string[] = ['walk'];
    let i = 0;
    const STEP = 5000;
    for (let t = sim.from + STEP; t <= sim.to; t += STEP) {
      let f = sim.fixes[i];
      let last = f;
      for (; f && f.t <= t; f = sim.fixes[++i]) last = f;
      if (last && last.t > t - STEP)
        await page.evaluate(([at, accuracy]) => (window as unknown as W).phone.fix(at, accuracy), [
          last.at,
          last.accuracyM,
        ] as const);
      await page.clock.runFor(STEP);
      const kind = (await run(page).getAttribute('data-prompt')) ?? '';
      if (kind === seen.at(-1)) continue;
      seen.push(kind);
      if (process.env.SHOTS && ['wait', 'ride', 'next-stop'].includes(kind))
        await page.screenshot({
          path: `${process.env.SHOTS}/${info.project.name}-live-${kind}.png`,
        });
      if (kind === 'next-stop') {
        await expect(banner(page)).toHaveAttribute('data-urgent', 'true');
        await expect(banner(page)).toContainText('Get off at the next stop');
      }
    }
    expect(seen.filter((k) => k === 'next-stop')).toHaveLength(it.transfers + 1);
    expect(seen.at(-1)).toBe('arrive');
    expect(seen).not.toContain('missed');
    expect(seen).not.toContain('wrong-way');
    expect(sent).toEqual([]);
    // Only which train, for picking up after a reload. Never where.
    const kept = await page.evaluate(() => sessionStorage.getItem('sr-live-ride'));
    expect(Object.keys(JSON.parse(kept ?? '{}') as object).sort()).toEqual(['t', 'train', 'trip']);
    await page.getByTestId('stop-live-ride').click();
    expect(await page.evaluate(() => (window as unknown as W).phone.watching())).toBe(0);
    expect(consoleErrors).toEqual([]);
  });

  test('says so when location is refused, the screen was off, or the rider corrects it', async ({
    page,
  }) => {
    const { it } = await openLive(page);
    await page.clock.pauseAt(Date.parse(it.departAt));
    await page.getByTestId('close-live-ride').click();
    await page.getByTestId('start-live-ride').first().click();
    await page.getByTestId('begin-live-ride').click();
    await page.getByTestId('say-at-station').click();
    await expect(run(page)).toHaveAttribute('data-prompt', 'wait');
    await expect(banner(page)).toContainText('Go to platform');
    await page.getByTestId('say-on-train').click();
    await expect(run(page)).toHaveAttribute('data-prompt', /ride|next-stop/);
    await expect(page.getByTestId('live-ride-status')).toContainText('No GPS signal');
    // The accessibility check waits on timers, so the clock has to run for it.
    await page.clock.resume();
    await expectNoA11yViolations(page);
    await page.clock.fastForward(180_000);
    await expect(page.getByTestId('live-ride-status')).toContainText('The screen was off for 3');
    await page.evaluate(() => (window as unknown as W).phone.deny());
    await expect(page.getByTestId('live-ride-problem')).toContainText("isn't allowed");
  });

  test('is not offered for buses', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('region-select').selectOption('in-dl-delhi');
    await planTransit(page, 'Karol Bagh', 'Connaught Place');
    await expect(page.getByTestId('transit-card').first()).toBeVisible();
    await expect(page.getByTestId('start-live-ride')).toHaveCount(0);
  });
});

test.describe('live guidance in Demo mode', () => {
  test.setTimeout(120_000);
  test.beforeEach(({ appMode }) => test.skip(appMode !== 'demo', 'demo network'));

  test('follows a simulated rider and says it is simulated', async ({
    page,
    consoleErrors,
  }, info) => {
    await page.clock.install();
    await page.goto('/');
    await planTransit(page, 'Karol Bagh', 'Connaught Place', 2);
    await page.getByTestId('start-live-ride').first().click();
    const ride = page.getByTestId('live-ride');
    await expect(ride.getByTestId('source-chip')).toHaveAttribute('data-provenance', 'demo');
    await expect(ride).toContainText('Simulated: the rider, the line and the GPS positions');
    await expectNoA11yViolations(page);
    await page.getByTestId('sim-scenario-missed').click();
    await page.getByTestId('begin-live-ride').click();
    // A spoken prompt holds the ride until it ends, in real time; this test's clock is made up.
    await page.getByTestId('live-ride-aloud').uncheck();
    await expect(run(page)).toHaveAttribute('data-prompt', 'walk');
    await expect(page.getByTestId('map').getByTestId('live-ride-marker')).toBeVisible();
    const seen = new Set<string>();
    for (let n = 0; n < 300; n++) {
      const kind = (await run(page).getAttribute('data-prompt')) ?? '';
      if (kind === 'missed' && !seen.has(kind)) {
        await expect(banner(page)).toContainText('You missed');
        await expect(banner(page)).toContainText('take a train towards');
        if (process.env.SHOTS)
          await page.screenshot({
            path: `${process.env.SHOTS}/${info.project.name}-live-missed.png`,
          });
      }
      seen.add(kind);
      if (kind === 'arrive') break;
      await page.clock.runFor(1000);
    }
    for (const k of ['wait', 'ride', 'next-stop', 'missed', 'arrive'])
      expect([...seen]).toContain(k);
    await expect(page.getByTestId('live-ride-status')).toContainText('Simulated GPS');
    expect(consoleErrors).toEqual([]);
  });
});
