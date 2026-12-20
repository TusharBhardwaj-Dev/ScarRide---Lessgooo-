import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { Page } from '@/components/Page';
import { byState, citySlug } from '@/lib/cities';
import { getRuntime, getTransitCoverage } from '@/lib/server';

export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  return { title: (await getTranslations('coverage'))('title') };
}

const QUALITY_CLASS = {
  good: 'bg-chip-live-bg text-chip-live',
  fair: 'bg-chip-estimated-bg text-chip-estimated',
  poor: 'bg-chip-unavailable-bg text-chip-unavailable',
} as const;

/** Which cities have public transport timetables, from which operator, and how good the data is (R19). */
export default async function CoveragePage() {
  const t = await getTranslations('coverage');
  const f = await getFormatter();
  const lang = (await getLocale()) === 'hi' ? 'hi' : 'en';
  const regions = await getTransitCoverage();
  const { appMode } = getRuntime();
  const date = (d: string | null) => (d ? f.dateTime(new Date(d), { dateStyle: 'medium' }) : '—');

  return (
    <Page title={t('title')} note={t('intro')}>
      {appMode === 'demo' && <p data-testid="coverage-demo-note">{t('demoNote')}</p>}
      {!regions ? (
        <p role="alert">{t('unavailable')}</p>
      ) : (
        <div data-testid="coverage-list">
          {byState(regions).map(([state, cities]) => (
            <section key={state} data-state={state}>
              <h2>{cities[0]?.state[lang]}</h2>
              <ul className="mt-2 list-none space-y-3 pl-0">
                {cities.map((r) => {
                  const live = r.mode === 'live' && r.coverage === 'timetables';
                  return (
                    <li
                      key={r.id}
                      className="rounded-lg border border-line bg-surface p-4"
                      data-region={r.id}
                      data-coverage={live ? 'timetables' : r.mode === 'demo' ? 'demo' : 'none'}
                    >
                      <h3 className="mt-0 mb-0 text-lg font-semibold">
                        <Link href={`/cities/${citySlug(r.id)}`}>{r.name[lang]}</Link>
                      </h3>
                      <p className="mt-1 max-w-none text-sm">
                        {live
                          ? t('hasTimetables')
                          : r.mode === 'demo'
                            ? t('demoOnly')
                            : r.feeds.length > 0
                              ? t('onlyExpired')
                              : t('roadsOnly')}
                      </p>
                      {r.feeds.length > 0 && (
                        <div
                          className="mt-3 overflow-x-auto"
                          role="region"
                          tabIndex={0}
                          aria-label={t('feedsCaption', { region: r.name[lang] })}
                        >
                          <table className="w-full text-left text-sm">
                            <caption className="sr-only">
                              {t('feedsCaption', { region: r.name[lang] })}
                            </caption>
                            <thead className="text-xs text-ink-muted">
                              <tr>
                                <th scope="col" className="py-1 pr-2 font-medium">
                                  {t('colOperator')}
                                </th>
                                <th scope="col" className="py-1 pr-2 font-medium">
                                  {t('colTimetable')}
                                </th>
                                <th scope="col" className="py-1 pr-2 font-medium">
                                  {t('colFares')}
                                </th>
                                <th scope="col" className="py-1 font-medium">
                                  {t('colQuality')}
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {r.feeds.map((feed) => (
                                <tr
                                  key={feed.id}
                                  className="border-t border-line align-top"
                                  data-feed={feed.id}
                                >
                                  <td className="py-2 pr-2">
                                    <a
                                      href={feed.url}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="text-link underline"
                                    >
                                      {feed.publisher}
                                    </a>
                                    <span className="block text-xs text-ink-muted">
                                      {t(`mode.${feed.mode}`)}
                                    </span>
                                    {feed.stopsHere !== undefined && (
                                      <span className="block text-xs" data-testid="stops-here">
                                        {t('stopsHere', {
                                          count: feed.stopsHere,
                                          city: r.name[lang],
                                        })}
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-2 pr-2 tabular-nums">
                                    {feed.feedDate
                                      ? t('dated', { date: date(feed.feedDate) })
                                      : t('downloaded', { date: date(feed.fetchedOn) })}
                                    <span
                                      className={`block text-xs ${feed.status === 'expired' ? 'font-semibold text-danger' : 'text-ink-muted'}`}
                                      data-status={feed.status}
                                    >
                                      {feed.status === 'expired'
                                        ? t('expired', { date: date(feed.serviceTo) })
                                        : t('validUntil', { date: date(feed.serviceTo) })}
                                    </span>
                                  </td>
                                  <td className="py-2 pr-2">
                                    {t(
                                      {
                                        'in feed': 'faresOfficial',
                                        'operator table': 'faresTable',
                                        'out of date': 'faresOutOfDate',
                                        'not in feed': 'faresMissing',
                                      }[feed.fares],
                                    )}
                                  </td>
                                  <td className="py-2">
                                    <span
                                      className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${QUALITY_CLASS[feed.quality]}`}
                                      data-quality={feed.quality}
                                    >
                                      {t(`quality.${feed.quality}`)}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                      {r.feeds.map((feed) => (
                        <div key={feed.id} className="mt-2 text-xs text-ink-muted">
                          <p className="font-semibold text-ink">
                            {feed.publisher.split(', via ')[0]}
                          </p>
                          {feed.notes.length > 0 && (
                            <ul className="mb-1 list-disc pl-4 text-ink" data-testid="feed-notes">
                              {feed.notes.map((n) => (
                                <li key={n}>{n}</li>
                              ))}
                            </ul>
                          )}
                          <p className="max-w-none">
                            {feed.attribution} · {feed.licence}
                          </p>
                          {feed.changes.length > 0 && (
                            <details className="mt-1" data-testid="feed-changes">
                              <summary className="cursor-pointer text-link">
                                {t('changesTitle', { publisher: feed.publisher })}
                              </summary>
                              <ul className="mt-1">
                                {feed.changes.map((c) => (
                                  <li key={c}>{c}</li>
                                ))}
                              </ul>
                            </details>
                          )}
                        </div>
                      ))}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
      <h2>{t('qualityTitle')}</h2>
      <p>{t('qualityBody')}</p>
      <p>
        <Link href="/trust">{t('trustLink')}</Link>
      </p>
    </Page>
  );
}
