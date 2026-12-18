import { useEffect, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2, TriangleAlert } from 'lucide-react';
import {
  BUDGET_ALERT_LEVELS,
  EXPENSE_CATEGORIES,
  parseMoney,
  shiftMonth,
  type BudgetResponse,
  type ExpenseCategory,
} from '@sls/shared';
import { budgetInputSchema } from '@sls/validation';
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  Field,
  Input,
  Select,
  Skeleton,
  Spinner,
  ToggleChips,
  cn,
  toast,
} from '@sls/ui';
import {
  Meter,
  MonthPicker,
  PageHeader,
  currentMonth,
  monthLabel,
  peso,
  refreshFinance,
} from '../features/finance/finance-ui';
import { useFormErrors } from '../hooks/useFormErrors';
import { errorMessage } from '../services/api';
import { budgetsApi } from '../services/endpoints';
import { queryKeys } from '../services/query-client';

function Line({
  term,
  value,
  sign,
  strong,
  hint,
}: {
  term: string;
  value: string;
  sign?: '−' | '=';
  strong?: boolean;
  hint?: string;
}) {
  return (
    <div
      className={cn(
        'flex items-baseline justify-between gap-4 py-2.5',
        strong && 'border-t border-border pt-3',
      )}
    >
      <dt className={cn('text-sm', strong ? 'font-medium' : 'text-muted-foreground')}>
        {sign && (
          <span aria-hidden className="mr-2 inline-block w-3 text-muted-foreground">
            {sign}
          </span>
        )}
        {term}
        {hint && <span className="block pl-5 text-xs text-muted-foreground">{hint}</span>}
      </dt>
      <dd
        className={cn(
          'text-right tabular',
          strong ? 'font-display text-lg font-semibold' : 'text-sm font-medium',
        )}
      >
        {value}
      </dd>
    </div>
  );
}

export function BudgetPage() {
  const qc = useQueryClient();
  const [month, setMonth] = useState(currentMonth);
  const [editing, setEditing] = useState<BudgetResponse | null>(null);
  const budget = useQuery({
    queryKey: queryKeys.budget(month),
    queryFn: () => budgetsApi.get(month),
  });

  useEffect(() => {
    document.title = 'Budget Planner · SOLO LIVING SCHEDULE';
  }, []);

  const startFromLastMonth = async () => {
    try {
      const previous = await budgetsApi.get(shiftMonth(month, -1));
      if (!previous.configured) {
        toast.info(`There's no budget for ${monthLabel(shiftMonth(month, -1))} to copy.`);
        return;
      }
      setEditing({ ...previous, month, configured: false });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const b = budget.data;
  const s = b?.status;
  const isCurrent = month === currentMonth();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Budget Planner"
        subtitle="What's left to live on after bills, savings and essentials, and what that means per day."
        actions={
          b && (
            <Button onClick={() => setEditing(b)}>
              <Pencil aria-hidden />
              {b.configured ? 'Edit plan' : 'Plan this month'}
            </Button>
          )
        }
      />
      <MonthPicker month={month} onChange={setMonth} />

      {budget.isError && <p className="text-sm text-destructive">{errorMessage(budget.error)}</p>}
      {budget.isPending && <Skeleton className="h-72" />}

      {b && s && (
        <>
          {!b.configured && (
            <Alert>
              <span className="flex flex-wrap items-center gap-x-3 gap-y-2">
                No plan for {monthLabel(month)} yet, so nothing is reserved and the figures use the
                income you've recorded.
                <Button size="sm" variant="outline" onClick={startFromLastMonth}>
                  Copy last month's plan
                </Button>
              </span>
            </Alert>
          )}

          <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
            <section aria-labelledby="living-budget" className="glass rounded-panel p-5">
              <h2 id="living-budget" className="font-display text-base font-semibold">
                Living budget
              </h2>
              <dl className="mt-2">
                <Line
                  term={s.incomeSource === 'planned' ? 'Planned income' : 'Income recorded'}
                  value={peso(s.income)}
                  hint={
                    s.incomeSource === 'planned'
                      ? `${peso(s.actualIncome)} recorded so far`
                      : undefined
                  }
                />
                <Line sign="−" term="Bills due this month" value={peso(s.reservedBills)} />
                <Line sign="−" term="Planned savings" value={peso(s.plannedSavings)} />
                <Line sign="−" term="Reserved essentials" value={peso(s.reservedEssentials)} />
                <Line sign="=" term="Available to live on" value={peso(s.availableLiving)} strong />
                <Line sign="−" term="Spent from it" value={peso(s.spentLiving)} />
                <Line
                  sign="="
                  term={s.overspent ? 'Over budget by' : 'Remaining'}
                  value={peso(s.overspent ? s.remaining.replace('-', '') : s.remaining)}
                  strong
                />
              </dl>
              <div className="mt-4">
                <Meter
                  percent={s.percentUsed}
                  label="Share of the living budget used"
                  marks={b.alertLevels}
                />
                <p className="mt-2 text-xs text-muted-foreground">
                  {s.percentUsed === null
                    ? 'Nothing to measure against yet.'
                    : `${s.percentUsed}% used.`}{' '}
                  Bill payments ({peso(s.billPayments)}) and money put into savings don't count
                  twice.
                </p>
              </div>
            </section>

            <section
              aria-labelledby="allowance"
              className="glass flex flex-col gap-3 rounded-panel p-5"
            >
              <h2 id="allowance" className="font-display text-base font-semibold">
                Daily allowance
              </h2>
              {s.dailyAllowance === null ? (
                <p className="text-sm text-muted-foreground">This month is over.</p>
              ) : (
                <>
                  <p
                    className={cn(
                      'font-display text-4xl font-semibold tabular',
                      s.overspent && 'text-destructive',
                    )}
                  >
                    {peso(s.dailyAllowance)}
                    <span className="ml-2 text-base font-normal text-muted-foreground">a day</span>
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {s.daysLeft} {s.daysLeft === 1 ? 'day' : 'days'} left
                    {isCurrent ? ', including today' : ''}.
                  </p>
                  {isCurrent && s.leftToday !== null && (
                    <p className="text-sm">
                      Spent today <span className="font-medium tabular">{peso(s.spentToday)}</span>,{' '}
                      {parseMoney(s.leftToday) >= 0 ? (
                        <>
                          <span className="font-medium tabular">{peso(s.leftToday)}</span> left
                        </>
                      ) : (
                        <span className="font-medium text-destructive tabular">
                          {peso(s.leftToday.replace('-', ''))} over
                        </span>
                      )}
                      .
                    </p>
                  )}
                  {s.overspent && (
                    <p className="text-sm text-destructive">
                      The living budget is used up for this month.
                    </p>
                  )}
                </>
              )}
              {b.alerts.length > 0 && (
                <ul
                  className="mt-auto flex flex-col gap-1 text-sm"
                  aria-label="Budget alerts reached"
                >
                  {b.alerts
                    .filter((a, i, all) => !all.slice(i + 1).some((x) => x.scope === a.scope))
                    .map((a) => (
                      <li key={a.scope} className="flex items-center gap-2">
                        <TriangleAlert
                          aria-hidden
                          className={cn(
                            'size-4',
                            a.level >= 100 ? 'text-destructive' : 'text-warning',
                          )}
                        />
                        {a.name}: {a.percent}% used
                      </li>
                    ))}
                </ul>
              )}
            </section>
          </div>

          <section aria-labelledby="categories" className="glass rounded-panel p-5">
            <h2 id="categories" className="font-display text-base font-semibold">
              Categories
            </h2>
            {b.lines.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">
                No category limits. Add some in the plan to get alerts at {b.alertLevels.join(', ')}
                %.
              </p>
            ) : (
              <ul className="mt-3 flex flex-col gap-4">
                {b.lines.map((l) => (
                  <li key={l.category} className="flex flex-col gap-1.5">
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="flex items-center gap-2 font-medium">
                        {l.name}
                        {l.reserved && <Badge variant="outline">Reserved</Badge>}
                      </span>
                      <span className="tabular text-muted-foreground">
                        {peso(l.spent)}
                        {l.limit && ` of ${peso(l.limit)}`}
                      </span>
                    </div>
                    {l.limit && (
                      <Meter
                        percent={l.percent}
                        label={`${l.name}: share of the ${l.reserved ? 'reserve' : 'limit'} used`}
                        marks={l.reserved ? [] : b.alertLevels}
                      />
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        {editing && (
          <BudgetDialog
            key={`${editing.month}-${editing.configured}`}
            month={month}
            budget={editing}
            onClose={() => setEditing(null)}
            onSaved={() => refreshFinance(qc)}
          />
        )}
      </Dialog>
    </div>
  );
}

interface LineForm {
  category: ExpenseCategory;
  limit: string;
  reserved: boolean;
}

function BudgetDialog({
  month,
  budget,
  onClose,
  onSaved,
}: {
  month: string;
  budget: BudgetResponse;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { errors, validate, fromServer } = useFormErrors();
  const [plannedIncome, setPlannedIncome] = useState(budget.plannedIncome ?? '');
  const [plannedSavings, setPlannedSavings] = useState(
    budget.plannedSavings === '0.00' ? '' : budget.plannedSavings,
  );
  const [levels, setLevels] = useState(budget.alertLevels.map(String));
  const [lines, setLines] = useState<LineForm[]>(
    budget.lines.map((l) => ({ category: l.category, limit: l.limit ?? '', reserved: l.reserved })),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const unused = EXPENSE_CATEGORIES.filter((c) => !lines.some((l) => l.category === c.slug));

  const update = (i: number, change: Partial<LineForm>) =>
    setLines((all) => all.map((l, j) => (j === i ? { ...l, ...change } : l)));

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsed = validate(budgetInputSchema, {
      month,
      plannedIncome: plannedIncome.trim() ? plannedIncome : null,
      plannedSavings: plannedSavings.trim() ? plannedSavings : '0',
      alertLevels: levels.map(Number),
      lines: lines.map((l) => ({
        category: l.category,
        limit: l.limit.trim() ? l.limit : null,
        reserved: l.reserved,
      })),
    });
    if (!parsed) return;
    setSaving(true);
    try {
      await budgetsApi.save(parsed);
      toast.success('Budget saved');
      onSaved();
      onClose();
    } catch (err) {
      if (!fromServer(err)) setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <DialogContent title={`Budget for ${monthLabel(month)}`} size="lg">
      <form noValidate onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
        <DialogBody className="flex flex-col gap-5">
          {error && (
            <Alert variant="destructive">
              <TriangleAlert aria-hidden />
              <span>{error}</span>
            </Alert>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              id="budget-income"
              label="Planned income (₱)"
              inputMode="decimal"
              value={plannedIncome}
              onChange={(e) => setPlannedIncome(e.target.value)}
              error={errors.plannedIncome}
              hint="Leave empty to use the income you record"
            />
            <Field
              id="budget-savings"
              label="Planned savings (₱)"
              inputMode="decimal"
              value={plannedSavings}
              onChange={(e) => setPlannedSavings(e.target.value)}
              error={errors.plannedSavings}
              hint="Set aside before living expenses"
            />
          </div>
          <p className="text-sm text-muted-foreground">
            Bills due this month are reserved automatically from Bills &amp; Payments.
          </p>
          <ToggleChips
            label="Alert me when spending reaches"
            values={levels}
            onValuesChange={setLevels}
            options={BUDGET_ALERT_LEVELS.map((l) => ({ value: String(l), label: `${l}%` }))}
          />

          <fieldset className="flex flex-col gap-3">
            <legend className="mb-1 text-sm font-medium">Categories</legend>
            <p className="text-sm text-muted-foreground">
              A limit warns you as you approach it. A reserved amount is set aside up front for an
              essential such as groceries; spending in it draws on that reserve first.
            </p>
            {lines.map((l, i) => (
              <div
                key={l.category}
                className="grid grid-cols-[1fr_8rem_auto_auto] items-center gap-2"
              >
                <Select
                  aria-label={`Category ${i + 1}`}
                  value={l.category}
                  onChange={(e) => update(i, { category: e.target.value as ExpenseCategory })}
                >
                  {EXPENSE_CATEGORIES.filter(
                    (c) => c.slug === l.category || unused.some((u) => u.slug === c.slug),
                  ).map((c) => (
                    <option key={c.slug} value={c.slug}>
                      {c.name}
                    </option>
                  ))}
                </Select>
                <Input
                  aria-label={`Amount for ${EXPENSE_CATEGORIES.find((c) => c.slug === l.category)?.name}`}
                  inputMode="decimal"
                  placeholder="0.00"
                  value={l.limit}
                  onChange={(e) => update(i, { limit: e.target.value })}
                  aria-invalid={Boolean(errors[`lines.${i}.limit`])}
                />
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={l.reserved}
                    onCheckedChange={(v) => update(i, { reserved: v === true })}
                  />
                  Reserved
                </label>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Remove category"
                  onClick={() => setLines((all) => all.filter((_, j) => j !== i))}
                >
                  <Trash2 aria-hidden />
                </Button>
                {errors[`lines.${i}.limit`] && (
                  <p className="col-span-4 text-sm text-destructive">
                    {errors[`lines.${i}.limit`]}
                  </p>
                )}
              </div>
            ))}
            {unused.length > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="self-start"
                onClick={() =>
                  setLines((all) => [
                    ...all,
                    { category: unused[0]!.slug, limit: '', reserved: false },
                  ])
                }
              >
                <Plus aria-hidden />
                Add category
              </Button>
            )}
          </fieldset>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving && <Spinner label="Saving" />}
            Save budget
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
