import { expect, expectNoA11yViolations, PAGES, planTransit, test } from './fixtures';

const REAL_PAGES = PAGES.filter((p) => p !== '/no-such-page');

test.describe('security policy', () => {
  test('only our own scripts run, with a new nonce for every page', async ({
    page,
    request,
    consoleErrors,
    appMode,
  }) => {
    const nonces = new Set<string>();
    for (let i = 0; i < 2; i++) {
      const csp = (await request.get('/')).headers()['content-security-policy'] ?? '';
      expect(csp).toContain("object-src 'none'");
      expect(csp).not.toContain('unsafe-eval');
      expect(/script-src[^;]*/.exec(csp)?.[0]).not.toContain('unsafe-inline');
      nonces.add(/'nonce-([^']+)'/.exec(csp)?.[1] ?? '');
    }
    expect(nonces.size).toBe(2);

    await page.goto('/');
    if (appMode === 'demo') await page.getByTestId('show-map').click();
    await expect(page.getByTestId('map')).toHaveAttribute('data-map-state', 'ready', {
      timeout: 30_000,
    });
    // The app itself breaks no rule. Then a planted script must not run.
    expect(consoleErrors).toEqual([]);
    const ran = await page.evaluate(() => {
      const el = document.createElement('div');
      el.innerHTML = '<img src="/nothing.png" onerror="window.planted = 1">';
      document.body.append(el);
      return new Promise<boolean>((done) => {
        setTimeout(() => done('planted' in window), 500);
      });
    });
    expect(ran).toBe(false);
  });

  test('pages can’t be framed, and say nothing about the server', async ({ request }) => {
    const headers = (await request.get('/help')).headers();
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['cross-origin-opener-policy']).toBe('same-origin');
    expect(headers).not.toHaveProperty('x-powered-by');
  });
});

test.describe('search engines', () => {
  test('are kept away from test and Demo servers', async ({ page, request }) => {
    expect(await (await request.get('/robots.txt')).text()).toContain('Disallow: /');
    await page.goto('/');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  });

  test('every address in the sitemap opens', async ({ request, device }) => {
    test.skip(device === 'phone', 'the same list on every device');
    test.slow();
    const xml = await (await request.get('/sitemap.xml')).text();
    const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1] ?? '').pathname);
    expect(urls).toContain('/cities/greater-noida');
    expect(urls).toContain('/cities/hyderabad/miyapur-to-ameerpet');
    expect(urls.some((u) => u.includes('ncr'))).toBe(false);
    for (const u of urls) expect((await request.get(u)).status(), u).toBe(200);
  });
});

test('a city page says what there is and what is missing', async ({ page, appMode }) => {
  await page.goto('/cities/delhi');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Getting around Delhi');
  await expect(page.getByTestId('city-fares')).toContainText('₹30');
  await expectNoA11yViolations(page);
  await page.goto('/cities/bengaluru');
  await expect(page.locator('main')).toContainText(
    appMode === 'live' ? 'no official timetable for Bengaluru' : 'simulated network',
  );
  expect((await page.goto('/cities/delhi-ncr'))?.status()).toBe(404);
});

test('a route page has real times and opens the planner', async ({ page, appMode }) => {
  await page.goto('/cities/hyderabad/miyapur-to-ameerpet');
  const first = page.getByTestId('route-options').getByRole('listitem').first();
  await expect(first).toContainText('min');
  await expect(first).toContainText('₹');
  await expect(page.getByTestId('source-chip').first()).toHaveAttribute(
    'data-provenance',
    appMode === 'live' ? 'official' : 'demo',
  );
  await expect(page.getByTestId('route-source')).toContainText(
    appMode === 'live' ? 'Hyderabad Metro Rail' : 'Simulated',
  );
  await expectNoA11yViolations(page);
  await page.getByTestId('kit-plan-miyapur-to-ameerpet').click();
  await expect(page.getByTestId('to-input')).toHaveValue('Ameerpet');
});

test('help shows what a fault report would hold, and sends nothing', async ({ page }) => {
  await page.goto('/help');
  await expect(page.getByTestId('support-info')).toContainText('Screen');
  await expect(page.getByTestId('support-info')).toContainText('Nothing is sent');
});

test('one button in Settings removes everything the site has kept', async ({ page }) => {
  await page.goto('/kits');
  await page.getByLabel('Government photo ID').first().check();
  await page.goto('/safety');
  await page.evaluate(async () => {
    sessionStorage.setItem('sr-voice-ok', '1');
    await new Promise<void>((done) => {
      const req = indexedDB.open('sr-trips', 1);
      req.onsuccess = () => {
        req.result.close();
        done();
      };
    });
    await (await caches.open('sr-packs-pages')).put('/x', new Response('kept'));
  });
  await page.goto('/settings');
  page.once('dialog', (d) => void d.accept());
  await page.getByTestId('delete-my-data').click();
  await page.waitForURL('/');
  const left = await page.evaluate(async () => ({
    kits: localStorage.getItem('sr-kits'),
    voice: sessionStorage.getItem('sr-voice-ok'),
    packs: (await caches.keys()).filter((k) => k.startsWith('sr-packs-')),
  }));
  expect(left).toMatchObject({ kits: null, voice: null, packs: [] });
});

test.describe('accessibility beyond the scanner', () => {
  test('text at 400 %: no page scrolls sideways at 320 px', async ({ page, device }) => {
    test.skip(device === 'phone', 'one width, so once per theme is enough');
    test.slow();
    await page.setViewportSize({ width: 320, height: 640 });
    const wide: string[] = [];
    for (const path of REAL_PAGES) {
      await page.goto(path);
      const over = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      if (over > 1) wide.push(`${path}: ${over} px`);
    }
    expect(wide).toEqual([]);
  });

  test('every page has one title, one main heading and no skipped level', async ({ page }) => {
    test.slow();
    const faults: string[] = [];
    const titles = new Set<string>();
    for (const path of REAL_PAGES) {
      await page.goto(path);
      // Under load the title may come a moment after the page.
      if (path !== '/') await expect(page).not.toHaveTitle('ScarRide - Lessgooo!');
      titles.add(await page.title());
      const levels = await page
        .locator('main :is(h1,h2,h3,h4):visible')
        .evaluateAll((els) => els.map((e) => Number(e.tagName[1])));
      if (levels.filter((l) => l === 1).length !== 1) faults.push(`${path}: main heading`);
      if (levels.some((l, i) => i > 0 && l > (levels[i - 1] ?? 1) + 1))
        faults.push(`${path}: ${levels.join('')}`);
    }
    expect(faults).toEqual([]);
    expect(titles.size).toBe(REAL_PAGES.length);
  });

  test('wider letter and line spacing cuts off nothing on the planner', async ({ page }) => {
    await page.goto('/');
    await page.addStyleTag({
      content:
        '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; }',
    });
    const cut = await page
      .locator('main :is(button,label,legend):visible')
      .evaluateAll((els) =>
        els
          .filter(
            (e) => e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflow !== 'visible',
          )
          .map((e) => e.textContent),
      );
    expect(cut).toEqual([]);
  });

  test('the planner works by keyboard alone, and shows where the focus is', async ({
    page,
    device,
    appMode,
  }) => {
    test.skip(device === 'phone' || appMode !== 'demo', 'keyboards: desktop, once per theme');
    await page.goto('/');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
    await page.keyboard.press('Enter');
    await page.getByTestId('from-input').focus();
    for (const place of ['Karol Bagh', 'India Gate']) {
      await page.keyboard.type(place);
      await expect(page.getByTestId('place-option').first()).toBeVisible({ timeout: 15_000 });
      // The stand-in search gives three places: take another one for the destination.
      await page.keyboard.press('ArrowDown');
      if (place === 'India Gate') {
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('ArrowDown');
      }
      await page.keyboard.press('Enter');
      if (place === 'Karol Bagh')
        for (let i = 0; i < 8; i++) {
          const at = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
          if (at === 'to-input') break;
          await page.keyboard.press('Tab');
        }
    }
    for (let i = 0; i < 40; i++) {
      const at = await page.evaluate(() => {
        const el = document.activeElement;
        const s = el && getComputedStyle(el);
        return {
          id: el?.getAttribute('data-testid'),
          seen: !!s && (s.outlineStyle !== 'none' || s.boxShadow !== 'none'),
          what: el?.outerHTML.slice(0, 120),
        };
      });
      if (at.id !== 'to-input') expect(at.seen, at.what).toBe(true);
      if (at.id === 'find-routes') break;
      await page.keyboard.press('Tab');
    }
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: /\d routes/ })).toBeVisible({
      timeout: 20_000,
    });
  });

  test('nothing moves for people who asked for less motion', async ({ page, appMode }) => {
    test.skip(appMode !== 'demo', 'one mode is enough');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await planTransit(page, 'Karol Bagh', 'India Gate', 2);
    const moving = await page.evaluate(
      () =>
        document.getAnimations().filter((a) => {
          const t = a.effect?.getComputedTiming();
          return a.playState === 'running' && Number(t?.duration ?? 0) > 10;
        }).length,
    );
    expect(moving).toBe(0);
  });
});
