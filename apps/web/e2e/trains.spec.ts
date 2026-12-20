import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import {
  departTomorrowMorning,
  expect,
  expectNoA11yViolations,
  planTransit,
  test,
} from './fixtures';

/** Trains, leave-by reminders, park and ride, passes (Phase 7). */
const SHOTS = process.env.SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${test.info().project.name}.png` });
};

test.describe('trains page', () => {
  test('real stations nearby; train times only in Demo', async ({ page, appMode, context }) => {
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ longitude: 77.2195, latitude: 28.6425 });
    await page.goto('/trains');
    await page.getByTestId('rail-region').selectOption('in-dl-delhi');
    await page.getByTestId('rail-locate').click();
    const nearest = page.getByTestId('rail-station').first();
    await expect(nearest).toContainText('NDLS');
    if (appMode === 'live') {
      await expect(page.getByTestId('no-train-times')).toBeVisible();
      await expect(page.getByTestId('find-trains')).toHaveCount(0);
    } else {
      await page.getByTestId('find-trains').click();
      const trains = page.getByTestId('train');
      await expect(trains.first()).toBeVisible();
      for (const t of await trains.all()) {
        await expect(t).toContainText('Demo');
        await expect(t.locator('[data-provenance="demo"]').first()).toBeVisible();
      }
      await trains.first().scrollIntoViewIfNeeded();
    }
    await shot(page, 'trains');
    await expectNoA11yViolations(page);
  });
});

test.describe('leave-by reminder', () => {
  test('makes a calendar file and shows when it is time', async ({ page, appMode }) => {
    await page.goto('/');
    if (appMode === 'live') {
      await page.getByTestId('region-select').selectOption('in-tg-hyderabad');
      await planTransit(page, 'Ameerpet', 'Miyapur');
    } else await planTransit(page, 'Karol Bagh', 'India Gate', 2);
    await page.getByTestId('remind').first().click();
    const dialog = page.getByTestId('remind-dialog');
    await expect(dialog).toBeVisible();
    await shot(page, 'remind');
    await expectNoA11yViolations(page);

    const saving = page.waitForEvent('download');
    await page.getByTestId('remind-calendar').click();
    const ics = await readFile(await (await saving).path(), 'utf8');
    expect(ics).toMatch(/^BEGIN:VCALENDAR\r\n/);
    expect(ics).toContain('TRIGGER:-PT10M');
    expect(ics.includes('DEMO')).toBe(appMode === 'demo');

    await page.getByTestId('remind-on').click();
    await expect(page.getByTestId('remind-note')).toContainText('Reminder set');
    await expect(page.getByTestId('leave-now')).toHaveCount(0);

    // Bring the reminder to five minutes from now; the page has to say so by itself.
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((ok, no) => {
        const r = indexedDB.open('sr-reminders', 1);
        r.onsuccess = () => ok(r.result);
        r.onerror = () => no(r.error ?? new Error('no database'));
      });
      const store = db.transaction('reminders', 'readwrite').objectStore('reminders');
      const all = store.getAll();
      await new Promise<void>((ok) => {
        all.onsuccess = () => {
          const r = (all.result as object[])[0];
          store.put({
            ...r,
            leaveAt: new Date(Date.now() + 5 * 60_000).toISOString(),
            checkedAt: Date.now(),
          }).onsuccess = () => ok();
        };
      });
      db.close();
      window.dispatchEvent(new Event('sr-reminders-changed'));
    });
    await page.keyboard.press('Escape');
    const now = page.getByTestId('leave-now');
    await expect(now).toContainText('Leave at');
    await now.scrollIntoViewIfNeeded();
    await shot(page, 'leave-now');
    await page.getByTestId('leave-dismiss').click();
    await expect(now).toHaveCount(0);
  });
});

test.describe('park and ride', () => {
  test('is one of the ways, with an honest fee', async ({ page, appMode, context }) => {
    const live = appMode === 'live';
    await page.goto('/');
    if (live) await page.getByTestId('region-select').selectOption('in-tg-hyderabad');
    await page.getByTestId('mode-all').click();
    // The demo places lie close together, so Demo starts from a position further away.
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ longitude: 77.2, latitude: 28.64 });
    for (const [id, text] of [
      ['from-input', live ? 'Kukatpally' : ''],
      ['to-input', live ? 'Secunderabad' : 'India Gate'],
    ] as const) {
      if (!text) {
        await page.getByRole('button', { name: 'Use my location' }).click();
        await expect(page.getByTestId(id)).not.toHaveValue('');
        continue;
      }
      await page.getByTestId(id).fill(text);
      await page.getByTestId('place-option').first().click({ timeout: 15_000 });
    }
    await departTomorrowMorning(page);
    await page.getByTestId('find-routes').click();
    const way = page.locator('[data-way="park"]').first();
    await expect(way).toBeVisible({ timeout: 60_000 });
    await way.click();
    const details = page.getByTestId('park-ride');
    await expect(details).toBeVisible();
    await expect(details.getByTestId('park-fee')).toContainText(
      live ? /Free parking|not known/ : 'Parking ₹30',
    );
    if (live) await expect(details.locator('[data-provenance="demo"]')).toHaveCount(0);
    await shot(page, 'park-ride');
    await expectNoA11yViolations(page);
  });
});

test.describe('pass calculator', () => {
  test('says whether a pass is worth it', async ({ page }) => {
    await page.goto('/tickets');
    await page.getByTestId('pass-city').selectOption('in-dl-delhi');
    await page.getByTestId('pass-fare').fill('15');
    await page.getByTestId('pass-trips').fill('20');
    await expect(page.getByTestId('pass-answer')).toContainText('₹400');
    await page.getByTestId('pass-trips').fill('4');
    await expect(page.getByTestId('pass-answer')).toContainText('per trip is cheaper');
    await page.getByTestId('pass-calculator').scrollIntoViewIfNeeded();
    await shot(page, 'passes');
    await expectNoA11yViolations(page);
  });
});
