import type { Page } from '@playwright/test';
import { expect, expectNoA11yViolations, openMenu, planTransit, test } from './fixtures';

/** Phase 5 slice 6: trips saved on the phone, with next trains found without a connection. */

const DAY = 86_400_000;

async function saveHyderabadTrip(page: Page) {
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.getByTestId('region-select').selectOption('in-tg-hyderabad');
  await planTransit(page, 'Begumpet railway station', 'Nampally railway station');
  const card = page
    .getByTestId('transit-card')
    .filter({ hasText: '1 change' })
    .filter({ hasText: 'Blue Line' })
    .first();
  await card.getByTestId('save-trip').click();
  await expect(card.getByTestId('save-status')).toContainText('Saved on this phone', {
    timeout: 20_000,
  });
  return card;
}

test.describe('saved trips', () => {
  test.setTimeout(90_000);

  test('a metro trip opens with no connection and finds its next trains', async ({
    page,
    context,
    appMode,
  }, info) => {
    test.skip(appMode !== 'live', 'real timetables exist only in Live');
    const shot = async (name: string) => {
      if (process.env.SHOTS)
        await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-${name}.png` });
    };
    const sent: string[] = [];
    const card = await saveHyderabadTrip(page);
    page.on('request', (r) => {
      if (r.method() !== 'GET') sent.push(r.url());
    });

    // Saved trips was never opened before the connection went.
    await context.setOffline(true);
    await card.getByTestId('see-saved').click();
    const trip = page.getByTestId('saved-trip');
    await expect(trip).toContainText('Begumpet', { timeout: 15_000 });
    await expect(trip.getByTestId('current-trip')).toContainText('10:');
    await expect(trip.getByTestId('next-train')).toHaveCount(3);
    await expect(trip.getByTestId('next-train').first()).toContainText(/Leave at .*platform \d/);
    await expect(page.getByTestId('saved-timetable')).toContainText('125 KB');
    await expect(page.getByTestId('saved-timetable')).toHaveAttribute('data-state', 'current');
    await expectNoA11yViolations(page);
    await shot('saved');

    // Steps for one of the next trains, from the station.
    await trip.getByTestId('at-station').click();
    await expect(trip.getByTestId('next-train').first()).toContainText('Train at');
    await shot('saved-next');
    await trip.getByTestId('next-train').nth(1).getByRole('button').click();
    const guide = page.getByTestId('guide-dialog');
    await expect(guide.getByTestId('guide-leave')).toContainText('Your train leaves at');
    await expect(guide.locator('[data-step="enter"]')).toHaveCount(0);
    await expect(guide.locator('[data-step="platform"]')).toContainText('Blue Line');
    await expect(guide.locator('[data-step="change"]')).toContainText('Ameerpet');
    await page.goBack();
    await expect(guide).toHaveCount(0);

    // That train is now the trip, even after the page is opened again. Its guides open too.
    await page.reload();
    await expect(trip.getByTestId('current-trip')).toContainText('Train at');
    await trip.getByTestId('open-saved').click();
    await guide.locator('[data-step="exit"]').getByRole('link').click();
    await expect(page.locator('[data-station][open]')).toBeVisible({ timeout: 15_000 });
    expect(sent, 'nothing about the trip is sent').toEqual([]);
    await context.setOffline(false);
  });

  test('warns about an old timetable and stops using one that has ended', async ({
    page,
    context,
    appMode,
  }, info) => {
    test.skip(appMode !== 'live', 'real timetables exist only in Live');
    await saveHyderabadTrip(page);
    await context.setOffline(true);

    await page.clock.setFixedTime(new Date(Date.now() + 40 * DAY));
    await page.goto('/trips');
    const table = page.getByTestId('saved-timetable');
    await expect(table).toHaveAttribute('data-state', 'old');
    await expect(table).toContainText('Not checked since');
    await expect(page.getByTestId('old-note')).toContainText('Train times may have changed');
    await expect(page.getByTestId('trip-over')).toContainText('The trip you saved was for');
    await expect(page.getByTestId('next-train')).toHaveCount(3);
    if (process.env.SHOTS)
      await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-old.png` });

    await page.clock.setFixedTime(new Date('2030-02-01T04:30:00Z'));
    await page.reload();
    await expect(table).toHaveAttribute('data-state', 'ended');
    await expect(page.getByTestId('next-trains')).toContainText('has run out');
    await expect(page.getByTestId('next-train')).toHaveCount(0);
    await expectNoA11yViolations(page);
    await context.setOffline(false);
  });

  test('can be planned again and removed', async ({ page, appMode, device }) => {
    test.skip(appMode !== 'live', 'real timetables exist only in Live');
    await saveHyderabadTrip(page);
    const nav = await openMenu(page, device);
    await nav.locator('[data-menu-item="trips"]').click();
    await page.getByTestId('plan-again').click();
    await expect(page.getByTestId('region-select')).toHaveValue('in-tg-hyderabad');
    await expect(page.getByTestId('from-input')).toHaveValue(/Begumpet/);
    await expect(page.getByTestId('to-input')).toHaveValue(/Nampally/);
    await page.getByTestId('saved-trips-link').click();

    page.on('dialog', (d) => void d.accept());
    await page.getByTestId('remove-timetable').click();
    await expect(page.getByTestId('saved-timetable')).toHaveCount(0);
    await expect(page.getByTestId('next-trains')).toHaveCount(0);
    await page.getByTestId('get-timetable').click();
    await expect(page.getByTestId('next-train')).toHaveCount(3);
    await page.getByTestId('remove-trip').click();
    await expect(page.getByTestId('no-saved-trips')).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('no-saved-trips')).toBeVisible();
  });

  test('a Delhi bus trip is kept alone, without the timetable', async ({
    page,
    context,
    appMode,
  }) => {
    test.skip(appMode !== 'live', 'real timetables exist only in Live');
    await page.goto('/');
    await page.evaluate(() => navigator.serviceWorker.ready);
    await planTransit(page, 'Connaught Place', 'Nehru Place');
    const files: string[] = [];
    page.on('request', (r) => files.push(r.url()));
    const card = page.getByTestId('transit-card').first();
    await card.getByTestId('save-trip').click();
    await expect(card.getByTestId('save-status')).toContainText('Saved on this phone', {
      timeout: 20_000,
    });
    expect(files.filter((u) => u.includes('timetable'))).toEqual([]);
    await context.setOffline(true);
    await card.getByTestId('see-saved').click();
    await expect(page.getByTestId('only-this-trip')).toContainText(
      "can't save the whole timetable",
      { timeout: 15_000 },
    );
    await expect(page.getByTestId('current-trip').getByTestId('transit-steps')).toBeVisible();
    await expectNoA11yViolations(page);
    await context.setOffline(false);
  });

  test('a demo trip is kept and stays labelled Demo', async ({ page, context, appMode }, info) => {
    test.skip(appMode !== 'demo', 'the demo network');
    await page.goto('/');
    await page.evaluate(() => navigator.serviceWorker.ready);
    await planTransit(page, 'Karol Bagh', 'Connaught Place', 2);
    const card = page.getByTestId('transit-card').first();
    await card.getByTestId('save-trip').click();
    await expect(card.getByTestId('save-status')).toContainText('Saved on this phone', {
      timeout: 20_000,
    });
    await context.setOffline(true);
    await card.getByTestId('see-saved').click();
    const trip = page.getByTestId('saved-trip');
    await expect(trip.getByTestId('next-trains')).toHaveCount(0);
    await expect(trip.locator('[data-provenance="demo"]').first()).toBeVisible({ timeout: 15_000 });
    await expect(trip.getByTestId('only-this-trip')).toContainText('made-up network');
    await expect(page.getByTestId('saved-timetable')).toHaveCount(0);
    if (process.env.SHOTS)
      await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-saved.png` });
    await expectNoA11yViolations(page);
    await context.setOffline(false);
  });

  test('opens in Hindi without a connection after the language changes', async ({
    page,
    context,
    appMode,
    theme,
  }, info) => {
    test.skip(appMode !== 'live' || theme === 'dark', 'once per device');
    await saveHyderabadTrip(page);
    // Opened in English first: that older copy must not come back.
    await page.goto('/trips');
    await expect(page.getByTestId('next-train')).toHaveCount(3);
    await page.getByRole('button', { name: /View in Hindi/ }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'hi');
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('sr-offline-pages')), {
        timeout: 20_000,
      })
      .toBe('hi');
    await context.setOffline(true);
    await page.goto('/trips');
    await expect(page.getByRole('heading', { name: 'सहेजी गई यात्राएँ' })).toBeVisible();
    await expect(page.getByTestId('next-train')).toHaveCount(3);
    if (process.env.SHOTS)
      await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-saved-hi.png` });
    await context.setOffline(false);
  });
});
