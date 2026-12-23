import { EmptyState } from '../components/EmptyState';
import { LoadMore } from '../components/LoadMore';
import { useBatches } from '../hooks/useBatches';
import { useNewFromLink } from '../hooks/useNewFromLink';
import { useEffect, useState, type FormEvent } from 'react';
import { PageTitle } from '../components/PageTitle';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  Repeat,
  CalendarDays,
  Ellipsis,
  MessagesSquare,
  Pencil,
  Plus,
  Trash2,
  UserRound,
  ListChecks,
} from 'lucide-react';
import { useNavigate } from 'react-router';
import {
  PRIORITY_LABELS,
  TASK_PRIORITIES,
  todayLocal,
  type Paginated,
  type TaskDTO,
  type TaskPriority,
} from '@sls/shared';
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
  Select,
  Skeleton,
  cn,
  toast,
} from '@sls/ui';
import { useCategories, useWeekStartsOn } from '../features/schedule/useSchedule';
import { TaskDialog } from '../features/tasks/TaskDialog';
import { QueuedTasks, reportQueued } from '../features/offline/useOffline';
import { usePersonName, useWorkspacePeople } from '../features/partner/usePeople';
import { useAccess } from '../hooks/useAccess';
import {
  GROUP_LABELS,
  GROUP_ORDER,
  dueLabel,
  groupOf,
  quickDates,
  type TaskGroup,
} from '../features/tasks/task-utils';
import { errorMessage } from '../services/api';
import { tasksApi } from '../services/endpoints';
import { queryKeys } from '../services/query-client';
import { PrivateBadge } from '../features/partner/sharing';

function useRefreshTasks() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: queryKeys.tasksAll });
    void qc.invalidateQueries({ queryKey: queryKeys.dashboard });
  };
}

function TaskRow({
  task,
  today,
  onToggle,
  onEdit,
  onReschedule,
  onDelete,
  onDiscuss,
}: {
  task: TaskDTO;
  today: string;
  onToggle: (task: TaskDTO, completed: boolean) => void;
  onEdit: (task: TaskDTO) => void;
  onReschedule: (task: TaskDTO, date: string | null) => void;
  onDelete: (task: TaskDTO) => void;
  onDiscuss: (task: TaskDTO) => void;
}) {
  const weekStartsOn = useWeekStartsOn();
  const quick = quickDates(today, weekStartsOn);
  const { can, isPartner, userId, shared } = useAccess();
  const name = usePersonName();
  const mayDelete = can('tasks.assign') && (!isPartner || task.createdBy?.id === userId);
  const mayUpdate = can('tasks.progress');
  const done = Boolean(task.completedAt);
  const due = dueLabel(task, today);
  const checkboxId = `task-${task.id}`;

  return (
    <li className="group flex items-start gap-3 px-4 py-3" data-testid="task-row">
      <Checkbox
        id={checkboxId}
        className="mt-0.5"
        checked={done}
        disabled={!mayUpdate}
        onCheckedChange={(v) => onToggle(task, v === true)}
        aria-label={done ? `Mark "${task.title}" as not done` : `Complete "${task.title}"`}
      />
      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={() => onEdit(task)}
          className={cn(
            'text-left text-[0.9375rem] hover:text-primary',
            done && 'text-muted-foreground line-through',
          )}
        >
          {task.title}
        </button>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {due && (
            <span
              className={cn('inline-flex items-center gap-1', task.overdue && 'text-destructive')}
            >
              <CalendarDays aria-hidden className="size-3.5" />
              {task.overdue ? `Overdue, ${due}` : due}
            </span>
          )}
          {task.recurrenceText && (
            <span className="inline-flex items-center gap-1">
              <Repeat aria-hidden className="size-3.5" />
              {task.recurrenceText}
            </span>
          )}
          {task.category && (
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden
                className="size-2 rounded-full"
                style={{ background: task.category.color }}
              />
              {task.category.name}
            </span>
          )}
          {task.remindAt && !done && (
            <span className="inline-flex items-center gap-1">
              <Bell aria-hidden className="size-3.5" />
              Reminder set
            </span>
          )}
          {(task.priority === 'HIGH' || task.priority === 'URGENT') && (
            <Badge variant={task.priority === 'URGENT' ? 'destructive' : 'warning'}>
              {PRIORITY_LABELS[task.priority]}
            </Badge>
          )}
          {shared && task.createdBy && task.createdBy.id !== userId && (
            <span className="inline-flex items-center gap-1">
              <UserRound aria-hidden className="size-3.5" />
              Added by {task.createdBy.displayName}
            </span>
          )}
          {shared && task.assignee && <Badge variant="outline">For {name(task.assignee)}</Badge>}
          <PrivateBadge visibility={task.visibility} />
          {shared && done && task.completedBy && task.completedBy.id !== userId && (
            <span>Done by {task.completedBy.displayName}</span>
          )}
        </div>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Actions for "${task.title}"`}>
            <Ellipsis aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onSelect={() => onEdit(task)}>
            <Pencil aria-hidden />
            {mayUpdate ? 'Edit' : 'Details'}
          </DropdownMenuItem>
          {shared && (
            <DropdownMenuItem onSelect={() => onDiscuss(task)}>
              <MessagesSquare aria-hidden />
              Discuss
            </DropdownMenuItem>
          )}
          {!done && mayUpdate && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Move to</DropdownMenuLabel>
              <DropdownMenuItem onSelect={() => onReschedule(task, quick.today)}>
                Today
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onReschedule(task, quick.tomorrow)}>
                Tomorrow
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onReschedule(task, quick.nextWeek)}>
                Next week
              </DropdownMenuItem>
              {task.dueDate && (
                <DropdownMenuItem onSelect={() => onReschedule(task, null)}>
                  No due date
                </DropdownMenuItem>
              )}
            </>
          )}
          {mayDelete && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem destructive onSelect={() => onDelete(task)}>
                <Trash2 aria-hidden />
                Delete
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

function TaskList({
  tasks,
  rowProps,
}: {
  tasks: TaskDTO[];
  rowProps: Omit<Parameters<typeof TaskRow>[0], 'task'>;
}) {
  const { shown, ...more } = useBatches(tasks);
  return (
    <>
      <ul className="glass divide-y divide-border rounded-panel">
        {shown.map((task) => (
          <TaskRow key={task.id} task={task} {...rowProps} />
        ))}
      </ul>
      <LoadMore sentinel={more.sentinel} remaining={more.remaining} onLoad={more.loadMore} />
    </>
  );
}

export function TasksPage() {
  const today = todayLocal();
  const qc = useQueryClient();
  const refresh = useRefreshTasks();
  const categories = useCategories();
  const open = useQuery({
    queryKey: queryKeys.tasks('open'),
    queryFn: () => tasksApi.list('open'),
  });
  const [showCompleted, setShowCompleted] = useState(false);
  const completed = useQuery({
    queryKey: queryKeys.tasks('completed'),
    queryFn: () => tasksApi.list('completed', 1, 20),
    enabled: showCompleted,
  });
  const [quickTitle, setQuickTitle] = useState('');
  const [quickDue, setQuickDue] = useState<'none' | 'today' | 'tomorrow'>('today');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<'' | TaskPriority>('');
  const [dialog, setDialog] = useState<{ task: TaskDTO | null } | null>(null);
  const [confirming, setConfirming] = useState<TaskDTO | null>(null);
  useNewFromLink(() => setDialog({ task: null }));
  useNewFromLink(
    (id) => {
      tasksApi
        .get(id)
        .then(({ task }) => setDialog({ task }))
        .catch((error) =>
          toast.error("That task couldn't be opened", { description: errorMessage(error) }),
        );
    },
    { param: 'open' },
  );
  const [addedBy, setAddedBy] = useState('');
  const { can, isPartner, shared, ownerName } = useAccess();
  const people = useWorkspacePeople();
  const navigate = useNavigate();

  useEffect(() => {
    document.title = 'Tasks · SOLO LIVING SCHEDULE';
  }, []);

  /** Optimistically updates a task in the open/completed lists. */
  const patchLocal = (id: string, change: (t: TaskDTO) => TaskDTO | null) => {
    for (const status of ['open', 'completed'] as const) {
      qc.setQueryData<Paginated<TaskDTO>>(
        queryKeys.tasks(status),
        (data) =>
          data && {
            ...data,
            items: data.items.flatMap((t) =>
              t.id === id ? ([change(t)].filter(Boolean) as TaskDTO[]) : [t],
            ),
          },
      );
    }
  };

  const toggle = async (task: TaskDTO, done: boolean) => {
    patchLocal(task.id, (t) => ({
      ...t,
      completedAt: done ? new Date().toISOString() : null,
      overdue: done ? false : t.overdue,
    }));
    try {
      const { next } = await tasksApi.setCompleted(task.id, done, task.title);
      if (done) {
        toast.success('Done', {
          description: next?.dueDate
            ? `${task.title}. Next one: ${dueLabel(next)?.toLowerCase() ?? next.dueDate}`
            : task.title,
        });
      }
    } catch (error) {
      if (reportQueued(error)) return;
      toast.error("That task wasn't updated", { description: errorMessage(error) });
    } finally {
      refresh();
    }
  };

  const reschedule = async (task: TaskDTO, date: string | null) => {
    try {
      await tasksApi.update(task.id, { dueDate: date });
      toast.success(date ? 'Rescheduled' : 'Due date removed');
    } catch (error) {
      toast.error("That task wasn't moved", { description: errorMessage(error) });
    } finally {
      refresh();
    }
  };

  const remove = async (task: TaskDTO) => {
    patchLocal(task.id, () => null);
    try {
      await tasksApi.remove(task.id);
      toast.success('Task deleted', { description: task.title });
    } catch (error) {
      toast.error("That task wasn't deleted", { description: errorMessage(error) });
    } finally {
      refresh();
    }
  };

  const quickAdd = async (e: FormEvent) => {
    e.preventDefault();
    const title = quickTitle.trim();
    if (!title) return;
    const dueDate =
      quickDue === 'today' ? today : quickDue === 'tomorrow' ? quickDates(today, 1).tomorrow : null;
    setQuickTitle('');
    try {
      await tasksApi.create({ title, dueDate, priority: 'MEDIUM' });
      toast.success('Task added');
    } catch (error) {
      if (reportQueued(error)) return;
      setQuickTitle(title);
      toast.error("That task wasn't added", { description: errorMessage(error) });
    } finally {
      refresh();
    }
  };

  const filtered = (open.data?.items ?? []).filter(
    (t) =>
      !t.completedAt &&
      (!categoryFilter || t.category?.id === categoryFilter) &&
      (!priorityFilter || t.priority === priorityFilter) &&
      (!addedBy || t.createdBy?.id === addedBy),
  );
  const groups = new Map<TaskGroup, TaskDTO[]>();
  for (const task of filtered) {
    const g = groupOf(task, today);
    groups.set(g, [...(groups.get(g) ?? []), task]);
  }
  const overdueCount = groups.get('overdue')?.length ?? 0;
  const rowProps = {
    today,
    onToggle: toggle,
    onEdit: (task: TaskDTO) => setDialog({ task }),
    onReschedule: reschedule,
    // A partner always confirms a delete; the owner's menu deletes at once, as before.
    onDelete: (task: TaskDTO) => (isPartner ? setConfirming(task) : void remove(task)),
    onDiscuss: (task: TaskDTO) => navigate(`/notes?thread=TASK:${task.id}`),
  };

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <PageTitle>Tasks</PageTitle>
          <p className="mt-3 text-muted-foreground">
            {open.data
              ? `${filtered.length} open${overdueCount ? `, ${overdueCount} overdue` : ''}`
              : 'Loading your tasks'}
          </p>
        </div>
        {can('tasks.assign') && (
          <Button onClick={() => setDialog({ task: null })}>
            <Plus aria-hidden />
            New task
          </Button>
        )}
      </header>

      {can('tasks.assign') && (
        <form onSubmit={quickAdd} className="glass flex flex-wrap gap-2 rounded-panel p-3">
          <Input
            aria-label="New task"
            placeholder="Add a task and press Enter"
            value={quickTitle}
            onChange={(e) => setQuickTitle(e.target.value)}
            className="min-w-48 flex-1"
          />
          <Select
            aria-label="Due"
            value={quickDue}
            onChange={(e) => setQuickDue(e.target.value as typeof quickDue)}
            className="w-36"
          >
            <option value="today">Due today</option>
            <option value="tomorrow">Due tomorrow</option>
            <option value="none">No due date</option>
          </Select>
          <Button type="submit" disabled={!quickTitle.trim()}>
            Add
          </Button>
        </form>
      )}

      <QueuedTasks />

      <div className="flex flex-wrap items-center gap-2">
        <Select
          aria-label="Filter by category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="w-44"
        >
          <option value="">All categories</option>
          {categories.data?.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
        <Select
          aria-label="Filter by priority"
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value as '' | TaskPriority)}
          className="w-40"
        >
          <option value="">All priorities</option>
          {TASK_PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {PRIORITY_LABELS[p]}
            </option>
          ))}
        </Select>
        {shared && (
          <Select
            aria-label="Filter by who added it"
            value={addedBy}
            onChange={(e) => setAddedBy(e.target.value)}
            className="w-48"
          >
            <option value="">Added by anyone</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                Added by {p.name}
              </option>
            ))}
          </Select>
        )}
      </div>

      {open.isPending ? (
        <Skeleton className="h-48" />
      ) : filtered.length === 0 ? (
        <EmptyState
          Icon={ListChecks}
          title={categoryFilter || priorityFilter || addedBy ? 'No tasks match' : 'All clear'}
        >
          {categoryFilter || priorityFilter || addedBy
            ? 'No open tasks match these filters.'
            : 'Nothing to do. Add a task above.'}
        </EmptyState>
      ) : (
        GROUP_ORDER.filter((g) => groups.has(g)).map((g) => (
          <section key={g} aria-labelledby={`group-${g}`}>
            <h2
              id={`group-${g}`}
              className={cn(
                'mb-2 text-sm font-medium',
                g === 'overdue' ? 'text-destructive' : 'text-muted-foreground',
              )}
            >
              {GROUP_LABELS[g]} <span className="tabular">({groups.get(g)!.length})</span>
            </h2>
            <TaskList tasks={groups.get(g)!} rowProps={rowProps} />
          </section>
        ))
      )}

      <section aria-labelledby="completed-heading">
        <button
          id="completed-heading"
          type="button"
          aria-expanded={showCompleted}
          onClick={() => setShowCompleted((s) => !s)}
          className="text-sm text-muted-foreground hover:text-foreground"
        >
          {showCompleted ? 'Hide completed' : 'Show completed'}
        </button>
        {showCompleted && (
          <div className="mt-2">
            {completed.isPending ? (
              <Skeleton className="h-24" />
            ) : (completed.data?.items.length ?? 0) === 0 ? (
              <p className="text-sm text-muted-foreground">No completed tasks yet.</p>
            ) : (
              <ul className="glass divide-y divide-border rounded-panel">
                {completed.data!.items.map((task) => (
                  <TaskRow key={task.id} task={task} {...rowProps} />
                ))}
              </ul>
            )}
            {(completed.data?.total ?? 0) > 20 && (
              <p className="mt-2 text-xs text-muted-foreground">
                Showing the 20 most recent of {completed.data!.total}.
              </p>
            )}
          </div>
        )}
      </section>

      <TaskDialog
        task={dialog?.task ?? null}
        open={dialog !== null}
        onClose={() => setDialog(null)}
        onSaved={refresh}
      />
      <Dialog open={confirming !== null} onOpenChange={(o) => !o && setConfirming(null)}>
        {confirming && (
          <DialogContent title={`Delete “${confirming.title}”?`} size="sm">
            <DialogBody>
              <p className="text-sm text-muted-foreground">
                It’s removed from {ownerName}’s tasks for both of you. {ownerName} is notified.
              </p>
            </DialogBody>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setConfirming(null)}>
                Keep task
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  void remove(confirming);
                  setConfirming(null);
                }}
              >
                Delete task
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
