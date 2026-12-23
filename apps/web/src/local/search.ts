import {
  addDays,
  toLocalDate,
  todayLocal,
  type OccurrencesResponse,
  type SearchResponse,
  type SearchResultDTO,
} from '@sls/shared';

type Get = (segments: string[], params?: Record<string, string>) => Promise<unknown>;

const PER_KIND = 5;

/**
 * Search for the editions that keep records on the device. It asks the same in-page routes the
 * screens use and matches titles, so it can only find what those screens show.
 */
export async function searchLocal(q: string, get: Get): Promise<SearchResponse> {
  const needle = q.toLocaleLowerCase();
  const matches = (text: string) => text.toLocaleLowerCase().includes(needle);
  const items = async <T>(segments: string[], params?: Record<string, string>) =>
    ((await get(segments, params)) as { items: T[] }).items;
  const plain = (
    kind: SearchResultDTO['kind'],
    rows: Array<{ id: string; title: string }>,
    link: string,
  ): SearchResultDTO[] =>
    rows
      .filter((r) => matches(r.title))
      .slice(0, PER_KIND)
      .map((r) => ({ kind, ...r, date: null, amount: null, done: false, link }));
  const named = async (segment: string) =>
    (await items<{ id: string; name: string }>([segment])).map((r) => ({
      id: r.id,
      title: r.name,
    }));
  const today = todayLocal();

  const tasks = (
    await items<{ id: string; title: string; dueDate: string | null; completedAt: string | null }>(
      ['tasks'],
      { status: 'all', pageSize: '200' },
    )
  )
    .filter((t) => matches(t.title))
    .sort((a, b) => Number(a.completedAt !== null) - Number(b.completedAt !== null));
  const range = (await get(['schedules'], {
    start: today,
    end: addDays(today, 30),
  })) as OccurrencesResponse;
  const events = new Map<string, SearchResultDTO>();
  for (const o of range.occurrences) {
    if (!matches(o.title) || events.has(o.scheduleId)) continue;
    const date = toLocalDate(new Date(o.startAt));
    events.set(o.scheduleId, {
      kind: 'event',
      id: o.scheduleId,
      title: o.title,
      date,
      amount: null,
      done: false,
      link: `/schedule?view=day&date=${date}`,
    });
  }
  const money = await items<{
    id: string;
    description: string;
    date: string;
    amount: string;
    type: 'INCOME' | 'EXPENSE';
  }>(['finance', 'transactions'], { q, pageSize: String(PER_KIND) });

  return {
    query: q,
    items: [
      ...tasks.slice(0, PER_KIND).map((t) => ({
        kind: 'task' as const,
        id: t.id,
        title: t.title,
        date: t.dueDate,
        amount: null,
        done: t.completedAt !== null,
        link: `/tasks?open=${t.id}`,
      })),
      ...[...events.values()].slice(0, PER_KIND),
      ...money.map((t) => ({
        kind: 'transaction' as const,
        id: t.id,
        title: t.description,
        date: t.date,
        amount: `${t.type === 'EXPENSE' ? '-' : ''}${t.amount}`,
        done: false,
        link: `/finance?month=${t.date.slice(0, 7)}&q=${encodeURIComponent(t.description)}`,
      })),
      ...plain('bill', await named('bills'), '/bills'),
      ...plain('recipe', await named('recipes'), '/recipes'),
      ...plain('habit', await named('habits'), '/habits'),
      ...plain('goal', await items<{ id: string; title: string }>(['goals']), '/goals'),
    ],
  };
}
