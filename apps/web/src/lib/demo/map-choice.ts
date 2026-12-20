/**
 * Which map a demo shows (brief §9.2): the usual order, our open map, or Google failing so that
 * the switch to the open map can be seen. For this tab only, and only in Demo mode.
 */
export const MAP_CHOICES = ['auto', 'open', 'fail'] as const;
export type MapChoice = (typeof MAP_CHOICES)[number];
const KEY = 'sr-demo-map';

export function readMapChoice(): MapChoice {
  if (typeof window === 'undefined') return 'auto';
  if (document.documentElement.dataset.appMode !== 'demo') return 'auto';
  try {
    return MAP_CHOICES.find((c) => c === sessionStorage.getItem(KEY)) ?? 'auto';
  } catch {
    return 'auto';
  }
}
export function saveMapChoice(c: MapChoice) {
  sessionStorage.setItem(KEY, c);
}
