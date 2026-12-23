import { EmptyState } from '../components/EmptyState';
import { useEffect, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2, Target } from 'lucide-react';
import { todayLocal, type GoalDTO, type GoalPeriod } from '@sls/shared';
import { goalEntryInputSchema, goalInputSchema, goalPatchSchema } from '@sls/validation';
import {
  Badge,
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
  toast,
} from '@sls/ui';
import { PageHeader, dayLabel } from '../features/finance/finance-ui';
import { useFormErrors } from '../hooks/useFormErrors';
import { errorMessage } from '../services/api';
import { goalsApi, habitsApi } from '../services/endpoints';
import { queryKeys } from '../services/query-client';

type DialogState = { kind: 'goal'; goal: GoalDTO | null } | { kind: 'detail'; goal: GoalDTO };

const PERIOD_LABELS: Record<GoalPeriod, string> = {
  TOTAL: 'Overall',
  DAILY: 'Today',
  WEEKLY: 'This week',
};

const deadlineText = (g: GoalDTO) => {
  if (g.daysLeft === null) return null;
  if (g.daysLeft < 0) return `deadline passed ${dayLabel(g.deadline!)}`;
  if (g.daysLeft === 0) return 'due today';
  return `${g.daysLeft} ${g.daysLeft === 1 ? 'day' : 'days'} left`;
};

export function GoalsPage() {
  const qc = useQueryClient();
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const goals = useQuery({ queryKey: queryKeys.goals, queryFn: goalsApi.list });

  useEffect(() => {
    document.title = 'Goals · SOLO LIVING SCHEDULE';
  }, []);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.goalsAll });
    void qc.invalidateQueries({ queryKey: queryKeys.dashboard });
  };
  const active = goals.data?.items.filter((g) => !g.archived) ?? [];
  const archived = goals.data?.items.filter((g) => g.archived) ?? [];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Goals"
        subtitle="Targets for the day, the week, or overall, with the progress you record."
        actions={
          <Button onClick={() => setDialog({ kind: 'goal', goal: null })}>
            <Plus aria-hidden />
            New goal
          </Button>
        }
      />
      {goals.isPending && <Skeleton className="h-40" />}
      {goals.isError && <p className="text-sm text-destructive">{errorMessage(goals.error)}</p>}
      {goals.data && active.length === 0 && (
        <EmptyState Icon={Target} title="No goals yet">
          A goal can be overall (read 12 books this year), daily (8 glasses of water) or weekly
          (walk 10 km).
        </EmptyState>
      )}
      {active.length > 0 && (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-label="Goals">
          {active.map((g) => (
            <li
              key={g.id}
              className="glass flex flex-col gap-3 rounded-panel p-5"
              aria-label={g.title}
            >
              <div className="flex items-start gap-2">
                <button
                  type="button"
                  className="min-w-0 flex-1 text-left font-display text-base font-semibold hover:underline"
                  onClick={() => setDialog({ kind: 'detail', goal: g })}
                >
                  {g.title}
                </button>
                {g.reached && <Badge variant="success">Reached</Badge>}
              </div>
              <p className="text-sm">
                <span className="text-muted-foreground">{PERIOD_LABELS[g.period]}: </span>
                <span className="font-medium tabular">
                  {g.progress} of {g.target} {g.unit}
                </span>
              </p>
              <div
                role="progressbar"
                aria-label={`${g.title}: ${g.percent}%`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={g.percent}
                className="h-2 rounded-full bg-surface"
              >
                <div
                  className={
                    g.reached
                      ? 'h-full origin-left animate-grow-x rounded-full bg-success'
                      : 'h-full origin-left animate-grow-x rounded-full bg-azure'
                  }
                  style={{ width: `${g.percent}%` }}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                {[deadlineText(g), g.habitName && `counts each day of ${g.habitName}`]
                  .filter(Boolean)
                  .join(', ') || ' '}
              </p>
              <Button
                variant="outline"
                size="sm"
                className="mt-auto self-start"
                onClick={() => setDialog({ kind: 'detail', goal: g })}
              >
                Add progress
              </Button>
            </li>
          ))}
        </ul>
      )}
      {archived.length > 0 && (
        <section className="flex flex-col gap-2" aria-label="Archived goals">
          <h2 className="text-sm font-medium text-muted-foreground">Archived</h2>
          <ul className="glass flex flex-col divide-y divide-border rounded-panel px-5">
            {archived.map((g) => (
              <li key={g.id} className="flex items-center gap-3 py-2.5 text-sm">
                <span className="min-w-0 flex-1 truncate">{g.title}</span>
                <span className="text-muted-foreground tabular">
                  {g.progress} of {g.target} {g.unit}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setDialog({ kind: 'goal', goal: g })}
                >
                  Edit
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Dialog open={dialog !== null} onOpenChange={(open) => !open && setDialog(null)}>
        {dialog?.kind === 'goal' && (
          <GoalDialog goal={dialog.goal} onClose={() => setDialog(null)} onDone={refresh} />
        )}
        {dialog?.kind === 'detail' && (
          <GoalDetail
            goalId={dialog.goal.id}
            onClose={() => setDialog(null)}
            onChange={refresh}
            onEdit={(goal) => setDialog({ kind: 'goal', goal })}
          />
        )}
      </Dialog>
    </div>
  );
}

function GoalDetail({
  goalId,
  onClose,
  onChange,
  onEdit,
}: {
  goalId: string;
  onClose: () => void;
  onChange: () => void;
  onEdit: (goal: GoalDTO) => void;
}) {
  const qc = useQueryClient();
  const { errors, validate, fromServer } = useFormErrors();
  const detail = useQuery({
    queryKey: queryKeys.goal(goalId),
    queryFn: () => goalsApi.get(goalId),
  });
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayLocal());
  const [saving, setSaving] = useState(false);
  const after = (data: Awaited<ReturnType<typeof goalsApi.get>>) => {
    qc.setQueryData(queryKeys.goal(goalId), data);
    onChange();
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const input = validate(goalEntryInputSchema, { amount, date });
    if (!input) return;
    setSaving(true);
    try {
      after(await goalsApi.addEntry(goalId, input));
      setAmount('');
      toast.success('Progress added');
    } catch (err) {
      if (!fromServer(err)) toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  const d = detail.data;
  return (
    <DialogContent title={d?.goal.title ?? 'Goal'} size="md">
      <DialogBody className="flex flex-col gap-4">
        {!d && <Skeleton className="h-40" />}
        {d && (
          <>
            <p className="text-sm">
              <span className="text-muted-foreground">{PERIOD_LABELS[d.goal.period]}: </span>
              <span className="font-medium tabular">
                {d.goal.progress} of {d.goal.target} {d.goal.unit}
              </span>
              {d.goal.reached && (
                <Badge variant="success" className="ml-2">
                  Reached
                </Badge>
              )}
            </p>
            <form
              onSubmit={submit}
              noValidate
              className="grid grid-cols-[1fr_1fr_auto] items-end gap-2"
            >
              <Field
                id="entry-amount"
                label={`Amount (${d.goal.unit})`}
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                error={errors.amount}
              />
              <Field
                id="entry-date"
                type="date"
                label="Date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                error={errors.date}
              />
              <Button type="submit" disabled={saving}>
                {saving && <Spinner label="Saving" />}
                Add
              </Button>
            </form>
            {d.history.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <p className="text-sm font-medium">
                  {d.goal.period === 'DAILY' ? 'Recent days' : 'Recent weeks'}
                </p>
                <ul className="flex flex-col gap-1 text-sm">
                  {d.history.map((p) => (
                    <li key={p.from} className="flex justify-between gap-3">
                      <span className="text-muted-foreground">
                        {d.goal.period === 'DAILY'
                          ? dayLabel(p.from, { weekday: 'short', month: 'short', day: 'numeric' })
                          : `Week of ${dayLabel(p.from)}`}
                      </span>
                      <span className="tabular">
                        {p.progress} {d.goal.unit}
                        {p.reached && ' ✓'}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="flex flex-col gap-1.5">
              <p className="text-sm font-medium">Entries</p>
              {d.entries.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  None yet.
                  {d.goal.habitName && ` Days of ${d.goal.habitName} marked done also count.`}
                </p>
              ) : (
                <ul className="flex flex-col divide-y divide-border text-sm">
                  {d.entries.map((e) => (
                    <li key={e.id} className="flex items-center gap-3 py-1.5">
                      <span className="w-24 text-muted-foreground">{dayLabel(e.date)}</span>
                      <span className="flex-1 tabular">
                        {e.amount} {d.goal.unit}
                      </span>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Remove ${e.amount} ${d.goal.unit} on ${e.date}`}
                        onClick={async () => {
                          try {
                            after(await goalsApi.removeEntry(e.id));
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
            </div>
          </>
        )}
      </DialogBody>
      <DialogFooter>
        {d && (
          <Button variant="ghost" onClick={() => onEdit(d.goal)}>
            Edit goal
          </Button>
        )}
        <Button onClick={onClose}>Done</Button>
      </DialogFooter>
    </DialogContent>
  );
}

function GoalDialog({
  goal,
  onClose,
  onDone,
}: {
  goal: GoalDTO | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const { errors, validate, fromServer } = useFormErrors();
  const habits = useQuery({ queryKey: queryKeys.habits, queryFn: habitsApi.list });
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    title: goal?.title ?? '',
    unit: goal?.unit ?? '',
    target: goal?.target ?? '',
    period: goal?.period ?? ('TOTAL' as GoalPeriod),
    startDate: goal?.startDate ?? todayLocal(),
    deadline: goal?.deadline ?? '',
    habitId: goal?.habitId ?? '',
    notes: goal?.notes ?? '',
  });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const values = {
      ...form,
      deadline: form.period === 'TOTAL' ? form.deadline || null : null,
      habitId: form.habitId || null,
    };
    setSaving(true);
    try {
      if (goal) {
        const patch = validate(goalPatchSchema, values);
        if (!patch) return;
        await goalsApi.update(goal.id, patch);
        toast.success('Goal updated');
      } else {
        const input = validate(goalInputSchema, values);
        if (!input) return;
        await goalsApi.create(input);
        toast.success(`${input.title} added`);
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
    <DialogContent title={goal ? `Edit ${goal.title}` : 'New goal'} size="md">
      <form onSubmit={submit} noValidate className="contents">
        <DialogBody className="flex flex-col gap-4">
          <Field
            id="goal-title"
            label="Goal"
            placeholder="Walk 10 km"
            value={form.title}
            onChange={(e) => set('title', e.target.value)}
            error={errors.title}
          />
          <SegmentedControl
            label="Period"
            value={form.period}
            onValueChange={(v) => set('period', v)}
            options={[
              { value: 'TOTAL', label: 'Overall' },
              { value: 'DAILY', label: 'Each day' },
              { value: 'WEEKLY', label: 'Each week' },
            ]}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              id="goal-target"
              label="Target"
              inputMode="decimal"
              value={form.target}
              onChange={(e) => set('target', e.target.value)}
              error={errors.target}
            />
            <Field
              id="goal-unit"
              label="Unit"
              placeholder="km"
              value={form.unit}
              onChange={(e) => set('unit', e.target.value)}
              error={errors.unit}
            />
            <Field
              id="goal-start"
              type="date"
              label="Starting"
              value={form.startDate}
              onChange={(e) => set('startDate', e.target.value)}
              error={errors.startDate}
            />
            {form.period === 'TOTAL' && (
              <Field
                id="goal-deadline"
                type="date"
                label="Deadline (optional)"
                value={form.deadline}
                onChange={(e) => set('deadline', e.target.value)}
                error={errors.deadline}
              />
            )}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="goal-habit">Count a habit too (optional)</Label>
            <Select
              id="goal-habit"
              value={form.habitId}
              onChange={(e) => set('habitId', e.target.value)}
            >
              <option value="">No</option>
              {habits.data?.items
                .filter((h) => !h.archived || h.id === form.habitId)
                .map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name} (each done day counts as 1)
                  </option>
                ))}
            </Select>
            {errors.habitId && <p className="text-sm text-destructive">{errors.habitId}</p>}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="goal-notes">Notes (optional)</Label>
            <Textarea
              id="goal-notes"
              value={form.notes}
              onChange={(e) => set('notes', e.target.value)}
            />
          </div>
        </DialogBody>
        <DialogFooter className="flex-wrap justify-between gap-2">
          {goal ? (
            <div className="flex gap-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() =>
                  act(
                    () => goalsApi.update(goal.id, { archived: !goal.archived }),
                    goal.archived ? 'Goal restored' : 'Goal archived',
                  )
                }
              >
                {goal.archived ? 'Restore' : 'Archive'}
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={() => act(() => goalsApi.remove(goal.id), 'Goal deleted')}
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
              {goal ? 'Save goal' : 'Add goal'}
            </Button>
          </div>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
