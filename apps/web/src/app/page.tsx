import {
  Bike,
  Bus,
  CarTaxiFront,
  Footprints,
  TrainFront,
  TrainFrontTunnel,
  TramFront,
  Car,
} from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { MapPanel } from '@/components/map/MapPanel';
import { SourceChip } from '@/components/SourceChip';
import { publicApiUrl } from '@/lib/server';

const MODES = [
  { key: 'metro', icon: TrainFrontTunnel },
  { key: 'bus', icon: Bus },
  { key: 'local', icon: TramFront },
  { key: 'rail', icon: TrainFront },
  { key: 'auto', icon: Car },
  { key: 'cab', icon: CarTaxiFront },
  { key: 'bike', icon: Bike },
  { key: 'walk', icon: Footprints },
] as const;

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const t = await getTranslations('home');
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 lg:px-8 lg:py-10">
      <h1 className="text-2xl font-bold tracking-tight lg:text-3xl">{t('title')}</h1>

      <div className="mt-4">
        <MapPanel apiUrl={publicApiUrl()} />
      </div>

      <form
        className="mt-4 rounded-lg border border-line bg-surface p-4 shadow-1"
        aria-describedby="planner-status"
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-sm font-medium">{t('from')}</span>
            <input
              disabled
              placeholder={t('fromPlaceholder')}
              className="h-11 w-full rounded-md border border-line bg-bg px-3 text-ink placeholder:text-ink-muted disabled:cursor-not-allowed"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-medium">{t('to')}</span>
            <input
              disabled
              placeholder={t('toPlaceholder')}
              className="h-11 w-full rounded-md border border-line bg-bg px-3 text-ink placeholder:text-ink-muted disabled:cursor-not-allowed"
            />
          </label>
        </div>
        <p id="planner-status" className="mt-3 text-sm text-ink-muted" data-testid="planner-status">
          {t('notOpen')}
        </p>
      </form>

      <section className="mt-10" aria-labelledby="modes-title">
        <h2 id="modes-title" className="text-lg font-semibold">
          {t('modesTitle')}
        </h2>
        <p className="mt-1 max-w-prose text-ink-muted">{t('modesBody')}</p>
        <ul className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {MODES.map(({ key, icon: Icon }) => (
            <li
              key={key}
              className="flex items-center gap-2 rounded-md border border-line px-3 py-2.5"
            >
              <Icon aria-hidden size={20} className="text-ink-muted" />
              <span className="text-sm font-medium">{t(`modes.${key}`)}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-10" aria-labelledby="labels-title">
        <h2 id="labels-title" className="text-lg font-semibold">
          {t('labelsTitle')}
        </h2>
        <p className="mt-1 max-w-prose text-ink-muted">{t('labelsBody')}</p>
        <p className="mt-3 flex flex-wrap gap-2">
          <SourceChip provenance="live" withLimitsLink={false} />
          <SourceChip provenance="estimated" withLimitsLink={false} />
          <SourceChip provenance="demo" withLimitsLink={false} />
        </p>
        <p className="mt-3">
          <Link href="/limits">{t('labelsLink')}</Link>
        </p>
      </section>
    </div>
  );
}
