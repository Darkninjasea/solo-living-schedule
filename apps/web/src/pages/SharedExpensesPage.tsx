import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookPlus, Check, HandCoins, Plus, Scale, Trash2 } from 'lucide-react';
import {
  EXPENSE_CATEGORIES,
  SPLIT_KINDS,
  SPLIT_LABELS,
  formatPeso,
  isMoneyString,
  parseMoney,
  splitShares,
  todayLocal,
  type SharedExpenseDTO,
  type SharedExpensesResponse,
  type SplitKind,
} from '@sls/shared';
import { settlementInputSchema, sharedExpenseInputSchema } from '@sls/validation';
import {
  Badge,
  Button,
  Checkbox,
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
  cn,
  toast,
} from '@sls/ui';
import {
  CategoryBars,
  MonthPicker,
  PageHeader,
  Stat,
  currentMonth,
  dayLabel,
  peso,
  refreshFinance,
} from '../features/finance/finance-ui';
import { useFormErrors } from '../hooks/useFormErrors';
import { errorMessage } from '../services/api';
import { sharedExpensesApi } from '../services/endpoints';

const KEY = ['shared-expenses'] as const;
const first = (name: string) => name.split(' ')[0] || name;

/** V2: what two partners spend together, how it's split, and who owes whom. */
export function SharedExpensesPage() {
  const [month, setMonth] = useState(currentMonth());
  const [dialog, setDialog] = useState<'expense' | 'settle' | null>(null);
  const list = useQuery({
    queryKey: [...KEY, month],
    queryFn: () => sharedExpensesApi.list(month),
  });
  const data = list.data;
  const other = data?.other ? first(data.other.displayName) : '';

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Shared expenses"
        subtitle={
          data?.connected
            ? `What you and ${other} spend together, how it’s split, and settling up. Your own books stay separate.`
            : 'Split costs with your partner and keep track of who owes whom.'
        }
        actions={
          data?.connected && data.mayEdit ? (
            <>
              <Button variant="outline" onClick={() => setDialog('settle')}>
                <HandCoins aria-hidden />
                Settle up
              </Button>
              <Button onClick={() => setDialog('expense')}>
                <Plus aria-hidden />
                Add expense
              </Button>
            </>
          ) : null
        }
      />
      {list.isError && (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(list.error)}
        </p>
      )}
      {list.isPending && <Skeleton className="h-48" />}
      {data && !data.connected && (
        <div className="glass rounded-panel p-6 text-sm text-muted-foreground">
          Shared expenses are for two. Invite your partner from{' '}
          <Link
            to="/settings#partner"
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            Settings
          </Link>{' '}
          and you can split rent, groceries and bills here, each keeping your own books private.
        </div>
      )}
      {data?.connected && (
        <>
          <Balance data={data} other={other} />
          {!data.mayEdit && (
            <p className="text-sm text-muted-foreground">
              Adding shared expenses isn’t switched on for your account. You can still see them.
            </p>
          )}
          <MonthPicker month={month} onChange={setMonth} />
          <div className="grid gap-3 sm:grid-cols-3">
            <Stat label="Spent together" value={peso(data.monthTotals.total)} />
            <Stat label="Your share" value={peso(data.monthTotals.mine)} />
            <Stat label={`${other}’s share`} value={peso(data.monthTotals.theirs)} />
          </div>
          <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
            <ExpenseList data={data} other={other} />
            <div className="flex flex-col gap-4">
              <section aria-labelledby="by-category" className="glass-spot rounded-panel p-5">
                <h2 id="by-category" className="mb-4 text-sm font-medium">
                  By category
                </h2>
                <CategoryBars items={data.byCategory} />
              </section>
              <Settlements data={data} />
            </div>
          </div>
        </>
      )}
      <Dialog open={dialog !== null} onOpenChange={(o) => !o && setDialog(null)}>
        {dialog === 'expense' && data?.connected && (
          <ExpenseDialog other={other} onClose={() => setDialog(null)} />
        )}
        {dialog === 'settle' && data?.connected && (
          <SettleDialog data={data} other={other} onClose={() => setDialog(null)} />
        )}
      </Dialog>
    </div>
  );
}

function useRefresh() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: KEY });
    void qc.invalidateQueries({ queryKey: ['together'] });
    refreshFinance(qc);
  };
}

function Balance({ data, other }: { data: SharedExpensesResponse; other: string }) {
  const cents = parseMoney(data.balance.replace('-', ''));
  const owedToMe = !data.balance.startsWith('-') && cents > 0;
  return (
    <section
      aria-label="Balance"
      className="glass-spot flex flex-wrap items-center gap-4 rounded-panel p-5"
    >
      <span
        className={cn(
          'grid size-11 place-items-center rounded-[12px]',
          cents === 0
            ? 'bg-success/15 text-success'
            : owedToMe
              ? 'bg-primary/15 text-primary'
              : 'bg-warning/15 text-warning',
        )}
      >
        {cents === 0 ? (
          <Check aria-hidden className="size-5" />
        ) : (
          <Scale aria-hidden className="size-5" />
        )}
      </span>
      <div>
        <p className="font-display text-xl font-semibold tracking-[-0.02em]" data-testid="balance">
          {data.balanceText}
        </p>
        <p className="text-sm text-muted-foreground">
          {cents === 0
            ? `Nothing is owed between you and ${other}.`
            : 'Across every shared expense and payment so far.'}
        </p>
      </div>
    </section>
  );
}

function ExpenseList({ data, other }: { data: SharedExpensesResponse; other: string }) {
  const refresh = useRefresh();
  const remove = useMutation({
    mutationFn: sharedExpensesApi.remove,
    onSuccess: () => {
      toast.success('Shared expense removed');
      refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const addToBooks = useMutation({
    mutationFn: sharedExpensesApi.addToMyBooks,
    onSuccess: (res) => {
      toast.success(`Added your share, ${peso(res.expense.myShare)}, to your expenses`);
      refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (data.items.length === 0) {
    return (
      <div className="glass rounded-panel p-6 text-sm text-muted-foreground">
        No shared expenses this month.
      </div>
    );
  }
  const effectText = (e: SharedExpenseDTO) => {
    const c = parseMoney(e.effect.replace('-', ''));
    if (c === 0) return 'Nothing owed';
    return e.effect.startsWith('-') ? `You owe ${formatPeso(c)}` : `${other} owes ${formatPeso(c)}`;
  };
  return (
    <ul
      className="glass flex flex-col divide-y divide-border/60 rounded-panel"
      aria-label="Shared expenses"
    >
      {data.items.map((e) => (
        <li key={e.id} className="flex flex-col gap-2 px-4 py-3.5">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="font-medium">{e.description}</span>
            <span className="text-sm text-muted-foreground">
              {dayLabel(e.date)} · {e.categoryName}
            </span>
            <span className="ml-auto font-display font-semibold tabular">{peso(e.amount)}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">
              Paid by {e.paidBy.isMe ? 'you' : first(e.paidBy.displayName)} ·{' '}
              {e.split === 'PERCENT'
                ? `${e.payerPercent}% for the payer`
                : SPLIT_LABELS[e.split].toLowerCase()}{' '}
              · your share {peso(e.myShare)}
            </span>
            <Badge variant={e.effect.startsWith('-') ? 'warning' : 'default'}>
              {effectText(e)}
            </Badge>
            {e.inMyBooks ? (
              <Badge variant="outline">In your expenses</Badge>
            ) : parseMoney(e.myShare) > 0 && data.mayEdit ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => addToBooks.mutate(e.id)}
                disabled={addToBooks.isPending}
              >
                <BookPlus aria-hidden />
                Add my share to my expenses
              </Button>
            ) : null}
            {data.mayEdit && (
              <Button
                size="icon-sm"
                variant="ghost"
                className="ml-auto"
                aria-label={`Remove ${e.description}`}
                onClick={() => {
                  if (window.confirm(`Remove “${e.description}”? ${other} will be told.`))
                    remove.mutate(e.id);
                }}
                disabled={remove.isPending}
              >
                <Trash2 aria-hidden />
              </Button>
            )}
          </div>
          {e.notes && <p className="text-sm text-muted-foreground">{e.notes}</p>}
        </li>
      ))}
    </ul>
  );
}

function Settlements({ data }: { data: SharedExpensesResponse }) {
  const refresh = useRefresh();
  const remove = useMutation({
    mutationFn: sharedExpensesApi.removeSettlement,
    onSuccess: refresh,
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <section aria-labelledby="settlements" className="glass-spot rounded-panel p-5">
      <h2 id="settlements" className="mb-3 text-sm font-medium">
        Payments this month
      </h2>
      {data.settlements.length === 0 ? (
        <p className="text-sm text-muted-foreground">No payments between you this month.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {data.settlements.map((s) => (
            <li key={s.id} className="flex items-center gap-2 text-sm">
              <span className="min-w-0 flex-1">
                {s.from.isMe ? 'You' : first(s.from.displayName)} paid{' '}
                {s.to.isMe ? 'you' : first(s.to.displayName)}{' '}
                <span className="font-medium tabular">{peso(s.amount)}</span>
                <span className="text-muted-foreground">
                  {' '}
                  · {dayLabel(s.date)}
                  {s.note ? ` · ${s.note}` : ''}
                </span>
              </span>
              {data.mayEdit && (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`Remove the payment of ${peso(s.amount)}`}
                  onClick={() => remove.mutate(s.id)}
                  disabled={remove.isPending}
                >
                  <Trash2 aria-hidden />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ExpenseDialog({ other, onClose }: { other: string; onClose: () => void }) {
  const refresh = useRefresh();
  const { errors, validate, fromServer } = useFormErrors();
  const [form, setForm] = useState({
    description: '',
    amount: '',
    category: 'groceries',
    date: todayLocal(),
    paidBy: 'ME' as 'ME' | 'THEM',
    split: 'EQUAL' as SplitKind,
    payerPercent: '50',
    payerShare: '',
    notes: '',
    addToMyBooks: false,
  });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));
  const payer = form.paidBy === 'ME' ? 'you' : other;

  // A live preview of each person's share, with the same rule as the server.
  const preview = useMemo(() => {
    const amount = form.amount.trim();
    if (!isMoneyString(amount)) return null;
    try {
      const total = parseMoney(amount);
      const share =
        form.split === 'EXACT' && isMoneyString(form.payerShare.trim())
          ? parseMoney(form.payerShare.trim())
          : null;
      if (form.split === 'EXACT' && share === null) return null;
      const s = splitShares(total, form.split, {
        payerPercent: Number(form.payerPercent),
        payerShare: share,
      });
      const mine = form.paidBy === 'ME' ? s.payer : s.other;
      const theirs = form.paidBy === 'ME' ? s.other : s.payer;
      return { mine, theirs };
    } catch {
      return null;
    }
  }, [form]);

  const save = useMutation({
    mutationFn: sharedExpensesApi.create,
    onSuccess: () => {
      toast.success(`Shared with ${other}`);
      refresh();
      onClose();
    },
    onError: (e) => {
      if (!fromServer(e)) toast.error(errorMessage(e));
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const input = validate(sharedExpenseInputSchema, {
      description: form.description,
      amount: form.amount.trim(),
      category: form.category,
      date: form.date,
      paidBy: form.paidBy,
      split: form.split,
      payerPercent: form.split === 'PERCENT' ? Number(form.payerPercent) : null,
      payerShare: form.split === 'EXACT' ? form.payerShare.trim() || null : null,
      notes: form.notes,
      addToMyBooks: form.addToMyBooks,
    });
    if (input) save.mutate(input);
  };

  return (
    <DialogContent title="Add a shared expense" description={`Split with ${other}.`} size="md">
      <form onSubmit={submit} noValidate className="contents">
        <DialogBody className="flex flex-col gap-4">
          <Field
            id="se-description"
            label="What was it"
            placeholder="Groceries at the market"
            value={form.description}
            onChange={(e) => set('description', e.target.value)}
            error={errors.description}
          />
          <div className="grid gap-3 sm:grid-cols-3">
            <Field
              id="se-amount"
              label="Amount (₱)"
              inputMode="decimal"
              placeholder="0.00"
              value={form.amount}
              onChange={(e) => set('amount', e.target.value)}
              error={errors.amount}
            />
            <div className="flex flex-col gap-2">
              <Label htmlFor="se-category">Category</Label>
              <Select
                id="se-category"
                value={form.category}
                onChange={(e) => set('category', e.target.value)}
              >
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>
            <Field
              id="se-date"
              label="Date"
              type="date"
              max={todayLocal()}
              value={form.date}
              onChange={(e) => set('date', e.target.value)}
              error={errors.date}
            />
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">Who paid</span>
            <SegmentedControl
              label="Who paid"
              value={form.paidBy}
              onValueChange={(v) => set('paidBy', v)}
              options={[
                { value: 'ME', label: 'I paid' },
                { value: 'THEM', label: `${other} paid` },
              ]}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="se-split">How to split it</Label>
              <Select
                id="se-split"
                value={form.split}
                onChange={(e) => set('split', e.target.value as SplitKind)}
              >
                {SPLIT_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {k === 'PAYER_ONLY'
                      ? `Only for ${payer}`
                      : k === 'OTHER_ONLY'
                        ? `Only for ${form.paidBy === 'ME' ? other : 'you'}`
                        : SPLIT_LABELS[k]}
                  </option>
                ))}
              </Select>
            </div>
            {form.split === 'PERCENT' && (
              <Field
                id="se-percent"
                label={`% for ${payer}`}
                type="number"
                min={0}
                max={100}
                value={form.payerPercent}
                onChange={(e) => set('payerPercent', e.target.value)}
                error={errors.payerPercent}
              />
            )}
            {form.split === 'EXACT' && (
              <Field
                id="se-share"
                label={`${form.paidBy === 'ME' ? 'Your' : `${other}’s`} share (₱)`}
                inputMode="decimal"
                value={form.payerShare}
                onChange={(e) => set('payerShare', e.target.value)}
                error={errors.payerShare}
              />
            )}
          </div>
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {preview
              ? `Your share ${formatPeso(preview.mine)} · ${other}’s share ${formatPeso(preview.theirs)}`
              : 'Enter an amount to see each share.'}
          </p>
          <Field
            id="se-notes"
            label="Notes (optional)"
            value={form.notes}
            onChange={(e) => set('notes', e.target.value)}
            error={errors.notes}
          />
          <label className="flex items-start gap-3 text-sm" htmlFor="se-books">
            <Checkbox
              id="se-books"
              checked={form.addToMyBooks}
              onCheckedChange={(v) => set('addToMyBooks', v === true)}
            />
            <span>
              Also add my share to my own expenses
              <span className="block text-xs text-muted-foreground">
                As a private expense. {other} adds their own share themselves.
              </span>
            </span>
          </label>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending && <Spinner label="Saving" />}
            Add expense
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

function SettleDialog({
  data,
  other,
  onClose,
}: {
  data: SharedExpensesResponse;
  other: string;
  onClose: () => void;
}) {
  const refresh = useRefresh();
  const { errors, validate, fromServer } = useFormErrors();
  const owe = data.balance.startsWith('-');
  const [form, setForm] = useState({
    direction: (owe ? 'I_PAID' : 'THEY_PAID') as 'I_PAID' | 'THEY_PAID',
    amount: data.balance.replace('-', '') === '0.00' ? '' : data.balance.replace('-', ''),
    date: todayLocal(),
    note: '',
  });
  const save = useMutation({
    mutationFn: sharedExpensesApi.settle,
    onSuccess: () => {
      toast.success('Payment recorded');
      refresh();
      onClose();
    },
    onError: (e) => {
      if (!fromServer(e)) toast.error(errorMessage(e));
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const input = validate(settlementInputSchema, { ...form, amount: form.amount.trim() });
    if (input) save.mutate(input);
  };
  return (
    <DialogContent title="Settle up" description={data.balanceText} size="sm">
      <form onSubmit={submit} noValidate className="contents">
        <DialogBody className="flex flex-col gap-4">
          <SegmentedControl
            label="Who paid whom"
            value={form.direction}
            onValueChange={(v) => setForm((f) => ({ ...f, direction: v }))}
            options={[
              { value: 'I_PAID', label: `I paid ${other}` },
              { value: 'THEY_PAID', label: `${other} paid me` },
            ]}
          />
          <Field
            id="settle-amount"
            label="Amount (₱)"
            inputMode="decimal"
            value={form.amount}
            onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
            error={errors.amount}
          />
          <Field
            id="settle-date"
            label="Date"
            type="date"
            max={todayLocal()}
            value={form.date}
            onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
            error={errors.date}
          />
          <Field
            id="settle-note"
            label="Note (optional)"
            placeholder="GCash"
            value={form.note}
            onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
            error={errors.note}
          />
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending && <Spinner label="Saving" />}
            Record payment
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
