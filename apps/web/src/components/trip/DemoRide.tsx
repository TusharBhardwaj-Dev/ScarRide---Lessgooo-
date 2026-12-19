'use client';

import {
  demoRide,
  isUrgent,
  RIDE_SCENARIOS,
  type RideMoment,
  type RideScenario,
  type StationEntrance,
  type TransitItinerary,
  type TurnBack,
} from '@scarride/geo-core';
import {
  BellRing,
  Footprints,
  MapPin,
  Satellite,
  TramFront,
  TriangleAlert,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSpeaker } from '@/lib/speech';
import { SourceChip } from '../SourceChip';
import { useClock, useDistance } from './TransitResults';
import { PlayerControls, usePlayer, useReveal, type OnMarker } from './usePlayer';

const ICON: Record<RideMoment['prompt']['kind'], LucideIcon> = {
  walk: Footprints,
  wait: TramFront,
  ride: TramFront,
  'next-stop': BellRing,
  'get-off': BellRing,
  missed: TriangleAlert,
  'wrong-way': TriangleAlert,
  exit: Footprints,
  arrive: MapPin,
};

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
    const { title, detail } = words(now, 'voice');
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
  const { title, detail } = words(now, 'screen');
  const { prompt, ride } = now;
  const Icon = ICON[prompt.kind];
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
      <div
        className={`mt-3 flex min-h-24 items-start gap-3 rounded-lg p-3 ${urgent ? 'bg-danger text-bg' : 'bg-primary text-on-primary'}`}
        aria-live="polite"
        data-testid="demo-ride-banner"
        data-urgent={urgent}
      >
        <Icon aria-hidden size={26} className="mt-0.5 shrink-0" />
        <div className="min-w-0 wrap-anywhere">
          <p className="m-0 text-xl leading-tight font-bold">{title}</p>
          {detail && <p className="m-0 mt-1 text-sm">{detail}</p>}
        </div>
      </div>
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
      {/* The stops of this ride: the ones behind filled, the one to get off at larger. */}
      <div className="mt-2 flex h-4 items-center gap-1" aria-hidden>
        {ride?.stops.map((s, i) => (
          <span
            key={s}
            className={`rounded-full border border-ink-muted ${i === ride.stops.length - 1 ? 'size-4' : 'h-2 grow'}`}
            style={i <= ride.at ? { backgroundColor: ride.line.color ?? 'var(--sr-primary)' } : {}}
          />
        ))}
      </div>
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

/** The prompt in words. A voice gets its units written out. */
function useWords() {
  const t = useTranslations('demoRide');
  const guide = useTranslations('guide');
  const f = useFormatter();
  const clock = useClock();
  const short = useDistance();

  return (m: RideMoment, how: 'screen' | 'voice'): { title: string; detail: string } => {
    const far = (metres: number) =>
      how === 'screen'
        ? short(metres)
        : f.number(metres < 1000 ? Math.round(metres / 10) * 10 : metres / 1000, {
            style: 'unit',
            unit: metres < 1000 ? 'meter' : 'kilometer',
            unitDisplay: 'long',
            maximumFractionDigits: 1,
          });
    const door = (e: StationEntrance | undefined, way: 'useEntrance' | 'useExit') =>
      e ? guide(way, { arm: e.arm, kinds: f.list(e.kinds.map((k) => guide(`kind.${k}`))) }) : '';
    const back = (b: TurnBack) =>
      guide('turnBack', {
        stop: b.stop,
        platform: f.list(b.platforms, { type: 'disjunction' }),
        towards: b.towards,
      });
    const p = m.prompt;
    switch (p.kind) {
      case 'walk':
        return {
          title: guide('walkTo', { distance: far(p.distanceM), station: p.station }),
          detail: door(p.entrance, 'useEntrance'),
        };
      case 'wait': {
        const { platform, line, departAt } = p.board;
        const take = guide('takeTowards', {
          line: line.name,
          towards: line.headsign ?? '',
          time: clock(departAt.value ?? ''),
        });
        return {
          title: guide('platform', { platform }),
          detail: p.ticketTo ? `${t('ticketFirst', { station: p.ticketTo })} ${take}` : take,
        };
      }
      case 'ride':
        return {
          title: t('next', { station: p.next }),
          detail: t('stopsLeft', { count: p.left, station: p.alight }),
        };
      case 'next-stop':
        return { title: t('nextStop'), detail: t('nextStopIs', { station: p.station }) };
      case 'get-off':
        return {
          title: t('getOff', { station: p.station }),
          detail: p.change ? t('changeHere') : '',
        };
      case 'missed':
        return { title: t('missed', { station: p.station }), detail: back(p.back) };
      case 'wrong-way':
        return { title: t('wrongWay'), detail: back(p.back) };
      case 'exit':
        return {
          title: guide('walkOn', { distance: far(p.distanceM) }),
          detail: door(p.entrance, 'useExit'),
        };
      case 'arrive':
        return { title: t('arrived'), detail: t('late', { count: Math.round(p.lateSec / 60) }) };
    }
  };
}
