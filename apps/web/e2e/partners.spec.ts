import { mkdirSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, expectNoA11yViolations, openMenu, test } from './fixtures';

/** SHOTS=<folder> keeps pictures for a look by eye. */
async function shot(page: Page, name: string, fullPage = false) {
  const dir = process.env.SHOTS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  const file = `${dir}/${test.info().project.name}-${name}.png`;
  await page.screenshot({ path: file, fullPage });
}

test('a trip kit keeps its ticks on the phone and names its sources', async ({ page }) => {
  await page.goto('/kits');
  const kit = page.getByTestId('kit-taj-mahal');
  await expect(kit).toContainText('Closed on Fridays');
  await expect(kit.getByRole('link', { name: /visiting hours/ })).toHaveAttribute(
    'href',
    /tajmahal\.gov\.in/,
  );
  await kit.getByLabel('Government photo ID').check();
  await page.reload();
  await expect(kit.getByLabel('Government photo ID')).toBeChecked();
  await shot(page, 'kits');
  await page.getByTestId('kit-plan-delhi-meerut').click();
  await expect(page.getByTestId('to-input')).toHaveValue('Meerut South');
});

test('the commute page refuses an unknown code', async ({ page }) => {
  await page.goto('/commute');
  await page.getByLabel(/Code of your organization/).fill('nosuchcode');
  await page.getByTestId('join-form').getByRole('button').click();
  await expect(page.getByTestId('commute-problem')).toContainText('don’t know this code');
});

test('the partner portal shows guides, coverage, accuracy and the suite at work', async ({
  page,
}) => {
  await page.goto('/partners');
  await expect(page.getByTestId('partner-accuracy')).toContainText('22 of 24');
  await expect(page.getByTestId('partner-accuracy')).toContainText('not measured yet');
  await expect(page.getByTestId('partner-coverage')).toContainText('Delhi');
  await page.getByTestId('conformance-cab').click();
  const report = page.getByTestId('conformance-report');
  await expect(report).toHaveAttribute('data-passed', 'true', { timeout: 20_000 });
  await expect(report).toContainText('simulated');
  await shot(page, 'partners', true);
  await page.getByTestId('partner-guides').getByRole('link').first().click();
  await expect(page.getByTestId('partner-guide')).toContainText('GTFS');
  await expect(page.getByTestId('partner-guide').getByRole('table').first()).toBeVisible();
  await shot(page, 'guide');
});

test('demo journeys and the campus exist only in Demo mode', async ({ page, appMode }) => {
  test.skip(appMode !== 'live', 'Live only');
  expect((await page.goto('/demo'))?.status()).toBe(404);
  await page.goto('/commute?code=DEMOCAMPUS');
  await expect(page.getByTestId('commute-problem')).toContainText('don’t know this code');
});

test.describe('Demo mode', () => {
  test.beforeEach(({ appMode }) => test.skip(appMode !== 'demo', 'Demo only'));

  test('journeys: the metro one opens a filled-in planner, the rainy one starts its scenario', async ({
    page,
  }) => {
    await page.goto('/demo');
    await expectNoA11yViolations(page);
    await shot(page, 'journeys');
    await page.getByTestId('start-first-metro').click();
    await expect(page.getByTestId('from-input')).toHaveValue('Karol Bagh');
    await expect(page.getByTestId('to-input')).toHaveValue('India Gate');
    await page.getByTestId('find-routes').click();
    await expect(page.getByTestId('transit-card').first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('replay-now')).toHaveCount(0);

    await page.goto('/demo');
    await page.getByTestId('start-monsoon').click();
    await expect(page.getByTestId('replay-now')).toContainText('Monsoon');
    await expect(page.getByTestId('from-input')).toHaveValue('India Gate');
    await page.getByTestId('find-routes').click();
    await expect(page.getByTestId('way').first()).toBeVisible({ timeout: 30_000 });
  });

  test('the campus: a member finds the shuttle, the campus sees its seats', async ({ page }) => {
    await page.goto('/demo');
    await page.getByTestId('start-campus').click();
    await expect(page.getByTestId('org-card')).toContainText('Demo Campus');
    await page.getByTestId('commute-home').fill('Karol Bagh');
    await page.getByTestId('place-option').first().click({ timeout: 15_000 });
    await page.getByTestId('commute-shift').selectOption('day');
    await page.getByTestId('commute-find').click();
    await expect(page.getByTestId('commute-option').first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('shuttle-ride').first()).toContainText('Demo Shuttle');
    await expectNoA11yViolations(page);
    await shot(page, 'commute', true);

    await page.goto('/commute/manage');
    await page.getByTestId('open-demo-org').click();
    await expect(page.getByTestId('org-report')).toContainText('900');
    await expect(page.getByTestId('org-stagger')).toContainText('450');
    await expectNoA11yViolations(page);
    await shot(page, 'org-dashboard', true);
  });

  test('the presenter can show the open map, and Google failing over to it', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('open-presenter').click();
    await page.getByTestId('map-choice-fail').click();
    await page.getByTestId('show-map').click();
    const map = page.getByTestId('map');
    await expect(map).toHaveAttribute('data-profile', 'O', { timeout: 30_000 });
    await expect(map).toHaveAttribute('data-last-failure', 'script-load');
    await page.getByTestId('open-presenter').click();
    await page.getByTestId('map-choice-open').click();
    await expect(map).toHaveAttribute('data-profile', 'O', { timeout: 30_000 });
    await expect(map).not.toHaveAttribute('data-last-failure', /./);
  });
});

test('menu has the new pages; the admin console does not exist for visitors', async ({
  page,
  device,
}) => {
  await page.goto('/');
  const nav = await openMenu(page, device);
  await expect(nav.locator('[data-menu-item="kits"]')).toBeVisible();
  await expect(nav.locator('[data-menu-item="commute"]')).toBeVisible();
  await expect(nav.locator('[data-menu-item="admin"]')).toHaveCount(0);
  expect((await page.goto('/admin'))?.status()).toBe(404);
});
