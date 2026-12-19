import type { Page } from '@playwright/test';
import { expect, expectNoA11yViolations, planTransit, test } from './fixtures';

/** Phase 5 slice 9: a simulated ride on the Demo network, also when something goes wrong. */

async function openRide(page: Page, change = false) {
  await page.goto('/');
  await planTransit(page, 'Karol Bagh', 'Connaught Place', 2);
  const card = page
    .getByTestId('transit-card')
    .filter({ has: page.getByTestId('start-demo-ride') })
    .filter({ hasText: change ? '1 change' : 'No changes' })
    .first();
  await card.getByTestId('start-demo-ride').click();
  return card;
}
const player = (page: Page) => page.getByTestId('demo-ride-player');
const banner = (page: Page) => page.getByTestId('demo-ride-banner');
const next = (page: Page) => page.getByTestId('demo-ride-next');

/** Chooses what happens, pauses, and returns every prompt of the ride in order. */
async function walkThrough(page: Page, scenario: string) {
  await page.getByTestId(`scenario-${scenario}`).click();
  await page.getByTestId('demo-ride-toggle').click();
  await expect(player(page)).toHaveAttribute('data-state', 'paused');
  const back = page.getByTestId('demo-ride-previous');
  while (await back.isEnabled()) await back.click();
  const seen: { kind: string; position: string; text: string; status: string }[] = [];
  for (;;) {
    seen.push({
      kind: (await player(page).getAttribute('data-prompt')) ?? '',
      position: (await player(page).getAttribute('data-position')) ?? '',
      text: await banner(page).innerText(),
      status: await page.getByTestId('demo-ride-status').innerText(),
    });
    if (!(await next(page).isEnabled())) return seen;
    await next(page).click();
  }
}
const at = (seen: Awaited<ReturnType<typeof walkThrough>>, kind: string) =>
  seen.find((s) => s.kind === kind) ?? { kind, position: '', text: '', status: '' };

test.describe('demo ride', () => {
  test.setTimeout(90_000);

  test('Live never offers one', async ({ page, appMode }) => {
    test.skip(appMode !== 'live', 'checks Live');
    await page.goto('/');
    await page.getByTestId('region-select').selectOption('in-tg-hyderabad');
    await planTransit(page, 'Begumpet railway station', 'Nampally railway station');
    await expect(page.getByTestId('play-trip').first()).toBeVisible();
    await expect(page.getByTestId('start-demo-ride')).toHaveCount(0);
  });

  test('plays by itself, says it is simulated, pauses and closes', async ({
    page,
    appMode,
    consoleErrors,
  }, info) => {
    test.skip(appMode !== 'demo', 'demo network');
    const card = await openRide(page);
    const ride = page.getByTestId('demo-ride');
    await expect(player(page)).toHaveAttribute('data-state', 'playing');
    await expect(ride.getByTestId('source-chip')).toHaveAttribute('data-provenance', 'demo');
    await expect(page.getByTestId('demo-ride-note')).toContainText(
      "Live guidance isn't available for real trips yet",
    );
    await expect(page.getByTestId('map').getByTestId('demo-ride-marker')).toBeVisible();
    await expect(player(page)).toHaveAttribute('data-prompt', 'wait', { timeout: 15_000 });
    await expect(banner(page)).toContainText('Go to platform 1');
    await expect(player(page)).toHaveAttribute('data-prompt', 'next-stop', { timeout: 30_000 });
    await expect(banner(page)).toHaveAttribute('data-urgent', 'true');
    await page.getByTestId('demo-ride-toggle').click();
    await expect(player(page)).toHaveAttribute('data-state', 'paused');
    if (process.env.SHOTS)
      await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-ride.png` });
    await expectNoA11yViolations(page);
    await page.getByTestId('close-demo-ride').click();
    await expect(ride).toHaveCount(0);
    await expect(page.getByTestId('demo-ride-marker')).toHaveCount(0);
    await expect(card.getByTestId('start-demo-ride')).toBeFocused();
    expect(consoleErrors).toEqual([]);
  });

  test('with a change: one prompt to get off for each train', async ({ page, appMode }) => {
    test.skip(appMode !== 'demo', 'demo network');
    await openRide(page, true);
    const seen = await walkThrough(page, 'plan');
    expect(seen.filter((s) => s.kind === 'next-stop')).toHaveLength(2);
    expect(at(seen, 'get-off').text).toContain('Get off here: Demo Junction');
    expect(at(seen, 'get-off').text).toContain('You change trains here.');
    expect(at(seen, 'arrive').text).toContain('On time.');
  });

  test('missed stop: says where to turn back, and how late it makes you', async ({
    page,
    appMode,
  }, info) => {
    test.skip(appMode !== 'demo', 'demo network');
    await openRide(page);
    const seen = await walkThrough(page, 'missed');
    expect(at(seen, 'missed').text).toMatch(
      /You missed Demo A\d+\s+Get off at Demo A\d+, go to platform 2 and take a train towards Demo A1\./,
    );
    expect(at(seen, 'arrive').text).toMatch(/\d+ minutes? later than planned/);
    if (process.env.SHOTS) {
      while ((await player(page).getAttribute('data-prompt')) !== 'missed')
        await page.getByTestId('demo-ride-previous').click();
      await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-ride-missed.png` });
    }
  });

  test('wrong train: noticed before its first stop', async ({ page, appMode }) => {
    test.skip(appMode !== 'demo', 'demo network');
    await openRide(page);
    const seen = await walkThrough(page, 'wrong-train');
    expect(seen.map((s) => s.kind).slice(0, 4)).toEqual(['walk', 'wait', 'wrong-way', 'wait']);
    expect(at(seen, 'wrong-way').text).toContain('This train is going the wrong way');
    expect(at(seen, 'arrive').text).toMatch(/\d+ minutes? later than planned/);
  });

  test('lost signal: says the position comes from the timetable', async ({
    page,
    appMode,
  }, info) => {
    test.skip(appMode !== 'demo', 'demo network');
    await openRide(page);
    const seen = await walkThrough(page, 'signal');
    expect(at(seen, 'next-stop')).toMatchObject({ position: 'timetable' });
    expect(at(seen, 'next-stop').status).toContain('No GPS signal: position from the timetable.');
    expect(at(seen, 'get-off').status).toContain('The GPS signal is back.');
    expect(at(seen, 'arrive').text).toContain('On time.');
    if (process.env.SHOTS) {
      while ((await player(page).getAttribute('data-prompt')) !== 'next-stop')
        await page.getByTestId('demo-ride-previous').click();
      await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-ride-signal.png` });
    }
  });

  test('on the open map the rider stays in view, also past the planned stop', async ({
    page,
    appMode,
  }) => {
    test.skip(appMode !== 'demo', 'demo network');
    // Without the Google stand-in, the app falls back to the open map.
    await page.route(/fixture|google/i, (r) => r.abort());
    await openRide(page, true);
    for (const scenario of ['missed', 'wrong-train']) {
      await walkThrough(page, scenario);
      const back = page.getByTestId('demo-ride-previous');
      for (;;) {
        const marker = await page.getByTestId('demo-ride-marker').boundingBox();
        const map = await page.getByTestId('map').boundingBox();
        if (!marker || !map) throw new Error('no marker on the map');
        expect(marker.x).toBeGreaterThanOrEqual(map.x);
        expect(marker.y).toBeGreaterThanOrEqual(map.y);
        expect(marker.x + marker.width).toBeLessThanOrEqual(map.x + map.width);
        expect(marker.y + marker.height).toBeLessThanOrEqual(map.y + map.height);
        if (!(await back.isEnabled())) break;
        await back.click();
      }
    }
  });

  test('moves only by hand with reduced motion on', async ({ page, appMode }) => {
    test.skip(appMode !== 'demo', 'demo network');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openRide(page);
    await expect(page.getByTestId('demo-ride-toggle')).toHaveCount(0);
    await page.waitForTimeout(4500);
    await expect(player(page)).toHaveAttribute('data-prompt', 'walk');
    await next(page).click();
    await expect(player(page)).toHaveAttribute('data-prompt', 'wait');
  });

  test('speaks the prompts when asked, and waits for the voice', async ({ page, appMode }) => {
    test.skip(appMode !== 'demo', 'demo network');
    // A made-up voice that is heard only when the test says so.
    await page.addInitScript(() => {
      const w = window as unknown as { said: string[]; finish: () => void };
      w.said = [];
      w.finish = () => undefined;
      const voice = { lang: 'en-IN', localService: true, default: true, name: 'Test' };
      class Utterance {
        voice: unknown;
        lang = '';
        onstart?: () => void;
        onend?: () => void;
        constructor(readonly text: string) {}
      }
      Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: Utterance });
      Object.defineProperty(window, 'speechSynthesis', {
        value: {
          getVoices: () => [voice],
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
          cancel: () => undefined,
          speak: (u: Utterance) => {
            w.said.push(u.text);
            u.onstart?.();
            w.finish = () => u.onend?.();
          },
        },
      });
    });
    const said = () => page.evaluate(() => (window as unknown as { said: string[] }).said);
    await openRide(page);
    await page.getByTestId('demo-ride-aloud').check();
    await expect.poll(said).not.toEqual([]);
    expect((await said())[0]).toMatch(/^Demo ride\. This is not a real service\. /);
    const held = await player(page).getAttribute('data-prompt');
    await page.waitForTimeout(6000);
    await expect(player(page)).toHaveAttribute('data-prompt', held ?? '');
    await page.evaluate(() => (window as unknown as { finish: () => void }).finish());
    await expect.poll(async () => (await said()).length).toBeGreaterThan(1);
    expect((await said())[1]).not.toContain('Demo ride.');
  });

  test('fits a phone at twice the text size', async ({ page, appMode }, info) => {
    test.skip(appMode !== 'demo', 'demo network');
    await openRide(page);
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    await page.getByTestId('demo-ride-toggle').click();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(1);
    await banner(page).scrollIntoViewIfNeeded();
    if (process.env.SHOTS)
      await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-ride-large.png` });
  });

  test('Hindi', async ({ page, appMode }, info) => {
    test.skip(appMode !== 'demo', 'demo network');
    await page.goto('/');
    await page.getByRole('button', { name: /View in Hindi/ }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'hi');
    await planTransit(page, 'Karol Bagh', 'Connaught Place', 2);
    await page.getByTestId('start-demo-ride').first().click();
    const seen = await walkThrough(page, 'missed');
    expect(at(seen, 'next-stop').text).toContain('अगले स्टेशन पर उतरें');
    await expect(page.getByTestId('demo-ride-note')).toContainText('यहाँ सब कुछ नकली है');
    if (process.env.SHOTS) {
      while ((await player(page).getAttribute('data-prompt')) !== 'missed')
        await page.getByTestId('demo-ride-previous').click();
      await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-ride-hi.png` });
    }
  });
});
