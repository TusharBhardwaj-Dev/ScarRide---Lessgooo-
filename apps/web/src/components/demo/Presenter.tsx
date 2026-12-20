'use client';

import { ChevronRight, Presentation } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { replayNow, setReplay, useReplay } from '@/lib/demo/replay';
import { MAP_CHOICES, readMapChoice, saveMapChoice } from '@/lib/demo/map-choice';
import { demoScenarios, resetDemoServer, type DemoScenario } from '@/lib/trip/api';
import { LanguageToggle } from '../LanguageToggle';
import { Sheet } from '../Sheet';
import { ThemeToggle } from '../ThemeToggle';
import { useClock } from '../trip/TransitResults';

const button =
  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-line px-3 text-sm font-medium hover:bg-surface-2 disabled:opacity-60';

/** The page loads again after every choice, so there is nothing to listen to. */
const noChange = () => () => undefined;

/** Everything the demo may have kept in this browser. */
const DATABASES = ['sr-tickets', 'sr-reminders', 'sr-trips', 'sr-rides', 'sr-contacts'];
const SETTINGS = ['sr-org', 'sr-kits', 'sr-trip-prefs'];

/** Demo mode only: runs the scripted scenarios and resets the demo (brief §9.1). */
export function Presenter({ apiUrl }: { apiUrl: string }) {
  const t = useTranslations('presenter');
  const common = useTranslations('common');
  const lang = useLocale() === 'hi' ? 'hi' : 'en';
  const clock = useClock();
  const replay = useReplay();
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<DemoScenario[]>([]);
  const [problem, setProblem] = useState(false);
  const map = useSyncExternalStore(noChange, readMapChoice, () => 'auto' as const);

  useEffect(() => {
    if ((!open && !replay) || list.length) return;
    demoScenarios(apiUrl).then(setList, () => setProblem(true));
  }, [open, replay, list.length, apiUrl]);

  const running = list.find((s) => s.id === replay?.scenario);
  const next = replay && running?.changes.find((m) => m > replay.minute);
  const go = useCallback(
    (minute: number) => replay && setReplay({ ...replay, minute: Math.min(minute, 1440) }),
    [replay],
  );

  async function reset() {
    setReplay(null);
    sessionStorage.clear();
    for (const key of SETTINGS) localStorage.removeItem(key);
    await resetDemoServer(apiUrl).catch(() => undefined);
    for (const name of DATABASES) indexedDB.deleteDatabase(name);
    location.assign('/');
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 pb-2 text-sm">
        {replay && running && (
          <>
            <span data-testid="replay-now">
              {running.title[lang]}, {clock(new Date(replayNow(replay)).toISOString())}
            </span>
            {next != null && (
              <button
                type="button"
                onClick={() => go(next)}
                className="inline-flex min-h-8 items-center gap-1 rounded-md border border-current px-2 font-semibold"
                data-testid="replay-next"
              >
                {t('next')}
                <ChevronRight aria-hidden size={15} />
              </button>
            )}
          </>
        )}
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex min-h-8 items-center gap-1 rounded-md px-2 font-medium underline"
          data-testid="open-presenter"
        >
          <Presentation aria-hidden size={15} />
          {t('open')}
        </button>
      </div>
      <Sheet
        open={open}
        onOpenChange={setOpen}
        title={t('title')}
        closeLabel={common('close')}
        testId="presenter"
      >
        <div className="mx-auto max-w-2xl space-y-5 text-sm">
          <p>{t('intro')}</p>
          {problem && <p className="text-danger">{t('failed')}</p>}
          <section className="space-y-2">
            <h3 className="text-base font-semibold">{t('scenarios')}</h3>
            <ul className="space-y-2">
              {list.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    aria-pressed={replay?.scenario === s.id}
                    onClick={() => setReplay({ scenario: s.id, minute: 0, startAt: s.startAt })}
                    className={`w-full rounded-md border p-3 text-left hover:bg-surface-2 ${replay?.scenario === s.id ? 'border-link ring-2 ring-link' : 'border-line'}`}
                    data-testid={`scenario-${s.id}`}
                  >
                    <span className="font-semibold">{s.title[lang]}</span>, {s.startAt}
                    <span className="block text-ink-muted">{s.about[lang]}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
          {replay && running && (
            <section className="space-y-2">
              <h3 className="text-base font-semibold">{t('time')}</h3>
              <p data-testid="replay-minute">
                {t('minute', { n: replay.minute })}{' '}
                {clock(new Date(replayNow(replay)).toISOString())}
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={button} onClick={() => go(0)}>
                  {t('start')}
                </button>
                <button type="button" className={button} onClick={() => go(replay.minute + 5)}>
                  {t('plusFive')}
                </button>
                <button
                  type="button"
                  className={button}
                  disabled={next == null}
                  onClick={() => next != null && go(next)}
                >
                  {t('next')}
                </button>
                <button
                  type="button"
                  className={button}
                  onClick={() => setReplay(null)}
                  data-testid="replay-stop"
                >
                  {t('stop')}
                </button>
              </div>
            </section>
          )}
          <section className="space-y-2">
            <h3 className="text-base font-semibold">{t('look')}</h3>
            <div className="flex gap-2">
              <LanguageToggle />
              <ThemeToggle />
            </div>
          </section>
          <section className="space-y-2">
            <h3 className="text-base font-semibold">{t('map')}</h3>
            <div className="flex flex-wrap gap-2">
              {MAP_CHOICES.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={map === c}
                  onClick={() => {
                    saveMapChoice(c);
                    location.assign('/');
                  }}
                  className={`${button} ${map === c ? 'border-link ring-2 ring-link' : ''}`}
                  data-testid={`map-choice-${c}`}
                >
                  {t(`mapChoice.${c}`)}
                </button>
              ))}
            </div>
            <p className="text-ink-muted">{t('mapNote')}</p>
          </section>
          <section className="flex flex-wrap gap-2">
            <Link href="/demo" className={button} onClick={() => setOpen(false)}>
              {t('journeys')}
            </Link>
            <button
              type="button"
              className={button}
              onClick={() => void reset()}
              data-testid="demo-reset"
            >
              {t('reset')}
            </button>
          </section>
          <p className="text-ink-muted">{t('resetNote')}</p>
        </div>
      </Sheet>
    </>
  );
}
