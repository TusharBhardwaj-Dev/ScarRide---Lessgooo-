'use client';

import { alongLine, type LngLat } from '@scarride/geo-core';
import { Pause, Play, RotateCcw, SkipBack, SkipForward } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from 'react';

const REDUCE = '(prefers-reduced-motion: reduce)';

function useReducedMotion(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const q = window.matchMedia(REDUCE);
      q.addEventListener('change', onChange);
      return () => q.removeEventListener('change', onChange);
    },
    () => window.matchMedia(REDUCE).matches,
    () => false,
  );
}

export interface Part {
  /** Where the marker goes. One point means it stands still. */
  path: LngLat[];
  showSec: number;
}

/** Puts the element on the map at a point; null takes it off. */
export type OnMarker = (el: HTMLElement, at: LngLat | null) => void;

/**
 * Plays parts one after another with a marker on the map: the trip preview and the demo ride.
 * With reduced motion on, nothing moves by itself and the marker jumps between parts.
 */
export function usePlayer(
  parts: Part[],
  {
    onMarker,
    marker: { label, testId },
    hold,
  }: {
    onMarker: OnMarker;
    marker: { label: string; testId: string };
    /** While true, a part that is over waits before the next one starts. */
    hold?: RefObject<boolean>;
  },
) {
  const reduced = useReducedMotion();
  const ways = useMemo(() => parts.map((p) => alongLine(p.path)), [parts]);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  /** Seconds into the current part. */
  const elapsed = useRef(0);
  const [marker] = useState(() => {
    const el = document.createElement('div');
    el.className = 'pointer-events-none z-10';
    el.dataset.testid = testId;
    el.setAttribute('role', 'img');
    return el;
  });

  const running = playing && !reduced;
  const end = parts.length - 1;
  const ended = index === end && !running;

  const place = useCallback(
    (i: number, fraction: number) => {
      const way = ways[i];
      if (way) onMarker(marker, way(fraction));
    },
    [ways, marker, onMarker],
  );

  useEffect(() => {
    place(0, 0);
    return () => onMarker(marker, null);
  }, [place, marker, onMarker]);

  useEffect(() => {
    marker.setAttribute('aria-label', label);
  }, [marker, label]);

  useEffect(() => {
    const part = parts[index];
    if (!running || !part) return;
    let last: number | undefined;
    let frame = 0;
    const tick = (now: number) => {
      // A hidden tab pauses: never jump ahead by the time spent away.
      elapsed.current += Math.min(now - (last ?? now), 100) / 1000;
      last = now;
      const over = elapsed.current >= part.showSec;
      place(index, over ? 1 : elapsed.current / part.showSec);
      if (!over || hold?.current) {
        frame = requestAnimationFrame(tick);
        return;
      }
      if (index === end) setPlaying(false);
      else {
        elapsed.current = 0;
        setIndex(index + 1);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [running, index, parts, end, place, hold]);

  return {
    index,
    end,
    reduced,
    running,
    ended,
    marker,
    /** Moving by hand shows where a part ends; while playing, the part plays from its start. */
    go(i: number) {
      elapsed.current = running ? 0 : (parts[i]?.showSec ?? 0);
      setIndex(i);
      place(i, running ? 0 : 1);
    },
    toggle() {
      if (ended) {
        elapsed.current = 0;
        setIndex(0);
      }
      setPlaying(!running);
    },
  };
}

export type Player = ReturnType<typeof usePlayer>;

/** Brings the map and the player into view when it opens, and the keyboard with them. */
export function useReveal(box: RefObject<HTMLElement | null>) {
  useEffect(() => {
    box.current?.focus({ preventScroll: true });
    box.current?.parentElement?.scrollIntoView({ block: 'nearest' });
  }, [box]);
}

/** Previous, play or pause, next, and where in the trip this is. */
export function PlayerControls({ player, testId }: { player: Player; testId: string }) {
  const t = useTranslations('preview');
  const { index, end, reduced, running, ended, go, toggle } = player;
  const round =
    'grid size-11 place-items-center rounded-full border border-line hover:bg-surface-2 disabled:opacity-40';
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => go(index - 1)}
        disabled={index === 0}
        className={round}
        aria-label={t('previous')}
        data-testid={`${testId}-previous`}
      >
        <SkipBack aria-hidden size={18} />
      </button>
      {!reduced && (
        <button
          type="button"
          onClick={toggle}
          className="grid size-11 place-items-center rounded-full bg-primary text-on-primary"
          aria-label={running ? t('pause') : ended ? t('again') : t('play')}
          data-testid={`${testId}-toggle`}
        >
          {running ? (
            <Pause aria-hidden size={20} />
          ) : ended ? (
            <RotateCcw aria-hidden size={20} />
          ) : (
            <Play aria-hidden size={20} />
          )}
        </button>
      )}
      <button
        type="button"
        onClick={() => go(index + 1)}
        disabled={index === end}
        className={round}
        aria-label={t('next')}
        data-testid={`${testId}-next`}
      >
        <SkipForward aria-hidden size={18} />
      </button>
      <span className="ml-auto text-sm text-ink-muted tabular-nums">
        {t('part', { part: index + 1, count: end + 1 })}
      </span>
    </div>
  );
}
