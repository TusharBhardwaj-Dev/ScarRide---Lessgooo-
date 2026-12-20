'use client';

import { useTranslations } from 'next-intl';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

/** While an admin has closed the demonstration, only these pages still open. */
const STILL_OPEN = ['/admin', '/sign-in', '/limits', '/privacy', '/terms', '/partners'];

export function DemoGate({ open, children }: { open: boolean; children: ReactNode }) {
  const t = useTranslations('demo');
  const path = usePathname();
  if (open || STILL_OPEN.some((p) => path === p || path.startsWith(`${p}/`))) return children;
  return (
    <div className="mx-auto max-w-3xl px-4 py-10" data-testid="demo-closed">
      <h1 className="text-2xl font-bold">{t('closedTitle')}</h1>
      <p className="mt-2">{t('closed')}</p>
    </div>
  );
}
