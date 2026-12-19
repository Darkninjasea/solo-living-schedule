import { useState, type FormEvent } from 'react';
import { Trash2, TriangleAlert } from 'lucide-react';
import {
  PRIORITY_LABELS,
  TASK_PRIORITIES,
  toLocalDate,
  toLocalTime,
  todayLocal,
  zonedTimeToUtc,
  type RecurrenceDTO,
  type TaskDTO,
  type TaskPriority,
} from '@sls/shared';
import { taskInputSchema } from '@sls/validation';
import {
  Alert,
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  Field,
  Input,
  Label,
  Select,
  Spinner,
  Textarea,
  toast,
} from '@sls/ui';
import { useFormErrors } from '../../hooks/useFormErrors';
import { useAccess } from '../../hooks/useAccess';
import { PeopleLine } from '../partner/people';
import { reportQueued } from '../offline/useOffline';
import { useWorkspacePeople } from '../partner/usePeople';
import { VisibilityField } from '../partner/sharing';
import { useSharing } from '../partner/useSharing';
import { errorMessage } from '../../services/api';
import { tasksApi } from '../../services/endpoints';
import { useCategories } from '../schedule/useSchedule';
import { IS_CLAUDE } from '../../services/platform';
import { RecordComments, RecordHistory, RecordTabs, type RecordView } from './RecordActivity';

type ReminderChoice = 'none' | 'due' | 'hour' | 'morning' | 'custom';

interface FormState {
  title: string;
  notes: string;
  categoryId: string;
  priority: TaskPriority;
  dueDate: string;
  dueTime: string;
  reminder: ReminderChoice;
  customReminder: string;
  /** '' = the owner */
  assigneeId: string;
  /** '' = the server's default */
  visibility: '' | 'PRIVATE' | 'SHARED';
  repeat: RepeatChoice;
}

/** V2 repeating tasks: the common rules, plus whatever custom rule a task already has. */
type RepeatChoice = 'none' | 'daily' | 'weekdays' | 'weekly' | 'biweekly' | 'monthly' | 'custom';

function repeatOf(r: RecurrenceDTO | null): RepeatChoice {
  if (!r) return 'none';
  const days = [...r.weekdays].sort().join(',');
  if (r.until || r.count) return 'custom';
  if (r.frequency === 'DAILY' && r.interval === 1) return 'daily';
  if (r.frequency === 'WEEKLY' && r.interval === 1 && days === '1,2,3,4,5') return 'weekdays';
  if (r.frequency === 'WEEKLY' && r.weekdays.length <= 1) {
    if (r.interval === 1) return 'weekly';
    if (r.interval === 2) return 'biweekly';
  }
  if (r.frequency === 'MONTHLY' && r.interval === 1) return 'monthly';
  return 'custom';
}

function ruleFor(choice: RepeatChoice): RecurrenceDTO | null {
  const base = { weekdays: [] as number[], until: null, count: null };
  switch (choice) {
    case 'daily':
      return { ...base, frequency: 'DAILY', interval: 1 };
    case 'weekdays':
      return { ...base, frequency: 'WEEKLY', interval: 1, weekdays: [1, 2, 3, 4, 5] };
    case 'weekly':
      return { ...base, frequency: 'WEEKLY', interval: 1 };
    case 'biweekly':
      return { ...base, frequency: 'WEEKLY', interval: 2 };
    case 'monthly':
      return { ...base, frequency: 'MONTHLY', interval: 1 };
    default:
      return null;
  }
}

function fromTask(task: TaskDTO | null): FormState {
  if (!task) {
    return {
      title: '',
      notes: '',
      categoryId: '',
      priority: 'MEDIUM',
      dueDate: '',
      dueTime: '',
      reminder: 'none',
      customReminder: '',
      assigneeId: '',
      visibility: '',
      repeat: 'none',
    };
  }
  const remind = task.remindAt ? new Date(task.remindAt) : null;
  return {
    title: task.title,
    notes: task.notes ?? '',
    categoryId: task.category?.id ?? '',
    priority: task.priority,
    dueDate: task.dueDate ?? '',
    dueTime: task.dueTime ?? '',
    reminder: remind ? 'custom' : 'none',
    customReminder: remind ? `${toLocalDate(remind)}T${toLocalTime(remind)}` : '',
    assigneeId: task.assignee?.id ?? '',
    visibility: task.visibility,
    repeat: repeatOf(task.recurrence),
  };
}

/** Converts the reminder choice into an instant (Manila time). */
function remindAtFor(f: FormState): string | null {
  switch (f.reminder) {
    case 'none':
      return null;
    case 'due':
      return f.dueDate ? zonedTimeToUtc(f.dueDate, f.dueTime || '09:00').toISOString() : null;
    case 'hour':
      return f.dueDate && f.dueTime
        ? new Date(zonedTimeToUtc(f.dueDate, f.dueTime).getTime() - 3_600_000).toISOString()
        : null;
    case 'morning':
      return f.dueDate ? zonedTimeToUtc(f.dueDate, '08:00').toISOString() : null;
    case 'custom': {
      const [date, time] = f.customReminder.split('T');
      return date && time ? zonedTimeToUtc(date, time.slice(0, 5)).toISOString() : null;
    }
  }
}

export function TaskDialog({
  task,
  open,
  onClose,
  onSaved,
}: {
  task: TaskDTO | null;
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      {open && <Body key={task?.id ?? 'new'} task={task} onClose={onClose} onSaved={onSaved} />}
    </Dialog>
  );
}

function Body({
  task,
  onClose,
  onSaved,
}: {
  task: TaskDTO | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const categories = useCategories();
  const { can, isPartner, userId, shared } = useAccess();
  const people = useWorkspacePeople();
  const sharing = useSharing();
  const mayDelete = can('tasks.assign') && (!isPartner || task?.createdBy?.id === userId);
  const { errors, validate, fromServer } = useFormErrors();
  const [form, setForm] = useState<FormState>(() => fromTask(task));
  const [initialRepeat] = useState<RepeatChoice>(() => repeatOf(task?.recurrence ?? null));
  const [view, setView] = useState<RecordView>('details');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const payload = {
      title: form.title,
      notes: form.notes,
      categoryId: form.categoryId || null,
      priority: form.priority,
      dueDate: form.dueDate || null,
      dueTime: form.dueDate && form.dueTime ? form.dueTime : null,
      remindAt: remindAtFor(form),
      assigneeId: form.assigneeId || null,
      ...(form.visibility ? { visibility: form.visibility } : {}),
      // Only when it changed: saving the same rule again would restart its count.
      ...(form.repeat !== initialRepeat && form.repeat !== 'custom'
        ? { recurrence: ruleFor(form.repeat) }
        : {}),
    };
    const parsed = validate(taskInputSchema, payload);
    if (!parsed) return;
    if (form.reminder === 'hour' && !form.dueTime) {
      setError('Add a due time to be reminded an hour before.');
      return;
    }
    setSaving(true);
    try {
      if (task) await tasksApi.update(task.id, parsed);
      else await tasksApi.create(parsed);
      toast.success(task ? 'Task saved' : 'Task added');
      onSaved();
      onClose();
    } catch (err) {
      if (reportQueued(err)) {
        onSaved();
        onClose();
        return;
      }
      if (!fromServer(err)) setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const onDelete = async () => {
    if (!task) return;
    if (!confirmDelete) return setConfirmDelete(true);
    setSaving(true);
    try {
      await tasksApi.remove(task.id);
      toast.success('Task deleted');
      onSaved();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  };

  return (
    <DialogContent title={task ? 'Edit task' : 'New task'}>
      {task && !IS_CLAUDE && (
        <div className="px-6 pt-4">
          <RecordTabs value={view} onChange={setView} />
        </div>
      )}
      {task && view !== 'details' ? (
        <>
          <DialogBody>
            {view === 'comments' ? (
              <RecordComments threadType="TASK" threadId={task.id} />
            ) : (
              <RecordHistory kind="task" id={task.id} />
            )}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Close
            </Button>
          </DialogFooter>
        </>
      ) : (
        <form noValidate onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
          <DialogBody className="flex flex-col gap-5">
            {error && (
              <Alert variant="destructive">
                <TriangleAlert aria-hidden />
                <span>{error}</span>
              </Alert>
            )}
            <Field
              id="task-title"
              label="Task"
              value={form.title}
              onChange={(e) => set('title', e.target.value)}
              error={errors.title}
              autoFocus
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <Label htmlFor="task-category">Category</Label>
                <Select
                  id="task-category"
                  value={form.categoryId}
                  onChange={(e) => set('categoryId', e.target.value)}
                >
                  <option value="">None</option>
                  {categories.data?.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="task-priority">Priority</Label>
                <Select
                  id="task-priority"
                  value={form.priority}
                  onChange={(e) => set('priority', e.target.value as TaskPriority)}
                >
                  {TASK_PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {PRIORITY_LABELS[p]}
                    </option>
                  ))}
                </Select>
              </div>
              <Field
                id="task-due-date"
                label="Due date"
                type="date"
                min={undefined}
                value={form.dueDate}
                onChange={(e) => set('dueDate', e.target.value)}
                error={errors.dueDate}
                hint={form.dueDate ? undefined : 'Optional'}
              />
              <Field
                id="task-due-time"
                label="Due time"
                type="time"
                step={300}
                value={form.dueTime}
                disabled={!form.dueDate}
                onChange={(e) => set('dueTime', e.target.value)}
                error={errors.dueTime}
                hint="Optional"
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <Label htmlFor="task-reminder">Reminder</Label>
                <Select
                  id="task-reminder"
                  value={form.reminder}
                  disabled={!can('reminders.manage')}
                  onChange={(e) => set('reminder', e.target.value as ReminderChoice)}
                >
                  <option value="none">No reminder</option>
                  <option value="due" disabled={!form.dueDate}>
                    {form.dueTime ? 'At the due time' : 'On the due date (9:00 AM)'}
                  </option>
                  <option value="hour" disabled={!form.dueTime}>
                    1 hour before
                  </option>
                  <option value="morning" disabled={!form.dueDate}>
                    Morning of the due date (8:00 AM)
                  </option>
                  <option value="custom">Pick a date and time</option>
                </Select>
              </div>
              {form.reminder === 'custom' && (
                <div className="flex flex-col gap-2">
                  <Label htmlFor="task-remind-at">Remind me at</Label>
                  <Input
                    id="task-remind-at"
                    type="datetime-local"
                    value={form.customReminder}
                    min={`${todayLocal()}T00:00`}
                    onChange={(e) => set('customReminder', e.target.value)}
                  />
                </div>
              )}
            </div>
            {!IS_CLAUDE && (
              <div className="flex flex-col gap-2 sm:max-w-[50%]">
                <Label htmlFor="task-repeat">Repeats</Label>
                <Select
                  id="task-repeat"
                  value={form.repeat}
                  onChange={(e) => set('repeat', e.target.value as RepeatChoice)}
                >
                  <option value="none">Does not repeat</option>
                  <option value="daily">Every day</option>
                  <option value="weekdays">Every weekday (Mon–Fri)</option>
                  <option value="weekly">Every week</option>
                  <option value="biweekly">Every 2 weeks</option>
                  <option value="monthly">Every month</option>
                  {initialRepeat === 'custom' && (
                    <option value="custom">{task?.recurrenceText ?? 'Custom'}</option>
                  )}
                </Select>
                {form.repeat !== 'none' && (
                  <p className="text-xs text-muted-foreground">
                    {form.dueDate
                      ? 'When you complete it, the next one appears with the next due date.'
                      : 'Pick a due date: the repeats count from it.'}
                  </p>
                )}
                {errors.recurrence && (
                  <p className="text-sm text-destructive">{errors.recurrence}</p>
                )}
              </div>
            )}
            {people.length > 1 && (
              <div className="flex flex-col gap-2 sm:max-w-[50%]">
                <Label htmlFor="task-assignee">For</Label>
                <Select
                  id="task-assignee"
                  value={form.assigneeId}
                  disabled={!can('tasks.assign')}
                  onChange={(e) => set('assigneeId', e.target.value)}
                >
                  {people.map((p) => (
                    <option key={p.id} value={p.value}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              </div>
            )}
            <VisibilityField
              id="task-visibility"
              value={form.visibility || sharing.defaultVisibility}
              onChange={(v) => set('visibility', v)}
            />
            {task && shared && <PeopleLine item={task} />}
            <div className="flex flex-col gap-2">
              <Label htmlFor="task-notes">Notes</Label>
              <Textarea
                id="task-notes"
                value={form.notes}
                onChange={(e) => set('notes', e.target.value)}
              />
            </div>
          </DialogBody>
          <DialogFooter className="justify-between">
            <div>
              {task && mayDelete && (
                <Button type="button" variant="destructive" onClick={onDelete} disabled={saving}>
                  <Trash2 aria-hidden />
                  {confirmDelete ? 'Confirm delete' : 'Delete'}
                </Button>
              )}
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <Spinner label="Saving" />}
                {task ? 'Save task' : 'Add task'}
              </Button>
            </div>
          </DialogFooter>
        </form>
      )}
    </DialogContent>
  );
}
