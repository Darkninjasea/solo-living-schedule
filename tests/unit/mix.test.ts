import { describe, expect, it } from 'vitest';
import { jarLayers } from '../../apps/web/src/features/finance/jar';
import { foodKind } from '../../apps/web/src/features/kitchen/food-kind';
import { SKY, isDaylight } from '../../apps/web/src/features/schedule/sky';
import { lightsOut, toFive } from '../../apps/web/src/features/sleep/night-scale';

describe('money jar', () => {
  const items = [
    { name: 'Housing', amount: '9500.00' },
    { name: 'Food', amount: '500.50' },
  ];
  it('is the income, with the spending in layers and the rest on top', () => {
    const jar = jarLayers(4_200_000, 1_000_050, items);
    expect(jar.left).toBe(3_199_950);
    expect(jar.layers.map((l) => l.amount)).toEqual([950_000, 50_050]);
    const total = jar.layers.reduce((n, l) => n + l.share, jar.left / 4_200_000);
    expect(total).toBeCloseTo(1, 10);
  });
  it('is the spending when more went out than came in', () => {
    const jar = jarLayers(100_000, 1_000_050, items);
    expect(jar.left).toBe(0);
    expect(jar.layers.reduce((n, l) => n + l.share, 0)).toBeCloseTo(1, 10);
  });
  it('gathers small categories without losing a centavo, and copes with nothing', () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ name: `C${i}`, amount: '10.01' }));
    const { layers } = jarLayers(0, 9009, many);
    expect(layers).toHaveLength(6);
    expect(layers.at(-1)!.name).toBe('Everything else');
    expect(layers.reduce((n, l) => n + l.amount, 0)).toBe(9009);
    expect(jarLayers(0, 0, [])).toEqual({ left: 0, layers: [] });
  });
});

describe('sky', () => {
  const lum = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const v = parseInt(hex.slice(i, i + 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  it('runs from midnight to midnight and keeps white text readable at every hour', () => {
    expect(SKY[0]![0]).toBe(0);
    expect(SKY.at(-1)![0]).toBe(24);
    SKY.forEach(([hour, color], i) => {
      if (i > 0) expect(hour).toBeGreaterThan(SKY[i - 1]![0]);
      expect(1.05 / (lum(color) + 0.05), `${hour}: ${color}`).toBeGreaterThanOrEqual(4.8);
    });
  });
  it('has the moon at night and the sun by day', () => {
    expect(isDaylight(4 * 60)).toBe(false);
    expect(isDaylight(12 * 60)).toBe(true);
    expect(isDaylight(18 * 60)).toBe(false);
  });
});

describe('lights out', () => {
  it('counts back across midnight', () => {
    expect(lightsOut('06:10', 420)).toBe('23:10');
    expect(lightsOut('09:00', 450)).toBe('01:30');
    expect(lightsOut('', 420)).toBeNull();
    expect(toFive('06:32')).toBe('06:30');
    expect(toFive('23:58')).toBe('00:00');
  });
});

describe('food kinds', () => {
  it('knows English and Filipino names by whole words', () => {
    expect(foodKind('Eggs', 'FRIDGE')).toBe('egg');
    expect(foodKind('Eggplant', 'FRIDGE')).toBe('vegetable');
    expect(foodKind('Bangus', 'FREEZER')).toBe('fish');
    expect(foodKind('Bigas', 'PANTRY')).toBe('grain');
    expect(foodKind('Ice cream', 'FREEZER')).toBe('sweet');
    expect(foodKind('Mystery jar', 'PANTRY')).toBe('other');
    expect(foodKind('Broom', 'HOUSEHOLD')).toBe('cleaning');
  });
});
