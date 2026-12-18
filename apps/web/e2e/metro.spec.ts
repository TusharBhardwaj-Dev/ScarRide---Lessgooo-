import { readFileSync } from 'node:fs';
import { departTomorrowMorning, expect, expectNoA11yViolations, openMenu, test } from './fixtures';

/** Phase 5: station guides from the operator's file, and the recorder used for test rides. */

test.describe('metro guide', () => {
  test('lists every station with platforms, entrances and honest limits', async ({
    page,
    device,
  }) => {
    await page.goto('/');
    const nav = await openMenu(page, device);
    await nav.locator('[data-menu-item="metro"]').click();
    await expect(page).toHaveURL(/\/metro$/);
    await expect(page.getByTestId('station-list').locator('[data-station]')).toHaveCount(57);
    await expect(page.getByTestId('guide-source')).toContainText(
      'Contains data provided by Hyderabad Metro Rail Ltd.',
    );
    // A lift at the entrance is never sold as a step-free way to the train.
    await expect(page.getByText("doesn't say whether a lift reaches the platform")).toBeVisible();
    await expect(page.getByText(/step-free/i)).toHaveCount(0);

    await page.getByTestId('station-filter').fill('ameer');
    const ameerpet = page.locator('[data-station="AME"]');
    await expect(page.getByTestId('station-list').locator('[data-station]')).toHaveCount(1);
    await ameerpet.locator('summary').click();
    await expect(ameerpet.getByTestId('platforms')).toContainText(
      'Platform 1: Red Line towards L. B. Nagar',
    );
    await expect(ameerpet.getByTestId('platforms')).toContainText(
      'Platform 4: Blue Line towards Nagole',
    );
    await expect(ameerpet.locator('[data-arm="B"]')).toContainText('lift, escalator, stairs');
    await expect(ameerpet.locator('[data-arm="B"]')).toContainText('position not certain');
    await expectNoA11yViolations(page);
  });

  test('a link to one station opens it', async ({ page }) => {
    await page.goto('/metro#NAM');
    await expect(page.locator('[data-station][open]')).toHaveCount(1);
  });

  test('a trip names the platform and links to the station guide', async ({ page, appMode }) => {
    test.skip(appMode !== 'live', 'platform numbers come from the real timetable');
    await page.goto('/');
    await page.getByTestId('region-select').selectOption('in-tg-hyderabad');
    await page.getByTestId('mode-transit').click();
    for (const [id, text] of [
      ['from-input', 'Miyapur metro'],
      ['to-input', 'Ameerpet metro'],
    ] as const) {
      await page.getByTestId(id).fill(text);
      await page.getByTestId('place-option').first().click({ timeout: 15_000 });
    }
    await departTomorrowMorning(page);
    await page.getByTestId('find-routes').click();
    const card = page.getByTestId('transit-card').first();
    await expect(card).toContainText('Red Line', { timeout: 30_000 });
    await card.locator('summary').click();
    const platform = card.getByTestId('step-platform').first();
    await expect(platform).toContainText('Platform 1');
    await platform.getByRole('link').click();
    await expect(page.locator('[data-station="MYP"][open]')).toBeVisible();
  });
});

test.describe('test ride recorder', () => {
  test('exists only where it is switched on', async ({ page, appMode }) => {
    test.skip(appMode === 'live', 'the Live test server has it switched on');
    const res = await page.goto('/test-ride');
    expect(res?.status()).toBe(404);
  });

  test('records without a connection and hands over only the metro part', async ({
    page,
    context,
    appMode,
  }) => {
    test.skip(appMode !== 'live', 'switched on only on the Live test server');
    test.setTimeout(60_000);
    const at = (km: number) => ({ latitude: 17.4375, longitude: 78.45 + km * 0.0094, accuracy: 8 });
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation(at(0));
    const posts: string[] = [];
    page.on('request', (r) => {
      if (r.method() !== 'GET') posts.push(r.url());
    });

    await page.goto('/test-ride');
    await expectNoA11yViolations(page);
    await page.getByTestId('check-phone').click();
    await expect(page.locator('[data-check="gps"]')).toHaveAttribute('data-state', 'yes');
    await expect(page.locator('[data-check="offline"]')).toHaveAttribute('data-state', 'yes', {
      timeout: 15_000,
    });

    // At the station, with mobile data off: the page opens from the phone and records.
    await context.setOffline(true);
    await page.reload();
    await page.getByTestId('start-ride').click();
    await expect(page.getByTestId('gps-status')).toContainText('GPS is working');
    await expectNoA11yViolations(page);
    const moveTo = async (km: number, count: number) => {
      await context.setGeolocation(at(km));
      await expect(page.getByTestId('point-count')).toContainText(`${count} position`);
    };
    await moveTo(0.5, 2); // still on the way from home
    await page.getByTestId('mark-entrance').click();
    await expect(page.getByTestId('last-mark')).toContainText('At the entrance');
    await moveTo(1, 3);
    await page.getByTestId('mark-train-left').click();
    await moveTo(3, 4);
    await page.getByTestId('mark-exit').click();
    await moveTo(4, 5); // on the way to somewhere private

    // Closed by accident: nothing is lost, and the ride can go on.
    await page.reload();
    await page.getByTestId('resume-ride').click();
    await expect(page.getByTestId('ride-recording')).toBeVisible();
    await page.getByTestId('stop-ride').click();

    const [file] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('download-ride').click(),
    ]);
    const ride = JSON.parse(readFileSync(await file.path(), 'utf8')) as {
      points: { at: [number, number] }[];
      events: { kind: string }[];
    };
    expect(ride.points.map((p) => p.at[0])).toEqual([at(1).longitude, at(3).longitude]);
    // The browser's stand-in GPS also reports a short error each time it is moved.
    const taps = ride.events.map((e) => e.kind).filter((k) => k !== 'gps-error');
    expect(taps).toEqual(['entrance', 'train-left', 'exit']);
    expect(posts, 'nothing is sent anywhere').toEqual([]);

    page.on('dialog', (d) => void d.accept());
    await page.getByTestId('delete-ride').click();
    await expect(page.getByTestId('saved-rides')).toHaveCount(0);
  });
});
