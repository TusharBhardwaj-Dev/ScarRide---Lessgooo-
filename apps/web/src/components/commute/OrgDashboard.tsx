'use client';

import type { Organization, OrgShift, OrgShuttle } from '@scarride/geo-core';
import { Plus, Trash2 } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  getDashboard,
  publishSchedule,
  ScheduleError,
  type Dashboard,
  type ScheduleProblem,
} from '@/lib/commute';
import { requestSession } from '@/lib/maps/api';
import { TripApiError } from '@/lib/trip/api';
import { SourceChip } from '../SourceChip';
import { PlaceInput } from '../trip/PlaceInput';

const field = 'mt-1 block h-11 w-full rounded-md border border-line bg-bg px-3 text-sm';
const button =
  'inline-flex min-h-11 items-center gap-1.5 rounded-md border border-line px-3 text-sm hover:bg-surface-2';
const cell = 'border-b border-line px-3 py-2 text-left';
/** The key stays in this tab only. */
const OPEN = 'sr-org-admin';

type Draft = Pick<Organization, 'gate' | 'shifts'> & {
  shuttles: (Omit<OrgShuttle, 'trips'> & { to: string; from: string })[];
};
const draftOf = (o: Organization): Draft => ({
  gate: o.gate,
  shifts: o.shifts,
  shuttles: o.shuttles.map(({ trips, ...s }) => {
    const lines = (d: 'to' | 'from') =>
      trips
        .filter((x) => x.direction === d)
        .map((x) => x.times.join(' '))
        .join('\n');
    return { ...s, to: lines('to'), from: lines('from') };
  }),
});
/** One line per trip, one time per stop: "07:00 07:22 07:40". */
const tripsOf = (text: string, direction: 'to' | 'from') =>
  text
    .split('\n')
    .map((l) => l.split(/[\s,]+/).filter(Boolean))
    .filter((times) => times.length > 0)
    .map((times) => ({ direction, times: times.map((x) => x.padStart(5, '0')) }));
const newId = () => crypto.randomUUID().slice(0, 8);

/** For the organization itself: seats against people, staggered hours, and its timetable. */
export function OrgDashboard({
  apiUrl,
  demoKey,
}: {
  apiUrl: string;
  demoKey?: string | undefined;
}) {
  const t = useTranslations('orgAdmin');
  const [login, setLogin] = useState({ code: '', key: '' });
  const [data, setData] = useState<Dashboard | null>(null);
  const [state, setState] = useState<'' | 'busy' | 'unknown-org' | 'too-many' | 'failed'>('');

  async function open(code: string, key: string) {
    setState('busy');
    try {
      setData(await getDashboard(apiUrl, code, key));
      setLogin({ code, key });
      sessionStorage.setItem(OPEN, JSON.stringify({ code, key }));
      setState('');
    } catch (err) {
      const c = err instanceof TripApiError ? err.code : '';
      setState(c === 'unknown-org' ? 'unknown-org' : c === 'rate-limited' ? 'too-many' : 'failed');
    }
  }
  const first = useRef(open);
  useEffect(() => {
    const kept = JSON.parse(sessionStorage.getItem(OPEN) ?? 'null') as typeof login | null;
    if (kept) void first.current(kept.code, kept.key);
  }, []);

  if (!data)
    return (
      <form
        className="max-w-md space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void open(login.code, login.key);
        }}
        data-testid="org-login"
      >
        <label className="block text-sm font-medium">
          {t('code')}
          <input
            value={login.code}
            onChange={(e) => setLogin({ ...login, code: e.target.value })}
            autoComplete="off"
            required
            className={field}
          />
        </label>
        <label className="block text-sm font-medium">
          {t('key')}
          <input
            type="password"
            value={login.key}
            onChange={(e) => setLogin({ ...login, key: e.target.value })}
            autoComplete="off"
            required
            className={field}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            disabled={state === 'busy'}
            className="h-11 rounded-md bg-primary px-5 font-semibold text-on-primary disabled:opacity-70"
          >
            {t('open')}
          </button>
          {demoKey && (
            <button
              type="button"
              className={button}
              onClick={() => void open('DEMOCAMPUS', demoKey)}
              data-testid="open-demo-org"
            >
              {t('openDemo')}
            </button>
          )}
        </div>
        <p role="alert" className="text-danger empty:hidden">
          {state && state !== 'busy' && t(`problem.${state}`)}
        </p>
      </form>
    );
  return (
    <div className="space-y-8">
      <section className="flex flex-wrap items-center gap-3">
        <h2 className="!my-0">{data.org.name}</h2>
        {data.org.demo && <SourceChip provenance="demo" withLimitsLink={false} />}
        <span className="text-sm">
          {t('code')}: <code>{data.org.code}</code>
        </span>
        <button
          type="button"
          className={button}
          onClick={() => {
            sessionStorage.removeItem(OPEN);
            setLogin({ code: '', key: '' });
            setData(null);
          }}
        >
          {t('close')}
        </button>
      </section>
      <Report data={data} />
      <Editor
        key={data.org.updatedAt}
        apiUrl={apiUrl}
        org={data.org}
        publish={async (s) => setData(await publishSchedule(apiUrl, login.code, login.key, s))}
      />
    </div>
  );
}

function Report({ data }: { data: Dashboard }) {
  const t = useTranslations('orgAdmin');
  const f = useFormatter();
  const { arrivals, shifts, stagger } = data.report;
  const top = Math.max(1, ...arrivals.map((a) => a.people));
  const name = (id: string) => data.org.shifts.find((s) => s.id === id)?.name ?? id;
  return (
    <section className="space-y-4" data-testid="org-report">
      <h2>{t('seatsTitle')}</h2>
      {shifts.length === 0 && <p>{t('noShifts')}</p>}
      {shifts.length > 0 && (
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={t('seatsTitle')}>
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className={cell}>{t('shift')}</th>
                <th className={cell}>{t('people')}</th>
                <th className={cell}>{t('seats')}</th>
                <th className={cell}>{t('short')}</th>
              </tr>
            </thead>
            <tbody>
              {shifts.map((s) => (
                <tr key={s.shift.id}>
                  <td className={cell}>
                    {s.shift.name}, {s.shift.start}
                  </td>
                  <td className={cell}>{f.number(s.shift.people)}</td>
                  <td className={cell}>{f.number(s.seats)}</td>
                  <td className={cell}>{f.number(s.short)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {arrivals.length > 0 && (
        <>
          <h2>{t('arrivalsTitle')}</h2>
          <p className="text-sm text-ink-muted">{t('arrivalsNote')}</p>
          <ul className="!list-none space-y-1 !p-0 text-sm" data-testid="org-arrivals">
            {arrivals.map((a) => (
              <li key={a.at} className="flex items-center gap-3">
                <span className="w-12 tabular-nums">{a.at}</span>
                <span className="h-4 flex-1">
                  <span
                    aria-hidden
                    className="block h-full rounded-r-sm bg-primary"
                    style={{ width: `${Math.max(1, (a.people / top) * 100)}%` }}
                  />
                </span>
                <span className="w-14 text-right tabular-nums">{f.number(a.people)}</span>
              </li>
            ))}
          </ul>
          <p data-testid="org-stagger">
            {stagger
              ? t('stagger', {
                  people: f.number(stagger.people),
                  shift: name(stagger.shiftId),
                  start: stagger.start,
                  now: f.number(stagger.peakNow),
                  then: f.number(stagger.peakThen),
                })
              : t('noStagger')}
          </p>
        </>
      )}
    </section>
  );
}

function Editor({
  apiUrl,
  org,
  publish,
}: {
  apiUrl: string;
  org: Organization;
  publish: (s: Pick<Organization, 'gate' | 'shifts' | 'shuttles'>) => Promise<void>;
}) {
  const t = useTranslations('orgAdmin');
  const lang = useLocale() === 'hi' ? 'hi' : 'en';
  const f = useFormatter();
  const [d, setD] = useState(() => draftOf(org));
  const [state, setState] = useState<'' | 'busy' | 'failed' | 'bad'>('');
  const [problems, setProblems] = useState<ScheduleProblem[]>([]);
  const session = useRef<Promise<string | null> | null>(null);
  const getSession = async () => {
    session.current ??= requestSession(apiUrl, { region: org.region, exclude: ['G'] }).then(
      (s) => s.sessionId,
      () => null,
    );
    const sessionId = await session.current;
    if (!sessionId) session.current = null;
    return sessionId ? { sessionId } : null;
  };
  const shift = (i: number, x: Partial<OrgShift>) =>
    setD({ ...d, shifts: d.shifts.map((s, j) => (j === i ? { ...s, ...x } : s)) });
  const shuttle = (i: number, x: Partial<Draft['shuttles'][number]>) =>
    setD({ ...d, shuttles: d.shuttles.map((s, j) => (j === i ? { ...s, ...x } : s)) });
  const weekday = (i: number) =>
    // 2026-12-20 was a Sunday.
    f.dateTime(new Date(Date.UTC(2026, 11, 20 + i, 6)), { weekday: 'short', timeZone: 'UTC' });

  async function send(e: FormEvent) {
    e.preventDefault();
    setState('busy');
    setProblems([]);
    try {
      await publish({
        gate: d.gate,
        shifts: d.shifts,
        shuttles: d.shuttles.map(({ to, from, ...s }) => ({
          ...s,
          trips: [...tripsOf(to, 'to'), ...tripsOf(from, 'from')],
        })),
      });
      setState('');
    } catch (err) {
      if (err instanceof ScheduleError) setProblems(err.problems);
      setState(err instanceof TripApiError && err.status === 400 ? 'bad' : 'failed');
    }
  }

  return (
    <form onSubmit={(e) => void send(e)} className="space-y-5" data-testid="org-editor">
      <h2>{t('editTitle')}</h2>
      <p className="text-sm text-ink-muted">{t('editNote')}</p>
      {d.shifts.map((s, i) => (
        <fieldset key={s.id} className="rounded-lg border border-line p-3">
          <legend className="px-1 text-sm font-semibold">{t('shiftN', { n: i + 1 })}</legend>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <label className="col-span-2 text-sm font-medium sm:col-span-1">
              {t('name')}
              <input
                required
                maxLength={80}
                value={s.name}
                onChange={(e) => shift(i, { name: e.target.value })}
                className={field}
              />
            </label>
            <label className="text-sm font-medium">
              {t('start')}
              <input
                type="time"
                required
                value={s.start}
                onChange={(e) => shift(i, { start: e.target.value })}
                className={field}
              />
            </label>
            <label className="text-sm font-medium">
              {t('end')}
              <input
                type="time"
                required
                value={s.end}
                onChange={(e) => shift(i, { end: e.target.value })}
                className={field}
              />
            </label>
            <label className="text-sm font-medium">
              {t('people')}
              <input
                type="number"
                min={0}
                max={100000}
                required
                value={s.people}
                onChange={(e) => shift(i, { people: Number(e.target.value) })}
                className={field}
              />
            </label>
          </div>
          <button
            type="button"
            className={`${button} mt-3`}
            onClick={() => setD({ ...d, shifts: d.shifts.filter((_, j) => j !== i) })}
          >
            <Trash2 aria-hidden size={15} />
            {t('remove', { name: s.name || t('shiftN', { n: i + 1 }) })}
          </button>
        </fieldset>
      ))}
      <button
        type="button"
        className={button}
        onClick={() =>
          setD({
            ...d,
            shifts: [
              ...d.shifts,
              { id: newId(), name: '', start: '09:00', end: '17:00', people: 0 },
            ],
          })
        }
        data-testid="add-shift"
      >
        <Plus aria-hidden size={15} />
        {t('addShift')}
      </button>

      {d.shuttles.map((s, i) => (
        <fieldset key={s.id} className="space-y-3 rounded-lg border border-line p-3">
          <legend className="px-1 text-sm font-semibold">{t('shuttleN', { n: i + 1 })}</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-medium">
              {t('name')}
              <input
                required
                maxLength={80}
                value={s.name}
                onChange={(e) => shuttle(i, { name: e.target.value })}
                className={field}
              />
            </label>
            <label className="text-sm font-medium">
              {t('seats')}
              <input
                type="number"
                min={1}
                max={200}
                required
                value={s.seats}
                onChange={(e) => shuttle(i, { seats: Number(e.target.value) })}
                className={field}
              />
            </label>
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label={t('days')}>
            {[1, 2, 3, 4, 5, 6, 0].map((day) => (
              <label
                key={day}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-line px-2.5 text-sm"
              >
                <input
                  type="checkbox"
                  checked={s.days.includes(day)}
                  onChange={(e) =>
                    shuttle(i, {
                      days: e.target.checked
                        ? [...s.days, day].sort()
                        : s.days.filter((x) => x !== day),
                    })
                  }
                />
                {weekday(day)}
              </label>
            ))}
          </div>
          <div>
            <p className="text-sm font-medium">{t('stops')}</p>
            <ol className="list-decimal space-y-1 pl-5 text-sm">
              {s.stops.map((stop, j) => (
                <li key={`${stop.name}-${j}`}>
                  {stop.name}
                  {j < s.stops.length - 1 && (
                    <button
                      type="button"
                      className="ml-2 min-h-8 px-2 text-link underline"
                      onClick={() => shuttle(i, { stops: s.stops.filter((_, k) => k !== j) })}
                    >
                      {t('remove', { name: stop.name })}
                    </button>
                  )}
                </li>
              ))}
            </ol>
            <PlaceInput
              label={t('addStop')}
              placeholder={t('addStopHint')}
              value={null}
              onChange={(p) =>
                p &&
                shuttle(i, {
                  // New stops go in before the gate, where every shuttle ends.
                  stops: [
                    ...s.stops.slice(0, -1),
                    { name: p.name.slice(0, 80), at: p.location },
                    ...s.stops.slice(-1),
                  ],
                })
              }
              apiUrl={apiUrl}
              getSession={getSession}
              near={d.gate.at}
              lang={lang}
              onSessionError={() => (session.current = null)}
              testId={`stop-${i}`}
            />
          </div>
          {(['to', 'from'] as const).map((dir) => (
            <label key={dir} className="block text-sm font-medium">
              {t(dir === 'to' ? 'tripsTo' : 'tripsFrom', { n: s.stops.length })}
              <textarea
                rows={4}
                value={s[dir]}
                onChange={(e) => shuttle(i, { [dir]: e.target.value })}
                className="mt-1 block w-full rounded-md border border-line bg-bg px-3 py-2 font-mono text-sm"
                spellCheck={false}
              />
            </label>
          ))}
          <button
            type="button"
            className={button}
            onClick={() => setD({ ...d, shuttles: d.shuttles.filter((_, j) => j !== i) })}
          >
            <Trash2 aria-hidden size={15} />
            {t('remove', { name: s.name || t('shuttleN', { n: i + 1 }) })}
          </button>
        </fieldset>
      ))}
      <button
        type="button"
        className={button}
        onClick={() =>
          setD({
            ...d,
            shuttles: [
              ...d.shuttles,
              {
                id: newId(),
                name: '',
                seats: 30,
                days: [1, 2, 3, 4, 5],
                stops: [d.gate],
                to: '',
                from: '',
              },
            ],
          })
        }
      >
        <Plus aria-hidden size={15} />
        {t('addShuttle')}
      </button>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={state === 'busy'}
          className="h-11 rounded-md bg-primary px-5 font-semibold text-on-primary disabled:opacity-70"
          data-testid="org-publish"
        >
          {t('publish')}
        </button>
        <span className="text-sm text-ink-muted">
          {t('published', {
            at: f.dateTime(new Date(org.updatedAt), { dateStyle: 'medium', timeStyle: 'short' }),
          })}
        </span>
      </div>
      <div role="alert" className="text-danger empty:hidden" data-testid="org-problems">
        {(state === 'failed' || state === 'bad') && (
          <p className="!text-danger">{t(state === 'bad' ? 'problem.bad' : 'problem.notSaved')}</p>
        )}
        {problems.length > 0 && (
          <ul>
            {problems.map((p, i) => (
              <li key={i} className="!text-danger">
                {p.where}: {t(`fault.${p.problem}`)}
              </li>
            ))}
          </ul>
        )}
      </div>
    </form>
  );
}
