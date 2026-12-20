import { MoonStar } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';

/** Between 9 pm and 5 am: what to look out for, and what we can't know (R5). */
export function NightNote({ at }: { at: number }) {
  const t = useTranslations('safety');
  const hour = Math.floor(at / 3_600_000 + 5.5) % 24;
  if (hour >= 5 && hour < 21) return null;
  return (
    <aside
      className="flex gap-3 rounded-lg border border-line bg-surface p-3 text-sm"
      data-testid="night-note"
    >
      <MoonStar aria-hidden size={18} className="mt-0.5 shrink-0" />
      <p className="m-0">
        <span className="font-semibold">{t('nightTitle')}</span> {t('night')}{' '}
        <Link href="/safety" className="text-link underline">
          {t('title')}
        </Link>
      </p>
    </aside>
  );
}
