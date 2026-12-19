import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { Page } from '@/components/Page';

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
  'door-to-door',
  'saved-trips',
  'demo-mode',
  'known-limits',
] as const;

/** Dated changes to methods and sources (newest first). */
const CHANGES = [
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
        <section key={id} id={id} className="scroll-mt-20" data-testid={`trust-${id}`}>
          <h2>{t(`${id}.title`)}</h2>
          <p>{t(`${id}.body`)}</p>
          {id === 'door-to-door' && (
            <ul>
              <li id="door-to-door-in-station" className="scroll-mt-20">
                {t('door-to-door.inStation')}
              </li>
              <li id="door-to-door-ticketing" className="scroll-mt-20">
                {t('door-to-door.ticketing')}
              </li>
              <li>{t('door-to-door.timetable')}</li>
            </ul>
          )}
          {id === 'transit' && (
            <p>
              <Link href="/coverage">{t('transit.coverageLink')}</Link>
            </p>
          )}
        </section>
      ))}
      <section id="changes" className="scroll-mt-20" data-testid="trust-changes">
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
