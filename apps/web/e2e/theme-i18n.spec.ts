import { expect, test } from './fixtures';

// These tests manage theme storage themselves, so they use a fresh context per test.
test.describe('theme', () => {
  test('defaults to light even when the system prefers dark', async ({ browser, baseURL }) => {
    const ctx = await browser.newContext({ baseURL, colorScheme: 'dark' });
    const page = await ctx.newPage();
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await ctx.close();
  });

  test('header toggle switches to dark and the choice persists', async ({
    browser,
    baseURL,
    device,
  }) => {
    const ctx = await browser.newContext({
      baseURL,
      viewport: device === 'phone' ? { width: 375, height: 812 } : { width: 1440, height: 900 },
    });
    const page = await ctx.newPage();
    await page.goto('/');
    await page.getByTestId('theme-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('button', { name: 'Switch to light theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await ctx.close();
  });

  test('Settings offers Light, Dark and Match system', async ({ browser, baseURL }) => {
    const ctx = await browser.newContext({ baseURL, colorScheme: 'dark' });
    const page = await ctx.newPage();
    await page.goto('/settings');
    await page.getByText('Match system').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByText('Light', { exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await ctx.close();
  });
});

test.describe('language', () => {
  test('switches to Hindi and back', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('language-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'hi');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('कहाँ जाना है?');
    await page.getByTestId('language-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Where to?');
  });

  test('a language tap before the page scripts load still counts', async ({ page }) => {
    // Hold back every script, tap, then let them through.
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    await page.route('**/_next/static/**/*.js*', async (route) => {
      await held;
      await route.continue();
    });
    await page.goto('/', { waitUntil: 'commit' });
    await page.getByTestId('language-toggle').click({ noWaitAfter: true });
    release();
    await expect(page.locator('html')).toHaveAttribute('lang', 'hi', { timeout: 15_000 });
  });
});

test.describe('Limits & Disclaimers page', () => {
  test('shows all ten items, the legend, and highlights Demo only in Demo mode', async ({
    page,
    appMode,
  }) => {
    await page.goto('/limits');
    await expect(page.getByTestId('limits-list').locator('> li')).toHaveCount(10);
    await expect(page.getByTestId('source-legend')).toBeVisible();
    const demoItem = page.locator('#demo');
    if (appMode === 'demo') await expect(demoItem).toHaveAttribute('data-highlighted', 'true');
    else await expect(demoItem).not.toHaveAttribute('data-highlighted', 'true');
  });

  test('Settings shows the data mode honestly', async ({ page, appMode }) => {
    await page.goto('/settings');
    await expect(page.getByTestId('data-mode')).toContainText(
      appMode === 'demo' ? 'Demo.' : 'Live.',
    );
  });
});

test.describe('PWA and share assets', () => {
  test('manifest, icons, favicon, service worker and share image are served', async ({
    request,
  }) => {
    const manifest = await request.get('/manifest.webmanifest');
    expect(manifest.ok()).toBe(true);
    const json = (await manifest.json()) as { name: string; icons: { src: string }[] };
    expect(json.name).toBe('ScarRide - Lessgooo!');
    for (const icon of json.icons) expect((await request.get(icon.src)).ok(), icon.src).toBe(true);
    expect((await request.get('/favicon.ico')).headers()['content-type']).toMatch(/icon/);
    expect((await request.get('/sw.js')).ok()).toBe(true);
    const og = await request.get('/opengraph-image');
    expect(og.ok()).toBe(true);
    expect(og.headers()['content-type']).toBe('image/png');
  });
});
