import { fileURLToPath } from 'node:url';
import { expect, openMenu, test } from './fixtures';

/** Screenshots for the phase report. Run with EVIDENCE=phase1|phase2; skipped in normal runs. */
const OUT = fileURLToPath(
  new URL(`../../../docs/evidence/${process.env.EVIDENCE ?? 'phase1'}/`, import.meta.url),
);

test.skip(!process.env.EVIDENCE, 'evidence run only');

test('map screenshots', async ({ page, appMode }, info) => {
  test.skip(process.env.EVIDENCE !== 'phase2', 'phase 2 evidence only');
  const shot = (s: string) =>
    page.screenshot({ path: `${OUT}${info.project.name}-${s}.jpg`, type: 'jpeg', quality: 80 });
  const map = page.getByTestId('map');
  await page.goto('/');
  if (appMode === 'demo') {
    await expect(map).toHaveAttribute('data-map-state', 'preview', { timeout: 30_000 });
    await shot('map-preview');
    await page.getByTestId('show-map').click();
  }
  await expect(map).toHaveAttribute('data-map-state', 'ready', { timeout: 30_000 });
  await page.waitForTimeout(2500); // let tiles and labels finish drawing
  await shot('map');
});

test('trip screenshots', async ({ page, appMode }, info) => {
  test.skip(process.env.EVIDENCE !== 'phase3', 'phase 3 evidence only');
  test.setTimeout(120_000);
  const shot = (s: string, fullPage = false) =>
    page.screenshot({
      path: `${OUT}${info.project.name}-${s}.jpg`,
      type: 'jpeg',
      quality: 80,
      fullPage,
    });
  const pick = async (id: string, text: string) => {
    await page.getByTestId(id).fill(text);
    const option = page.getByTestId('place-option').first();
    await expect(option).toBeVisible({ timeout: 15_000 });
    return option;
  };
  await page.goto('/');
  if (appMode === 'demo') await page.getByTestId('show-map').click();
  if (appMode === 'live') await page.getByTestId('region-select').selectOption('in-tn-chennai');
  await expect(page.getByTestId('map')).toHaveAttribute('data-map-state', 'ready', {
    timeout: 30_000,
  });
  const from = await pick('from-input', appMode === 'live' ? 'Thiruvanmiyur' : 'India Gate');
  await shot('search');
  await from.click();
  await (await pick('to-input', appMode === 'live' ? 'Kovalam' : 'Connaught Place')).click();
  await page.getByTestId('find-routes').click();
  await expect(page.getByTestId('route-card').first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(2500); // let the map draw the routes
  await shot('routes');
  await shot('routes-full', true);
});

test('transit screenshots', async ({ page, appMode }, info) => {
  test.skip(process.env.EVIDENCE !== 'phase4', 'phase 4 evidence only');
  test.setTimeout(120_000);
  const shot = (s: string, fullPage = false) =>
    page.screenshot({
      path: `${OUT}${info.project.name}-${s}.jpg`,
      type: 'jpeg',
      quality: 80,
      fullPage,
    });
  const pick = async (id: string, text: string, nth = 0) => {
    await page.getByTestId(id).fill(text);
    const option = page.getByTestId('place-option').nth(nth);
    await expect(option).toBeVisible({ timeout: 15_000 });
    await option.click();
  };
  await page.goto('/');
  await page.getByTestId('mode-transit').click();
  await pick('from-input', 'Karol Bagh');
  await pick('to-input', 'Connaught Place', appMode === 'demo' ? 2 : 0);
  await page.getByTestId('find-routes').click();
  const result = page.getByTestId('transit-card').first();
  await expect(result).toBeVisible({ timeout: 30_000 });
  await result.scrollIntoViewIfNeeded();
  await shot('transit');
  await shot('transit-full', true);
  if (appMode === 'live') {
    // An official fare, on the part of the network the operator's file prices wrongly.
    await page.goto('/');
    await page.getByTestId('region-select').selectOption('in-tg-hyderabad');
    await page.getByTestId('mode-transit').click();
    await pick('from-input', 'RTC Cross Roads');
    await pick('to-input', 'Osmania Medical College');
    await page.getByTestId('find-routes').click();
    await expect(result).toBeVisible({ timeout: 30_000 });
    await result.scrollIntoViewIfNeeded();
    await shot('hyderabad-fare');
  }
  await page.goto('/coverage');
  await shot('coverage', true);
  await page.goto('/trust#door-to-door');
  await shot('trust');
});

test('screenshots', async ({ page, device }, info) => {
  test.skip(process.env.EVIDENCE !== 'phase1', 'phase 1 evidence only');
  const name = (s: string) => `${OUT}${info.project.name}-${s}.jpg`;
  const shot = (s: string) => page.screenshot({ path: name(s), type: 'jpeg', quality: 80 });

  await page.goto('/');
  await shot('home');

  await page.goto('/limits');
  await shot('limits');

  await page.goto('/');
  const nav = await openMenu(page, device);
  await expect(nav).toBeVisible();
  await shot('menu');

  if (device === 'phone') {
    await page.keyboard.press('Escape');
    await page.getByTestId('contact-bar').click();
    await expect(page.getByTestId('contact-sheet')).toBeVisible();
    await shot('contact');
  } else {
    await page.getByTestId('site-footer').scrollIntoViewIfNeeded();
    await page.getByTestId('content-column').evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await shot('footer');
  }
});
