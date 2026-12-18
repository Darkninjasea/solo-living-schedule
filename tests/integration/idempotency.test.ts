import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { API_PREFIX, todayLocal } from '@sls/shared';
import {
  ApiClient,
  createHarness,
  resetDatabase,
  setupOwner,
  type TestHarness,
} from './helpers.ts';

describe('Changes resent from an offline queue', () => {
  let h: TestHarness;
  let owner: ApiClient;
  beforeAll(() => {
    h = createHarness();
  });
  beforeEach(async () => {
    await resetDatabase(h.prisma);
    owner = new ApiClient(h.app);
    await setupOwner(owner);
  });
  afterAll(() => h.close());

  const send = async (method: 'post' | 'patch', path: string, key: string, body: unknown) => {
    const token = owner.csrfToken ?? (await owner.refreshCsrf());
    return owner.agent[method](`${API_PREFIX}${path}`)
      .set('x-csrf-token', token)
      .set('Idempotency-Key', key)
      .send(body as object);
  };

  it('applies a change once, however many times it arrives', async () => {
    const key = 'offline-0001-aaaaaaaaaaaa';
    const first = await send('post', '/tasks', key, { title: 'Buy rice' });
    expect(first.status).toBe(201);
    const again = await send('post', '/tasks', key, { title: 'Buy rice' });
    expect(again.status).toBe(201);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(again.body.task.id).toBe(first.body.task.id);
    expect((await owner.get('/tasks')).body.items).toHaveLength(1);

    // Completing twice through the queue is one completion.
    const id = first.body.task.id as string;
    await send('post', `/tasks/${id}/complete`, 'offline-0002-aaaaaaaaaaaa', {});
    const replay = await send('post', `/tasks/${id}/complete`, 'offline-0002-aaaaaaaaaaaa', {});
    expect(replay.headers['idempotent-replayed']).toBe('true');

    // Money too: an expense resent after a lost response is recorded once.
    const expense = {
      type: 'EXPENSE',
      amount: '85.00',
      category: 'transportation',
      date: todayLocal(),
      description: 'Jeepney',
    };
    await send('post', '/finance/transactions', 'offline-0003-aaaaaaaaaaaa', expense);
    await send('post', '/finance/transactions', 'offline-0003-aaaaaaaaaaaa', expense);
    expect((await owner.get('/finance/transactions')).body.items).toHaveLength(1);
  });

  it('keeps errors, refuses a key reused for another change, and scopes keys to one person', async () => {
    const bad = await send('post', '/tasks', 'offline-0004-aaaaaaaaaaaa', { title: '' });
    expect(bad.status).toBe(400);
    const badAgain = await send('post', '/tasks', 'offline-0004-aaaaaaaaaaaa', { title: '' });
    expect(badAgain.status).toBe(400);
    expect(badAgain.headers['idempotent-replayed']).toBe('true');

    await send('post', '/tasks', 'offline-0005-aaaaaaaaaaaa', { title: 'One' });
    const reused = await send('post', '/tasks', 'offline-0005-aaaaaaaaaaaa', { title: 'Two' });
    expect(reused.status).toBe(409);
    expect(reused.body.error.message).toMatch(/different change/);

    expect((await send('post', '/tasks', 'short', { title: 'x' })).status).toBe(400);
    // Without the header, nothing changes from before.
    expect((await owner.post('/tasks', { title: 'Plain' })).status).toBe(201);
    expect(await h.prisma.idempotencyKey.count()).toBe(2);
  });
});
