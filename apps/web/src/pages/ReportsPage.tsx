import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, ChevronLeft, ChevronRight, Info, Sparkles } from 'lucide-react';
import {
  REPORT_KINDS,
  formatLocalTime12,
  formatPeso,
  isLocalDate,
  parseMoney,
  reportPeriod,
  shiftReportPeriod,
  todayLocal,
  type RecommendationDTO,
  type ReportDTO,
  type ReportKind,
} from '@sls/shared';
import { Badge, Button, SegmentedControl, Skeleton, Spinner, toast } from '@sls/ui';
import { CategoryBars, Meter, PageHeader, Stat } from '../features/finance/finance-ui';
import { AiNotice, AiTag, Figure, Panel } from '../features/intelligence/ai-ui';
import { aiReady, useAiStatus } from '../features/intelligence/ai-status';
import { hm } from '../features/sleep/sleep-ui';
import { errorMessage } from '../services/api';
import { reportsApi, type ReportSummaryDTO } from '../services/endpoints';
import { queryKeys } from '../services/query-client';

const KIND_LABELS: Record<ReportKind, string> = { daily: 'Day', weekly: 'Week', monthly: 'Month' };
const pesos = (v: string) => formatPeso(parseMoney(v));
const clock = (t: string | null) => (t ? formatLocalTime12(t) : '—');
const of = (a: number, b: number) => `${a} of ${b}`;

export function ReportsPage() {
  const [params, setParams] = useSearchParams();
  const today = todayLocal();
  const kind = (REPORT_KINDS as readonly string[]).includes(params.get('kind') ?? '')
    ? (params.get('kind') as ReportKind)
    : 'weekly';
  const rawDate = params.get('date');
  const date = rawDate && isLocalDate(rawDate) && rawDate <= today ? rawDate : today;
  const period = reportPeriod(kind, date);
  const go = (next: { kind?: ReportKind; date?: string }) =>
    setParams({ kind: next.kind ?? kind, date: next.date ?? date }, { replace: true });

  const report = useQuery({
    queryKey: queryKeys.report(kind, period.from),
    queryFn: async () => (await reportsApi.get(kind, period.from)).report,
  });
  const recs = useQuery({
    queryKey: queryKeys.recommendations,
    queryFn: async () => (await reportsApi.recommendations()).items,
  });
  const prev = shiftReportPeriod(period, -1);
  const next = shiftReportPeriod(period, 1);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Reports & Analytics"
        subtitle="Calculated from your own records. Nothing is estimated: anything not recorded is shown as missing."
      />

      <div className="flex flex-wrap items-center gap-3">
        <SegmentedControl
          label="Report period"
          value={kind}
          onValueChange={(k) => go({ kind: k })}
          options={REPORT_KINDS.map((k) => ({ value: k, label: KIND_LABELS[k] }))}
        />
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Previous period"
            onClick={() => go({ date: prev.from })}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <p className="min-w-40 text-center font-medium tabular" aria-live="polite">
            {period.label}
          </p>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Next period"
            disabled={next.from > today}
            onClick={() => go({ date: next.from })}
          >
            <ChevronRight className="size-4" />
          </Button>
        </div>
        {period.to < today && (
          <Button variant="outline" size="sm" onClick={() => go({ date: today })}>
            Back to now
          </Button>
        )}
      </div>

      {report.isPending ? (
        <div className="grid gap-4 sm:grid-cols-3">
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
      ) : report.isError ? (
        <p role="alert" className="text-destructive">
          {errorMessage(report.error)}
        </p>
      ) : (
        <ReportBody report={report.data} />
      )}

      {report.data && <SummaryPanel report={report.data} />}

      <Suggestions items={recs.data} loading={recs.isPending} />

      {kind === 'weekly' && <SavedWeeks onOpen={(d) => go({ kind: 'weekly', date: d })} />}
    </div>
  );
}

function ReportBody({ report: r }: { report: ReportDTO }) {
  const f = r.finance;
  const p = r.productivity;
  const progress = r.complete
    ? 'complete'
    : `${r.daysElapsed} of ${r.kind === 'daily' ? 1 : r.kind === 'weekly' ? 7 : 'the'} days so far`;
  return (
    <>
      <p className="-mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <Badge variant={r.complete ? 'muted' : 'outline'}>
          {r.complete ? 'Period complete' : 'In progress'}
        </Badge>
        {!r.complete && <span>{progress}</span>}
        {r.gaps.length > 0 && <span>Not recorded: {r.gaps.join(' · ').toLowerCase()}.</span>}
      </p>

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Income" value={pesos(f.income)} />
        <Stat
          label="Expenses"
          value={pesos(f.expenses)}
          hint={`${f.transactions} ${f.transactions === 1 ? 'transaction' : 'transactions'}`}
        />
        <Stat label="Net" value={pesos(f.net)} tone={parseMoney(f.net) < 0 ? 'bad' : undefined} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Spending" description="Expenses by category in this period.">
          <CategoryBars items={f.byCategory} />
          <dl className="mt-5 grid grid-cols-3 gap-4 border-t border-border/60 pt-4">
            <Figure label="Groceries" value={pesos(f.groceries)} />
            <Figure label="Eating out" value={pesos(f.eatingOut)} />
            <Figure label="Home & utilities" value={pesos(f.homeAndUtilities)} />
          </dl>
        </Panel>

        <Panel
          title={`Budget · ${new Intl.DateTimeFormat('en-PH', { month: 'long', timeZone: 'UTC' }).format(new Date(`${f.budget.month}-01T00:00:00Z`))}`}
          description="Month to date, for the month this period ends in."
          action={
            <Link to="/budget" className="text-sm text-primary hover:underline">
              Budget
            </Link>
          }
        >
          {f.budget.configured ? (
            <>
              <div className="flex items-baseline justify-between gap-3">
                <p className="font-display text-2xl font-semibold tabular">
                  {pesos(f.budget.remaining)}
                </p>
                <p className="text-sm text-muted-foreground">
                  left · {f.budget.percentUsed ?? 0}% used
                </p>
              </div>
              <div className="mt-3">
                <Meter percent={f.budget.percentUsed} label="Living budget used" />
              </div>
              {f.budget.categoriesNearOrOver.length > 0 && (
                <ul className="mt-4 flex flex-col gap-1.5 text-sm">
                  {f.budget.categoriesNearOrOver.map((c) => (
                    <li key={c.name} className="flex justify-between gap-3">
                      <span>{c.name}</span>
                      <span className={c.percent >= 100 ? 'text-destructive tabular' : 'tabular'}>
                        {pesos(c.spent)} of {pesos(c.limit)} ({c.percent}%)
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">No budget is set for this month.</p>
          )}
          <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-border/60 pt-4 sm:grid-cols-3">
            <Figure label="Bills due" value={f.bills.dueInPeriod} hint={pesos(f.bills.dueAmount)} />
            <Figure
              label="Bills paid"
              value={f.bills.paidInPeriod}
              hint={pesos(f.bills.paidAmount)}
            />
            <Figure label="Overdue now" value={f.bills.overdueNow} />
            <Figure label="Saved" value={pesos(f.savings.contributions)} />
            <Figure label="Withdrawn" value={pesos(f.savings.withdrawals)} />
          </dl>
        </Panel>

        <Panel title="Tasks and time" description="From your tasks and schedule.">
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <Figure label="Tasks completed" value={p.tasksCompleted} />
            <Figure label="Due, done on time" value={of(p.tasksDueDoneOnTime, p.tasksDue)} />
            <Figure label="Overdue now" value={p.overdueNow} />
            <Figure label="Events" value={p.events} />
            <Figure label="Routines" value={p.routines} />
            <Figure label="Scheduled" value={hm(p.scheduledMinutes)} />
          </dl>
          {p.byCategory.length > 0 && (
            <ul className="mt-5 flex flex-col gap-1.5 border-t border-border/60 pt-4 text-sm">
              {p.byCategory.map((c) => (
                <li key={c.name} className="flex items-center gap-2">
                  <span
                    aria-hidden
                    className="size-2.5 rounded-full"
                    style={{ background: c.color ?? 'var(--color-muted-foreground)' }}
                  />
                  <span className="flex-1">{c.name}</span>
                  <span className="text-muted-foreground tabular">
                    {c.count} · {hm(c.minutes)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          title="Habits"
          description={
            r.habits.percent === null
              ? 'Check-ins against what each habit asks for.'
              : `${r.habits.percent}% of expected check-ins done.`
          }
        >
          {r.habits.items.length === 0 ? (
            <p className="text-sm text-muted-foreground">No habits set up.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {r.habits.items.map((h) => (
                <li key={h.name}>
                  <div className="mb-1 flex justify-between gap-3 text-sm">
                    <span>{h.name}</span>
                    <span className="text-muted-foreground tabular">
                      {h.expected === null ? `${h.done} done` : of(h.done, h.expected)}
                      {h.rest > 0 && ` · ${h.rest} rest`}
                    </span>
                  </div>
                  {h.expected !== null && h.expected > 0 && (
                    <Meter
                      percent={Math.round((h.done / h.expected) * 100)}
                      label={`${h.name} progress`}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Food" description="Meals planned and food logged.">
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Figure label="Meals planned" value={r.meals.planned} />
            <Figure label="Eaten" value={r.meals.eaten} />
            <Figure label="Skipped" value={r.meals.skipped} />
            <Figure label="Not marked" value={r.meals.notMarked} />
          </dl>
          <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-border/60 pt-4 sm:grid-cols-3">
            <Figure label="Days with food logged" value={r.nutrition.daysLogged} />
            <Figure
              label="Average calories"
              value={r.nutrition.avgKcal === null ? '—' : `${r.nutrition.avgKcal} kcal`}
              hint={
                r.nutrition.targetKcal ? `Target ${r.nutrition.targetKcal} kcal` : 'No target set'
              }
            />
            <Figure
              label="Average protein"
              value={r.nutrition.avgProtein === null ? '—' : `${r.nutrition.avgProtein} g`}
              hint={
                r.nutrition.targetProtein
                  ? `Target ${r.nutrition.targetProtein} g`
                  : 'No target set'
              }
            />
          </dl>
        </Panel>

        <Panel title="Sleep" description="What you logged. A description, not a health assessment.">
          {r.sleep.nights === 0 ? (
            <p className="text-sm text-muted-foreground">No sleep logged in this period.</p>
          ) : (
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <Figure label="Nights logged" value={r.sleep.nights} />
              <Figure label="Average sleep" value={hm(r.sleep.avgSleepMinutes)} />
              <Figure
                label="Shortest / longest"
                value={`${hm(r.sleep.shortestMinutes)} / ${hm(r.sleep.longestMinutes)}`}
              />
              <Figure
                label="Usual bedtime"
                value={clock(r.sleep.usualBedtime)}
                hint={
                  r.sleep.bedtimeSpreadMinutes !== null
                    ? `Varied by about ${hm(r.sleep.bedtimeSpreadMinutes)}`
                    : undefined
                }
              />
              <Figure label="Usual wake time" value={clock(r.sleep.usualWakeTime)} />
              <Figure
                label="Met your goal"
                value={
                  r.sleep.nightsMeetingGoal === null
                    ? 'No goal set'
                    : of(r.sleep.nightsMeetingGoal, r.sleep.nights)
                }
              />
            </dl>
          )}
        </Panel>
      </div>
    </>
  );
}

function SummaryPanel({ report }: { report: ReportDTO }) {
  const status = useAiStatus();
  const qc = useQueryClient();
  const [result, setResult] = useState<{ key: string; summary: ReportSummaryDTO } | null>(null);
  const key = `${report.kind}:${report.from}`;
  const summarize = useMutation({
    mutationFn: () => reportsApi.summarize(report.kind, report.from),
    onSuccess: (res) => {
      setResult({ key, summary: res.summary });
      void qc.invalidateQueries({ queryKey: queryKeys.reportHistory });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const shown = result?.key === key ? result.summary : null;
  return (
    <Panel
      id="summary"
      title="Summary in words"
      description="Optional. Written by AI from the figures above only; it never adds numbers of its own."
      action={
        aiReady(status.data) ? (
          <Button onClick={() => summarize.mutate()} disabled={summarize.isPending}>
            {summarize.isPending ? (
              <Spinner className="size-4" label="Writing" />
            ) : (
              <Sparkles className="size-4" />
            )}
            {shown ? 'Write again' : 'Write a summary'}
          </Button>
        ) : undefined
      }
    >
      <AiNotice status={status.data} feature="the written summary" />
      {shown && (
        <div className="flex flex-col gap-3">
          <AiTag>AI summary of this report</AiTag>
          {shown.summary ? (
            <p className="max-w-prose leading-relaxed">{shown.summary}</p>
          ) : (
            <p className="text-muted-foreground">
              The AI's summary quoted figures that aren't in this report, so it was not shown.
            </p>
          )}
          {shown.highlights.length > 0 && (
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {shown.highlights.map((h) => (
                <li key={h}>{h}</li>
              ))}
            </ul>
          )}
          <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
            <Info aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            {shown.dropped > 0
              ? `${shown.dropped} ${shown.dropped === 1 ? 'sentence was' : 'sentences were'} removed because ${shown.dropped === 1 ? 'it quoted' : 'they quoted'} figures not in this report. `
              : ''}
            {shown.includesSleep
              ? 'Sleep figures were included, as you allowed in Health.'
              : 'Sleep figures were not sent to the AI.'}
          </p>
        </div>
      )}
    </Panel>
  );
}

function Suggestions({
  items,
  loading,
}: {
  items: RecommendationDTO[] | undefined;
  loading: boolean;
}) {
  return (
    <Panel
      title="Suggestions"
      description="Plain rules over your records. Each says what it is based on."
    >
      {loading ? (
        <Skeleton className="h-16" />
      ) : !items || items.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing needs attention right now.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border/60">
          {items.map((r) => (
            <li key={r.id} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
              <span
                aria-hidden
                className={
                  r.priority === 1
                    ? 'mt-1.5 size-2 shrink-0 rounded-full bg-destructive'
                    : r.priority === 2
                      ? 'mt-1.5 size-2 shrink-0 rounded-full bg-warning'
                      : 'mt-1.5 size-2 shrink-0 rounded-full bg-primary'
                }
              />
              <div className="min-w-0 flex-1">
                <p className="font-medium">{r.title}</p>
                <p className="text-sm text-muted-foreground">{r.basis}</p>
              </div>
              <Link
                to={r.link}
                className="mt-0.5 shrink-0 text-primary"
                aria-label={`Open: ${r.title}`}
              >
                <ArrowRight className="size-4" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function SavedWeeks({ onOpen }: { onOpen: (weekStart: string) => void }) {
  const history = useQuery({
    queryKey: queryKeys.reportHistory,
    queryFn: async () => (await reportsApi.history()).items,
  });
  if (!history.data || history.data.length === 0) return null;
  return (
    <Panel
      title="Saved weeks"
      description="Saved every Monday by the weekly-report automation, or when a finished week is summarized."
    >
      <ul className="flex flex-wrap gap-2">
        {history.data.map((w) => (
          <li key={w.weekStart}>
            <Button variant="outline" size="sm" onClick={() => onOpen(w.weekStart)}>
              {w.label}
              {w.summary && (
                <Sparkles aria-label="has an AI summary" className="size-3.5 text-primary" />
              )}
            </Button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
