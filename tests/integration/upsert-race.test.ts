import { afterAll, beforeAll, expect, it } from 'vitest';
import { createHarness, resetDatabase, type TestHarness } from './helpers.ts';

let h: TestHarness;
beforeAll(async () => {
  h = createHarness();
  await resetDatabase(h.prisma);
});
afterAll(() => h.close());

it('many requests creating the same row at once all succeed', async () => {
  for (let round = 0; round < 5; round++) {
    const name = `race-${round}`;
    const rows = await Promise.all(
      Array.from({ length: 8 }, () =>
        h.prisma.scheduledJob.upsert({ where: { name }, create: { name }, update: {} }),
      ),
    );
    expect(new Set(rows.map((r) => r.name))).toEqual(new Set([name]));
  }
});
