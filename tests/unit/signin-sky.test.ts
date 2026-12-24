import { describe, expect, it } from 'vitest';
import { skyAt } from '../../apps/web/src/features/signin-scene/sky';

describe('the sky behind the sign-in ring', () => {
  it('has a high sun at noon, a low one at sunset, and the moon after dark', () => {
    const noon = skyAt(12 * 60);
    const sunset = skyAt(17 * 60 + 50);
    const night = skyAt(22 * 60);
    expect([noon.moon, sunset.moon, night.moon]).toEqual([false, false, true]);
    expect(noon.toward[1]).toBeGreaterThan(sunset.toward[1]);
    expect(sunset.toward[1]).toBeGreaterThan(0);
    expect(noon.night).toBe(0);
    expect(night.night).toBe(1);
  });

  it('changes smoothly, midnight included', () => {
    let worst = 0;
    for (let m = 0; m < 1440; m++) {
      const [a, b] = [skyAt(m), skyAt(m + 1)];
      for (const k of ['zenith', 'mid', 'horizon', 'sun', 'cloud', 'shade'] as const)
        a[k].forEach((v, i) => (worst = Math.max(worst, Math.abs(v - b[k][i]!))));
      expect(Math.hypot(...a.toward)).toBeCloseTo(1);
    }
    expect(worst).toBeLessThan(0.03);
  });
});
