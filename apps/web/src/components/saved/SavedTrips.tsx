'use client';

import {
  canTrack,
  guideSteps,
  istDate,
  nextTrips,
  timetableEnded,
  type TransitItinerary,
} from '@scarride/geo-core';
import { ListOrdered, Navigation, RotateCcw, Trash2, TriangleAlert } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { savePages } from '@/lib/saved/pages';
import {
  deleteTimetable,
  deleteTrip,
  listTimetables,
  listTrips,
  metroOnly,
  PLAN_AGAIN,
  putTrip,
  saveTimetable,
  timetableOffers,
  type Choice,
  type PlanAgain,
  type SavedTimetable,
  type SavedTrip,
  type TimetableOffer,
} from '@/lib/saved/store';
import { GuideDialog, openGuide } from '../guide/GuideButton';
import { SourceChip } from '../SourceChip';
import { LiftInfo } from '../trip/LiftInfo';
import { LiveRide } from '../trip/LiveRide';
import { LegStrip, Steps, useClock, useMoney } from '../trip/TransitResults';

/** After this long without a check, train times may have changed. */
const OLD_MS = 30 * 86_400_000;
/** A trip stays on top for a while after it should have ended, in case of delays. */
const OVER_MS = 30 * 60_000;
const SHOWN = 3;

const button =
  'inline-flex min-h-9 items-center gap-1.5 rounded-md border border-line px-3 text-sm font-medium hover:bg-surface-2';
const primary =
  'inline-flex min-h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-on-primary';

const isOld = (x: SavedTimetable, now: number) =>
  !timetableEnded(x.data, now) && now - x.checkedAt > OLD_MS;

const firstRide = (it: TransitItinerary) => it.legs.find((l) => l.kind === 'ride');

export function SavedTrips({ apiUrl }: { apiUrl: string }) {
  const t = useTranslations('saved');
  const locale = useLocale();
  const [trips, setTrips] = useState<SavedTrip[] | null>(null);
  const [tables, setTables] = useState<SavedTimetable[]>([]);
  const [offers, setOffers] = useState<TimetableOffer[] | null>(null);
  const [broken, setBroken] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    const [a, b] = await Promise.all([listTrips(), listTimetables()]);
    setTrips(a);
    setTables(b);
    return { trips: a, tables: b };
  }, []);

  // With a connection: fetch a changed timetable, and keep this page ready for use without one.
  const check = useCallback(
    async (have: { trips: SavedTrip[]; tables: SavedTimetable[] }) => {
      if (!navigator.onLine || (!have.trips.length && !have.tables.length)) return;
      if (have.trips.length) void savePages(locale);
      try {
        const list = await timetableOffers(apiUrl);
        setOffers(list);
        for (const tt of have.tables) {
          const offer = list.find((o) => o.area === tt.id);
          if (offer) await saveTimetable(apiUrl, offer);
        }
        setTables(await listTimetables());
      } catch {
        // No connection after all: the saved copy stays, with the date of its last check.
      }
    },
    [apiUrl, locale],
  );

  useEffect(() => {
    const start = () => void load().then(check, () => setBroken(true));
    start();
    const tick = setInterval(() => setNow(Date.now()), 30_000);
    const seen = () => {
      if (document.visibilityState === 'visible') setNow(Date.now());
    };
    window.addEventListener('online', start);
    document.addEventListener('visibilitychange', seen);
    return () => {
      clearInterval(tick);
      window.removeEventListener('online', start);
      document.removeEventListener('visibilitychange', seen);
    };
  }, [load, check]);

  if (broken) return <p role="alert">{t('broken')}</p>;
  if (!trips) return <p className="text-ink-muted">{t('loading')}</p>;

  return (
    <>
      {trips.length === 0 ? (
        <p data-testid="no-saved-trips">
          {t('none')} <Link href="/">{t('planOne')}</Link>
        </p>
      ) : (
        <ul className="list-none space-y-4 pl-0" data-testid="saved-trips">
          {trips.map((trip) => (
            <TripCard
              key={trip.id}
              trip={trip}
              table={tables.find(
                (x) =>
                  trip.mode === 'live' &&
                  trip.sources.some((s) => s.id === x.data.feed) &&
                  metroOnly(trip.it),
              )}
              offer={offers?.find((o) => o.id === trip.regionId)}
              now={now}
              onChoose={(chosen) => putTrip({ ...trip, chosen }).then(load)}
              onGetTimetable={(o) => saveTimetable(apiUrl, o).then(load)}
              onRemove={() => void deleteTrip(trip.id).then(load)}
            />
          ))}
        </ul>
      )}
      {tables.length > 0 && (
        <section aria-labelledby="timetables-title">
          <h2 id="timetables-title">{t('timetables')}</h2>
          <ul className="list-none space-y-3 pl-0">
            {tables.map((x) => (
              <Timetable
                key={x.id}
                x={x}
                now={now}
                onRemove={() => void deleteTimetable(x.id).then(load)}
              />
            ))}
          </ul>
        </section>
      )}
      <p className="mt-6 text-sm text-ink-muted">{t('privacy')}</p>
    </>
  );
}

function TripCard({
  trip,
  table,
  offer,
  now,
  onChoose,
  onGetTimetable,
  onRemove,
}: {
  trip: SavedTrip;
  table: SavedTimetable | undefined;
  offer: TimetableOffer | undefined;
  now: number;
  onChoose: (c: Choice) => Promise<unknown>;
  onGetTimetable: (o: TimetableOffer) => Promise<unknown>;
  onRemove: () => void;
}) {
  const t = useTranslations('saved');
  const lang = useLocale() === 'hi' ? 'hi' : 'en';
  const f = useFormatter();
  const clock = useClock();
  const money = useMoney();
  const [open, setOpen] = useState<Choice | null>(null);
  const [live, setLive] = useState<TransitItinerary | null>(null);
  const liveButton = useRef<HTMLButtonElement>(null);

  const running = (it: TransitItinerary) => Date.parse(it.arriveAt) + OVER_MS > now;
  const current: Choice | null =
    trip.chosen && running(trip.chosen.it)
      ? trip.chosen
      : running(trip.it)
        ? { it: trip.it, atStation: false }
        : null;

  const when = (iso: string) =>
    istDate(Date.parse(iso)) === istDate(now)
      ? clock(iso)
      : t('dayTime', {
          day: f.dateTime(new Date(iso), {
            weekday: 'short',
            day: 'numeric',
            month: 'short',
            timeZone: 'Asia/Kolkata',
          }),
          time: clock(iso),
        });

  function steps(c: Choice) {
    openGuide();
    setOpen(c);
    void onChoose(c).catch(() => {});
  }

  return (
    <li
      className="max-w-none rounded-lg border border-line bg-surface p-4"
      data-testid="saved-trip"
    >
      <h2 className="m-0 text-lg">{t('fromTo', { from: trip.from.name, to: trip.to.name })}</h2>
      <p className="my-1 text-sm text-ink-muted">
        {t('savedOn', {
          city: trip.regionName[lang],
          date: f.dateTime(new Date(trip.savedAt), { dateStyle: 'medium' }),
        })}
      </p>
      <LegStrip it={trip.it} />
      <LiftInfo it={trip.it} />

      {current ? (
        <div className="mt-3" data-testid="current-trip">
          <p className="m-0 font-semibold">
            {current.atStation
              ? t('trainAt', { time: when(firstRide(current.it)?.departAt.value ?? '') })
              : t('leaveAt', { time: when(current.it.departAt) })}{' '}
            <span className="font-normal">
              · {t('arriveAt', { time: clock(current.it.arriveAt) })}
            </span>{' '}
            <SourceChip
              provenance={current.it.doorToDoor.totalSec.provenance}
              withLimitsLink={false}
            />
          </p>
          {guideSteps(current.it) ? (
            <button
              type="button"
              className={`mt-2 ${primary}`}
              onClick={() => steps(current)}
              data-testid="open-saved"
            >
              <ListOrdered aria-hidden size={15} />
              {t('openSteps')}
            </button>
          ) : (
            <Steps it={current.it} />
          )}
          {canTrack(current.it) && !live && (
            <button
              ref={liveButton}
              type="button"
              className={`mt-2 ml-2 ${button}`}
              onClick={() => setLive(current.it)}
              data-testid="start-live-ride"
            >
              <Navigation aria-hidden size={15} />
              {t('guidance')}
            </button>
          )}
        </div>
      ) : (
        <p className="mt-3 mb-0" data-testid="trip-over">
          {t('wasFor', { time: when(trip.it.departAt) })}
        </p>
      )}

      {live && (
        <LiveRide
          it={live}
          demo={trip.mode === 'demo'}
          onClose={() => {
            setLive(null);
            requestAnimationFrame(() => liveButton.current?.focus());
          }}
        />
      )}

      {table ? (
        <NextTrains trip={trip} table={table} now={now} when={when} onSteps={steps} />
      ) : (
        <NoTimetable trip={trip} offer={offer} onGet={onGetTimetable} />
      )}

      {trip.it.fare.value !== null && (
        <p className="mt-3 mb-0 text-sm">
          {t('fareThen', { amount: money(trip.it.fare.value) })}{' '}
          <SourceChip provenance={trip.it.fare.provenance} withLimitsLink={false} />
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Link
          href="/"
          className={`${button} no-underline`}
          onClick={() => {
            const again: PlanAgain = {
              regionId: trip.regionId,
              from: trip.from,
              to: trip.to,
              lift: !!trip.it.lift,
            };
            sessionStorage.setItem(PLAN_AGAIN, JSON.stringify(again));
          }}
          data-testid="plan-again"
        >
          <RotateCcw aria-hidden size={15} />
          {t('planAgain')}
        </Link>
        <button
          type="button"
          className={button}
          onClick={() => {
            if (window.confirm(t('removeTripAsk'))) onRemove();
          }}
          data-testid="remove-trip"
        >
          <Trash2 aria-hidden size={15} />
          {t('remove')}
        </button>
      </div>

      {open && (
        <GuideDialog
          it={open.it}
          atStation={open.atStation}
          sources={trip.sources}
          tickets={trip.tickets}
          onClose={() => setOpen(null)}
        />
      )}
    </li>
  );
}

/** The same trip on the next trains, worked out on the phone from the saved timetable. */
function NextTrains({
  trip,
  table,
  now,
  when,
  onSteps,
}: {
  trip: SavedTrip;
  table: SavedTimetable;
  now: number;
  when: (iso: string) => string;
  onSteps: (c: Choice) => void;
}) {
  const t = useTranslations('saved');
  const f = useFormatter();
  const clock = useClock();
  const [atStation, setAtStation] = useState(false);
  const ended = timetableEnded(table.data, now);
  const minute = Math.floor(now / 60_000);
  const next = useMemo(
    () => nextTrips(trip.it, table.data, { afterMs: minute * 60_000, atStation, limit: SHOWN }),
    [trip.it, table, minute, atStation],
  );
  const note = ended
    ? t('cannotEnded')
    : next === null
      ? t('cannotMatch')
      : next.length === 0
        ? t('noTrains')
        : null;

  return (
    <div className="mt-4" data-testid="next-trains">
      <h3 className="m-0 text-base">{t('nextTrains')}</h3>
      {!ended && next && (
        <div className="my-2 flex flex-wrap gap-2" role="group" aria-label={t('whereNow')}>
          {[false, true].map((x) => (
            <button
              key={String(x)}
              type="button"
              aria-pressed={atStation === x}
              onClick={() => setAtStation(x)}
              className={`min-h-8 rounded-full border px-3 py-1 text-left text-sm ${atStation === x ? 'border-primary bg-primary text-on-primary' : 'border-line hover:bg-surface-2'}`}
              data-testid={x ? 'at-station' : 'at-start'}
            >
              {x
                ? t('atStation', { station: firstRide(trip.it)?.from.name ?? '' })
                : t('atStart', { place: trip.from.name })}
            </button>
          ))}
        </div>
      )}
      {note ? (
        <p className="my-1 text-sm">{note}</p>
      ) : (
        <>
          {isOld(table, now) && (
            <p className="my-2 flex items-start gap-1.5 text-sm font-medium" data-testid="old-note">
              <TriangleAlert aria-hidden size={16} className="mt-0.5 shrink-0" />
              {t('old', { date: f.dateTime(new Date(table.checkedAt), { dateStyle: 'medium' }) })}
            </p>
          )}
          <ul className="my-0 list-none space-y-2 pl-0">
            {next?.map((it) => {
              const ride = firstRide(it);
              const train = ride?.departAt.value ?? '';
              return (
                <li
                  key={it.id}
                  className="flex items-center justify-between gap-2 rounded-md border border-line px-3 py-2"
                  data-testid="next-train"
                >
                  <span className="text-sm tabular-nums">
                    <span className="block font-semibold">
                      {atStation
                        ? t('trainAt', { time: when(train) })
                        : t('leaveAt', { time: when(it.departAt) })}
                    </span>
                    <span className="block text-ink-muted">
                      {!atStation && `${t('trainAt', { time: clock(train) })} · `}
                      {t('platform', { platform: ride?.from.platform ?? '' })} ·{' '}
                      {t('arriveAt', { time: clock(it.arriveAt) })}
                    </span>
                  </span>
                  <button
                    type="button"
                    className={`shrink-0 ${button}`}
                    onClick={() => onSteps({ it, atStation })}
                    aria-label={t('stepsFor', { time: clock(train) })}
                  >
                    {t('steps')}
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="mt-2 mb-0 text-xs text-ink-muted">
            <SourceChip provenance="scheduled" withLimitsLink={false} />{' '}
            {t(atStation ? 'basisStation' : 'basisStart')}
          </p>
        </>
      )}
    </div>
  );
}

/** Says plainly why there are no next trains, and offers the timetable where there is one. */
function NoTimetable({
  trip,
  offer,
  onGet,
}: {
  trip: SavedTrip;
  offer: TimetableOffer | undefined;
  onGet: (o: TimetableOffer) => Promise<unknown>;
}) {
  const t = useTranslations('saved');
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  if (trip.mode === 'live' && metroOnly(trip.it) && offer)
    return (
      <p className="mt-3 mb-0 text-sm">
        {t('noTimetable')}{' '}
        <button
          type="button"
          className={button}
          disabled={state === 'busy'}
          onClick={() => {
            setState('busy');
            onGet(offer).catch(() => setState('failed'));
          }}
          data-testid="get-timetable"
        >
          {t('getTimetable', { size: Math.ceil(offer.bytes / 1000) })}
        </button>
        {state === 'failed' && <span role="alert"> {t('getFailed')}</span>}
      </p>
    );
  return (
    <p className="mt-3 mb-0 text-sm text-ink-muted" data-testid="only-this-trip">
      {t(trip.mode === 'demo' ? 'onlyDemo' : metroOnly(trip.it) ? 'onlyThis' : 'onlyThisLicence')}
    </p>
  );
}

function Timetable({ x, now, onRemove }: { x: SavedTimetable; now: number; onRemove: () => void }) {
  const t = useTranslations('saved');
  const f = useFormatter();
  const date = (d: number | string) => f.dateTime(new Date(d), { dateStyle: 'medium' });
  const ended = timetableEnded(x.data, now);
  const old = isOld(x, now);
  return (
    <li
      className="max-w-none rounded-lg border border-line bg-surface p-4 text-sm"
      data-testid="saved-timetable"
      data-state={ended ? 'ended' : old ? 'old' : 'current'}
    >
      <p className="m-0 font-semibold">{x.data.publisher}</p>
      <p className="my-1">
        {t('tableFacts', {
          size: Math.ceil(x.bytes / 1000),
          saved: date(x.savedAt),
          dated: date(x.data.feedDate),
          checked: date(x.checkedAt),
        })}
      </p>
      {(ended || old) && (
        <p className="my-1 flex items-start gap-1.5 font-medium" role="status">
          <TriangleAlert aria-hidden size={16} className="mt-0.5 shrink-0" />
          {ended ? t('ended', { date: date(x.data.to) }) : t('old', { date: date(x.checkedAt) })}
        </p>
      )}
      <p className="my-1 text-xs text-ink-muted">{x.data.attribution}</p>
      <button
        type="button"
        className={button}
        onClick={() => {
          if (window.confirm(t('removeTableAsk'))) onRemove();
        }}
        data-testid="remove-timetable"
      >
        <Trash2 aria-hidden size={15} />
        {t('removeTable')}
      </button>
    </li>
  );
}
