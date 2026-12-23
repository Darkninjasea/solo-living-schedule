import { useSearchParams } from 'react-router';
import { MoneyFlow, SpendingRing } from '../features/finance/summary';
import { useNewFromLink } from '../hooks/useNewFromLink';
import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDownLeft, ArrowUpRight, Download, Plus, Search, Users } from 'lucide-react';
import { monthRange, todayLocal, type TransactionDTO, type TransactionType } from '@sls/shared';
import {
  Badge,
  Button,
  Dialog,
  Input,
  SegmentedControl,
  Select,
  Skeleton,
  cn,
  toast,
} from '@sls/ui';
import {
  CategoryBars,
  DailyBars,
  MonthPicker,
  PageHeader,
  TransactionDialog,
  currentMonth,
  dayLabel,
  peso,
  refreshFinance,
  useFinanceOptions,
} from '../features/finance/finance-ui';
import { errorMessage } from '../services/api';
import { financeApi } from '../services/endpoints';
import { queryKeys } from '../services/query-client';
import { saveTextFile } from '../services/save-file';
import { useAccess } from '../hooks/useAccess';

const PAGE_SIZE = 50;
type TypeFilter = 'ALL' | TransactionType;

export function FinancePage() {
  const qc = useQueryClient();
  const { isPartner, ownerName, access } = useAccess();
  const options = useFinanceOptions();
  // Search opens a transaction's month with its words already filled in.
  const [params] = useSearchParams();
  const [month, setMonth] = useState(() => {
    const asked = params.get('month');
    return asked && /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) ? asked : currentMonth();
  });
  const [type, setType] = useState<TypeFilter>('ALL');
  const [category, setCategory] = useState('');
  const [search, setSearch] = useState(() => params.get('q') ?? '');
  const [query, setQuery] = useState(() => params.get('q') ?? '');
  const [pages, setPages] = useState(1);
  const [dialog, setDialog] = useState<{ tx: TransactionDTO | null; type: TransactionType } | null>(
    null,
  );
  const { start, end } = monthRange(month);
  useNewFromLink((kind) => setDialog({ tx: null, type: kind === 'income' ? 'INCOME' : 'EXPENSE' }));

  useEffect(() => {
    document.title = 'Finance · SOLO LIVING SCHEDULE';
  }, []);
  useEffect(() => {
    const t = setTimeout(() => setQuery(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);

  const filters = {
    from: start,
    to: end,
    type: type === 'ALL' ? undefined : type,
    category: category || undefined,
    q: query || undefined,
    page: 1,
    pageSize: PAGE_SIZE * pages,
  };
  const summary = useQuery({
    queryKey: queryKeys.financeSummary(month),
    queryFn: () => financeApi.summary(month),
  });
  const list = useQuery({
    queryKey: queryKeys.transactions(filters),
    queryFn: () => financeApi.transactions(filters),
    placeholderData: keepPreviousData,
  });

  const exportCsv = async () => {
    try {
      const csv = await financeApi.exportCsv(start, end);
      await saveTextFile(`transactions-${month}.csv`, csv);
    } catch (err) {
      toast.error("The CSV wasn't saved", {
        description: err instanceof Error ? errorMessage(err, err.message) : undefined,
      });
    }
  };

  const categoryOptions =
    type === 'INCOME'
      ? options.data?.incomeCategories
      : type === 'EXPENSE'
        ? options.data?.expenseCategories
        : [...(options.data?.expenseCategories ?? []), ...(options.data?.incomeCategories ?? [])];
  const totals = summary.data?.totals;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Finance"
        subtitle={
          isPartner
            ? `${ownerName}’s income and expenses, in pesos.`
            : 'Income and expenses, in pesos.'
        }
        actions={
          <>
            <Button variant="outline" onClick={exportCsv}>
              <Download aria-hidden />
              Export CSV
            </Button>
            <Button variant="secondary" onClick={() => setDialog({ tx: null, type: 'INCOME' })}>
              <Plus aria-hidden />
              Add income
            </Button>
            <Button onClick={() => setDialog({ tx: null, type: 'EXPENSE' })}>
              <Plus aria-hidden />
              Add expense
            </Button>
          </>
        }
      />

      <MonthPicker
        month={month}
        onChange={(m) => {
          setMonth(m);
          setPages(1);
        }}
      />

      <section aria-label="Month summary" className="holo rounded-shell">
        <div className="grid gap-6 p-5 sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] lg:gap-12">
          {totals ? <MoneyFlow month={month} totals={totals} /> : <Skeleton className="h-52" />}
          <div className="min-w-0 lg:border-l lg:border-border lg:pl-12">
            <h2 className="mb-4 font-display text-base font-semibold">Spending by day</h2>
            {summary.data ? (
              <DailyBars key={month} days={summary.data.byDay} today={todayLocal()} />
            ) : (
              <Skeleton className="h-36" />
            )}
          </div>
        </div>
      </section>

      <section aria-labelledby="by-category" className="glass-spot rounded-panel p-5 sm:p-7">
        <h2 id="by-category" className="mb-5 font-display text-lg font-semibold">
          Spending by category
        </h2>
        {summary.data ? (
          <div className="grid items-center gap-8 md:grid-cols-[13rem_minmax(0,1fr)]">
            {totals && summary.data.byCategory.length > 0 && (
              <SpendingRing key={month} items={summary.data.byCategory} total={totals.expenses} />
            )}
            <div className={summary.data.byCategory.length > 0 ? undefined : 'md:col-span-2'}>
              <CategoryBars items={summary.data.byCategory} colors />
            </div>
          </div>
        ) : (
          <Skeleton className="h-40" />
        )}
      </section>

      <section aria-labelledby="entries" className="flex flex-col gap-3">
        <h2 id="entries" className="font-display text-lg font-semibold">
          Entries
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            label="Show"
            value={type}
            onValueChange={(v) => {
              setType(v);
              setCategory('');
            }}
            options={[
              { value: 'ALL', label: 'All' },
              { value: 'EXPENSE', label: 'Expenses' },
              { value: 'INCOME', label: 'Income' },
            ]}
          />
          <Select
            aria-label="Category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="w-44"
          >
            <option value="">All categories</option>
            {categoryOptions?.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.name}
              </option>
            ))}
          </Select>
          <div className="relative min-w-48 flex-1">
            <Search
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              aria-label="Search descriptions"
              placeholder="Search"
              className="pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        {list.isError && <p className="text-sm text-destructive">{errorMessage(list.error)}</p>}
        {list.isPending && <Skeleton className="h-40" />}
        {list.data && list.data.items.length === 0 && (
          <div className="glass rounded-panel p-6 text-sm text-muted-foreground">
            {query || category || type !== 'ALL'
              ? 'Nothing matches these filters.'
              : 'Nothing recorded this month yet. Add your first expense or income.'}
          </div>
        )}
        {list.data && list.data.items.length > 0 && (
          <ul className="glass divide-y divide-border/70 rounded-panel" aria-label="Entries">
            {list.data.items.map((t, i, items) => (
              <li key={t.id}>
                {t.date !== items[i - 1]?.date && (
                  <p className="bg-[linear-gradient(90deg,rgb(49_139_255/0.12),transparent)] px-4 py-2 text-xs font-medium text-muted-foreground">
                    {t.date === todayLocal()
                      ? 'Today'
                      : dayLabel(t.date, { weekday: 'long', month: 'long', day: 'numeric' })}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => setDialog({ tx: t, type: t.type })}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-card/40 focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <span
                    aria-hidden
                    className={cn(
                      'grid size-9 shrink-0 place-items-center rounded-full',
                      t.type === 'INCOME' ? 'bg-success/14 text-success' : 'bg-azure/14 text-azure',
                    )}
                  >
                    {t.type === 'INCOME' ? (
                      <ArrowDownLeft className="size-4" />
                    ) : (
                      <ArrowUpRight className="size-4" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 font-medium">
                      <span className="truncate">{t.description}</span>
                      {t.bill && <Badge variant="outline">Bill</Badge>}
                      {access.partner && !isPartner && t.visibility === 'SHARED' && (
                        <span
                          className="inline-flex shrink-0 items-center text-primary"
                          title={`Shared with ${access.partner.displayName}`}
                        >
                          <Users aria-hidden className="size-3.5" />
                          <span className="sr-only">Shared with {access.partner.displayName}</span>
                        </span>
                      )}
                      {t.sharedExpenseId && <Badge variant="outline">Shared expense</Badge>}
                    </span>
                    <span className="block truncate text-sm text-muted-foreground">
                      {t.categoryName}
                      {t.paymentMethod ? `, ${t.paymentMethod.name}` : ''}
                    </span>
                  </span>
                  <span
                    className={cn(
                      'shrink-0 font-medium tabular',
                      t.type === 'INCOME' && 'text-success',
                    )}
                  >
                    {t.type === 'INCOME' ? '+' : '−'}
                    {peso(t.amount)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {list.data && list.data.total > list.data.items.length && (
          <Button variant="outline" className="self-start" onClick={() => setPages((p) => p + 1)}>
            Show more ({list.data.total - list.data.items.length} left)
          </Button>
        )}
      </section>

      <Dialog open={dialog !== null} onOpenChange={(open) => !open && setDialog(null)}>
        {dialog && (
          <TransactionDialog
            key={dialog.tx?.id ?? `new-${dialog.type}`}
            transaction={dialog.tx}
            defaultType={dialog.type}
            onClose={() => setDialog(null)}
            onSaved={() => refreshFinance(qc)}
          />
        )}
      </Dialog>
    </div>
  );
}
