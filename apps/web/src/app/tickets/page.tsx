import type { Metadata } from 'next';
import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import { Page } from '@/components/Page';
import { PassCalculator } from '@/components/tickets/PassCalculator';
import { MyTickets } from '@/components/tickets/MyTickets';
import { getPasses, getRegions, getRuntime, getTicketRules, publicApiUrl } from '@/lib/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('tickets');
  return { title: t('title') };
}

export const dynamic = 'force-dynamic';

/** Demo: the tickets bought here. Always: where the real ones are sold. */
export default async function TicketsPage() {
  const t = await getTranslations('tickets');
  const g = await getTranslations('guide');
  const f = await getFormatter();
  const lang = (await getLocale()) === 'hi' ? 'hi' : 'en';
  const { regions } = getRegions();
  const p = await getTranslations('passes');
  const passes = getPasses();
  const withPasses = regions
    .filter((r) => passes.passes.some((x) => x.regions.includes(r.id)))
    .map(({ id, name }) => ({ id, name }));
  const demo = getRuntime().appMode === 'demo';
  return (
    <Page title={t('title')} note={demo ? t('introDemo') : t('introLive')}>
      {demo && <MyTickets apiUrl={publicApiUrl()} />}
      <h2>{t('whereTitle')}</h2>
      {[...getTicketRules()].flatMap(([id, list]) =>
        list.map((r) => (
          <section key={r.feed} data-testid="where-to-buy">
            <h3>{t('metroAt', { city: regions.find((x) => x.id === id)?.name[lang] ?? id })}</h3>
            <p>
              {t('buyWith', { list: f.list(r.buy.map((k) => g(`buyKind.${k}`))) })}{' '}
              {t('payWith', { list: f.list(r.pay.map((k) => g(`payKind.${k}`))) })}
            </p>
            <p>
              <a href={r.url} target="_blank" rel="noopener noreferrer">
                {t('officialSite')}
              </a>
              {'. '}
              {t('rulesFrom', {
                publisher: r.publisher,
                date: f.dateTime(new Date(r.checkedOn), { dateStyle: 'medium' }),
              })}
            </p>
          </section>
        )),
      )}
      <p>{t('noPartner')}</p>
      <h2 id="passes">{p('title')}</h2>
      <PassCalculator data={passes} cities={withPasses} />
    </Page>
  );
}
