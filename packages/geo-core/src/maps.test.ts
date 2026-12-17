import { describe, expect, it } from 'vitest';
import {
  assertProfile,
  isMapProfile,
  ProfileMismatchError,
  scoped,
  type ProfileScoped,
} from './maps.js';

describe('profile-scoped values', () => {
  it('passes values from the same profile', () => {
    const v = scoped('O', { id: 1 });
    expect(assertProfile('O', v).data.id).toBe(1);
  });

  it('rejects Google values on an open map at runtime', () => {
    const fromGoogle = scoped('G', { placeId: 'x' }) as ProfileScoped<
      'G' | 'O' | 'I',
      { placeId: string }
    >;
    expect(() => assertProfile('O', fromGoogle)).toThrow(ProfileMismatchError);
  });

  it('rejects them at compile time too', () => {
    const drawOnOpen = (_v: ProfileScoped<'O', unknown>) => undefined;
    // @ts-expect-error a Google value cannot be passed to an open-map renderer
    drawOnOpen(scoped('G', {}));
    expect(true).toBe(true);
  });

  it('recognises profile ids', () => {
    expect(isMapProfile('G')).toBe(true);
    expect(isMapProfile('X')).toBe(false);
  });
});
