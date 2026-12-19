'use client';

import { Bookmark } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { countTrips } from '@/lib/saved/store';

/** A way to the saved trips wherever a rider may be stuck without a connection. */
export function SavedTripsLink() {
  const t = useTranslations('saved');
  const [count, setCount] = useState(0);
  useEffect(() => {
    countTrips().then(setCount, () => {});
  }, []);
  if (!count) return null;
  return (
    <Link
      href="/trips"
      className="inline-flex min-h-9 items-center gap-1.5 text-sm text-link underline"
      data-testid="saved-trips-link"
    >
      <Bookmark aria-hidden size={15} />
      {t('open', { count })}
    </Link>
  );
}
