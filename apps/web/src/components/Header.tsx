import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import type { SafetyNumber } from '@scarride/config';
import { SosButton } from './safety/Safety';
import { Logo } from './Logo';
import { LanguageToggle } from './LanguageToggle';
import { ThemeToggle } from './ThemeToggle';

export async function Header({ sos, demo }: { sos: SafetyNumber; demo: boolean }) {
  const t = await getTranslations('common');
  return (
    <header
      className="sticky top-0 z-20 shrink-0 border-b border-line bg-bg/95 backdrop-blur"
      data-testid="site-header"
    >
      <div className="flex min-h-14 flex-wrap items-center gap-x-3 px-4 lg:px-6">
        <Link
          href="/"
          className="flex items-center gap-2.5 text-ink no-underline"
          data-testid="header-logo"
        >
          <Logo size={32} alt={t('brandAlt')} />
          <span className="text-[17px] font-bold tracking-tight">
            ScarRide
            <span className="hidden font-medium text-ink-muted sm:inline"> - Lessgooo!</span>
          </span>
        </Link>
        <div className="ml-auto flex items-center gap-1">
          {/* On phones SOS is in the bar at the bottom. */}
          <div className="hidden lg:block">
            <SosButton
              number={sos}
              demo={demo}
              size={17}
              className="inline-flex h-11 items-center gap-1.5 rounded-md px-3 text-sm font-bold text-danger hover:bg-surface-2"
            />
          </div>
          <LanguageToggle />
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
