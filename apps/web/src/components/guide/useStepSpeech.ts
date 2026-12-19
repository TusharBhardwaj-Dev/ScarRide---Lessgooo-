import type { TicketRules } from '@scarride/config';
import type { GuideStep, StationEntrance } from '@scarride/geo-core';
import { useFormatter, useTranslations } from 'next-intl';
import { useLiftList } from '../trip/LiftInfo';
import { useClock } from '../trip/TransitResults';

/**
 * One step as a voice says it: the same facts as on the screen, in short sentences, with
 * units written out ("450 metres", not "450 m").
 */
export function useStepSpeech() {
  const t = useTranslations('guide');
  const f = useFormatter();
  const clock = useClock();
  const liftList = useLiftList();

  const unit = (n: number, u: 'meter' | 'kilometer' | 'minute') =>
    f.number(n, { style: 'unit', unit: u, unitDisplay: 'long', maximumFractionDigits: 1 });
  const far = (m: number) =>
    m < 1000 ? unit(Math.round(m / 10) * 10, 'meter') : unit(m / 1000, 'kilometer');
  const about = (sec: number) =>
    t('about', { duration: unit(Math.max(1, Math.round(sec / 60)), 'minute') });
  const door = (e: StationEntrance, way: 'useEntrance' | 'useExit') =>
    t(way, { arm: e.arm, kinds: f.list(e.kinds.map((k) => t(`kind.${k}`))) });
  const board = (b: Extract<GuideStep, { kind: 'platform' }>['board']) =>
    t(b.line.headsign ? 'takeTowards' : 'take', {
      line: b.line.name,
      towards: b.line.headsign ?? '',
      time: clock(b.departAt.value ?? ''),
    });

  const parts = (s: GuideStep, rules?: TicketRules): (string | false | undefined)[] => {
    switch (s.kind) {
      case 'enter':
        return [
          s.walk
            ? t('walkTo', { distance: far(s.walk.distanceM), station: s.station })
            : t('goInto', { station: s.station }),
          s.walk && about(s.walk.sec),
          s.walk?.steps && t('walkSteps'),
          s.entrance
            ? door(s.entrance, 'useEntrance')
            : s.lifts
              ? liftList(s.station, s.lifts)
              : t('anyEntrance'),
        ];
      case 'ticket':
        return [
          t('ticket', { station: s.to }),
          s.fare.value === null ? t('fareUnknown') : t('say.fare', { rupees: s.fare.value }),
          rules &&
            t('buy', {
              kinds: f.list(
                rules.buy.map((b) => t(`buyKind.${b}`)),
                { type: 'disjunction' },
              ),
            }),
        ];
      case 'platform':
        return [t('platform', { platform: s.board.platform }), board(s.board)];
      case 'change':
        return [
          t('change', { station: s.station, platform: s.board.platform }),
          s.walkTo &&
            t('changeWalk', { station: s.walkTo.station, distance: far(s.walkTo.distanceM) }),
          board(s.board),
          t('changeMinutes', { count: s.minutes }),
          s.lift && t('changeLift'),
        ];
      case 'ride': {
        const before = s.stops.at(-2);
        return [
          t('ride', { count: s.stops.length, station: s.stops.at(-1) ?? '' }),
          s.help && t('firstStop', { station: s.help.firstStop }),
          before && t('getReady', { station: before }),
        ];
      }
      case 'exit':
        return [
          t('exit', { station: s.station }),
          s.entrance
            ? door(s.entrance, 'useExit')
            : s.lifts
              ? liftList(s.station, s.lifts)
              : t('anyExit'),
        ];
      case 'walk':
        return [
          t('walkOn', { distance: far(s.walk.distanceM) }),
          about(s.walk.sec),
          s.walk.steps && t('walkSteps'),
        ];
    }
  };

  return (s: GuideStep, rules?: TicketRules) =>
    parts(s, rules)
      .filter((x): x is string => !!x)
      // Titles have no full stop on the screen; a voice needs the pause.
      .map((x) => (/[.?!।]$/.test(x) ? x : `${x}${t('say.stop')}`))
      .join(' ');
}
