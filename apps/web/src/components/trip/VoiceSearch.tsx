'use client';

import { Mic, Square } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Voice search with the browser's own speech recognition (Phase 5, R15).
 *
 * Where the browser can do it on the phone, the recording stays there. Elsewhere the browser
 * may send it to its maker, so we say so and ask first. ScarRide only ever gets the text.
 */

/** The parts of the Web Speech API used here; TypeScript has no types for it. */
interface Recognition extends EventTarget {
  lang: string;
  interimResults: boolean;
  processLocally?: boolean;
  onresult:
    | ((e: {
        results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
      }) => void)
    | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  abort(): void;
}
interface RecognitionClass {
  new (): Recognition;
  available?: (o: { langs: string[]; processLocally: boolean }) => Promise<string>;
}

/**
 * Indian English in both languages of the app: the open map's place search only knows names in
 * English letters, so "बेगमपेट" would find nothing and "Begumpet" does.
 */
const LANG = 'en-IN';
/** The answer holds until the browser is closed. */
const AGREED = 'sr-voice-ok';

const recognition = () => {
  const w = window as unknown as Record<string, RecognitionClass | undefined>;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};

/**
 * Asking whether the phone can do it by itself crashes the page in plain Chromium (160, seen
 * 2026-12-19), so only browsers where the question was tried are asked.
 */
const mayAskBrowser = () =>
  (navigator as { userAgentData?: { brands?: { brand: string }[] } }).userAgentData?.brands?.some(
    (b) => /^(Google Chrome|Microsoft Edge)$/.test(b.brand),
  ) ?? false;

/** Some browsers neither hear nor refuse: give up after this long without a word. */
const SILENT_MS = 15_000;

type State = 'idle' | 'asking' | 'listening';
const ERRORS = {
  'not-allowed': 'blocked',
  'service-not-allowed': 'blocked',
  'audio-capture': 'noMic',
  network: 'offline',
  'no-speech': 'nothing',
} as const;
type Problem = (typeof ERRORS)[keyof typeof ERRORS] | 'failed';

export function useVoiceSearch(onText: (text: string, done: boolean) => void) {
  const [supported, setSupported] = useState(false);
  const [onPhone, setOnPhone] = useState(false);
  const [state, setState] = useState<State>('idle');
  const [problem, setProblem] = useState<Problem | null>(null);
  const active = useRef<Recognition | null>(null);
  const silence = useRef<ReturnType<typeof setTimeout>>(undefined);
  const send = useRef(onText);
  useEffect(() => {
    send.current = onText;
  });

  useEffect(() => {
    const R = recognition();
    if (!R) return;
    setSupported(true);
    if (mayAskBrowser())
      R.available?.({ langs: [LANG], processLocally: true }).then(
        (a) => setOnPhone(a === 'available'),
        () => {},
      );
    return () => {
      clearTimeout(silence.current);
      active.current?.abort();
    };
  }, []);

  const listen = useCallback(() => {
    const R = recognition();
    if (!R) return;
    active.current?.abort();
    const r = new R();
    active.current = r;
    r.lang = LANG;
    r.interimResults = true;
    if (onPhone) r.processLocally = true;
    let heard = '';
    let finished = false;
    let wrong = false;
    const wait = () => {
      clearTimeout(silence.current);
      silence.current = setTimeout(() => {
        if (active.current !== r) return;
        active.current = null;
        r.abort();
        setState('idle');
        if (heard) send.current(heard, true);
        else setProblem('failed');
      }, SILENT_MS);
    };
    r.onresult = (e) => {
      wait();
      const all = Array.from(e.results);
      const text = all.map((x) => x[0]?.transcript ?? '').join('');
      heard = text.trim().replace(/[.।]$/, '');
      finished = all.at(-1)?.isFinal ?? false;
      send.current(heard, finished);
    };
    r.onerror = (e) => {
      if (active.current !== r || e.error === 'aborted') return;
      wrong = true;
      setProblem(ERRORS[e.error as keyof typeof ERRORS] ?? 'failed');
    };
    r.onend = () => {
      if (active.current !== r) return;
      active.current = null;
      clearTimeout(silence.current);
      setState('idle');
      // Some browsers stop without calling the last result final.
      if (heard && !finished) send.current(heard, true);
      else if (!heard && !wrong) setProblem('nothing');
    };
    setProblem(null);
    setState('listening');
    wait();
    try {
      r.start();
    } catch {
      active.current = null;
      setState('idle');
      setProblem('failed');
    }
  }, [onPhone]);

  const stop = useCallback(() => {
    const r = active.current;
    active.current = null;
    clearTimeout(silence.current);
    r?.abort();
    setState('idle');
  }, []);

  return {
    supported,
    state,
    problem,
    press: () => {
      if (state === 'listening') return stop();
      setProblem(null);
      if (onPhone || sessionStorage.getItem(AGREED)) listen();
      else setState(state === 'asking' ? 'idle' : 'asking');
    },
    agree: () => {
      sessionStorage.setItem(AGREED, '1');
      listen();
    },
    cancel: () => setState('idle'),
  };
}

type Voice = ReturnType<typeof useVoiceSearch>;

export function VoiceButton({
  voice,
  field,
  testId,
}: {
  voice: Voice;
  field: string;
  testId: string;
}) {
  const t = useTranslations('voice');
  const on = voice.state === 'listening';
  const Icon = on ? Square : Mic;
  return (
    <button
      type="button"
      onClick={voice.press}
      aria-expanded={voice.state === 'asking'}
      className={`grid size-[36px] shrink-0 place-items-center rounded ${on ? 'bg-primary text-on-primary' : 'text-link hover:bg-surface-2'}`}
      aria-label={on ? t('stop') : t('speak', { field })}
      title={on ? t('stop') : t('speak', { field })}
      data-testid={testId}
    >
      <Icon aria-hidden size={18} {...(on ? { fill: 'currentColor' } : {})} />
    </button>
  );
}

/** The question before listening, and what is happening, under the field. */
export function VoiceNote({ voice }: { voice: Voice }) {
  const t = useTranslations('voice');
  return (
    <>
      {voice.state === 'asking' && (
        <div
          className="mt-2 rounded-md border border-line bg-surface-2 p-3 text-sm"
          role="group"
          aria-label={t('askTitle')}
          data-testid="voice-ask"
        >
          <p className="font-medium">{t('askTitle')}</p>
          <p className="my-1">{t('ask')}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={voice.agree}
              className="min-h-9 rounded-md bg-primary px-3 font-medium text-on-primary"
              data-testid="voice-agree"
            >
              {t('agree')}
            </button>
            <button
              type="button"
              onClick={voice.cancel}
              className="min-h-9 rounded-md border border-line px-3 font-medium hover:bg-surface"
            >
              {t('notNow')}
            </button>
          </div>
        </div>
      )}
      <p role="status" className="mt-1 text-sm empty:hidden" data-testid="voice-status">
        {voice.state === 'listening'
          ? t('listening')
          : voice.problem && t(`problem.${voice.problem}`)}
      </p>
    </>
  );
}
