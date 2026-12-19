'use client';

import {
  alongLine,
  previewScenes,
  type LngLat,
  type PreviewScene,
  type Provenance,
  type TransitItinerary,
} from '@scarride/geo-core';
import { Footprints, MapPin, Pause, Play, RotateCcw, SkipBack, SkipForward, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { SourceChip } from '../SourceChip';
import { MODE_ICON, useClock, useDistance } from './TransitResults';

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

/**
 * "Play trip": a marker follows the trip's own lines on the map, part by part. It is a preview,
 * and says so; times shown are the trip's, never worked out from where the marker is.
 * With reduced motion on, nothing moves by itself and the marker jumps between parts.
 */
export function TripPreview({
  it,
  onMarker,
  onClose,
}: {
  it: TransitItinerary;
  /** Puts the element on the map at a point; null takes it off. */
  onMarker: (el: HTMLElement, at: LngLat | null) => void;
  onClose: () => void;
}) {
  const t = useTranslations('preview');
  const reduced = useReducedMotion();
  const scenes = useMemo(
    () => previewScenes(it).map((s) => ({ ...s, at: alongLine(s.path) })),
    [it],
  );
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  /** Seconds into the current part. */
  const elapsed = useRef(0);
  const box = useRef<HTMLElement>(null);
  const [marker] = useState(() => {
    const el = document.createElement('div');
    el.className = 'pointer-events-none z-10';
    el.dataset.testid = 'preview-marker';
    el.setAttribute('role', 'img');
    return el;
  });

  const running = playing && !reduced;
  const end = scenes.length - 1;
  const ended = index === end && !running;

  const place = useCallback(
    (i: number, fraction: number) => {
      const s = scenes[i];
      if (s) onMarker(marker, s.at(fraction));
    },
    [scenes, marker, onMarker],
  );

  // Bring the map and the player into view, and the keyboard with them.
  useEffect(() => {
    place(0, 0);
    box.current?.focus({ preventScroll: true });
    box.current?.parentElement?.scrollIntoView({ block: 'nearest' });
    return () => onMarker(marker, null);
  }, [place, marker, onMarker]);

  useEffect(() => {
    marker.setAttribute('aria-label', t('marker'));
  }, [marker, t]);

  useEffect(() => {
    const scene = scenes[index];
    if (!running || !scene) return;
    let last: number | undefined;
    let frame = 0;
    const tick = (now: number) => {
      // A hidden tab pauses: never jump ahead by the time spent away.
      elapsed.current += Math.min(now - (last ?? now), 100) / 1000;
      last = now;
      if (elapsed.current < scene.showSec) {
        place(index, elapsed.current / scene.showSec);
        frame = requestAnimationFrame(tick);
        return;
      }
      place(index, 1);
      if (index === end) setPlaying(false);
      else {
        elapsed.current = 0;
        setIndex(index + 1);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [running, index, scenes, end, place]);

  /** Moving by hand shows where a part ends; while playing, the part plays from its start. */
  function go(i: number) {
    elapsed.current = running ? 0 : (scenes[i]?.showSec ?? 0);
    setIndex(i);
    place(i, running ? 0 : 1);
  }

  const scene = scenes[index];
  if (!scene) return null;
  const Icon =
    scene.kind === 'board' || scene.kind === 'ride'
      ? MODE_ICON[scene.ride.mode]
      : scene.kind === 'arrive'
        ? MapPin
        : Footprints;
  const round = 'grid size-11 place-items-center rounded-full border border-line';

  return (
    <section
      ref={box}
      tabIndex={-1}
      aria-labelledby="preview-title"
      className="mt-2 rounded-lg border border-line bg-surface p-3 outline-none"
      data-testid="trip-preview"
      data-scene={scene.kind}
      data-state={running ? 'playing' : ended ? 'ended' : 'paused'}
    >
      {createPortal(
        <span className="grid size-9 place-items-center rounded-full border-2 border-on-primary bg-primary text-on-primary shadow-2">
          <Icon aria-hidden size={19} />
        </span>,
        marker,
      )}
      <div className="flex items-center justify-between gap-2">
        <h2 id="preview-title" className="m-0 text-sm font-semibold">
          {t('title')}
        </h2>
        <button
          type="button"
          onClick={onClose}
          className="-my-2 -mr-2 grid size-11 place-items-center rounded-md hover:bg-surface-2"
          aria-label={t('close')}
          data-testid="close-preview"
        >
          <X aria-hidden size={18} />
        </button>
      </div>
      <ol className="mt-1 mb-0 flex list-none gap-1 pl-0" aria-hidden>
        {scenes.map((s, i) => (
          <li
            key={i}
            className={`h-1.5 rounded-full ${i === index ? 'bg-link' : i < index ? 'bg-ink-muted' : 'bg-line'}`}
            style={{ flexGrow: s.kind === 'ride' ? 3 : 1 }}
          />
        ))}
      </ol>
      <div className="mt-2 min-h-16" aria-live="polite" data-testid="preview-caption">
        <Caption scene={scene} it={it} />
      </div>
      <div className="mt-2 flex items-center gap-2">
        <button
          type="button"
          onClick={() => go(index - 1)}
          disabled={index === 0}
          className={`${round} hover:bg-surface-2 disabled:opacity-40`}
          aria-label={t('previous')}
          data-testid="preview-previous"
        >
          <SkipBack aria-hidden size={18} />
        </button>
        {!reduced && (
          <button
            type="button"
            onClick={() => {
              if (ended) {
                elapsed.current = 0;
                setIndex(0);
              }
              setPlaying(!running);
            }}
            className="grid size-11 place-items-center rounded-full bg-primary text-on-primary"
            aria-label={running ? t('pause') : ended ? t('again') : t('play')}
            data-testid="preview-toggle"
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
          className={`${round} hover:bg-surface-2 disabled:opacity-40`}
          aria-label={t('next')}
          data-testid="preview-next"
        >
          <SkipForward aria-hidden size={18} />
        </button>
        <span className="ml-auto text-sm text-ink-muted tabular-nums">
          {t('part', { part: index + 1, count: scenes.length })}
        </span>
      </div>
      <p className="mt-2 mb-0 text-xs text-ink-muted" data-testid="preview-note">
        {t('note')} {reduced && t('reduced')}
      </p>
    </section>
  );
}

/** What happens in this part, with the trip's own times and their labels. */
function Caption({ scene, it }: { scene: PreviewScene; it: TransitItinerary }) {
  const t = useTranslations('preview');
  const trip = useTranslations('transit');
  const guide = useTranslations('guide');
  const clock = useClock();
  const dist = useDistance();

  let title: string;
  let detail = '';
  let chip: Provenance = it.doorToDoor.totalSec.provenance;
  switch (scene.kind) {
    case 'start':
      title = guide('leave', { time: clock(it.departAt) });
      break;
    case 'arrive':
      title = t('arrive', { time: clock(it.arriveAt) });
      break;
    case 'walk': {
      const distance = dist(scene.walk.distanceM);
      title = scene.to
        ? trip('stepWalk', { distance, to: scene.to })
        : guide('walkOn', { distance });
      detail = `${clock(scene.walk.departAt)} → ${clock(scene.walk.arriveAt)}`;
      chip = it.doorToDoor.walkSec.provenance;
      break;
    }
    case 'board': {
      const { line, from, departAt } = scene.ride;
      title = t(scene.change ? 'change' : 'board', { line: line.name, stop: from.name });
      detail = [
        line.headsign && t('towards', { place: line.headsign }),
        from.platform && trip('stepPlatform', { platform: from.platform }),
        departAt.value && clock(departAt.value),
      ]
        .filter(Boolean)
        .join(' · ');
      chip = departAt.provenance;
      break;
    }
    case 'ride': {
      const { line, to, arriveAt, intermediateStops } = scene.ride;
      title = t('ride', { line: line.name, stop: to.name });
      detail = [
        trip('stepRide', { count: intermediateStops.length + 1 }),
        arriveAt.value && guide('arrives', { time: clock(arriveAt.value) }),
      ]
        .filter(Boolean)
        .join(' · ');
      chip = arriveAt.provenance;
    }
  }
  return (
    <>
      <p className="m-0 font-semibold">{title}</p>
      <p className="m-0 text-sm">
        {detail} <SourceChip provenance={chip} withLimitsLink={false} />
      </p>
    </>
  );
}
