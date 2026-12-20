'use client';

import {
  demoRide,
  isUrgent,
  RIDE_SCENARIOS,
  type RideMoment,
  type RideScenario,
  type TransitItinerary,
} from '@scarride/geo-core';
import { Footprints, MapPin, Satellite, TramFront, TriangleAlert, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSpeaker } from '@/lib/speech';
import { SourceChip } from '../SourceChip';
import { RideBanner, StopStrip, useWords } from './RideBanner';
import { useClock } from './TransitResults';
import { PlayerControls, usePlayer, useReveal, type OnMarker } from './usePlayer';

/**
 * A made-up rider on the Demo network, with the prompts live guidance is meant to give, also
 * after a missed stop, a lost signal or a wrong train. Everything is simulated and says so.
 */
export function DemoRide({
  it,
  onMarker,
  onClose,
}: {
  it: TransitItinerary;
  onMarker: OnMarker;
  onClose: () => void;
}) {
  const t = useTranslations('demoRide');
  const [scenario, setScenario] = useState<RideScenario>('plan');
  const [aloud, setAloud] = useState(false);
  const box = useRef<HTMLElement>(null);
  useReveal(box);
  const moments = useMemo(() => demoRide(it, scenario), [it, scenario]);
  if (!moments) return null;

  return (
    <section
      ref={box}
      tabIndex={-1}
      aria-labelledby="demo-ride-title"
      className="mt-2 rounded-lg border border-line bg-surface p-3 outline-none"
      data-testid="demo-ride"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="demo-ride-title" className="m-0 text-sm font-semibold">
            {t('title')}
          </h2>
          <SourceChip provenance="demo" withLimitsLink={false} />
        </div>
        <button
          type="button"
          onClick={onClose}
          className="-my-2 -mr-2 grid size-[44px] shrink-0 place-items-center rounded-md hover:bg-surface-2"
          aria-label={t('close')}
          data-testid="close-demo-ride"
        >
          <X aria-hidden size={18} />
        </button>
      </div>
      <fieldset className="mt-2 min-w-0">
        <legend className="sr-only">{t('what')}</legend>
        <div className="flex flex-wrap gap-2">
          {RIDE_SCENARIOS.map((s) => (
            <label
              key={s}
              className={`inline-flex min-h-9 cursor-pointer items-center rounded-full border px-3 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus ${scenario === s ? 'border-primary bg-primary text-on-primary' : 'border-line hover:bg-surface-2'}`}
              data-testid={`scenario-${s}`}
            >
              <input
                type="radio"
                name="ride-scenario"
                value={s}
                checked={scenario === s}
                onChange={() => setScenario(s)}
                className="sr-only"
              />
              {t(`scenario.${s}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <Playing
        key={scenario}
        moments={moments}
        onMarker={onMarker}
        aloud={aloud}
        onAloud={setAloud}
      />
      <p className="mt-2 mb-0 text-xs text-ink-muted" data-testid="demo-ride-note">
        {t('note')}
      </p>
    </section>
  );
}

function Playing({
  moments,
  onMarker,
  aloud,
  onAloud,
}: {
  moments: RideMoment[];
  onMarker: OnMarker;
  aloud: boolean;
  onAloud: (on: boolean) => void;
}) {
  const t = useTranslations('demoRide');
  const clock = useClock();
  const words = useWords();
  const {
    at: speakingAt,
    failed,
    speak,
    state,
    stop,
  } = useSpeaker(useLocale() === 'hi' ? 'hi' : 'en');
  /** A prompt is heard to its end before the ride goes on. */
  const speaking = useRef(false);
  useEffect(() => {
    speaking.current = speakingAt !== null;
  }, [speakingAt]);
  const player = usePlayer(moments, {
    onMarker,
    marker: { label: t('marker'), testId: 'demo-ride-marker' },
    hold: speaking,
  });
  const { index, running, ended, reduced, marker } = player;
  const now = moments[index];
  const before = moments[index - 1];
  const lost = now?.position === 'timetable';
  const signal = lost ? t('noSignal') : before?.position === 'timetable' ? t('signalBack') : null;
  const urgent = !!now && isUrgent(now.prompt);

  const introduced = useRef(false);
  useEffect(() => {
    if (!aloud || state !== 'ready' || !now) return;
    const { title, detail } = words(now.prompt, 'voice');
    const text = [
      // Made-up trips say so out loud too.
      !introduced.current && t('say.demo'),
      before && before.position !== now.position && signal,
      // Between two stops where nothing is asked of the rider, a voice would only be noise.
      (now.prompt.kind !== 'ride' || before?.prompt.kind !== 'ride') &&
        `${title}${t('say.stop')} ${detail}`,
    ]
      .filter(Boolean)
      .join(' ');
    if (urgent) navigator.vibrate?.([200, 100, 200]);
    if (!text) return;
    introduced.current = true;
    speaking.current = true;
    speak([text]);
    // Once for each part, and when the voice is turned on; not again whenever words are rebuilt.
  }, [index, aloud, state]);
  useEffect(() => {
    if (!aloud) stop();
  }, [aloud, stop]);

  if (!now) return null;
  const { title, detail } = words(now.prompt, 'screen');
  const { prompt, ride } = now;
  const Who = prompt.kind === 'walk' || prompt.kind === 'exit' ? Footprints : TramFront;

  return (
    <div
      data-testid="demo-ride-player"
      data-prompt={prompt.kind}
      data-position={now.position}
      data-state={running ? 'playing' : ended ? 'ended' : 'paused'}
    >
      {createPortal(
        <span
          className={`grid size-9 place-items-center rounded-full border-2 shadow-2 ${lost ? 'border-dashed border-primary bg-bg text-ink' : 'border-on-primary bg-primary text-on-primary'}`}
        >
          {prompt.kind === 'arrive' ? (
            <MapPin aria-hidden size={19} />
          ) : (
            <Who aria-hidden size={19} />
          )}
        </span>,
        marker,
      )}
      <RideBanner prompt={prompt} title={title} detail={detail} testId="demo-ride-banner" />
      {/* Always two lines, so the buttons below stay where they are. */}
      <div className="mt-2 text-sm" data-testid="demo-ride-status">
        <p className="m-0">
          <span className="font-semibold tabular-nums">{clock(now.at)}</span>
          {ride && ` · ${t('lastStop', { station: ride.stops[ride.at] ?? '' })}`}
        </p>
        <p className={`m-0 flex items-center gap-1 ${signal ? 'font-medium' : ''}`}>
          {lost ? (
            <TriangleAlert aria-hidden size={15} className="shrink-0" />
          ) : (
            <Satellite aria-hidden size={15} className="shrink-0" />
          )}
          {signal ?? t('gps')}
        </p>
      </div>
      <StopStrip ride={ride} />
      <PlayerControls
        player={{
          ...player,
          toggle: () => {
            if (running) stop();
            player.toggle();
          },
        }}
        testId="demo-ride"
      />
      {state === 'ready' && (
        <label className="mt-2 flex min-h-11 cursor-pointer items-center gap-3 text-sm">
          <input
            type="checkbox"
            checked={aloud}
            onChange={(e) => onAloud(e.target.checked)}
            className="size-5 shrink-0"
            data-testid="demo-ride-aloud"
          />
          <span>
            {t('aloud')} <span className="text-ink-muted">{t('aloudHelp')}</span>
          </span>
        </label>
      )}
      {(state === 'no-voice' || state === 'unsupported' || failed) && (
        <p className="mt-2 mb-0 text-sm text-ink-muted" role="status">
          {t('noVoice')}
        </p>
      )}
      {reduced && <p className="mt-2 mb-0 text-xs text-ink-muted">{t('reduced')}</p>}
    </div>
  );
}
