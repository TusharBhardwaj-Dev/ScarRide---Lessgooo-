import { ADMIN_TOKEN } from '../playwright.config';
import { expect, expectNoA11yViolations, test } from './fixtures';

/** Changes shared state on the Demo API, so this file runs alone after the other tests. */
const API = 'http://localhost:4101';
test.describe.configure({ mode: 'serial' });

async function reset(request: import('@playwright/test').APIRequestContext, caps?: object) {
  const res = await request.post(`${API}/v1/admin/maps/reset`, {
    headers: { 'x-admin-token': ADMIN_TOKEN },
    data: caps ? { caps } : {},
  });
  expect(res.ok()).toBeTruthy();
}

test.beforeEach(async ({ request }) => reset(request));
test.afterAll(async ({ request }) => reset(request));

test('a map that fails in this browser falls back to the next profile, and is reported', async ({
  page,
  request,
}) => {
  // Block the (simulated) Google script for this browser only.
  await page.route(/fake-google-maps\.js/, (r) => r.abort());
  await page.goto('/');
  await page.getByTestId('show-map').click();
  const map = page.getByTestId('map');
  await expect(map).toHaveAttribute('data-map-state', 'ready', { timeout: 30_000 });
  await expect(map).toHaveAttribute('data-profile', 'O');
  await expect(map).toHaveAttribute('data-last-failure', 'script-load');
  await expect(page.getByTestId('alternate-map-notice')).toBeVisible();
  if (process.env.EVIDENCE === 'phase2') {
    await page.waitForTimeout(2500);
    await page.screenshot({
      path: '../../docs/evidence/phase2/failover-google-blocked.jpg',
      type: 'jpeg',
      quality: 80,
    });
  }
  const snap = await (
    await request.get(`${API}/v1/admin/maps`, { headers: { 'x-admin-token': ADMIN_TOKEN } })
  ).json();
  expect(
    snap.profiles.find((p: { profile: string }) => p.profile === 'G').breaker.recentFailures,
  ).toBe(1);
});

test('admin page needs sign-in', async ({ page }) => {
  const res = await page.goto('/admin/maps');
  expect(res?.status()).toBe(404);
});

test('switching Google off moves new maps to the open map, and is audited', async ({ page }) => {
  await page.goto('/sign-in');
  await page.getByRole('button', { name: 'Continue as test rider' }).click();
  await page.waitForURL('/');
  await page.goto('/admin/maps');
  await expect(page.getByTestId('profile-G-state')).toHaveText('On');
  await page.getByTestId('toggle-G').click();
  await expect(page.getByTestId('profile-G-state')).toHaveText('Off');
  await expect(page.getByTestId('admin-audit')).toContainText('profile-off G by admin');

  await page.goto('/');
  await expect(page.getByTestId('map')).toHaveAttribute('data-map-state', 'ready', {
    timeout: 30_000,
  });
  await expect(page.getByTestId('map')).toHaveAttribute('data-profile', 'O');
  await expect(page.getByTestId('alternate-map-notice')).toBeVisible();
});

test('budget alerts at 50/80/100% and failover when the cap is reached', async ({
  page,
  request,
}) => {
  await reset(request, { google: { dynamicMapLoads: 2 } });
  // Two billed Google loads: 50% then 100%.
  for (let i = 0; i < 2; i++) {
    await page.goto('/');
    await page.getByTestId('show-map').click();
    await expect(page.getByTestId('map')).toHaveAttribute('data-profile', 'G', { timeout: 30_000 });
  }
  // Third visit: Google is over its cap, so the open map serves (never billed past the cap).
  await page.goto('/');
  await expect(page.getByTestId('map')).toHaveAttribute('data-map-state', 'ready', {
    timeout: 30_000,
  });
  await expect(page.getByTestId('map')).toHaveAttribute('data-profile', 'O');
  await expect(page.getByTestId('alternate-map-notice')).toBeVisible();

  const snap = await (
    await request.get(`${API}/v1/admin/maps`, { headers: { 'x-admin-token': ADMIN_TOKEN } })
  ).json();
  expect(snap.alerts.map((a: { threshold: number }) => a.threshold)).toEqual([50, 80, 100]);
  expect(snap.budgets[0]).toMatchObject({ used: 2, cap: 2, exhausted: true });

  await page.goto('/sign-in');
  await page.getByRole('button', { name: 'Continue as test rider' }).click();
  await page.waitForURL('/');
  await page.goto('/admin/maps');
  await expect(page.getByTestId('admin-alerts')).toContainText('100%');
  if (process.env.EVIDENCE === 'phase2') {
    await page.screenshot({
      path: '../../docs/evidence/phase2/admin-budget-alerts.jpg',
      type: 'jpeg',
      quality: 80,
      fullPage: true,
    });
  }
});

test('the admin console: flags need a reason and an agreement, and everything is audited', async ({
  page,
  request,
}) => {
  const admin = { 'x-admin-token': ADMIN_TOKEN };
  await page.goto('/sign-in');
  await page.getByRole('button', { name: 'Continue as test rider' }).click();
  await page.waitForURL('/');
  await page.goto('/admin');
  await expect(page.getByTestId('agreements')).toContainText('OpenStreetMap');
  await expectNoA11yViolations(page);

  const form = page.getByTestId('flag-form');
  const change = async (mode: string, reason: string) => {
    await form.getByLabel('Feature').selectOption('trains');
    await form.getByLabel('City').selectOption('in-dl-delhi');
    await form.getByLabel('Change to').selectOption(mode);
    await form.getByLabel('Reason').fill(reason);
    await form.getByRole('button').click();
  };
  await change('live', 'Trying without an agreement');
  await expect(form.getByTestId('admin-outcome')).toContainText('agreement');
  await change('off', 'Browser test: switch trains off');
  await expect(page.locator('[data-capability="trains"]')).toContainText('Delhi: Off');
  await expect(page.getByTestId('audit-log')).toContainText('Browser test: switch trains off');
  await expect(page.getByTestId('audit-state')).toContainText('complete and unchanged');
  await change('', 'Browser test: back to the file');
  await expect(page.locator('[data-capability="trains"]')).not.toContainText('Delhi: Off');

  // A reported problem is shown to riders only after someone looked at it.
  const at = [77.2 + Math.random() / 50, 28.6];
  const data = { region: 'in-dl-delhi', kind: 'waterlogging', at };
  expect((await request.post(`${API}/v1/hazards`, { data })).status()).toBe(202);
  await page.reload();
  const report = page.getByTestId('hazard-queue').getByRole('listitem').first();
  await report.getByRole('button', { name: 'Show to riders' }).click();
  await expect(page.getByTestId('hazard-queue')).toContainText('shown to riders');
  await page.getByTestId('hazard-queue').getByRole('button', { name: 'Take down' }).first().click();

  const org = page.getByTestId('org-form');
  await org.getByLabel('Name', { exact: true }).fill('Browser Test College');
  await org.getByLabel('City').selectOption('in-dl-delhi');
  await org.getByLabel('Name of the gate').fill('Gate 1');
  await org.getByLabel('Latitude, longitude').fill('28.6, 77.2');
  await org.getByRole('button').click();
  await expect(page.getByTestId('org-made')).toContainText('not shown again');
  page.once('dialog', (d) => void d.accept());
  const made = page.getByTestId('org-list').getByRole('listitem').filter({ hasText: 'Browser' });
  await made.getByRole('button', { name: 'Remove' }).first().click();
  await expect(made).toHaveCount(0);

  // Closing the demonstration shows visitors a notice, and the admin can open it again.
  try {
    await page.getByTestId('demo-form').getByLabel('Reason').fill('Browser test: closing');
    await page.getByTestId('demo-form').getByRole('button').click();
    await expect(page.getByTestId('demo-state')).toContainText('closed');
    await page.goto('/');
    await expect(page.getByTestId('demo-closed')).toBeVisible();
    await page.goto('/admin');
    await page.getByTestId('demo-form').getByLabel('Reason').fill('Browser test: opening');
    await page.getByTestId('demo-form').getByRole('button').click();
    await expect(page.getByTestId('demo-state')).toContainText('open');
  } finally {
    const back = { open: true, reason: 'Browser test: clean up' };
    await request.post(`${API}/v1/admin/demo`, { headers: admin, data: back });
  }
  if (process.env.SHOTS)
    await page.screenshot({ path: `${process.env.SHOTS}/admin.png`, fullPage: true });
});
