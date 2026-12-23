import { useState, type FormEvent, type ReactNode } from 'react';
import { reportQueued } from '../offline/useOffline';
import { Link } from 'react-router';
import { PageTitle } from '../../components/PageTitle';
import { useQuery, type QueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Trash2, TriangleAlert } from 'lucide-react';
import {
  formatPeso,
  formatPesoShort,
  parseMoney,
  shiftMonth,
  todayLocal,
  type TransactionDTO,
  type TransactionType,
} from '@sls/shared';
import { transactionInputSchema } from '@sls/validation';
import {
  Alert,
  Button,
  DialogBody,
  DialogContent,
  DialogFooter,
  Field,
  Label,
  SegmentedControl,
  Select,
  Spinner,
  Textarea,
  cn,
  toast,
} from '@sls/ui';
import { useAccess } from '../../hooks/useAccess';
import { useFormErrors } from '../../hooks/useFormErrors';
import { MoneyVisibilityField } from '../partner/sharing';
import { shareColor } from './colors';
import { errorMessage } from '../../services/api';
import { financeApi } from '../../services/endpoints';
import { queryKeys } from '../../services/query-client';

/** Money charts: soft blue. Cyan is kept for actions and what is selected or happening now. */
export const BAR_COLOR = 'var(--color-azure)';

/** "1234.50" → "₱1,234.50" */
export const peso = (amount: string, options?: { signed?: boolean }) =>
  formatPeso(parseMoney(amount), options);

export const monthLabel = (month: string) =>
  new Intl.DateTimeFormat('en-PH', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${month}-01T00:00:00Z`),
  );

export const dayLabel = (
  date: string,
  options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' },
) =>
  new Intl.DateTimeFormat('en-PH', { ...options, timeZone: 'UTC' }).format(
    new Date(`${date}T00:00:00Z`),
  );

export const currentMonth = () => todayLocal().slice(0, 7);

export function useFinanceOptions(enabled = true) {
  return useQuery({
    queryKey: queryKeys.financeOptions,
    queryFn: financeApi.options,
    staleTime: Infinity,
    enabled,
  });
}

/** Money moves between transactions, budgets, bills, savings and the dashboard: refresh them all. */
export function refreshFinance(qc: QueryClient) {
  for (const key of [
    queryKeys.financeAll,
    queryKeys.budgetsAll,
    queryKeys.billsAll,
    queryKeys.savingsAll,
    queryKeys.dashboard,
    queryKeys.notificationsAll,
  ]) {
    void qc.invalidateQueries({ queryKey: key });
  }
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <PageTitle>{title}</PageTitle>
        <p className="mt-3 max-w-[68ch] text-muted-foreground">{subtitle}</p>
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

export function MonthPicker({
  month,
  onChange,
}: {
  month: string;
  onChange: (month: string) => void;
}) {
  const isCurrent = month === currentMonth();
  return (
    <div className="flex items-center gap-1">
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Previous month"
        onClick={() => onChange(shiftMonth(month, -1))}
      >
        <ChevronLeft aria-hidden />
      </Button>
      <h2 className="min-w-36 text-center font-display text-lg font-semibold" aria-live="polite">
        {monthLabel(month)}
      </h2>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Next month"
        onClick={() => onChange(shiftMonth(month, 1))}
      >
        <ChevronRight aria-hidden />
      </Button>
      {!isCurrent && (
        <Button variant="outline" size="sm" onClick={() => onChange(currentMonth())}>
          This month
        </Button>
      )}
    </div>
  );
}

export function Stat({
  label,
  value,
  tone,
  hint,
}: {
  label: string;
  value: string;
  tone?: 'good' | 'bad';
  hint?: ReactNode;
}) {
  return (
    <div className="glass-spot tilt rounded-panel p-5">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p
        className={cn(
          'mt-1.5 font-display text-[1.75rem] leading-tight font-semibold tracking-[-0.025em] tabular',
          tone === 'bad' && 'text-destructive',
        )}
      >
        {value}
      </p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** A progress meter with optional marks (alert levels or milestones). */
export function Meter({
  percent,
  label,
  marks = [],
  reachedMarks,
  tone = 'use',
}: {
  percent: number | null;
  label: string;
  marks?: number[];
  reachedMarks?: number[];
  /** `use` for money going out (calm, then amber near the limit); `gain` for money saved. */
  tone?: 'use' | 'gain';
}) {
  const value = Math.max(0, Math.min(100, percent ?? 0));
  const over = tone === 'use' && (percent ?? 0) >= 100;
  const near = tone === 'use' && !over && (percent ?? 0) >= 80;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent ?? 0}
      className="relative h-2.5 rounded-full bg-surface"
    >
      <div
        className={cn(
          'h-full origin-left animate-grow-x rounded-full',
          over
            ? 'bg-destructive'
            : near
              ? 'bg-warning'
              : tone === 'gain'
                ? 'bg-success'
                : 'bg-azure',
        )}
        style={{ width: `${value}%` }}
      />
      {marks.map((m) => (
        <span
          key={m}
          aria-hidden
          className={cn(
            'absolute top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-background',
            reachedMarks?.includes(m) || value >= m ? 'bg-foreground' : 'bg-muted-foreground/50',
          )}
          style={{ left: `${Math.min(m, 99.5)}%` }}
        />
      ))}
    </div>
  );
}

/** Spending by category: one hue, longest first, values labelled. */
export function CategoryBars({
  items,
  colors = false,
}: {
  items: Array<{ category: string; name: string; amount: string }>;
  /** The same colours as the ring beside it. */
  colors?: boolean;
}) {
  if (items.length === 0)
    return <p className="text-sm text-muted-foreground">No spending recorded this month.</p>;
  const max = Math.max(...items.map((i) => parseMoney(i.amount)));
  return (
    <ul className="flex flex-col gap-2.5" aria-label="Spending by category">
      {items.map((i, index) => (
        <li
          key={i.category}
          className="grid grid-cols-[7.5rem_1fr_auto] items-center gap-3 text-sm"
        >
          <span className="truncate text-muted-foreground">{i.name}</span>
          <span className="h-2.5 rounded-r-[4px] bg-transparent">
            <span
              className="block h-full origin-left animate-grow-x rounded-r-[4px]"
              style={{
                animationDelay: `${Math.min(index, 8) * 60}ms`,
                width: `${Math.max(2, (parseMoney(i.amount) / max) * 100)}%`,
                background: colors ? shareColor(index) : BAR_COLOR,
              }}
            />
          </span>
          <span className="tabular">{peso(i.amount)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Daily spending through the month, with a hover read-out and a table for screen readers. */
export function DailyBars({
  days,
  today,
}: {
  days: Array<{ date: string; expenses: string }>;
  today: string;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const values = days.map((d) => parseMoney(d.expenses));
  const max = Math.max(1, ...values);
  const hovered = days.find((d) => d.date === hover);
  const height = 120;
  return (
    <div>
      <div className="relative" aria-hidden>
        <div className="flex items-end gap-[2px] border-b border-border" style={{ height }}>
          {days.map((d, i) => {
            const v = values[i]!;
            return (
              <div
                key={d.date}
                className="flex h-full flex-1 items-end"
                onMouseEnter={() => setHover(d.date)}
                onMouseLeave={() => setHover(null)}
              >
                <div
                  className={cn(
                    'w-full origin-bottom animate-grow-y rounded-t-[4px] transition-opacity',
                    hover && hover !== d.date && 'opacity-50',
                  )}
                  style={{
                    height: v === 0 ? 0 : Math.max(3, (v / max) * (height - 8)),
                    background: `linear-gradient(180deg, var(--color-ice), ${BAR_COLOR} 22%, rgb(49 139 255 / 0.35))`,
                    animationDelay: `${i * 14}ms`,
                  }}
                />
              </div>
            );
          })}
        </div>
        <div className="mt-1.5 flex justify-between text-xs text-muted-foreground">
          <span>{dayLabel(days[0]!.date)}</span>
          <span>
            Highest {formatPesoShort(max === 1 && values.every((v) => v === 0) ? 0 : max)}
          </span>
          <span>{dayLabel(days.at(-1)!.date)}</span>
        </div>
        {hovered && (
          <div className="glass-strong pointer-events-none absolute -top-2 left-1/2 z-10 -translate-x-1/2 -translate-y-full rounded-control px-3 py-2 text-xs whitespace-nowrap">
            <p className="font-medium">
              {dayLabel(hovered.date, { weekday: 'short', month: 'short', day: 'numeric' })}
            </p>
            <p className="text-muted-foreground tabular">{peso(hovered.expenses)} spent</p>
          </div>
        )}
      </div>
      <div className="sr-only">
        <table>
          <caption>Spending per day</caption>
          <thead>
            <tr>
              <th>Date</th>
              <th>Spent</th>
            </tr>
          </thead>
          <tbody>
            {days
              .filter((d) => d.date <= today)
              .map((d) => (
                <tr key={d.date}>
                  <td>{d.date}</td>
                  <td>{peso(d.expenses)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ── Transaction form ─────────────────────────────────────────────────────────

interface TxForm {
  type: TransactionType;
  amount: string;
  category: string;
  date: string;
  description: string;
  notes: string;
  paymentMethodId: string;
  visibility: 'PRIVATE' | 'SHARED';
}

export function TransactionDialog({
  transaction,
  defaultType,
  onClose,
  onSaved,
}: {
  transaction: TransactionDTO | null;
  defaultType: TransactionType;
  onClose: () => void;
  onSaved: () => void;
}) {
  const options = useFinanceOptions();
  const { errors, validate, fromServer } = useFormErrors();
  const [form, setForm] = useState<TxForm>(() =>
    transaction
      ? {
          type: transaction.type,
          amount: transaction.amount,
          category: transaction.category,
          date: transaction.date,
          description: transaction.description,
          notes: transaction.notes ?? '',
          paymentMethodId: transaction.paymentMethod?.id ?? '',
          visibility: transaction.visibility,
        }
      : {
          type: defaultType,
          amount: '',
          category: defaultType === 'INCOME' ? 'salary' : 'food',
          date: todayLocal(),
          description: '',
          notes: '',
          paymentMethodId: '',
          visibility: 'PRIVATE',
        },
  );
  const { access, isPartner } = useAccess();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const set = <K extends keyof TxForm>(k: K, v: TxForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  const linked = transaction?.source === 'BILL_PAYMENT';
  const categories =
    form.type === 'INCOME' ? options.data?.incomeCategories : options.data?.expenseCategories;
  const noun = form.type === 'INCOME' ? 'income' : 'expense';

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const { visibility, ...rest } = form;
    const parsed = validate(transactionInputSchema, {
      ...rest,
      notes: form.notes,
      paymentMethodId: form.paymentMethodId || null,
      // Only an owner with a partner chooses; otherwise the server's rule applies.
      ...(access.partner && !isPartner ? { visibility } : {}),
    });
    if (!parsed) return;
    setSaving(true);
    try {
      if (transaction) await financeApi.update(transaction.id, parsed);
      else await financeApi.create(parsed);
      toast.success(
        transaction ? 'Entry saved' : form.type === 'INCOME' ? 'Income added' : 'Expense added',
      );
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
    if (!transaction) return;
    if (!confirmDelete) return setConfirmDelete(true);
    setSaving(true);
    try {
      await financeApi.remove(transaction.id);
      toast.success('Entry deleted');
      onSaved();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  };

  if (linked && transaction?.bill) {
    return (
      <DialogContent title="Bill payment" description="Recorded when the bill was paid.">
        <DialogBody className="flex flex-col gap-3 text-[0.9375rem]">
          <p>
            <span className="font-medium">{transaction.description}</span>,{' '}
            {peso(transaction.amount)} on{' '}
            {dayLabel(transaction.date, { month: 'long', day: 'numeric', year: 'numeric' })}.
          </p>
          <p className="text-muted-foreground">
            To change or undo it, open the bill's history in Bills &amp; Payments. That keeps the
            bill and this expense in step.
          </p>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          <Button asChild>
            <Link to="/bills" onClick={onClose}>
              Open Bills &amp; Payments
            </Link>
          </Button>
        </DialogFooter>
      </DialogContent>
    );
  }

  return (
    <DialogContent
      title={transaction ? `Edit ${noun}` : form.type === 'INCOME' ? 'Add income' : 'Add expense'}
    >
      <form noValidate onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
        <DialogBody className="flex flex-col gap-5">
          {error && (
            <Alert variant="destructive">
              <TriangleAlert aria-hidden />
              <span>{error}</span>
            </Alert>
          )}
          <SegmentedControl
            label="Kind of entry"
            value={form.type}
            onValueChange={(v) => {
              const type = v as TransactionType;
              setForm((f) => ({ ...f, type, category: type === 'INCOME' ? 'salary' : 'food' }));
            }}
            options={[
              { value: 'EXPENSE', label: 'Expense' },
              { value: 'INCOME', label: 'Income' },
            ]}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              id="tx-amount"
              label="Amount (₱)"
              inputMode="decimal"
              placeholder="0.00"
              value={form.amount}
              onChange={(e) => set('amount', e.target.value)}
              error={errors.amount}
              autoFocus
            />
            <Field
              id="tx-date"
              label="Date"
              type="date"
              value={form.date}
              onChange={(e) => set('date', e.target.value)}
              error={errors.date}
            />
          </div>
          <Field
            id="tx-description"
            label="Description"
            placeholder={form.type === 'INCOME' ? 'December salary' : 'Lunch at the carinderia'}
            value={form.description}
            onChange={(e) => set('description', e.target.value)}
            error={errors.description}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="tx-category">Category</Label>
              <Select
                id="tx-category"
                value={form.category}
                onChange={(e) => set('category', e.target.value)}
              >
                {categories?.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.name}
                  </option>
                ))}
              </Select>
              {errors.category && <p className="text-sm text-destructive">{errors.category}</p>}
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="tx-method">Payment method</Label>
              <Select
                id="tx-method"
                value={form.paymentMethodId}
                onChange={(e) => set('paymentMethodId', e.target.value)}
              >
                <option value="">Not specified</option>
                {options.data?.paymentMethods.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          {form.type === 'EXPENSE' && form.category === 'savings' && (
            <p className="text-sm text-muted-foreground">
              Money put aside in the Savings category doesn't count as spending, up to your planned
              savings. To track a goal, add it in Savings too.
            </p>
          )}
          <MoneyVisibilityField value={form.visibility} onChange={(v) => set('visibility', v)} />
          <div className="flex flex-col gap-2">
            <Label htmlFor="tx-notes">Notes</Label>
            <Textarea
              id="tx-notes"
              value={form.notes}
              onChange={(e) => set('notes', e.target.value)}
            />
          </div>
        </DialogBody>
        <DialogFooter className="justify-between">
          <div>
            {transaction && (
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
              {transaction ? 'Save' : form.type === 'INCOME' ? 'Add income' : 'Add expense'}
            </Button>
          </div>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
