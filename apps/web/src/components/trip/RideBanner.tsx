'use client';

import {
  isUrgent,
  type Guidance,
  type RideMoment,
  type RidePrompt,
  type StationEntrance,
  type TurnBack,
} from '@scarride/geo-core';
import {
  BellRing,
  Footprints,
  MapPin,
  Signpost,
  TramFront,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useClock, useDistance } from './TransitResults';

const ICON: Record<RidePrompt['kind'], LucideIcon> = {
  walk: Footprints,
  wait: TramFront,
  ride: TramFront,
  'next-stop': BellRing,
  'get-off': BellRing,
  missed: TriangleAlert,
  'wrong-way': TriangleAlert,
  'off-line': TriangleAlert,
  'check-signs': Signpost,
  exit: Footprints,
  arrive: MapPin,
};

/** What to do next, in large type; red when it can't wait. */
export function RideBanner({
  prompt,
  title,
  detail,
  testId,
}: {
  prompt: RidePrompt;
  title: string;
  detail: string;
  testId: string;
}) {
  const urgent = isUrgent(prompt);
  const Icon = ICON[prompt.kind];
  return (
    <div
      className={`mt-3 flex min-h-24 items-start gap-3 rounded-lg p-3 ${urgent ? 'bg-danger text-bg' : 'bg-primary text-on-primary'}`}
      aria-live="polite"
      data-testid={testId}
      data-urgent={urgent}
    >
      <Icon aria-hidden size={26} className="mt-0.5 shrink-0" />
      <div className="min-w-0 wrap-anywhere">
        <p className="m-0 text-xl leading-tight font-bold">{title}</p>
        {detail && <p className="m-0 mt-1 text-sm">{detail}</p>}
      </div>
    </div>
  );
}

/** The stops of a ride: the ones behind filled, the one to get off at larger. */
export function StopStrip({ ride }: { ride: RideMoment['ride'] | Guidance['ride'] }) {
  return (
    <div className="mt-2 flex h-4 items-center gap-1" aria-hidden>
      {ride?.stops.map((s, i) => (
        <span
          key={s}
          className={`rounded-full border border-ink-muted ${i === ride.stops.length - 1 ? 'size-4' : 'h-2 grow'}`}
          style={i <= ride.at ? { backgroundColor: ride.line.color ?? 'var(--sr-primary)' } : {}}
        />
      ))}
    </div>
  );
}

/** The prompt in words. A voice gets its units written out. */
export function useWords() {
  const t = useTranslations('demoRide');
  const guide = useTranslations('guide');
  const f = useFormatter();
  const clock = useClock();
  const short = useDistance();

  return (p: RidePrompt, how: 'screen' | 'voice'): { title: string; detail: string } => {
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
      b.platforms.length
        ? guide('turnBack', {
            stop: b.stop,
            platform: f.list(b.platforms, { type: 'disjunction' }),
            towards: b.towards,
          })
        : t('turnBackAnywhere', { stop: b.stop, towards: b.towards });
    switch (p.kind) {
      case 'walk':
        return {
          title: guide('walkTo', { distance: far(p.distanceM), station: p.station }),
          detail: door(p.entrance, 'useEntrance'),
        };
      case 'wait': {
        const { platform, line, departAt } = p.board;
        const way = { line: line.name, towards: line.headsign ?? '' };
        const take = departAt.value
          ? guide('takeTowards', { ...way, time: clock(departAt.value) })
          : t('takeNext', way);
        return {
          title: platform ? guide('platform', { platform }) : t('waitHere'),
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
      case 'off-line':
        return {
          title: t('offLine', { line: p.line }),
          detail: t('offLineHelp', { station: p.station }),
        };
      case 'check-signs':
        return {
          title: t('checkSigns'),
          detail: p.about
            ? t('checkSignsAbout', { station: p.station, time: clock(p.about) })
            : t('checkSignsFor', { station: p.station }),
        };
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
