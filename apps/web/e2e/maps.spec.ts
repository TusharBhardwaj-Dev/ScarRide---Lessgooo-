import { expect, test } from './fixtures';

const map = (page: import('@playwright/test').Page) => page.getByTestId('map');

test.describe('map', () => {
  test('renders from the right profile with attribution', async ({
    page,
    appMode,
    consoleErrors,
  }) => {
    await page.goto('/');
    if (appMode === 'live') {
      // Live API has no Google key: Profile O (open map from the self-hosted pack).
      await expect(map(page)).toHaveAttribute('data-map-state', 'ready', { timeout: 30_000 });
      await expect(map(page)).toHaveAttribute('data-profile', 'O');
      await expect(page.locator('.maplibregl-canvas')).toBeVisible();
      await expect(page.getByText('© OpenStreetMap contributors')).toBeVisible();
      await expect(page.getByTestId('alternate-map-notice')).toHaveCount(0);
    } else {
      // Demo API has a simulated Google profile: a preview first, billed only on tap.
      await expect(map(page)).toHaveAttribute('data-map-state', 'preview', { timeout: 30_000 });
      await page.getByTestId('show-map').click();
      await expect(map(page)).toHaveAttribute('data-map-state', 'ready', { timeout: 30_000 });
      await expect(map(page)).toHaveAttribute('data-profile', 'G');
      await expect(page.locator('[data-fake-google-map]')).toBeVisible();
    }
    expect(consoleErrors).toEqual([]);
  });

  test('follows the theme and language', async ({ page, appMode }) => {
    test.skip(appMode === 'demo', 'Open-map styling is checked against the Live API');
    await page.goto('/');
    await expect(map(page)).toHaveAttribute('data-map-state', 'ready', { timeout: 30_000 });
    await page.getByRole('button', { name: /View in Hindi/ }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'hi');
    await expect(map(page)).toHaveAttribute('data-map-state', 'ready', { timeout: 30_000 });
    await expect(page.getByRole('region', { name: 'दिल्ली एनसीआर का नक्शा' })).toBeVisible();
  });

  test('with Data Saver on, the map waits for a tap', async ({ page, appMode }) => {
    test.skip(appMode === 'demo', 'Checked on the open map');
    await page.addInitScript(() =>
      Object.defineProperty(navigator, 'connection', {
        value: { saveData: true },
        configurable: true,
      }),
    );
    await page.goto('/');
    await expect(map(page)).toHaveAttribute('data-map-state', 'preview', { timeout: 30_000 });
    await expect(page.locator('.maplibregl-canvas')).toHaveCount(0);
    await page.getByTestId('show-map').click();
    await expect(map(page)).toHaveAttribute('data-map-state', 'ready', { timeout: 30_000 });
    await expect(map(page)).toHaveAttribute('data-profile', 'O');
  });

  test('a saved map works offline', async ({ page, context, appMode, theme }) => {
    test.skip(appMode === 'demo' || theme === 'dark', 'Run once per device against the open map');
    test.setTimeout(120_000);
    await page.goto('/');
    await page.evaluate(() => navigator.serviceWorker.ready);
    await expect(map(page)).toHaveAttribute('data-map-state', 'ready', { timeout: 30_000 });
    await page.getByTestId('save-pack').click();
    await expect(page.getByTestId('pack-saved')).toBeVisible({ timeout: 60_000 });
    // Load once more online so the service worker holds the page, scripts and labels used.
    await page.reload();
    await expect(map(page)).toHaveAttribute('data-map-state', 'ready', { timeout: 30_000 });
    await page.waitForTimeout(1500);

    await context.setOffline(true);
    await page.reload();
    await expect(map(page)).toHaveAttribute('data-map-state', 'ready', { timeout: 30_000 });
    await expect(map(page)).toHaveAttribute('data-offline', 'true');
    await expect(page.getByText('Offline map')).toBeVisible();
    if (process.env.EVIDENCE === 'phase2') {
      await page.waitForTimeout(2500);
      await page.screenshot({
        path: `../../docs/evidence/phase2/${test.info().project.name}-offline.jpg`,
        type: 'jpeg',
        quality: 80,
      });
    }
    await context.setOffline(false);
  });
});
