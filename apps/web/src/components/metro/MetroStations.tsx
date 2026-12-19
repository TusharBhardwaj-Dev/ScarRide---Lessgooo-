'use client';

import { ChevronDown, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';
import type { GuideStation } from '@/lib/metro';

const KINDS = ['lift', 'escalator', 'stairs'] as const;

/** Station list with a name filter. A link such as /metro#AME opens that station. */
export function MetroStations({ stations }: { stations: GuideStation[] }) {
  const t = useTranslations('metro');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [liftOnly, setLiftOnly] = useState(false);
  const sorted = useMemo(
    () => [...stations].sort((a, b) => a.name.localeCompare(b.name)),
    [stations],
  );
  const shown = sorted.filter((s) => s.name.toLowerCase().includes(q.trim().toLowerCase()));

  useEffect(() => {
    const go = () => {
      const id = decodeURIComponent(location.hash.slice(1));
      if (!id) return;
      setQ('');
      setOpen(id);
      requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView());
    };
    go();
    window.addEventListener('hashchange', go);
    return () => window.removeEventListener('hashchange', go);
  }, []);

  return (
    <>
      <label className="block text-sm font-medium">
        {t('filter')}
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="mt-1 block h-11 w-full rounded-md border border-line bg-surface px-3"
          data-testid="station-filter"
        />
      </label>
      <label className="my-2 flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium">
        <input
          type="checkbox"
          checked={liftOnly}
          onChange={(e) => setLiftOnly(e.target.checked)}
          className="size-5"
          data-testid="lift-only"
        />
        {t('liftOnly')}
      </label>
      <p className="text-sm text-ink-muted" aria-live="polite">
        {t('count', { count: shown.length })}
      </p>
      <ul className="list-none space-y-2 pl-0" data-testid="station-list">
        {shown.map((s) => (
          <li key={s.id} id={s.id}>
            <details
              open={open === s.id}
              onToggle={(e) => {
                const isOpen = e.currentTarget.open;
                setOpen((o) => (isOpen ? s.id : o === s.id ? null : o));
              }}
              className="group rounded-lg border border-line bg-surface"
              data-station={s.id}
            >
              <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-2 px-3 py-2">
                <ChevronDown
                  aria-hidden
                  size={16}
                  className="transition group-open:rotate-180 motion-reduce:transition-none"
                />
                <span className="font-semibold">{s.name}</span>
                {s.lines.map((l) => (
                  <span
                    key={l.name}
                    className="rounded px-1.5 py-0.5 text-xs font-semibold"
                    style={{ backgroundColor: l.color, color: l.textColor }}
                  >
                    {l.name}
                  </span>
                ))}
              </summary>
              <Station s={s} liftOnly={liftOnly} />
            </details>
          </li>
        ))}
      </ul>
    </>
  );
}

function Station({ s, liftOnly }: { s: GuideStation; liftOnly: boolean }) {
  const t = useTranslations('metro');
  const arms = [
    ...new Set(s.entrances.filter((e) => !liftOnly || e.kinds.includes('lift')).map((e) => e.arm)),
  ].sort();
  return (
    <div className="border-t border-line px-3 pb-3 text-sm">
      <h3 className="text-sm">{t('platforms')}</h3>
      <ul className="list-none space-y-1 pl-0" data-testid="platforms">
        {s.lines.flatMap((l) =>
          l.directions.map((d) => (
            <li key={`${l.name}-${d.towards}`}>
              {t(d.platforms.length > 1 ? 'platformEither' : 'platform', {
                platform: d.platforms.join(', '),
                line: l.name,
                towards: d.towards,
              })}
            </li>
          )),
        )}
      </ul>
      <h3 className="text-sm">{t(liftOnly ? 'entrancesLift' : 'entrances')}</h3>
      <ul className="list-none space-y-1 pl-0" data-testid="entrances">
        {arms.map((arm) => {
          const here = s.entrances.filter((e) => e.arm === arm);
          const kinds = KINDS.filter((k) => here.some((e) => e.kinds.includes(k)));
          return (
            <li key={arm} data-arm={arm}>
              <span className="font-medium">{t('arm', { arm })}</span>:{' '}
              {kinds.map((k) => t(`kind.${k}`)).join(', ')}
              {(liftOnly
                ? here.filter((e) => e.kinds.includes('lift')).every((e) => e.doubt)
                : here.some((e) => e.doubt)) && (
                <span className="ml-1 inline-flex items-center gap-1 text-ink-muted">
                  <TriangleAlert aria-hidden size={13} />
                  {t('doubt')}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
