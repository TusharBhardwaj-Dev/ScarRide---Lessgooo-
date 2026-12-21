import { expect, expectNoA11yViolations, test } from './fixtures';

/**
 * Trip planner (Phase 3). Live talks to the real Profile O services (Photon on 2322,
 * Valhalla on 8002: docker compose -f infra/routing/docker-compose.yml up -d).
 * Demo talks to the simulated Google stand-in, so every value must be labelled Demo.
 */
async function pick(page: import('@playwright/test').Page, testId: string, text: string) {
  await page.getByTestId(testId).fill(text);
  const option = page.getByTestId('place-option').first();
  await expect(option).toBeVisible({ timeout: 15_000 });
  await option.click();
}

test.describe('trip planner', () => {
  test('asks for both places before planning', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('find-routes').click();
    await expect(page.getByTestId('planner-status')).toContainText('Choose both From and To');
  });

  test('plans a car trip and labels every figure', async ({ page, appMode }) => {
    test.slow();
    await page.goto('/');
    if (appMode === 'demo') await page.getByTestId('show-map').click();
    await pick(page, 'from-input', 'India Gate');
    await pick(page, 'to-input', 'Connaught Place');
    await page.getByTestId('find-routes').click();
    const cards = page.getByTestId('route-card');
    await expect(cards.first()).toBeVisible({ timeout: 30_000 });
    const chip = cards
      .first()
      .getByTestId('route-duration')
      .locator('xpath=..')
      .getByTestId('source-chip');
    await expect(chip).toHaveAttribute(
      'data-provenance',
      appMode === 'live' ? 'estimated' : 'demo',
    );
    if (appMode === 'live') await expect(page.getByTestId('no-live-traffic')).toBeVisible();
    // Drawing the map without a graphics card can take long on a busy computer.
    await expect(page.locator('[data-route-count]')).not.toHaveAttribute('data-route-count', '0', {
      timeout: 20_000,
    });
    await expectNoA11yViolations(page);
  });

  test('the cost-versus-time slider re-ranks options', async ({ page, appMode }) => {
    test.skip(appMode === 'demo', 'Toll trade-offs are checked on Live data');
    await page.goto('/');
    await page.getByTestId('region-select').selectOption('in-tn-chennai');
    await pick(page, 'from-input', 'Thiruvanmiyur');
    await pick(page, 'to-input', 'Kovalam');
    await page.getByTestId('find-routes').click();
    await expect(page.getByTestId('route-card').first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('toll-free-comparison')).toBeVisible();
    const slider = page.getByTestId('cost-time-slider').getByRole('slider');
    await slider.fill('0');
    await expect(page.getByTestId('vot-value')).toContainText('0');
    await expect(page.getByTestId('best-for-you')).toHaveCount(1);
  });
});

test('a place typed before the map has answered is still searched', async ({ page }) => {
  // A slow network: the first answer about the map takes two seconds.
  let first = true;
  await page.route('**/v1/map/session', async (route) => {
    if (first) {
      first = false;
      await new Promise((r) => setTimeout(r, 2000));
    }
    await route.continue();
  });
  await page.goto('/');
  await page.getByTestId('from-input').fill('India Gate');
  await expect(page.getByTestId('place-option').first()).toBeVisible({ timeout: 15_000 });
});

test('what a rider enters before the page has finished loading is kept', async ({ page }) => {
  // A slow phone: the form is there, its script comes two seconds later.
  await page.route('**/_next/static/**/*.js', async (route) => {
    await new Promise((r) => setTimeout(r, 2000));
    await route.continue();
  });
  await page.goto('/', { waitUntil: 'commit' });
  await page.getByTestId('region-select').selectOption('in-tg-hyderabad');
  await page.getByTestId('mode-walk').click();
  await page.getByTestId('from-input').fill('Nampally');
  await expect(page.getByTestId('place-option').first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('from-input')).toHaveValue('Nampally');
  await expect(page.getByTestId('region-select')).toHaveValue('in-tg-hyderabad');
  await expect(page.getByRole('region', { name: 'Map of Hyderabad' })).toHaveCount(1);
  await expect(page.getByRole('radio', { name: 'Walk' })).toBeChecked();
});

test('correcting a chosen place keeps the rest of its name', async ({ page }) => {
  await page.goto('/');
  const from = page.getByTestId('from-input');
  await from.fill('Karol Bagh');
  const details = page.waitForResponse(/places\/details/, { timeout: 5000 }).catch(() => null);
  await page.getByTestId('place-option').first().click({ timeout: 15_000 });
  await details;
  await expect(page.getByTestId('place-option')).toHaveCount(0);
  const name = await from.inputValue();
  await from.press('End');
  await from.press('Backspace');
  await expect(from).toHaveValue(name.slice(0, -1));
});

test('a place that arrives after the rider typed on does not undo the typing', async ({ page }) => {
  await page.route(/places\/details/, async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  await page.goto('/');
  const from = page.getByTestId('from-input');
  await from.fill('Karol Bagh');
  const details = page.waitForResponse(/places\/details/, { timeout: 8000 }).catch(() => null);
  await page.getByTestId('place-option').first().click({ timeout: 15_000 });
  await from.press('End');
  await from.press('Backspace');
  await details;
  await page.waitForTimeout(300);
  await expect(from).toHaveValue('Karol Bag');
});

test('search works with the map far below the screen', async ({ page, appMode }) => {
  if (appMode === 'demo') await page.route(/fixture|google/i, (r) => r.abort());
  await page.setViewportSize({ width: 320, height: 420 });
  await page.goto('/');
  // Typed without scrolling, the way a rider does it.
  await page.getByTestId('from-input').evaluate((el: HTMLInputElement) => {
    el.focus({ preventScroll: true });
  });
  await page.keyboard.type('India Gate');
  await expect(page.getByTestId('place-option').first()).toBeVisible({ timeout: 15_000 });
});
