import { TriangleAlert } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { publicApiUrl } from '@/lib/server';
import { Presenter } from './demo/Presenter';

/** Persistent banner whenever APP_MODE=demo (ADR-004 §3). Not dismissible. */
export async function DemoBanner() {
  const t = await getTranslations('demo');
  return (
    <div role="status" className="bg-banner-demo-bg text-banner-demo" data-testid="demo-banner">
      <p className="flex flex-wrap items-center justify-center gap-x-2 px-4 py-2 text-center text-sm font-medium">
        <TriangleAlert aria-hidden size={16} />
        {t('banner')}
        <Link href="/limits#demo" className="text-banner-demo underline">
          {t('learnMore')}
        </Link>
      </p>
      <Presenter apiUrl={publicApiUrl()} />
    </div>
  );
}
