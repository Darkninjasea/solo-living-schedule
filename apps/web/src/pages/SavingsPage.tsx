import { ProgressRing } from '../components/ProgressRing';
import { EmptyState } from '../components/EmptyState';
import { useEffect, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  History,
  Minus,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
  TriangleAlert,
  PiggyBank,
} from 'lucide-react';
import {
  SAVINGS_MILESTONES,
  todayLocal,
  type SavingsEntryType,
  type SavingsGoalDTO,
} from '@sls/shared';
import { savingsEntryInputSchema, savingsGoalInputSchema } from '@sls/validation';
import {
  Alert,
  Badge,
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Field,
  SegmentedControl,
  Skeleton,
  Spinner,
  Switch,
  cn,
  toast,
} from '@sls/ui';
import { PageHeader, dayLabel, peso, refreshFinance } from '../features/finance/finance-ui';
import { useFormErrors } from '../hooks/useFormErrors';
import { errorMessage } from '../services/api';
import { savingsApi } from '../services/endpoints';
import { queryKeys } from '../services/query-client';

type DialogState =
  | { kind: 'goal'; goal: SavingsGoalDTO | null }
  | { kind: 'entry'; goal: SavingsGoalDTO; type: SavingsEntryType }
  | { kind: 'history'; goal: SavingsGoalDTO };

export function SavingsPage() {
  const qc = useQueryClient();
  const [showArchived, setShowArchived] = useState(false);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const goals = useQuery({
    queryKey: queryKeys.savingsGoals(false),
    queryFn: () => savingsApi.goals(false),
  });
  const archived = useQuery({
    queryKey: queryKeys.savingsGoals(true),
    queryFn: () => savingsApi.goals(true),
    enabled: showArchived,
  });

  useEffect(() => {
    document.title = 'Savings · SOLO LIVING SCHEDULE';
  }, []);

  const act = async (work: () => Promise<unknown>, message: string) => {
    try {
      await work();
      toast.success(message);
      refreshFinance(qc);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const card = (g: SavingsGoalDTO) => (
    <li key={g.id} className="glass-spot tilt flex flex-col gap-3 rounded-panel p-5">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-base font-semibold">{g.name}</h3>
          {g.isEmergencyFund && (
            <Badge variant="outline" className="mt-1">
              <ShieldCheck aria-hidden className="size-3.5" /> Emergency fund
            </Badge>
          )}
          {g.targetDate && (
            <p className="text-sm text-muted-foreground">
              By {dayLabel(g.targetDate, { month: 'long', day: 'numeric', year: 'numeric' })}
            </p>
          )}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={`More for ${g.name}`}>
              <MoreHorizontal aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => setDialog({ kind: 'history', goal: g })}>
              <History aria-hidden /> History
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setDialog({ kind: 'goal', goal: g })}>
              <Pencil aria-hidden /> Edit
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() =>
                act(
                  () => savingsApi.update(g.id, { archived: !g.archived }),
                  g.archived ? 'Goal restored' : 'Goal archived',
                )
              }
            >
              {g.archived ? <RotateCcw aria-hidden /> : <Archive aria-hidden />}{' '}
              {g.archived ? 'Restore' : 'Archive'}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => act(() => savingsApi.remove(g.id), 'Goal deleted')}>
              <Trash2 aria-hidden /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="flex items-center gap-5">
        {g.targetAmount && (
          <ProgressRing
            percent={g.percent ?? 0}
            label={`${g.name}: share of the target saved`}
            className="w-24 shrink-0"
          >
            <span className="font-display text-lg font-semibold tabular">{g.percent ?? 0}%</span>
          </ProgressRing>
        )}
        <p className="min-w-0">
          <span className="block font-display text-2xl font-semibold tracking-[-0.03em] tabular">
            {peso(g.balance)}
          </span>
          {g.targetAmount && (
            <span className="text-sm text-muted-foreground"> of {peso(g.targetAmount)}</span>
          )}
        </p>
      </div>
      {g.targetAmount && (
        <>
          <ol className="grid grid-cols-4 gap-1.5" aria-hidden>
            {SAVINGS_MILESTONES.map((m) => (
              <li
                key={m}
                className={cn(
                  'h-1 rounded-full',
                  (g.percent ?? 0) >= m
                    ? 'bg-success shadow-[0_0_10px_rgb(52_217_160/0.5)]'
                    : 'bg-surface',
                )}
              />
            ))}
          </ol>
          <p className="text-xs text-muted-foreground">
            {g.percent ?? 0}% saved
            {g.milestones.some((m) => m.reachedOn) &&
              `, ${g.milestones.filter((m) => m.reachedOn).at(-1)!.percent}% milestone reached ${dayLabel(g.milestones.filter((m) => m.reachedOn).at(-1)!.reachedOn!)}`}
          </p>
        </>
      )}
      {!g.archived && (
        <div className="mt-auto flex gap-2">
          <Button
            size="sm"
            onClick={() => setDialog({ kind: 'entry', goal: g, type: 'CONTRIBUTION' })}
          >
            <Plus aria-hidden />
            Add money
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={g.balance === '0.00'}
            onClick={() => setDialog({ kind: 'entry', goal: g, type: 'WITHDRAWAL' })}
          >
            <Minus aria-hidden />
            Withdraw
          </Button>
        </div>
      )}
    </li>
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Savings"
        subtitle={
          goals.data
            ? `${peso(goals.data.totalSaved)} saved across ${goals.data.goals.length} ${goals.data.goals.length === 1 ? 'goal' : 'goals'}`
            : 'Loading your goals'
        }
        actions={
          <Button onClick={() => setDialog({ kind: 'goal', goal: null })}>
            <Plus aria-hidden />
            New goal
          </Button>
        }
      />
      {goals.isError && <p className="text-sm text-destructive">{errorMessage(goals.error)}</p>}
      {goals.isPending && <Skeleton className="h-48" />}
      {goals.data && goals.data.goals.length === 0 && (
        <EmptyState Icon={PiggyBank} title="No savings goals yet">
          Start with an emergency fund: many people aim for three to six months of living costs.
        </EmptyState>
      )}
      {goals.data && goals.data.goals.length > 0 && (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-label="Savings goals">
          {goals.data.goals.map(card)}
        </ul>
      )}

      <label className="flex items-center gap-3 self-start text-sm">
        <Switch checked={showArchived} onCheckedChange={setShowArchived} />
        Show archived goals
      </label>
      {showArchived && archived.data && archived.data.goals.length > 0 && (
        <ul
          className="grid gap-4 opacity-80 md:grid-cols-2 xl:grid-cols-3"
          aria-label="Archived goals"
        >
          {archived.data.goals.map(card)}
        </ul>
      )}

      <Dialog open={dialog !== null} onOpenChange={(open) => !open && setDialog(null)}>
        {dialog?.kind === 'goal' && (
          <GoalDialog
            key={dialog.goal?.id ?? 'new'}
            goal={dialog.goal}
            onClose={() => setDialog(null)}
            onSaved={() => refreshFinance(qc)}
          />
        )}
        {dialog?.kind === 'entry' && (
          <EntryDialog
            key={`${dialog.goal.id}-${dialog.type}`}
            goal={dialog.goal}
            type={dialog.type}
            onClose={() => setDialog(null)}
            onSaved={() => refreshFinance(qc)}
          />
        )}
        {dialog?.kind === 'history' && (
          <HistoryDialog goal={dialog.goal} onClose={() => setDialog(null)} />
        )}
      </Dialog>
    </div>
  );
}

function FormError({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <Alert variant="destructive">
      <TriangleAlert aria-hidden />
      <span>{error}</span>
    </Alert>
  );
}

function GoalDialog({
  goal,
  onClose,
  onSaved,
}: {
  goal: SavingsGoalDTO | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { errors, validate, fromServer } = useFormErrors();
  const [name, setName] = useState(goal?.name ?? '');
  const [target, setTarget] = useState(goal?.targetAmount ?? '');
  const [targetDate, setTargetDate] = useState(goal?.targetDate ?? '');
  const [emergency, setEmergency] = useState(goal?.isEmergencyFund ?? false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsed = validate(savingsGoalInputSchema, {
      name,
      targetAmount: target.trim() ? target : null,
      targetDate: targetDate || null,
      isEmergencyFund: emergency,
    });
    if (!parsed) return;
    setSaving(true);
    try {
      if (goal) await savingsApi.update(goal.id, parsed);
      else await savingsApi.create(parsed);
      toast.success(goal ? 'Goal saved' : 'Goal added');
      onSaved();
      onClose();
    } catch (err) {
      if (!fromServer(err)) setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <DialogContent title={goal ? 'Edit goal' : 'New savings goal'}>
      <form noValidate onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
        <DialogBody className="flex flex-col gap-5">
          <FormError error={error} />
          <Field
            id="goal-name"
            label="Name"
            placeholder="Emergency fund"
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={errors.name}
            autoFocus
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              id="goal-target"
              label="Target (₱)"
              inputMode="decimal"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              error={errors.targetAmount}
              hint="Optional"
            />
            <Field
              id="goal-date"
              label="Target date"
              type="date"
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
              error={errors.targetDate}
              hint="Optional"
            />
          </div>
          <label className="flex items-center gap-3 text-sm">
            <Switch checked={emergency} onCheckedChange={setEmergency} />
            This is an emergency fund
          </label>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving && <Spinner label="Saving" />}
            {goal ? 'Save goal' : 'Add goal'}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

function EntryDialog({
  goal,
  type: initialType,
  onClose,
  onSaved,
}: {
  goal: SavingsGoalDTO;
  type: SavingsEntryType;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { errors, validate, fromServer } = useFormErrors();
  const [type, setType] = useState<SavingsEntryType>(initialType);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayLocal());
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsed = validate(savingsEntryInputSchema, { goalId: goal.id, type, amount, date, note });
    if (!parsed) return;
    setSaving(true);
    try {
      const { goal: updated } = await savingsApi.addEntry(parsed);
      toast.success(type === 'CONTRIBUTION' ? 'Added to savings' : 'Withdrawal recorded', {
        description: `${updated.name} now holds ${peso(updated.balance)}.`,
      });
      onSaved();
      onClose();
    } catch (err) {
      if (!fromServer(err)) setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <DialogContent title={goal.name} description={`Balance ${peso(goal.balance)}`}>
      <form noValidate onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
        <DialogBody className="flex flex-col gap-5">
          <FormError error={error} />
          <SegmentedControl
            label="Add or withdraw"
            value={type}
            onValueChange={setType}
            options={[
              { value: 'CONTRIBUTION', label: 'Add money' },
              { value: 'WITHDRAWAL', label: 'Withdraw' },
            ]}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              id="entry-amount"
              label="Amount (₱)"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              error={errors.amount}
              autoFocus
            />
            <Field
              id="entry-date"
              label="Date"
              type="date"
              max={todayLocal()}
              value={date}
              onChange={(e) => setDate(e.target.value)}
              error={errors.date}
            />
          </div>
          <Field
            id="entry-note"
            label="Note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            error={errors.note}
            hint="Optional"
          />
          <p className="text-sm text-muted-foreground">
            Every change is kept in the goal's history. To correct a mistake, record the opposite
            entry.
          </p>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving && <Spinner label="Saving" />}
            {type === 'CONTRIBUTION' ? 'Add to savings' : 'Record withdrawal'}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

function HistoryDialog({ goal, onClose }: { goal: SavingsGoalDTO; onClose: () => void }) {
  const detail = useQuery({
    queryKey: queryKeys.savingsGoal(goal.id),
    queryFn: () => savingsApi.goal(goal.id),
  });
  return (
    <DialogContent title={`${goal.name} history`} description={`Balance ${peso(goal.balance)}`}>
      <DialogBody>
        {detail.isPending && <Skeleton className="h-32" />}
        {detail.data && detail.data.entries.length === 0 && (
          <p className="text-sm text-muted-foreground">Nothing saved yet.</p>
        )}
        {detail.data && detail.data.entries.length > 0 && (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th className="py-2 font-normal">Date</th>
                <th className="py-2 font-normal">Change</th>
                <th className="py-2 text-right font-normal">Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {detail.data.entries.map((e) => (
                <tr key={e.id}>
                  <td className="py-2">
                    {dayLabel(e.date, { month: 'short', day: 'numeric', year: 'numeric' })}
                    {e.note && <span className="block text-muted-foreground">{e.note}</span>}
                  </td>
                  <td className="py-2 tabular">
                    {e.type === 'CONTRIBUTION' ? '+' : '−'}
                    {peso(e.amount)}
                  </td>
                  <td className="py-2 text-right tabular">{peso(e.balanceAfter)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
