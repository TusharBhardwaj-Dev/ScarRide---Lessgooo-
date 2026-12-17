import { getFormatter, getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { Page } from '@/components/Page';
import { resetMapPlatform, setMapProfile } from '@/lib/actions';
import { adminFetch, getRuntime, isAdmin } from '@/lib/server';

export const dynamic = 'force-dynamic';

interface Snapshot {
  profiles: {
    profile: 'G' | 'O' | 'I';
    configured: boolean;
    enabled: boolean;
    breaker: { state: string; recentFailures: number };
  }[];
  budgets: {
    provider: string;
    metric: string;
    used: number;
    cap: number;
    percent: number | null;
    exhausted: boolean;
  }[];
  alerts: {
    provider: string;
    metric: string;
    threshold: number;
    used: number;
    cap: number;
    at: string;
  }[];
  audit: { at: string; action: string; detail: string }[];
}

export async function generateMetadata() {
  return { title: (await getTranslations('admin'))('title'), robots: { index: false } };
}

/** Map platform status (brief §9.2 "Demo map profile switch"). Role-restricted. */
export default async function AdminMapsPage() {
  if (!(await isAdmin())) notFound();
  const t = await getTranslations('admin');
  const f = await getFormatter();
  const res = await adminFetch('/v1/admin/maps').catch(() => null);
  if (!res?.ok) {
    return (
      <Page title={t('title')}>
        <p>{t('apiDown')}</p>
      </Page>
    );
  }
  const snap = (await res.json()) as Snapshot;
  const { deployEnv } = getRuntime();
  const cell = 'border-b border-line px-3 py-2 text-left';
  return (
    <Page title={t('title')} note={t('note')}>
      <h2>{t('profiles')}</h2>
      <div className="overflow-x-auto">
        <table className="w-full text-sm" data-testid="admin-profiles">
          <thead>
            <tr>
              <th className={cell}>{t('profile')}</th>
              <th className={cell}>{t('configured')}</th>
              <th className={cell}>{t('state')}</th>
              <th className={cell}>{t('breaker')}</th>
              <th className={cell}>
                <span className="sr-only">{t('action')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {snap.profiles.map((p) => (
              <tr key={p.profile} data-profile={p.profile}>
                <td className={cell}>{t(`name${p.profile}`)}</td>
                <td className={cell}>{p.configured ? t('yes') : t('no')}</td>
                <td className={cell} data-testid={`profile-${p.profile}-state`}>
                  {p.enabled ? t('on') : t('off')}
                </td>
                <td className={cell}>
                  {t(`breaker_${p.breaker.state.replace('-', '_')}`)} ({p.breaker.recentFailures})
                </td>
                <td className={cell}>
                  {p.configured && (
                    <form action={setMapProfile}>
                      <input type="hidden" name="profile" value={p.profile} />
                      <input type="hidden" name="enabled" value={String(!p.enabled)} />
                      <button
                        type="submit"
                        className="rounded-md border border-line px-3 py-1.5 font-medium hover:bg-surface-2"
                        data-testid={`toggle-${p.profile}`}
                      >
                        {p.enabled ? t('switchOff') : t('switchOn')}
                      </button>
                    </form>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>{t('budgets')}</h2>
      <p className="text-sm text-ink-muted">{t('budgetNote')}</p>
      <ul className="mt-2 space-y-1" data-testid="admin-budgets">
        {snap.budgets.map((b) => (
          <li key={`${b.provider}.${b.metric}`}>
            <strong>
              {b.provider} · {b.metric}
            </strong>
            : {f.number(b.used)} / {f.number(b.cap)}{' '}
            {b.cap === 0 ? `(${t('noCap')})` : `(${b.percent}%)`}
          </li>
        ))}
      </ul>

      <h2>{t('alerts')}</h2>
      {snap.alerts.length === 0 ? (
        <p>{t('none')}</p>
      ) : (
        <ul className="space-y-1" data-testid="admin-alerts">
          {snap.alerts.map((a) => (
            <li key={`${a.at}-${a.threshold}`}>
              {f.dateTime(new Date(a.at), { dateStyle: 'medium', timeStyle: 'short' })}:{' '}
              {a.provider}.{a.metric} {a.threshold}% ({a.used}/{a.cap})
            </li>
          ))}
        </ul>
      )}

      <h2>{t('audit')}</h2>
      {snap.audit.length === 0 ? (
        <p>{t('none')}</p>
      ) : (
        <ul className="space-y-1 font-mono text-xs" data-testid="admin-audit">
          {snap.audit.map((a, i) => (
            <li key={i}>
              {a.at} {a.action} {a.detail}
            </li>
          ))}
        </ul>
      )}

      {(deployEnv === 'test' || deployEnv === 'dev') && (
        <form action={resetMapPlatform} className="mt-8">
          <button
            type="submit"
            className="rounded-md border border-line px-3 py-1.5 text-sm"
            data-testid="admin-reset"
          >
            {t('reset')}
          </button>
        </form>
      )}
    </Page>
  );
}
