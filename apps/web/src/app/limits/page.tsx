import { getLocale, getTranslations } from 'next-intl/server';
import { DataSourceLegend } from '@/components/DataSourceLegend';
import { getLimits, getRuntime } from '@/lib/server';
import type { ContentLang } from '@scarride/config';

export async function generateMetadata() {
  const t = await getTranslations('common');
  return { title: t('limits') };
}

export default async function LimitsPage() {
  const locale = (await getLocale()) as ContentLang;
  const content = getLimits(locale);
  const { appMode } = getRuntime();
  const t = await getTranslations('language');
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 lg:px-8 lg:py-10">
      <h1 className="text-2xl font-bold tracking-tight lg:text-3xl">{content.title}</h1>
      {content.needsReview && <p className="mt-2 text-sm text-ink-muted">{t('needsReview')}</p>}
      <p className="mt-3 max-w-prose">{content.intro}</p>
      <ol className="mt-6 space-y-3" data-testid="limits-list">
        {content.items.map((item, i) => {
          const highlighted = item.id === 'demo' && appMode === 'demo';
          return (
            <li
              key={item.id}
              id={item.id}
              className={`scroll-mt-20 rounded-lg border p-4 ${highlighted ? 'border-chip-demo bg-chip-demo-bg' : 'border-line'}`}
              data-highlighted={highlighted || undefined}
            >
              <h2 className="font-semibold">
                <span className="mr-2 text-ink-muted tabular-nums">{i + 1}.</span>
                {item.heading}
              </h2>
              <p className="mt-1">{item.body}</p>
            </li>
          );
        })}
      </ol>
      <div className="mt-8">
        <DataSourceLegend legend={content.legend} />
      </div>
    </div>
  );
}
