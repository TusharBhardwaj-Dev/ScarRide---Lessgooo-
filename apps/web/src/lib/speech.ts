import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Spoken guidance with the phone's own voices (Phase 5, R15).
 *
 * Only voices that live on the phone are used: browsers may also offer ones that send the text,
 * here a person's trip, to a server. They need no connection either.
 */

export type VoiceState = 'checking' | 'ready' | 'no-voice' | 'unsupported';

const tag = (v: SpeechSynthesisVoice) => v.lang.replace('_', '-').toLowerCase();

/** The best on-phone voice for a language: an Indian one first. */
export function pickVoice(voices: SpeechSynthesisVoice[], lang: string) {
  const local = voices.filter((v) => v.localService && tag(v).split('-')[0] === lang);
  const wanted = [`${lang}-in`, `${lang}-gb`];
  return (
    wanted.flatMap((w) => local.filter((v) => tag(v) === w))[0] ??
    local.find((v) => v.default) ??
    local[0] ??
    null
  );
}

/** Some phones list their voices late, some never say when they are ready. */
const VOICES_MS = 2500;
/** A phone that has not started talking by now is not going to. */
const START_MS = 6000;

export function useSpeaker(lang: string) {
  const [state, setState] = useState<VoiceState>('checking');
  /** Which of the texts is being read; null when silent. */
  const [at, setAt] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const voice = useRef<SpeechSynthesisVoice | null>(null);
  const run = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const stop = useCallback(() => {
    run.current++;
    clearTimeout(timer.current);
    setAt(null);
    if ('speechSynthesis' in window) speechSynthesis.cancel();
  }, []);

  useEffect(() => {
    if (!('speechSynthesis' in window)) return setState('unsupported');
    const look = () => {
      voice.current = pickVoice(speechSynthesis.getVoices(), lang);
      if (voice.current) setState('ready');
      return !!voice.current;
    };
    setState('checking');
    const wait = look() ? undefined : setTimeout(() => look() || setState('no-voice'), VOICES_MS);
    speechSynthesis.addEventListener?.('voiceschanged', look);
    window.addEventListener('pagehide', stop);
    return () => {
      clearTimeout(wait);
      speechSynthesis.removeEventListener?.('voiceschanged', look);
      window.removeEventListener('pagehide', stop);
      stop();
    };
  }, [lang, stop]);

  /** Reads the texts one after another. Must start from a tap: phones refuse it otherwise. */
  const speak = useCallback(
    (texts: string[], first = 0) => {
      stop();
      setFailed(false);
      const mine = run.current;
      const next = (i: number) => {
        const text = texts[i - first];
        if (run.current !== mine) return;
        if (text === undefined) return setAt(null);
        const giveUp = () => {
          if (run.current !== mine) return;
          stop();
          setFailed(true);
        };
        const u = new SpeechSynthesisUtterance(text);
        u.voice = voice.current;
        u.lang = voice.current?.lang ?? lang;
        u.onstart = () => clearTimeout(timer.current);
        u.onend = () => {
          clearTimeout(timer.current);
          next(i + 1);
        };
        u.onerror = giveUp;
        timer.current = setTimeout(giveUp, START_MS);
        setAt(i);
        speechSynthesis.speak(u);
      };
      next(first);
    },
    [lang, stop],
  );

  return { state, at, failed, speak, stop };
}
