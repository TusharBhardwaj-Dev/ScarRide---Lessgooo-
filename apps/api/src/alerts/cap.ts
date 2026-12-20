import type { Region } from '@scarride/config';
import type { AlertKind, LngLat, Severity, TravelAlert } from '@scarride/geo-core';
import type { AlertFeed } from './alerts.service.js';

/**
 * Official weather warnings in the Common Alerting Protocol (CAP 1.2, an OASIS standard), listed
 * in an RSS or Atom feed. Off until CAP_FEED_URL is set: India's weather office and NDMA publish
 * such feeds, but we found no terms for reuse (docs/adr/ADR-012).
 */
const MAX_ALERTS = 40;
const TIMEOUT_MS = 6000;
const MAX_BYTES = 2_000_000;

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Math.min(Number(n), 0x10ffff)))
    .replace(/&(amp|lt|gt|quot|apos);/g, (_, n: string) => ENTITY[n] ?? '')
    .trim();

/** The contents of every <tag>, with or without a namespace prefix. */
function all(xml: string, tag: string): string[] {
  const re = new RegExp(`<(?:\\w+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${tag}>`, 'g');
  return [...xml.matchAll(re)].map((m) => m[1] ?? '');
}
const one = (xml: string, tag: string) => decode(all(xml, tag)[0] ?? '');

/** CAP gives "lat,lon lat,lon …". */
const ring = (s: string): LngLat[] =>
  s
    .trim()
    .split(/\s+/)
    .flatMap((p) => {
      const [lat, lng] = p.split(',').map(Number);
      return lat !== undefined && lng !== undefined && Number.isFinite(lat + lng)
        ? [[lng, lat] as const]
        : [];
    });

export function inRing([x, y]: LngLat, r: readonly LngLat[]): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [a, b] = [r[i], r[j]];
    if (!a || !b) continue;
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0])
      inside = !inside;
  }
  return inside;
}

const SEVERITY: Record<string, Severity> = {
  Extreme: 'severe',
  Severe: 'severe',
  Moderate: 'warn',
};
const kindOf = (event: string): AlertKind =>
  /flood|inundat/i.test(event) ? 'waterlogging' : 'weather';

/** One CAP message, if it is a real, current warning for this city. */
export function parseCap(xml: string, region: Region, source: string): TravelAlert | null {
  if (one(xml, 'status') !== 'Actual' || one(xml, 'msgType') === 'Cancel') return null;
  const infos = all(xml, 'info');
  const en = infos.find((i) => /^en/i.test(one(i, 'language') || 'en')) ?? infos[0];
  if (!en) return null;
  const hi = infos.find((i) => /^hi/i.test(one(i, 'language'))) ?? en;
  const areas = all(en, 'area');
  const here = areas.some(
    (a) =>
      all(a, 'polygon').some((p) => inRing(region.center as LngLat, ring(p))) ||
      decode(one(a, 'areaDesc')).toLowerCase().includes(region.name.en.toLowerCase()),
  );
  const from = one(en, 'onset') || one(en, 'effective') || one(xml, 'sent');
  const until = one(en, 'expires');
  if (!here || !until || Number.isNaN(Date.parse(from)) || Number.isNaN(Date.parse(until)))
    return null;
  const title = (i: string) => (one(i, 'headline') || one(i, 'event')).slice(0, 160);
  const text = (i: string) => (one(i, 'description') || one(i, 'event')).slice(0, 600);
  const web = one(en, 'web');
  return {
    id: `cap-${one(xml, 'identifier').slice(0, 120)}`,
    kind: kindOf(one(en, 'event')),
    severity: SEVERITY[one(en, 'severity')] ?? 'info',
    title: { en: title(en), hi: title(hi) },
    text: { en: text(en), hi: text(hi) },
    from: new Date(from).toISOString(),
    until: new Date(until).toISOString(),
    source: {
      name: one(en, 'senderName') || source,
      ...(/^https:\/\//.test(web) ? { url: web } : {}),
    },
    provenance: 'official',
  };
}

export class CapFeed implements AlertFeed {
  constructor(
    readonly name: string,
    private readonly url: string,
    private readonly now: () => number = Date.now,
  ) {}

  private messages: { at: number; xml: string[] } | null = null;

  private async text(url: string) {
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`CAP feed: HTTP ${res.status}`);
    const body = await res.text();
    if (body.length > MAX_BYTES) throw new Error('CAP feed: too large');
    return body;
  }

  /** Every city reads the same feed, so it is fetched once for all of them. */
  private async load(): Promise<string[]> {
    if (this.messages && this.now() - this.messages.at < 10 * 60_000) return this.messages.xml;
    const list = await this.text(this.url);
    const inline = all(list, 'alert');
    const host = new URL(this.url).host;
    const links = [...all(list, 'item'), ...all(list, 'entry')]
      .map((i) => one(i, 'link') || (/<link[^>]*href="([^"]+)"/.exec(i)?.[1] ?? ''))
      // A feed may only send us to its own site.
      .filter((l) => URL.canParse(l) && new URL(l).host === host)
      .slice(0, MAX_ALERTS);
    const got = inline.length
      ? inline
      : (await Promise.allSettled(links.map((l) => this.text(l)))).flatMap((r) =>
          r.status === 'fulfilled' ? [r.value] : [],
        );
    this.messages = { at: this.now(), xml: got.slice(0, MAX_ALERTS) };
    return this.messages.xml;
  }

  async alerts(region: Region): Promise<TravelAlert[]> {
    const at = this.now();
    return (await this.load())
      .flatMap((x) => parseCap(x, region, this.name) ?? [])
      .filter((a) => Date.parse(a.until) > at);
  }
}
