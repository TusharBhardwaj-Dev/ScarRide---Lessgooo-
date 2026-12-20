import {
  RideTracker,
  simulateRide,
  type GpsProfile,
  type Guidance,
  type SimScenario,
  type TransitItinerary,
} from '@scarride/geo-core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { keepScreenOn } from './wakeLock';

/** Remembers which train the rider was on, so a reloaded page can go on. No positions. */
const KEY = 'sr-live-ride';
const RESUME_MS = 3 * 3_600_000;

interface Resume {
  trip: string;
  train: number;
  t: number;
}

const tripKey = (it: TransitItinerary) => `${it.id}|${it.departAt}`;

function resumeTrain(it: TransitItinerary): number | undefined {
  try {
    const r = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Resume | null;
    return r && r.trip === tripKey(it) && Date.now() - r.t < RESUME_MS ? r.train : undefined;
  } catch {
    return undefined;
  }
}

/** Guidance can start from half an hour before leaving until two hours after arriving. */
export function startable(it: TransitItinerary, now: number): 'now' | 'early' | 'over' {
  if (now < Date.parse(it.departAt) - 30 * 60_000) return 'early';
  return now > Date.parse(it.arriveAt) + 2 * 3_600_000 ? 'over' : 'now';
}

export interface LiveGuidance {
  guidance: Guidance | null;
  /** The time guidance works with: real, or the simulated rider's. */
  now: number;
  problem: 'denied' | 'unsupported' | null;
  /** Minutes the screen was off, until a new position comes in. */
  slept: number | null;
  say: (what: Parameters<RideTracker['say']>[0]) => void;
}

/** A break this long means the page was asleep: phones stop pages when the screen is off. */
const SLEEP_MS = 45_000;

/** Guidance from the phone's own GPS. Everything is worked out here, nothing is sent. */
export function useLiveGuidance(it: TransitItinerary, running: boolean): LiveGuidance {
  const [guidance, setGuidance] = useState<Guidance | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [problem, setProblem] = useState<LiveGuidance['problem']>(null);
  const [slept, setSlept] = useState<number | null>(null);
  const tracker = useRef<RideTracker | null>(null);

  useEffect(() => {
    if (!running) return;
    setProblem(null);
    if (!('geolocation' in navigator)) return setProblem('unsupported');
    const train = resumeTrain(it);
    const tr = new RideTracker(it, Date.now(), train ? { train } : {});
    tracker.current = tr;
    let lock: WakeLockSentinel | null = null;
    let gone = false;
    let last = Date.now();

    const tick = () => {
      const t = Date.now();
      if (t - last > SLEEP_MS) setSlept(Math.round((t - last) / 60_000));
      last = t;
      const g = tr.tick(t);
      setGuidance(g);
      setNow(t);
      const r: Resume = { trip: tripKey(it), train: g.train, t };
      try {
        sessionStorage.setItem(KEY, JSON.stringify(r));
      } catch {
        // Without storage only picking up after a reload is lost.
      }
    };
    const watch = navigator.geolocation.watchPosition(
      (p) => {
        setProblem(null);
        setSlept(null);
        tr.fix({
          t: Date.now(),
          at: [p.coords.longitude, p.coords.latitude],
          accuracyM: p.coords.accuracy,
        });
      },
      (e) => {
        // Anything else is a passing lack of signal, which guidance says by itself.
        if (e.code === e.PERMISSION_DENIED) setProblem('denied');
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 30_000 },
    );
    const stayOn = () =>
      void keepScreenOn().then((l) => {
        if (gone) void l?.release();
        else lock = l;
      });
    const seen = () => {
      if (document.visibilityState !== 'visible') return;
      // The browser drops the screen lock whenever the page is hidden.
      stayOn();
      tick();
    };
    stayOn();
    tick();
    const timer = setInterval(tick, 1000);
    document.addEventListener('visibilitychange', seen);
    return () => {
      gone = true;
      clearInterval(timer);
      navigator.geolocation.clearWatch(watch);
      document.removeEventListener('visibilitychange', seen);
      void lock?.release();
      tracker.current = null;
      setGuidance(null);
      setSlept(null);
    };
  }, [it, running]);

  const say = useCallback<LiveGuidance['say']>((what) => {
    const g = tracker.current?.say(what, Date.now());
    if (g) setGuidance(g);
  }, []);
  return { guidance, now, problem, slept, say };
}

/** How many times faster than real the simulated rider travels. */
export const SIM_SPEED = 20;
const SIM_STEP_MS = 100;

/** The same guidance fed by a made-up rider with made-up GPS, for Demo mode. */
export function useSimulatedGuidance(
  it: TransitItinerary,
  how: { scenario: SimScenario; profile: GpsProfile },
  running: boolean,
  hold: React.RefObject<boolean>,
): LiveGuidance {
  const { scenario, profile } = how;
  const [guidance, setGuidance] = useState<Guidance | null>(null);
  const [now, setNow] = useState(() => Date.parse(it.departAt));
  const tracker = useRef<RideTracker | null>(null);
  const clock = useRef(now);

  useEffect(() => {
    if (!running) return;
    const sim = simulateRide(it, { scenario, profile, seed: 7 });
    if (!sim) return;
    const tr = new RideTracker(it, sim.from);
    tracker.current = tr;
    let t = sim.from;
    let i = 0;
    const step = () => {
      // A prompt is heard to its end before the ride goes on.
      if (hold.current) return;
      t += SIM_SPEED * SIM_STEP_MS;
      const nap = sim.asleep.find(([a, b]) => t >= a && t <= b);
      if (nap) {
        t = nap[1] + 1;
        while ((sim.fixes[i]?.t ?? Infinity) <= t) i++;
      }
      for (let f = sim.fixes[i]; f && f.t <= t; f = sim.fixes[++i]) tr.fix(f);
      clock.current = t;
      setGuidance(tr.tick(t));
      setNow(t);
      if (t >= sim.to) clearInterval(timer);
    };
    const timer = setInterval(step, SIM_STEP_MS);
    return () => {
      clearInterval(timer);
      tracker.current = null;
      setGuidance(null);
    };
  }, [it, scenario, profile, running, hold]);

  const say = useCallback<LiveGuidance['say']>((what) => {
    const g = tracker.current?.say(what, clock.current);
    if (g) setGuidance(g);
  }, []);
  return { guidance, now, problem: null, slept: null, say };
}
