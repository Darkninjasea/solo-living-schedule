import { describe, expect, it } from 'vitest';
import {
  flushOutbox,
  Outbox,
  type KeyValueStorage,
  type QueuedChange,
} from '../../apps/web/src/features/offline/outbox';

function memory(): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

const change = (id: string, label = id) => ({
  id,
  kind: 'task-create' as const,
  method: 'POST' as const,
  path: '/tasks',
  body: { title: label },
  label,
});

describe('offline queue', () => {
  it('keeps each person’s changes apart and survives a reload', () => {
    const storage = memory();
    const a = new Outbox(storage);
    expect(a.add(change('x'))).toBeNull(); // nobody signed in: nothing is queued
    a.setUser('ana');
    a.add(change('1'));
    a.add(change('2'));
    a.setUser('bea');
    expect(a.list()).toEqual([]);
    a.add(change('3'));
    const reloaded = new Outbox(storage);
    reloaded.setUser('ana');
    expect(reloaded.list().map((c) => c.id)).toEqual(['1', '2']);
    reloaded.remove('1');
    reloaded.remove('2');
    expect(storage.data.has('sls.outbox.ana')).toBe(false);
    expect(storage.data.has('sls.outbox.bea')).toBe(true);
  });

  it('sends in order, stops at the first change the server can’t take yet, and flags refusals', async () => {
    const box = new Outbox(memory());
    box.setUser('ana');
    for (const id of ['a', 'b', 'c', 'd']) box.add(change(id));
    const sent: string[] = [];
    const replies: Record<string, { status: number; message?: string }> = {
      a: { status: 201 },
      b: { status: 400, message: 'Give the task a title' },
      c: { status: 503 },
      d: { status: 201 },
    };
    let outcome = await flushOutbox(box, async (c: QueuedChange) => {
      sent.push(c.id);
      return replies[c.id]!;
    });
    expect(outcome).toEqual({ sent: 1, failed: 1, stopped: 'offline' });
    expect(sent).toEqual(['a', 'b', 'c']); // d waits behind c
    expect(box.list().map((c) => [c.id, c.status, c.error ?? null])).toEqual([
      ['b', 'failed', 'Give the task a title'],
      ['c', 'pending', null],
      ['d', 'pending', null],
    ]);

    // The connection drops mid-way: nothing is lost.
    outcome = await flushOutbox(box, async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(outcome.stopped).toBe('offline');
    expect(box.list()).toHaveLength(3);

    // Signed out: stop, keep everything for after sign-in.
    outcome = await flushOutbox(box, async () => ({ status: 401 }));
    expect(outcome.stopped).toBe('signed-out');

    // Back online; the refused change is retried only when the person asks.
    replies.c = { status: 201 };
    outcome = await flushOutbox(box, async (c) => replies[c.id]!);
    expect(outcome).toEqual({ sent: 2, failed: 0, stopped: null });
    expect(box.list().map((c) => c.id)).toEqual(['b']);
    box.retry('b');
    replies.b = { status: 201 };
    await flushOutbox(box, async (c) => replies[c.id]!);
    expect(box.list()).toEqual([]);
  });

  it('waits for a change the server is still saving', async () => {
    const box = new Outbox(memory());
    box.setUser('ana');
    box.add(change('a'));
    const outcome = await flushOutbox(box, async () => ({
      status: 409,
      message: 'This change is being saved. Try again in a moment.',
    }));
    expect(outcome.stopped).toBe('offline');
    expect(box.list()[0]).toMatchObject({ status: 'pending', attempts: 1 });
  });
});
