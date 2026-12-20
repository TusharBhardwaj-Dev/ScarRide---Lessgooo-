'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { forgetEverything } from '@/lib/forget';

export function DeleteMyData() {
  const t = useTranslations('settings');
  const [problem, setProblem] = useState(false);
  async function run() {
    if (!window.confirm(t('deleteConfirm'))) return;
    const done = await forgetEverything().catch(() => false);
    if (done) location.assign('/');
    else setProblem(true);
  }
  return (
    <div className="mt-3">
      <button
        type="button"
        onClick={() => void run()}
        className="h-11 rounded-md border border-danger px-4 font-semibold text-danger"
        data-testid="delete-my-data"
      >
        {t('delete')}
      </button>
      {problem && (
        <p role="alert" className="mt-2">
          {t('deleteProblem')}
        </p>
      )}
    </div>
  );
}
