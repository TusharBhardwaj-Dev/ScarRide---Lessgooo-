import type { Page } from '@playwright/test';
import {
  departTomorrowMorning,
  expect,
  expectNoA11yViolations,
  planTransit,
  test,
} from './fixtures';

/**
 * Cabs, comparison and tickets (Phase 6). Live: only fares a transport authority has notified,
 * as Estimated ranges, and nothing about drivers. Demo: the simulated network, labelled Demo.
 */
const SHOTS = process.env.SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${test.info().project.name}.png` });
};

async function plan(page: Page, mode: 'cab' | 'all', region: string, from: string, to: string) {
  await page.goto('/');
  if (region) await page.getByTestId('region-select').selectOption(region);
  await page.getByTestId(`mode-${mode}`).click();
  for (const [id, text, nth] of [
    ['from-input', from, 0],
    ['to-input', to, test.info().project.name.startsWith('demo') ? 2 : 0],
  ] as const) {
    await page.getByTestId(id).fill(text);
    await page.getByTestId('place-option').nth(nth).click({ timeout: 15_000 });
  }
  await departTomorrowMorning(page);
  await page.getByTestId('find-routes').click();
}

test.describe('auto, taxi and cab', () => {
  test('every price says what it is', async ({ page, appMode }) => {
    await plan(page, 'cab', appMode === 'live' ? 'in-dl-delhi' : '', 'Karol Bagh', 'India Gate');
    const results = page.getByTestId('cab-results');
    const cards = results.getByTestId('cab-card');
    await expect(cards.first()).toBeVisible({ timeout: 30_000 });
    const provenance = await cards.evaluateAll((all) =>
      all.map((c) => c.getAttribute('data-provenance')),
    );
    if (appMode === 'live') {
      expect(new Set(provenance)).toEqual(new Set(['estimated']));
      await expect(results.getByTestId('buy-ticket')).toHaveCount(0);
      await expect(results.getByTestId('cab-surge')).toHaveCount(0);
      await expect(cards.first()).toContainText('availability: not available');
      await cards.first().getByText('How this is worked out').click();
      await expect(cards.first().locator('a[href^="https://"]').first()).toBeVisible();
      // No Uber client id is set in tests, so there is no link into the app.
      await expect(page.getByTestId('open-uber')).toHaveCount(0);
    } else {
      expect(provenance).toContain('demo');
      await page.getByTestId('cab-sort-soonest').click();
      await expect(cards.first().getByTestId('cab-fare')).toBeVisible();
    }
    for (const c of await cards.all())
      await expect(c.getByTestId('source-chip').first()).toBeVisible();
    // Scroll the list into view only for the picture.
    await results.scrollIntoViewIfNeeded();
    await shot(page, 'cabs');
    await expectNoA11yViolations(page);
  });

  test('a city without a notified fare says so', async ({ page, appMode }) => {
    test.skip(appMode === 'demo', 'Demo always has the simulated network');
    await plan(page, 'cab', 'in-up-noida', 'Sector 18', 'Sector 62');
    await expect(page.getByTestId('no-cab-fares')).toContainText('Noida', { timeout: 30_000 });
    await expect(page.getByTestId('cab-card')).toHaveCount(0);
  });
});

test.describe('compare every way to go', () => {
  test('ranks what has a price and opens the details', async ({ page, appMode }) => {
    await plan(
      page,
      'all',
      appMode === 'live' ? 'in-tg-hyderabad' : '',
      appMode === 'live' ? 'Ameerpet' : 'Karol Bagh',
      appMode === 'live' ? 'Miyapur' : 'India Gate',
    );
    const list = page.getByTestId('compare-results');
    const ways = list.getByTestId('way');
    await expect(ways.first()).toBeVisible({ timeout: 45_000 });
    const kinds = await ways.evaluateAll((all) => all.map((w) => w.getAttribute('data-way')));
    expect(kinds).toEqual(expect.arrayContaining(['car', 'cab', 'transit']));
    // The own car has no price until the rider gives a cost per km, so it is never "best".
    await expect(list.locator('[data-way="car"]')).toHaveAttribute('data-rank', '');
    await expect(list.getByTestId('way-best')).toHaveCount(1);
    if (appMode === 'live') await expect(list.locator('[data-provenance="demo"]')).toHaveCount(0);

    await page.getByTestId('compare-sort-cheapest').click();
    const fares = await list.getByTestId('way-fare').allTextContents();
    const mid = fares.flatMap((f) => {
      const n = [...f.matchAll(/₹([\d,]+)/g)].map((m) => Number((m[1] ?? '').replace(/,/g, '')));
      return n.length ? [((n[0] ?? 0) + (n.at(-1) ?? 0)) / 2] : [];
    });
    expect(mid).toEqual([...mid].sort((a, b) => a - b));
    await shot(page, 'compare');
    await expectNoA11yViolations(page);

    await list.locator('[data-way="transit"]').first().click();
    await expect(page.getByTestId('transit-results')).toBeVisible();
    await expect(page.getByTestId('cab-results')).toHaveCount(0);
    await list.locator('[data-way="cab"]').first().click();
    await expect(page.getByTestId('cab-results')).toBeVisible();
    await expect(page.getByTestId('transit-results')).toHaveCount(0);
    await list.locator('[data-way="car"]').click();
    await expect(page.getByTestId('route-card').first()).toBeVisible();
  });
});

test.describe('tickets', () => {
  test('Live sells nothing and says where to buy', async ({ page, appMode }) => {
    test.skip(appMode === 'demo', 'Live only');
    await page.goto('/tickets');
    await expect(page.getByTestId('where-to-buy').first()).toContainText('Hyderabad');
    await expect(page.getByTestId('my-tickets')).toHaveCount(0);
    await expect(page.getByTestId('no-tickets')).toHaveCount(0);
  });

  test('Demo: buy a metro ticket, keep it, cancel it', async ({ page, appMode }) => {
    test.skip(appMode === 'live', 'Demo only');
    await page.goto('/');
    await planTransit(page, 'Karol Bagh', 'Connaught Place', 2);
    await page.getByTestId('buy-ticket').first().click();
    const checkout = page.getByTestId('checkout');
    await checkout.getByTestId('ticket-count').selectOption('2');
    await expect(checkout.getByTestId('offer')).toBeVisible();
    await expect(checkout.locator('[data-provenance="demo"]').first()).toBeVisible();
    await expectNoA11yViolations(page);
    await checkout.getByTestId('pay').click();
    const ticket = checkout.getByTestId('ticket');
    await expect(ticket.getByTestId('ticket-note')).toHaveText('DEMO TICKET, NOT VALID FOR TRAVEL');
    await expect(ticket.getByTestId('qr-code')).toBeVisible();
    await expect(ticket).toContainText('2 tickets');
    await shot(page, 'ticket');
    await expectNoA11yViolations(page);

    await page.goto('/tickets');
    const kept = page.getByTestId('my-tickets').getByTestId('ticket');
    await expect(kept).toHaveAttribute('data-status', 'active');
    await kept.getByTestId('cancel-ticket').click();
    await expect(kept).toHaveAttribute('data-status', 'cancelled');
    await expect(kept.getByTestId('qr-code')).toHaveCount(0);
    await kept.getByTestId('delete-ticket').click();
    await expect(page.getByTestId('no-tickets')).toBeVisible();
  });

  test('Demo: book a ride', async ({ page, appMode }) => {
    test.skip(appMode === 'live', 'Demo only');
    await plan(page, 'cab', '', 'Karol Bagh', 'India Gate');
    await page.getByTestId('cab-card').getByTestId('buy-ticket').first().click({ timeout: 30_000 });
    await page.getByTestId('checkout').getByTestId('pay').click();
    await expect(page.getByTestId('ticket')).toContainText('NOT VALID FOR TRAVEL');
  });
});
