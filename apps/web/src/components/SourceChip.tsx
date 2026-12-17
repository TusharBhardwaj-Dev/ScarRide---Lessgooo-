import { CircleCheck, CircleDashed, CircleSlash, FlaskConical, Info } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import Link from 'next/link';
import { chipTone, type Provenance, type Sourced } from '@scarride/geo-core';

const TONE_CLASS = {
  live: 'bg-chip-live-bg text-chip-live',
  estimated: 'bg-chip-estimated-bg text-chip-estimated',
  demo: 'bg-chip-demo-bg text-chip-demo border border-dashed border-current',
  unavailable: 'bg-chip-unavailable-bg text-chip-unavailable',
} as const;

const TONE_ICON = {
  live: CircleCheck,
  estimated: CircleDashed,
  demo: FlaskConical,
  unavailable: CircleSlash,
} as const;

/**
 * The one label used everywhere for where a value came from (brief §5 legend).
 * Colour is never the only signal: every chip has an icon and a word.
 * Estimated and Demo chips link to Limits & Disclaimers (brief §4.4).
 */
export function SourceChip({
  provenance,
  withLimitsLink = true,
}: {
  provenance: Provenance;
  withLimitsLink?: boolean;
}) {
  const t = useTranslations('chips');
  const tone = chipTone(provenance);
  const Icon = TONE_ICON[tone];
  const needsLink = withLimitsLink && (tone === 'estimated' || tone === 'demo');
  return (
    <span className="inline-flex items-center gap-1 align-middle">
      <span
        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${TONE_CLASS[tone]}`}
        data-provenance={provenance}
        data-testid="source-chip"
      >
        <Icon aria-hidden size={13} />
        {t(provenance)}
      </span>
      {needsLink && (
        <Link
          href={`/limits#${tone === 'demo' ? 'demo' : 'estimates'}`}
          aria-label={t('aboutLabel')}
          className="text-ink-muted"
        >
          <Info aria-hidden size={14} />
        </Link>
      )}
    </span>
  );
}

/**
 * Renders any figure shown to users. Accepts only Sourced<T> (ADR-004 §1), so a
 * value can never appear without its label, source and freshness.
 */
export function Figure<T>({
  data,
  format,
  now = new Date(),
}: {
  data: Sourced<T>;
  format: (value: T) => string;
  now?: Date;
}) {
  const t = useTranslations('chips');
  const f = useFormatter();
  const shown =
    data.value === null || data.provenance === 'unavailable'
      ? t('unavailable')
      : format(data.value);
  return (
    <span
      className="inline-flex flex-col gap-0.5"
      data-testid="figure"
      data-provenance={data.provenance}
    >
      <span className="inline-flex items-center gap-2">
        <span className="font-semibold tabular-nums">{shown}</span>
        <SourceChip provenance={data.provenance} />
      </span>
      {data.provenance !== 'unavailable' && (
        <span className="text-xs text-ink-muted">
          {t('updated', { time: f.relativeTime(new Date(data.asOf), now) })} ·{' '}
          {t('source', { source: data.source })}
        </span>
      )}
    </span>
  );
}
