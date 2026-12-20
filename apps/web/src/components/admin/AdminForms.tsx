'use client';

import { useTranslations } from 'next-intl';
import { useActionState } from 'react';
import {
  createOrg,
  decideHazard,
  removeOrg,
  setDemoOpen,
  setFlag,
  type Outcome,
} from '@/lib/admin';

const field = 'mt-1 block h-11 w-full rounded-md border border-line bg-bg px-3 text-sm';
const button =
  'inline-flex min-h-11 items-center justify-center rounded-md border border-line px-3 text-sm font-medium hover:bg-surface-2 disabled:opacity-60';
const main =
  'inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 text-sm font-semibold text-on-primary disabled:opacity-60';

const CODES = [
  'needs-agreement',
  'demo-only',
  'unknown-city',
  'outside-region',
  'bad-request',
  'sign-in',
  'api-down',
] as const;

function Said({ state }: { state: Outcome | null }) {
  const t = useTranslations('console');
  const code = CODES.find((c) => c === state?.code) ?? 'error';
  return (
    <p
      role="status"
      className={`text-sm empty:hidden ${state?.ok ? '' : 'text-danger'}`}
      data-testid="admin-outcome"
    >
      {state && (state.ok ? t('done') : t(`problem.${code}`))}
    </p>
  );
}

function ReasonField() {
  const t = useTranslations('console');
  return (
    <label className="block text-sm font-medium">
      {t('reason')}
      <input name="reason" required minLength={5} maxLength={300} className={field} />
    </label>
  );
}

export interface CityOption {
  id: string;
  name: string;
}

export function FlagForm({
  capabilities,
  cities,
  demo,
}: {
  capabilities: { id: string; name: string }[];
  cities: CityOption[];
  demo: boolean;
}) {
  const t = useTranslations('console');
  const [state, act, busy] = useActionState(setFlag, null);
  return (
    <form action={act} className="grid gap-3 sm:grid-cols-2" data-testid="flag-form">
      <label className="block text-sm font-medium">
        {t('capability')}
        <select name="capability" className={field}>
          {capabilities.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm font-medium">
        {t('city')}
        <select name="region" className={field}>
          <option value="">{t('allCities')}</option>
          {cities.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm font-medium">
        {t('newMode')}
        <select name="mode" className={field}>
          <option value="off">{t('mode.off')}</option>
          {demo && <option value="demo">{t('mode.demo')}</option>}
          <option value="live">{t('mode.live')}</option>
          <option value="">{t('mode.file')}</option>
        </select>
      </label>
      <ReasonField />
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <button type="submit" disabled={busy} className={main}>
          {t('change')}
        </button>
        <Said state={state} />
      </div>
    </form>
  );
}

export function DemoForm({ open }: { open: boolean }) {
  const t = useTranslations('console');
  const [state, act, busy] = useActionState(setDemoOpen, null);
  return (
    <form action={act} className="max-w-md space-y-3" data-testid="demo-form">
      <input type="hidden" name="open" value={String(!open)} />
      <ReasonField />
      <button type="submit" disabled={busy} className={button}>
        {open ? t('closeDemo') : t('openDemo')}
      </button>
      <Said state={state} />
    </form>
  );
}

export function HazardForm({ id, waiting }: { id: string; waiting: boolean }) {
  const t = useTranslations('console');
  const [state, act, busy] = useActionState(decideHazard, null);
  return (
    <form action={act} className="mt-2 flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      {waiting && (
        <button type="submit" name="show" value="true" disabled={busy} className={button}>
          {t('show')}
        </button>
      )}
      <button type="submit" name="show" value="false" disabled={busy} className={button}>
        {waiting ? t('refuse') : t('takeDown')}
      </button>
      <Said state={state} />
    </form>
  );
}

export function OrgForm({ cities }: { cities: CityOption[] }) {
  const t = useTranslations('console');
  const [state, act, busy] = useActionState(createOrg, null);
  return (
    <form action={act} className="grid gap-3 sm:grid-cols-2" data-testid="org-form">
      <label className="block text-sm font-medium">
        {t('orgName')}
        <input name="name" required maxLength={80} className={field} />
      </label>
      <label className="block text-sm font-medium">
        {t('city')}
        <select name="region" className={field}>
          {cities.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm font-medium">
        {t('gateName')}
        <input name="gate" required maxLength={80} className={field} />
      </label>
      <label className="block text-sm font-medium">
        {t('gateAt')}
        <input
          name="at"
          required
          placeholder="28.5456, 77.1855"
          pattern="\s*\d+(\.\d+)?\s*,\s*\d+(\.\d+)?\s*"
          className={field}
        />
      </label>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <button type="submit" disabled={busy} className={main}>
          {t('createOrg')}
        </button>
        <Said state={state} />
      </div>
      {state?.made && (
        <div
          className="rounded-md border border-line bg-surface p-3 text-sm sm:col-span-2"
          data-testid="org-made"
        >
          <p>{t('keyOnce')}</p>
          <p>
            {t('code')}: <code>{state.made.code}</code>
          </p>
          <p className="break-all">
            {t('key')}: <code>{state.made.key}</code>
          </p>
        </div>
      )}
    </form>
  );
}

export function RemoveOrgForm({ code, name }: { code: string; name: string }) {
  const t = useTranslations('console');
  const [state, act, busy] = useActionState(removeOrg, null);
  return (
    <form
      action={act}
      className="mt-2"
      onSubmit={(e) => {
        if (!window.confirm(t('removeSure', { name }))) e.preventDefault();
      }}
    >
      <input type="hidden" name="code" value={code} />
      <button type="submit" disabled={busy} className={button}>
        {t('removeOrg')}
      </button>
      <Said state={state} />
    </form>
  );
}
