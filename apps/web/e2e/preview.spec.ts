import type { Page } from '@playwright/test';
import { expect, expectNoA11yViolations, planTransit, test } from './fixtures';

/** Phase 5 slice 5: "Play trip" moves a marker along the trip, and says it is a preview. */

const HYD = ['Begumpet railway station', 'Nampally railway station'] as const;

async function openHyderabad(page: Page) {
  await page.goto('/');
  await page.getByTestId('region-select').selectOption('in-tg-hyderabad');
  await planTransit(page, ...HYD);
  const card = page
    .getByTestId('transit-card')
    .filter({ hasText: '1 change' })
    .filter({ hasText: 'Blue Line' })
    .first();
  await card.getByTestId('play-trip').click();
  return card;
}
const markerAt = (page: Page) =>
  page.getByTestId('preview-marker').evaluate((el) => {
    const b = el.getBoundingClientRect();
    return [Math.round(b.x), Math.round(b.y)];
  });

test.describe('trip preview', () => {
  test.setTimeout(90_000);

  test('plays a trip with a change to its end, then closes', async ({ page, appMode }, info) => {
    test.skip(appMode !== 'live', 'real lines exist only in Live');
    const card = await openHyderabad(page);
    const player = page.getByTestId('trip-preview');
    const caption = page.getByTestId('preview-caption');
    await expect(player).toHaveAttribute('data-state', 'playing');
    await expect(player).toContainText("This is a preview. The marker isn't you or your train");
    await expect(page.getByTestId('map')).toBeInViewport();
    await expect(page.getByTestId('preview-toggle')).toBeInViewport();

    await expect(player).toHaveAttribute('data-scene', 'ride', { timeout: 15_000 });
    const before = await markerAt(page);
    await expect.poll(() => markerAt(page)).not.toEqual(before);

    // Pause holds the marker still.
    await page.getByTestId('preview-toggle').click();
    await expect(player).toHaveAttribute('data-state', 'paused');
    const held = await markerAt(page);
    await page.waitForTimeout(600);
    expect(await markerAt(page)).toEqual(held);
    if (process.env.SHOTS)
      await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-play.png` });
    await expectNoA11yViolations(page);

    // Step through from the start, wherever a busy computer let it pause.
    const back = page.getByTestId('preview-previous');
    while (await back.isEnabled()) await back.click();
    await expect(caption).toContainText('Leave at');
    while (!(await caption.innerText()).includes('Ride Blue Line to Ameerpet'))
      await page.getByTestId('preview-next').click();
    await page.getByTestId('preview-next').click();
    await expect(caption).toContainText('Change to Red Line at Ameerpet');
    await expect(caption).toContainText('Towards L. B. Nagar · Platform 1');
    await expect(caption).toContainText('Scheduled');
    await page.getByTestId('preview-next').click();
    await expect(caption).toContainText('Ride Red Line to Nampally');
    await expect(caption).toContainText('Ride 6 stops');

    await page.getByTestId('preview-toggle').click();
    await expect(player).toHaveAttribute('data-state', 'ended', { timeout: 20_000 });
    await expect(caption).toContainText('Arrive at');
    await page.getByTestId('preview-toggle').click();
    await expect(caption).toContainText('Leave at');
    await expect(player).toHaveAttribute('data-state', 'playing');

    await page.getByTestId('close-preview').click();
    await expect(player).toHaveCount(0);
    await expect(page.getByTestId('preview-marker')).toHaveCount(0);
    await expect(card.getByTestId('play-trip')).toBeFocused();
  });

  test('never moves by itself with reduced motion on', async ({ page, appMode }) => {
    test.skip(appMode !== 'live', 'real lines exist only in Live');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openHyderabad(page);
    const player = page.getByTestId('trip-preview');
    await expect(player).toHaveAttribute('data-state', 'paused');
    await expect(page.getByTestId('preview-toggle')).toHaveCount(0);
    await expect(page.getByTestId('preview-note')).toContainText('one part at a time');
    const start = await markerAt(page);
    await page.waitForTimeout(2500);
    expect(await markerAt(page)).toEqual(start);
    await expect(player).toHaveAttribute('data-scene', 'start');
    while (await page.getByTestId('preview-next').isEnabled())
      await page.getByTestId('preview-next').click();
    await expect(page.getByTestId('preview-caption')).toContainText('Arrive at');
    expect(await markerAt(page)).not.toEqual(start);
    await expectNoA11yViolations(page);
  });

  test('showing another trip on the map ends the preview', async ({ page, appMode }) => {
    test.skip(appMode !== 'live', 'real lines exist only in Live');
    await openHyderabad(page);
    await page
      .locator('[data-testid="transit-card"][data-selected="false"]')
      .first()
      .getByTestId('select-itinerary')
      .click();
    await expect(page.getByTestId('trip-preview')).toHaveCount(0);
    await expect(page.getByTestId('preview-marker')).toHaveCount(0);
  });

  test('Hindi', async ({ page, appMode }, info) => {
    test.skip(appMode !== 'live', 'real lines exist only in Live');
    await page.goto('/');
    await page.getByRole('button', { name: /View in Hindi/ }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'hi');
    await page.getByTestId('region-select').selectOption('in-tg-hyderabad');
    await planTransit(page, ...HYD);
    await page.getByTestId('play-trip').first().click();
    await expect(page.getByTestId('preview-note')).toContainText('यह सिर्फ़ झलक है');
    if (process.env.SHOTS)
      await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-play-hi.png` });
  });

  test('Demo: every time in the preview is labelled Demo', async ({ page, appMode }, info) => {
    test.skip(appMode !== 'demo', 'demo network');
    await page.goto('/');
    await planTransit(page, 'Karol Bagh', 'Connaught Place', 2);
    await page.getByTestId('play-trip').first().click();
    await page.getByTestId('preview-toggle').click();
    await expect(page.getByTestId('map').getByTestId('preview-marker')).toBeVisible();
    const start = await markerAt(page);
    const chip = page.getByTestId('trip-preview').getByTestId('source-chip');
    const next = page.getByTestId('preview-next');
    for (;;) {
      await expect(chip).toHaveAttribute('data-provenance', 'demo');
      if (!(await next.isEnabled())) break;
      await next.click();
    }
    expect(await markerAt(page)).not.toEqual(start);
    if (process.env.SHOTS)
      await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-play.png` });
  });
});
