'use client';

import { Bus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  getOrg,
  planCommute,
  readMembership,
  saveMembership,
  type CommuteResult,
  type OrgView,
} from '@/lib/commute';
import { requestSession } from '@/lib/maps/api';
import { istNowInput, TripApiError } from '@/lib/trip/api';
import { SourceChip } from '../SourceChip';
import { PlaceInput, type ChosenPlace } from '../trip/PlaceInput';
import { LegStrip, useClock, useMoney } from '../trip/TransitResults';

const field = 'mt-1 block h-11 w-full rounded-md border border-line bg-bg px-3';

/** Tomorrow, or Monday when tomorrow is at the weekend. */
function nextWorkday(): string {
  const d = new Date(`${istNowInput(24 * 60).slice(0, 10)}T12:00:00Z`);
  const add = { 6: 2, 0: 1 }[d.getUTCDay()] ?? 0;
  return new Date(d.getTime() + add * 86_400_000).toISOString().slice(0, 10);
}

/** Members of an organization plan their way to work against its shifts and shuttles (R17). */
export function Commute({ apiUrl }: { apiUrl: string }) {
  const t = useTranslations('commute');
  const trip = useTranslations('trip');
  const lang = useLocale() === 'hi' ? 'hi' : 'en';
  const clock = useClock();
  const money = useMoney();
  const given = useSearchParams().get('code');
  const [code, setCode] = useState('');
  const [org, setOrg] = useState<OrgView | null>(null);
  const [shiftId, setShiftId] = useState('');
  const [home, setHome] = useState<ChosenPlace | null>(null);
  const [direction, setDirection] = useState<'to' | 'from'>('to');
  const [date, setDate] = useState(nextWorkday);
  const [found, setFound] = useState<CommuteResult | null>(null);
  const [state, setState] = useState<
    '' | 'busy' | 'unknown-org' | 'missing' | 'outside' | 'too-many' | 'failed'
  >('');
  const session = useRef<Promise<string | null> | null>(null);

  const problem = (err: unknown) => {
    const c = err instanceof TripApiError ? err.code : '';
    setState(
      c === 'unknown-org'
        ? 'unknown-org'
        : c === 'outside-region'
          ? 'outside'
          : c === 'rate-limited'
            ? 'too-many'
            : 'failed',
    );
  };

  const join = useCallback(
    async (c: string, kept?: { shiftId?: string; home?: ChosenPlace }) => {
      setState('busy');
      try {
        const o = await getOrg(apiUrl, c);
        const shift = o.shifts.find((s) => s.id === kept?.shiftId) ?? o.shifts[0];
        setOrg(o);
        setShiftId(shift?.id ?? '');
        if (kept?.home) setHome(kept.home);
        session.current = null;
        setState('');
        saveMembership({ ...kept, code: o.code });
      } catch (err) {
        problem(err);
      }
    },
    [apiUrl],
  );
  useEffect(() => {
    const kept = readMembership();
    const c = given ?? kept?.code;
    if (!c) return;
    setCode(c);
    void join(c, kept?.code === c.toUpperCase() ? kept : undefined);
  }, [given, join]);

  const region = org?.region;
  // Places and timetables are open data, so only the open map service is asked (ADR-002).
  const getSession = useCallback(async () => {
    session.current ??= requestSession(apiUrl, {
      ...(region ? { region } : {}),
      exclude: ['G'],
    }).then(
      (s) => s.sessionId,
      () => null,
    );
    const sessionId = await session.current;
    if (!sessionId) session.current = null;
    return sessionId ? { sessionId } : null;
  }, [apiUrl, region]);

  async function find(e: FormEvent) {
    e.preventDefault();
    if (!org || !home || !shiftId) return setState('missing');
    setState('busy');
    setFound(null);
    saveMembership({ code: org.code, shiftId, home });
    for (let attempt = 0; attempt < 2; attempt++) {
      const s = await getSession();
      if (!s) return setState('failed');
      try {
        const b = { ...s, home: home.location, shiftId, direction, date };
        setFound(await planCommute(apiUrl, org.code, b));
        return setState('');
      } catch (err) {
        if (err instanceof TripApiError && err.code === 'session-expired' && attempt === 0) {
          session.current = null;
          continue;
        }
        return problem(err);
      }
    }
  }

  const said = (
    <p role="alert" className="text-danger empty:hidden" data-testid="commute-problem">
      {state && state !== 'busy' && t(`problem.${state}`)}
    </p>
  );

  if (!org)
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (code.trim()) void join(code);
        }}
        className="max-w-md space-y-3"
        data-testid="join-form"
      >
        <label className="block text-sm font-medium">
          {t('code')}
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            autoCapitalize="characters"
            autoComplete="off"
            maxLength={20}
            className={`${field} uppercase`}
          />
        </label>
        <button
          type="submit"
          disabled={state === 'busy'}
          className="h-11 rounded-md bg-primary px-5 font-semibold text-on-primary disabled:opacity-70"
        >
          {t('join')}
        </button>
        {said}
        <p className="text-sm text-ink-muted">{t('codeNote')}</p>
      </form>
    );

  const near = org.gate.at;
  return (
    <div className="space-y-5">
      <section className="rounded-lg border border-line bg-surface p-4" data-testid="org-card">
        <h2 className="!mt-0">
          {org.name} {org.demo && <SourceChip provenance="demo" withLimitsLink={false} />}
        </h2>
        <p className="text-sm">{org.gate.name}</p>
        <button
          type="button"
          className="mt-2 min-h-11 rounded-md border border-line px-3 text-sm hover:bg-surface-2"
          onClick={() => {
            saveMembership(null);
            setOrg(null);
            setFound(null);
            setHome(null);
            setCode('');
          }}
          data-testid="leave-org"
        >
          {t('leave')}
        </button>
      </section>
      {org.shifts.length === 0 ? (
        <p>{t('noSchedule')}</p>
      ) : (
        <form onSubmit={(e) => void find(e)} className="space-y-3" data-testid="commute-form">
          <fieldset className="flex flex-wrap gap-2">
            <legend className="text-sm font-medium">{t('direction')}</legend>
            {(['to', 'from'] as const).map((d) => (
              <label
                key={d}
                className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-line px-3 text-sm"
              >
                <input
                  type="radio"
                  name="direction"
                  checked={direction === d}
                  onChange={() => setDirection(d)}
                />
                {t(d)}
              </label>
            ))}
          </fieldset>
          <PlaceInput
            label={t('home')}
            placeholder={trip('fromPlaceholder')}
            value={home}
            onChange={setHome}
            apiUrl={apiUrl}
            getSession={getSession}
            near={near}
            lang={lang}
            onSessionError={() => (session.current = null)}
            testId="commute-home"
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm font-medium">
              {t('shift')}
              <select
                value={shiftId}
                onChange={(e) => setShiftId(e.target.value)}
                className={field}
                data-testid="commute-shift"
              >
                {org.shifts.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}, {s.start} – {s.end}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm font-medium">
              {t('date')}
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className={field}
              />
            </label>
          </div>
          <button
            type="submit"
            disabled={state === 'busy'}
            className="h-11 rounded-md bg-primary px-5 font-semibold text-on-primary disabled:opacity-70"
            data-testid="commute-find"
          >
            {state === 'busy' ? t('finding') : t('find')}
          </button>
          {said}
        </form>
      )}
      <div aria-live="polite" className="space-y-3">
        {found && found.options.length === 0 && <p>{t('none')}</p>}
        {found?.options.map((o, i) => (
          <section
            key={i}
            className="space-y-2 rounded-lg border border-line bg-surface p-4"
            data-testid="commute-option"
            data-kind={o.kind}
          >
            <p className="flex flex-wrap items-center gap-2 font-semibold">
              {t('leaveArrive', { leave: clock(o.leaveAt), arrive: clock(o.arriveAt) })}
              <SourceChip
                provenance={
                  found.mode === 'demo'
                    ? 'demo'
                    : (o.itinerary?.doorToDoor.totalSec.provenance ?? 'estimated')
                }
                withLimitsLink={false}
              />
            </p>
            <p className="text-sm">{t(`kind.${o.kind}`)}</p>
            {o.kind === 'transit-shuttle' && direction === 'to' && o.itinerary && (
              <LegStrip it={o.itinerary} />
            )}
            {o.shuttle && (
              <p className="flex items-start gap-2 text-sm" data-testid="shuttle-ride">
                <Bus aria-hidden size={17} className="mt-0.5 shrink-0" />
                <span>
                  {t('ride', {
                    name: o.shuttle.shuttle.name,
                    board: o.shuttle.board.name,
                    leave: clock(o.shuttle.departAt),
                    alight: o.shuttle.alight.name,
                    arrive: clock(o.shuttle.arriveAt),
                  })}
                  {o.walkMin !== undefined && <> {t('walk', { min: o.walkMin })}</>}
                </span>
              </p>
            )}
            {o.itinerary && !(o.kind === 'transit-shuttle' && direction === 'to') && (
              <LegStrip it={o.itinerary} />
            )}
            {o.itinerary?.fare.value != null && (
              <p className="text-sm">{t('fare', { fare: money(o.itinerary.fare.value) })}</p>
            )}
          </section>
        ))}
        {found && !found.transitKnown && (
          <p className="text-sm text-ink-muted">{t('noTimetables')}</p>
        )}
        {found && found.options.some((o) => o.shuttle) && (
          <p className="text-sm text-ink-muted">{t('how')}</p>
        )}
      </div>
    </div>
  );
}
