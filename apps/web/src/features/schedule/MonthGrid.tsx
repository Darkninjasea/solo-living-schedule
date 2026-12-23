import {
  DndContext,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { Check, TriangleAlert } from 'lucide-react';
import {
  ACTIVITY_STATUS_LABELS,
  parseLocalDate,
  toLocalDate,
  type OccurrenceDTO,
} from '@sls/shared';
import { cn } from '@sls/ui';
import { PrivateBadge } from '../partner/sharing';
import { daysBetween, eventColorStyle, formatDateLabel, moveTarget } from './calendar-utils';
import type { CalendarHandlers } from './TimeGrid';

const MAX_CHIPS = 3;

function Chip({
  occ,
  day,
  onOpen,
}: {
  occ: OccurrenceDTO;
  day: string;
  onOpen: (occ: OccurrenceDTO) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: `${occ.id}@${day}`,
    data: { occ, day },
  });
  const time = occ.allDay
    ? ''
    : new Intl.DateTimeFormat('en-PH', {
        timeZone: 'Asia/Manila',
        hour: 'numeric',
        minute: '2-digit',
      }).format(new Date(occ.startAt));
  return (
    <button
      ref={setNodeRef}
      type="button"
      {...listeners}
      {...attributes}
      data-testid="calendar-event"
      aria-label={`${occ.title}${time ? `, ${time}` : ', all day'}${occ.status === 'PENDING' ? '' : `, ${ACTIVITY_STATUS_LABELS[occ.status].toLowerCase()}`}`}
      onClick={(e) => {
        e.stopPropagation();
        onOpen(occ);
      }}
      style={{
        ...eventColorStyle(occ),
        transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,
      }}
      className={cn(
        'flex w-full touch-manipulation items-center gap-1 truncate rounded-[6px] px-1.5 py-0.5 text-left text-xs',
        occ.allDay
          ? 'border-l-[3px] border-[var(--event)] bg-[color-mix(in_oklab,var(--event)_20%,var(--color-card))] font-medium'
          : 'hover:bg-surface/70',
        occ.status !== 'PENDING' && 'opacity-60',
        isDragging && 'relative z-30 shadow-glow',
      )}
    >
      {!occ.allDay && (
        <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-[var(--event)]" />
      )}
      {occ.conflictsWith.length > 0 && (
        <TriangleAlert aria-hidden className="size-3 shrink-0 text-warning" />
      )}
      {time && <span className="shrink-0 text-muted-foreground tabular">{time}</span>}
      <PrivateBadge visibility={occ.visibility} compact />
      {occ.status === 'COMPLETED' && (
        <Check aria-hidden className="size-3 shrink-0 text-success" strokeWidth={3} />
      )}
      <span className={cn('truncate', occ.status === 'CANCELLED' && 'line-through')}>
        {occ.title}
      </span>
    </button>
  );
}

function DayCell({
  day,
  inMonth,
  isToday,
  items,
  handlers,
  onOpenDay,
}: {
  day: string;
  inMonth: boolean;
  isToday: boolean;
  items: OccurrenceDTO[];
  handlers: CalendarHandlers;
  onOpenDay: (day: string) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `cell-${day}`, data: { day } });
  const extra = items.length - MAX_CHIPS;
  return (
    <div
      ref={setNodeRef}
      onClick={() => handlers.onCreate(day)}
      data-testid={`month-cell-${day}`}
      className={cn(
        'flex min-h-24 min-w-0 flex-col gap-0.5 border-t border-l border-border/60 p-1 sm:min-h-28',
        !inMonth && 'bg-background/40 text-muted-foreground',
        isOver && 'bg-primary/[0.08]',
      )}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onOpenDay(day);
        }}
        aria-label={`Open ${formatDateLabel(day, { weekday: 'long', month: 'long', day: 'numeric' })}`}
        className={cn(
          'grid size-7 place-items-center self-start rounded-full text-xs tabular hover:bg-surface',
          isToday && 'bg-primary font-semibold text-primary-foreground hover:bg-primary-strong',
        )}
      >
        {parseLocalDate(day).day}
      </button>
      {items.slice(0, MAX_CHIPS).map((occ) => (
        <Chip key={occ.id} occ={occ} day={day} onOpen={handlers.onOpen} />
      ))}
      {extra > 0 && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpenDay(day);
          }}
          className="self-start rounded-[6px] px-1.5 text-xs text-primary hover:underline"
        >
          {extra} more
        </button>
      )}
    </div>
  );
}

export function MonthGrid({
  days,
  focusDate,
  occurrences,
  today,
  handlers,
  onOpenDay,
}: {
  days: string[];
  focusDate: string;
  occurrences: OccurrenceDTO[];
  today: string;
  handlers: CalendarHandlers;
  onOpenDay: (day: string) => void;
}) {
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );
  const month = parseLocalDate(focusDate).month;
  const byDay = new Map<string, OccurrenceDTO[]>();
  for (const occ of occurrences) {
    const day = toLocalDate(new Date(occ.startAt));
    byDay.set(day, [...(byDay.get(day) ?? []), occ]);
  }

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    const data = active.data.current as { occ: OccurrenceDTO; day: string } | undefined;
    const target = (over?.data.current as { day?: string } | undefined)?.day;
    if (!data || !target || target === data.day) return;
    handlers.onMove(data.occ, moveTarget(data.occ, daysBetween(data.day, target), 0));
  };

  return (
    <DndContext sensors={sensors} onDragEnd={onDragEnd}>
      <div className="glass overflow-hidden rounded-shell">
        <div className="grid grid-cols-7 text-center text-xs text-muted-foreground">
          {days.slice(0, 7).map((d) => (
            <div key={d} className="py-2">
              {formatDateLabel(d, { weekday: 'short' })}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 border-r border-b border-border/60">
          {days.map((day) => (
            <DayCell
              key={day}
              day={day}
              inMonth={parseLocalDate(day).month === month}
              isToday={day === today}
              items={byDay.get(day) ?? []}
              handlers={handlers}
              onOpenDay={onOpenDay}
            />
          ))}
        </div>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        Drag an event to another day to move it. Click a day to add one.
      </p>
    </DndContext>
  );
}
