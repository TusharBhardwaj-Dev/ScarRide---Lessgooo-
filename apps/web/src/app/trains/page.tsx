import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { Page } from '@/components/Page';
import { NearestStations } from '@/components/rail/NearestStations';
import { TrainSearchForm } from '@/components/rail/TrainSearchForm';
import { getRegions, getRuntime, publicApiUrl } from '@/lib/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('trains');
  return { title: t('title') };
}

export const dynamic = 'force-dynamic';

/** Official places only (docs/integrations/MATRIX.md, section 3). */
const NTES = 'https://enquiry.indianrail.gov.in/mntes/';
const IRCTC = 'https://www.irctc.co.in/';
const RAILONE_NEWS =
  'https://www.newsonair.gov.in/services-of-uts-mobile-app-to-be-discontinued-from-tomorrow-ministry-of-railways/';

const link = (href: string) =>
  function ExternalLink(chunks: ReactNode) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {chunks}
      </a>
    );
  };

/** Railway stations, train times where we may show them, and where to buy a ticket (Phase 7). */
export default async function TrainsPage() {
  const t = await getTranslations('trains');
  const { regions, defaultId } = getRegions();
  const demo = getRuntime().appMode === 'demo';
  return (
    <Page title={t('title')}>
      <h2>{t('timesTitle')}</h2>
      {demo ? (
        <TrainSearchForm apiUrl={publicApiUrl()} />
      ) : (
        <div data-testid="no-train-times">
          <p>{t('noTimes')}</p>
          <p>{t.rich('checkOfficial', { a: link(NTES) })}</p>
        </div>
      )}
      <h2>{t('nearTitle')}</h2>
      <NearestStations apiUrl={publicApiUrl()} regions={regions} defaultRegionId={defaultId} />
      <h2>{t('buyTitle')}</h2>
      <h3>{t('unreservedTitle')}</h3>
      <p>{t('unreserved')}</p>
      <p>{t.rich('railone', { a: link(RAILONE_NEWS) })}</p>
      <h3>{t('reservedTitle')}</h3>
      <p>{t.rich('reserved', { a: link(IRCTC) })}</p>
      <p>{t('noSale')}</p>
    </Page>
  );
}
