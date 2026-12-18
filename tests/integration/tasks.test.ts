import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays, todayLocal, zonedTimeToUtc, type TaskDTO } from '@sls/shared';
import {
  ApiClient,
  createHarness,
  createOtherUser,
  resetDatabase,
  setupOwner,
  type TestHarness,
} from './helpers.ts';

const today = todayLocal(new Date());

describe('tasks', () => {
  let h: TestHarness;
  let client: ApiClient;

  const create = async (body: Record<string, unknown>) => {
    const res = await client.post('/tasks', body);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.task as TaskDTO;
  };
  const openTasks = async () => (await client.get('/tasks?status=open')).body.items as TaskDTO[];

  beforeAll(() => {
    h = createHarness();
  });
  beforeEach(async () => {
    await resetDatabase(h.prisma);
    client = new ApiClient(h.app);
    await setupOwner(client);
  });
  afterAll(() => h.close());

  it('creates tasks with a category, priority and due date', async () => {
    const categories = (await client.get('/task-categories')).body.items;
    const work = categories.find((c: { slug: string }) => c.slug === 'work');
    const task = await create({
      title: 'Send report',
      categoryId: work.id,
      priority: 'HIGH',
      dueDate: addDays(today, 1),
      dueTime: '17:00',
    });
    expect(task).toMatchObject({
      title: 'Send report',
      priority: 'HIGH',
      category: { slug: 'work' },
      dueDate: addDays(today, 1),
      dueTime: '17:00',
      overdue: false,
      completedAt: null,
    });
    expect(task.dueAt).toBe(zonedTimeToUtc(addDays(today, 1), '17:00').toISOString());
  });

  it('stores date-only tasks as the start of the Manila day and flags overdue after the day ends', async () => {
    const dueToday = await create({ title: 'Today', dueDate: today });
    const yesterday = await create({ title: 'Yesterday', dueDate: addDays(today, -1) });
    expect(dueToday).toMatchObject({ dueTime: null, overdue: false });
    expect(dueToday.dueAt).toBe(zonedTimeToUtc(today, '00:00').toISOString());
    expect(yesterday.overdue).toBe(true);
  });

  it('sorts open tasks by due date (undated last), then priority', async () => {
    await create({ title: 'No date', priority: 'URGENT' });
    await create({ title: 'Later', dueDate: addDays(today, 3) });
    await create({ title: 'Soon low', dueDate: addDays(today, 1), priority: 'LOW' });
    await create({ title: 'Soon high', dueDate: addDays(today, 1), priority: 'HIGH' });
    expect((await openTasks()).map((t) => t.title)).toEqual([
      'Soon high',
      'Soon low',
      'Later',
      'No date',
    ]);
  });

  it('completes idempotently, reopens, and lists completed tasks newest first', async () => {
    const a = await create({ title: 'A' });
    const b = await create({ title: 'B' });
    const first = await client.post(`/tasks/${a.id}/complete`);
    expect(first.body.task.completedAt).not.toBeNull();
    const again = await client.post(`/tasks/${a.id}/complete`);
    expect(again.body.task.completedAt).toBe(first.body.task.completedAt);
    await client.post(`/tasks/${b.id}/complete`);

    expect((await openTasks()).map((t) => t.title)).toEqual([]);
    const completed = await client.get('/tasks?status=completed&pageSize=1');
    expect(completed.body).toMatchObject({ total: 2, totalPages: 2 });
    expect(completed.body.items[0].title).toBe('B');

    const reopened = await client.post(`/tasks/${a.id}/reopen`);
    expect(reopened.body.task.completedAt).toBeNull();
    expect((await openTasks()).map((t) => t.title)).toEqual(['A']);
  });

  it('reschedules: a new date keeps the time; clearing the date clears the time', async () => {
    const task = await create({ title: 'Call landlord', dueDate: today, dueTime: '09:30' });
    const moved = await client.patch(`/tasks/${task.id}`, { dueDate: addDays(today, 2) });
    expect(moved.body.task).toMatchObject({ dueDate: addDays(today, 2), dueTime: '09:30' });

    const untimed = await client.patch(`/tasks/${task.id}`, { dueTime: null });
    expect(untimed.body.task).toMatchObject({ dueDate: addDays(today, 2), dueTime: null });

    const cleared = await client.patch(`/tasks/${task.id}`, { dueDate: null });
    expect(cleared.body.task).toMatchObject({ dueDate: null, dueTime: null, dueAt: null });

    const invalid = await client.patch(`/tasks/${task.id}`, { dueTime: '10:00' });
    expect(invalid.status).toBe(400);
    expect((await client.patch(`/tasks/${task.id}`, {})).status).toBe(400);
  });

  it('filters by category and priority, and validates input', async () => {
    const categories = (await client.get('/task-categories')).body.items;
    const shopping = categories.find((c: { slug: string }) => c.slug === 'shopping');
    await create({ title: 'Buy rice', categoryId: shopping.id, priority: 'LOW' });
    await create({ title: 'Clean', priority: 'HIGH' });
    expect(
      (await client.get(`/tasks?categoryId=${shopping.id}`)).body.items.map(
        (t: TaskDTO) => t.title,
      ),
    ).toEqual(['Buy rice']);
    expect(
      (await client.get('/tasks?priority=HIGH')).body.items.map((t: TaskDTO) => t.title),
    ).toEqual(['Clean']);
    expect((await client.post('/tasks', { title: '' })).status).toBe(400);
    expect((await client.post('/tasks', { title: 'x', priority: 'CRITICAL' })).status).toBe(400);
    expect((await client.get('/tasks?status=done')).status).toBe(400);
  });

  it('deletes tasks and keeps other users’ tasks out of reach', async () => {
    const task = await create({ title: 'Mine' });
    expect((await client.delete(`/tasks/${task.id}`)).status).toBe(204);
    expect((await client.get(`/tasks/${task.id}`)).status).toBe(404);

    const other = await createOtherUser(h.prisma);
    const foreign = await h.prisma.task.create({ data: { userId: other.id, title: 'Not yours' } });
    expect((await client.get(`/tasks/${foreign.id}`)).status).toBe(404);
    expect((await client.patch(`/tasks/${foreign.id}`, { title: 'Hacked' })).status).toBe(404);
    expect((await client.post(`/tasks/${foreign.id}/complete`)).status).toBe(404);
    expect((await client.delete(`/tasks/${foreign.id}`)).status).toBe(404);
    expect((await openTasks()).map((t) => t.title)).not.toContain('Not yours');
    expect((await h.prisma.task.findUniqueOrThrow({ where: { id: foreign.id } })).title).toBe(
      'Not yours',
    );
  });
});
