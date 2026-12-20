/* eslint-disable @typescript-eslint/no-non-null-assertion -- every index below is inside a table or grid of known size */
import { describe, expect, it } from 'vitest';
import {
  errorBytes,
  fareRange,
  feederAuto,
  formatBits,
  isNight,
  meterFare,
  qrCode,
} from './index.js';

const hyd = {
  minimum: { fare: 30, km: 1.6 },
  perKm: 14,
  waitingPerMin: 0.75,
  night: { from: '23:00', to: '05:00', times: 1.5 },
};
const ist = (hhmm: string) => Date.parse(`2026-12-21T${hhmm}:00+05:30`);

describe('notified fares', () => {
  it('charges the minimum, then by the kilometre', () => {
    expect(meterFare(hyd, 1, { night: false })).toBe(30);
    expect(meterFare(hyd, 1.6, { night: false })).toBe(30);
    expect(meterFare(hyd, 11.6, { night: false })).toBeCloseTo(170);
    expect(meterFare(hyd, 11.6, { night: true })).toBeCloseTo(255);
  });

  it('knows night in India, across midnight or not', () => {
    for (const [t, night] of [
      ['22:59', false],
      ['23:00', true],
      ['04:59', true],
      ['05:00', false],
    ] as const)
      expect(isNight(hyd, ist(t)), t).toBe(night);
    const early = { night: { from: '00:00', to: '06:00', times: 1.1 } };
    expect(isNight(early, ist('00:30'))).toBe(true);
    expect(isNight(early, ist('23:30'))).toBe(false);
    expect(isNight({ night: undefined }, ist('02:00'))).toBe(false);
  });

  it('gives a range that starts at the plain meter fare', () => {
    const r = fareRange(hyd, { distanceM: 11_600, durationSec: 2400, at: ist('12:00') });
    expect(r.low).toBe(170);
    // 12.76 km: 186.24, and 10 minutes standing: 7.5
    expect(r.high).toBe(194);
  });
});

describe('auto to the station', () => {
  const walk = (distanceM: number, min: number) => ({
    kind: 'walk',
    distanceM,
    departAt: '2026-12-21T09:00:00+05:30',
    arriveAt: new Date(ist('09:00') + min * 60_000).toISOString(),
  });
  const ride = { kind: 'ride', distanceM: 9000, departAt: {}, arriveAt: {} };

  it('replaces only long walks, and only when it saves time', () => {
    const f = feederAuto([walk(2000, 27), ride, walk(300, 4)], hyd, ist('09:00'));
    // 2.4 km at 15 km/h is 9.6 min, plus 5 waiting.
    expect(f).toMatchObject({ first: true, last: false, savesMin: 12 });
    expect(f?.fare.low).toBe(41);
    expect(feederAuto([walk(700, 10), ride, walk(300, 4)], hyd, ist('09:00'))).toBeNull();
    expect(feederAuto([walk(3000, 40)], hyd, ist('09:00'))).toBeNull();
  });
});

describe('QR code', () => {
  it('matches published check bytes and format bits', () => {
    // "HELLO WORLD" at 1-M, a widely published worked example.
    const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
    expect(errorBytes(data, 10)).toEqual([196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
    expect(formatBits(0).toString(2)).toBe('101010000010010');
    expect(formatBits(5).toString(2).padStart(15, '0')).toBe('100000011001110');
  });

  /** Reads a code back: format, mask, zigzag, blocks. Separate from the writer on purpose. */
  function read(m: boolean[][]): string {
    const n = m.length;
    const v = (n - 17) / 4;
    const at = (r: number, c: number) => (m[r]?.[c] ? 1 : 0);
    const fmt =
      [0, 1, 2, 3, 4, 5].map((c) => at(8, c)).join('') +
      [at(8, 7), at(8, 8), at(7, 8)].join('') +
      [5, 4, 3, 2, 1, 0].map((r) => at(r, 8)).join('');
    const mask = ((parseInt(fmt, 2) ^ 0x5412) >> 10) & 7;
    expect((parseInt(fmt, 2) ^ 0x5412) >> 13).toBe(0); // level M
    const flip = (i: number, j: number) =>
      [
        (i + j) % 2,
        i % 2,
        j % 3,
        (i + j) % 3,
        (Math.floor(i / 2) + Math.floor(j / 3)) % 2,
        ((i * j) % 2) + ((i * j) % 3),
        (((i * j) % 2) + ((i * j) % 3)) % 2,
        (((i + j) % 2) + ((i * j) % 3)) % 2,
      ][mask] === 0;
    const reserved = (r: number, c: number) =>
      (r < 9 && c < 9) ||
      (r < 9 && c >= n - 8) ||
      (r >= n - 8 && c < 9) ||
      r === 6 ||
      c === 6 ||
      (v > 1 && Math.abs(r - (n - 7)) < 3 && Math.abs(c - (n - 7)) < 3);
    let bits = '';
    let up = true;
    for (let c = n - 1; c > 0; c -= 2) {
      if (c === 6) c = 5;
      for (let k = 0; k < n; k++) {
        const r = up ? n - 1 - k : k;
        for (const x of [c, c - 1]) if (!reserved(r, x)) bits += at(r, x) ^ (flip(r, x) ? 1 : 0);
      }
      up = !up;
    }
    const words = bits.match(/.{8}/g)!.map((b) => parseInt(b, 2));
    const blocks = [1, 1, 1, 2, 2, 4][v - 1]!;
    const ec = [10, 16, 26, 18, 24, 16][v - 1]!;
    const dataLen = [26, 44, 70, 100, 134, 172][v - 1]! - blocks * ec;
    const data = Array.from({ length: blocks }, (_, b) =>
      words.slice(0, dataLen).filter((_w, i) => i % blocks === b),
    ).flat();
    const stream = data.map((w) => w.toString(2).padStart(8, '0')).join('');
    expect(stream.slice(0, 4)).toBe('0100');
    const len = parseInt(stream.slice(4, 12), 2);
    const bytes = stream
      .slice(12, 12 + len * 8)
      .match(/.{8}/g)!
      .map((b) => parseInt(b, 2));
    return new TextDecoder().decode(new Uint8Array(bytes));
  }

  it('can be read back, in every size', () => {
    for (const text of [
      'A',
      'https://example.org/t/1',
      'स्टेशन',
      'SCARRIDE|DEMO TICKET, NOT VALID FOR TRAVEL|DEMO-1A2B3C4D',
      'x'.repeat(84),
      'y'.repeat(106),
    ])
      expect(read(qrCode(text))).toBe(text);
    expect(() => qrCode('z'.repeat(107))).toThrow(RangeError);
  });
});
