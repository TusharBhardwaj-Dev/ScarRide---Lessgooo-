import type { Metadata } from 'next';
import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Page } from '@/components/Page';
import { SourceChip } from '@/components/SourceChip';
import { citySlug } from '@/lib/cities';
import {
  getFareCards,
  getKits,
  getPopularRoutes,
  getRegions,
  getTransitCoverage,
  siteUrl,
} from '@/lib/server';

interface Props {
  params: Promise<{ city: string }>;
}
const find = (slug: string) => getRegions().regions.find((r) => citySlug(r.id) === slug);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { city } = await params;
  const region = find(city);
  if (!region) return {};
  const t = await getTranslations('city');
  const name = region.name[(await getLocale()) === 'hi' ? 'hi' : 'en'];
  return {
    title: t('title', { city: name }),
    description: t('description', { city: name }),
    alternates: { canonical: `${siteUrl()}/cities/${city}` },
  };
}

/** What ScarRide has for one city, on one page: timetables, notified fares, well-known trips. */
export default async function CityPage({ params }: Props) {
  const { city } = await params;
  const region = find(city);
  if (!region) notFound();
  const t = await getTranslations('city');
  const f = await getFormatter();
  const lang = (await getLocale()) === 'hi' ? 'hi' : 'en';
  const [coverage, popular] = await Promise.all([getTransitCoverage(), getPopularRoutes()]);
  const here = coverage?.find((r) => r.id === region.id);
  const used = here?.feeds.filter((x) => x.status === 'in use') ?? [];
  const trips = popular.filter((r) => r.region === region.id);
  const cards = getFareCards().filter((c) => c.regions.includes(region.id));
  const kits = getKits().filter((k) => k.from === region.id);
  const money = (n: number) =>
    f.number(n, { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });

  return (
    <Page title={t('title', { city: region.name[lang] })} note={region.state[lang]}>
      <p>
        <Link href="/">{t('plan')}</Link>
      </p>

      <h2>{t('transit')}</h2>
      {here?.mode === 'demo' ? (
        <p>
          {t('demo')} <SourceChip provenance="demo" />
        </p>
      ) : !here ? (
        <p>{t('unknown')}</p>
      ) : used.length ? (
        <ul data-testid="city-operators">
          {used.map((x) => (
            <li key={x.id}>
              {t('operator', {
                operator: x.publisher.split(', via ')[0] ?? x.publisher,
                until: x.serviceTo
                  ? f.dateTime(new Date(x.serviceTo), { dateStyle: 'medium' })
                  : '–',
              })}
            </li>
          ))}
        </ul>
      ) : (
        <p>{t('noTimetable', { city: region.name[lang] })}</p>
      )}
      <p>
        <Link href="/coverage">{t('coverage')}</Link>
      </p>

      {trips.length > 0 && (
        <>
          <h2>{t('popular')}</h2>
          <ul data-testid="city-trips">
            {trips.map((r) => (
              <li key={r.id}>
                <Link href={`/cities/${city}/${r.id}`}>
                  {t('route', { from: r.from, to: r.to })}
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}

      <h2>{t('fares')}</h2>
      {cards.length ? (
        <ul data-testid="city-fares">
          {cards.map((c) => (
            <li key={c.id}>
              {t(`vehicle.${c.vehicle}`)}:{' '}
              {t('fare', {
                min: money(c.minimum.fare),
                km: f.number(c.minimum.km),
                perKm: money(c.perKm),
              })}{' '}
              {t('since', {
                date: f.dateTime(new Date(c.effective), { dateStyle: 'medium' }),
              })}{' '}
              <a href={c.source.url} target="_blank" rel="noreferrer">
                {t('source')}
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p>{t('noFares')}</p>
      )}

      {kits.length > 0 && (
        <>
          <h2>{t('kits')}</h2>
          <ul>
            {kits.map((k) => (
              <li key={k.id}>
                <Link href={`/kits#${k.id}`}>{k.title[lang]}</Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </Page>
  );
}
