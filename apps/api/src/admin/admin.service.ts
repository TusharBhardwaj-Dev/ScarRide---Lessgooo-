import { createHash } from 'node:crypto';
import {
  agreementFor,
  CAPABILITIES,
  PARTNER_CAPABILITIES,
  resolveCapability,
  type Agreement,
  type AppMode,
  type Capability,
  type CapabilityMode,
  type Flags,
  type Region,
} from '@scarride/config';
import type { StateStore } from './state.js';

export interface AuditEntry {
  n: number;
  at: string;
  action: string;
  detail: string;
  reason: string;
  /** Hash of the entry before, so that a changed or missing entry shows. */
  prev: string;
  hash: string;
}

export class AdminError extends Error {
  constructor(
    readonly code: 'unknown-city' | 'needs-agreement' | 'demo-only',
    message: string,
  ) {
    super(message);
    this.name = 'AdminError';
  }
}

interface Change {
  capability: Capability;
  region: string | null;
  mode: CapabilityMode;
}
const START = '0'.repeat(64);
const hashOf = (e: Omit<AuditEntry, 'hash'>) =>
  createHash('sha256')
    .update(JSON.stringify([e.n, e.at, e.action, e.detail, e.reason, e.prev]))
    .digest('hex');
const SOON_MS = 60 * 86_400_000;

/** Capability flags, the audit log, agreements and the Demo switch (brief §9.3). */
export class AdminService {
  private readonly now: () => number;
  /** What config/flags.yaml says, before any change made here. */
  private readonly original: Flags;
  private changes: Change[];
  private demoOpen: boolean;
  /** Changes from the last run that no agreement allows any more. */
  readonly ignored: string[] = [];

  constructor(
    private readonly deps: {
      /** The object every service reads; changes are written into it. */
      flags: Flags;
      appMode: AppMode;
      regions: readonly Region[];
      agreements: readonly Agreement[];
      state: StateStore;
      now?: () => number;
    },
  ) {
    this.now = deps.now ?? Date.now;
    this.original = structuredClone(deps.flags);
    this.demoOpen = deps.state.read('demo', { open: true }).open;
    this.changes = deps.state.read<Change[]>('flags', []).filter((c) => {
      const why = this.refusal(c);
      if (why) this.ignored.push(`${c.capability} ${c.region ?? 'all cities'}: ${why.message}`);
      return !why;
    });
    this.apply();
  }

  private today() {
    return new Date(this.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
  }

  private refusal({ capability, region, mode }: Change): AdminError | null {
    if (region !== null && !this.deps.regions.some((r) => r.id === region))
      return new AdminError('unknown-city', `Unknown city "${region}"`);
    if (mode === 'demo' && this.deps.appMode !== 'demo')
      return new AdminError('demo-only', 'Simulated data can only be used on a Demo server');
    if (mode !== 'live' || !PARTNER_CAPABILITIES.includes(capability)) return null;
    return agreementFor(this.deps.agreements, capability, region ?? undefined, this.today())
      ? null
      : new AdminError(
          'needs-agreement',
          `No signed or open agreement covers "${capability}" here (config/agreements.yaml)`,
        );
  }

  /** Rebuilds the shared flags from the file and the changes. */
  private apply() {
    const { flags } = this.deps;
    flags.defaults = structuredClone(this.original.defaults);
    flags.regions = structuredClone(this.original.regions);
    for (const { capability, region, mode } of this.changes) {
      if (region === null) flags.defaults[capability] = mode;
      else flags.regions[region] = { ...flags.regions[region], [capability]: mode };
    }
  }

  setFlag(
    c: { capability: Capability; region: string | null; mode: CapabilityMode | null },
    reason: string,
  ) {
    const { capability, region, mode } = c;
    const { flags } = this.deps;
    const same = (x: Change) => x.capability === capability && x.region === region;
    const before =
      (region ? flags.regions[region]?.[capability] : flags.defaults[capability]) ?? 'as default';
    if (mode !== null) {
      const why = this.refusal({ capability, region, mode });
      if (why) throw why;
    }
    this.changes = [
      ...this.changes.filter((x) => !same(x)),
      ...(mode === null ? [] : [{ capability, region, mode }]),
    ];
    this.apply();
    this.deps.state.write('flags', this.changes);
    this.record(
      'flag',
      `${capability}, ${region ?? 'all cities'}: ${before} → ${mode ?? 'as in the file'}`,
      reason,
    );
  }

  setDemo(open: boolean, reason: string) {
    if (this.deps.appMode !== 'demo')
      throw new AdminError('demo-only', 'This is a Live server. Demo mode runs on its own server.');
    this.demoOpen = open;
    this.deps.state.write('demo', { open });
    this.record('demo', open ? 'opened' : 'closed', reason);
  }
  /** Whether riders may use this server: always in Live mode. */
  get open() {
    return this.deps.appMode !== 'demo' || this.demoOpen;
  }

  // --- Audit log -------------------------------------------------------------

  record(action: string, detail: string, reason: string) {
    const last = this.deps.state.lines<AuditEntry>('audit').at(-1);
    const entry = {
      n: (last?.n ?? 0) + 1,
      at: new Date(this.now()).toISOString(),
      action,
      detail,
      reason,
      prev: last?.hash ?? START,
    };
    this.deps.state.append('audit', { ...entry, hash: hashOf(entry) });
  }

  /** The newest first, and whether the chain is whole. */
  audit(limit = 100): { entries: AuditEntry[]; intact: boolean } {
    const all = this.deps.state.lines<AuditEntry>('audit');
    let prev = START;
    const intact = all.every((e, i) => {
      const ok = e.n === i + 1 && e.prev === prev && e.hash === hashOf(e);
      prev = e.hash;
      return ok;
    });
    return { entries: all.slice(-limit).reverse(), intact };
  }

  private warning(expires: string | undefined): 'expired' | 'soon' | null {
    if (!expires) return null;
    if (expires < this.today()) return 'expired';
    return Date.parse(expires) - this.now() < SOON_MS ? 'soon' : null;
  }

  snapshot() {
    const { flags, appMode, regions, agreements, state } = this.deps;
    return {
      appMode,
      demoOpen: this.demoOpen,
      /** False when changes are forgotten at the next restart. */
      lasting: state.lasting,
      ignored: this.ignored,
      regions: regions.map((r) => ({ id: r.id, name: r.name })),
      capabilities: CAPABILITIES.map((capability) => ({
        capability,
        partner: PARTNER_CAPABILITIES.includes(capability),
        configured: flags.defaults[capability] ?? 'off',
        effective: resolveCapability(flags, capability, appMode).mode,
        regions: regions.flatMap((r) => {
          const own = flags.regions[r.id]?.[capability];
          if (!own) return [];
          const { mode } = resolveCapability(flags, capability, appMode, r.id);
          return [{ id: r.id, configured: own, effective: mode }];
        }),
      })),
      changed: this.changes,
      agreements: agreements.map((a) => ({ ...a, warning: this.warning(a.expires) })),
      audit: this.audit(),
    };
  }
}
