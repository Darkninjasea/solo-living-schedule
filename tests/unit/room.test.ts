import { describe, expect, it } from 'vitest';
import type { DashboardWidgetPayload } from '@sls/shared';
import { roomLight } from '../../apps/web/src/features/room/light';
import { SPOTS, parolSeason, roomState } from '../../apps/web/src/features/room/room-state';

const now = new Date('2026-12-24T04:00:00Z'); // noon in Manila
const at = (payloads: unknown[]) =>
  roomState(payloads as DashboardWidgetPayload[], now, 'Asia/Manila');
const ready = (id: string, data: unknown) => ({ id, status: 'ready', data });

describe('the room from real records', () => {
  it('stands with nothing recorded, and never invents a figure', () => {
    const { spots, shape } = at([]);
    expect(Object.keys(spots).sort()).toEqual([...SPOTS].sort());
    for (const s of Object.values(spots)) {
      expect(s.rows).toEqual([]);
      expect(s.attention).toBe(false);
    }
    expect(shape).toMatchObject({ papers: 0, coins: 0, notes: [], dishes: 0, clothes: 0 });
    expect(shape.calendar).toEqual({ month: 'December', day: '24', weekday: 'Thursday', count: 0 });
  });

  it('fills the jar with what is left of the month', () => {
    const budget = (remaining: string) =>
      ready('monthly-budget', {
        month: '2026-12',
        configured: true,
        availableLiving: '30000.00',
        spentLiving: '7500.00',
        remaining,
        percentUsed: 25,
        totalExpenses: '7500.00',
        income: '42000.00',
        topCategories: [{ category: 'food', name: 'Food', amount: '7500.00' }],
      });
    const good = at([budget('22500.00')]);
    expect(good.shape.coins).toBe(0.75);
    expect(good.spots.money.headline).toBe('₱22,500.00 left');
    const over = at([budget('-120.50')]);
    expect(over.shape.coins).toBe(0);
    expect(over.spots.money.headline).toBe('₱120.50 over');
    expect(over.spots.money.attention).toBe(true);
  });

  it('puts bills on the fridge, and marks a late one', () => {
    const { spots, shape } = at([
      ready('upcoming-bills', {
        items: [
          {
            billId: '1',
            name: 'Meralco',
            date: '2026-12-20',
            amount: '2350.00',
            status: 'overdue',
          },
          { billId: '2', name: 'PLDT', date: '2026-12-29', amount: '1699.00', status: 'upcoming' },
        ],
        overdueCount: 1,
        dueNext7Days: '4049.00',
      }),
    ]);
    expect(shape.notes.map((n) => n.late)).toEqual([true, false]);
    expect(spots.bills.headline).toBe('1 overdue');
    expect(spots.bills.rows[0]).toMatchObject({ label: 'Meralco', tone: 'warning' });
    expect(spots.bills.attention).toBe(true);
  });

  it('ignores a widget that failed to load', () => {
    expect(at([{ id: 'upcoming-bills', status: 'error', message: 'x' }]).shape.notes).toEqual([]);
  });
});

describe('the light', () => {
  it('is defined at every minute, and joins up at midnight', () => {
    for (let m = 0; m < 1440; m += 7) {
      const l = roomLight(m);
      const numbers = [...l.skyTop, ...l.sun, ...l.toward, l.sunPower, l.fillPower, l.lamps];
      expect(numbers.every(Number.isFinite), String(m)).toBe(true);
      expect(Math.hypot(...l.toward)).toBeCloseTo(1, 5);
      expect(l.toward[1]).toBeGreaterThan(0.1);
    }
    expect(roomLight(1440)).toEqual(roomLight(0));
  });
  it('lights the lamps after dark and sets the sun outside the window', () => {
    expect(roomLight(12 * 60).lamps).toBe(0);
    expect(roomLight(21 * 60).lamps).toBe(1);
    expect(roomLight(8 * 60).toward[2]).toBeGreaterThan(0);
    expect(roomLight(17 * 60).toward[2]).toBeLessThan(0);
  });
});

it('hangs the parol from September to Three Kings', () => {
  expect(parolSeason('2026-08-31')).toBe(false);
  expect(parolSeason('2026-09-01')).toBe(true);
  expect(parolSeason('2027-01-06')).toBe(true);
  expect(parolSeason('2027-01-07')).toBe(false);
});
