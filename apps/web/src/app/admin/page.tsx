import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  DemoForm,
  FlagForm,
  HazardForm,
  OrgForm,
  RemoveOrgForm,
} from '@/components/admin/AdminForms';
import { Page } from '@/components/Page';
import { adminFetch, getRegions, isAdmin } from '@/lib/server';

export const dynamic = 'force-dynamic';

type Mode = 'live' | 'demo' | 'off';
interface Console {
  appMode: 'live' | 'demo';
  demoOpen: boolean;
  lasting: boolean;
  ignored: string[];
  capabilities: {
    capability: string;
    partner: boolean;
    configured: Mode;
    effective: Mode;
    regions: { id: string; configured: Mode; effective: Mode }[];
  }[];
  changed: { capability: string; region: string | null; mode: Mode }[];
  agreements: {
    id: string;
    provider: string;
    use: string;
    status: 'open-licence' | 'signed' | 'needed' | 'ended';
    terms: string;
    url?: string;
    checkedOn?: string;
    expires?: string;
    quotas?: string;
    owner: string;
    warning: 'expired' | 'soon' | null;
  }[];
  audit: {
    intact: boolean;
    entries: { n: number; at: string; action: string; detail: string; reason: string }[];
  };
}
interface Hazard {
  id: string;
  regionId: string;
  kind: 'waterlogging' | 'closure' | 'crowd';
  at: [number, number];
  reportedAt: string;
  state: 'waiting' | 'shown' | 'refused';
  count: number;
}
interface Org {
  code: string;
  name: string;
  region: string;
  shifts: number;
  shuttles: number;
  updatedAt: string;
  demo: boolean;
}
interface Count {
  ok: number;
  refused: number;
  failed: number;
  times: number[];
}
interface Health {
  engines: { name: string; ok: boolean; ms: number }[];
}
interface Usage {
  insights: object;
  timeSteps: number[];
  days: {
    date: string;
    requests: Record<string, Count>;
    cities: Record<string, number>;
    partners: Record<string, Count>;
    errors?: Record<string, number>;
  }[];
}

export async function generateMetadata() {
  return { title: (await getTranslations('console'))('title'), robots: { index: false } };
}

const load = async <T,>(path: string): Promise<T | null> => {
  const res = await adminFetch(path).catch(() => null);
  return res?.ok ? ((await res.json()) as T) : null;
};

/** The time by which 95 of 100 answers were there, as the upper edge of its group. */
function p95(c: Count, steps: number[]): number | null {
  const all = c.times.reduce((a, b) => a + b, 0);
  let seen = 0;
  for (const [i, n] of c.times.entries()) {
    seen += n;
    if (seen >= all * 0.95) return steps[i] ?? null;
  }
  return null;
}
function total(days: Usage['days'], of: 'requests' | 'partners') {
  const out = new Map<string, Count>();
  for (const d of days)
    for (const [k, c] of Object.entries(d[of])) {
      const had = out.get(k) ?? { ok: 0, refused: 0, failed: 0, times: [] };
      out.set(k, {
        ok: had.ok + c.ok,
        refused: had.refused + c.refused,
        failed: had.failed + c.failed,
        times: c.times.map((n, i) => n + (had.times[i] ?? 0)),
      });
    }
  return [...out].sort((a, b) => b[1].ok - a[1].ok);
}

const cell = 'border-b border-line px-3 py-2 text-left align-top';

/** Admin console (brief §9.3). Role-restricted; every change is written to the audit log. */
export default async function AdminPage() {
  if (!(await isAdmin())) notFound();
  const t = await getTranslations('console');
  const f = await getFormatter();
  const lang = (await getLocale()) === 'hi' ? 'hi' : 'en';
  const [c, hazards, orgs, usage, health] = await Promise.all([
    load<Console>('/v1/admin/console'),
    load<Hazard[]>('/v1/admin/hazards'),
    load<Org[]>('/v1/admin/orgs'),
    load<Usage>('/v1/admin/usage'),
    load<Health>('/v1/admin/health'),
  ]);
  if (!c)
    return (
      <Page title={t('title')}>
        <p>{t('apiDown')}</p>
      </Page>
    );
  const { regions } = getRegions();
  const city = (id: string) => regions.find((r) => r.id === id)?.name[lang] ?? id;
  const cities = regions.map((r) => ({ id: r.id, name: r.name[lang] }));
  const when = (iso: string) =>
    f.dateTime(new Date(iso), { dateStyle: 'medium', timeStyle: 'short' });
  const week = usage?.days.slice(-7) ?? [];
  const requests = total(week, 'requests');
  const partners = total(week, 'partners');
  const opened = new Map<string, number>();
  for (const d of week)
    for (const [id, n] of Object.entries(d.cities)) opened.set(id, (opened.get(id) ?? 0) + n);
  const errors = new Map<string, number>();
  for (const d of week)
    for (const [k, n] of Object.entries(d.errors ?? {})) errors.set(k, (errors.get(k) ?? 0) + n);
  const open = (hazards ?? []).filter((h) => h.state !== 'refused');
  const sections = [
    'flags',
    'agreements',
    'hazards',
    'orgs',
    'health',
    'usage',
    ...(c.appMode === 'demo' ? (['demo'] as const) : []),
    'audit',
  ] as const;

  return (
    <Page title={t('title')} note={t('note')}>
      <nav aria-label={t('title')}>
        <ul className="!list-none flex flex-wrap gap-x-4 gap-y-2 !p-0 text-sm">
          {sections.map((s) => (
            <li key={s} className="!mt-0">
              <a href={`#${s}`}>{t(`${s}.title`)}</a>
            </li>
          ))}
          <li className="!mt-0">
            <Link href="/admin/maps">{t('mapStatus')}</Link>
          </li>
        </ul>
      </nav>
      {!c.lasting && <p className="mt-4 rounded-md border border-line p-3">{t('notLasting')}</p>}
      {c.ignored.length > 0 && (
        <div className="mt-4 rounded-md border border-line p-3">
          <p>{t('ignored')}</p>
          <ul>
            {c.ignored.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </div>
      )}

      <section id="flags">
        <h2>{t('flags.title')}</h2>
        <p>{t('flags.about')}</p>
        <div
          className="my-3 overflow-x-auto"
          tabIndex={0}
          role="region"
          aria-label={t('flags.title')}
        >
          <table className="w-full text-sm" data-testid="flag-table">
            <thead>
              <tr>
                <th className={cell}>{t('capability')}</th>
                <th className={cell}>{t('now')}</th>
                <th className={cell}>{t('inCities')}</th>
              </tr>
            </thead>
            <tbody>
              {c.capabilities.map((x) => (
                <tr key={x.capability} data-capability={x.capability}>
                  <td className={cell}>
                    {t(`cap.${x.capability}`)}
                    {x.partner && (
                      <span className="block text-xs text-ink-muted">{t('needsPartner')}</span>
                    )}
                  </td>
                  <td className={cell}>{t(`mode.${x.effective}`)}</td>
                  <td className={cell}>
                    {x.regions.map((r) => (
                      <span key={r.id} className="block">
                        {city(r.id)}: {t(`mode.${r.effective}`)}
                      </span>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <FlagForm
          capabilities={c.capabilities.map((x) => ({
            id: x.capability,
            name: t(`cap.${x.capability}`),
          }))}
          cities={cities}
          demo={c.appMode === 'demo'}
        />
      </section>

      <section id="agreements">
        <h2>{t('agreements.title')}</h2>
        <p>{t('agreements.about')}</p>
        <ul className="!list-none space-y-3 !p-0" data-testid="agreements">
          {c.agreements.map((a) => (
            <li key={a.id} className="rounded-md border border-line p-3 text-sm">
              <strong>{a.provider}</strong>: {t(`status.${a.status}`)}
              {a.warning && <span className="text-danger"> {t(`warning.${a.warning}`)}</span>}
              <span className="block">{a.use}</span>
              <span className="block text-ink-muted">
                {a.terms}
                {a.quotas && ` ${a.quotas}.`}
              </span>
              <span className="block text-ink-muted">
                {t('owner')}: {a.owner}
                {a.expires && `, ${t('expires')}: ${a.expires}`}
                {a.checkedOn && `, ${t('checkedOn')}: ${a.checkedOn}`}
              </span>
              {a.url && (
                <a href={a.url} target="_blank" rel="noopener noreferrer">
                  {t('termsLink')}
                </a>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section id="hazards">
        <h2>{t('hazards.title')}</h2>
        <p>{t('hazards.about')}</p>
        {open.length === 0 ? (
          <p data-testid="no-hazards">{t('none')}</p>
        ) : (
          <ul className="!list-none space-y-3 !p-0" data-testid="hazard-queue">
            {open.map((h) => (
              <li key={h.id} className="rounded-md border border-line p-3 text-sm">
                <strong>{t(`hazard.${h.kind}`)}</strong>, {city(h.regionId)}, {when(h.reportedAt)}
                <span className="block text-ink-muted">
                  {t('reports', { n: h.count })}, {h.at[1].toFixed(4)}, {h.at[0].toFixed(4)},{' '}
                  {t(`hazardState.${h.state}`)}
                </span>
                <HazardForm id={h.id} waiting={h.state === 'waiting'} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section id="orgs">
        <h2>{t('orgs.title')}</h2>
        <p>{t('orgs.about')}</p>
        <ul className="!list-none space-y-3 !p-0" data-testid="org-list">
          {(orgs ?? []).map((o) => (
            <li key={o.code} className="rounded-md border border-line p-3 text-sm">
              <strong>{o.name}</strong>, {city(o.region)}, {t('code')}: <code>{o.code}</code>
              <span className="block text-ink-muted">
                {t('orgSize', { shifts: o.shifts, shuttles: o.shuttles })}, {when(o.updatedAt)}
              </span>
              {!o.demo && <RemoveOrgForm code={o.code} name={o.name} />}
            </li>
          ))}
        </ul>
        <h3 className="mt-5 mb-2 font-semibold">{t('newOrg')}</h3>
        <OrgForm cities={cities} />
      </section>

      <section id="health">
        <h2>{t('health.title')}</h2>
        <p>{t('health.about')}</p>
        <ul data-testid="engines">
          {(health?.engines ?? []).map((e) => (
            <li key={e.name} data-ok={e.ok}>
              {e.name}: {e.ok ? t('health.up', { ms: e.ms }) : t('health.down')}
            </li>
          ))}
        </ul>
        {errors.size > 0 && (
          <p data-testid="browser-errors">
            {t('health.errors')}: {[...errors].map(([k, n]) => `${k} ${n}`).join(', ')}
          </p>
        )}
      </section>

      <section id="usage">
        <h2>{t('usage.title')}</h2>
        <p>{t('usage.about', { mode: t(`mode.${c.appMode}`) })}</p>
        {requests.length === 0 ? (
          <p>{t('none')}</p>
        ) : (
          <div
            className="my-3 overflow-x-auto"
            tabIndex={0}
            role="region"
            aria-label={t('usage.title')}
          >
            <table className="w-full text-sm" data-testid="usage-table">
              <thead>
                <tr>
                  <th className={cell}>{t('request')}</th>
                  <th className={cell}>{t('answered')}</th>
                  <th className={cell}>{t('refusedCount')}</th>
                  <th className={cell}>{t('failedCount')}</th>
                  <th className={cell}>{t('p95')}</th>
                </tr>
              </thead>
              <tbody>
                {[...partners, ...requests].map(([name, x]) => {
                  const ms = p95(x, usage?.timeSteps ?? []);
                  return (
                    <tr key={name}>
                      <td className={cell}>
                        <code>{name}</code>
                      </td>
                      <td className={cell}>{f.number(x.ok)}</td>
                      <td className={cell}>{f.number(x.refused)}</td>
                      <td className={cell}>{f.number(x.failed)}</td>
                      <td className={cell}>
                        {ms === null ? t('slower') : t('within', { ms: f.number(ms) })}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {usage && (
          <p>
            <a
              href={`data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify({ server: c.appMode, ...usage.insights }, null, 2))}`}
              download={`scarride-insights-${c.appMode}.json`}
              data-testid="insights"
            >
              {t('insights')}
            </a>
          </p>
        )}
        {opened.size > 0 && (
          <p>
            {t('citiesOpened')}{' '}
            {[...opened]
              .sort((a, b) => b[1] - a[1])
              .map(([id, n]) => `${city(id)} ${f.number(n)}`)
              .join(', ')}
          </p>
        )}
      </section>

      {c.appMode === 'demo' && (
        <section id="demo">
          <h2>{t('demo.title')}</h2>
          <p data-testid="demo-state">{c.demoOpen ? t('demoOpen') : t('demoClosed')}</p>
          <DemoForm open={c.demoOpen} />
        </section>
      )}

      <section id="audit">
        <h2>{t('audit.title')}</h2>
        <p data-testid="audit-state" className={c.audit.intact ? '' : 'text-danger'}>
          {c.audit.intact ? t('intact') : t('broken')}
        </p>
        {c.audit.entries.length === 0 ? (
          <p>{t('none')}</p>
        ) : (
          <ol className="!list-none space-y-2 !p-0 text-sm" data-testid="audit-log">
            {c.audit.entries.map((e) => (
              <li key={e.n}>
                {e.n}. {when(e.at)}: {e.detail}
                {e.reason && <span className="block text-ink-muted">{e.reason}</span>}
              </li>
            ))}
          </ol>
        )}
      </section>
    </Page>
  );
}
