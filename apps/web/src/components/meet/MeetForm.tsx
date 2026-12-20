'use client';

import { UserPlus, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { byState } from '@/lib/cities';
import { demoNow, readReplay } from '@/lib/demo/replay';
import { requestSession } from '@/lib/maps/api';
import {
  findMeeting,
  istInputToIso,
  istNowInput,
  TripApiError,
  type MeetResult,
} from '@/lib/trip/api';
import { SourceChip } from '../SourceChip';
import { PlaceInput, type ChosenPlace } from '../trip/PlaceInput';
import { useDuration } from '../trip/RouteResults';
import { LegStrip, useClock, useMoney } from '../trip/TransitResults';
import type { RegionOption } from '../trip/TripPlanner';

const MAX = 4;

export function MeetForm({
  apiUrl,
  regions,
  defaultRegionId,
}: {
  apiUrl: string;
  regions: RegionOption[];
  defaultRegionId: string;
}) {
  const t = useTranslations('meet');
  const trip = useTranslations('trip');
  const lang = useLocale() === 'hi' ? 'hi' : 'en';
  const clock = useClock();
  const dur = useDuration();
  const money = useMoney();
  const [regionId, setRegionId] = useState(defaultRegionId);
  const [people, setPeople] = useState<(ChosenPlace | null)[]>([null, null]);
  const [when, setWhen] = useState(() => istNowInput(30));
  // A city chosen before this code runs stands.
  const city = useRef<HTMLSelectElement>(null);
  useLayoutEffect(() => {
    if (city.current) setRegionId(city.current.value);
  }, []);
  const [found, setFound] = useState<MeetResult | null>(null);
  const [state, setState] = useState<
    '' | 'finding' | 'missing' | 'outside' | 'too-many' | 'failed'
  >('');
  const [copied, setCopied] = useState(-1);
  const session = useRef<{ region: string; id: Promise<string | null> } | null>(null);
  const region = regions.find((r) => r.id === regionId);

  // Public transport comes from open data, so only the open map service is asked (ADR-002).
  const getSession = useCallback(async () => {
    if (session.current?.region !== regionId)
      session.current = {
        region: regionId,
        id: requestSession(apiUrl, { region: regionId, exclude: ['G'] }).then(
          (s) => s.sessionId,
          () => null,
        ),
      };
    const sessionId = await session.current.id;
    if (!sessionId) session.current = null;
    return sessionId ? { sessionId } : null;
  }, [apiUrl, regionId]);

  async function find(e: FormEvent) {
    e.preventDefault();
    const places = people.flatMap((p) => (p ? [p] : []));
    if (places.length < 2) return setState('missing');
    setState('finding');
    setFound(null);
    setCopied(-1);
    const at = readReplay() ? new Date(demoNow()).toISOString() : istInputToIso(when);
    for (let attempt = 0; attempt < 2; attempt++) {
      const s = await getSession();
      if (!s) return setState('failed');
      try {
        setFound(await findMeeting(apiUrl, { ...s, origins: places.map((p) => p.location), at }));
        return setState('');
      } catch (err) {
        const code = err instanceof TripApiError ? err.code : '';
        if (code === 'session-expired' && attempt === 0) {
          session.current = null;
          continue;
        }
        return setState(
          code === 'outside-region' ? 'outside' : code === 'rate-limited' ? 'too-many' : 'failed',
        );
      }
    }
  }

  const names = people.flatMap((p) => (p ? [p.name] : []));
  async function copy(i: number) {
    const o = found?.options[i];
    if (!o) return;
    const text = [
      found?.mode === 'demo' ? t('demoMark') : '',
      t('copyTitle', { place: o.point.name[lang] ?? o.point.name.en }),
      ...o.trips.map((it, j) =>
        t('copyRow', {
          from: names[j] ?? '',
          leave: clock(it.departAt),
          arrive: clock(it.arriveAt),
        }),
      ),
    ];
    const ok = await navigator.clipboard.writeText(text.filter(Boolean).join('\n')).then(
      () => true,
      () => false,
    );
    setCopied(ok ? i : -1);
  }

  return (
    <div className="space-y-5">
      <form onSubmit={(e) => void find(e)} className="space-y-3" data-testid="meet-form" noValidate>
        <label className="block text-sm font-medium">
          {trip('city')}
          <select
            ref={city}
            value={regionId}
            onChange={(e) => {
              setRegionId(e.target.value);
              setPeople([null, null]);
              setFound(null);
            }}
            className="mt-1 block h-11 w-full rounded-md border border-line bg-bg px-3"
            data-testid="meet-region"
          >
            {byState(regions).map(([state, cities]) => (
              <optgroup key={state} label={cities[0]?.state[lang] ?? state}>
                {cities.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name[lang]}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        {people.map((p, i) => (
          <div key={i} className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <PlaceInput
                label={t('person', { n: i + 1 })}
                placeholder={trip('fromPlaceholder')}
                value={p}
                onChange={(x) => setPeople((all) => all.map((y, j) => (j === i ? x : y)))}
                apiUrl={apiUrl}
                getSession={getSession}
                {...(region ? { near: region.center } : {})}
                lang={lang}
                onSessionError={() => (session.current = null)}
                testId={`meet-${i}`}
              />
            </div>
            {people.length > 2 && (
              <button
                type="button"
                onClick={() => setPeople((all) => all.filter((_, j) => j !== i))}
                className="grid size-11 place-items-center rounded-md hover:bg-surface-2"
                aria-label={t('removePerson', { n: i + 1 })}
              >
                <X aria-hidden size={17} />
              </button>
            )}
          </div>
        ))}
        {people.length < MAX && (
          <button
            type="button"
            onClick={() => setPeople((all) => [...all, null])}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-line px-3 text-sm hover:bg-surface-2"
            data-testid="meet-add"
          >
            <UserPlus aria-hidden size={16} />
            {t('addPerson')}
          </button>
        )}
        <label className="block text-sm font-medium">
          {t('when')}
          <input
            type="datetime-local"
            value={when}
            onChange={(e) => setWhen(e.target.value)}
            className="mt-1 block h-11 max-w-full rounded-md border border-line bg-bg px-3"
          />
          <span className="text-xs font-normal text-ink-muted">{trip('istNote')}</span>
        </label>
        <button
          type="submit"
          disabled={state === 'finding'}
          className="h-11 rounded-md bg-primary px-5 font-semibold text-on-primary disabled:opacity-70"
          data-testid="meet-find"
        >
          {state === 'finding' ? t('finding') : t('find')}
        </button>
        <p role="alert" className="text-danger empty:hidden">
          {state && state !== 'finding' && t(`problem.${state}`)}
        </p>
      </form>

      <div aria-live="polite" className="space-y-3">
        {found && found.options.length === 0 && (
          <p data-testid="meet-none">{found.mode === 'off' ? t('noTimetables') : t('none')}</p>
        )}
        {found?.options.map((o, i) => (
          <section
            key={o.point.id}
            className="space-y-3 rounded-lg border border-line bg-surface p-4"
            data-testid="meet-option"
          >
            <h2 className="!mt-0">{o.point.name[lang] ?? o.point.name.en}</h2>
            <p className="text-sm">
              {t('spread', { longest: dur(o.longestMin * 60), shortest: dur(o.shortestMin * 60) })}
            </p>
            <ul className="!list-none space-y-3 !p-0">
              {o.trips.map((it, j) => (
                <li key={j} className="border-t border-line pt-2">
                  <p className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-semibold">{names[j]}</span>
                    {dur(it.doorToDoor.totalSec.value ?? 0)}, {clock(it.departAt)} →{' '}
                    {clock(it.arriveAt)}
                    {it.fare.value !== null && `, ${money(it.fare.value)}`}
                    <SourceChip
                      provenance={it.doorToDoor.totalSec.provenance}
                      withLimitsLink={false}
                    />
                  </p>
                  <LegStrip it={it} />
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => void copy(i)}
              className="min-h-11 rounded-md border border-line px-3 text-sm font-medium hover:bg-surface-2"
            >
              {copied === i ? t('copied') : t('copy')}
            </button>
          </section>
        ))}
        {!!found?.options.length && <p className="text-sm text-ink-muted">{t('how')}</p>}
      </div>
    </div>
  );
}
