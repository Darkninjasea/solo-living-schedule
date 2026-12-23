import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  Droplets,
  Info,
  Lock,
  Settings2,
  Sparkles,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import {
  CHECKIN_SCALES,
  EXERCISE_ACTIVITIES,
  EXERCISE_INTENSITIES,
  EXERCISE_INTENSITY_LABELS,
  addDays,
  todayLocal,
  type CheckinScale,
  type ExerciseLogDTO,
  type WellnessCheckinDTO,
  type ExerciseIntensity,
  type WellnessGoalsDTO,
  type WellnessInsight,
  type WellnessWeekResponse,
} from '@sls/shared';
import { checkinInputSchema, exerciseInputSchema, wellnessGoalsSchema } from '@sls/validation';
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  Field,
  Label,
  SegmentedControl,
  Select,
  Skeleton,
  Spinner,
  Textarea,
  cn,
  toast,
} from '@sls/ui';
import { Meter, PageHeader, dayLabel } from '../features/finance/finance-ui';
import { useFormErrors } from '../hooks/useFormErrors';
import { errorMessage } from '../services/api';
import { nutritionApi, wellnessApi } from '../services/endpoints';

const KEY = ['wellness'] as const;
const hours = (minutes: number | null) => {
  if (minutes === null) return '—';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
};
const litres = (ml: number) => `${(ml / 1000).toFixed(ml % 1000 === 0 ? 0 : 1)} L`;

/** V2: exercise, water, a daily check-in and the week at a glance. Private to the person. */
export function WellnessPage() {
  const [goalsOpen, setGoalsOpen] = useState(false);
  const today = useQuery({ queryKey: [...KEY, 'today'], queryFn: wellnessApi.today });

  useEffect(() => {
    if (window.location.hash === '#checkin') {
      document.getElementById('checkin')?.scrollIntoView({ block: 'start' });
    }
  }, [today.isSuccess]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Wellness"
        subtitle={
          <span className="inline-flex items-center gap-1.5">
            <Lock aria-hidden className="size-3.5" />
            Only you see this page, even with a partner. General wellness, not medical advice.
          </span>
        }
        actions={
          <Button variant="outline" onClick={() => setGoalsOpen(true)} disabled={!today.data}>
            <Settings2 aria-hidden />
            Goals
          </Button>
        }
      />
      {today.isError && (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(today.error)}
        </p>
      )}
      {today.isPending ? (
        <Skeleton className="h-64" />
      ) : today.data ? (
        <div className="grid gap-4 lg:grid-cols-3">
          <CheckinCard
            key={today.data.checkin?.updatedAt ?? 'new'}
            date={today.data.date}
            saved={today.data.checkin}
          />
          <div className="flex flex-col gap-4 lg:col-span-2">
            <WaterCard
              date={today.data.date}
              ml={today.data.waterMl}
              goal={today.data.goals.waterMl}
            />
            <ExerciseCard date={today.data.date} sessions={today.data.exercise} />
          </div>
        </div>
      ) : null}
      <WeekSection />
      <RecentExercise />
      <Dialog open={goalsOpen} onOpenChange={setGoalsOpen}>
        {goalsOpen && today.data && (
          <GoalsDialog goals={today.data.goals} onClose={() => setGoalsOpen(false)} />
        )}
      </Dialog>
    </div>
  );
}

function useRefresh() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: KEY });
    void qc.invalidateQueries({ queryKey: ['nutrition'] });
    void qc.invalidateQueries({ queryKey: ['dashboard'] });
  };
}

function Panel({
  title,
  icon: Icon,
  id,
  children,
  className,
}: {
  title: string;
  icon: typeof Activity;
  id?: string;
  children: React.ReactNode;
  className?: string;
}) {
  const headingId = `${id ?? title.toLowerCase().replace(/\W+/g, '-')}-heading`;
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={cn('glass-spot flex flex-col gap-4 rounded-panel p-5', className)}
    >
      <header className="flex items-center gap-3">
        <span className="icon-chip grid size-8 place-items-center rounded-[9px]">
          <Icon aria-hidden className="size-4" />
        </span>
        <h2
          id={headingId}
          className="font-display text-[0.9375rem] font-semibold tracking-[-0.01em]"
        >
          {title}
        </h2>
      </header>
      {children}
    </section>
  );
}

const SCALE_LABELS: Record<CheckinScale, string> = {
  mood: 'Mood',
  energy: 'Energy',
  stress: 'Stress',
};

function CheckinCard({ date, saved }: { date: string; saved: WellnessCheckinDTO | null }) {
  const refresh = useRefresh();
  const { errors, validate, fromServer } = useFormErrors();
  const [values, setValues] = useState<Record<CheckinScale, number | null>>({
    mood: saved?.mood ?? null,
    energy: saved?.energy ?? null,
    stress: saved?.stress ?? null,
  });
  const [journal, setJournal] = useState(saved?.journal ?? '');
  const save = useMutation({
    mutationFn: wellnessApi.saveCheckin,
    onSuccess: () => {
      toast.success(saved ? 'Check-in updated' : 'Checked in for today');
      refresh();
    },
    onError: (e) => {
      if (!fromServer(e)) toast.error(errorMessage(e));
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const input = validate(checkinInputSchema, {
      date,
      mood: values.mood ?? 0,
      energy: values.energy ?? 0,
      stress: values.stress ?? 0,
      journal,
    });
    if (input) save.mutate(input);
  };
  return (
    <Panel title="Today’s check-in" icon={Sparkles} id="checkin">
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        {(Object.keys(CHECKIN_SCALES) as CheckinScale[]).map((scale) => {
          const words = CHECKIN_SCALES[scale];
          const v = values[scale];
          return (
            <div key={scale} className="flex flex-col gap-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-sm font-medium">{SCALE_LABELS[scale]}</span>
                <span className="text-xs text-muted-foreground">
                  {v ? words[v - 1] : 'Choose one'}
                </span>
              </div>
              <SegmentedControl
                label={SCALE_LABELS[scale]}
                value={v ? String(v) : ''}
                onValueChange={(next) => setValues((s) => ({ ...s, [scale]: Number(next) }))}
                options={words.map((word, i) => ({
                  value: String(i + 1),
                  label: String(i + 1),
                  ariaLabel: `${i + 1}: ${word}`,
                }))}
              />
              {errors[scale] && <p className="text-xs text-destructive">{errors[scale]}</p>}
            </div>
          );
        })}
        <div className="flex flex-col gap-2">
          <Label htmlFor="wellness-journal">Journal (optional)</Label>
          <Textarea
            id="wellness-journal"
            rows={3}
            value={journal}
            onChange={(e) => setJournal(e.target.value)}
            placeholder="Anything on your mind today"
          />
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Lock aria-hidden className="size-3" />
            Stored encrypted. Only you can read it.
          </p>
        </div>
        <Button type="submit" disabled={save.isPending} className="self-start">
          {save.isPending && <Spinner label="Saving" />}
          {saved ? 'Update check-in' : 'Check in'}
        </Button>
      </form>
    </Panel>
  );
}

function WaterCard({ date, ml, goal }: { date: string; ml: number; goal: number | null }) {
  const refresh = useRefresh();
  const add = useMutation({
    mutationFn: (amount: number) => nutritionApi.addWater({ date, ml: amount }),
    onSuccess: refresh,
    onError: (e) => toast.error(errorMessage(e)),
  });
  const percent = goal ? Math.round((ml / goal) * 100) : null;
  return (
    <Panel title="Water" icon={Droplets}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="font-display text-[1.75rem] leading-none font-semibold tracking-[-0.025em] tabular">
          {litres(ml)}
          <span className="ml-2 text-sm font-normal text-muted-foreground">
            {goal ? `of ${litres(goal)} today` : 'today'}
          </span>
        </p>
        <div className="flex gap-2">
          {[250, 500].map((amount) => (
            <Button
              key={amount}
              size="sm"
              variant="outline"
              disabled={add.isPending}
              onClick={() => add.mutate(amount)}
            >
              + {amount} ml
            </Button>
          ))}
        </div>
      </div>
      {goal ? (
        <div
          role="progressbar"
          aria-label="Water today"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.min(100, percent ?? 0)}
          className="h-2.5 rounded-full bg-surface"
        >
          <div
            className="h-full origin-left animate-grow-x rounded-full bg-success"
            style={{ width: `${Math.min(100, percent ?? 0)}%` }}
          />
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          Set a daily water target on the Nutrition page to track it here.
        </p>
      )}
    </Panel>
  );
}

function ExerciseCard({ date, sessions }: { date: string; sessions: ExerciseLogDTO[] }) {
  const refresh = useRefresh();
  const { errors, validate, fromServer } = useFormErrors();
  const [form, setForm] = useState({
    activity: 'walking',
    minutes: '30',
    intensity: 'MODERATE' as ExerciseIntensity,
    name: '',
  });
  const add = useMutation({
    mutationFn: wellnessApi.addExercise,
    onSuccess: (res) => {
      toast.success(
        `Logged ${res.exercise.minutes} min of ${res.exercise.activityName.toLowerCase()}`,
      );
      setForm((f) => ({ ...f, name: '' }));
      refresh();
    },
    onError: (e) => {
      if (!fromServer(e)) toast.error(errorMessage(e));
    },
  });
  const remove = useMutation({
    mutationFn: wellnessApi.removeExercise,
    onSuccess: refresh,
    onError: (e) => toast.error(errorMessage(e)),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const input = validate(exerciseInputSchema, {
      date,
      activity: form.activity,
      minutes: Number(form.minutes),
      intensity: form.intensity,
      name: form.name,
    });
    if (input) add.mutate(input);
  };
  return (
    <Panel title="Exercise today" icon={Activity}>
      {sessions.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label="Exercise today">
          {sessions.map((s) => (
            <li
              key={s.id}
              className="flex items-center gap-3 rounded-control border border-border/60 bg-background/30 px-3 py-2 text-sm"
            >
              <span className="min-w-0 flex-1 truncate">
                <span className="font-medium">{s.name ?? s.activityName}</span>
                <span className="text-muted-foreground">
                  {' '}
                  · {s.minutes} min · {EXERCISE_INTENSITY_LABELS[s.intensity]}
                </span>
              </span>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`Delete ${s.name ?? s.activityName}`}
                onClick={() => remove.mutate(s.id)}
                disabled={remove.isPending}
              >
                <Trash2 aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form
        onSubmit={submit}
        noValidate
        className="grid gap-3 sm:grid-cols-[1fr_7rem] lg:grid-cols-[1fr_7rem_auto]"
      >
        <div className="flex flex-col gap-2">
          <Label htmlFor="exercise-activity">Activity</Label>
          <Select
            id="exercise-activity"
            value={form.activity}
            onChange={(e) => setForm((f) => ({ ...f, activity: e.target.value }))}
          >
            {EXERCISE_ACTIVITIES.map((a) => (
              <option key={a.slug} value={a.slug}>
                {a.name}
              </option>
            ))}
          </Select>
        </div>
        <Field
          id="exercise-minutes"
          label="Minutes"
          type="number"
          min={1}
          inputMode="numeric"
          value={form.minutes}
          onChange={(e) => setForm((f) => ({ ...f, minutes: e.target.value }))}
          error={errors.minutes}
        />
        <div className="flex flex-col gap-2 sm:col-span-2 lg:col-span-1">
          <span className="text-sm font-medium" id="exercise-intensity-label">
            How hard
          </span>
          <SegmentedControl
            label="How hard"
            value={form.intensity}
            onValueChange={(v) => setForm((f) => ({ ...f, intensity: v }))}
            options={EXERCISE_INTENSITIES.map((i) => ({
              value: i,
              label: EXERCISE_INTENSITY_LABELS[i],
            }))}
          />
        </div>
        <Field
          id="exercise-name"
          label="Name (optional)"
          placeholder="Morning jog"
          value={form.name}
          onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          error={errors.name}
          className="sm:col-span-2"
        />
        <Button type="submit" className="self-end" disabled={add.isPending}>
          {add.isPending && <Spinner label="Saving" />}
          Log exercise
        </Button>
      </form>
      <p className="text-xs text-muted-foreground">
        Moderate minutes count toward your weekly goal; vigorous minutes count twice.
      </p>
    </Panel>
  );
}

function WeekSection() {
  const [start, setStart] = useState<string | undefined>(undefined);
  const week = useQuery({
    queryKey: [...KEY, 'week', start ?? 'this'],
    queryFn: () => wellnessApi.week(start),
  });
  const data = week.data;
  const isThisWeek = !start || (data && todayLocal() >= data.start && todayLocal() <= data.end);
  return (
    <section aria-labelledby="week-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="week-heading" className="font-display text-lg font-semibold">
          {isThisWeek ? 'This week' : data ? `Week of ${dayLabel(data.start)}` : 'Week'}
        </h2>
        <div className="ml-auto flex items-center gap-1">
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Previous week"
            disabled={!data}
            onClick={() => data && setStart(addDays(data.start, -7))}
          >
            <ChevronLeft aria-hidden />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Next week"
            disabled={!data || Boolean(isThisWeek)}
            onClick={() => data && setStart(addDays(data.start, 7))}
          >
            <ChevronRight aria-hidden />
          </Button>
          {!isThisWeek && (
            <Button size="sm" variant="outline" onClick={() => setStart(undefined)}>
              This week
            </Button>
          )}
        </div>
      </div>
      {week.isPending ? (
        <Skeleton className="h-40" />
      ) : week.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(week.error)}
        </p>
      ) : data ? (
        <WeekBody data={data} />
      ) : null}
    </section>
  );
}

function Tile({
  label,
  value,
  hint,
  children,
}: {
  label: string;
  value: string;
  hint?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="glass-spot flex flex-col gap-1.5 rounded-panel p-4">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="font-display text-[1.5rem] leading-tight font-semibold tracking-[-0.025em] tabular">
        {value}
      </p>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function WeekBody({ data }: { data: WellnessWeekResponse }) {
  const { totals, goals } = data;
  const goalPercent = Math.round((totals.activeMinutes / goals.activeMinutesWeek) * 100);
  const maxMinutes = Math.max(30, ...data.days.map((d) => d.exerciseMinutes));
  const today = todayLocal();
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Tile
          label="Active minutes"
          value={`${totals.activeMinutes} / ${goals.activeMinutesWeek}`}
          hint={`${totals.exerciseMinutes} min of exercise in ${totals.sessions} ${totals.sessions === 1 ? 'session' : 'sessions'}`}
        >
          <Meter tone="gain" percent={goalPercent} label="Weekly activity goal" />
        </Tile>
        <Tile
          label="Active days"
          value={`${totals.activeDays}${goals.activeDaysWeek ? ` / ${goals.activeDaysWeek}` : ''}`}
          hint={
            goals.activeDaysWeek
              ? 'Days with any exercise, against your goal'
              : 'Days with any exercise'
          }
        />
        <Tile
          label="Average sleep"
          value={hours(totals.avgSleepMinutes)}
          hint={
            totals.nightsLogged
              ? `${totals.nightsLogged} ${totals.nightsLogged === 1 ? 'night' : 'nights'} logged${goals.sleepMinutes ? `, ${totals.nightsOnSleepGoal} near your goal` : ''}`
              : 'No sleep logged'
          }
        />
        <Tile
          label="Water"
          value={litres(totals.waterMl)}
          hint={
            goals.waterMl
              ? `Target met on ${totals.daysOnWaterTarget} of 7 days`
              : 'No daily target set'
          }
        />
        <Tile
          label="Average mood"
          value={totals.avgMood === null ? '—' : `${totals.avgMood} / 5`}
          hint={
            totals.checkins
              ? `${totals.checkins} ${totals.checkins === 1 ? 'check-in' : 'check-ins'}${totals.avgStress !== null ? `, stress ${totals.avgStress} / 5` : ''}`
              : 'No check-ins yet'
          }
        />
      </div>

      <div className="glass-spot rounded-panel p-5">
        <h3 className="text-sm font-medium">Exercise and mood by day</h3>
        <div className="mt-4 grid grid-cols-7 gap-2" aria-hidden>
          {data.days.map((d) => (
            <div key={d.date} className="flex flex-col items-center gap-2">
              <div className="flex h-28 w-full items-end justify-center">
                <div
                  className={cn(
                    'w-full max-w-9 origin-bottom animate-grow-y rounded-t-[6px]',
                    d.activeMinutes > 0
                      ? 'bg-primary'
                      : d.exerciseMinutes > 0
                        ? 'bg-primary/40'
                        : 'bg-surface',
                  )}
                  style={{ height: `${Math.max(4, (d.exerciseMinutes / maxMinutes) * 100)}%` }}
                />
              </div>
              <span className="text-xs tabular text-muted-foreground">
                {d.exerciseMinutes ? `${d.exerciseMinutes}′` : '–'}
              </span>
              <span
                className={cn(
                  'grid size-6 place-items-center rounded-full text-xs font-semibold tabular',
                  d.mood === null
                    ? 'bg-surface text-muted-foreground'
                    : d.mood >= 4
                      ? 'bg-success/20 text-success'
                      : d.mood <= 2
                        ? 'bg-warning/20 text-warning'
                        : 'bg-primary/15 text-primary',
                )}
              >
                {d.mood ?? '·'}
              </span>
              <span
                className={cn(
                  'text-xs',
                  d.date === today ? 'font-semibold text-foreground' : 'text-muted-foreground',
                )}
              >
                {dayLabel(d.date, { weekday: 'short' })}
              </span>
            </div>
          ))}
        </div>
        <div className="sr-only">
          <table>
            <caption>Exercise minutes and mood each day</caption>
            <thead>
              <tr>
                <th>Day</th>
                <th>Exercise minutes</th>
                <th>Active minutes</th>
                <th>Mood</th>
                <th>Sleep</th>
                <th>Water</th>
              </tr>
            </thead>
            <tbody>
              {data.days.map((d) => (
                <tr key={d.date}>
                  <td>{dayLabel(d.date, { weekday: 'long', month: 'short', day: 'numeric' })}</td>
                  <td>{d.exerciseMinutes}</td>
                  <td>{d.activeMinutes}</td>
                  <td>{d.mood ?? 'none'}</td>
                  <td>{hours(d.sleepMinutes)}</td>
                  <td>{d.waterMl} ml</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Insights items={data.insights} disclaimer={data.disclaimer} />
    </div>
  );
}

function Insights({ items, disclaimer }: { items: WellnessInsight[]; disclaimer: string }) {
  const icon = { good: Sparkles, info: Info, watch: TriangleAlert } as const;
  return (
    <section
      aria-labelledby="insights-heading"
      className="glass-spot flex flex-col gap-3 rounded-panel p-5"
    >
      <h3 id="insights-heading" className="text-sm font-medium">
        Insights
      </h3>
      <ul className="flex flex-col gap-3">
        {items.map((i) => {
          const Icon = icon[i.tone];
          return (
            <li key={i.id} className="flex gap-3">
              <Icon
                aria-hidden
                className={cn(
                  'mt-0.5 size-4 shrink-0',
                  i.tone === 'good'
                    ? 'text-success'
                    : i.tone === 'watch'
                      ? 'text-warning'
                      : 'text-primary',
                )}
              />
              <div>
                <p className="text-sm font-medium">{i.title}</p>
                <p className="text-sm text-muted-foreground">{i.text}</p>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="border-t border-border/60 pt-3 text-xs text-muted-foreground">{disclaimer}</p>
    </section>
  );
}

function RecentExercise() {
  const list = useQuery({ queryKey: [...KEY, 'exercise'], queryFn: () => wellnessApi.exercise() });
  if (!list.data || list.data.items.length === 0) return null;
  return (
    <section aria-labelledby="recent-exercise" className="flex flex-col gap-3">
      <h2 id="recent-exercise" className="font-display text-lg font-semibold">
        Last 30 days
      </h2>
      <ul className="glass divide-y divide-border/60 rounded-panel">
        {list.data.items.map((s) => (
          <li
            key={s.id}
            className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm"
          >
            <span className="w-24 shrink-0 text-muted-foreground">
              {dayLabel(s.date, { weekday: 'short', month: 'short', day: 'numeric' })}
            </span>
            <span className="min-w-0 flex-1 truncate font-medium">{s.name ?? s.activityName}</span>
            <span className="tabular text-muted-foreground">
              {s.minutes} min · {EXERCISE_INTENSITY_LABELS[s.intensity]}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function GoalsDialog({ goals, onClose }: { goals: WellnessGoalsDTO; onClose: () => void }) {
  const refresh = useRefresh();
  const { errors, validate, fromServer } = useFormErrors();
  const [form, setForm] = useState({
    activeMinutesWeek: String(goals.activeMinutesWeek),
    activeDaysWeek: goals.activeDaysWeek ? String(goals.activeDaysWeek) : '',
    checkinReminder: goals.checkinReminder ?? '',
  });
  const save = useMutation({
    mutationFn: wellnessApi.setGoals,
    onSuccess: () => {
      toast.success('Wellness goals saved');
      refresh();
      onClose();
    },
    onError: (e) => {
      if (!fromServer(e)) toast.error(errorMessage(e));
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const input = validate(wellnessGoalsSchema, {
      activeMinutesWeek: Number(form.activeMinutesWeek),
      activeDaysWeek: form.activeDaysWeek ? Number(form.activeDaysWeek) : null,
      checkinReminder: form.checkinReminder || null,
    });
    if (input) save.mutate(input);
  };
  return (
    <DialogContent
      title="Wellness goals"
      description="Sleep and water goals live on their own pages."
      size="md"
    >
      <form onSubmit={submit} noValidate className="contents">
        <DialogBody className="flex flex-col gap-4">
          <Field
            id="goal-active"
            label="Active minutes a week"
            type="number"
            min={10}
            hint="Common guidance for adults is 150 minutes of moderate activity a week."
            value={form.activeMinutesWeek}
            onChange={(e) => setForm((f) => ({ ...f, activeMinutesWeek: e.target.value }))}
            error={errors.activeMinutesWeek}
          />
          <Field
            id="goal-days"
            label="Active days a week (optional)"
            type="number"
            min={1}
            max={7}
            value={form.activeDaysWeek}
            onChange={(e) => setForm((f) => ({ ...f, activeDaysWeek: e.target.value }))}
            error={errors.activeDaysWeek}
          />
          <Field
            id="goal-reminder"
            label="Daily check-in reminder (optional)"
            type="time"
            hint="Only on days you haven’t checked in yet."
            value={form.checkinReminder}
            onChange={(e) => setForm((f) => ({ ...f, checkinReminder: e.target.value }))}
            error={errors.checkinReminder}
          />
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending && <Spinner label="Saving" />}
            Save goals
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
