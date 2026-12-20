import { getTranslations } from 'next-intl/server';
import { DeleteMyData } from '@/components/DeleteMyData';
import { LanguageSettings } from '@/components/LanguageToggle';
import { Page } from '@/components/Page';
import { SourceChip } from '@/components/SourceChip';
import { ThemeSettings } from '@/components/ThemeSettings';
import { getRuntime } from '@/lib/server';

export async function generateMetadata() {
  return { title: (await getTranslations('settings'))('title') };
}

export default async function SettingsPage() {
  const t = await getTranslations('settings');
  const { appMode } = getRuntime();
  return (
    <Page title={t('title')}>
      <h2>{t('appearance')}</h2>
      <div className="space-y-6">
        <ThemeSettings />
        <LanguageSettings />
      </div>
      <h2>{t('dataMode')}</h2>
      <p className="flex flex-wrap items-center gap-2" data-testid="data-mode">
        <SourceChip provenance={appMode === 'demo' ? 'demo' : 'live'} />
        <span>{appMode === 'demo' ? t('modeDemo') : t('modeLive')}</span>
      </p>
      <h2>{t('yourData')}</h2>
      <p>{t('yourDataBody')}</p>
      <DeleteMyData />
    </Page>
  );
}
