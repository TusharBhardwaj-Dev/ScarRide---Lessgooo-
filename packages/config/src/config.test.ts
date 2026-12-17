import { describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { ConfigError, resolveRuntime } from './runtime.js';
import { resolveCapability, type Flags } from './flags.js';
import { CONTENT_LANGS, findRepoRoot, loadContact, loadFlags, loadLimits } from './load.js';

describe('resolveRuntime', () => {
  it('defaults to live mode in dev', () => {
    expect(resolveRuntime({})).toEqual({ appMode: 'live', deployEnv: 'dev', devAuthStub: true });
  });
  it('allows demo on a demo deployment', () => {
    expect(resolveRuntime({ APP_MODE: 'demo', DEPLOY_ENV: 'demo' }).appMode).toBe('demo');
  });
  it.each(['production', 'staging'])('refuses demo mode on %s', (env) => {
    expect(() => resolveRuntime({ APP_MODE: 'demo', DEPLOY_ENV: env })).toThrow(ConfigError);
  });
  it('refuses the dev sign-in stub in production', () => {
    expect(() => resolveRuntime({ AUTH_DEV_STUB: '1', DEPLOY_ENV: 'production' })).toThrow(
      /AUTH_DEV_STUB/,
    );
  });
  it('production has no sign-in stub by default', () => {
    expect(resolveRuntime({ DEPLOY_ENV: 'production' }).devAuthStub).toBe(false);
  });
  it('rejects unknown modes', () => {
    expect(() => resolveRuntime({ APP_MODE: 'fake' })).toThrow(/APP_MODE/);
  });
});

describe('resolveCapability', () => {
  const flags: Flags = {
    defaults: { cabQuotes: 'demo', maps: 'live' },
    regions: { 'in-xx-test': { maps: 'off' } },
    mapProfiles: { G: true, O: true, I: false },
  };
  it('never runs a demo capability in live mode', () => {
    expect(resolveCapability(flags, 'cabQuotes', 'live')).toEqual({
      mode: 'off',
      downgradedFrom: 'demo',
    });
  });
  it('runs demo capability in demo mode', () => {
    expect(resolveCapability(flags, 'cabQuotes', 'demo')).toEqual({ mode: 'demo' });
  });
  it('region overrides default', () => {
    expect(resolveCapability(flags, 'maps', 'live', 'in-xx-test').mode).toBe('off');
    expect(resolveCapability(flags, 'maps', 'live', 'in-yy-other').mode).toBe('live');
  });
  it('unknown capability config is off', () => {
    expect(resolveCapability(flags, 'tolls', 'demo').mode).toBe('off');
  });
});

describe('repository config files', () => {
  const root = findRepoRoot(fileURLToPath(new URL('.', import.meta.url)));
  it('contact.yaml is valid and has tel/mailto-ready values', () => {
    const c = loadContact(root);
    expect(c.phone.e164).toBe('+917305593931');
    expect(c.email).toContain('@');
  });
  it('flags.yaml is valid', () => {
    expect(() => loadFlags(root)).not.toThrow();
  });
  it.each(CONTENT_LANGS)('limits.%s.yaml is valid and has all ten items', (lang) => {
    const l = loadLimits(lang, root);
    expect(l.items.map((i) => i.id)).toEqual([
      'cabs',
      'tickets',
      'coverage',
      'live-status',
      'maps',
      'estimates',
      'safety',
      'privacy',
      'demo',
      'independence',
    ]);
  });
});

describe('regions and budgets', () => {
  const root = findRepoRoot(fileURLToPath(new URL('.', import.meta.url)));
  it('loads regions and the default region exists', async () => {
    const { loadRegions } = await import('./load.js');
    const { defaultId, regions } = loadRegions(root);
    expect(regions.map((r) => r.id)).toContain(defaultId);
    for (const r of regions) {
      const [w, s, e, n] = r.bbox;
      expect(r.center[0]).toBeGreaterThan(w);
      expect(r.center[0]).toBeLessThan(e);
      expect(r.center[1]).toBeGreaterThan(s);
      expect(r.center[1]).toBeLessThan(n);
    }
  });
  it('Google is not allowed until the owner sets a cap', async () => {
    const { loadBudgets } = await import('./load.js');
    expect(loadBudgets(root).caps.google?.dynamicMapLoads).toBe(0);
  });
});
