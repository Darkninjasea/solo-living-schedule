import { CalendarPlus, Repeat, TriangleAlert, UsersRound } from 'lucide-react';
import { ACTIVITY_STATUS_LABELS, toLocalDate, type OccurrenceDTO } from '@sls/shared';
import { Badge, Button, cn } from '@sls/ui';
import { PrivateBadge } from '../partner/sharing';
import { eventColorStyle, formatDateLabel, formatTimeRange } from './calendar-utils';
import type { CalendarHandlers } from './TimeGrid';

/**
 * V2 agenda view: the next two weeks as a list, day by day, with empty days folded together.
 * Same items and actions as the calendar; easier to read on a phone or with a screen reader.
 */
export function AgendaList({
  days,
  occurrences,
  today,
  handlers,
}: {
  days: string[];
  occurrences: OccurrenceDTO[];
  today: string;
  handlers: CalendarHandlers;
}) {
  const byDay = new Map<string, OccurrenceDTO[]>();
  for (const o of occurrences) {
    const day = toLocalDate(new Date(o.startAt));
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day)!.push(o);
  }
  // Runs of empty days become one line ("Nothing planned, Tue 22 – Thu 24").
  const groups: Array<{ kind: 'day'; date: string } | { kind: 'empty'; from: string; to: string }> =
    [];
  for (const date of days) {
    if ((byDay.get(date)?.length ?? 0) > 0 || date === today) {
      groups.push({ kind: 'day', date });
      continue;
    }
    const last = groups.at(-1);
    if (last?.kind === 'empty') last.to = date;
    else groups.push({ kind: 'empty', from: date, to: date });
  }
  const label = (d: string) =>
    formatDateLabel(d, { weekday: 'short', month: 'short', day: 'numeric' });

  return (
    <ol className="glass flex flex-col rounded-2xl p-2" aria-label="Agenda">
      {groups.map((g) =>
        g.kind === 'empty' ? (
          <li
            key={`empty-${g.from}`}
            className="flex items-center gap-3 px-3 py-2 text-sm text-muted-foreground"
          >
            <span>
              Nothing planned, {label(g.from)}
              {g.to !== g.from && ` – ${label(g.to)}`}
            </span>
            <Button
              variant="ghost"
              size="sm"
              className="ml-auto"
              onClick={() => handlers.onCreate(g.from)}
              aria-label={`Add an event on ${label(g.from)}`}
            >
              <CalendarPlus aria-hidden />
              Add
            </Button>
          </li>
        ) : (
          <li key={g.date} className="px-3 py-3" aria-label={label(g.date)}>
            <h3
              className={cn(
                'flex items-baseline gap-2 font-display text-sm font-semibold',
                g.date === today && 'text-primary',
              )}
            >
              {formatDateLabel(g.date, { weekday: 'long', month: 'long', day: 'numeric' })}
              {g.date === today && <span className="text-xs font-medium">Today</span>}
            </h3>
            {(byDay.get(g.date) ?? []).length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">Nothing planned today.</p>
            ) : (
              <ul className="mt-2 flex flex-col gap-1.5">
                {(byDay.get(g.date) ?? []).map((o) => (
                  <li key={o.id}>
                    <button
                      type="button"
                      data-testid="agenda-item"
                      onClick={() => handlers.onOpen(o)}
                      style={eventColorStyle(o)}
                      className="flex w-full items-center gap-3 rounded-control border-l-[3px] border-[var(--event)] bg-[color-mix(in_oklab,var(--event)_10%,transparent)] px-3 py-2 text-left transition-shadow hover:shadow-glow"
                    >
                      <span className="w-36 shrink-0 text-xs text-muted-foreground tabular">
                        {formatTimeRange(o)}
                      </span>
                      <span
                        className={cn(
                          'min-w-0 flex-1 truncate text-sm font-medium',
                          o.status === 'COMPLETED' && 'text-muted-foreground line-through',
                        )}
                      >
                        {o.title}
                      </span>
                      <span className="flex shrink-0 items-center gap-2 text-muted-foreground">
                        {o.conflictsWith.length > 0 && (
                          <span className="inline-flex items-center gap-1 text-xs text-warning">
                            <TriangleAlert aria-hidden className="size-3.5" />
                            Overlaps
                          </span>
                        )}
                        {o.recurring && <Repeat aria-label="Repeats" className="size-3.5" />}
                        {o.assignee && (
                          <UsersRound
                            aria-label={`For ${o.assignee.displayName}`}
                            className="size-3.5"
                          />
                        )}
                        <PrivateBadge visibility={o.visibility} compact />
                        {o.status !== 'PENDING' && o.status !== 'COMPLETED' && (
                          <Badge variant="outline">{ACTIVITY_STATUS_LABELS[o.status]}</Badge>
                        )}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ),
      )}
    </ol>
  );
}
