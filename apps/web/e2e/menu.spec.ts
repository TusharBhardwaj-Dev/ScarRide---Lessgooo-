import { expect, menuOrder, openMenu, test } from './fixtures';

test.describe('menu order (brief §4.4)', () => {
  test('visitors: Limits & Disclaimers sits directly above Sign in, at the bottom', async ({
    page,
    device,
  }) => {
    await page.goto('/');
    expect(await menuOrder(page, device)).toEqual([
      'settings',
      'help',
      'partners',
      'limits',
      'signin',
    ]);
  });

  test('signed in: Limits & Disclaimers is second-last, Log out is last, and Log out works', async ({
    page,
    device,
  }) => {
    await page.goto('/sign-in');
    await page.getByTestId('dev-sign-in').click();
    await page.waitForURL('/');
    await expect
      .poll(() => menuOrder(page, device))
      .toEqual(['settings', 'help', 'partners', 'limits', 'logout']);

    const nav = await openMenu(page, device);
    if (device === 'desktop') await expect(nav).toBeVisible();
    await nav.locator('[data-menu-item="logout"]').click();
    if (device === 'phone') await expect(page.getByTestId('account-sheet')).toBeHidden();
    await expect
      .poll(() => menuOrder(page, device))
      .toEqual(['settings', 'help', 'partners', 'limits', 'signin']);
  });

  test('menu links reach their pages', async ({ page, device }) => {
    await page.goto('/');
    const nav = await openMenu(page, device);
    await nav.locator('[data-menu-item="limits"]').click();
    await expect(page).toHaveURL(/\/limits$/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Limits & Disclaimers' }),
    ).toBeVisible();
  });
});
