import type { ReplayPosition } from '@scarride/geo-core';
import { useSyncExternalStore } from 'react';

/**
 * Where a demo is in its script (replay engine). Kept in this tab only, and set only from the
 * presenter panel, which exists only in Demo mode. The Live API ignores it.
 */
export interface ReplayState extends ReplayPosition {
  /** "18:30", India time at minute 0. */
  startAt: string;
}

const KEY = 'sr-replay';
export const REPLAY_CHANGED = 'sr-replay-changed';

let cached: { raw: string | null; state: ReplayState | null } = { raw: null, state: null };

export function readReplay(): ReplayState | null {
  if (typeof window === 'undefined') return null;
  if (document.documentElement.dataset.appMode !== 'demo') return null;
  let raw: string | null = null;
  try {
    raw = sessionStorage.getItem(KEY);
  } catch {
    // Storage is switched off.
  }
  // The same object for the same text, as useSyncExternalStore asks for.
  if (raw !== cached.raw) {
    let state: ReplayState | null = null;
    try {
      state = raw ? (JSON.parse(raw) as ReplayState) : null;
    } catch {
      // Not ours.
    }
    cached = { raw, state };
  }
  return cached.state;
}

export function setReplay(s: ReplayState | null) {
  if (s) sessionStorage.setItem(KEY, JSON.stringify(s));
  else sessionStorage.removeItem(KEY);
  window.dispatchEvent(new Event(REPLAY_CHANGED));
}

const subscribe = (fn: () => void) => {
  window.addEventListener(REPLAY_CHANGED, fn);
  return () => window.removeEventListener(REPLAY_CHANGED, fn);
};
export const useReplay = () => useSyncExternalStore(subscribe, readReplay, () => null);

/** What goes to the server. */
export function replayBody(): { replay?: ReplayPosition } {
  const s = readReplay();
  return s ? { replay: { scenario: s.scenario, minute: s.minute } } : {};
}

/** The scenario's clock: today at its start time plus the minutes gone. */
export function replayNow(s: ReplayState): number {
  const day = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
  return Date.parse(`${day}T${s.startAt}:00+05:30`) + s.minute * 60_000;
}
/** The time now, or the scenario's while one runs. */
export const demoNow = () => {
  const s = readReplay();
  return s ? replayNow(s) : Date.now();
};
