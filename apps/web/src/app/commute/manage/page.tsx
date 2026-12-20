import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { OrgDashboard } from '@/components/commute/OrgDashboard';
import { Page } from '@/components/Page';
import { getRuntime, publicApiUrl } from '@/lib/server';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('orgAdmin'))('title'), robots: { index: false } };
}
export const dynamic = 'force-dynamic';

/** Public on purpose: it opens only the made-up campus of a Demo server (apps/api demo-org.ts). */
const DEMO_KEY = 'demo-campus-key';

export default async function ManagePage() {
  const t = await getTranslations('orgAdmin');
  return (
    <Page title={t('title')} note={t('intro')}>
      <OrgDashboard
        apiUrl={publicApiUrl()}
        demoKey={getRuntime().appMode === 'demo' ? DEMO_KEY : undefined}
      />
    </Page>
  );
}
