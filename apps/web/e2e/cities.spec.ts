import type { Page } from '@playwright/test';
import { departTomorrowMorning, expect, expectNoA11yViolations, test } from './fixtures';

/** Delhi and the cities around it are separate entries that share one map. */

async function place(page: Page, id: string, text: string) {
  await page.getByTestId(id).fill(text);
  await page.getByTestId('place-option').first().click({ timeout: 15_000 });
}

test.describe('cities around Delhi', () => {
  test.setTimeout(60_000);

  test('each is its own entry, grouped by state', async ({ page }, info) => {
    await page.goto('/');
    const select = page.getByTestId('region-select');
    await expect(select).toHaveValue('in-dl-delhi');
    const cities = (state: string) =>
      select.locator(`optgroup[label="${state}"] option`).allInnerTexts();
    expect(await cities('Delhi')).toEqual(['Delhi']);
    expect(await cities('Haryana')).toEqual([
      'Bahadurgarh',
      'Faridabad',
      'Gurugram',
      'Palwal',
      'Sonipat',
    ]);
    expect(await cities('Uttar Pradesh')).toEqual([
      'Bulandshahr',
      'Ghaziabad',
      'Greater Noida',
      'Hapur',
      'Meerut',
      'Noida',
    ]);
    await expect(select).not.toContainText('NCR');
    await select.selectOption('in-up-meerut');
    await expect(page.getByRole('region', { name: 'Map of Meerut' })).toBeVisible();
    if (process.env.SHOTS) {
      await page.waitForTimeout(2500);
      await page.getByTestId('map').scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-meerut.png` });
    }
    await expectNoA11yViolations(page);
  });

  test('a road trip crosses from Meerut to Delhi', async ({ page, appMode }) => {
    test.skip(appMode !== 'live', 'real roads');
    await page.goto('/');
    await page.getByTestId('region-select').selectOption('in-up-meerut');
    await place(page, 'from-input', 'Meerut City railway station');
    await place(page, 'to-input', 'Connaught Place');
    await page.getByTestId('find-routes').click();
    await expect(page.getByTestId('route-card').first()).toBeVisible({ timeout: 30_000 });
  });

  test('a bus trip crosses from Noida to Delhi', async ({ page, appMode }) => {
    test.skip(appMode !== 'live', 'real timetables');
    await page.goto('/');
    await page.getByTestId('region-select').selectOption('in-up-noida');
    await page.getByTestId('mode-transit').click();
    await place(page, 'from-input', 'Noida Sector 37');
    await place(page, 'to-input', 'Nehru Place');
    await departTomorrowMorning(page);
    await page.getByTestId('find-routes').click();
    await expect(page.getByTestId('transit-card').first()).toBeVisible({ timeout: 30_000 });
  });

  test('one saved map serves every city that shares it', async ({ page, appMode, theme }) => {
    test.skip(appMode !== 'live' || theme === 'dark', 'the open map, once per device');
    test.setTimeout(120_000);
    const choose = async (id: string, name: string) => {
      await page.getByTestId('region-select').selectOption(id);
      await expect(page.getByRole('region', { name: `Map of ${name}` })).toBeVisible();
      await expect(page.getByTestId('map')).toHaveAttribute('data-map-state', 'ready', {
        timeout: 30_000,
      });
    };
    await page.goto('/');
    await choose('in-up-noida', 'Noida');
    // A copy saved before the map was widened.
    await page.evaluate(async () => {
      const cache = await caches.open('sr-packs-v1');
      const old = 'http://localhost:4100/packs/in-dl-ncr/2026.12.0/basemap.pmtiles';
      await cache.put(old, new Response('old'));
      await cache.put(
        '/__sr-offline/in-dl-ncr.json',
        new Response(JSON.stringify({ config: { basemapUrl: old } })),
      );
    });
    await page.getByTestId('save-pack').click();
    await expect(page.getByTestId('pack-saved')).toBeVisible({ timeout: 60_000 });
    const files = await page.evaluate(async () =>
      (await (await caches.open('sr-packs-v1')).keys())
        .map((r) => new URL(r.url).pathname)
        .filter((x) => x.endsWith('.pmtiles')),
    );
    expect(files).toEqual(['/packs/in-dl-ncr/2026.12.1/basemap.pmtiles']);

    await choose('in-dl-delhi', 'Delhi');
    await expect(page.getByTestId('pack-saved')).toBeVisible();
    await choose('in-tn-chennai', 'Chennai');
    await expect(page.getByTestId('save-pack')).toBeVisible();
    await expect(page.getByTestId('pack-saved')).toHaveCount(0);
  });

  test('Coverage gives each city its own figures', async ({ page, appMode }, info) => {
    test.skip(appMode !== 'live', 'real timetables');
    await page.goto('/coverage');
    const city = (id: string) => page.locator(`[data-region="${id}"]`);
    await expect(city('in-dl-delhi').locator('[data-feed="dtc"]')).toContainText(
      '6,433 stops in or around Delhi',
    );
    await expect(city('in-up-noida').locator('[data-feed="dtc"]')).toContainText(
      '186 stops in or around Noida',
    );
    // Namo Bharat's file has trains only in Ghaziabad.
    await expect(page.locator('[data-feed="ncrtc"]')).toHaveCount(1);
    await expect(city('in-up-ghaziabad').locator('[data-feed="ncrtc"]')).toBeVisible();
    // Faridabad has only Delhi Metro, whose timetable has ended.
    await expect(city('in-hr-faridabad')).toHaveAttribute('data-coverage', 'none');
    await expect(city('in-hr-faridabad')).toContainText('has run out');
    await expect(city('in-up-meerut')).toHaveAttribute('data-coverage', 'none');
    await expect(city('in-up-meerut').locator('[data-feed]')).toHaveCount(0);
    if (process.env.SHOTS) {
      await city('in-hr-faridabad').scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-coverage.png` });
    }
    await expectNoA11yViolations(page);
  });
});
