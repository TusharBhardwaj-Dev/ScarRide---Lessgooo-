import { departTomorrowMorning, expect, expectNoA11yViolations, test } from './fixtures';

/** Phase 5 slice 4: a metro trip as plain steps, with a first-timer mode. */

async function plan(page: import('@playwright/test').Page, from: string, to: string, nth = 0) {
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

test.describe('trip guide', () => {
  test.setTimeout(60_000);

  test('Hyderabad: entrance, ticket, platforms, the change and the exit', async ({
    page,
    appMode,
  }, info) => {
    test.skip(appMode !== 'live', 'real stations exist only in Live');
    await page.goto('/');
    await page.getByTestId('region-select').selectOption('in-tg-hyderabad');
    await plan(page, 'Begumpet railway station', 'Nampally railway station');
    const card = page
      .getByTestId('transit-card')
      .filter({ hasText: '1 change' })
      .filter({ hasText: 'Blue Line' })
      .first();
    await card.getByTestId('open-guide').click();
    const guide = page.getByTestId('guide-dialog');
    const steps = guide.getByTestId('guide-steps');
    await expect(steps.locator('[data-step="ticket"]')).toContainText('₹37');
    await expect(steps.locator('[data-step="platform"]')).toContainText(
      'Take the Blue Line train towards Raidurg',
    );
    await expect(steps.locator('[data-step="change"]')).toContainText(
      'Change at Ameerpet: go to platform 1',
    );
    await expect(steps.getByTestId('help-missed').first()).toContainText(
      'Get off at Madhura Nagar, go to platform 2 and take a train towards Nagole.',
    );
    await expect(steps.getByTestId('guide-stops').last()).toContainText('Nampally: get off here');
    await expect(guide.getByText(/step-free/i)).toHaveCount(0);
    await expect(guide).toContainText("can't tell whether a lift is working");
    await expect(guide.getByTestId('guide-sources')).toContainText('Hyderabad Metro Rail Ltd.');
    await expectNoA11yViolations(page);
    if (process.env.SHOTS)
      for (const [i, s] of (await steps.locator('> li').all()).entries()) {
        await s.scrollIntoViewIfNeeded();
        if (i % 2 === 0)
          await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-${i}.png` });
      }

    // Turning first-timer mode off keeps the steps and hides the extras; the choice is kept.
    await guide.getByTestId('first-timer').uncheck();
    await expect(steps.locator('> li').first()).toBeVisible();
    await expect(steps.getByTestId('help-missed').first()).toBeHidden();
    await expectNoA11yViolations(page);

    // The phone's Back button closes the guide and keeps the results.
    await page.goBack();
    await expect(guide).toHaveCount(0);
    await expect(card).toBeVisible();
    await card.getByTestId('open-guide').click();
    await expect(guide.getByTestId('first-timer')).not.toBeChecked();
    await page.keyboard.press('Escape');
    await expect(guide).toHaveCount(0);
  });

  test('reads in Hindi, with station names as the signs write them', async ({
    page,
    appMode,
  }, info) => {
    test.skip(appMode !== 'live', 'real stations exist only in Live');
    await page.goto('/');
    await page.getByRole('button', { name: /View in Hindi/ }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'hi');
    await page.getByTestId('region-select').selectOption('in-tg-hyderabad');
    await plan(page, 'Begumpet railway station', 'Nampally railway station');
    await page.getByTestId('open-guide').first().click();
    const guide = page.getByTestId('guide-dialog');
    await expect(guide.locator('[data-step="platform"]')).toContainText('प्लेटफ़ॉर्म 1 पर जाएँ');
    await expect(guide.locator('[data-step="exit"]')).toContainText('Nampally');
    if (process.env.SHOTS)
      await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-hi.png` });
    await expectNoA11yViolations(page);
  });

  test('Demo: every figure in the guide is labelled Demo', async ({ page, appMode }) => {
    test.skip(appMode !== 'demo', 'demo network');
    await page.goto('/');
    await plan(page, 'Karol Bagh', 'Connaught Place', 2);
    await page.getByTestId('open-guide').first().click();
    const guide = page.getByTestId('guide-dialog');
    const chips = guide.getByTestId('source-chip');
    expect(await chips.count()).toBeGreaterThan(2);
    for (const c of await chips.all()) await expect(c).toHaveAttribute('data-provenance', 'demo');
    await expect(guide.getByTestId('guide-steps')).toContainText('Demo');
    await expect(guide.getByTestId('guide-sources')).toContainText('Not a real service');
    await expectNoA11yViolations(page);
  });

  test('is not offered for buses, which have no platform numbers', async ({ page, appMode }) => {
    test.skip(appMode !== 'live', 'Delhi buses exist only in Live');
    await page.goto('/');
    await plan(page, 'Karol Bagh', 'Connaught Place');
    await expect(page.getByTestId('open-guide')).toHaveCount(0);
  });
});
