'use client';

import {
  isUrgent,
  SIM_SCENARIOS,
  simulateRide,
  type GpsProfile,
  type Guidance,
  type SimScenario,
  type TransitItinerary,
} from '@scarride/geo-core';
import {
  Footprints,
  MapPin,
  Navigation,
  Satellite,
  Square,
  TramFront,
  TriangleAlert,
  X,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import {
  SIM_SPEED,
  startable,
  useLiveGuidance,
  useSimulatedGuidance,
  type LiveGuidance,
} from '@/lib/ride/guidance';
import { useSpeaker } from '@/lib/speech';
import { SourceChip } from '../SourceChip';
import { RideBanner, StopStrip, useWords } from './RideBanner';
import { useClock } from './TransitResults';
import { useReveal, type OnMarker } from './usePlayer';

const SIGNALS = ['train', 'poor', 'tunnel'] as const satisfies readonly GpsProfile[];
const chip =
  'inline-flex min-h-9 cursor-pointer items-center rounded-full border px-3 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus';
const button =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 text-sm font-semibold';

/**
 * Live guidance for a metro trip (Phase 5 slice 7). On a real trip it uses the phone's GPS; in
 * Demo mode a made-up rider feeds the same tracker. It has been tested with simulated positions
 * only, and says so before it starts.
 */
export function LiveRide({
  it,
  demo,
  onMarker,
  onClose,
}: {
  it: TransitItinerary;
  demo: boolean;
  /** Absent where there is no map, as in Saved trips. */
  onMarker?: OnMarker;
  onClose: () => void;
}) {
  const t = useTranslations('liveRide');
  const box = useRef<HTMLElement>(null);
  useReveal(box);
  const [running, setRunning] = useState(false);
  const [aloud, setAloud] = useState(true);
  const [scenario, setScenario] = useState<SimScenario>('plan');
  const [profile, setProfile] = useState<GpsProfile>('train');
  const scenarios = useMemo(
    () =>
      demo ? SIM_SCENARIOS.filter((s) => simulateRide(it, { scenario: s, profile, seed: 7 })) : [],
    [demo, it, profile],
  );
  const when = demo ? 'now' : startable(it, Date.now());
  const clock = useClock();
  const run = { it, aloud, onAloud: setAloud, onMarker, onStop: () => setRunning(false) };

  return (
    <section
      ref={box}
      tabIndex={-1}
      aria-labelledby="live-ride-title"
      className="mt-2 rounded-lg border border-line bg-surface p-3 outline-none"
      data-testid="live-ride"
      data-running={running}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="live-ride-title" className="m-0 text-sm font-semibold">
            {t('title')}
          </h2>
          {demo ? (
            <SourceChip provenance="demo" withLimitsLink={false} />
          ) : (
            <span
              className="rounded-full border border-ink-muted px-2 py-0.5 text-xs font-semibold"
              data-testid="trial-chip"
            >
              {t('trial')}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="-my-2 -mr-2 grid size-[44px] shrink-0 place-items-center rounded-md hover:bg-surface-2"
          aria-label={t('close')}
          data-testid="close-live-ride"
        >
          <X aria-hidden size={18} />
        </button>
      </div>

      {running ? (
        demo ? (
          <Simulated {...run} scenario={scenario} profile={profile} />
        ) : (
          <Real {...run} />
        )
      ) : (
        <div className="mt-2 space-y-3 text-sm" data-testid="live-ride-intro">
          <p className="m-0 flex items-start gap-2 font-medium">
            <TriangleAlert aria-hidden size={17} className="mt-0.5 shrink-0" />
            <span>{demo ? t('demoNotice', { speed: SIM_SPEED }) : t('trialNotice')}</span>
          </p>
          {!demo && (
            <>
              <p className="m-0">{t('location')}</p>
              <p className="m-0">{t('keepOpen')}</p>
            </>
          )}
          {demo && (
            <>
              <Choice
                label={t('what')}
                name="sim-scenario"
                options={scenarios}
                value={scenario}
                onChange={setScenario}
                text={(s) => t(`scenario.${s}`)}
              />
              <Choice
                label={t('signal')}
                name="sim-signal"
                options={SIGNALS}
                value={profile as (typeof SIGNALS)[number]}
                onChange={setProfile}
                text={(s) => t(`signals.${s}`)}
              />
            </>
          )}
          {when === 'now' ? (
            <button
              type="button"
              onClick={() => setRunning(true)}
              className={`${button} w-full bg-primary text-on-primary`}
              data-testid="begin-live-ride"
            >
              <Navigation aria-hidden size={16} />
              {t('start')}
            </button>
          ) : (
            <p className="m-0 font-medium" data-testid="live-ride-not-now">
              {when === 'early' ? t('early', { time: clock(it.departAt) }) : t('over')}
            </p>
          )}
          <p className="m-0 text-xs text-ink-muted">
            <Link href="/trust#live-guidance" className="text-link underline">
              {t('howTested')}
            </Link>
          </p>
        </div>
      )}
    </section>
  );
}

function Choice<T extends string>({
  label,
  name,
  options,
  value,
  onChange,
  text,
}: {
  label: string;
  name: string;
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
  text: (v: T) => string;
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1 font-medium">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((s) => (
          <label
            key={s}
            className={`${chip} ${value === s ? 'border-primary bg-primary text-on-primary' : 'border-line hover:bg-surface-2'}`}
            data-testid={`${name}-${s}`}
          >
            <input
              type="radio"
              name={name}
              value={s}
              checked={value === s}
              onChange={() => onChange(s)}
              className="sr-only"
            />
            {text(s)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

interface Run {
  it: TransitItinerary;
  aloud: boolean;
  onAloud: (on: boolean) => void;
  onMarker: OnMarker | undefined;
  onStop: () => void;
}

function Real({ it, ...props }: Run) {
  const speaking = useRef(false);
  return <Guiding {...props} {...useLiveGuidance(it, true)} demo={false} speaking={speaking} />;
}

function Simulated({
  it,
  scenario,
  profile,
  ...props
}: Run & { scenario: SimScenario; profile: GpsProfile }) {
  const speaking = useRef(false);
  const how = useMemo(() => ({ scenario, profile }), [scenario, profile]);
  const live = useSimulatedGuidance(it, how, true, speaking);
  return <Guiding {...props} {...live} demo speaking={speaking} />;
}

/** Changes only when the rider is asked something new. */
const askOf = ({ prompt: p, train }: Guidance) =>
  [
    train,
    p.kind,
    p.kind === 'wait' ? p.board.station : '',
    p.kind === 'missed' || p.kind === 'wrong-way' ? p.back.stop : '',
  ].join('|');

function Guiding({
  aloud,
  onAloud,
  onMarker,
  onStop,
  demo,
  guidance: g,
  now,
  problem,
  slept,
  say,
  speaking,
}: Omit<Run, 'it'> & LiveGuidance & { demo: boolean; speaking: RefObject<boolean> }) {
  const t = useTranslations('liveRide');
  const clock = useClock();
  const words = useWords();
  const { at, failed, speak, state, stop } = useSpeaker(useLocale() === 'hi' ? 'hi' : 'en');
  useEffect(() => {
    speaking.current = at !== null;
  }, [at, speaking]);

  const [marker] = useState(() => {
    const el = document.createElement('div');
    el.className = 'pointer-events-none z-10';
    el.dataset.testid = 'live-ride-marker';
    el.setAttribute('role', 'img');
    return el;
  });
  useEffect(() => marker.setAttribute('aria-label', t('marker')), [marker, t]);
  const [lng, lat] = g?.at ?? [];
  useEffect(() => {
    onMarker?.(marker, lng === undefined || lat === undefined ? null : [lng, lat]);
  }, [marker, onMarker, lng, lat]);
  useEffect(() => () => onMarker?.(marker, null), [marker, onMarker]);

  const ask = g && askOf(g);
  const urgent = !!g && isUrgent(g.prompt);
  const introduced = useRef(false);
  useEffect(() => {
    if (!g) return;
    if (urgent) navigator.vibrate?.([200, 100, 200]);
    if (!aloud || state !== 'ready') return;
    const { title, detail } = words(g.prompt, 'voice');
    speaking.current = true;
    speak([
      `${demo && !introduced.current ? `${t('sayDemo')} ` : ''}${title}${t('sayStop')} ${detail}`,
    ]);
    introduced.current = true;
    // Once for each new thing asked of the rider; not again whenever words are rebuilt.
  }, [ask, aloud, state]);
  useEffect(() => {
    if (!aloud) stop();
  }, [aloud, stop]);

  const stopButton = (
    <button
      type="button"
      onClick={onStop}
      className={`${button} mt-3 w-full border border-line hover:bg-surface-2`}
      data-testid="stop-live-ride"
    >
      <Square aria-hidden size={15} />
      {t('stop')}
    </button>
  );

  if (problem)
    return (
      <div role="alert" className="mt-3 text-sm" data-testid="live-ride-problem">
        <p className="m-0 font-medium">{t(`problem.${problem}`)}</p>
        <p className="mt-1 mb-0">{t('problem.instead')}</p>
        {stopButton}
      </div>
    );
  if (!g) return <p className="mt-3 text-sm">{t('looking')}</p>;

  const { prompt, ride } = g;
  const { title, detail } = words(prompt, 'screen');
  const lost = g.position === 'timetable';
  const over = prompt.kind === 'arrive';
  const onFoot = prompt.kind === 'walk' || prompt.kind === 'exit';
  const fixes: Parameters<LiveGuidance['say']>[0][] = over
    ? []
    : prompt.kind === 'walk'
      ? ['at-station', 'on-train']
      : prompt.kind === 'wait'
        ? ['on-train']
        : prompt.kind === 'exit'
          ? []
          : prompt.kind === 'check-signs'
            ? ['on-train', 'off-train']
            : ['off-train'];

  return (
    <div data-testid="live-ride-run" data-prompt={prompt.kind} data-position={g.position}>
      {createPortal(
        <span
          className={`grid size-9 place-items-center rounded-full border-2 shadow-2 ${lost ? 'border-dashed border-primary bg-bg text-ink' : 'border-on-primary bg-primary text-on-primary'}`}
        >
          {over ? (
            <MapPin aria-hidden size={19} />
          ) : onFoot ? (
            <Footprints aria-hidden size={19} />
          ) : (
            <TramFront aria-hidden size={19} />
          )}
        </span>,
        marker,
      )}
      <RideBanner prompt={prompt} title={title} detail={detail} testId="live-ride-banner" />
      {g.late && (
        <p className="mt-2 mb-0 text-sm font-medium" data-testid="live-ride-late">
          {t('late')}
        </p>
      )}
      {/* Always two lines, so the buttons below stay where they are. */}
      <div className="mt-2 text-sm" data-testid="live-ride-status">
        <p className="m-0">
          <span className="font-semibold tabular-nums">{clock(new Date(now).toISOString())}</span>
          {ride && ` · ${t('lastStop', { station: ride.stops[ride.at] ?? '' })}`}
        </p>
        <p className={`m-0 flex flex-wrap items-center gap-1 ${lost ? 'font-medium' : ''}`}>
          {lost ? (
            <TriangleAlert aria-hidden size={15} className="shrink-0" />
          ) : (
            <Satellite aria-hidden size={15} className="shrink-0" />
          )}
          {slept ? t('slept', { count: slept }) : t(lost ? 'noSignal' : demo ? 'simGps' : 'gps')}
          {lost && !demo && <SourceChip provenance="estimated" withLimitsLink={false} />}
        </p>
      </div>
      <StopStrip ride={ride} />
      {fixes.length > 0 && (
        <div
          className="mt-3 flex flex-wrap items-center gap-2 text-sm"
          role="group"
          aria-label={t('correct')}
        >
          <span>{t('correct')}</span>
          {fixes.map((what) => (
            <button
              key={what}
              type="button"
              onClick={() => say(what)}
              className="min-h-11 rounded-md border border-line px-3 font-medium hover:bg-surface-2"
              data-testid={`say-${what}`}
            >
              {t(`say.${what}`)}
            </button>
          ))}
        </div>
      )}
      {state === 'ready' && (
        <label className="mt-2 flex min-h-11 cursor-pointer items-center gap-3 text-sm">
          <input
            type="checkbox"
            checked={aloud}
            onChange={(e) => onAloud(e.target.checked)}
            className="size-5 shrink-0"
            data-testid="live-ride-aloud"
          />
          {t('aloud')}
        </label>
      )}
      {(state === 'no-voice' || state === 'unsupported' || failed) && (
        <p className="mt-2 mb-0 text-sm text-ink-muted" role="status">
          {t('noVoice')}
        </p>
      )}
      <p className="mt-2 mb-0 text-xs text-ink-muted">
        {demo ? t('demoNotice', { speed: SIM_SPEED }) : t('checkSignsToo')}
      </p>
      {stopButton}
    </div>
  );
}
