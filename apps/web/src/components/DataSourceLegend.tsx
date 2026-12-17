import type { LimitsContent } from '@scarride/config';
import { SourceChip } from './SourceChip';

/** Defined once, reused on every page that needs it (brief §5). */
export function DataSourceLegend({ legend }: { legend: LimitsContent['legend'] }) {
  const rows = [
    { p: 'live', text: legend.live },
    { p: 'estimated', text: legend.estimated },
    { p: 'demo', text: legend.demo },
    { p: 'unavailable', text: legend.unavailable },
  ] as const;
  return (
    <section
      aria-labelledby="legend-title"
      className="rounded-lg border border-line bg-surface p-4"
      data-testid="source-legend"
    >
      <h2 id="legend-title" className="mb-3 text-base font-semibold">
        {legend.title}
      </h2>
      <dl className="grid gap-3 sm:grid-cols-[auto_1fr] sm:gap-x-4">
        {rows.map(({ p, text }) => (
          <div key={p} className="contents">
            <dt>
              <SourceChip provenance={p} withLimitsLink={false} />
            </dt>
            <dd className="text-sm">{text}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
