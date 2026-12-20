'use client';

import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { PLAN_AGAIN, type PlanAgain } from '@/lib/saved/store';

/** Ticked items, kept on this phone only. */
const KEY = 'sr-kits';
type Ticks = Record<string, string[]>;
function read(): Ticks {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Ticks;
  } catch {
    return {};
  }
}

interface Item {
  id: string;
  text: string;
  url?: string | undefined;
}
type Place = { name: string; at: [number, number] };

export function KitTools({
  id,
  lists,
  plan,
}: {
  id: string;
  lists: { title: string; items: Item[] }[];
  plan?: { regionId: string; from: Place; to: Place } | undefined;
}) {
  const t = useTranslations('kits');
  const router = useRouter();
  const [done, setDone] = useState<string[]>([]);
  useEffect(() => setDone(read()[id] ?? []), [id]);

  function tick(item: string, on: boolean) {
    const next = on ? [...done, item] : done.filter((x) => x !== item);
    setDone(next);
    try {
      localStorage.setItem(KEY, JSON.stringify({ ...read(), [id]: next }));
    } catch {
      // Storage is switched off: the ticks last until the page is left.
    }
  }
  function open() {
    if (!plan) return;
    const place = (p: Place) => ({ id: `kit:${p.name}`, name: p.name, location: p.at });
    const again: PlanAgain = {
      regionId: plan.regionId,
      from: { ...place(plan.from), profile: 'O' },
      to: { ...place(plan.to), profile: 'O' },
    };
    sessionStorage.setItem(PLAN_AGAIN, JSON.stringify(again));
    router.push('/');
  }

  return (
    <>
      {plan && (
        <button
          type="button"
          onClick={open}
          className="mt-4 h-11 rounded-md bg-primary px-5 font-semibold text-on-primary"
          data-testid={`kit-plan-${id}`}
        >
          {t('plan', { from: plan.from.name, to: plan.to.name })}
        </button>
      )}
      {lists.map((l) => (
        <fieldset key={l.title} className="mt-4 min-w-0">
          <legend className="font-semibold">{l.title}</legend>
          {l.items.map((x) => (
            <div key={x.id} className="mt-1">
              <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2">
                <input
                  type="checkbox"
                  className="mt-1 size-4 shrink-0"
                  checked={done.includes(x.id)}
                  onChange={(e) => tick(x.id, e.target.checked)}
                />
                <span>{x.text}</span>
              </label>
              {x.url && (
                <a
                  href={x.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ml-7 block w-fit text-sm break-all"
                >
                  {new URL(x.url).hostname.replace(/^www\./, '')}
                </a>
              )}
            </div>
          ))}
        </fieldset>
      ))}
    </>
  );
}
