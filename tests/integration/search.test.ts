import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays, todayLocal, type SearchResultDTO } from '@sls/shared';
import {
  ApiClient,
  createHarness,
  resetDatabase,
  setupOwner,
  type TestHarness,
} from './helpers.ts';

const tokenOf = (link: string) => link.slice(link.indexOf('#') + 1);

describe('Search', () => {
  let h: TestHarness;
  let owner: ApiClient;
  let partner: ApiClient;
  const today = todayLocal();

  beforeAll(() => {
    h = createHarness();
  });
  beforeEach(async () => {
    await resetDatabase(h.prisma);
    owner = new ApiClient(h.app);
    partner = new ApiClient(h.app, 'workspace');
    await setupOwner(owner);
    const inv = await owner.post('/workspace/invitations', { email: 'bea@example.com' });
    await partner.post('/auth/accept-invitation', {
      token: tokenOf(inv.body.link),
      displayName: 'Bea',
      password: 'a different long passphrase',
    });
    const ok = async (path: string, body: object) => {
      const res = await owner.post(path, body);
      expect(res.status, `${path} ${JSON.stringify(res.body)}`).toBe(201);
    };
    await ok('/tasks', { title: 'Mango for Bea', dueDate: today, visibility: 'SHARED' });
    await ok('/tasks', { title: 'Mango surprise party', visibility: 'PRIVATE' });
    await ok('/schedules', {
      title: 'Mango picking',
      startDate: addDays(today, -7),
      endDate: addDays(today, -7),
      startTime: '08:00',
      endTime: '09:00',
      recurrence: { frequency: 'WEEKLY', interval: 1, weekdays: null, until: null, count: null },
    });
    await ok('/finance/transactions', {
      type: 'EXPENSE',
      amount: '120.50',
      category: 'groceries',
      date: today,
      description: 'Mango at the palengke',
    });
    await ok('/bills', {
      name: 'Mango Internet',
      category: 'internet',
      amount: '999',
      frequency: 'MONTHLY',
      firstDueDate: today,
    });
  });
  afterAll(() => h.close());

  const find = async (client: ApiClient, q: string) => {
    const res = await client.get(`/search?q=${encodeURIComponent(q)}`);
    expect(res.status).toBe(200);
    return res.body.items as SearchResultDTO[];
  };

  it('finds the owner’s records of every kind, with a link to each', async () => {
    const items = await find(owner, 'mango');
    expect(items.map((i) => i.title).sort()).toEqual([
      'Mango Internet',
      'Mango at the palengke',
      'Mango for Bea',
      'Mango picking',
      'Mango surprise party',
    ]);
    expect(items.find((i) => i.kind === 'transaction')).toMatchObject({
      amount: '-120.50',
      date: today,
    });
    // The weekly event opens on its next date, not last week's.
    expect(items.find((i) => i.kind === 'event')).toMatchObject({
      date: today,
      link: `/schedule?view=day&date=${today}`,
    });
  });

  it('never shows a partner private or unpermitted records', async () => {
    const titles = (await find(partner, 'mango')).map((i) => i.title).sort();
    expect(titles).toEqual(['Mango for Bea', 'Mango picking']);

    const patched = await owner.patch('/workspace/permissions', {
      permissions: {
        'schedule.view': false,
        'tasks.assign': false,
        'tasks.progress': false,
        'productivity.view': false,
        'finance.manage': true,
      },
    });
    expect(patched.status).toBe(200);
    // The transaction is private, so allowing finance shows the bill only.
    expect((await find(partner, 'mango')).map((i) => i.title)).toEqual(['Mango Internet']);
  });

  it('keeps accounts apart, needs a session, and treats wildcards and SQL as text', async () => {
    // Bea's own space holds none of Ana's records.
    partner.space = null;
    expect(await find(partner, 'mango')).toEqual([]);
    expect((await new ApiClient(h.app).get('/search?q=mango')).status).toBe(401);
    expect((await owner.get('/search?q=m')).status).toBe(400);
    expect(await find(owner, "' OR 1=1 --")).toEqual([]);
    expect(await find(owner, '%%')).toEqual([]);
  });
});
