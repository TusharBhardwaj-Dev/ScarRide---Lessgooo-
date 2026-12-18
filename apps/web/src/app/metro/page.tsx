import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { MetroStations } from '@/components/metro/MetroStations';
import { Page } from '@/components/Page';
import { SourceChip } from '@/components/SourceChip';
import { getStationGuides } from '@/lib/server';

export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  return { title: (await getTranslations('metro'))('title') };
}

/** Metro guide (brief §6.7): platforms by direction and entrances, from the operator's file. */
export default async function MetroPage() {
  const t = await getTranslations('metro');
  const f = await getFormatter();
  const lang = (await getLocale()) === 'hi' ? 'hi' : 'en';
  const regions = await getStationGuides();
  return (
    <Page title={t('title')} note={t('intro')}>
      {!regions ? (
        <p role="alert">{t('unavailable')}</p>
      ) : regions.length === 0 ? (
        <p>{t('none')}</p>
      ) : (
        regions.map((r) => (
          <section key={r.id} data-region={r.id}>
            <h2 className="flex flex-wrap items-center gap-2">
              {r.name[lang]}
              <SourceChip provenance="official" />
            </h2>
            <p className="text-sm text-ink-muted" data-testid="guide-source">
              {r.attribution}{' '}
              {t('dated', { date: f.dateTime(new Date(r.feedDate), { dateStyle: 'medium' }) })}
            </p>
            <ul className="text-sm">
              <li>{t('limitLift')}</li>
              <li>{t('limitPosition')}</li>
            </ul>
            <MetroStations stations={r.stations} />
          </section>
        ))
      )}
      <p>
        {t('otherCities')} <Link href="/coverage">{t('coverageLink')}</Link>
      </p>
    </Page>
  );
}
