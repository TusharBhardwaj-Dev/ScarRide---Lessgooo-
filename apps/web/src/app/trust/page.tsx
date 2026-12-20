import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { Page } from '@/components/Page';
import { getFareCards, getRegions } from '@/lib/server';

export async function generateMetadata() {
  return { title: (await getTranslations('trust'))('title') };
}

/** Sections, in order. Each id is a stable anchor that results link to (Sourced.method). */
const SECTIONS = [
  'labels',
  'road-times',
  'tolls',
  'transit',
  'fares',
  'cabs',
  'tickets',
  'trains',
  'alerts',
  'door-to-door',
  'saved-trips',
  'lifts',
  'voice',
  'live-guidance',
  'money',
  'demo-mode',
  'known-limits',
] as const;

/** Dated changes to methods and sources (newest first). */
const CHANGES = [
  '2026-12-20-partners',
  '2026-12-20-alerts',
  '2026-12-20-trains',
  '2026-12-20-cabs',
  '2026-12-20-live-guidance',
  '2026-12-19-demo-ride',
  '2026-12-19-lifts-voice',
  '2026-12-19-saved',
  '2026-12-19-cities',
  '2026-12-19-preview',
  '2026-12-18-steps',
  '2026-12-18-guides',
  '2026-12-18-transit',
  '2026-12-18-hyderabad',
  '2026-12-17-roads',
] as const;

/**
 * Trust center (R19): how prices and times are computed, where each source comes
 * from, data quality by region (Coverage), change log and known limits.
 */
export default async function TrustPage() {
  const t = await getTranslations('trust');
  return (
    <Page title={t('title')} note={t('intro')}>
      {SECTIONS.map((id) => (
        <section key={id} id={id} data-testid={`trust-${id}`}>
          <h2>{t(`${id}.title`)}</h2>
          <p>{t(`${id}.body`)}</p>
          {id === 'door-to-door' && (
            <ul>
              <li id="door-to-door-in-station">{t('door-to-door.inStation')}</li>
              <li id="door-to-door-ticketing">{t('door-to-door.ticketing')}</li>
              <li>{t('door-to-door.timetable')}</li>
            </ul>
          )}
          {id === 'cabs' && <FareCards />}
          {id === 'transit' && (
            <p>
              <Link href="/coverage">{t('transit.coverageLink')}</Link>
            </p>
          )}
        </section>
      ))}
      <section id="changes" data-testid="trust-changes">
        <h2>{t('changes.title')}</h2>
        <ul>
          {CHANGES.map((c) => (
            <li key={c}>
              <strong>{c.slice(0, 10)}</strong>: {t(`changes.${c}`)}
            </li>
          ))}
        </ul>
      </section>
    </Page>
  );
}

/** Every notified fare in use, with the page it was read from. */
async function FareCards() {
  const t = await getTranslations('trust.cabs');
  const kind = await getTranslations('cabs.kind');
  const f = await getFormatter();
  const lang = (await getLocale()) === 'hi' ? 'hi' : 'en';
  const { regions } = getRegions();
  const money = (n: number) =>
    f.number(n, { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
  return (
    <>
      <h3>{t('listTitle')}</h3>
      <ul data-testid="fare-cards">
        {getFareCards().map((c) => (
          <li key={c.id}>
            {t('row', {
              vehicle: kind(c.vehicle),
              city: c.regions
                .map((id) => regions.find((r) => r.id === id)?.name[lang] ?? id)
                .join(', '),
              min: money(c.minimum.fare),
              km: c.minimum.km,
              perKm: money(c.perKm),
              date: f.dateTime(new Date(c.effective), { dateStyle: 'medium' }),
            })}
            {' · '}
            <a href={c.source.url} target="_blank" rel="noopener noreferrer">
              {c.source.title}
            </a>
          </li>
        ))}
      </ul>
    </>
  );
}
