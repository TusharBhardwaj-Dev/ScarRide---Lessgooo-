import { describe, expect, it } from 'vitest';
import { brand, contrast, dark, light, type ColorSet } from './index.js';

const AA_TEXT = 4.5;
const AA_UI = 3;

function pairs(s: ColorSet): [string, string, string, number][] {
  return [
    ['text on bg', s.text, s.bg, AA_TEXT],
    ['text on surface', s.text, s.surface, AA_TEXT],
    ['text on surface2', s.text, s.surface2, AA_TEXT],
    ['muted on bg', s.textMuted, s.bg, AA_TEXT],
    ['muted on surface', s.textMuted, s.surface, AA_TEXT],
    ['link on bg', s.link, s.bg, AA_TEXT],
    ['link on surface', s.link, s.surface, AA_TEXT],
    ['onPrimary on primary', s.onPrimary, s.primary, AA_TEXT],
    ['live chip', s.chipLiveFg, s.chipLiveBg, AA_TEXT],
    ['estimated chip', s.chipEstimatedFg, s.chipEstimatedBg, AA_TEXT],
    ['demo chip', s.chipDemoFg, s.chipDemoBg, AA_TEXT],
    ['unavailable chip', s.chipUnavailableFg, s.chipUnavailableBg, AA_TEXT],
    ['demo banner', s.bannerDemoFg, s.bannerDemoBg, AA_TEXT],
    ['focus ring on bg', s.focus, s.bg, AA_UI],
    ['danger on bg', s.danger, s.bg, AA_TEXT],
  ];
}

describe.each([
  ['light', light],
  ['dark', dark],
])('%s theme meets WCAG AA', (_name, set) => {
  it.each(pairs(set))('%s', (_label, fg, bg, min) => {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(min);
  });
});

describe('brand colours', () => {
  it('sky blue is not used as text on white (it fails AA)', () => {
    expect(contrast(brand.sky, '#FFFFFF')).toBeLessThan(AA_TEXT);
    expect(light.text).not.toBe(brand.sky);
    expect(light.link).not.toBe(brand.sky);
  });
});
