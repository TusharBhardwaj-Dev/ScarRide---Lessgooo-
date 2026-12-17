import { describe, expect, it } from 'vitest';
import { combineSourced, chipTone, weakestProvenance, type Sourced } from './provenance.js';

const leg = (
  value: number,
  provenance: Sourced<number>['provenance'],
  asOf: string,
): Sourced<number> => ({
  value,
  provenance,
  source: `src-${provenance}`,
  asOf,
});

describe('weakestProvenance', () => {
  it('returns the weakest label', () => {
    expect(weakestProvenance(['live', 'estimated', 'official'])).toBe('estimated');
    expect(weakestProvenance(['live', 'demo', 'estimated'])).toBe('demo');
    expect(weakestProvenance(['live', 'live'])).toBe('live');
  });
  it('treats an empty list as unavailable', () => {
    expect(weakestProvenance([])).toBe('unavailable');
  });
});

describe('combineSourced', () => {
  it('sums values and keeps weakest provenance and oldest time', () => {
    const total = combineSourced(
      [leg(40, 'official', '2026-12-17T10:00:00Z'), leg(120, 'estimated', '2026-12-17T09:00:00Z')],
      (v) => v.reduce((a, b) => a + b, 0),
    );
    expect(total).toEqual({
      value: 160,
      provenance: 'estimated',
      source: 'src-official + src-estimated',
      asOf: '2026-12-17T09:00:00Z',
    });
  });
  it('a demo leg makes the whole total demo', () => {
    const total = combineSourced([leg(1, 'live', 'a'), leg(2, 'demo', 'b')], (v) => v.length);
    expect(total.provenance).toBe('demo');
  });
  it('any unavailable part makes the total unavailable with no value', () => {
    const total = combineSourced(
      [leg(1, 'live', 'a'), { value: null, provenance: 'unavailable', source: 'x', asOf: 'b' }],
      (v) => v.length,
    );
    expect(total.value).toBeNull();
    expect(total.provenance).toBe('unavailable');
  });
});

describe('chipTone', () => {
  it('gives official and scheduled the live colour, keeps others', () => {
    expect(chipTone('official')).toBe('live');
    expect(chipTone('scheduled')).toBe('live');
    expect(chipTone('estimated')).toBe('estimated');
    expect(chipTone('demo')).toBe('demo');
  });
});
