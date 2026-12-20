'use client';

import type { ParkRide } from '@scarride/geo-core';
import { SquareParking } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { SourceChip } from '../SourceChip';
import { useDuration } from './RouteResults';
import { LegStrip, Steps, useClock, useDistance, useMoney } from './TransitResults';

/** Drive to a station, then public transport (R12). */
export function ParkRideResults({
  option: o,
  source,
}: {
  option: ParkRide;
  source?: string | undefined;
}) {
  const t = useTranslations('park');
  const f = useFormatter();
  const dur = useDuration();
  const dist = useDistance();
  const money = useMoney();
  const clock = useClock();
  return (
    <section aria-labelledby="park-title" className="space-y-3" data-testid="park-ride">
      <h2 id="park-title" className="flex items-center gap-2 text-lg font-semibold">
        <SquareParking aria-hidden size={20} />
        {t('title', { station: o.lot.station })}
      </h2>
      <ol className="space-y-3 rounded-lg border border-line bg-surface p-4 text-sm">
        <li>
          <span className="font-semibold">
            {t('drive', {
              km: f.number(o.drive.distanceM / 1000, { maximumFractionDigits: 1 }),
              time: dur(o.drive.duration.value ?? 0),
            })}
          </span>{' '}
          <SourceChip provenance={o.drive.duration.provenance} />
          {o.drive.usesTolls && <span className="block">{t('tolls')}</span>}
        </li>
        <li>
          <span className="font-semibold">
            {o.lot.name ?? t('unnamed', { station: o.lot.station })}
          </span>
          <span className="block">
            {t('walk', { distance: dist(o.lot.stationM) })}{' '}
            {t('allow', { m: o.parkMin.value ?? 0 })}{' '}
            <SourceChip provenance={o.parkMin.provenance} withLimitsLink={false} />
          </span>
          <span className="block" data-testid="park-fee">
            {o.fee.value !== null ? (
              <>
                {o.fee.value === 0 ? t('free') : t('fee', { amount: money(o.fee.value) })}{' '}
                <SourceChip provenance={o.fee.provenance} withLimitsLink={false} />
              </>
            ) : o.lot.fee === 'charged' ? (
              t('charged')
            ) : (
              t('feeUnknown')
            )}
          </span>
          <span className="block text-ink-muted">
            {o.lot.capacity ? t('capacity', { n: o.lot.capacity }) : t('spacesUnknown')}
          </span>
          {!o.lot.forStation && <span className="block">{t('nearby')}</span>}
        </li>
        <li>
          <span className="block font-semibold">
            {t('train', { from: clock(o.itinerary.departAt), to: clock(o.itinerary.arriveAt) })}
          </span>
          <LegStrip it={o.itinerary} />
          <Steps it={o.itinerary} />
        </li>
      </ol>
      {source && <p className="text-xs text-ink-muted">{t('source', { source })}</p>}
    </section>
  );
}
