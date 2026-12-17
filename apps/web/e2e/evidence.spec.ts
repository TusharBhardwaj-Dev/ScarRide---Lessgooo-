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
