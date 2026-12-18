import { describe, expect, it } from 'vitest';
import {
  findFreeSlots,
  matchScore,
  overlapping,
  parsePlannerCommand,
  startOfLocalDay,
} from '@sls/shared';

// Thursday 17 December 2026
const today = '2026-12-17';
const parse = (s: string) => parsePlannerCommand(s, today, 'Allan Cruz');

describe('rule-based planner commands', () => {
  it('understands moves, with dates and times in common forms', () => {
    expect(parse("Move Allan's workout to 6 PM")).toEqual({
      kind: 'move',
      target: 'workout',
      date: null,
      time: '18:00',
    });
    expect(parse('reschedule the dentist to friday at 3:30pm')).toEqual({
      kind: 'move',
      target: 'dentist',
      date: '2026-12-18',
      time: '15:30',
    });
    expect(parse('push gym to tomorrow 07:15')).toMatchObject({
      date: '2026-12-18',
      time: '07:15',
    });
    expect(parse('move cleaning to next wednesday')).toMatchObject({
      date: '2026-12-23',
      time: null,
    });
    expect(parse('move cleaning to next thursday')).toMatchObject({ date: '2026-12-24' });
    expect(parse('move cleaning to thursday 9am')).toMatchObject({ date: today, time: '09:00' });
    expect(parse('move lunch to Dec 28 at noon')).toMatchObject({
      date: '2026-12-28',
      time: '12:00',
    });
    expect(parse('move lunch to 3 Jan')).toMatchObject({ date: '2027-01-03' });
    // A bare hour from 1 to 6 means the afternoon.
    expect(parse('move call to at 4')).toMatchObject({ time: '16:00' });
  });

  it('adds activities with a duration and a time of day', () => {
    expect(parse('add dentist tomorrow at 3pm for 1 hour')).toEqual({
      kind: 'add',
      title: 'Dentist',
      date: '2026-12-18',
      time: '15:00',
      durationMinutes: 60,
    });
    expect(parse('schedule laundry saturday 10am for 90 minutes')).toEqual({
      kind: 'add',
      title: 'Laundry',
      date: '2026-12-19',
      time: '10:00',
      durationMinutes: 90,
    });
    expect(parse('plan dinner with mom tonight')).toMatchObject({
      title: 'Dinner with mom',
      date: today,
      time: '19:00',
    });
    expect(parse('book haircut on the 2026-12-30 for half an hour')).toMatchObject({
      date: '2026-12-30',
      durationMinutes: 30,
      time: null,
    });
  });

  it('marks activities done, postponed or cancelled', () => {
    expect(parse('mark workout as done')).toEqual({
      kind: 'status',
      target: 'workout',
      date: null,
      status: 'COMPLETED',
    });
    expect(parse('cancel lunch meeting tomorrow')).toEqual({
      kind: 'status',
      target: 'lunch meeting',
      date: '2026-12-18',
      status: 'CANCELLED',
    });
    expect(parse('postpone the grocery run')).toMatchObject({
      target: 'grocery run',
      status: 'POSTPONED',
    });
    expect(parse('morning walk is done')).toMatchObject({
      target: 'morning walk',
      status: 'COMPLETED',
    });
  });

  it('adds tasks and finds free time', () => {
    expect(parse('remind Allan to buy milk tomorrow')).toEqual({
      kind: 'task',
      title: 'Buy milk',
      date: '2026-12-18',
    });
    expect(parse('add task pay rent')).toEqual({ kind: 'task', title: 'Pay rent', date: null });
    expect(parse('find a free hour tomorrow afternoon')).toEqual({
      kind: 'free',
      date: '2026-12-18',
      part: 'afternoon',
      minutes: 60,
    });
    expect(parse('when is Allan free for 2 hours on Saturday?')).toMatchObject({
      date: '2026-12-19',
      minutes: 120,
      part: 'day',
    });
    expect(parse('hello there')).toMatchObject({ kind: 'unknown' });
    expect(parse('   ')).toMatchObject({ kind: 'unknown' });
  });

  it('matches titles and finds gaps between busy items', () => {
    expect(matchScore('Workout', 'workout')).toBe(100);
    expect(matchScore('Evening workout at the gym', 'workout')).toBe(80);
    expect(matchScore('Lunch with Ana', 'lunch meeting')).toBe(30);
    expect(matchScore('Dentist', 'gym')).toBe(0);

    const day = startOfLocalDay('2026-12-18').getTime();
    const at = (h: number, m = 0) => new Date(day + (h * 60 + m) * 60_000).toISOString();
    const busy = [
      { id: 'a', startAt: at(13), endAt: at(14), allDay: false },
      { id: 'b', startAt: at(15), endAt: at(15, 30), allDay: false },
      { id: 'c', startAt: at(0), endAt: at(24), allDay: true },
    ];
    const slots = findFreeSlots(busy, day, 'afternoon', 60, day);
    expect(
      slots.map((s) => [new Date(s.startMs).toISOString(), new Date(s.endMs).toISOString()]),
    ).toEqual([
      [at(12), at(13)],
      [at(14), at(15)],
      [at(15, 30), at(18)],
    ]);
    // The past doesn't count: from 12:40, the first slot is too short.
    expect(findFreeSlots(busy, day, 'afternoon', 60, day + (12 * 60 + 40) * 60_000)).toHaveLength(
      2,
    );
    expect(findFreeSlots(busy, day, 'afternoon', 90, day)).toHaveLength(1);
    expect(
      overlapping(busy, Date.parse(at(13, 30)), Date.parse(at(15, 10))).map((b) => b.id),
    ).toEqual(['a', 'b']);
    expect(overlapping(busy, Date.parse(at(13, 30)), Date.parse(at(14)), 'a')).toEqual([]);
  });
});
