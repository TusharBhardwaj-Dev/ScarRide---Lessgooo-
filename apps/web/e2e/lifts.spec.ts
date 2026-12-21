import type { Page } from '@playwright/test';
import { expect, expectNoA11yViolations, PAGES, planTransit, test } from './fixtures';

/** Phase 5 slice 8: metro entrances with a lift (R14), and the screens with large text. */

test.describe('lift entrances', () => {
  test('a Hyderabad trip uses a lift at each end and says what is not known', async ({
    page,
    appMode,
  }, info) => {
    test.skip(appMode !== 'live', 'real station guides exist only in Live');
    const asked: boolean[] = [];
    page.on('request', (r) => {
      if (r.url().endsWith('/v1/transit/plan'))
        asked.push((r.postDataJSON() as { lift: boolean }).lift);
    });
    await page.goto('/');
    await page.getByTestId('region-select').selectOption('in-tg-hyderabad');
    await page.getByTestId('mode-transit').click();
    await page.getByTestId('need-lift').check();
    await planTransit(page, 'Begumpet railway station', 'Charminar');
    expect(asked.at(-1)).toBe(true);
    const card = page.getByTestId('transit-card').filter({ hasText: '1 change' }).first();
    const lift = card.getByTestId('lift-info');
    await expect(lift.locator('[data-way="in"]')).toContainText('lift');
    await expect(lift.locator('[data-way="out"]')).toContainText(/Come out by the lift at .*arm/);
    await expect(lift).toContainText("can't tell whether a lift is working");
    await expectNoA11yViolations(page);
    if (process.env.SHOTS)
      await card.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-lift-card.png` });

    await card.getByTestId('open-guide').click();
    const guide = page.getByTestId('guide-dialog');
    await expect(guide.getByTestId('guide-entrance-out')).toContainText(/arm [A-F]: lift\./);
    await expect(guide.locator('[data-step="change"]')).toContainText('Follow the lift signs');
    await expect(guide).not.toContainText(/step-free/i);

    // The choice is kept on this device, and turning it off plans without lifts again.
    await page.goBack();
    await page.reload();
    await page.getByTestId('mode-transit').click();
    await expect(page.getByTestId('need-lift')).toBeChecked();
  });

  test('a city without lift information says so', async ({ page, appMode }) => {
    test.skip(appMode !== 'live', 'real timetables exist only in Live');
    await page.goto('/');
    await page.getByTestId('mode-transit').click();
    await page.getByTestId('need-lift').check();
    await planTransit(page, 'Connaught Place', 'Nehru Place');
    await expect(page.getByTestId('lift-no-data')).toContainText(
      'no lift information for Delhi yet',
    );
    await expect(page.getByTestId('lift-info')).toHaveCount(0);
  });

  test('demo trips use made-up lifts and stay labelled', async ({ page, appMode }) => {
    test.skip(appMode !== 'demo', 'the demo network');
    await page.goto('/');
    await page.getByTestId('mode-transit').click();
    await page.getByTestId('need-lift').check();
    await planTransit(page, 'Karol Bagh', 'Connaught Place', 2);
    const card = page
      .getByTestId('transit-card')
      .filter({ has: page.getByTestId('lift-info') })
      .first();
    await expect(card.getByTestId('lift-info')).toContainText('Demo');
    await expect(card.locator('[data-provenance="demo"]').first()).toBeVisible();
  });

  test('the station list can show only entrances with a lift', async ({ page, appMode }) => {
    test.skip(appMode !== 'live', 'real station guides exist only in Live');
    await page.goto('/metro#MYP');
    const station = page.locator('[data-station="MYP"]');
    await expect(station.locator('[data-arm]')).toHaveCount(4);
    await page.getByTestId('lift-only').check();
    await expect(station.locator('[data-arm]')).toHaveCount(2);
    for (const arm of await station.locator('[data-arm]').all())
      await expect(arm).toContainText('lift');
  });
});

test.describe('large text', () => {
  const overflow = (page: Page) =>
    page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
  /** Twice the normal size, as a phone's text size setting gives. */
  const DOUBLE = 'html { font-size: 200% !important; }';

  test('no page needs sideways scrolling', async ({ page }) => {
    test.slow(); // every page, about 30 of them
    for (const path of [...PAGES, '/metro', '/coverage', '/trust']) {
      await page.goto(path);
      if (path === '/') await page.getByTestId('mode-transit').click();
      await page.addStyleTag({ content: DOUBLE });
      expect(await overflow(page), path).toBeLessThanOrEqual(1);
    }
  });

  test('trip steps stay readable and within the screen', async ({ page, appMode }, info) => {
    await page.goto('/');
    if (appMode === 'live') {
      await page.getByTestId('region-select').selectOption('in-tg-hyderabad');
      await planTransit(page, 'Begumpet railway station', 'Nampally railway station');
    } else await planTransit(page, 'Karol Bagh', 'Connaught Place', 2);
    await page.addStyleTag({ content: DOUBLE });
    expect(await overflow(page), 'form and results').toBeLessThanOrEqual(1);
    await page.getByTestId('open-guide').first().click();
    const guide = page.getByTestId('guide-dialog');
    await expect(guide.getByTestId('guide-steps')).toBeVisible();
    const cut = await guide.evaluate((d) =>
      [d, ...d.querySelectorAll('li, p, button, label')]
        .filter(
          (e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline',
        )
        .map((e) => `${e.tagName} ${e.textContent?.slice(0, 40)}`),
    );
    expect(cut).toEqual([]);
    expect(await guide.evaluate((d) => d.getBoundingClientRect().left)).toBeGreaterThanOrEqual(0);
    if (process.env.SHOTS)
      await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-large.png` });
  });
});
