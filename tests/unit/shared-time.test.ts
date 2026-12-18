import { describe, expect, it } from 'vitest';
import {
  formatLongDate,
  formatRelative,
  formatTime,
  getDayPeriod,
  getGreeting,
  getZonedParts,
  isValidTimeZone,
} from '@sls/shared';

describe('time helpers (Asia/Manila presentation of UTC instants)', () => {
  it('converts a UTC instant into Manila wall-clock parts, crossing midnight', () => {
    // 16:30 UTC on 14 Dec is 00:30 on 15 Dec in Manila (UTC+8).
    const parts = getZonedParts(new Date('2026-12-14T16:30:00Z'));
    expect(parts).toMatchObject({
      year: 2026,
      month: 12,
      day: 15,
      hour: 0,
      minute: 30,
      weekday: 2,
    });
  });

  it('crosses the year boundary correctly', () => {
    const parts = getZonedParts(new Date('2026-12-31T17:00:00Z'));
    expect(parts).toMatchObject({ year: 2027, month: 1, day: 1, hour: 1 });
  });

  it('formats the long date in Manila, not in the device timezone', () => {
    expect(formatLongDate(new Date('2026-12-14T16:30:00Z'))).toBe('Tuesday, December 15, 2026');
  });

  it('formats time with AM/PM', () => {
    expect(formatTime(new Date('2026-12-14T05:44:00Z'))).toMatch(/1:44\s?PM/i);
    expect(formatTime(new Date('2026-12-14T05:44:09Z'), { seconds: true })).toMatch(
      /1:44:09\s?PM/i,
    );
  });

  it.each([
    ['2026-12-13T21:00:00Z', 'morning'], // 05:00
    ['2026-12-14T03:59:00Z', 'morning'], // 11:59
    ['2026-12-14T04:00:00Z', 'afternoon'], // 12:00
    ['2026-12-14T10:00:00Z', 'evening'], // 18:00
    ['2026-12-14T14:00:00Z', 'night'], // 22:00
    ['2026-12-14T20:59:00Z', 'night'], // 04:59
  ] as const)('classifies %s as %s', (iso, period) => {
    expect(getDayPeriod(new Date(iso))).toBe(period);
  });

  it('produces greetings', () => {
    expect(getGreeting(new Date('2026-12-14T00:00:00Z'))).toBe('Good morning');
    expect(getGreeting(new Date('2026-12-14T06:00:00Z'))).toBe('Good afternoon');
  });

  it('describes relative times', () => {
    const now = new Date('2026-12-14T06:00:00Z');
    expect(formatRelative(new Date('2026-12-14T05:59:40Z'), now)).toBe('just now');
    expect(formatRelative(new Date('2026-12-14T05:55:00Z'), now)).toBe('5 min ago');
    expect(formatRelative(new Date('2026-12-14T04:00:00Z'), now)).toBe('2 hrs ago');
    expect(formatRelative(new Date('2026-12-13T06:00:00Z'), now)).toBe('1 day ago');
  });

  it('validates IANA timezones', () => {
    expect(isValidTimeZone('Asia/Manila')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus_Mons')).toBe(false);
  });
});
