import AxeBuilder from '@axe-core/playwright';
import { test as base, expect, type Page } from '@playwright/test';
import type { ScarRideOptions } from '../playwright.config';

export const PAGES = [
  '/',
  '/limits',
  '/settings',
  '/help',
  '/partners',
  '/privacy',
  '/terms',
  '/attributions',
  '/sign-in',
  '/offline',
  '/trips',
  '/tickets',
  '/trains',
  '/alerts',
  '/safety',
  '/meet',
  '/kits',
  '/commute',
  '/commute/manage',
  '/partners/cab-networks',
  '/partners/api-reference',
  '/cities/delhi',
  '/cities/hyderabad/miyapur-to-ameerpet',
  '/shared',
  '/no-such-page',
] as const;

export const test = base.extend<ScarRideOptions & { consoleErrors: string[] }>({
  appMode: ['live', { option: true }],
  theme: ['light', { option: true }],
  device: ['desktop', { option: true }],
  consoleErrors: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      // 404 page legitimately logs the failed document request.
      if (m.type() === 'error' && !/404/.test(m.text())) errors.push(m.text());
    });
    await use(errors);
  },
  page: async ({ page, theme }, use) => {
    // Store the theme choice the way the app does, before any page script runs.
    await page.addInitScript((t) => window.localStorage.setItem('sr-theme', t), theme);
    await use(page);
  },
});

export { expect };

export async function expectNoA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const summary = results.violations.map(
    (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
  );
  expect(summary, 'axe violations').toEqual([]);
}

/** Opens the full menu: sidebar on desktop, account sheet on phones. Returns the nav element. */
export async function openMenu(page: Page, device: ScarRideOptions['device']) {
  if (device === 'phone') {
    const sheet = page.getByTestId('account-sheet');
    if (!(await sheet.isVisible())) await page.getByTestId('account-button').click();
    return sheet.getByTestId('nav-menu');
  }
  return page.getByTestId('sidebar').getByTestId('nav-menu');
}

export async function menuOrder(page: Page, device: ScarRideOptions['device']) {
  const nav = await openMenu(page, device);
  await expect(nav).toBeVisible();
  return nav
    .getByTestId('menu-bottom')
    .locator('[data-menu-item]')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-menu-item')));
}

/**
 * Plans for 10:00 tomorrow (India time), so tests on real timetables give the same answer
 * at night, when no metro or bus runs.
 */
export async function departTomorrowMorning(page: Page) {
  const tomorrow = new Date(Date.now() + 86_400_000);
  const day = tomorrow.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  await page.getByTestId('time-type').selectOption('depart');
  await page.getByTestId('time-value').fill(`${day}T10:00`);
}

/** Finds public transport options for 10:00 tomorrow, through the form. */
export async function planTransit(page: Page, from: string, to: string, nth = 0) {
  await page.getByTestId('mode-transit').click();
  for (const [id, text, n] of [
    ['from-input', from, 0],
    ['to-input', to, nth],
  ] as const) {
    await page.getByTestId(id).fill(text);
    await page.getByTestId('place-option').nth(n).click({ timeout: 15_000 });
  }
  await departTomorrowMorning(page);
  await page.getByTestId('find-routes').click();
  await expect(page.getByTestId('transit-card').first()).toBeVisible({ timeout: 30_000 });
}
