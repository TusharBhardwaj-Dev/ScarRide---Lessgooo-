import { expect, expectNoA11yViolations, PAGES, test } from './fixtures';

/** Phase 1 acceptance: footer, logo and theme work on every page, in both modes. */
for (const path of PAGES) {
  test.describe(`page ${path}`, () => {
    test('logo, contact, theme, mode banner and accessibility', async ({
      page,
      appMode,
      theme,
      device,
      consoleErrors,
    }) => {
      const res = await page.goto(path);
      expect(res?.status()).toBe(path === '/no-such-page' ? 404 : 200);

      // Logo in the header, loaded from the supplied file.
      const logo = page.getByTestId('header-logo').getByRole('img', { name: 'ScarRide logo' });
      await expect(logo).toBeVisible();
      await expect(logo).toHaveAttribute('src', '/brand/logo.svg');
      expect(
        await logo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0),
      ).toBe(true);

      // Theme applied as stored.
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

      // Demo banner only in Demo mode.
      if (appMode === 'demo') await expect(page.getByTestId('demo-banner')).toBeVisible();
      else await expect(page.getByTestId('demo-banner')).toHaveCount(0);

      // Contact details on every page: footer on desktop, contact bar + sheet on phones.
      if (device === 'desktop') {
        const footer = page.getByTestId('site-footer');
        await footer.scrollIntoViewIfNeeded();
        await expect(footer).toBeVisible();
        await expect(footer.getByTestId('contact-phone')).toHaveAttribute(
          'href',
          'tel:+917305593931',
        );
        await expect(footer.getByTestId('contact-email')).toHaveAttribute(
          'href',
          'mailto:bhardwajtusharbworks@gmail.com',
        );
        await expect(footer.getByRole('link', { name: 'Limits & Disclaimers' })).toBeVisible();
        await expect(page.getByTestId('contact-bar')).toBeHidden();
      } else {
        await expect(page.getByTestId('site-footer')).toBeHidden();
        const bar = page.getByTestId('contact-bar');
        await expect(bar).toBeInViewport();
        await bar.click();
        const sheet = page.getByTestId('contact-sheet');
        await expect(sheet.getByTestId('contact-phone')).toHaveAttribute(
          'href',
          'tel:+917305593931',
        );
        await expect(sheet.getByTestId('contact-email')).toHaveAttribute(
          'href',
          'mailto:bhardwajtusharbworks@gmail.com',
        );
        await expect(sheet.getByRole('link', { name: 'Limits & Disclaimers' })).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(sheet).toBeHidden();
      }

      await expectNoA11yViolations(page);
      expect(consoleErrors).toEqual([]);
    });
  });
}

test('no simulated figure is ever shown in Live mode', async ({ page, appMode }) => {
  test.skip(appMode !== 'live');
  for (const path of PAGES) {
    await page.goto(path);
    await expect(page.locator('[data-testid="figure"][data-provenance="demo"]')).toHaveCount(0);
  }
});
