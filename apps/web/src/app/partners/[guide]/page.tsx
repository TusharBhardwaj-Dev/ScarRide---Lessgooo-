import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { getLocale, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { findRepoRoot } from '@scarride/config';
import { Markdown } from '@/components/Markdown';
import { Page } from '@/components/Page';
import { PARTNER_GUIDES } from '@/lib/partners';

export const dynamic = 'force-dynamic';

async function guide(id: string) {
  if (!PARTNER_GUIDES.some((g) => g === id)) notFound();
  const path = join(/* turbopackIgnore: true */ findRepoRoot(), 'docs', 'partners', `${id}.md`);
  const source = await readFile(path, 'utf8');
  return { source, title: /^# (.+)$/m.exec(source)?.[1] ?? id };
}
type Props = { params: Promise<{ guide: string }> };

export async function generateMetadata({ params }: Props) {
  return { title: (await guide((await params).guide)).title };
}

/** An integration guide from docs/partners, as it is in the repository. */
export default async function GuidePage({ params }: Props) {
  const t = await getTranslations('partners');
  const { source, title } = await guide((await params).guide);
  const english = (await getLocale()) === 'en';
  return (
    <Page title={title} note={english ? undefined : t('englishOnly')}>
      <p>
        <Link href="/partners">{t('back')}</Link>
      </p>
      <div lang="en" data-testid="partner-guide">
        <Markdown source={source} />
      </div>
    </Page>
  );
}
