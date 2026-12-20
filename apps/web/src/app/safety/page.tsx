import type { Metadata } from 'next';
import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import { Page } from '@/components/Page';
import { Contacts } from '@/components/safety/Safety';
import { getSafety } from '@/lib/server';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('safety'))('title') };
}

/** Emergency numbers, trusted contacts and what we can't know (R5). */
export default async function SafetyPage() {
  const t = await getTranslations('safety');
  const f = await getFormatter();
  const lang = (await getLocale()) === 'hi' ? 'hi' : 'en';
  return (
    <Page title={t('title')} note={t('intro')}>
      <h2>{t('numbers')}</h2>
      <ul className="!list-none space-y-2 !p-0" data-testid="safety-numbers">
        {getSafety().map((n) => (
          <li key={n.number} className="rounded-md border border-line px-3 py-2">
            <a href={`tel:${n.number}`} className="text-lg font-bold">
              {n.number}
            </a>{' '}
            {n.name[lang]}
            <span className="block text-xs text-ink-muted">
              <a href={n.source.url} target="_blank" rel="noopener noreferrer">
                {n.source.title}
              </a>
              {', '}
              {t('checked', { date: f.dateTime(new Date(n.checkedOn), { dateStyle: 'medium' }) })}
            </span>
          </li>
        ))}
      </ul>
      <h2 id="contacts">{t('contacts')}</h2>
      <Contacts />
      <h2>{t('tripTitle')}</h2>
      <p>{t('trip')}</p>
      <h2>{t('limitsTitle')}</h2>
      <ul>
        {(['lit', 'crowd', 'live', 'advice'] as const).map((k) => (
          <li key={k}>{t(`limit.${k}`)}</li>
        ))}
      </ul>
    </Page>
  );
}
