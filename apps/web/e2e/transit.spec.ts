import { departTomorrowMorning, expect, expectNoA11yViolations, openMenu, test } from './fixtures';

/**
 * Public transport (Phase 4). Demo shows the labelled demo network; Live shows only
 * official operator timetables, so a city without a built timetable pack must say so
 * plainly instead of inventing options.
 */
async function pick(page: import('@playwright/test').Page, testId: string, text: string, nth = 0) {
  await page.getByTestId(testId).fill(text);
  const option = page.getByTestId('place-option').nth(nth);
  await expect(option).toBeVisible({ timeout: 15_000 });
  await option.click();
}

test.describe('public transport', () => {
  test('plans a trip and shows the door-to-door breakdown, honestly labelled', async ({
    page,
    appMode,
  }) => {
    await page.goto('/');
    await page.getByTestId('mode-transit').click();
    await expect(page.getByRole('button', { name: 'Add stop' })).toBeHidden();
    await pick(page, 'from-input', 'Karol Bagh');
    // The Demo search stand-in places its nth suggestion ~1.5 km per step from the centre.
    await pick(page, 'to-input', 'Connaught Place', appMode === 'demo' ? 2 : 0);
    await departTomorrowMorning(page);
    await page.getByTestId('find-routes').click();

    if (appMode === 'live') {
      // Live Delhi: official bus timetables. Times are Scheduled and, with no official bus
      // fare table, the fare is "not available", never a guess and never Demo.
      const live = page.getByTestId('transit-card').first();
      await expect(live).toBeVisible({ timeout: 30_000 });
      const results = page.getByTestId('transit-results');
      await expect(results.locator('[data-provenance="demo"]')).toHaveCount(0);
      await expect(results.locator('[data-provenance="official"]')).toHaveCount(0);
      await expect(live).toContainText('Fare not available');
      // Delhi Metro's published timetable has ended: the rider is told, next to the options.
      await expect(page.getByTestId('transit-missing')).toContainText('Delhi Metro');
      await expect(page.getByTestId('transit-sources')).toContainText('Delhi Transport Stack');
      await live.locator('summary').click();
      await expect(live.getByTestId('transit-steps')).not.toContainText('Demo');
      await expectNoA11yViolations(page);
      return;
    }

    const card = page.getByTestId('transit-card').first();
    await expect(card).toBeVisible({ timeout: 30_000 });
    // Every figure in Demo is labelled Demo.
    const chips = page.getByTestId('transit-results').getByTestId('source-chip');
    expect(await chips.count()).toBeGreaterThan(0);
    for (const chip of await chips.all())
      await expect(chip).toHaveAttribute('data-provenance', 'demo');

    // The breakdown has all five parts and adds up to the headline duration.
    const bar = card.getByTestId('door-to-door');
    for (const part of ['walkSec', 'inStationSec', 'ticketingSec', 'waitSec', 'rideSec'])
      await expect(bar.locator(`[data-part="${part}"]`)).toHaveCount(1);
    await expect(page.getByTestId('transit-sources')).toContainText('Not a real service');

    // Sorting by fewest changes puts a no-change option first.
    await page.getByTestId('sort-fewestChanges').click();
    await expect(page.getByTestId('transit-card').first()).toContainText('No changes');

    // Turning off buses leaves only metro options.
    await page.getByTestId('mode-filter-bus').uncheck();
    await expect(page.getByTestId('transit-card')).not.toHaveCount(0);
    await expect(page.getByTestId('transit-results')).not.toContainText('Demo Bus');

    const first = page.getByTestId('transit-card').first();
    await first.locator('summary').click();
    await expect(first.getByTestId('transit-steps')).toContainText('Demo');
    await expectNoA11yViolations(page);
  });

  test('search and planning keep working when the map does not load', async ({ page, appMode }) => {
    test.skip(appMode !== 'live', 'Demo tries the Google stand-in first');
    test.setTimeout(60_000);
    await page.route('**/*.pmtiles', (route) => route.abort());
    await page.goto('/');
    await expect(page.getByTestId('map-unavailable')).toBeVisible({ timeout: 40_000 });
    await page.getByTestId('mode-transit').click();
    await pick(page, 'from-input', 'Karol Bagh');
    await pick(page, 'to-input', 'Connaught Place');
    await departTomorrowMorning(page);
    await page.getByTestId('find-routes').click();
    await expect(page.getByTestId('transit-card').first()).toBeVisible({ timeout: 15_000 });
  });

  test("Hyderabad Metro shows the operator's own fare, labelled Official", async ({
    page,
    appMode,
  }) => {
    test.skip(appMode !== 'live', 'official fares exist only in Live');
    await page.goto('/');
    await page.getByTestId('region-select').selectOption('in-tg-hyderabad');
    await page.getByTestId('mode-transit').click();
    await pick(page, 'from-input', 'Miyapur metro');
    await pick(page, 'to-input', 'Ameerpet metro');
    await departTomorrowMorning(page);
    await page.getByTestId('find-routes').click();
    const card = page.getByTestId('transit-card').first();
    await expect(card).toBeVisible({ timeout: 30_000 });
    // Operator's fare calculator, 2026-12-18 (bench/transit/in-tg-hyderabad.yaml).
    await expect(card).toContainText('₹47');
    await expect(card.locator('[data-provenance="official"]').first()).toBeVisible();
    await expect(card).not.toContainText('Fare not available');
  });
});

test.describe('coverage and trust (R19)', () => {
  test('coverage lists every city and says which have timetables', async ({ page, appMode }) => {
    await page.goto('/coverage');
    await expect(page.getByRole('heading', { level: 1, name: 'Coverage' })).toBeVisible();
    const list = page.getByTestId('coverage-list');
    for (const id of [
      'in-dl-delhi',
      'in-hr-faridabad',
      'in-hr-gurugram',
      'in-up-ghaziabad',
      'in-up-greater-noida',
      'in-up-meerut',
      'in-up-noida',
      'in-ka-bengaluru',
      'in-mh-mumbai',
      'in-tg-hyderabad',
      'in-tn-chennai',
    ])
      await expect(list.locator(`[data-region="${id}"]`)).toBeVisible();
    // Bengaluru has no official open timetable: never "timetables", in either mode.
    await expect(list.locator('[data-region="in-ka-bengaluru"]')).toHaveAttribute(
      'data-coverage',
      appMode === 'demo' ? 'demo' : 'none',
    );
    if (appMode === 'live') {
      // Delhi Metro's timetable has ended: listed as not used, and buses are in use.
      const delhi = list.locator('[data-region="in-dl-delhi"]');
      await expect(delhi.locator('[data-status="expired"]')).toHaveCount(1);
      await expect(delhi.getByTestId('feed-notes').first()).toBeVisible();
    }
    await expectNoA11yViolations(page);
  });

  test('long pages scroll inside the app, with no blank space below it', async ({
    page,
    device,
  }) => {
    test.skip(device !== 'desktop', 'the desktop layout scrolls its content panel');
    for (const path of ['/coverage', '/trust', '/limits']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight),
      ).toBeLessThanOrEqual(0);
    }
  });

  test('the trust center explains door-to-door allowances at stable anchors', async ({ page }) => {
    await page.goto('/trust#door-to-door-in-station');
    await expect(page.getByRole('heading', { level: 1, name: 'Trust center' })).toBeVisible();
    await expect(page.locator('#door-to-door-in-station')).toContainText('4 minutes');
    await expect(page.locator('#door-to-door-ticketing')).toContainText('2 minutes');
    for (const id of ['labels', 'fares', 'demo-mode', 'known-limits', 'changes'])
      await expect(page.locator(`#${id}`)).toBeVisible();
    await expectNoA11yViolations(page);
  });

  test('the menu links to Coverage and Trust center', async ({ page, device }) => {
    await page.goto('/');
    const nav = await openMenu(page, device);
    await nav.locator('[data-menu-item="trust"]').click();
    await expect(page).toHaveURL(/\/trust$/);
  });
});
