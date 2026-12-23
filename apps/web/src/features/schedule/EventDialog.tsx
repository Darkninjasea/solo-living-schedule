import { useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2, TriangleAlert, X } from 'lucide-react';
import {
  REMINDER_OPTIONS,
  addDays,
  describeReminder,
  diffDays,
  parseLocalTime,
  weekdayOf,
  type ScheduleDTO,
  PRIORITY_LABELS,
  TASK_PRIORITIES,
  type TaskPriority,
} from '@sls/shared';
import { scheduleInputSchema } from '@sls/validation';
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
  SegmentedControl,
  Select,
  Spinner,
  Switch,
  Textarea,
  ToggleChips,
  toast,
} from '@sls/ui';
import { useFormErrors } from '../../hooks/useFormErrors';
import { useAccess } from '../../hooks/useAccess';
import { VisibilityField } from '../partner/sharing';
import { useSharing } from '../partner/useSharing';
import { useWorkspacePeople } from '../partner/usePeople';
import { ApiError, errorMessage } from '../../services/api';
import { schedulesApi } from '../../services/endpoints';
import { useCategories, useRefreshSchedule } from './useSchedule';
import { ConflictCancelled, useConflictGuard } from './useConflictGuard';

type Repeat = 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly';
type Ends = 'never' | 'until' | 'count';

interface StepRow {
  key: string;
  id?: string;
  title: string;
  durationMinutes: string;
}

interface FormState {
  kind: 'EVENT' | 'ROUTINE';
  routinePeriod: 'MORNING' | 'EVENING';
  title: string;
  categoryId: string;
  allDay: boolean;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  repeat: Repeat;
  interval: number;
  weekdays: number[];
  ends: Ends;
  until: string;
  count: number;
  reminder: string;
  location: string;
  description: string;
  steps: StepRow[];
  priority: TaskPriority;
  /** '' = the owner */
  assigneeId: string;
  /** '' = the server's default */
  visibility: '' | 'PRIVATE' | 'SHARED';
}

export interface EventDialogDefaults {
  kind?: 'EVENT' | 'ROUTINE';
  routinePeriod?: 'MORNING' | 'EVENING';
  date: string;
  time?: string;
  /** V2: e.g. "Plan something" in a free-together slot starts shared */
  visibility?: 'PRIVATE' | 'SHARED';
  /** Length in minutes (default one hour) */
  durationMinutes?: number;
}

const WEEKDAY_OPTIONS = [1, 2, 3, 4, 5, 6, 0].map((d) => ({
  value: String(d),
  label: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d]!,
  ariaLabel: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d],
}));

let stepKey = 0;
const newKey = () => `step-${++stepKey}`;

function addMinutes(time: string, minutes: number): { time: string; dayCarry: number } {
  const { hour, minute } = parseLocalTime(time);
  const total = hour * 60 + minute + minutes;
  const dayCarry = Math.floor(total / 1440);
  const m = ((total % 1440) + 1440) % 1440;
  return {
    time: `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`,
    dayCarry,
  };
}

function minutesBetween(a: string, b: string): number {
  const x = parseLocalTime(a);
  const y = parseLocalTime(b);
  return y.hour * 60 + y.minute - (x.hour * 60 + x.minute);
}

function defaultsToForm(d: EventDialogDefaults): FormState {
  const kind = d.kind ?? 'EVENT';
  const period = d.routinePeriod ?? 'MORNING';
  const start =
    d.time ?? (kind === 'ROUTINE' ? (period === 'MORNING' ? '06:00' : '21:00') : '09:00');
  const end = addMinutes(start, kind === 'ROUTINE' ? 30 : (d.durationMinutes ?? 60));
  return {
    kind,
    routinePeriod: period,
    title: kind === 'ROUTINE' ? (period === 'MORNING' ? 'Morning routine' : 'Evening routine') : '',
    categoryId: '',
    allDay: false,
    startDate: d.date,
    startTime: start,
    endDate: addDays(d.date, end.dayCarry),
    endTime: end.time,
    repeat: kind === 'ROUTINE' ? 'daily' : 'none',
    interval: 1,
    weekdays: [weekdayOf(d.date)],
    ends: 'never',
    until: addDays(d.date, 30),
    count: 10,
    reminder: kind === 'ROUTINE' ? '0' : '',
    priority: 'MEDIUM',
    assigneeId: '',
    visibility: d.visibility ?? '',
    location: '',
    description: '',
    steps: kind === 'ROUTINE' ? [{ key: newKey(), title: '', durationMinutes: '' }] : [],
  };
}

function scheduleToForm(s: ScheduleDTO): FormState {
  const r = s.recurrence;
  let repeat: Repeat = 'none';
  if (r?.frequency === 'DAILY') repeat = 'daily';
  if (r?.frequency === 'MONTHLY') repeat = 'monthly';
  if (r?.frequency === 'WEEKLY') {
    const isWeekdays =
      r.interval === 1 &&
      r.weekdays.length === 5 &&
      [1, 2, 3, 4, 5].every((d) => r.weekdays.includes(d));
    repeat = isWeekdays ? 'weekdays' : 'weekly';
  }
  return {
    kind: s.kind,
    routinePeriod: s.routinePeriod ?? 'MORNING',
    title: s.title,
    categoryId: s.category?.id ?? '',
    allDay: s.allDay,
    startDate: s.startDate,
    startTime: s.allDay ? '09:00' : s.startTime,
    endDate: s.endDate,
    endTime: s.allDay ? '10:00' : s.endTime,
    repeat,
    interval: r?.interval ?? 1,
    weekdays: r?.weekdays.length ? r.weekdays : [weekdayOf(s.startDate)],
    ends: r?.until ? 'until' : r?.count ? 'count' : 'never',
    until: r?.until ?? addDays(s.startDate, 30),
    count: r?.count ?? 10,
    reminder: s.reminderMinutes === null ? '' : String(s.reminderMinutes),
    priority: s.priority,
    assigneeId: s.assignee?.id ?? '',
    visibility: s.visibility,
    location: s.location ?? '',
    description: s.description ?? '',
    steps: s.steps.map((step) => ({
      key: newKey(),
      id: step.id,
      title: step.title,
      durationMinutes: step.durationMinutes ? String(step.durationMinutes) : '',
    })),
  };
}

/** The same event on another date: one-time, with its own steps, so nothing links back. */
function copyToForm(s: ScheduleDTO, date: string): FormState {
  const form = scheduleToForm(s);
  return {
    ...form,
    startDate: date,
    endDate: addDays(date, Math.max(0, diffDays(form.startDate, form.endDate))),
    repeat: 'none',
    weekdays: [weekdayOf(date)],
    until: addDays(date, 30),
    steps: form.steps.map(({ key, title, durationMinutes }) => ({ key, title, durationMinutes })),
  };
}

function toPayload(f: FormState) {
  const recurrence =
    f.repeat === 'none'
      ? null
      : {
          frequency: f.repeat === 'daily' ? 'DAILY' : f.repeat === 'monthly' ? 'MONTHLY' : 'WEEKLY',
          interval: f.repeat === 'weekdays' ? 1 : f.interval,
          weekdays:
            f.repeat === 'weekdays' ? [1, 2, 3, 4, 5] : f.repeat === 'weekly' ? f.weekdays : null,
          until: f.ends === 'until' ? f.until : null,
          count: f.ends === 'count' ? f.count : null,
        };
  const isRoutine = f.kind === 'ROUTINE';
  return {
    kind: f.kind,
    routinePeriod: isRoutine ? f.routinePeriod : null,
    title: f.title,
    description: f.description,
    location: f.location,
    categoryId: f.categoryId || null,
    allDay: isRoutine ? false : f.allDay,
    startDate: f.startDate,
    startTime: f.allDay && !isRoutine ? null : f.startTime,
    endDate: f.endDate,
    endTime: f.allDay && !isRoutine ? null : f.endTime,
    recurrence,
    reminderMinutes: f.reminder === '' ? null : Number(f.reminder),
    priority: f.priority,
    assigneeId: f.assigneeId || null,
    ...(f.visibility ? { visibility: f.visibility } : {}),
    ...(isRoutine
      ? {
          steps: f.steps
            .filter((s) => s.title.trim())
            .map((s) => ({
              ...(s.id ? { id: s.id } : {}),
              title: s.title,
              durationMinutes: s.durationMinutes ? Number(s.durationMinutes) : null,
            })),
        }
      : {}),
  };
}

export type EventDialogState =
  | {
      mode: 'create';
      defaults: EventDialogDefaults;
      /** Start from a copy of this one, on the default date, once. */
      copyOf?: ScheduleDTO;
    }
  | { mode: 'edit'; schedule: ScheduleDTO };

export function EventDialog({
  state,
  onClose,
}: {
  state: EventDialogState | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={state !== null} onOpenChange={(open) => !open && onClose()}>
      {state && (
        <EventDialogBody
          key={state.mode === 'edit' ? state.schedule.id : 'new'}
          state={state}
          onClose={onClose}
        />
      )}
    </Dialog>
  );
}

function EventDialogBody({ state, onClose }: { state: EventDialogState; onClose: () => void }) {
  const categories = useCategories();
  const refresh = useRefreshSchedule();
  const { can } = useAccess();
  const people = useWorkspacePeople();
  const sharing = useSharing();
  const { guard, conflictDialog } = useConflictGuard();
  const { errors, validate, fromServer } = useFormErrors();
  const [form, setForm] = useState<FormState>(() =>
    state.mode === 'edit'
      ? scheduleToForm(state.schedule)
      : state.copyOf
        ? copyToForm(state.copyOf, state.defaults.date)
        : defaultsToForm(state.defaults),
  );
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const isRoutine = form.kind === 'ROUTINE';
  const editing = state.mode === 'edit';
  const wasRecurring = editing && state.schedule.recurrence !== null;
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  // Keep the duration when the start moves.
  const setStartDate = (startDate: string) =>
    setForm((f) => ({
      ...f,
      startDate,
      endDate: addDays(startDate, Math.max(0, diffDays(f.startDate, f.endDate))),
    }));
  const setStartTime = (startTime: string) =>
    setForm((f) => {
      if (!startTime) return { ...f, startTime };
      const duration =
        f.endDate === f.startDate ? Math.max(15, minutesBetween(f.startTime, f.endTime)) : null;
      if (duration === null) return { ...f, startTime };
      const end = addMinutes(startTime, duration);
      return { ...f, startTime, endTime: end.time, endDate: addDays(f.startDate, end.dayCarry) };
    });

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const payload = toPayload(form);
    const parsed = validate(scheduleInputSchema, payload);
    if (!parsed) return;
    setSaving(true);
    try {
      await guard(
        (confirmConflicts, slot) => {
          // A free time picked in the overlap dialog replaces the times on the form.
          const timed = slot
            ? {
                ...parsed,
                startDate: slot.startDate,
                startTime: slot.startTime,
                endDate: slot.endDate,
                endTime: slot.endTime,
              }
            : parsed;
          return state.mode === 'create'
            ? schedulesApi.create({ ...timed, confirmConflicts })
            : schedulesApi.update(state.schedule.id, { ...timed, confirmConflicts });
        },
        { retime: !parsed.allDay },
      );
      toast.success(
        state.mode === 'create' ? (isRoutine ? 'Routine added' : 'Event added') : 'Changes saved',
      );
      refresh();
      onClose();
    } catch (error) {
      if (error instanceof ConflictCancelled) return;
      if (error instanceof ApiError && error.code === 'DUPLICATE_SCHEDULE')
        setFormError(error.message);
      else if (!fromServer(error)) setFormError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const onDelete = async () => {
    if (state.mode !== 'edit') return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setSaving(true);
    try {
      await schedulesApi.remove(state.schedule.id);
      toast.success(
        isRoutine ? 'Routine deleted' : wasRecurring ? 'Series deleted' : 'Event deleted',
      );
      refresh();
      onClose();
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const title = editing
    ? isRoutine
      ? 'Edit routine'
      : wasRecurring
        ? 'Edit every event in the series'
        : 'Edit event'
    : isRoutine
      ? 'New routine'
      : 'New event';

  return (
    <>
      <DialogContent size="lg" title={title}>
        <form noValidate onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
          <DialogBody className="flex flex-col gap-5">
            {formError && (
              <Alert variant="destructive">
                <TriangleAlert aria-hidden />
                <span>{formError}</span>
              </Alert>
            )}
            {editing && wasRecurring && (
              <p className="text-sm text-muted-foreground">
                Changing the time or how it repeats resets any single days you moved or deleted.
              </p>
            )}

            {!editing && (
              <SegmentedControl
                label="Type"
                value={form.kind}
                onValueChange={(kind) =>
                  setForm((f) => ({
                    ...defaultsToForm({ kind, date: f.startDate, routinePeriod: f.routinePeriod }),
                    title:
                      f.title && kind === f.kind
                        ? f.title
                        : defaultsToForm({ kind, date: f.startDate }).title,
                  }))
                }
                options={[
                  { value: 'EVENT', label: 'Event' },
                  { value: 'ROUTINE', label: 'Routine' },
                ]}
              />
            )}

            <Field
              id="event-title"
              label={isRoutine ? 'Routine name' : 'Title'}
              value={form.title}
              onChange={(e) => set('title', e.target.value)}
              error={errors.title}
              autoFocus
            />

            {isRoutine && (
              <div className="flex flex-col gap-2">
                <Label id="period-label">Part of the day</Label>
                <SegmentedControl
                  label="Part of the day"
                  value={form.routinePeriod}
                  onValueChange={(p) => set('routinePeriod', p)}
                  options={[
                    { value: 'MORNING', label: 'Morning' },
                    { value: 'EVENING', label: 'Evening' },
                  ]}
                />
              </div>
            )}

            {!isRoutine && (
              <label className="flex items-center gap-3 text-sm font-medium">
                <Switch checked={form.allDay} onCheckedChange={(v) => set('allDay', v)} />
                All day
              </label>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                id="start-date"
                label="Starts"
                type="date"
                value={form.startDate}
                onChange={(e) => setStartDate(e.target.value)}
                error={errors.startDate}
              />
              {!form.allDay || isRoutine ? (
                <Field
                  id="start-time"
                  label="Start time"
                  type="time"
                  step={300}
                  value={form.startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  error={errors.startTime}
                />
              ) : (
                <div />
              )}
              <Field
                id="end-date"
                label="Ends"
                type="date"
                value={form.endDate}
                onChange={(e) => set('endDate', e.target.value)}
                error={errors.endDate}
              />
              {!form.allDay || isRoutine ? (
                <Field
                  id="end-time"
                  label="End time"
                  type="time"
                  step={300}
                  value={form.endTime}
                  onChange={(e) => set('endTime', e.target.value)}
                  error={errors.endTime}
                />
              ) : (
                <div />
              )}
            </div>

            <fieldset className="flex flex-col gap-3">
              <legend className="mb-2 text-sm font-medium">Repeat</legend>
              <Select
                aria-label="Repeat"
                value={form.repeat}
                onChange={(e) => set('repeat', e.target.value as Repeat)}
              >
                {!isRoutine && <option value="none">Does not repeat</option>}
                <option value="daily">Daily</option>
                <option value="weekdays">Every weekday (Mon–Fri)</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
              </Select>
              {errors.recurrence && <p className="text-sm text-destructive">{errors.recurrence}</p>}

              {(form.repeat === 'daily' ||
                form.repeat === 'weekly' ||
                form.repeat === 'monthly') && (
                <div className="flex items-center gap-2 text-sm">
                  <label htmlFor="interval">Every</label>
                  <Input
                    id="interval"
                    type="number"
                    min={1}
                    max={99}
                    className="w-20"
                    value={form.interval}
                    onChange={(e) => set('interval', Math.max(1, Number(e.target.value) || 1))}
                  />
                  <span className="text-muted-foreground">
                    {form.repeat === 'daily'
                      ? 'day(s)'
                      : form.repeat === 'weekly'
                        ? 'week(s)'
                        : 'month(s)'}
                  </span>
                </div>
              )}

              {form.repeat === 'weekly' && (
                <ToggleChips
                  label="Repeat on"
                  values={form.weekdays.map(String)}
                  onValuesChange={(v) => set('weekdays', v.map(Number))}
                  options={WEEKDAY_OPTIONS}
                />
              )}

              {form.repeat !== 'none' && (
                <div className="grid gap-3 sm:grid-cols-[12rem_1fr] sm:items-end">
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="ends">Stop repeating</Label>
                    <Select
                      id="ends"
                      value={form.ends}
                      onChange={(e) => set('ends', e.target.value as Ends)}
                    >
                      <option value="never">Never</option>
                      <option value="until">On a date</option>
                      <option value="count">After a number of times</option>
                    </Select>
                  </div>
                  {form.ends === 'until' && (
                    <Input
                      aria-label="Last date"
                      type="date"
                      value={form.until}
                      onChange={(e) => set('until', e.target.value)}
                    />
                  )}
                  {form.ends === 'count' && (
                    <Input
                      aria-label="Number of times"
                      type="number"
                      min={1}
                      max={999}
                      value={form.count}
                      onChange={(e) => set('count', Math.max(1, Number(e.target.value) || 1))}
                    />
                  )}
                </div>
              )}
              {(errors['recurrence.until'] ||
                errors['recurrence.count'] ||
                errors['recurrence.weekdays']) && (
                <p className="text-sm text-destructive">
                  {errors['recurrence.until'] ??
                    errors['recurrence.count'] ??
                    errors['recurrence.weekdays']}
                </p>
              )}
            </fieldset>

            {isRoutine && (
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-2 text-sm font-medium">Steps</legend>
                <ol className="flex flex-col gap-2">
                  {form.steps.map((step, index) => (
                    <li key={step.key} className="flex items-center gap-2">
                      <span
                        aria-hidden
                        className="w-5 text-right text-xs text-muted-foreground tabular"
                      >
                        {index + 1}
                      </span>
                      <Input
                        aria-label={`Step ${index + 1}`}
                        placeholder="e.g. Drink a glass of water"
                        value={step.title}
                        onChange={(e) =>
                          set(
                            'steps',
                            form.steps.map((s) =>
                              s.key === step.key ? { ...s, title: e.target.value } : s,
                            ),
                          )
                        }
                      />
                      <Input
                        aria-label={`Minutes for step ${index + 1}`}
                        placeholder="min"
                        type="number"
                        min={1}
                        className="w-20"
                        value={step.durationMinutes}
                        onChange={(e) =>
                          set(
                            'steps',
                            form.steps.map((s) =>
                              s.key === step.key ? { ...s, durationMinutes: e.target.value } : s,
                            ),
                          )
                        }
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Move step ${index + 1} up`}
                        disabled={index === 0}
                        onClick={() => {
                          const steps = [...form.steps];
                          [steps[index - 1], steps[index]] = [steps[index]!, steps[index - 1]!];
                          set('steps', steps);
                        }}
                      >
                        <ArrowUp aria-hidden />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Move step ${index + 1} down`}
                        disabled={index === form.steps.length - 1}
                        onClick={() => {
                          const steps = [...form.steps];
                          [steps[index + 1], steps[index]] = [steps[index]!, steps[index + 1]!];
                          set('steps', steps);
                        }}
                      >
                        <ArrowDown aria-hidden />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Remove step ${index + 1}`}
                        onClick={() =>
                          set(
                            'steps',
                            form.steps.filter((s) => s.key !== step.key),
                          )
                        }
                      >
                        <X aria-hidden />
                      </Button>
                    </li>
                  ))}
                </ol>
                {form.steps.length < 20 && (
                  <div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        set('steps', [
                          ...form.steps,
                          { key: newKey(), title: '', durationMinutes: '' },
                        ])
                      }
                    >
                      <Plus aria-hidden />
                      Add step
                    </Button>
                  </div>
                )}
              </fieldset>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <Label htmlFor="category">Category</Label>
                <Select
                  id="category"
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
                <Label htmlFor="reminder">Reminder</Label>
                <Select
                  id="reminder"
                  value={form.reminder}
                  disabled={!can('reminders.manage')}
                  onChange={(e) => set('reminder', e.target.value)}
                >
                  <option value="">No reminder</option>
                  {REMINDER_OPTIONS.map((m) => (
                    <option key={m} value={String(m)}>
                      {describeReminder(m)}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="priority">Priority</Label>
                <Select
                  id="priority"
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
              {people.length > 1 && (
                <div className="flex flex-col gap-2">
                  <Label htmlFor="assignee">For</Label>
                  <Select
                    id="assignee"
                    value={form.assigneeId}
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
            </div>

            <VisibilityField
              id="event-visibility"
              value={form.visibility || sharing.defaultVisibility}
              onChange={(v) => set('visibility', v)}
            />

            {!isRoutine && (
              <Field
                id="location"
                label="Location"
                value={form.location}
                onChange={(e) => set('location', e.target.value)}
                error={errors.location}
              />
            )}
            <div className="flex flex-col gap-2">
              <Label htmlFor="notes">Notes</Label>
              <Textarea
                id="notes"
                value={form.description}
                onChange={(e) => set('description', e.target.value)}
              />
            </div>
          </DialogBody>
          <DialogFooter className="justify-between">
            <div>
              {editing && can('schedule.delete') && (
                <Button type="button" variant="destructive" onClick={onDelete} disabled={saving}>
                  <Trash2 aria-hidden />
                  {confirmDelete
                    ? 'Confirm delete'
                    : isRoutine
                      ? 'Delete routine'
                      : wasRecurring
                        ? 'Delete series'
                        : 'Delete'}
                </Button>
              )}
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <Spinner label="Saving" />}
                {editing ? 'Save changes' : isRoutine ? 'Add routine' : 'Add event'}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
      {conflictDialog}
    </>
  );
}
