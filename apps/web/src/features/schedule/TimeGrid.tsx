import { useEffect, useRef, type MouseEvent } from 'react';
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
  layoutLanes,
  minutesIntoLocalDay,
  type OccurrenceDTO,
} from '@sls/shared';
import { cn } from '@sls/ui';
import { isDaylight, skyGradient } from './sky';
import { PrivateBadge } from '../partner/sharing';
import {
  daysBetween,
  eventColorStyle,
  formatDateLabel,
  formatTimeRange,
  moveTarget,
  segmentOnDay,
  type MoveTarget,
} from './calendar-utils';

export const HOUR_HEIGHT = 48;
const PX_PER_MIN = HOUR_HEIGHT / 60;
const SNAP_MINUTES = 15;
const HOURS = Array.from({ length: 24 }, (_, h) => h);

export interface CalendarHandlers {
  onOpen: (occ: OccurrenceDTO) => void;
  onCreate: (date: string, time?: string) => void;
  onMove: (occ: OccurrenceDTO, target: MoveTarget) => void;
}

function hourLabel(hour: number): string {
  if (hour === 0) return '12 AM';
  if (hour === 12) return 'Noon';
  return hour < 12 ? `${hour} AM` : `${hour - 12} PM`;
}

function EventBlock({
  occ,
  day,
  top,
  height,
  lane,
  lanes,
  onOpen,
}: {
  occ: OccurrenceDTO;
  day: string;
  top: number;
  height: number;
  lane: number;
  lanes: number;
  onOpen: (occ: OccurrenceDTO) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: `${occ.id}@${day}`,
    data: { occ, day },
  });
  const conflict = occ.conflictsWith.length > 0;
  const width = 100 / lanes;
  const label = `${occ.title}, ${formatTimeRange(occ)}${conflict ? ', overlaps another item' : ''}${occ.routine ? `, ${occ.routine.completedCount} of ${occ.routine.totalCount} steps done` : ''}${occ.status === 'PENDING' ? '' : `, ${ACTIVITY_STATUS_LABELS[occ.status].toLowerCase()}`}`;

  return (
    <button
      ref={setNodeRef}
      type="button"
      {...listeners}
      {...attributes}
      role="button"
      aria-label={label}
      data-testid="calendar-event"
      onClick={(e) => {
        e.stopPropagation();
        onOpen(occ);
      }}
      style={{
        ...eventColorStyle(occ),
        top,
        height,
        left: `calc(${lane * width}% + 2px)`,
        width: `calc(${width}% - 4px)`,
        transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,
      }}
      className={cn(
        'absolute z-10 flex touch-manipulation flex-col overflow-hidden rounded-[8px] border-l-[3px] border-[var(--event)] px-2 py-1 text-left text-xs',
        'bg-[color-mix(in_oklab,var(--event)_20%,var(--color-card))] text-foreground shadow-[inset_0_1px_0_rgb(214_232_255/0.08)] transition-[box-shadow,opacity] duration-(--duration-micro) hover:shadow-glow focus-visible:z-20',
        conflict && 'ring-1 ring-warning/70',
        occ.status !== 'PENDING' && 'opacity-60',
        isDragging && 'z-30 cursor-grabbing opacity-90 shadow-glow',
      )}
    >
      <span className="flex items-center gap-1 font-medium">
        {conflict && <TriangleAlert aria-hidden className="size-3 shrink-0 text-warning" />}
        <PrivateBadge visibility={occ.visibility} compact />
        {occ.status === 'COMPLETED' && (
          <Check aria-hidden className="size-3 shrink-0 text-success" strokeWidth={3} />
        )}
        <span className={cn('truncate', occ.status === 'CANCELLED' && 'line-through')}>
          {occ.title}
        </span>
      </span>
      {height >= 40 && (
        <span className="truncate text-xs text-muted-foreground">{formatTimeRange(occ)}</span>
      )}
      {occ.routine && height >= 50 && (
        <span className="text-xs text-muted-foreground">
          {occ.routine.completedCount}/{occ.routine.totalCount} steps
        </span>
      )}
    </button>
  );
}

function DayColumn({
  day,
  occurrences,
  isToday,
  sky,
  now,
  handlers,
}: {
  day: string;
  occurrences: OccurrenceDTO[];
  isToday: boolean;
  /** One day on its own is drawn under its sky, with the sun or moon at this minute. */
  sky: boolean;
  now: Date;
  handlers: CalendarHandlers;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `day-${day}`, data: { day } });
  const segments = occurrences
    .filter((o) => !o.allDay)
    .flatMap((o) => {
      const seg = segmentOnDay(o, day);
      return seg ? [{ occ: o, ...seg }] : [];
    });
  const lanes = layoutLanes(segments.map((s) => ({ id: s.occ.id, start: s.start, end: s.end })));

  const createAt = (e: MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const minutes = Math.max(
      0,
      Math.min(1410, Math.floor((e.clientY - rect.top) / PX_PER_MIN / 30) * 30),
    );
    handlers.onCreate(
      day,
      `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`,
    );
  };

  return (
    <div
      ref={setNodeRef}
      onClick={createAt}
      data-testid={`day-column-${day}`}
      className={cn(
        'relative border-l border-border/70 transition-colors',
        sky ? 'border-foreground/15' : isToday && 'bg-primary/[0.03]',
        isOver && 'bg-primary/[0.07]',
      )}
      style={{ height: 24 * HOUR_HEIGHT }}
    >
      {HOURS.map((h) => (
        <div
          key={h}
          aria-hidden
          className={cn(
            'pointer-events-none absolute inset-x-0 border-t',
            sky ? 'border-foreground/12' : 'border-border/50',
          )}
          style={{ top: h * HOUR_HEIGHT }}
        />
      ))}
      {segments.map(({ occ, start, end }) => {
        const lane = lanes.get(occ.id) ?? { lane: 0, lanes: 1 };
        return (
          <EventBlock
            key={occ.id}
            occ={occ}
            day={day}
            top={start * PX_PER_MIN}
            height={Math.max(20, (end - start) * PX_PER_MIN - 2)}
            lane={lane.lane}
            lanes={lane.lanes}
            onOpen={handlers.onOpen}
          />
        );
      })}
      {isToday && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 z-20 h-0.5 bg-[linear-gradient(90deg,var(--color-primary),rgb(0_229_255/0.35))] transition-[top] duration-(--duration-slow) motion-reduce:transition-none"
          style={{ top: minutesIntoLocalDay(now) * PX_PER_MIN }}
        >
          {sky ? (
            <span
              data-testid="sky-light"
              className={cn(
                'absolute -top-[13px] -left-[14px] size-7 rounded-full',
                isDaylight(minutesIntoLocalDay(now))
                  ? 'bg-[radial-gradient(circle,#fffbe0,#ffd65c)] shadow-[0_0_34px_6px_rgb(255_214_92/0.65)]'
                  : 'bg-[radial-gradient(circle_at_35%_35%,#ffffff,#b9cdf5)] shadow-[0_0_30px_4px_rgb(185_205_245/0.55)]',
              )}
            />
          ) : (
            <>
              <span className="absolute -top-[5px] -left-[5px] size-3 animate-now rounded-full bg-primary" />
              <span className="absolute -top-[5px] -left-[5px] size-3 rounded-full bg-primary" />
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Day and week views: a 24-hour grid, one column per day. */
export function TimeGrid({
  days,
  occurrences,
  today,
  now,
  handlers,
}: {
  days: string[];
  occurrences: OccurrenceDTO[];
  today: string;
  now: Date;
  handlers: CalendarHandlers;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );

  useEffect(() => {
    // Start the view at 7 AM, or an hour before now when today is shown.
    const hour = days.includes(today)
      ? Math.max(0, Math.floor(minutesIntoLocalDay(new Date()) / 60) - 1)
      : 7;
    scrollRef.current?.scrollTo({ top: hour * HOUR_HEIGHT });
  }, [days, today]);

  const onDragEnd = ({ active, over, delta }: DragEndEvent) => {
    const data = active.data.current as { occ: OccurrenceDTO; day: string } | undefined;
    if (!data) return;
    const targetDay = (over?.data.current as { day?: string } | undefined)?.day ?? data.day;
    const dayShift = daysBetween(data.day, targetDay);
    const minuteShift = Math.round(delta.y / PX_PER_MIN / SNAP_MINUTES) * SNAP_MINUTES;
    if (dayShift === 0 && minuteShift === 0) return;
    handlers.onMove(data.occ, moveTarget(data.occ, dayShift, minuteShift));
  };

  const sky = days.length === 1;
  const columns = `3.5rem repeat(${days.length}, minmax(0, 1fr))`;
  const allDay = (day: string) => occurrences.filter((o) => o.allDay && segmentOnDay(o, day));

  return (
    <DndContext sensors={sensors} onDragEnd={onDragEnd}>
      <div className="glass overflow-hidden rounded-shell">
        {/* Day headers and all-day items */}
        <div className="grid border-b border-border" style={{ gridTemplateColumns: columns }}>
          <div className="px-2 py-3 text-xs text-muted-foreground">All day</div>
          {days.map((day) => {
            const isToday = day === today;
            return (
              <div key={day} className="min-w-0 border-l border-border/70 px-0.5 py-2 sm:px-1.5">
                <button
                  type="button"
                  onClick={() => handlers.onCreate(day)}
                  aria-label={`Add an event on ${formatDateLabel(day, { weekday: 'long', month: 'long', day: 'numeric' })}`}
                  className={cn(
                    'flex w-full rounded-control text-left hover:bg-surface/60',
                    // Seven days on a phone: the name sits above the number.
                    days.length > 1
                      ? 'flex-col items-center sm:flex-row sm:items-baseline sm:gap-1.5 sm:px-1'
                      : 'items-baseline gap-1.5 px-1',
                  )}
                >
                  <span
                    className={cn('text-xs', isToday ? 'text-primary' : 'text-muted-foreground')}
                  >
                    {formatDateLabel(day, { weekday: 'short' })}
                  </span>
                  <span
                    className={cn(
                      'font-display text-lg leading-tight font-semibold tabular',
                      isToday && 'text-primary',
                    )}
                  >
                    {formatDateLabel(day, { day: 'numeric' })}
                  </span>
                </button>
                <div className="mt-1 flex flex-col gap-1">
                  {allDay(day).map((occ) => (
                    <button
                      key={occ.id}
                      type="button"
                      onClick={() => handlers.onOpen(occ)}
                      style={eventColorStyle(occ)}
                      data-testid="calendar-event"
                      className="truncate rounded-[6px] border-l-[3px] border-[var(--event)] bg-[color-mix(in_oklab,var(--event)_20%,var(--color-card))] px-1.5 py-0.5 text-left text-xs font-medium"
                    >
                      {occ.title}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        <div
          ref={scrollRef}
          className="max-h-[min(70dvh,44rem)] overflow-y-auto [scrollbar-width:thin]"
        >
          <div
            className="grid"
            style={{ gridTemplateColumns: columns, background: sky ? skyGradient : undefined }}
          >
            <div className="relative" style={{ height: 24 * HOUR_HEIGHT }}>
              {HOURS.slice(1).map((h) => (
                <span
                  key={h}
                  className={cn(
                    'absolute right-2 -translate-y-1/2 text-xs whitespace-nowrap tabular',
                    // Clear of the sun or moon, which sits on the line beside them.
                    sky ? 'right-4 text-foreground' : 'text-muted-foreground',
                  )}
                  style={{ top: h * HOUR_HEIGHT }}
                >
                  {hourLabel(h)}
                </span>
              ))}
            </div>
            {days.map((day) => (
              <DayColumn
                key={day}
                day={day}
                occurrences={occurrences.filter((o) => !o.allDay)}
                isToday={day === today}
                sky={sky}
                now={now}
                handlers={handlers}
              />
            ))}
          </div>
        </div>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        Click an empty slot to add an event. Drag an event to move it; with a keyboard, open it and
        choose Reschedule.
      </p>
    </DndContext>
  );
}
