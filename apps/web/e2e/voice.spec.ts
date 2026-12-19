import type { Page } from '@playwright/test';
import { expect, expectNoA11yViolations, planTransit, test } from './fixtures';

/**
 * Phase 5 slice 8: steps read aloud and voice search (R15). Test browsers have no voices and no
 * microphone, so a stand-in records what would be spoken and plays what would be heard.
 */

type Said = { text: string; voice: string; lang: string };
type Stub = Window & { said: Said[]; finish: () => void; hold: boolean };

const LOCAL_EN = { name: 'Phone English', lang: 'en_IN', localService: true, default: true };
const REMOTE_HI = { name: 'Server Hindi', lang: 'hi-IN', localService: false, default: false };
const LOCAL_HI = { name: 'Phone Hindi', lang: 'hi-IN', localService: true, default: false };

const voices = (page: Page, list: object[]) =>
  page.addInitScript((all) => {
    const w = window as unknown as Stub;
    w.said = [];
    let current: SpeechSynthesisUtterance | null = null;
    w.finish = () => {
      const u = current;
      current = null;
      u?.onend?.(new Event('end') as SpeechSynthesisEvent);
    };
    class Utterance {
      voice: SpeechSynthesisVoice | null = null;
      lang = '';
      onstart: (() => void) | null = null;
      constructor(public text: string) {}
    }
    const synth = Object.assign(new EventTarget(), {
      getVoices: () => all,
      cancel: () => (current = null),
      speak: (u: SpeechSynthesisUtterance) => {
        current = u;
        w.said.push({ text: u.text, voice: u.voice?.name ?? '', lang: u.lang });
        u.onstart?.(new Event('start') as SpeechSynthesisEvent);
      },
    });
    Object.defineProperty(window, 'speechSynthesis', { value: synth });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: Utterance });
  }, list);
const said = (page: Page) => page.evaluate(() => (window as unknown as Stub).said);
const finish = (page: Page) => page.evaluate(() => (window as unknown as Stub).finish());

async function openGuide(page: Page, appMode: string) {
  await page.goto('/');
  if (appMode === 'live') {
    await page.getByTestId('region-select').selectOption('in-tg-hyderabad');
    await planTransit(page, 'Begumpet railway station', 'Nampally railway station');
  } else await planTransit(page, 'Karol Bagh', 'Connaught Place', 2);
  await page.getByTestId('open-guide').first().click();
  return page.getByTestId('guide-dialog');
}

test.describe('steps read aloud', () => {
  test('one after another, with the step being read marked', async ({ page, appMode }, info) => {
    await voices(page, [REMOTE_HI, LOCAL_EN]);
    const guide = await openGuide(page, appMode);
    const steps = guide.getByTestId('guide-steps').locator('> li');
    await guide.getByTestId('read-all').click();
    await expect(steps.nth(0)).toHaveAttribute('data-reading', 'true');
    const [first] = await said(page);
    expect(first?.voice).toBe('Phone English');
    expect(first?.text).toMatch(/Leave at \d/);
    // A made-up trip is called that out loud as well.
    expect(first?.text.startsWith('Demo trip. This is not a real service.')).toBe(
      appMode === 'demo',
    );
    expect(first?.text).not.toMatch(/\d (m|km|min)\b/);
    await expectNoA11yViolations(page);
    if (process.env.SHOTS)
      await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-reading.png` });

    await finish(page);
    await expect(steps.nth(1)).toHaveAttribute('data-reading', 'true');
    await expect(steps.nth(0)).not.toHaveAttribute('data-reading', 'true');
    const count = await steps.count();
    for (let i = 1; i < count; i++) await finish(page);
    await expect(guide.locator('[data-reading]')).toHaveCount(0);
    expect(await said(page)).toHaveLength(count);

    // One step alone, and stopping in the middle.
    await guide.locator('[data-step="platform"]').getByTestId('read-step').click();
    expect((await said(page)).at(-1)?.text).toMatch(/Go to platform \d\. Take the/);
    await guide.getByTestId('read-all').click();
    await finish(page);
    await expect(guide.locator('[data-reading]')).toHaveCount(0);
    expect(await said(page)).toHaveLength(count + 1);
  });

  test('never by a voice that sends the trip to a server', async ({ page, appMode, theme }) => {
    test.skip(appMode !== 'live' || theme === 'dark', 'once per device');
    await voices(page, [REMOTE_HI, LOCAL_EN]);
    await page.goto('/');
    await page.getByRole('button', { name: /View in Hindi/ }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'hi');
    const guide = await openGuide(page, appMode);
    await expect(guide.getByTestId('read-aloud')).toHaveAttribute('data-voice', 'no-voice');
    await expect(guide.getByTestId('read-aloud')).toContainText('हिन्दी आवाज़ नहीं है');
    await expect(guide.getByTestId('read-step')).toHaveCount(0);
  });

  test('in Hindi where the phone has a Hindi voice', async ({ page, appMode, theme }, info) => {
    test.skip(appMode !== 'live' || theme === 'dark', 'once per device');
    await voices(page, [LOCAL_EN, LOCAL_HI]);
    await page.goto('/');
    await page.getByRole('button', { name: /View in Hindi/ }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'hi');
    const guide = await openGuide(page, appMode);
    await guide.locator('[data-step="ticket"]').getByTestId('read-step').click();
    const last = (await said(page)).at(-1);
    expect(last).toMatchObject({ voice: 'Phone Hindi', lang: 'hi-IN' });
    expect(last?.text).toMatch(/किराया \d+ रुपये है।/);
    if (process.env.SHOTS)
      await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-reading-hi.png` });
  });
});

/** Hears `text`, or fails with `error`. `onPhone` is what the browser says it can do itself. */
const hears = (
  page: Page,
  o: { text?: string; error?: string; onPhone?: boolean; silent?: boolean },
) =>
  page.addInitScript((opt) => {
    const w = window as unknown as Record<string, unknown> & { heardBy: object[] };
    w.heardBy = [];
    // Only Chrome and Edge are asked what they can do: plain Chromium crashes on the question.
    Object.defineProperty(navigator, 'userAgentData', {
      value: { brands: [{ brand: opt.onPhone ? 'Google Chrome' : 'Chromium' }] },
    });
    class Recognition {
      static available = async () => {
        if (!opt.onPhone) throw new Error('this browser must not be asked');
        return 'available';
      };
      lang = '';
      processLocally = false;
      onresult: ((e: object) => void) | null = null;
      onerror: ((e: object) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        w.heardBy.push({ lang: this.lang, onPhone: this.processLocally });
        if (opt.silent) return;
        setTimeout(() => {
          if (opt.text)
            this.onresult?.({
              results: [Object.assign([{ transcript: opt.text }], { isFinal: true })],
            });
          if (opt.error) this.onerror?.({ error: opt.error });
          this.onend?.();
        }, 400);
      }
      abort() {}
    }
    w.SpeechRecognition = Recognition;
    w.webkitSpeechRecognition = undefined;
  }, o);
const heardBy = (page: Page) =>
  page.evaluate(() => (window as unknown as { heardBy: object[] }).heardBy);

test.describe('voice search', () => {
  test('asks before the browser may send a recording, then finds the place', async ({
    page,
  }, info) => {
    await hears(page, { text: 'Connaught Place.' });
    await page.goto('/');
    await page.getByTestId('from-input-voice').click();
    const ask = page.getByTestId('voice-ask');
    await expect(ask).toContainText('may send the recording to its own maker');
    expect(await heardBy(page)).toEqual([]);
    await expectNoA11yViolations(page);
    if (process.env.SHOTS)
      await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-voice-ask.png` });
    await ask.getByRole('button', { name: 'Not now' }).click();
    await expect(ask).toHaveCount(0);
    expect(await heardBy(page)).toEqual([]);

    await page.getByTestId('from-input-voice').click();
    await page.getByTestId('voice-agree').click();
    await expect(page.getByTestId('voice-status').first()).toContainText('Listening');
    await expect(page.getByTestId('from-input')).toHaveValue('Connaught Place');
    await page.getByTestId('place-option').first().click({ timeout: 15_000 });
    await expect(page.getByTestId('from-input')).not.toHaveValue('');
    expect(await heardBy(page)).toEqual([{ lang: 'en-IN', onPhone: false }]);

    // Asked once; the next field listens straight away.
    await page.getByTestId('to-input-voice').click();
    await expect(page.getByTestId('voice-ask')).toHaveCount(0);
    await expect(page.getByTestId('to-input')).toHaveValue('Connaught Place');
  });

  test('does not ask when the phone does it by itself', async ({ page }) => {
    await hears(page, { text: 'Nehru Place', onPhone: true });
    await page.goto('/');
    await page.waitForTimeout(300);
    await page.getByTestId('to-input-voice').click();
    await expect(page.getByTestId('to-input')).toHaveValue('Nehru Place');
    expect(await heardBy(page)).toEqual([{ lang: 'en-IN', onPhone: true }]);
  });

  test('says what went wrong, and typing still works', async ({ page }) => {
    await hears(page, { error: 'not-allowed', onPhone: true });
    await page.goto('/');
    await page.waitForTimeout(300);
    await page.getByTestId('from-input-voice').click();
    await expect(page.getByTestId('voice-status').first()).toContainText(
      'The microphone is blocked',
    );
    await page.getByTestId('from-input').fill('Nehru');
    await expect(page.getByTestId('place-option').first()).toBeVisible({ timeout: 15_000 });
  });

  test('gives up on a browser that never answers', async ({ page }) => {
    await hears(page, { silent: true, onPhone: true });
    await page.clock.install();
    await page.goto('/');
    await page.clock.runFor(1000);
    await page.getByTestId('from-input-voice').click();
    await expect(page.getByTestId('voice-status').first()).toContainText('Listening');
    await page.clock.runFor(16_000);
    await expect(page.getByTestId('voice-status').first()).toContainText("isn't working");
  });

  test('is not offered by browsers that cannot do it', async ({ page }) => {
    await page.addInitScript(() => {
      Object.assign(window, { SpeechRecognition: undefined, webkitSpeechRecognition: undefined });
    });
    await page.goto('/');
    await expect(page.getByTestId('from-input')).toBeVisible();
    await expect(page.getByTestId('from-input-voice')).toHaveCount(0);
  });

  test('a name in Hindi letters gets a reason, not just "nothing found"', async ({
    page,
    appMode,
  }) => {
    test.skip(appMode !== 'live', 'the open map search');
    await page.goto('/');
    await page.getByTestId('from-input').fill('बेगमपेट');
    await expect(page.getByText('names in English letters only')).toBeVisible({ timeout: 15_000 });
  });
});
