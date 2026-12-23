import { EmptyState } from '../components/EmptyState';
import { useNewFromLink } from '../hooks/useNewFromLink';
import { useEffect, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  History,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  TriangleAlert,
  Undo2,
  ReceiptText,
} from 'lucide-react';
import {
  BILL_FREQUENCIES,
  BILL_FREQUENCY_LABELS,
  todayLocal,
  type BillDTO,
  type BillDueStatus,
  type BillFrequency,
} from '@sls/shared';
import { billInputSchema, billPaySchema } from '@sls/validation';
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
  Label,
  Select,
  Skeleton,
  Spinner,
  Switch,
  Textarea,
  cn,
  toast,
} from '@sls/ui';
import {
  PageHeader,
  dayLabel,
  peso,
  refreshFinance,
  useFinanceOptions,
} from '../features/finance/finance-ui';
import { useFormErrors } from '../hooks/useFormErrors';
import { errorMessage } from '../services/api';
import { billsApi } from '../services/endpoints';
import { queryKeys } from '../services/query-client';

const STATUS_TEXT: Record<BillDueStatus, string> = {
  overdue: 'Overdue',
  'due-today': 'Due today',
  'due-soon': 'Due soon',
  upcoming: 'Upcoming',
  paid: 'Paid',
};

const GROUPS: Array<{ id: string; title: string; match: (b: BillDTO) => boolean }> = [
  { id: 'overdue', title: 'Overdue', match: (b) => b.nextDue?.status === 'overdue' },
  {
    id: 'soon',
    title: 'Due soon',
    match: (b) => b.nextDue?.status === 'due-today' || b.nextDue?.status === 'due-soon',
  },
  { id: 'later', title: 'Later', match: (b) => b.nextDue?.status === 'upcoming' },
  { id: 'done', title: 'Nothing left to pay', match: (b) => !b.nextDue },
];

function StatusBadge({ status }: { status: BillDueStatus }) {
  return (
    <Badge
      variant="outline"
      className={cn(
        status === 'overdue' && 'border-destructive/50 text-destructive',
        (status === 'due-today' || status === 'due-soon') && 'border-warning/50 text-warning',
        status === 'paid' && 'border-success/50 text-success',
      )}
    >
      {STATUS_TEXT[status]}
    </Badge>
  );
}

type DialogState =
  | { kind: 'edit'; bill: BillDTO | null }
  | { kind: 'pay'; bill: BillDTO }
  | { kind: 'history'; bill: BillDTO };

export function BillsPage() {
  const qc = useQueryClient();
  const [showArchived, setShowArchived] = useState(false);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  useNewFromLink(() => setDialog({ kind: 'edit', bill: null }));
  const status = showArchived ? 'all' : 'active';
  const bills = useQuery({
    queryKey: queryKeys.bills(status),
    queryFn: () => billsApi.list(status),
  });

  useEffect(() => {
    document.title = 'Bills & Payments · SOLO LIVING SCHEDULE';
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

  const active = bills.data?.items.filter((b) => b.active) ?? [];
  const archived = bills.data?.items.filter((b) => !b.active) ?? [];
  const overdue = active.filter((b) => b.nextDue?.status === 'overdue').length;

  const row = (b: BillDTO) => (
    <li key={b.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{b.name}</p>
        <p className="text-sm text-muted-foreground">
          {b.categoryName}, {BILL_FREQUENCY_LABELS[b.frequency].toLowerCase()}
          {b.nextDue && (
            <>
              , due {dayLabel(b.nextDue.date, { weekday: 'short', month: 'short', day: 'numeric' })}
            </>
          )}
          {b.overdue.length > 1 && `, ${b.overdue.length} due dates unpaid`}
        </p>
      </div>
      {b.nextDue && <StatusBadge status={b.nextDue.status} />}
      <span className="w-28 text-right font-medium tabular">
        {peso(b.nextDue?.amount ?? b.amount)}
      </span>
      {b.active && b.nextDue && (
        <Button size="sm" onClick={() => setDialog({ kind: 'pay', bill: b })}>
          Pay
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`More for ${b.name}`}>
            <MoreHorizontal aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setDialog({ kind: 'history', bill: b })}>
            <History aria-hidden /> History
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDialog({ kind: 'edit', bill: b })}>
            <Pencil aria-hidden /> Edit
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() =>
              act(
                () => billsApi.update(b.id, { active: !b.active }),
                b.active ? 'Bill archived' : 'Bill restored',
              )
            }
          >
            {b.active ? <Archive aria-hidden /> : <RotateCcw aria-hidden />}{' '}
            {b.active ? 'Archive' : 'Restore'}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => act(() => billsApi.remove(b.id), 'Bill deleted')}>
            <Trash2 aria-hidden /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Bills & Payments"
        subtitle={
          bills.data
            ? `${active.length} ${active.length === 1 ? 'bill' : 'bills'}${overdue ? `, ${overdue} overdue` : ''}`
            : 'Loading your bills'
        }
        actions={
          <Button onClick={() => setDialog({ kind: 'edit', bill: null })}>
            <Plus aria-hidden />
            New bill
          </Button>
        }
      />

      {bills.isError && <p className="text-sm text-destructive">{errorMessage(bills.error)}</p>}
      {bills.isPending && <Skeleton className="h-48" />}
      {bills.data && active.length === 0 && (
        <EmptyState Icon={ReceiptText} title="No bills yet">
          Add rent, electricity, water or a subscription to get reminders before they're due and to
          reserve them in your budget.
        </EmptyState>
      )}

      {GROUPS.map((g) => {
        const items = active.filter(g.match);
        if (items.length === 0) return null;
        return (
          <section key={g.id} aria-labelledby={`bills-${g.id}`} className="flex flex-col gap-2">
            <h2 id={`bills-${g.id}`} className="font-display text-lg font-semibold">
              {g.title}
            </h2>
            <ul className="glass divide-y divide-border/70 rounded-panel">{items.map(row)}</ul>
          </section>
        );
      })}

      <label className="flex items-center gap-3 self-start text-sm">
        <Switch checked={showArchived} onCheckedChange={setShowArchived} />
        Show archived bills
      </label>
      {showArchived && archived.length > 0 && (
        <section aria-labelledby="bills-archived" className="flex flex-col gap-2">
          <h2 id="bills-archived" className="font-display text-lg font-semibold">
            Archived
          </h2>
          <ul className="glass divide-y divide-border/70 rounded-panel opacity-80">
            {archived.map(row)}
          </ul>
        </section>
      )}

      <Dialog open={dialog !== null} onOpenChange={(open) => !open && setDialog(null)}>
        {dialog?.kind === 'edit' && (
          <BillDialog
            key={dialog.bill?.id ?? 'new'}
            bill={dialog.bill}
            onClose={() => setDialog(null)}
            onSaved={() => refreshFinance(qc)}
          />
        )}
        {dialog?.kind === 'pay' && (
          <PayDialog
            key={dialog.bill.id}
            bill={dialog.bill}
            onClose={() => setDialog(null)}
            onSaved={() => refreshFinance(qc)}
          />
        )}
        {dialog?.kind === 'history' && (
          <HistoryDialog
            key={dialog.bill.id}
            bill={dialog.bill}
            onChanged={() => refreshFinance(qc)}
            onClose={() => setDialog(null)}
          />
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

function BillDialog({
  bill,
  onClose,
  onSaved,
}: {
  bill: BillDTO | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const options = useFinanceOptions();
  const { errors, validate, fromServer } = useFormErrors();
  const [form, setForm] = useState({
    name: bill?.name ?? '',
    category: bill?.category ?? 'electricity',
    amount: bill?.amount ?? '',
    frequency: (bill?.frequency ?? 'MONTHLY') as BillFrequency,
    firstDueDate: bill?.firstDueDate ?? todayLocal(),
    endDate: bill?.endDate ?? '',
    reminderDaysBefore: String(bill?.reminderDaysBefore ?? 3),
    paymentMethodId: bill?.paymentMethod?.id ?? '',
    notes: bill?.notes ?? '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsed = validate(billInputSchema, {
      ...form,
      endDate: form.frequency !== 'ONE_TIME' && form.endDate ? form.endDate : null,
      paymentMethodId: form.paymentMethodId || null,
    });
    if (!parsed) return;
    setSaving(true);
    try {
      if (bill) await billsApi.update(bill.id, parsed);
      else await billsApi.create(parsed);
      toast.success(bill ? 'Bill saved' : 'Bill added');
      onSaved();
      onClose();
    } catch (err) {
      if (!fromServer(err)) setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <DialogContent title={bill ? 'Edit bill' : 'New bill'}>
      <form noValidate onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
        <DialogBody className="flex flex-col gap-5">
          <FormError error={error} />
          <Field
            id="bill-name"
            label="Name"
            placeholder="Meralco"
            value={form.name}
            onChange={(e) => set('name', e.target.value)}
            error={errors.name}
            autoFocus
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="bill-category">Category</Label>
              <Select
                id="bill-category"
                value={form.category}
                onChange={(e) => set('category', e.target.value as BillDTO['category'])}
              >
                {options.data?.billCategories.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>
            <Field
              id="bill-amount"
              label="Amount (₱)"
              inputMode="decimal"
              value={form.amount}
              onChange={(e) => set('amount', e.target.value)}
              error={errors.amount}
            />
            <div className="flex flex-col gap-2">
              <Label htmlFor="bill-frequency">How often</Label>
              <Select
                id="bill-frequency"
                value={form.frequency}
                onChange={(e) => set('frequency', e.target.value as BillFrequency)}
              >
                {BILL_FREQUENCIES.map((f) => (
                  <option key={f} value={f}>
                    {BILL_FREQUENCY_LABELS[f]}
                  </option>
                ))}
              </Select>
            </div>
            <Field
              id="bill-first-due"
              label={form.frequency === 'ONE_TIME' ? 'Due date' : 'First due date'}
              type="date"
              value={form.firstDueDate}
              onChange={(e) => set('firstDueDate', e.target.value)}
              error={errors.firstDueDate}
              hint={
                form.frequency === 'ONE_TIME'
                  ? undefined
                  : 'Later ones fall on the same day of the month'
              }
            />
            {form.frequency !== 'ONE_TIME' && (
              <Field
                id="bill-end"
                label="Last due date"
                type="date"
                value={form.endDate}
                onChange={(e) => set('endDate', e.target.value)}
                error={errors.endDate}
                hint="Optional"
              />
            )}
            <Field
              id="bill-reminder"
              label="Remind me (days before)"
              type="number"
              min={0}
              max={30}
              value={form.reminderDaysBefore}
              onChange={(e) => set('reminderDaysBefore', e.target.value)}
              error={errors.reminderDaysBefore}
            />
            <div className="flex flex-col gap-2">
              <Label htmlFor="bill-method">Usually paid with</Label>
              <Select
                id="bill-method"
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
          <div className="flex flex-col gap-2">
            <Label htmlFor="bill-notes">Notes</Label>
            <Textarea
              id="bill-notes"
              value={form.notes}
              onChange={(e) => set('notes', e.target.value)}
            />
          </div>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving && <Spinner label="Saving" />}
            {bill ? 'Save bill' : 'Add bill'}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

function PayDialog({
  bill,
  onClose,
  onSaved,
}: {
  bill: BillDTO;
  onClose: () => void;
  onSaved: () => void;
}) {
  const options = useFinanceOptions();
  const { errors, validate, fromServer } = useFormErrors();
  const choices = [
    ...bill.overdue,
    ...(bill.nextDue && !bill.overdue.some((o) => o.date === bill.nextDue!.date)
      ? [bill.nextDue]
      : []),
  ];
  const [dueDate, setDueDate] = useState(choices[0]?.date ?? '');
  const [amount, setAmount] = useState(choices[0]?.amount ?? bill.amount);
  const [paidOn, setPaidOn] = useState(todayLocal());
  const [method, setMethod] = useState(bill.paymentMethod?.id ?? '');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsed = validate(billPaySchema, {
      dueDate,
      amount,
      paidOn,
      paymentMethodId: method || null,
      note,
    });
    if (!parsed) return;
    setSaving(true);
    try {
      await billsApi.pay(bill.id, parsed);
      toast.success(`${bill.name} paid`, { description: 'Recorded as an expense in Finance.' });
      onSaved();
      onClose();
    } catch (err) {
      if (!fromServer(err)) setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <DialogContent
      title={`Pay ${bill.name}`}
      description="Records the payment and one matching expense."
    >
      <form noValidate onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
        <DialogBody className="flex flex-col gap-5">
          <FormError error={error} />
          <div className="flex flex-col gap-2">
            <Label htmlFor="pay-due">Paying the bill due</Label>
            <Select
              id="pay-due"
              value={dueDate}
              onChange={(e) => {
                setDueDate(e.target.value);
                setAmount(choices.find((c) => c.date === e.target.value)?.amount ?? bill.amount);
              }}
            >
              {choices.map((c) => (
                <option key={c.date} value={c.date}>
                  {dayLabel(c.date, { month: 'long', day: 'numeric', year: 'numeric' })} (
                  {STATUS_TEXT[c.status].toLowerCase()})
                </option>
              ))}
            </Select>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              id="pay-amount"
              label="Amount paid (₱)"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              error={errors.amount}
            />
            <Field
              id="pay-date"
              label="Paid on"
              type="date"
              max={todayLocal()}
              value={paidOn}
              onChange={(e) => setPaidOn(e.target.value)}
              error={errors.paidOn}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="pay-method">Paid with</Label>
            <Select id="pay-method" value={method} onChange={(e) => setMethod(e.target.value)}>
              <option value="">Not specified</option>
              {options.data?.paymentMethods.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </Select>
          </div>
          <Field
            id="pay-note"
            label="Note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            error={errors.note}
            hint="Optional, such as a reference number"
          />
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving && <Spinner label="Saving" />}
            Record payment
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

function HistoryDialog({
  bill,
  onChanged,
  onClose,
}: {
  bill: BillDTO;
  onChanged: () => void;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const detail = useQuery({
    queryKey: queryKeys.bill(bill.id),
    queryFn: () => billsApi.detail(bill.id),
  });
  const [confirm, setConfirm] = useState<string | null>(null);

  const undo = async (paymentId: string) => {
    if (confirm !== paymentId) return setConfirm(paymentId);
    try {
      await billsApi.undoPayment(bill.id, paymentId);
      toast.success('Payment undone', { description: 'Its expense was removed too.' });
      setConfirm(null);
      onChanged();
      void qc.invalidateQueries({ queryKey: queryKeys.bill(bill.id) });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <DialogContent
      title={bill.name}
      description={`${BILL_FREQUENCY_LABELS[bill.frequency]}, ${peso(bill.amount)}`}
    >
      <DialogBody className="flex flex-col gap-5">
        {detail.isPending && <Skeleton className="h-32" />}
        {detail.data && (
          <>
            <section aria-labelledby="bill-schedule">
              <h3 id="bill-schedule" className="mb-2 text-sm font-medium">
                Due dates
              </h3>
              <ul className="flex flex-col divide-y divide-border/70 text-sm">
                {detail.data.schedule.map((o) => (
                  <li key={o.date} className="flex items-center justify-between gap-3 py-2">
                    <span>
                      {dayLabel(o.date, { month: 'short', day: 'numeric', year: 'numeric' })}
                    </span>
                    <span className="flex items-center gap-3">
                      <span className="tabular">{peso(o.amount)}</span>
                      <StatusBadge status={o.status} />
                    </span>
                  </li>
                ))}
              </ul>
            </section>
            <section aria-labelledby="bill-payments">
              <h3 id="bill-payments" className="mb-2 text-sm font-medium">
                Payments
              </h3>
              {detail.data.payments.length === 0 ? (
                <p className="text-sm text-muted-foreground">No payments yet.</p>
              ) : (
                <ul className="flex flex-col divide-y divide-border/70 text-sm">
                  {detail.data.payments.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center gap-3 py-2">
                      <span className="flex-1">
                        Due {dayLabel(p.dueDate)}, paid {dayLabel(p.paidOn)}
                        {p.paymentMethod && ` with ${p.paymentMethod.name}`}
                        {p.note && <span className="block text-muted-foreground">{p.note}</span>}
                      </span>
                      <span className="tabular">{peso(p.amount)}</span>
                      <Button variant="ghost" size="sm" onClick={() => undo(p.id)}>
                        <Undo2 aria-hidden />
                        {confirm === p.id ? 'Confirm undo' : 'Undo'}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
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
