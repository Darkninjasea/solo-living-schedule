import { describe, expect, it } from 'vitest';
import { reportPeriod } from '@sls/shared';
import { isLowPower } from '../../apps/web/src/lib/motion';
import { particleCount, scatter } from '../../apps/web/src/lib/particles';
import { isBelow } from '../../apps/web/src/lib/scroll-engine';
import { postLoginPath } from '../../apps/web/src/services/navigation';

describe('motion profile', () => {
  it('holds still on small devices and with data saver, not on ordinary ones', () => {
    expect(isLowPower({ hardwareConcurrency: 8, deviceMemory: 8 })).toBe(false);
    expect(isLowPower({ hardwareConcurrency: 0 })).toBe(false);
    expect(isLowPower({ hardwareConcurrency: 2 })).toBe(true);
    expect(isLowPower({ hardwareConcurrency: 8, deviceMemory: 1 })).toBe(true);
    expect(isLowPower({ hardwareConcurrency: 8, connection: { saveData: true } })).toBe(true);
  });
});

describe('after signing in', () => {
  it('goes to the full address that was asked for, and never to another site', () => {
    expect(postLoginPath({ from: '/schedule?tab=routines' })).toBe('/schedule?tab=routines');
    expect(postLoginPath({ from: '/login?next=1' })).toBe('/');
    expect(postLoginPath({ from: '//evil.example' })).toBe('/');
    expect(postLoginPath(null)).toBe('/');
  });
});

describe('report period names', () => {
  it('reads as a date range within a month and across a year', () => {
    expect(reportPeriod('weekly', '2026-12-23').label).toBe('Dec 21–27, 2026');
    expect(reportPeriod('weekly', '2026-12-30').label).toBe('Dec 28–Jan 3, 2027');
  });
});

describe('living background', () => {
  it('draws few particles, whatever the screen', () => {
    expect(particleCount(375, 812)).toBe(12);
    expect(particleCount(1440, 900)).toBe(38);
    expect(particleCount(5120, 2880)).toBe(48);
    expect(scatter(12)).toHaveLength(12);
  });
});

describe('scroll engine', () => {
  it('only holds back what is under the bottom edge', () => {
    expect(isBelow(200, 100, 900)).toBe(false);
    expect(isBelow(880, 100, 900)).toBe(false);
    expect(isBelow(1200, 100, 900)).toBe(true);
    expect(isBelow(-300, 100, 900)).toBe(false);
  });
});
