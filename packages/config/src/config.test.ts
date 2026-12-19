import { describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { ConfigError, resolveRuntime } from './runtime.js';
import { resolveCapability, type Flags } from './flags.js';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  CONTENT_LANGS,
  findRepoRoot,
  loadContact,
  loadFlags,
  loadLimits,
  loadTolls,
} from './load.js';

describe('resolveRuntime', () => {
  it('defaults to live mode in dev', () => {
    expect(resolveRuntime({})).toEqual({
      appMode: 'live',
      deployEnv: 'dev',
      devAuthStub: true,
      rideRecorder: false,
    });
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
  it('refuses the test ride recorder in production and staging', () => {
    for (const DEPLOY_ENV of ['production', 'staging'])
      expect(() => resolveRuntime({ RIDE_RECORDER: '1', DEPLOY_ENV })).toThrow(/RIDE_RECORDER/);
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
  it('every city stands on its own, and neighbours share only their files', async () => {
    const { loadRegions } = await import('./load.js');
    const { regions } = loadRegions(root);
    const delhi = regions.filter((r) => r.area === 'in-dl-ncr');
    expect(delhi.map((r) => r.name.en).sort()).toEqual([
      'Bahadurgarh',
      'Bulandshahr',
      'Delhi',
      'Faridabad',
      'Ghaziabad',
      'Greater Noida',
      'Gurugram',
      'Hapur',
      'Meerut',
      'Noida',
      'Palwal',
      'Sonipat',
    ]);
    // No entry stands for the whole region.
    expect(regions.some((r) => /ncr/i.test(`${r.id} ${r.name.en}`))).toBe(false);
    const code: Record<string, string> = { dl: 'Delhi', hr: 'Haryana', up: 'Uttar Pradesh' };
    for (const r of delhi) {
      expect(r.state.en).toBe(code[r.id.slice(3, 5)]);
      expect(r.within).toBeDefined();
      expect([r.bbox, r.pack]).toEqual([delhi[0]?.bbox, delhi[0]?.pack]);
    }
    expect(new Set(regions.map((r) => r.center.join())).size).toBe(regions.length);
  });
  it('a city is live for public transport only where a timetable in use has stops', async () => {
    const { loadFlags, loadRegions, loadTransitManifests } = await import('./load.js');
    const { regions } = loadRegions(root);
    const manifests = loadTransitManifests(regions, join(root, 'packs'));
    const flags = loadFlags(root);
    for (const r of regions) {
      const reached = !!manifests
        .get(r.id)
        ?.feeds.some((f) => f.status === 'in use' && (!f.cities || (f.cities[r.id] ?? 0) > 0));
      expect([r.id, flags.regions[r.id]?.transitRouting === 'live']).toEqual([r.id, reached]);
    }
  });
  it('Google is not allowed until the owner sets a cap', async () => {
    const { loadBudgets } = await import('./load.js');
    expect(loadBudgets(root).caps.google?.dynamicMapLoads).toBe(0);
  });
});

describe('toll tables', () => {
  const plaza = (id: string) => `
  - id: ${id}
    name: { en: Test plaza }
    location: [80.25, 12.86]
    operator: Test operator
    fees: { car: 50, twoWheeler: 0 }
    validity: as published
    source:
      title: Operator toll page
      url: https://example.org/tolls
      checkedOn: 2026-12-17`;
  function root(files: Record<string, string>) {
    const dir = mkdtempSync(join(tmpdir(), 'sr-tolls-'));
    mkdirSync(join(dir, 'config', 'tolls'), { recursive: true });
    for (const [name, body] of Object.entries(files))
      writeFileSync(join(dir, 'config', 'tolls', name), body);
    return dir;
  }

  it('loads plazas with their cited source', () => {
    const t = loadTolls(
      root({ 'in-tn-chennai.yaml': `region: in-tn-chennai\nplazas:${plaza('a')}` }),
    );
    expect(t.get('in-tn-chennai')?.plazas[0]).toMatchObject({
      fees: { car: 50 },
      source: { checkedOn: '2026-12-17' },
    });
  });

  it('rejects a region name that does not match the file', () => {
    expect(() =>
      loadTolls(root({ 'in-tn-chennai.yaml': `region: in-dl-ncr\nplazas:${plaza('a')}` })),
    ).toThrow(/region must be/);
  });

  it('rejects duplicate plaza ids', () => {
    expect(() =>
      loadTolls(
        root({ 'in-tn-chennai.yaml': `region: in-tn-chennai\nplazas:${plaza('a')}${plaza('a')}` }),
      ),
    ).toThrow(/duplicate plaza id/);
  });

  it('rejects a fee without a source link', () => {
    const body = `region: in-tn-chennai\nplazas:${plaza('a')}`.replace(
      '      url: https://example.org/tolls\n',
      '',
    );
    expect(() => loadTolls(root({ 'in-tn-chennai.yaml': body }))).toThrow();
  });

  it('the repository toll tables are valid', () => {
    expect(() => loadTolls()).not.toThrow();
  });
});
