import { EmptyState } from '../components/EmptyState';
import { HabitHeat, HabitsToday } from '../features/habits/habit-visuals';
import { ProgressRing } from '../components/ProgressRing';
import { useNewFromLink } from '../hooks/useNewFromLink';
import { useEffect, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Flame,
  Lock,
  Pencil,
  Plus,
  Trash2,
  Trophy,
  Repeat,
} from 'lucide-react';
import {
  HABIT_AREAS,
  HABIT_UNITS,
  addDays,
  formatQuantity,
  isQuantityString,
  parseQuantity,
  shiftMonth,
  todayLocal,
  type DayState,
  type HabitArea,
  type HabitDTO,
  type HabitTarget,
} from '@sls/shared';
import { habitInputSchema, habitPatchSchema } from '@sls/validation';
import {
  Badge,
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
  Skeleton,
  Spinner,
  Textarea,
  ToggleChips,
  cn,
  toast,
} from '@sls/ui';
import { PageHeader, dayLabel, monthLabel } from '../features/finance/finance-ui';
import { useFormErrors } from '../hooks/useFormErrors';
import { errorMessage } from '../services/api';
import { achievementsApi, habitsApi, schedulesApi } from '../services/endpoints';
import { IS_CLAUDE } from '../services/platform';
import { queryKeys } from '../services/query-client';

type DialogState =
  { kind: 'habit'; habit: HabitDTO | null } | { kind: 'calendar'; habit: HabitDTO };

const WEEKDAYS = [
  { value: '1', label: 'Mon', ariaLabel: 'Monday' },
  { value: '2', label: 'Tue', ariaLabel: 'Tuesday' },
  { value: '3', label: 'Wed', ariaLabel: 'Wednesday' },
  { value: '4', label: 'Thu', ariaLabel: 'Thursday' },
  { value: '5', label: 'Fri', ariaLabel: 'Friday' },
  { value: '6', label: 'Sat', ariaLabel: 'Saturday' },
  { value: '0', label: 'Sun', ariaLabel: 'Sunday' },
];

const streakText = (h: HabitDTO) =>
  `${h.streak.current}-${h.streak.unit} streak${h.streak.best > h.streak.current ? `, best ${h.streak.best}` : ''}`;

export function HabitsPage() {
  const qc = useQueryClient();
  const today = todayLocal();
  const [dialog, setDialog] = useState<DialogState | null>(null);
  useNewFromLink(() => setDialog({ kind: 'habit', habit: null }));
  const [showArchived, setShowArchived] = useState(false);
  const habits = useQuery({ queryKey: queryKeys.habits, queryFn: habitsApi.list });

  useEffect(() => {
    document.title = 'Habit Tracker · SOLO LIVING SCHEDULE';
  }, []);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.habitsAll });
    void qc.invalidateQueries({ queryKey: queryKeys.goalsAll });
    void qc.invalidateQueries({ queryKey: queryKeys.dashboard });
  };
  const set = async (h: HabitDTO, status: 'DONE' | 'REST' | null) => {
    try {
      await habitsApi.checkin(h.id, { date: today, status });
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  // V2: measured habits add to today's amount.
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const addAmount = async (h: HabitDTO) => {
    const value = (amounts[h.id] ?? '').trim();
    if (!isQuantityString(value) || parseQuantity(value) <= 0) {
      toast.error('Enter an amount, such as 10 or 2.5');
      return;
    }
    const total = parseQuantity(value) + (h.todayAmount ? parseQuantity(h.todayAmount) : 0);
    try {
      const res = await habitsApi.checkin(h.id, { date: today, amount: formatQuantity(total) });
      setAmounts((a) => ({ ...a, [h.id]: '' }));
      toast.success(
        res.habit.today === 'DONE'
          ? `${h.name}: done for today`
          : `${h.name}: ${res.habit.todayAmount} of ${h.dailyTarget} ${h.unit}`,
      );
      refresh();
      void qc.invalidateQueries({ queryKey: ['achievements'] });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const active = habits.data?.items.filter((h) => !h.archived) ?? [];
  const archived = habits.data?.items.filter((h) => h.archived) ?? [];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Habit Tracker"
        subtitle="Small things done most days. Streaks show how consistent you've been, not how healthy you are."
        actions={
          <Button onClick={() => setDialog({ kind: 'habit', habit: null })}>
            <Plus aria-hidden />
            New habit
          </Button>
        }
      />
      {active.length > 0 && <HabitsToday habits={active} />}
      {habits.isPending && <Skeleton className="h-48" />}
      {habits.isError && <p className="text-sm text-destructive">{errorMessage(habits.error)}</p>}
      {habits.data && active.length === 0 && (
        <EmptyState Icon={Repeat} title="No habits yet">
          Start with one you can do on a busy day, such as a ten-minute walk or a glass of water
          with breakfast.
        </EmptyState>
      )}
      {active.length > 0 && (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-label="Habits">
          {active.map((h) => (
            <li
              key={h.id}
              className={cn(
                'glass-spot tilt flex flex-col gap-3 rounded-panel p-5',
                h.today === 'DONE' && 'border-success/35',
              )}
              aria-label={h.name}
            >
              <div className="flex items-start gap-2">
                <button
                  type="button"
                  className="min-w-0 flex-1 text-left"
                  onClick={() => setDialog({ kind: 'calendar', habit: h })}
                >
                  <span className="block truncate font-display text-base font-semibold hover:underline">
                    {h.name}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {h.areaName}, {h.ruleText.toLowerCase()}
                    {h.dailyTarget && `, ${h.dailyTarget} ${h.unit} a day`}
                    {h.routineTitle && `, with ${h.routineTitle}`}
                    {h.reminderTime && `, reminder at ${h.reminderTime}`}
                  </span>
                </button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Edit ${h.name}`}
                  onClick={() => setDialog({ kind: 'habit', habit: h })}
                >
                  <Pencil aria-hidden />
                </Button>
              </div>
              <div className="flex items-center gap-4">
                <ProgressRing
                  percent={h.week.target ? Math.round((h.week.done / h.week.target) * 100) : 0}
                  label={`${h.name} this week: ${h.week.done} of ${h.week.target}`}
                  tone={h.week.done >= h.week.target ? 'success' : 'primary'}
                  className="w-20 shrink-0"
                >
                  <span className="font-display text-base font-semibold tabular">
                    {h.week.done}
                    <span className="text-xs font-normal text-muted-foreground">
                      /{h.week.target}
                    </span>
                  </span>
                </ProgressRing>
                <HabitHeat habitId={h.id} month={today.slice(0, 7)} />
              </div>
              <p className="flex items-center gap-1.5 text-sm">
                <Flame
                  aria-hidden
                  className={cn(
                    'size-4',
                    h.streak.current > 0
                      ? 'text-warning drop-shadow-[0_0_8px_rgb(255_184_77/0.7)]'
                      : 'text-muted-foreground',
                  )}
                />
                <span className="tabular">{streakText(h)}</span>
                {h.percent30 !== null && (
                  <span className="ml-auto text-xs text-muted-foreground tabular">
                    {h.percent30}% over 30 days
                  </span>
                )}
              </p>
              {h.unit && (
                <div className="flex flex-col gap-2">
                  <p className="text-sm tabular">
                    Today: <span className="font-medium">{h.todayAmount ?? '0'}</span>
                    {h.dailyTarget ? ` of ${h.dailyTarget}` : ''} {h.unit}
                    {h.weekAmount && (
                      <span className="text-xs text-muted-foreground">
                        {' '}
                        · {h.weekAmount} this week
                      </span>
                    )}
                  </p>
                  <form
                    className="flex gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void addAmount(h);
                    }}
                  >
                    <Input
                      aria-label={`Add ${h.unit} for ${h.name}`}
                      inputMode="decimal"
                      placeholder={h.unit}
                      className="w-28"
                      value={amounts[h.id] ?? ''}
                      onChange={(e) => setAmounts((a) => ({ ...a, [h.id]: e.target.value }))}
                    />
                    <Button type="submit" variant="outline" size="sm" className="self-center">
                      <Plus aria-hidden />
                      Add
                    </Button>
                  </form>
                </div>
              )}
              <div className="mt-auto flex flex-wrap gap-2">
                {h.today === 'DONE' ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => set(h, null)}
                    aria-label={`Undo ${h.name} today`}
                  >
                    <Check aria-hidden />
                    Done today
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    onClick={() => set(h, 'DONE')}
                    aria-label={`Mark ${h.name} done today`}
                  >
                    Mark done
                  </Button>
                )}
                {h.today === 'REST' ? (
                  <Badge variant="muted" className="self-center">
                    Rest day
                  </Badge>
                ) : (
                  h.today !== 'DONE' && (
                    <Button variant="ghost" size="sm" onClick={() => set(h, 'REST')}>
                      Rest today
                    </Button>
                  )
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {archived.length > 0 && (
        <div className="flex flex-col gap-2">
          <Button
            variant="ghost"
            size="sm"
            className="self-start"
            onClick={() => setShowArchived((v) => !v)}
          >
            {showArchived ? 'Hide' : 'Show'} {archived.length} archived
          </Button>
          {showArchived && (
            <ul className="glass flex flex-col divide-y divide-border rounded-panel px-5">
              {archived.map((h) => (
                <li key={h.id} className="flex items-center gap-3 py-2.5 text-sm">
                  <span className="min-w-0 flex-1 truncate">{h.name}</span>
                  <span className="text-muted-foreground">
                    best {h.streak.best} {h.streak.unit}s
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setDialog({ kind: 'habit', habit: h })}
                  >
                    Edit
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {!IS_CLAUDE && <Trackers />}
      {!IS_CLAUDE && <Achievements />}

      <Dialog open={dialog !== null} onOpenChange={(open) => !open && setDialog(null)}>
        {dialog?.kind === 'habit' && (
          <HabitDialog habit={dialog.habit} onClose={() => setDialog(null)} onDone={refresh} />
        )}
        {dialog?.kind === 'calendar' && (
          <CalendarDialog habit={dialog.habit} onClose={() => setDialog(null)} onChange={refresh} />
        )}
      </Dialog>
    </div>
  );
}

/** V2: reading, study, exercise… totals of measured habits. */
function Trackers() {
  const trackers = useQuery({ queryKey: ['habits', 'trackers'], queryFn: habitsApi.trackers });
  const items = trackers.data?.items ?? [];
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="trackers-heading" className="flex flex-col gap-3">
      <h2 id="trackers-heading" className="font-display text-lg font-semibold">
        Trackers
      </h2>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {items.map((t) => (
          <li key={`${t.area}-${t.unit}`} className="glass-spot tilt rounded-panel p-4">
            <p className="text-sm text-muted-foreground">
              {t.areaName}
              {t.habits > 1 && ` · ${t.habits} habits`}
            </p>
            <p className="mt-1 font-display text-2xl font-semibold tabular">
              {t.week} <span className="text-sm font-normal text-muted-foreground">{t.unit}</span>
            </p>
            <p className="text-xs text-muted-foreground tabular">
              this week · {t.month} this month
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** V2: personal achievements, earned once each. */
function Achievements() {
  const list = useQuery({ queryKey: ['achievements'], queryFn: achievementsApi.list });
  if (!list.data) return null;
  const { items, earned } = list.data;
  return (
    <section
      id="achievements"
      aria-labelledby="achievements-heading"
      className="flex flex-col gap-3"
    >
      <div className="flex items-baseline gap-3">
        <h2 id="achievements-heading" className="font-display text-lg font-semibold">
          Achievements
        </h2>
        <span className="text-sm text-muted-foreground tabular">
          {earned} of {items.length}
        </span>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {items.map((a) => (
          <li
            key={a.code}
            className={cn(
              'flex flex-col gap-2 rounded-panel border p-4',
              a.earnedAt ? 'glass-spot border-warning/30' : 'border-border bg-background/30',
            )}
          >
            <span
              className={cn(
                'grid size-9 place-items-center rounded-full',
                a.earnedAt ? 'bg-warning/15 text-warning' : 'bg-surface text-muted-foreground',
              )}
            >
              {a.earnedAt ? (
                <Trophy aria-hidden className="size-4" />
              ) : (
                <Lock aria-hidden className="size-4" />
              )}
            </span>
            <div>
              <p className="text-sm font-medium">{a.title}</p>
              <p className="text-xs text-muted-foreground">{a.description}</p>
            </div>
            {a.earnedAt ? (
              <p className="mt-auto text-xs text-warning">
                Earned {dayLabel(a.earnedAt.slice(0, 10), { month: 'short', day: 'numeric' })}
              </p>
            ) : (
              <div className="mt-auto">
                <div
                  role="progressbar"
                  aria-label={`${a.title}: ${a.current} of ${a.target} ${a.unit}`}
                  aria-valuemin={0}
                  aria-valuemax={a.target}
                  aria-valuenow={a.current}
                  className="h-1.5 rounded-full bg-surface"
                >
                  <div
                    className="h-full origin-left animate-grow-x rounded-full bg-success/70"
                    style={{ width: `${Math.round((a.current / a.target) * 100)}%` }}
                  />
                </div>
                <p className="mt-1 text-xs text-muted-foreground tabular">
                  {a.current} of {a.target} {a.unit}
                </p>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

const STATE_LABELS: Record<DayState, string> = {
  DONE: 'done',
  REST: 'rest day',
  MISSED: 'missed',
  OPEN: 'not marked',
  NOT_STARTED: 'before the start',
  FUTURE: 'still to come',
};

function CalendarDialog({
  habit,
  onClose,
  onChange,
}: {
  habit: HabitDTO;
  onClose: () => void;
  onChange: () => void;
}) {
  const qc = useQueryClient();
  const today = todayLocal();
  const [month, setMonth] = useState(today.slice(0, 7));
  const cal = useQuery({
    queryKey: queryKeys.habitCalendar(habit.id, month),
    queryFn: () => habitsApi.calendar(habit.id, month),
  });
  /** Click cycles a past day: nothing → done → rest → nothing. */
  const cycle = async (date: string, state: DayState) => {
    const next = state === 'DONE' ? 'REST' : state === 'REST' ? null : 'DONE';
    try {
      await habitsApi.checkin(habit.id, { date, status: next });
      void qc.invalidateQueries({ queryKey: queryKeys.habitCalendar(habit.id, month) });
      onChange();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const lead = cal.data ? (new Date(`${month}-01T00:00:00Z`).getUTCDay() + 6) % 7 : 0;
  return (
    <DialogContent title={habit.name} size="md">
      <DialogBody className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Previous month"
            onClick={() => setMonth(shiftMonth(month, -1))}
          >
            <ChevronLeft aria-hidden />
          </Button>
          <p className="font-display font-semibold" aria-live="polite">
            {monthLabel(month)}
          </p>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Next month"
            disabled={month >= today.slice(0, 7)}
            onClick={() => setMonth(shiftMonth(month, 1))}
          >
            <ChevronRight aria-hidden />
          </Button>
        </div>
        {!cal.data && <Skeleton className="h-56" />}
        {cal.data && (
          <>
            <div
              className="grid grid-cols-7 gap-1 text-center text-xs text-muted-foreground"
              aria-hidden
            >
              {WEEKDAYS.map((d) => (
                <span key={d.value}>{d.label}</span>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {Array.from({ length: lead }, (_, i) => (
                <span key={`lead-${i}`} />
              ))}
              {cal.data.days.map((d) => {
                const clickable = d.state !== 'FUTURE' && d.state !== 'NOT_STARTED';
                return (
                  <button
                    key={d.date}
                    type="button"
                    disabled={!clickable}
                    onClick={() => cycle(d.date, d.state)}
                    aria-label={`${dayLabel(d.date, { month: 'long', day: 'numeric' })}: ${STATE_LABELS[d.state]}`}
                    className={cn(
                      'flex aspect-square items-center justify-center rounded-control text-sm tabular',
                      d.state === 'DONE' && 'bg-primary font-semibold text-primary-foreground',
                      d.state === 'REST' && 'bg-surface text-muted-foreground',
                      d.state === 'MISSED' && 'border border-dashed border-muted-foreground/60',
                      d.state === 'OPEN' && 'border border-border',
                      !clickable && 'text-muted-foreground/40',
                      d.date === today && 'ring-2 ring-primary/60',
                    )}
                  >
                    {Number(d.date.slice(8))}
                  </button>
                );
              })}
            </div>
            <p className="text-sm text-muted-foreground tabular">
              {cal.data.done} done, {cal.data.rest} rest {cal.data.rest === 1 ? 'day' : 'days'}
              {habit.target === 'DAILY' && `, ${cal.data.missed} missed`}. Tap a day to mark it
              done, then rest, then clear it.
            </p>
          </>
        )}
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          Done
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

function HabitDialog({
  habit,
  onClose,
  onDone,
}: {
  habit: HabitDTO | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const { errors, validate, fromServer } = useFormErrors();
  const today = todayLocal();
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: habit?.name ?? '',
    area: habit?.area ?? ('exercise' as HabitArea),
    target: habit?.target ?? ('DAILY' as HabitTarget),
    timesPerWeek: String(habit?.timesPerWeek && habit.target === 'WEEKLY' ? habit.timesPerWeek : 3),
    restWeekdays: (habit?.restWeekdays ?? []).map(String),
    startDate: habit?.startDate ?? today,
    routineId: habit?.routineId ?? '',
    notes: habit?.notes ?? '',
    unit: habit?.unit ?? '',
    dailyTarget: habit?.dailyTarget ?? '',
    reminderTime: habit?.reminderTime ?? '',
  });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));
  const occurrences = useQuery({
    queryKey: ['occurrences', 'routines', today],
    queryFn: () => schedulesApi.occurrences(today, addDays(today, 14)),
  });
  const routines = [
    ...new Map(
      (occurrences.data?.occurrences ?? [])
        .filter((o) => o.kind === 'ROUTINE')
        .map((o) => [o.scheduleId, o.title] as const),
    ).entries(),
  ];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const values = {
      name: form.name,
      area: form.area,
      target: form.target,
      timesPerWeek: form.target === 'WEEKLY' ? Number(form.timesPerWeek) : 7,
      restWeekdays: form.target === 'DAILY' ? form.restWeekdays.map(Number) : [],
      startDate: form.startDate,
      routineId: form.routineId || null,
      notes: form.notes,
      ...(IS_CLAUDE
        ? {}
        : {
            unit: (form.unit || null) as (typeof HABIT_UNITS)[number] | null,
            dailyTarget: form.unit && form.dailyTarget.trim() ? form.dailyTarget.trim() : null,
            reminderTime: form.reminderTime || null,
          }),
    };
    setSaving(true);
    try {
      if (habit) {
        const patch = validate(habitPatchSchema, values);
        if (!patch) return;
        await habitsApi.update(habit.id, patch);
        toast.success('Habit updated');
      } else {
        const input = validate(habitInputSchema, values);
        if (!input) return;
        await habitsApi.create(input);
        toast.success(`${input.name} added`);
      }
      onDone();
      onClose();
    } catch (err) {
      if (!fromServer(err)) toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const act = async (action: () => Promise<unknown>, message: string) => {
    try {
      await action();
      toast.success(message);
      onDone();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <DialogContent title={habit ? `Edit ${habit.name}` : 'New habit'} size="md">
      <form onSubmit={submit} noValidate className="contents">
        <DialogBody className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
            <Field
              id="habit-name"
              label="Habit"
              placeholder="Walk 20 minutes"
              value={form.name}
              onChange={(e) => set('name', e.target.value)}
              error={errors.name}
            />
            <div className="flex flex-col gap-2">
              <Label htmlFor="habit-area">Area</Label>
              <Select
                id="habit-area"
                value={form.area}
                onChange={(e) => set('area', e.target.value as HabitArea)}
              >
                {HABIT_AREAS.map((a) => (
                  <option key={a.slug} value={a.slug}>
                    {a.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <SegmentedControl
            label="Target"
            value={form.target}
            onValueChange={(v) => set('target', v)}
            options={[
              { value: 'DAILY', label: 'Every day' },
              { value: 'WEEKLY', label: 'Times a week' },
            ]}
          />
          {form.target === 'DAILY' ? (
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium">Planned rest days (optional)</span>
              <ToggleChips
                label="Rest days"
                values={form.restWeekdays}
                onValuesChange={(v) => set('restWeekdays', v)}
                options={WEEKDAYS}
              />
              {errors.restWeekdays && (
                <p className="text-sm text-destructive">{errors.restWeekdays}</p>
              )}
            </div>
          ) : (
            <Field
              id="habit-times"
              type="number"
              min={1}
              max={7}
              label="Times a week"
              className="w-40"
              value={form.timesPerWeek}
              onChange={(e) => set('timesPerWeek', e.target.value)}
              error={errors.timesPerWeek}
            />
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              id="habit-start"
              type="date"
              label="Starting"
              value={form.startDate}
              onChange={(e) => set('startDate', e.target.value)}
              error={errors.startDate}
            />
            <div className="flex flex-col gap-2">
              <Label htmlFor="habit-routine">Goes with a routine (optional)</Label>
              <Select
                id="habit-routine"
                value={form.routineId}
                onChange={(e) => set('routineId', e.target.value)}
              >
                <option value="">None</option>
                {form.routineId &&
                  !routines.some(([id]) => id === form.routineId) &&
                  habit?.routineTitle && (
                    <option value={form.routineId}>{habit.routineTitle}</option>
                  )}
                {routines.map(([id, title]) => (
                  <option key={id} value={id}>
                    {title}
                  </option>
                ))}
              </Select>
              {errors.routineId && <p className="text-sm text-destructive">{errors.routineId}</p>}
            </div>
          </div>
          {!IS_CLAUDE && (
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="flex flex-col gap-2">
                <Label htmlFor="habit-unit">Measured in</Label>
                <Select
                  id="habit-unit"
                  value={form.unit}
                  onChange={(e) => set('unit', e.target.value)}
                >
                  <option value="">Done or not done</option>
                  {HABIT_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </Select>
              </div>
              <Field
                id="habit-target"
                label="Each day (optional)"
                inputMode="decimal"
                placeholder={form.unit ? `30 ${form.unit}` : 'Pick a unit'}
                disabled={!form.unit}
                value={form.dailyTarget}
                onChange={(e) => set('dailyTarget', e.target.value)}
                error={errors.dailyTarget}
              />
              <Field
                id="habit-reminder"
                type="time"
                label="Reminder (optional)"
                value={form.reminderTime}
                onChange={(e) => set('reminderTime', e.target.value)}
                error={errors.reminderTime}
              />
            </div>
          )}
          <div className="flex flex-col gap-2">
            <Label htmlFor="habit-notes">Notes (optional)</Label>
            <Textarea
              id="habit-notes"
              value={form.notes}
              onChange={(e) => set('notes', e.target.value)}
            />
          </div>
        </DialogBody>
        <DialogFooter className="flex-wrap justify-between gap-2">
          {habit ? (
            <div className="flex gap-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() =>
                  act(
                    () => habitsApi.update(habit.id, { archived: !habit.archived }),
                    habit.archived ? 'Habit restored' : 'Habit archived',
                  )
                }
              >
                {habit.archived ? 'Restore' : 'Archive'}
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={() => act(() => habitsApi.remove(habit.id), 'Habit deleted')}
              >
                <Trash2 aria-hidden />
                Delete
              </Button>
            </div>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Spinner label="Saving" />}
              {habit ? 'Save habit' : 'Add habit'}
            </Button>
          </div>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
