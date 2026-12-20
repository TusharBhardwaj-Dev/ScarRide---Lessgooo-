import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { ContactDetails } from '@/components/ContactDetails';
import { Page } from '@/components/Page';
import { Conformance, ContactForm } from '@/components/partners/PartnerTools';
import { PARTNER_GUIDES } from '@/lib/partners';
import {
  getAccuracy,
  getContact,
  getRuntime,
  getTransitCoverage,
  publicApiUrl,
} from '@/lib/server';

export async function generateMetadata() {
  return { title: (await getTranslations('partners'))('title') };
}
export const dynamic = 'force-dynamic';

const cell = 'border-b border-line px-3 py-2 text-left align-top';

/** The partner portal (brief §9.3). */
export default async function PartnersPage() {
  const t = await getTranslations('partners');
  const tc = await getTranslations('contact');
  const f = await getFormatter();
  const lang = (await getLocale()) === 'hi' ? 'hi' : 'en';
  const [coverage, accuracy] = await Promise.all([getTransitCoverage(), getAccuracy()]);
  const contact = getContact();
  const sandbox = getRuntime().deployEnv !== 'production';
  return (
    <Page title={t('title')}>
      <p>{t('intro')}</p>
      <h2>{t('whoTitle')}</h2>
      <ul className="list-disc space-y-1 pl-5">
        {(['transit', 'mobility', 'rail', 'maps', 'cities'] as const).map((k) => (
          <li key={k}>{t(k)}</li>
        ))}
      </ul>

      <h2>{t('guidesTitle')}</h2>
      <ul data-testid="partner-guides">
        {PARTNER_GUIDES.map((g) => (
          <li key={g}>
            <Link href={`/partners/${g}`}>{t(`guide.${g}`)}</Link>
          </li>
        ))}
      </ul>

      <h2>{t('stepsTitle')}</h2>
      <ol className="mt-2 list-decimal space-y-1 pl-5">
        {([1, 2, 3, 4, 5, 6] as const).map((n) => (
          <li key={n}>{t(`step${n}`)}</li>
        ))}
      </ol>

      <h2>{t('qualityTitle')}</h2>
      <ul>
        {([1, 2, 3, 4, 5] as const).map((n) => (
          <li key={n}>{t(`quality${n}`)}</li>
        ))}
      </ul>

      <h2>{t('sandboxTitle')}</h2>
      {sandbox ? (
        <>
          <p>{t('sandbox')}</p>
          <dl className="my-3 text-sm">
            <dt className="font-semibold">{t('sandboxUrl')}</dt>
            <dd className="break-all">
              <code>{publicApiUrl()}/partner-sandbox/cab</code>
            </dd>
            <dt className="mt-2 font-semibold">{t('sandboxKey')}</dt>
            <dd>
              <code>X-Api-Key: scarride-sandbox</code>
            </dd>
          </dl>
          <Conformance apiUrl={publicApiUrl()} />
        </>
      ) : (
        <p>{t('noSandbox')}</p>
      )}

      <h2>{t('reportsTitle')}</h2>
      <p>{t('reports')}</p>
      <h3 className="mt-4 font-semibold">{t('coverageTitle')}</h3>
      {coverage ? (
        <div
          className="my-3 overflow-x-auto"
          tabIndex={0}
          role="region"
          aria-label={t('coverageTitle')}
        >
          <table className="w-full text-sm" data-testid="partner-coverage">
            <thead>
              <tr>
                <th className={cell}>{t('city')}</th>
                <th className={cell}>{t('timetables')}</th>
              </tr>
            </thead>
            <tbody>
              {coverage.map((r) => {
                const used = r.feeds.filter((x) => x.status === 'in use');
                return (
                  <tr key={r.id}>
                    <td className={cell}>{r.name[lang]}</td>
                    <td className={cell}>
                      {used.length === 0
                        ? t('noFeeds')
                        : used
                            .map((x) =>
                              t('feed', {
                                name: x.id.toUpperCase(),
                                stops: f.number(x.stopsHere ?? x.stops),
                              }),
                            )
                            .join(', ')}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p>{t('apiDown')}</p>
      )}
      <h3 className="mt-4 font-semibold">{t('accuracyTitle')}</h3>
      {accuracy ? (
        <ul data-testid="partner-accuracy">
          {accuracy.map((a) => (
            <li key={a.id}>
              {t(`check.${a.id}`)}:{' '}
              {a.how === 'none' ? (
                t('notMeasured')
              ) : (
                <>
                  <strong>{a.result}</strong>, {a.passed ? t('met') : t('notMet')} ({a.mark}).{' '}
                  {t(`how.${a.how}`)}
                </>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p>{t('apiDown')}</p>
      )}

      <h2>{t('moneyTitle')}</h2>
      <p>{t('money')}</p>

      <h2>{t('promiseTitle')}</h2>
      <p>{t('promise')}</p>

      <h2>{t('contactTitle')}</h2>
      <ContactForm to={contact.email} />
      <div className="mt-5">
        <ContactDetails contact={contact} phoneLabel={tc('phone')} emailLabel={tc('email')} />
      </div>
    </Page>
  );
}
