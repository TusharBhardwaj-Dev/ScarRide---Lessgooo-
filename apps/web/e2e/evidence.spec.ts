import { fileURLToPath } from 'node:url';
import { expect, openMenu, test } from './fixtures';

/** Screenshots for the phase report. Run with EVIDENCE=1; skipped in normal runs. */
const OUT = fileURLToPath(new URL('../../../docs/evidence/phase1/', import.meta.url));

test.skip(!process.env.EVIDENCE, 'evidence run only');

test('screenshots', async ({ page, device }, info) => {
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
