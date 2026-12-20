import { Bus, CarTaxiFront, Footprints, TrainFront, TramFront } from 'lucide-react';
import type { Metadata } from 'next';
import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import { KitTools } from '@/components/kits/KitTools';
import { Page } from '@/components/Page';
import { getKits, getRegions } from '@/lib/server';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('kits'))('title') };
}

const ICON = {
  rail: TrainFront,
  metro: TramFront,
  bus: Bus,
  cab: CarTaxiFront,
  walk: Footprints,
} as const;

/** Trip kits (R16): how to get there, what to buy, when to go and what to take. */
export default async function KitsPage() {
  const t = await getTranslations('kits');
  const f = await getFormatter();
  const lang = (await getLocale()) === 'hi' ? 'hi' : 'en';
  const { regions } = getRegions();
  const kits = getKits();
  return (
    <Page title={t('title')} note={t('intro')}>
      <ul>
        {kits.map((k) => (
          <li key={k.id}>
            <a href={`#${k.id}`}>{k.title[lang]}</a>, {t(`kind.${k.kind}`)}
          </li>
        ))}
      </ul>
      {kits.map((k) => (
        <section key={k.id} id={k.id} data-testid={`kit-${k.id}`} className="scroll-mt-4">
          <h2>{k.title[lang]}</h2>
          <p className="text-sm">
            {t('from', { city: regions.find((r) => r.id === k.from)?.name[lang] ?? k.from })}
          </p>
          <h3 className="mt-4 font-semibold">{t('way')}</h3>
          <ol className="!list-none space-y-2 !p-0">
            {k.steps.map((s) => {
              const Icon = ICON[s.mode];
              return (
                <li key={s.en} className="flex gap-3">
                  <Icon aria-hidden size={19} className="mt-0.5 shrink-0" />
                  <span>{s[lang]}</span>
                </li>
              );
            })}
          </ol>
          <h3 className="mt-4 font-semibold">{t('timing')}</h3>
          <ul>
            {k.timing.map((x) => (
              <li key={x.en}>{x[lang]}</li>
            ))}
          </ul>
          <KitTools
            id={k.id}
            lists={[
              {
                title: t('tickets'),
                items: k.tickets.map((x) => ({ id: x.en, text: x[lang], url: x.url })),
              },
              { title: t('pack'), items: k.pack.map((x) => ({ id: x.en, text: x[lang] })) },
            ]}
            plan={k.plan ? { regionId: k.from, ...k.plan } : undefined}
          />
          {k.unknown.length > 0 && (
            <>
              <h3 className="mt-4 font-semibold">{t('unknown')}</h3>
              <ul>
                {k.unknown.map((x) => (
                  <li key={x.en}>{x[lang]}</li>
                ))}
              </ul>
            </>
          )}
          <p className="mt-4 text-sm text-ink-muted">
            {t('checked', { date: f.dateTime(new Date(k.checkedOn), { dateStyle: 'long' }) })}{' '}
            {k.sources.map((s, i) => (
              <span key={s.url}>
                {i > 0 && ', '}
                <a href={s.url} target="_blank" rel="noopener noreferrer">
                  {s.title}
                </a>
              </span>
            ))}
          </p>
        </section>
      ))}
    </Page>
  );
}
