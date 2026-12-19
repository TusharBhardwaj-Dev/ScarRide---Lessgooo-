'use client';

import type { TicketRules } from '@scarride/config';
import {
  guideSteps,
  type GuideStep,
  type RideHelp,
  type StationEntrance,
  type TransitItinerary,
  type TransitLine,
  type TransitSource,
} from '@scarride/geo-core';
import { ArrowUpDown, Footprints, LogIn, LogOut, Ticket, TramFront } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { SourceChip } from '../SourceChip';
import { useDuration } from '../trip/RouteResults';
import { useClock, useDistance, useMoney } from '../trip/TransitResults';

const PREF = 'sr-first-timer';

/**
 * A metro trip as plain steps (R1). First-timer mode adds drawings, every stop on the way and
 * help when something goes wrong. It shows only what the trip and the operator's files say.
 */
export function TripGuide({
  it,
  sources,
  tickets,
  atStation = false,
}: {
  it: TransitItinerary;
  sources: TransitSource[];
  tickets?: TicketRules[] | undefined;
  /** Already at the first station: no walk there, and the train's time instead of a leaving time. */
  atStation?: boolean;
}) {
  const t = useTranslations('guide');
  const f = useFormatter();
  const clock = useClock();
  const dur = useDuration();
  const [firstTimer, setFirstTimer] = useState(true);
  useEffect(() => setFirstTimer(localStorage.getItem(PREF) !== '0'), []);
  const all = guideSteps(it);
  if (!all) return null;
  const steps = atStation ? all.filter((s) => s.kind !== 'enter') : all;
  const train = it.legs.find((l) => l.kind === 'ride')?.departAt.value ?? it.departAt;
  const rules = tickets?.[0];
  const day = (iso: string) => f.dateTime(new Date(iso), { dateStyle: 'medium' });

  return (
    <div data-testid="trip-guide" data-first-timer={firstTimer}>
      <p className="text-lg font-semibold" data-testid="guide-leave">
        {atStation
          ? t('trainLeaves', { time: clock(train) })
          : t('leave', { time: clock(it.departAt) })}
      </p>
      <p className="text-sm text-ink-muted">
        {atStation
          ? t('summaryStation', { time: clock(it.arriveAt) })
          : t('summary', {
              duration: dur(it.doorToDoor.totalSec.value ?? 0),
              time: clock(it.arriveAt),
            })}{' '}
        <SourceChip provenance={it.doorToDoor.totalSec.provenance} withLimitsLink={false} />
      </p>
      <label className="my-4 flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-line bg-surface px-3 py-2">
        <input
          type="checkbox"
          role="switch"
          checked={firstTimer}
          onChange={(e) => {
            setFirstTimer(e.target.checked);
            localStorage.setItem(PREF, e.target.checked ? '1' : '0');
          }}
          className="size-5"
          data-testid="first-timer"
        />
        <span>
          <span className="block font-medium">{t('firstTimer')}</span>
          <span className="block text-sm text-ink-muted">{t('firstTimerHelp')}</span>
        </span>
      </label>

      <ol className="list-none space-y-3 pl-0" data-testid="guide-steps">
        {steps.map((s, i) => (
          <li
            key={i}
            data-step={s.kind}
            className={`rounded-lg border border-line bg-surface ${firstTimer ? 'p-4' : 'p-3'}`}
          >
            <StepView s={s} n={i + 1} firstTimer={firstTimer} rules={rules} />
          </li>
        ))}
      </ol>

      <section className="mt-6 text-sm">
        <h3 className="text-base">{t('goodToKnow')}</h3>
        <ul>
          <li>{t('signsFirst')}</li>
          <li>{t('scheduled')}</li>
          {rules && !rules.photography && <li>{t('noPhotos')}</li>}
          {rules && (
            <li>
              {t('timeLimit', {
                max: rules.exitWithinMin,
                same: rules.sameStationExitWithinMin,
              })}
            </li>
          )}
          <li>{t(rules?.liftsToAllLevels ? 'liftsOperator' : 'liftsUnknown')}</li>
        </ul>
        <p className="text-xs text-ink-muted" data-testid="guide-sources">
          {sources.map((s) => s.attribution).join(' · ')}
          {rules && (
            <>
              {' '}
              {t('rulesFrom', { publisher: rules.publisher, date: day(rules.checkedOn) })}{' '}
              <a href={rules.url} target="_blank" rel="noreferrer" className="text-link underline">
                {t('rulesLink')}
              </a>
            </>
          )}
        </p>
      </section>
    </div>
  );
}

function StepView({
  s,
  n,
  firstTimer,
  rules,
}: {
  s: GuideStep;
  n: number;
  firstTimer: boolean;
  rules: TicketRules | undefined;
}) {
  const t = useTranslations('guide');
  const f = useFormatter();
  const clock = useClock();
  const dist = useDistance();
  const dur = useDuration();
  const money = useMoney();
  const title = (text: string) => (
    <p className={`m-0 font-semibold ${firstTimer ? 'text-lg' : ''}`}>
      <span className="text-ink-muted tabular-nums">{n}.</span> {text}
    </p>
  );
  const guideLink = (id: string | undefined, station: string) =>
    id && (
      <Link href={`/metro#${id}`} className="text-sm text-link underline">
        {t('stationGuide', { station })}
      </Link>
    );

  switch (s.kind) {
    case 'enter':
      return (
        <Row drawing={firstTimer && <EntranceSign e={s.entrance} way="in" />}>
          {title(
            s.walk
              ? t('walkTo', { distance: dist(s.walk.distanceM), station: s.station })
              : t('goInto', { station: s.station }),
          )}
          <p className="my-1">
            {s.entrance ? <EntranceText e={s.entrance} way="in" /> : t('anyEntrance')}
            {s.walk && ` ${t('about', { duration: dur(s.walk.sec) })}`}
          </p>
          {guideLink(s.stationId, s.station)}
        </Row>
      );
    case 'ticket':
      return (
        <Row
          drawing={
            firstTimer && (
              <Tile>
                <Ticket size={34} />
              </Tile>
            )
          }
        >
          {title(t('ticket', { station: s.to }))}
          <p className="my-1">
            {s.fare.value === null ? t('fareUnknown') : t('fare', { amount: money(s.fare.value) })}{' '}
            <SourceChip provenance={s.fare.provenance} withLimitsLink={false} />
          </p>
          {rules && (
            <>
              <p className="my-1">
                {t('buy', {
                  kinds: f.list(
                    rules.buy.map((b) => t(`buyKind.${b}`)),
                    { type: 'disjunction' },
                  ),
                })}
              </p>
              {firstTimer && (
                <p className="my-1">
                  {t('pay', {
                    ways: f.list(
                      rules.pay.map((p) => t(`payKind.${p}`)),
                      { type: 'disjunction' },
                    ),
                  })}{' '}
                  {t('keepTicket')}
                </p>
              )}
            </>
          )}
        </Row>
      );
    case 'platform':
      return (
        <Row
          drawing={firstTimer && <PlatformSign platform={s.board.platform} line={s.board.line} />}
        >
          {title(t('platform', { platform: s.board.platform }))}
          <BoardText board={s.board} />
        </Row>
      );
    case 'change':
      return (
        <Row
          drawing={firstTimer && <PlatformSign platform={s.board.platform} line={s.board.line} />}
        >
          {title(t('change', { station: s.station, platform: s.board.platform }))}
          {s.walkTo && (
            <p className="my-1">
              {t('changeWalk', {
                station: s.walkTo.station,
                distance: dist(s.walkTo.distanceM),
              })}
            </p>
          )}
          <BoardText board={s.board} />
          <p className="my-1">
            {t('changeMinutes', { count: s.minutes })}
            {firstTimer && ` ${t('changeSigns', { line: s.board.line.name })}`}
          </p>
        </Row>
      );
    case 'ride': {
      const alight = s.stops.at(-1) ?? '';
      const before = s.stops.at(-2);
      const list = <StopList stops={s.stops} line={s.line} />;
      return (
        <>
          {title(t('ride', { count: s.stops.length, station: alight }))}
          <p className="my-1">
            {t('arrives', { time: clock(s.arriveAt.value ?? '') })}{' '}
            <SourceChip provenance={s.arriveAt.provenance} withLimitsLink={false} />{' '}
            {before && t('getReady', { station: before })}
          </p>
          {firstTimer ? (
            list
          ) : (
            <details>
              <summary className="cursor-pointer text-sm text-link">{t('allStops')}</summary>
              {list}
            </details>
          )}
          {s.help && <Help h={s.help} alight={alight} open={firstTimer} rules={rules} />}
        </>
      );
    }
    case 'exit':
      return (
        <Row drawing={firstTimer && <EntranceSign e={s.entrance} way="out" />}>
          {title(t('exit', { station: s.station }))}
          <p className="my-1">
            {s.entrance ? <EntranceText e={s.entrance} way="out" /> : t('anyExit')}
          </p>
          {guideLink(s.stationId, s.station)}
        </Row>
      );
    case 'walk':
      return (
        <Row
          drawing={
            firstTimer && (
              <Tile>
                <Footprints size={34} />
              </Tile>
            )
          }
        >
          {title(t('walkOn', { distance: dist(s.walk.distanceM) }))}
          <p className="my-1">{t('about', { duration: dur(s.walk.sec) })}</p>
        </Row>
      );
  }
}

function BoardText({ board }: { board: Extract<GuideStep, { kind: 'platform' }>['board'] }) {
  const t = useTranslations('guide');
  const clock = useClock();
  return (
    <p className="my-1">
      {t(board.line.headsign ? 'takeTowards' : 'take', {
        line: board.line.name,
        towards: board.line.headsign ?? '',
        time: clock(board.departAt.value ?? ''),
      })}{' '}
      <SourceChip provenance={board.departAt.provenance} withLimitsLink={false} />
    </p>
  );
}

function EntranceText({ e, way }: { e: StationEntrance; way: 'in' | 'out' }) {
  const t = useTranslations('guide');
  const f = useFormatter();
  return (
    <span data-testid={`guide-entrance-${way}`}>
      {t(way === 'in' ? 'useEntrance' : 'useExit', {
        arm: e.arm,
        kinds: f.list(e.kinds.map((k) => t(`kind.${k}`))),
      })}
    </span>
  );
}

/** What to do after a missed stop or a train the wrong way, from the platform list. */
function Help({
  h,
  alight,
  open,
  rules,
}: {
  h: RideHelp;
  alight: string;
  open: boolean;
  rules: TicketRules | undefined;
}) {
  const t = useTranslations('guide');
  const f = useFormatter();
  const back = (b: NonNullable<RideHelp['missed']>) =>
    t('turnBack', {
      stop: b.stop,
      platform: f.list(b.platforms, { type: 'disjunction' }),
      towards: b.towards,
    });
  return (
    <div className="mt-2 text-sm" data-testid="ride-help">
      <p className="my-1">
        {t('firstStop', { station: h.firstStop })}
        {h.lastStation && ` ${t('lastStation', { station: alight })}`}
      </p>
      {(h.missed || h.wrongWay) && (
        <details open={open}>
          <summary className="min-h-6 cursor-pointer text-link">{t('goesWrong')}</summary>
          <ul className="mt-1 mb-0 list-none space-y-2 pl-0">
            {h.missed && (
              <li data-testid="help-missed">
                <strong>{t('missed')}</strong> {back(h.missed)}
                {rules?.overtravelPaysDifference && ` ${t('payDifference')}`}
              </li>
            )}
            {h.wrongWay && (
              <li data-testid="help-wrong-way">
                <strong>{t('wrongWay', { station: h.wrongWay.stop })}</strong> {back(h.wrongWay)}
              </li>
            )}
          </ul>
        </details>
      )}
    </div>
  );
}

// --- Drawings. Each repeats the text beside it, so screen readers skip them. ---------------

function Row({ drawing, children }: { drawing: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-start gap-4">
      {drawing}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

function Tile({ children }: { children: ReactNode }) {
  return (
    <div
      aria-hidden
      className="grid size-20 shrink-0 place-items-center rounded-lg border-2 border-line bg-surface-2"
    >
      {children}
    </div>
  );
}

const Stairs = ({ rail }: { rail?: boolean }) => (
  <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M2 17h4v-4h4V9h4V5h4" />
    {rail && <path d="M2 11 12 2" />}
  </svg>
);

function EntranceSign({ e, way }: { e: StationEntrance | undefined; way: 'in' | 'out' }) {
  const Way = way === 'in' ? LogIn : LogOut;
  if (!e)
    return (
      <Tile>
        <Way size={34} />
      </Tile>
    );
  return (
    <div
      aria-hidden
      className="flex size-20 shrink-0 flex-col items-center justify-center rounded-lg bg-primary text-on-primary"
    >
      <span className="flex items-center gap-1.5 text-3xl leading-none font-bold">
        {e.arm}
        <Way size={20} />
      </span>
      <span className="mt-2 flex gap-1">
        {e.kinds.includes('lift') && <ArrowUpDown size={18} />}
        {e.kinds.includes('escalator') && <Stairs rail />}
        {e.kinds.includes('stairs') && <Stairs />}
      </span>
    </div>
  );
}

const lineColours = (line: TransitLine) => ({
  backgroundColor: line.color ?? 'var(--sr-primary)',
  color: line.color ? (line.textColor ?? '#FFFFFF') : 'var(--sr-on-primary)',
});

function PlatformSign({ platform, line }: { platform: string; line: TransitLine }) {
  return (
    <div
      aria-hidden
      className="flex size-20 shrink-0 items-center justify-center gap-1 rounded-lg text-4xl font-bold"
      style={lineColours(line)}
    >
      {platform}
      <TramFront size={24} />
    </div>
  );
}

/** Every stop on the ride, in order, with the one to get off at marked in words and shape. */
function StopList({ stops, line }: { stops: string[]; line: TransitLine }) {
  const t = useTranslations('guide');
  return (
    <ol
      className="my-2 ml-2 list-none border-l-4 pl-0"
      style={{ borderColor: line.color ?? 'var(--sr-line)' }}
      data-testid="guide-stops"
    >
      {stops.map((s, i) => {
        const last = i === stops.length - 1;
        return (
          <li key={s} className={`relative py-1 pl-5 ${last ? 'font-semibold' : ''}`}>
            <span
              aria-hidden
              className={`absolute top-1/2 -left-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-ink ${last ? 'size-4 bg-ink' : 'size-3 bg-surface'}`}
            />
            {last ? t('getOffHere', { station: s }) : s}
          </li>
        );
      })}
    </ol>
  );
}
