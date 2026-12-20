import type { Page } from '@playwright/test';
import { expect, expectNoA11yViolations, planTransit, test } from './fixtures';

/** Replay scenarios, alerts, safety, sharing and meeting points (Phase 8). */
const SHOTS = process.env.SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${test.info().project.name}.png` });
};
const fill = async (page: Page, id: string, text: string, nth = 0) => {
  await page.getByTestId(id).fill(text);
  await page.getByTestId('place-option').nth(nth).click({ timeout: 15_000 });
};
const run = async (page: Page, id: string) => {
  await page.getByTestId('open-presenter').click();
  await page.getByTestId(`scenario-${id}`).click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('presenter')).toHaveCount(0);
};

test.describe('demo scenarios', () => {
  test.beforeEach(({ appMode }) => test.skip(appMode === 'live', 'Demo mode only'));

  test('a line stops: the trip is replaced, with the reason', async ({ page }) => {
    await page.goto('/');
    await run(page, 'line-stopped');
    await page.getByTestId('mode-transit').click();
    await fill(page, 'from-input', 'Karol Bagh');
    await fill(page, 'to-input', 'India Gate', 2);
    await page.getByTestId('find-routes').click();
    const first = page.getByTestId('transit-card').first();
    await expect(first).toContainText('A', { timeout: 20_000 });
    await expect(first.getByTestId('service-info')).toContainText('rides at this time');
    await page.getByTestId('replay-next').click();
    const change = page.getByTestId('trip-change');
    await expect(change).toHaveAttribute('data-kind', 'gone');
    await expect(change.locator('[data-provenance="demo"]')).toBeVisible();
    await expect(page.getByTestId('trip-alerts')).toContainText('No trains on Line A');
    await change.scrollIntoViewIfNeeded();
    await shot(page, 'replay-gone');
    await expectNoA11yViolations(page);
    // Goes on until the line runs again.
    for (let i = 0; i < 2; i++) await page.getByTestId('replay-next').click();
    await expect(page.getByTestId('trip-alerts')).toHaveCount(0);
    await expect(change).toHaveCount(0);
  });

  test('the presenter panel works with the keyboard and can reset', async ({ page }) => {
    await page.goto('/alerts');
    await page.getByTestId('open-presenter').focus();
    await page.keyboard.press('Enter');
    await page.getByTestId('scenario-monsoon').click();
    await expect(page.getByTestId('replay-minute')).toBeVisible();
    await shot(page, 'presenter');
    await expectNoA11yViolations(page);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('alert')).toHaveAttribute('data-kind', 'weather');
    await page.getByTestId('open-presenter').click();
    await page.getByTestId('demo-reset').click();
    await expect(page.getByTestId('replay-now')).toHaveCount(0);
  });
});

test.describe('alerts page', () => {
  test('says what was checked, and takes a report', async ({ page, appMode, context }) => {
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ longitude: 77.2195, latitude: 28.6425 });
    await page.goto('/alerts');
    await page.getByTestId('alerts-region').selectOption('in-dl-delhi');
    await expect(page.getByTestId('alerts-checked')).toContainText(
      appMode === 'live' ? 'official notices' : 'simulated',
    );
    await page.getByTestId('hazard-send').click();
    await expect(page.getByTestId('hazard-state')).toContainText('We need the place');
    await page.getByTestId('hazard-here').click();
    await expect(page.getByTestId('hazard-here')).toContainText('Place set');
    // The report itself is tested in the API, which limits how many one sender may send.
    await page.route('**/v1/hazards', (r) =>
      r.fulfill({ status: 202, json: { state: 'waiting' } }),
    );
    await page.getByTestId('hazard-send').click();
    await expect(page.getByTestId('hazard-state')).toContainText('moderator');
    await shot(page, 'alerts');
  });
});

test.describe('safety', () => {
  test('SOS offers 112 and a message to trusted contacts', async ({ page, context }) => {
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ longitude: 77.2195, latitude: 28.6425 });
    await page.goto('/safety');
    await expect(page.getByTestId('safety-numbers')).toContainText('112');
    await page.getByTestId('trusted-name').fill('Asha');
    await page.getByTestId('trusted-phone').fill('12');
    await page.getByTestId('trusted-add').click();
    await expect(page.getByTestId('trusted')).toHaveCount(0);
    await page.getByTestId('trusted-phone').fill('+91 90000 00001');
    await page.getByTestId('trusted-add').click();
    await expect(page.getByTestId('trusted')).toContainText('+919000000001');
    await page.locator('[data-testid="sos"]:visible').click();
    await expect(page.getByTestId('sos-call')).toHaveAttribute('href', 'tel:112');
    await expect(page.getByTestId('sos-where')).toContainText('will be in the message');
    const href = decodeURIComponent(
      (await page.getByTestId('sos-message').getAttribute('href')) ?? '',
    );
    expect(href).toContain('sms:+919000000001');
    expect(href).toContain('28.64250');
    await shot(page, 'sos');
    await expectNoA11yViolations(page);
  });
});

test.describe('sharing', () => {
  test('a link shows the planned trip, then expires', async ({ page, appMode }) => {
    await page.goto('/');
    if (appMode === 'live') {
      await page.getByTestId('region-select').selectOption('in-tg-hyderabad');
      await planTransit(page, 'Ameerpet', 'Miyapur');
    } else await planTransit(page, 'Karol Bagh', 'India Gate', 2);
    await page.getByTestId('share-trip').first().click();
    const text = await page.getByTestId('share-text').innerText();
    expect(text.startsWith('DEMO')).toBe(appMode === 'demo');
    const saving = page.waitForEvent('download');
    await page.getByTestId('share-picture').click();
    const file = await saving;
    expect(file.suggestedFilename()).toBe(appMode === 'demo' ? 'demo-trip.png' : 'trip.png');
    if (SHOTS) await file.saveAs(`${SHOTS}/card-${test.info().project.name}.png`);
    await shot(page, 'share');
    await expectNoA11yViolations(page);

    const url = /https?:\S+#\S+/.exec(text)?.[0] ?? '';
    const asked: string[] = [];
    page.on('request', (r) => asked.push(r.url()));
    await page.goto(url);
    await expect(page.getByTestId('shared-trip')).toHaveAttribute('data-state', 'before');
    expect(asked.some((u) => u.includes(url.split('#')[1] ?? 'x'))).toBe(false);
    await shot(page, 'shared');
    await expectNoA11yViolations(page);
    await page.clock.install({ time: Date.now() + 3 * 86_400_000 });
    await page.goto('/');
    await page.goto(url);
    await expect(page.getByTestId('shared-expired')).toBeVisible();
    await page.goto('/shared#nonsense');
    await expect(page.getByTestId('shared-broken')).toBeVisible();
  });
});

test.describe('meeting points', () => {
  test('are found for two people', async ({ page, appMode }) => {
    await page.goto('/meet');
    await page.getByTestId('meet-find').click();
    await expect(page.getByText('Choose at least two')).toBeVisible();
    // Tomorrow morning: at night there are no trains, in the simulated network either.
    const day = new Date(Date.now() + 86_400_000).toLocaleDateString('en-CA', {
      timeZone: 'Asia/Kolkata',
    });
    await page.locator('input[type="datetime-local"]').fill(`${day}T10:00`);
    if (appMode === 'live') {
      await page.getByTestId('meet-region').selectOption('in-tg-hyderabad');
      await fill(page, 'meet-0', 'Miyapur');
      await fill(page, 'meet-1', 'Uppal');
    } else {
      await fill(page, 'meet-0', 'Karol Bagh');
      await fill(page, 'meet-1', 'India Gate', 2);
    }
    await page.getByTestId('meet-find').click();
    const first = page.getByTestId('meet-option').first();
    await expect(first).toBeVisible({ timeout: 25_000 });
    await expect(first.getByTestId('leg-strip')).toHaveCount(2);
    await first.scrollIntoViewIfNeeded();
    await shot(page, 'meet');
    await expectNoA11yViolations(page);
  });
});
