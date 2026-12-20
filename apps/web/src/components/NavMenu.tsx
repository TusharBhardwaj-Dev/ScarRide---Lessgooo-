'use client';

import {
  Bookmark,
  Building2,
  Gauge,
  Handshake,
  House,
  Info,
  LifeBuoy,
  LogIn,
  LogOut,
  Luggage,
  Map as MapIcon,
  SlidersHorizontal,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Ticket,
  TrainFront,
  TramFront,
  TriangleAlert,
  UsersRound,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ComponentType } from 'react';
import { logOut } from '@/lib/actions';

interface Item {
  href: string;
  key:
    | 'home'
    | 'trips'
    | 'tickets'
    | 'trains'
    | 'metro'
    | 'alerts'
    | 'meet'
    | 'kits'
    | 'commute'
    | 'admin'
    | 'safety'
    | 'coverage'
    | 'trust'
    | 'settings'
    | 'help'
    | 'partners'
    | 'limits'
    | 'adminMaps';
  icon: ComponentType<{ size?: number; 'aria-hidden'?: boolean }>;
}

const MAIN: Item[] = [
  { href: '/', key: 'home', icon: House },
  { href: '/trips', key: 'trips', icon: Bookmark },
  { href: '/tickets', key: 'tickets', icon: Ticket },
  { href: '/trains', key: 'trains', icon: TrainFront },
  { href: '/metro', key: 'metro', icon: TramFront },
  { href: '/alerts', key: 'alerts', icon: TriangleAlert },
  { href: '/meet', key: 'meet', icon: UsersRound },
  { href: '/kits', key: 'kits', icon: Luggage },
  { href: '/commute', key: 'commute', icon: Building2 },
  { href: '/safety', key: 'safety', icon: ShieldAlert },
  { href: '/coverage', key: 'coverage', icon: MapIcon },
  { href: '/trust', key: 'trust', icon: ShieldCheck },
];
const ADMIN: Item[] = [
  { href: '/admin', key: 'admin', icon: SlidersHorizontal },
  { href: '/admin/maps', key: 'adminMaps', icon: Gauge },
];

/**
 * Bottom of the menu, in this exact order (brief §4.4):
 *   Settings · Help · For Partners  →  Limits & Disclaimers  →  Log out (or Sign in for visitors)
 */
const BOTTOM: Item[] = [
  { href: '/settings', key: 'settings', icon: Settings },
  { href: '/help', key: 'help', icon: LifeBuoy },
  { href: '/partners', key: 'partners', icon: Handshake },
  { href: '/limits', key: 'limits', icon: Info },
];

const rowClass =
  'flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left lg:py-[7px] text-[15px] text-ink hover:bg-surface-2 aria-[current=page]:bg-surface-2 aria-[current=page]:font-semibold';

export function NavMenu({
  signedIn,
  admin = false,
  onNavigate,
}: {
  signedIn: boolean;
  admin?: boolean;
  onNavigate?: () => void;
}) {
  const t = useTranslations('common');
  const pathname = usePathname();
  const link = ({ href, key, icon: Icon }: Item) => (
    <li key={key}>
      <Link
        href={href}
        className={rowClass}
        aria-current={pathname === href ? 'page' : undefined}
        onClick={onNavigate}
        data-menu-item={key}
      >
        <Icon aria-hidden size={20} />
        {t(key)}
      </Link>
    </li>
  );
  return (
    <nav aria-label={t('menu')} className="flex h-full flex-col" data-testid="nav-menu">
      <ul className="space-y-0.5">{(admin ? [...MAIN, ...ADMIN] : MAIN).map(link)}</ul>
      <ul className="mt-auto space-y-0.5 border-t border-line pt-2" data-testid="menu-bottom">
        {BOTTOM.map(link)}
        <li>
          {signedIn ? (
            <form action={logOut}>
              <button type="submit" className={rowClass} data-menu-item="logout">
                <LogOut aria-hidden size={20} />
                {t('logOut')}
              </button>
            </form>
          ) : (
            <Link href="/sign-in" className={rowClass} onClick={onNavigate} data-menu-item="signin">
              <LogIn aria-hidden size={20} />
              {t('signIn')}
            </Link>
          )}
        </li>
      </ul>
    </nav>
  );
}
