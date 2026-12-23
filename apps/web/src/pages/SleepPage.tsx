import { NightHero, SleepTimeline } from '../features/sleep/night';
import { LightsOut, PillowStack } from '../features/sleep/SleepWeek';
import { useNewFromLink } from '../hooks/useNewFromLink';
import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Moon, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import {
  ROOM_CONDITIONS,
  ROOM_CONDITION_LABELS,
  SLEEP_INTEGRATIONS,
  addDays,
  computeSleepSession,
  formatSleepMinutes,
  isLocalTime,
  todayLocal,
  type RoomCondition,
  type SleepGoalDTO,
  type SleepLogDTO,
  type SleepReminderKind,
} from '@sls/shared';
import { sleepGoalSchema, sleepLogInputSchema, sleepReminderInputSchema } from '@sls/validation';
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
  Switch,
  Textarea,
  ToggleChips,
  toast,
} from '@sls/ui';
import { PageHeader, dayLabel } from '../features/finance/finance-ui';
import { SleepBars, WeeklyAverages, clock, hm } from '../features/sleep/sleep-ui';
import { useFormErrors } from '../hooks/useFormErrors';
import { errorMessage } from '../services/api';
import { schedulesApi, sleepApi } from '../services/endpoints';
import { queryKeys } from '../services/query-client';

const WEEKDAYS = [
  { value: '1', label: 'Mon', ariaLabel: 'Monday' },
  { value: '2', label: 'Tue', ariaLabel: 'Tuesday' },
  { value: '3', label: 'Wed', ariaLabel: 'Wednesday' },
  { value: '4', label: 'Thu', ariaLabel: 'Thursday' },
  { value: '5', label: 'Fri', ariaLabel: 'Friday' },
  { value: '6', label: 'Sat', ariaLabel: 'Saturday' },
  { value: '0', label: 'Sun', ariaLabel: 'Sunday' },
];
const REMINDER_LABELS: Record<SleepReminderKind, string> = {
  BEDTIME: 'Bedtime',
  WIND_DOWN: 'Wind down',
  WAKE_UP: 'Wake up',
};

type DialogState = { kind: 'night'; log: SleepLogDTO | null };

export function SleepPage() {
  const qc = useQueryClient();
  const [dialog, setDialog] = useState<DialogState | null>(null);
  useNewFromLink(() => setDialog({ kind: 'night', log: null }));
  const analytics = useQuery({ queryKey: queryKeys.sleepAnalytics, queryFn: sleepApi.analytics });
  const logs = useQuery({ queryKey: queryKeys.sleepLogs, queryFn: () => sleepApi.logs() });

  useEffect(() => {
    document.title = 'Sleep Tracker · SOLO LIVING SCHEDULE';
  }, []);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.sleepAll });
    void qc.invalidateQueries({ queryKey: queryKeys.dashboard });
  };
  const a = analytics.data;
  // The moon shows last night until another pillow is picked.
  const [picked, setPicked] = useState<string | null>(null);
  const week = a?.days.slice(-7) ?? [];
  const chosen = week.find((d) => d.date === picked && d.sleepMinutes !== null);
  const night = chosen
    ? { date: chosen.date, sleepMinutes: chosen.sleepMinutes! }
    : (a?.lastNight ?? null);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Sleep Tracker"
        subtitle="Your nights as you record them. These figures describe your records; they are not a diagnosis."
        actions={
          <Button onClick={() => setDialog({ kind: 'night', log: null })}>
            <Plus aria-hidden />
            Log a night
          </Button>
        }
      />
      {analytics.isError && (
        <p className="text-sm text-destructive">{errorMessage(analytics.error)}</p>
      )}
      {!a && <Skeleton className="h-40" />}
      {a && (
        <>
          <NightHero
            night={night}
            isLastNight={night?.date === a.lastNight?.date}
            log={logs.data?.items.find((l) => l.date === night?.date) ?? null}
            goalMinutes={a.goal.durationMinutes}
            onLog={() => setDialog({ kind: 'night', log: null })}
          />
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <section aria-labelledby="sleep-week" className="glass rounded-panel p-5">
              <h2 id="sleep-week" className="mb-4 font-display text-lg font-semibold">
                Your week in pillows
              </h2>
              <PillowStack days={week} selected={night?.date ?? null} onSelect={setPicked} />
            </section>
            <section aria-labelledby="tonight" className="glass rounded-panel p-5">
              <h2 id="tonight" className="mb-4 font-display text-lg font-semibold">
                Tonight
              </h2>
              <LightsOut
                key={a.goalSettings.wakeTime}
                goalMinutes={a.goal.durationMinutes}
                usualWake={a.goalSettings.wakeTime ?? a.consistency.avgWakeTime}
              />
            </section>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat
              label="Last night"
              value={a.lastNight ? hm(a.lastNight.sleepMinutes) : 'Not logged'}
              detail={
                a.lastNight
                  ? `${hm(a.lastNight.inBedMinutes)} in bed${a.lastNight.quality ? `, quality ${a.lastNight.quality}/5` : ''}`
                  : 'Log how you slept to see it here.'
              }
            />
            <Stat
              label="7-day average"
              value={a.week.avgSleepMinutes === null ? '–' : hm(a.week.avgSleepMinutes)}
              detail={
                a.week.nights === 0
                  ? 'No nights in the last 7 days.'
                  : `${a.week.nights} of 7 nights recorded${
                      a.previousWeek.avgSleepMinutes !== null
                        ? `; the week before, ${hm(a.previousWeek.avgSleepMinutes)}`
                        : ''
                    }`
              }
            />
            <Stat
              label="Sleep goal"
              value={
                a.goal.durationMinutes === null
                  ? 'Not set'
                  : `${a.goal.nightsMet} of ${a.goal.nightsLogged} nights`
              }
              detail={
                a.goal.durationMinutes === null
                  ? 'Set a goal below.'
                  : `at least ${formatSleepMinutes(a.goal.durationMinutes)}${
                      a.goal.onScheduleNights !== null
                        ? `; ${a.goal.onScheduleNights} within 30 minutes of your planned times`
                        : ''
                    }`
              }
            />
            <Stat
              label="Consistency (14 nights)"
              value={
                a.consistency.bedtimeSpreadMinutes === null
                  ? '–'
                  : `±${a.consistency.bedtimeSpreadMinutes} min`
              }
              detail={
                a.consistency.avgBedtime === null
                  ? 'Needs at least 3 nights.'
                  : `Bedtime around ${clock(a.consistency.avgBedtime)}, waking around ${clock(a.consistency.avgWakeTime)} (±${a.consistency.wakeSpreadMinutes} min)`
              }
            />
          </div>

          {logs.data && logs.data.items.length > 0 && (
            <section
              id="sleep-times"
              aria-labelledby="sleep-times-heading"
              className="glass scroll-mt-36 rounded-panel p-5"
            >
              <h2 id="sleep-times-heading" className="font-display text-lg font-semibold">
                When you slept
              </h2>
              <p className="mt-1 mb-5 text-sm text-muted-foreground">
                Bedtime to waking, for your last {Math.min(14, logs.data.items.length)}{' '}
                {logs.data.items.length === 1 ? 'recorded night' : 'recorded nights'}.
              </p>
              <SleepTimeline logs={logs.data.items} />
            </section>
          )}

          <section
            id="sleep-30"
            className="glass flex scroll-mt-36 flex-col gap-4 rounded-panel p-5"
            aria-label="Last 30 days"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-display text-lg font-semibold">Last 30 days</h2>
              <p className="text-sm text-muted-foreground">
                {a.missingDays > 0
                  ? `${a.missingDays} of the last 14 days have no record, so averages leave them out.`
                  : 'Every one of the last 14 days is recorded.'}
              </p>
            </div>
            <SleepBars days={a.days} goalMinutes={a.goal.durationMinutes} />
            <h3 className="font-display text-base font-semibold">Weekly averages</h3>
            <WeeklyAverages weeks={a.weeks} />
            {a.week.avgQuality !== null && (
              <p className="text-sm text-muted-foreground">
                Average quality this week {a.week.avgQuality}/5
                {a.previousWeek.avgQuality !== null &&
                  `, the week before ${a.previousWeek.avgQuality}/5`}
                {a.week.avgEnergy !== null && `. Morning energy ${a.week.avgEnergy}/5`}.
              </p>
            )}
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <section
              className="glass flex flex-col gap-3 rounded-panel p-5"
              aria-label="Patterns in your records"
            >
              <h2 className="font-display text-lg font-semibold">Patterns in your records</h2>
              {a.observations.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Record factors such as caffeine, screens or stress with your nights. Once a factor
                  has at least three nights with it and three without, in the last 60 days, the
                  difference shows here.
                </p>
              ) : (
                <ul className="flex flex-col gap-3 text-sm">
                  {a.observations.map((o) => (
                    <li key={o.factor}>
                      On {o.label} you slept {hm(o.withAvgSleepMinutes)} on average ({o.withNights}{' '}
                      nights), against {hm(o.withoutAvgSleepMinutes)} on other nights (
                      {o.withoutNights}).
                      {o.withAvgQuality !== null &&
                        o.withoutAvgQuality !== null &&
                        ` Quality ${o.withAvgQuality} against ${o.withoutAvgQuality}.`}
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-muted-foreground">
                These are observations from what you recorded, not causes. Many things change from
                night to night at once.
              </p>
            </section>
            <section className="glass flex flex-col gap-3 rounded-panel p-5" aria-label="Naps">
              <h2 className="font-display text-lg font-semibold">Naps, last 14 days</h2>
              {a.naps.length === 0 ? (
                <p className="text-sm text-muted-foreground">No naps recorded.</p>
              ) : (
                <ul className="flex flex-col gap-1 text-sm">
                  {a.naps.map((n) => (
                    <li key={n.date} className="flex justify-between">
                      <span className="text-muted-foreground">
                        {dayLabel(n.date, { weekday: 'short', month: 'short', day: 'numeric' })}
                      </span>
                      <span className="tabular">{hm(n.minutes)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <GoalPanel goal={a.goalSettings} onDone={refresh} />
        </>
      )}

      <section
        id="sleep-nights"
        className="glass flex scroll-mt-36 flex-col gap-3 rounded-panel p-5"
        aria-label="Recorded nights"
      >
        <h2 className="font-display text-lg font-semibold">Recorded nights</h2>
        {logs.isPending && <Skeleton className="h-24" />}
        {logs.data && logs.data.items.length === 0 && (
          <p className="text-sm text-muted-foreground">No nights recorded in the last 60 days.</p>
        )}
        {logs.data && logs.data.items.length > 0 && (
          <ul className="flex flex-col divide-y divide-border">
            {logs.data.items.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">
                    {dayLabel(l.date, { weekday: 'short', month: 'short', day: 'numeric' })}
                    {l.source === 'IMPORT' && (
                      <Badge variant="outline" className="ml-2">
                        Imported
                      </Badge>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground tabular">
                    {clock(l.bedtime)} to {clock(l.wakeTime)}, {hm(l.inBedMinutes)} in bed,{' '}
                    {hm(l.sleepMinutes)} estimated sleep
                    {l.quality !== null && `, quality ${l.quality}/5`}
                    {l.awakenings !== null && `, woke ${l.awakenings}×`}
                  </p>
                  {l.stages && (
                    <p className="text-xs text-muted-foreground tabular">
                      From the imported file: REM {hm(l.stages.remMinutes)}, deep{' '}
                      {hm(l.stages.deepMinutes)}, light {hm(l.stages.lightMinutes)}
                    </p>
                  )}
                </div>
                <div className="flex">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Edit the night of ${l.date}`}
                    onClick={() => setDialog({ kind: 'night', log: l })}
                  >
                    <Pencil aria-hidden />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Delete the night of ${l.date}`}
                    onClick={async () => {
                      try {
                        await sleepApi.remove(l.id);
                        toast.success('Night deleted');
                        refresh();
                      } catch (err) {
                        toast.error(errorMessage(err));
                      }
                    }}
                  >
                    <Trash2 aria-hidden />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <RemindersPanel onDone={refresh} />
        <ImportPanel onDone={refresh} />
      </div>

      <Dialog open={dialog !== null} onOpenChange={(open) => !open && setDialog(null)}>
        {dialog?.kind === 'night' && (
          <NightDialog log={dialog.log} onClose={() => setDialog(null)} onDone={refresh} />
        )}
      </Dialog>
    </div>
  );
}

function Stat({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <section className="glass-spot tilt flex flex-col gap-1 rounded-panel p-5" aria-label={label}>
      <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
        {label === 'Last night' && <Moon aria-hidden className="size-4" />}
        {label}
      </p>
      <p className="font-display text-3xl font-semibold tracking-[-0.02em] tabular">{value}</p>
      <p className="text-xs text-muted-foreground">{detail}</p>
    </section>
  );
}

// ── Log a night ──────────────────────────────────────────────────────────────

const optInt = (v: string) => (v.trim() === '' ? null : Number(v));

function NightDialog({
  log,
  onClose,
  onDone,
}: {
  log: SleepLogDTO | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const { errors, validate, fromServer } = useFormErrors();
  const [saving, setSaving] = useState(false);
  const f = log?.factors;
  const [form, setForm] = useState({
    date: log?.date ?? todayLocal(),
    bedtime: log?.bedtime ?? '23:00',
    asleepTime: log?.asleepTime ?? '',
    wakeTime: log?.wakeTime ?? '07:00',
    awakeMinutes: log?.awakeMinutes?.toString() ?? '',
    awakenings: log?.awakenings?.toString() ?? '',
    napMinutes: log?.napMinutes?.toString() ?? '',
    quality: log?.quality?.toString() ?? '',
    energy: log?.energy?.toString() ?? '',
    notes: log?.notes ?? '',
    caffeineCups: f?.caffeineCups?.toString() ?? '',
    exerciseMinutes: f?.exerciseMinutes?.toString() ?? '',
    stress: f?.stress?.toString() ?? '',
    screenMinutes: f?.screenMinutes?.toString() ?? '',
    lateMeal: f?.lateMeal === null || f?.lateMeal === undefined ? '' : f.lateMeal ? 'yes' : 'no',
    room: (f?.room ?? []) as string[],
    alcoholDrinks: f?.alcoholDrinks?.toString() ?? '',
  });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((s) => ({ ...s, [k]: v }));

  const preview =
    isLocalTime(form.bedtime) &&
    isLocalTime(form.wakeTime) &&
    (form.asleepTime === '' || isLocalTime(form.asleepTime))
      ? computeSleepSession(
          {
            date: form.date,
            bedtime: form.bedtime,
            asleepTime: form.asleepTime || null,
            wakeTime: form.wakeTime,
            awakeMinutes: optInt(form.awakeMinutes),
          },
          'Asia/Manila',
        )
      : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const values = {
      date: form.date,
      bedtime: form.bedtime,
      asleepTime: form.asleepTime || null,
      wakeTime: form.wakeTime,
      awakeMinutes: optInt(form.awakeMinutes),
      awakenings: optInt(form.awakenings),
      napMinutes: optInt(form.napMinutes),
      quality: optInt(form.quality),
      energy: optInt(form.energy),
      notes: form.notes,
      factors: {
        caffeineCups: optInt(form.caffeineCups),
        exerciseMinutes: optInt(form.exerciseMinutes),
        stress: optInt(form.stress),
        screenMinutes: optInt(form.screenMinutes),
        lateMeal: form.lateMeal === '' ? null : form.lateMeal === 'yes',
        room: form.room.length ? (form.room as RoomCondition[]) : null,
        alcoholDrinks: optInt(form.alcoholDrinks),
      },
    };
    const input = validate(sleepLogInputSchema, values);
    if (!input) return;
    setSaving(true);
    try {
      if (log) await sleepApi.update(log.id, input);
      else await sleepApi.create(input);
      toast.success(log ? 'Night updated' : 'Night recorded');
      onDone();
      onClose();
    } catch (err) {
      if (!fromServer(err)) toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const rating = (key: 'quality' | 'energy', label: string, low: string, high: string) => (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium">{label}</span>
      <SegmentedControl
        label={label}
        value={form[key] || 'none'}
        onValueChange={(v) => set(key, v === 'none' ? '' : v)}
        options={[
          { value: 'none', label: '–' },
          ...['1', '2', '3', '4', '5'].map((n) => ({ value: n, label: n })),
        ]}
      />
      <span className="text-xs text-muted-foreground">
        1 {low}, 5 {high}
      </span>
      {errors[key] && <p className="text-sm text-destructive">{errors[key]}</p>}
    </div>
  );

  return (
    <DialogContent title={log ? 'Edit night' : 'Log a night'} size="lg">
      <form onSubmit={submit} noValidate className="contents">
        <DialogBody className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-4">
            <Field
              id="sleep-date"
              type="date"
              label="Woke up on"
              value={form.date}
              max={todayLocal()}
              onChange={(e) => set('date', e.target.value)}
              error={errors.date}
            />
            <Field
              id="sleep-bed"
              type="time"
              label="Went to bed"
              value={form.bedtime}
              onChange={(e) => set('bedtime', e.target.value)}
              error={errors.bedtime}
            />
            <Field
              id="sleep-asleep"
              type="time"
              label="Fell asleep (estimate)"
              value={form.asleepTime}
              onChange={(e) => set('asleepTime', e.target.value)}
              error={errors.asleepTime}
            />
            <Field
              id="sleep-wake"
              type="time"
              label="Woke up"
              value={form.wakeTime}
              onChange={(e) => set('wakeTime', e.target.value)}
              error={errors.wakeTime}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field
              id="sleep-awakenings"
              label="Times woken in the night"
              inputMode="numeric"
              value={form.awakenings}
              onChange={(e) => set('awakenings', e.target.value)}
              error={errors.awakenings}
            />
            <Field
              id="sleep-awake"
              label="Minutes awake in the night"
              inputMode="numeric"
              value={form.awakeMinutes}
              onChange={(e) => set('awakeMinutes', e.target.value)}
              error={errors.awakeMinutes}
            />
            <Field
              id="sleep-nap"
              label="Nap that day (minutes)"
              inputMode="numeric"
              value={form.napMinutes}
              onChange={(e) => set('napMinutes', e.target.value)}
              error={errors.napMinutes}
            />
          </div>
          <p className="text-sm" aria-live="polite">
            {preview?.ok ? (
              <>
                <span className="font-medium tabular">{hm(preview.session.inBedMinutes)}</span>{' '}
                <span className="text-muted-foreground">in bed,</span>{' '}
                <span className="font-medium tabular">{hm(preview.session.sleepMinutes)}</span>{' '}
                <span className="text-muted-foreground">estimated sleep</span>
              </>
            ) : (
              <span className="text-muted-foreground">
                {preview && !preview.ok ? preview.message : 'Enter the times to see the durations.'}
              </span>
            )}
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            {rating('quality', 'Sleep quality', 'poor', 'very good')}
            {rating('energy', 'Morning energy', 'exhausted', 'full of energy')}
          </div>
          <fieldset className="flex flex-col gap-3 rounded-control border border-border p-3">
            <legend className="px-1 text-sm font-medium">Factors (all optional)</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field
                id="f-caffeine"
                label="Caffeinated drinks"
                inputMode="numeric"
                value={form.caffeineCups}
                onChange={(e) => set('caffeineCups', e.target.value)}
                error={errors['factors.caffeineCups']}
              />
              <Field
                id="f-exercise"
                label="Exercise (minutes)"
                inputMode="numeric"
                value={form.exerciseMinutes}
                onChange={(e) => set('exerciseMinutes', e.target.value)}
                error={errors['factors.exerciseMinutes']}
              />
              <Field
                id="f-screens"
                label="Screens before bed (minutes)"
                inputMode="numeric"
                value={form.screenMinutes}
                onChange={(e) => set('screenMinutes', e.target.value)}
                error={errors['factors.screenMinutes']}
              />
              <div className="flex flex-col gap-2">
                <Label htmlFor="f-stress">Stress (1 to 5)</Label>
                <Select
                  id="f-stress"
                  value={form.stress}
                  onChange={(e) => set('stress', e.target.value)}
                >
                  <option value="">Not recorded</option>
                  {['1', '2', '3', '4', '5'].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="f-late">Late meal</Label>
                <Select
                  id="f-late"
                  value={form.lateMeal}
                  onChange={(e) => set('lateMeal', e.target.value)}
                >
                  <option value="">Not recorded</option>
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </Select>
              </div>
              <Field
                id="f-alcohol"
                label="Alcoholic drinks (if you want to record it)"
                inputMode="numeric"
                value={form.alcoholDrinks}
                onChange={(e) => set('alcoholDrinks', e.target.value)}
                error={errors['factors.alcoholDrinks']}
              />
            </div>
            <div className="flex flex-col gap-2">
              <span className="text-sm">Room</span>
              <ToggleChips
                label="Room conditions"
                values={form.room}
                onValuesChange={(v) => set('room', v)}
                options={ROOM_CONDITIONS.map((r) => ({
                  value: r,
                  label: ROOM_CONDITION_LABELS[r],
                }))}
              />
            </div>
          </fieldset>
          <div className="flex flex-col gap-2">
            <Label htmlFor="sleep-notes">Notes</Label>
            <Textarea
              id="sleep-notes"
              value={form.notes}
              onChange={(e) => set('notes', e.target.value)}
            />
            {errors.notes && <p className="text-sm text-destructive">{errors.notes}</p>}
          </div>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving && <Spinner label="Saving" />}
            {log ? 'Save night' : 'Record night'}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

// ── Goal, routines, reminders, imports ───────────────────────────────────────

function GoalPanel({ goal, onDone }: { goal: SleepGoalDTO; onDone: () => void }) {
  const { errors, validate, fromServer } = useFormErrors();
  const today = todayLocal();
  const [form, setForm] = useState({
    bedtime: goal.bedtime ?? '',
    wakeTime: goal.wakeTime ?? '',
    hours: goal.durationMinutes === null ? '' : String(goal.durationMinutes / 60),
    windDownRoutineId: goal.windDownRoutineId ?? '',
    wakeRoutineId: goal.wakeRoutineId ?? '',
  });
  const [saving, setSaving] = useState(false);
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
  const options = (current: string, title: string | null) => (
    <>
      <option value="">None</option>
      {current && !routines.some(([id]) => id === current) && title && (
        <option value={current}>{title}</option>
      )}
      {routines.map(([id, t]) => (
        <option key={id} value={id}>
          {t}
        </option>
      ))}
    </>
  );
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const hours = form.hours.trim() === '' ? null : Number(form.hours);
    const input = validate(sleepGoalSchema, {
      bedtime: form.bedtime || null,
      wakeTime: form.wakeTime || null,
      durationMinutes:
        hours === null || Number.isNaN(hours)
          ? hours === null
            ? null
            : -1
          : Math.round(hours * 60),
      windDownRoutineId: form.windDownRoutineId || null,
      wakeRoutineId: form.wakeRoutineId || null,
    });
    if (!input) return;
    setSaving(true);
    try {
      await sleepApi.setGoal(input);
      toast.success('Sleep goal saved');
      onDone();
    } catch (err) {
      if (!fromServer(err)) toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  return (
    <section
      className="glass flex flex-col gap-4 rounded-panel p-5"
      aria-label="Sleep goal and routines"
    >
      <h2 className="font-display text-lg font-semibold">Goal and routines</h2>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field
            id="goal-bed"
            type="time"
            label="Planned bedtime"
            value={form.bedtime}
            onChange={(e) => setForm({ ...form, bedtime: e.target.value })}
            error={errors.bedtime}
          />
          <Field
            id="goal-wake"
            type="time"
            label="Planned wake-up"
            value={form.wakeTime}
            onChange={(e) => setForm({ ...form, wakeTime: e.target.value })}
            error={errors.wakeTime}
          />
          <Field
            id="goal-hours"
            label="Sleep goal (hours)"
            inputMode="decimal"
            placeholder="7.5"
            value={form.hours}
            onChange={(e) => setForm({ ...form, hours: e.target.value })}
            error={errors.durationMinutes}
          />
          <div className="flex flex-col gap-2">
            <Label htmlFor="goal-winddown">Wind-down routine</Label>
            <Select
              id="goal-winddown"
              value={form.windDownRoutineId}
              onChange={(e) => setForm({ ...form, windDownRoutineId: e.target.value })}
            >
              {options(form.windDownRoutineId, goal.windDownRoutineTitle)}
            </Select>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="goal-wakeroutine">Wake-up routine</Label>
            <Select
              id="goal-wakeroutine"
              value={form.wakeRoutineId}
              onChange={(e) => setForm({ ...form, wakeRoutineId: e.target.value })}
            >
              {options(form.wakeRoutineId, goal.wakeRoutineTitle)}
            </Select>
          </div>
          <div className="flex items-end">
            <Button type="submit" disabled={saving}>
              {saving && <Spinner label="Saving" />}
              Save goal
            </Button>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Routines are made in the{' '}
          <Link to="/schedule" className="text-primary underline-offset-4 hover:underline">
            Daily Schedule
          </Link>{' '}
          (Routines tab), where you tick off their steps each day. The goal is yours to choose; the
          app does not recommend a number.
        </p>
      </form>
    </section>
  );
}

function RemindersPanel({ onDone }: { onDone: () => void }) {
  const qc = useQueryClient();
  const { errors, validate, fromServer } = useFormErrors();
  const reminders = useQuery({ queryKey: queryKeys.sleepReminders, queryFn: sleepApi.reminders });
  const [form, setForm] = useState({
    kind: 'BEDTIME' as SleepReminderKind,
    time: '22:30',
    weekdays: [] as string[],
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.sleepReminders });
    onDone();
  };
  const add = async (e: FormEvent) => {
    e.preventDefault();
    const input = validate(sleepReminderInputSchema, {
      kind: form.kind,
      time: form.time,
      weekdays: form.weekdays.map(Number),
      enabled: true,
    });
    if (!input) return;
    try {
      await sleepApi.addReminder(input);
      toast.success(`${REMINDER_LABELS[input.kind]} reminder added`);
      refresh();
    } catch (err) {
      if (!fromServer(err)) toast.error(errorMessage(err));
    }
  };
  return (
    <section className="glass flex flex-col gap-3 rounded-panel p-5" aria-label="Sleep reminders">
      <h2 className="font-display text-lg font-semibold">Reminders</h2>
      {reminders.data && reminders.data.items.length === 0 && (
        <p className="text-sm text-muted-foreground">No sleep reminders yet.</p>
      )}
      {reminders.data && reminders.data.items.length > 0 && (
        <ul className="flex flex-col divide-y divide-border">
          {reminders.data.items.map((r) => (
            <li key={r.id} className="flex items-center gap-3 py-2 text-sm">
              <span className="min-w-0 flex-1">
                {REMINDER_LABELS[r.kind]} at {clock(r.time)}
                <span className="text-muted-foreground">
                  ,{' '}
                  {r.weekdays.length === 0 || r.weekdays.length === 7
                    ? 'every day'
                    : WEEKDAYS.filter((d) => r.weekdays.includes(Number(d.value)))
                        .map((d) => d.label)
                        .join(', ')}
                </span>
              </span>
              <Switch
                checked={r.enabled}
                aria-label={`${REMINDER_LABELS[r.kind]} reminder at ${r.time} on`}
                onCheckedChange={async (enabled) => {
                  try {
                    await sleepApi.updateReminder(r.id, { enabled });
                    refresh();
                  } catch (err) {
                    toast.error(errorMessage(err));
                  }
                }}
              />
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Delete the ${REMINDER_LABELS[r.kind].toLowerCase()} reminder at ${r.time}`}
                onClick={async () => {
                  try {
                    await sleepApi.removeReminder(r.id);
                    refresh();
                  } catch (err) {
                    toast.error(errorMessage(err));
                  }
                }}
              >
                <Trash2 aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add} noValidate className="flex flex-col gap-3 border-t border-border pt-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <Label htmlFor="rem-kind">Reminder</Label>
            <Select
              id="rem-kind"
              value={form.kind}
              onChange={(e) => setForm({ ...form, kind: e.target.value as SleepReminderKind })}
            >
              {(['WIND_DOWN', 'BEDTIME', 'WAKE_UP'] as const).map((k) => (
                <option key={k} value={k}>
                  {REMINDER_LABELS[k]}
                </option>
              ))}
            </Select>
          </div>
          <Field
            id="rem-time"
            type="time"
            label="Time"
            value={form.time}
            onChange={(e) => setForm({ ...form, time: e.target.value })}
            error={errors.time}
          />
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-sm">Days (none chosen = every day)</span>
          <ToggleChips
            label="Reminder days"
            values={form.weekdays}
            onValuesChange={(v) => setForm({ ...form, weekdays: v })}
            options={WEEKDAYS}
          />
        </div>
        <Button type="submit" variant="outline" className="self-start">
          <Plus aria-hidden />
          Add reminder
        </Button>
      </form>
    </section>
  );
}

function ImportPanel({ onDone }: { onDone: () => void }) {
  const qc = useQueryClient();
  const imports = useQuery({ queryKey: queryKeys.sleepImports, queryFn: sleepApi.imports });
  const [sourceName, setSourceName] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string[] | null>(null);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.sleepImports });
    onDone();
  };
  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 1_000_000) {
      toast.error('That file is larger than 1 MB');
      return;
    }
    setBusy(true);
    try {
      const res = await sleepApi.importCsv({
        sourceName: sourceName.trim() || 'CSV file',
        fileName: file.name.slice(0, 200),
        content: await file.text(),
      });
      setResult([
        `${res.created} ${res.created === 1 ? 'night' : 'nights'} imported.`,
        ...res.skipped.map((s) => `Row ${s.row} skipped: ${s.reason}.`),
      ]);
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="glass flex flex-col gap-3 rounded-panel p-5" aria-label="Import sleep data">
      <h2 className="font-display text-lg font-semibold">Import</h2>
      <ul className="flex flex-col gap-1 text-sm">
        {SLEEP_INTEGRATIONS.map((i) => (
          <li key={i.id} className="flex items-center justify-between gap-2">
            <span>{i.name}</span>
            {i.available ? (
              <Badge variant="success">Available</Badge>
            ) : (
              <Badge variant="muted">Not available yet</Badge>
            )}
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">
        A CSV with a header row: <code>date</code> (the wake-up date), <code>bedtime</code>,{' '}
        <code>wake</code>, and optionally <code>asleep</code>, <code>awakenings</code>,{' '}
        <code>awake_minutes</code>, <code>quality</code>, <code>rem_minutes</code>,{' '}
        <code>deep_minutes</code>, <code>light_minutes</code>, <code>notes</code>. Sleep stages are
        shown only when the file has them. Dates already recorded are skipped, never overwritten.
      </p>
      <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
        <Field
          id="import-source"
          label="Where the file came from"
          placeholder="My watch's app"
          value={sourceName}
          onChange={(e) => setSourceName(e.target.value)}
        />
        <Button asChild variant="outline" disabled={busy}>
          <label className="cursor-pointer">
            {busy ? <Spinner label="Importing" /> : <Upload aria-hidden />}
            Choose CSV file
            <Input
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              aria-label="Sleep CSV file"
              onChange={onFile}
            />
          </label>
        </Button>
      </div>
      {result && (
        <ul className="flex flex-col gap-1 text-sm" role="status">
          {result.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      {imports.data && imports.data.items.length > 0 && (
        <ul className="flex flex-col divide-y divide-border border-t border-border pt-2">
          {imports.data.items.map((i) => (
            <li key={i.id} className="flex items-center gap-3 py-2 text-sm">
              <span className="min-w-0 flex-1 truncate">
                {i.sourceName}: {i.fileName}
                <span className="text-muted-foreground">, {i.records} nights</span>
              </span>
              <Button
                variant="ghost"
                size="sm"
                onClick={async () => {
                  try {
                    await sleepApi.removeImport(i.id);
                    toast.success('Import and its nights deleted');
                    refresh();
                  } catch (err) {
                    toast.error(errorMessage(err));
                  }
                }}
              >
                Delete import and its nights
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
