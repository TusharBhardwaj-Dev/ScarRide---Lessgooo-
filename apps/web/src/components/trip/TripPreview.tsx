'use client';

import {
  previewScenes,
  type PreviewScene,
  type Provenance,
  type TransitItinerary,
} from '@scarride/geo-core';
import { Footprints, MapPin, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { SourceChip } from '../SourceChip';
import { MODE_ICON, useClock, useDistance } from './TransitResults';
import { PlayerControls, usePlayer, useReveal, type OnMarker } from './usePlayer';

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
  onMarker: OnMarker;
  onClose: () => void;
}) {
  const t = useTranslations('preview');
  const scenes = useMemo(() => previewScenes(it), [it]);
  const box = useRef<HTMLElement>(null);
  useReveal(box);
  const player = usePlayer(scenes, {
    onMarker,
    marker: { label: t('marker'), testId: 'preview-marker' },
  });
  const { index, running, ended, reduced, marker } = player;

  const scene = scenes[index];
  if (!scene) return null;
  const Icon =
    scene.kind === 'board' || scene.kind === 'ride'
      ? MODE_ICON[scene.ride.mode]
      : scene.kind === 'arrive'
        ? MapPin
        : Footprints;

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
      <PlayerControls player={player} testId="preview" />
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
