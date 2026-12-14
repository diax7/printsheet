import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadScreenPxPerMm, saveScreenPxPerMm } from '@/prefs';

/** A stand-in for the browser's localStorage. */
function storage(): Map<string, string> {
  const items = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => items.set(k, v),
  });
  return items;
}

describe('screen calibration', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('keeps a screenPxPerMm in 1 to 20 and drops anything else', () => {
    const items = storage();
    expect(loadScreenPxPerMm()).toBeNull();
    for (const v of [1, 4, 6.1, 20]) {
      expect(saveScreenPxPerMm(v)).toBe(true);
      expect(loadScreenPxPerMm()).toBe(v);
    }
    for (const raw of ['0.5', '21', '"4"', 'not json']) {
      items.set('printsheet:screen:v1', raw);
      expect(loadScreenPxPerMm()).toBeNull();
    }
  });

  it('says so when the browser refuses to save', () => {
    vi.stubGlobal('localStorage', {
      setItem: () => {
        throw new Error('full');
      },
    });
    expect(saveScreenPxPerMm(4)).toBe(false);
  });
});
