import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  rectSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, RotateCcw } from 'lucide-react';
import {
  PHASES,
  getWidgetDefinition,
  isWidgetImplemented,
  widgetSize,
  type DashboardLayoutItem,
  type DashboardWidgetSize,
} from '@sls/shared';
import { Button, SegmentedControl, Switch, cn } from '@sls/ui';
import { WIDGET_ICONS } from './widget-icons';

function SortableRow({
  item,
  position,
  onToggle,
  onResize,
}: {
  item: DashboardLayoutItem;
  position: number;
  onToggle: (visible: boolean) => void;
  onResize: (size: DashboardWidgetSize) => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: item.id,
  });
  const def = getWidgetDefinition(item.id);
  const Icon = WIDGET_ICONS[item.id];
  const live = isWidgetImplemented(item.id);
  const switchId = `visible-${item.id}`;

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      data-testid={`layout-row-${item.id}`}
      className={cn(
        'flex items-center gap-3 rounded-control border border-border bg-card/70 px-2 py-2 pr-4',
        isDragging && 'relative z-10 border-primary/60 shadow-glow',
      )}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={`Move ${def.title}, position ${position}`}
        className="grid size-9 cursor-grab touch-none place-items-center rounded-control text-muted-foreground hover:bg-surface hover:text-foreground active:cursor-grabbing"
      >
        <GripVertical aria-hidden className="size-4" />
      </button>
      <Icon
        aria-hidden
        className={cn('size-4 shrink-0', live ? 'text-primary' : 'text-muted-foreground')}
      />
      <div className="min-w-0 flex-1">
        <label htmlFor={switchId} className="block truncate text-sm font-medium">
          {def.title}
        </label>
        <p className="truncate text-xs text-muted-foreground">
          {live ? 'Live now' : `Arrives in Phase ${def.phase}: ${PHASES[def.phase]}`}
        </p>
      </div>
      {live && item.visible && (
        <SegmentedControl
          size="sm"
          label={`Size of ${def.title}`}
          value={widgetSize(item)}
          onValueChange={onResize}
          options={[
            { value: 'sm', label: 'S', ariaLabel: 'Small' },
            { value: 'md', label: 'M', ariaLabel: 'Medium' },
            { value: 'lg', label: 'L', ariaLabel: 'Full width' },
          ]}
        />
      )}
      <Switch
        id={switchId}
        checked={item.visible}
        onCheckedChange={onToggle}
        aria-label={`Show ${def.title}`}
      />
    </li>
  );
}

export function CustomizePanel({
  layout,
  onChange,
  onReset,
  resetting,
}: {
  layout: DashboardLayoutItem[];
  onChange: (layout: DashboardLayoutItem[]) => void;
  onReset: () => void;
  resetting: boolean;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = layout.findIndex((w) => w.id === active.id);
    const to = layout.findIndex((w) => w.id === over.id);
    if (from < 0 || to < 0) return;
    onChange(arrayMove(layout, from, to));
  };

  const titleOf = (id: string | number) =>
    getWidgetDefinition(String(id) as DashboardLayoutItem['id']).title;

  return (
    <section aria-labelledby="customize-heading" className="glass rounded-shell p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="customize-heading" className="font-display text-lg font-semibold">
            Customize dashboard
          </h2>
          <p className="mt-1 max-w-prose text-sm text-muted-foreground">
            Drag the handles to reorder, or focus a handle and use Space and the arrow keys. Switch
            widgets off to hide them. Changes save as you go.
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={onReset} disabled={resetting}>
          <RotateCcw aria-hidden />
          Reset to default
        </Button>
      </div>

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
        accessibility={{
          announcements: {
            onDragStart: ({ active }) => `Picked up ${titleOf(active.id)}.`,
            // Stay silent while over its own slot so the "Picked up" message is not overwritten.
            onDragOver: ({ active, over }) => {
              if (!over) return `${titleOf(active.id)} is no longer over a widget.`;
              if (over.id === active.id) return undefined;
              return `${titleOf(active.id)} is over ${titleOf(over.id)}.`;
            },
            onDragEnd: ({ active, over }) =>
              over
                ? `${titleOf(active.id)} was dropped at the position of ${titleOf(over.id)}.`
                : `${titleOf(active.id)} was dropped.`,
            onDragCancel: ({ active }) => `Moving ${titleOf(active.id)} was cancelled.`,
          },
        }}
      >
        <SortableContext items={layout.map((w) => w.id)} strategy={rectSortingStrategy}>
          <ol className="mt-5 grid gap-2 lg:grid-cols-2 lg:gap-x-4">
            {layout.map((item, index) => (
              <SortableRow
                key={item.id}
                item={item}
                position={index + 1}
                onToggle={(visible) =>
                  onChange(layout.map((w) => (w.id === item.id ? { ...w, visible } : w)))
                }
                onResize={(size) =>
                  onChange(layout.map((w) => (w.id === item.id ? { ...w, size } : w)))
                }
              />
            ))}
          </ol>
        </SortableContext>
      </DndContext>
    </section>
  );
}
