import type { Metadata, Viewport } from 'next';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getMessages, getTranslations } from 'next-intl/server';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { dark, light } from '@scarride/design-tokens';
import { DemoBanner } from '@/components/DemoBanner';
import { DemoGate } from '@/components/demo/DemoGate';
import { ErrorWatch } from '@/components/ErrorWatch';
import { Header } from '@/components/Header';
import { MobileDock } from '@/components/MobileDock';
import { NavMenu } from '@/components/NavMenu';
import { Providers } from '@/components/Providers';
import { Reminders } from '@/components/reminders/Reminders';
import { RegisterServiceWorker } from '@/components/RegisterServiceWorker';
import { footerLinks, SiteFooter } from '@/components/SiteFooter';
import {
  getContact,
  getRuntime,
  getSafety,
  getSession,
  isAdmin,
  isDemoOpen,
  isIndexed,
  publicApiUrl,
} from '@/lib/server';
import './globals.css';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('meta');
  return {
    metadataBase: new URL(process.env.SITE_URL ?? 'http://localhost:3000'),
    title: { default: t('title'), template: `%s · ScarRide` },
    description: t('description'),
    applicationName: 'ScarRide',
    ...(isIndexed() ? {} : { robots: { index: false, follow: false } }),
    icons: {
      icon: [
        { url: '/brand/logo.svg', type: 'image/svg+xml' },
        { url: '/brand/logo_32x32.png', sizes: '32x32', type: 'image/png' },
        { url: '/brand/logo_16x16.png', sizes: '16x16', type: 'image/png' },
      ],
      shortcut: '/brand/logo.ico',
      apple: [{ url: '/brand/logo_180x180.png', sizes: '180x180' }],
    },
    appleWebApp: { capable: true, title: 'ScarRide', statusBarStyle: 'default' },
    openGraph: {
      type: 'website',
      siteName: 'ScarRide - Lessgooo!',
      title: t('title'),
      description: t('description'),
    },
    twitter: { card: 'summary_large_image' },
  };
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: light.bg },
    { media: '(prefers-color-scheme: dark)', color: dark.bg },
  ],
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const runtime = getRuntime();
  const nonce = (await headers()).get('x-nonce');
  const contact = getContact();
  const session = await getSession();
  const admin = await isAdmin();
  const locale = await getLocale();
  const messages = await getMessages();
  const t = await getTranslations('common');
  const ta = await getTranslations('account');
  const ts = await getTranslations('signIn');
  const sos = getSafety().find((n) => n.main) ?? getSafety()[0];
  if (!sos) throw new Error('config/safety.yaml has no number');
  const links = await footerLinks(contact);
  const accountLabel = session ? ta('signedInAs', { name: ts('testName') }) : ta('visitor');

  return (
    <html lang={locale} suppressHydrationWarning data-app-mode={runtime.appMode}>
      <body className="bg-bg text-ink antialiased">
        <NextIntlClientProvider locale={locale} messages={messages}>
          <Providers {...(nonce ? { nonce } : {})}>
            <a
              href="#main"
              className="sr-only z-50 rounded-md bg-primary px-4 py-2 text-on-primary focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
            >
              {t('skipToContent')}
            </a>
            {/* Desktop: fixed-height app frame, only the content column scrolls (room for the
                map in Phase 2). Phones: normal page scroll with the dock fixed at the bottom. */}
            <div className="lg:flex lg:h-dvh lg:flex-col">
              {runtime.appMode === 'demo' && <DemoBanner />}
              <Header sos={sos} demo={runtime.appMode === 'demo'} />
              <div className="lg:flex lg:min-h-0 lg:flex-1">
                <aside
                  className="hidden w-64 shrink-0 flex-col overflow-y-auto border-r border-line bg-bg p-3 lg:flex"
                  data-testid="sidebar"
                >
                  <p className="px-3 pb-2 text-sm text-ink-muted">{accountLabel}</p>
                  <div className="flex-1">
                    <NavMenu signedIn={!!session} admin={admin} />
                  </div>
                </aside>
                <div
                  className="relative flex min-w-0 flex-1 flex-col lg:overflow-y-auto"
                  data-testid="content-column"
                >
                  <main id="main" className="pb-dock flex-1" tabIndex={-1}>
                    <Reminders apiUrl={publicApiUrl()} />
                    {runtime.appMode === 'demo' ? (
                      <DemoGate open={await isDemoOpen()}>{children}</DemoGate>
                    ) : (
                      children
                    )}
                  </main>
                  <SiteFooter contact={contact} />
                </div>
              </div>
            </div>
            <MobileDock
              contact={contact}
              links={links}
              signedIn={!!session}
              accountLabel={accountLabel}
              sos={sos}
              demo={runtime.appMode === 'demo'}
            />
            <RegisterServiceWorker />
            <ErrorWatch apiUrl={publicApiUrl()} />
          </Providers>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
