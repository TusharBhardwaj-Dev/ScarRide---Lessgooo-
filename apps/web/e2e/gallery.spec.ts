import type { Page, TestInfo } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { departTomorrowMorning, expect, openMenu, planTransit, test } from './fixtures';

/**
 * The screenshots in the README (docs/screenshots). Run with GALLERY=1; skipped in normal runs.
 * Each picture is taken in one setup only, named in the test.
 */
const OUT = fileURLToPath(new URL('../../../docs/screenshots/', import.meta.url));

test.skip(!process.env.GALLERY, 'gallery run only');
test.describe.configure({ timeout: 120_000 });

function only(info: TestInfo, project: string) {
  test.skip(info.project.name !== project, `taken in ${project}`);
}

const shot = (page: Page, name: string, fullPage = false) =>
  page.screenshot({ path: `${OUT}${name}.jpg`, type: 'jpeg', quality: 82, fullPage });

async function mapReady(page: Page) {
  await expect(page.getByTestId('map')).toHaveAttribute('data-map-state', 'ready', {
    timeout: 30_000,
  });
  await page.waitForTimeout(2500); // tiles and labels
}

async function pick(page: Page, id: string, text: string, nth = 0) {
  await page.getByTestId(id).fill(text);
  const option = page.getByTestId('place-option').nth(nth);
  await expect(option).toBeVisible({ timeout: 15_000 });
  await option.click();
}

async function hyderabadMetro(page: Page, mode: 'transit' | 'all' = 'transit') {
  await page.goto('/');
  await page.getByTestId('region-select').selectOption('in-tg-hyderabad');
  await page.getByTestId(`mode-${mode}`).click();
  await pick(page, 'from-input', 'Miyapur metro');
  await pick(page, 'to-input', 'Ameerpet Metro Interchange');
  await departTomorrowMorning(page);
  await page.getByTestId('find-routes').click();
}

test.describe('Live, desktop', () => {
  test('home', async ({ page }, info) => {
    only(info, 'live-desktop-light');
    await page.goto('/');
    await mapReady(page);
    await shot(page, '01-home');
  });

  test('public transport in Hyderabad', async ({ page }, info) => {
    only(info, 'live-desktop-light');
    await hyderabadMetro(page);
    const card = page.getByTestId('transit-card').first();
    await expect(card).toBeVisible({ timeout: 30_000 });
    await card
      .getByTestId('select-itinerary')
      .click()
      .catch(() => undefined);
    await card.scrollIntoViewIfNeeded();
    await mapReady(page);
    await expect(page.getByText('Loading map')).toHaveCount(0, { timeout: 30_000 });
    await page.waitForTimeout(2000);
    await shot(page, '02-metro-trip');
    await page.getByTestId('open-guide').first().click();
    await expect(page.getByTestId('guide-steps')).toBeVisible();
    await page.waitForTimeout(800); // the panel slides in
    await shot(page, '03-trip-guide');
  });

  test('every way compared', async ({ page }, info) => {
    only(info, 'live-desktop-light');
    await hyderabadMetro(page, 'all');
    await expect(page.getByTestId('way').first()).toBeVisible({ timeout: 45_000 });
    await page.getByTestId('way').first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(1500);
    await shot(page, '04-compare-all');
  });

  test('road routes with tolls', async ({ page }, info) => {
    only(info, 'live-desktop-light');
    await page.goto('/');
    await page.getByTestId('region-select').selectOption('in-tn-chennai');
    await pick(page, 'from-input', 'Thiruvanmiyur');
    await pick(page, 'to-input', 'Kovalam');
    await page.getByTestId('find-routes').click();
    await expect(page.getByTestId('route-card').first()).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('route-card').first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(2500);
    await shot(page, '05-road-routes');
  });

  for (const [n, path, name] of [
    ['06', '/metro', 'metro-guide'],
    ['07', '/coverage', 'coverage'],
    ['08', '/trust', 'trust-center'],
    ['09', '/cities/hyderabad', 'city-page'],
    ['10', '/cities/hyderabad/miyapur-to-ameerpet', 'route-page'],
    ['11', '/alerts', 'alerts'],
    ['12', '/kits', 'trip-kits'],
    ['13', '/partners', 'for-partners'],
    ['14', '/safety', 'safety'],
    ['15', '/limits', 'limits'],
    ['16', '/help', 'help'],
    ['17', '/settings', 'settings'],
  ] as const) {
    test(`page ${path}`, async ({ page }, info) => {
      only(info, 'live-desktop-light');
      await page.goto(path);
      await page.waitForTimeout(1000);
      await shot(page, `${n}-${name}`);
    });
  }

  test('meet halfway', async ({ page }, info) => {
    only(info, 'live-desktop-light');
    await page.goto('/meet');
    await page.getByTestId('meet-region').selectOption('in-tg-hyderabad');
    const day = new Date(Date.now() + 86_400_000).toLocaleDateString('en-CA', {
      timeZone: 'Asia/Kolkata',
    });
    await page.locator('input[type="datetime-local"]').fill(`${day}T10:00`);
    for (const [id, text] of [
      ['meet-0', 'Miyapur'],
      ['meet-1', 'Uppal'],
    ] as const) {
      await page.getByTestId(id).fill(text);
      await page.getByTestId('place-option').first().click({ timeout: 15_000 });
    }
    await page.getByTestId('meet-find').click();
    const first = page.getByTestId('meet-option').first();
    await expect(first).toBeVisible({ timeout: 30_000 });
    await first.scrollIntoViewIfNeeded();
    await shot(page, '18-meet-halfway');
  });

  test('admin console', async ({ page }, info) => {
    only(info, 'live-desktop-light');
    await page.goto('/sign-in');
    await page.getByRole('button', { name: 'Continue as test rider' }).click();
    await page.waitForURL('/');
    await page.goto('/admin');
    await page.waitForTimeout(1000);
    await shot(page, '19-admin-console');
  });

  test('dark theme and Hindi', async ({ page, context }, info) => {
    only(info, 'live-desktop-dark');
    await page.goto('/');
    await context.addCookies([{ name: 'sr_locale', value: 'hi', url: page.url() }]);
    await hyderabadMetro(page);
    const card = page.getByTestId('transit-card').first();
    await expect(card).toBeVisible({ timeout: 30_000 });
    await card.scrollIntoViewIfNeeded();
    await page.waitForTimeout(2500);
    await shot(page, '20-hindi-dark');
  });
});

test.describe('Live, phone', () => {
  test('home, menu, trip and SOS', async ({ page, device }, info) => {
    only(info, 'live-phone-light');
    await page.goto('/');
    await mapReady(page);
    await shot(page, '21-phone-home');
    await openMenu(page, device);
    await shot(page, '22-phone-menu');
    await page.keyboard.press('Escape');
    await planTransit(page, 'Karol Bagh', 'Connaught Place');
    await expect(page.getByTestId('transit-card').first()).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('transit-card').first().scrollIntoViewIfNeeded();
    await shot(page, '23-phone-delhi-bus');
    await page.locator('[data-testid="sos"]:visible').click();
    await expect(page.getByTestId('sos-call')).toBeVisible();
    await page.waitForTimeout(800); // the panel slides up
    await shot(page, '24-phone-sos');
  });
});

test.describe('Demo', () => {
  test('banner, presenter and journeys', async ({ page }, info) => {
    only(info, 'demo-desktop-light');
    await page.goto('/demo');
    await page.waitForTimeout(1000);
    await shot(page, '25-demo-journeys');
    await page.getByRole('button', { name: 'Demo controls' }).click();
    await page.waitForTimeout(800);
    await shot(page, '26-demo-controls');
  });

  test('ticket', async ({ page }, info) => {
    only(info, 'demo-desktop-light');
    await page.goto('/');
    await planTransit(page, 'Karol Bagh', 'Connaught Place', 2);
    await page.getByTestId('buy-ticket').first().click();
    const checkout = page.getByTestId('checkout');
    await checkout.getByTestId('pay').click();
    await expect(checkout.getByTestId('qr-code')).toBeVisible();
    await shot(page, '27-demo-ticket');
  });

  test('demo ride', async ({ page }, info) => {
    only(info, 'demo-desktop-light');
    await page.goto('/');
    await planTransit(page, 'Karol Bagh', 'Connaught Place', 2);
    const card = page
      .getByTestId('transit-card')
      .filter({ has: page.getByTestId('start-demo-ride') })
      .first();
    await card.getByTestId('start-demo-ride').click();
    await expect(page.getByTestId('demo-ride-player')).toBeVisible();
    await page.getByTestId('demo-ride-next').click();
    await page.getByTestId('demo-ride-next').click();
    await page.waitForTimeout(1500);
    await shot(page, '28-demo-ride');
  });

  test('trains', async ({ page, context }, info) => {
    only(info, 'demo-desktop-light');
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ longitude: 77.2195, latitude: 28.6425 });
    await page.goto('/trains');
    await page.getByTestId('rail-region').selectOption('in-dl-delhi');
    await page.getByTestId('rail-locate').click();
    await page.getByTestId('find-trains').click();
    await expect(page.getByTestId('train').first()).toBeVisible();
    await page.getByTestId('train').first().scrollIntoViewIfNeeded();
    await shot(page, '29-demo-trains');
  });

  test('campus commute', async ({ page }, info) => {
    only(info, 'demo-desktop-light');
    await page.goto('/demo');
    await page.getByTestId('start-campus').click();
    await page.getByTestId('commute-home').fill('Karol Bagh');
    await page.getByTestId('place-option').first().click({ timeout: 15_000 });
    await page.getByTestId('commute-shift').selectOption('day');
    await page.getByTestId('commute-find').click();
    await expect(page.getByTestId('commute-option').first()).toBeVisible({ timeout: 30_000 });
    await shot(page, '30-demo-campus');
    await page.goto('/commute/manage');
    await page.getByTestId('open-demo-org').click();
    await expect(page.getByTestId('org-report')).toBeVisible();
    await shot(page, '31-demo-campus-dashboard');
  });

  test('phone, dark', async ({ page }, info) => {
    only(info, 'demo-phone-dark');
    await page.goto('/');
    await planTransit(page, 'Karol Bagh', 'Connaught Place', 2);
    await expect(page.getByTestId('transit-card').first()).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('transit-card').first().scrollIntoViewIfNeeded();
    await shot(page, '32-demo-phone-dark');
  });
});
