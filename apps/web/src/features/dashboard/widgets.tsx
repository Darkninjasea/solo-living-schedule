import { createContext, Suspense, useContext, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ChevronDown, TriangleAlert } from 'lucide-react';
import {
  formatDateTime,
  formatRelative,
  getWidgetDefinition,
  todayLocal,
  type AccountSecurityWidgetData,
  type DashboardWidgetId,
  type DashboardWidgetPayload,
  type DashboardWidgetSize,
} from '@sls/shared';
import { DailySummaryContent } from './v2-widgets';
import { Button, Skeleton, cn } from '@sls/ui';
import { SectionBoundary } from '../../components/SectionBoundary';
import { useNear } from '../../hooks/useNear';
import { lazyPart } from '../../lib/lazy-part';
import { useUiStore } from '../../stores/ui';
import type { WidgetSpan } from './arrange';
import { WIDGET_ICONS } from './widget-icons';
import {
  ScheduleTodayContent,
  TasksProgressContent,
  WeeklyProductivityContent,
  WidgetLink,
} from './daily-widgets';

type ContentProps<K extends DashboardWidgetId> = {
  data: Extract<DashboardWidgetPayload, { id: K; status: 'ready' }>['data'];
};

/* Card contents that start below the first screen are downloaded when they come near it. */
const finance = () => import('./finance-widgets');
const DailyAllowanceContent = lazyPart<ContentProps<'daily-allowance'>>(
  finance,
  'DailyAllowanceContent',
);
const MonthlyBudgetContent = lazyPart<ContentProps<'monthly-budget'>>(
  finance,
  'MonthlyBudgetContent',
);
const UpcomingBillsContent = lazyPart<ContentProps<'upcoming-bills'>>(
  finance,
  'UpcomingBillsContent',
);
const SavingsProgressContent = lazyPart<ContentProps<'savings-progress'>>(
  finance,
  'SavingsProgressContent',
);

const kitchen = () => import('./kitchen-widgets');
const HabitsContent = lazyPart<ContentProps<'habit-completion'>>(kitchen, 'HabitsContent');
const HouseholdContent = lazyPart<ContentProps<'household-reminders'>>(kitchen, 'HouseholdContent');
const NutritionTodayContent = lazyPart<ContentProps<'nutrition-today'>>(
  kitchen,
  'NutritionTodayContent',
);
const PlannedMealsContent = lazyPart<ContentProps<'planned-meals'>>(kitchen, 'PlannedMealsContent');
const SleepContent = lazyPart<ContentProps<'sleep-summary'>>(kitchen, 'SleepContent');
const SuggestionsContent = lazyPart<ContentProps<'smart-suggestions'>>(
  kitchen,
  'SuggestionsContent',
);
const WellnessContent = lazyPart<ContentProps<'wellness-reminders'>>(kitchen, 'WellnessContent');

const together = () => import('./together-widgets');
const PartnerActivityContent = lazyPart<ContentProps<'partner-activity'>>(
  together,
  'PartnerActivityContent',
);
const SharedExpensesContent = lazyPart<ContentProps<'shared-expenses'>>(
  together,
  'SharedExpensesContent',
);
const WellnessWeekContent = lazyPart<ContentProps<'wellness-week'>>(
  together,
  'WellnessWeekContent',
);

const TWO_COLUMNS: Record<number, string> = { 1: 'sm:col-span-1', 2: 'sm:col-span-2' };
const FOUR_COLUMNS: Record<number, string> = {
  1: 'xl:col-span-1',
  2: 'xl:col-span-2',
  3: 'xl:col-span-3',
  4: 'xl:col-span-4',
};

/** V2: the size the person chose for the widget being drawn (its default otherwise). */
const SizeContext = createContext<{
  size: DashboardWidgetSize | null;
  span?: WidgetSpan;
  /** On the first screen: drawn at once, never deferred. */
  eager: boolean;
}>({
  size: null,
  eager: true,
});

/** Holds the card's place until its contents are near the screen, then loads them. */
function Contents({ children }: { children: ReactNode }) {
  const { eager } = useContext(SizeContext);
  const { ref, near } = useNear<HTMLDivElement>(eager);
  const placeholder = <Skeleton className="h-28" />;
  return (
    <div ref={ref} className={near ? undefined : 'min-h-28'}>
      {near && (
        <SectionBoundary>
          <Suspense fallback={placeholder}>{children}</Suspense>
        </SectionBoundary>
      )}
    </div>
  );
}

function LiveWidgetFrame({
  id,
  children,
  action,
  plain = false,
}: {
  id: DashboardWidgetId;
  children: ReactNode;
  action?: ReactNode;
  /** Sits on the page without a card. */
  plain?: boolean;
}) {
  const def = getWidgetDefinition(id);
  const Icon = WIDGET_ICONS[id];
  const { size, span } = useContext(SizeContext);
  const folded = useUiStore((s) => s.folded.includes(id));
  const toggle = useUiStore((s) => s.toggleFolded);
  return (
    <section
      aria-labelledby={`widget-${id}`}
      className={cn(
        '@container flex min-w-0 flex-col',
        plain ? 'px-1 py-2 sm:px-2' : 'glass-spot tilt rounded-panel p-4 sm:p-6',
        // A folded card keeps its place in the row but not the row's height.
        folded && 'self-start',
        span && [TWO_COLUMNS[span.two], FOUR_COLUMNS[span.four]],
      )}
      data-size={size ?? def.size}
    >
      <header className="flex min-h-6 items-center gap-2.5">
        <Icon aria-hidden className="size-[1.125rem] shrink-0 text-primary/85" />
        <h2
          id={`widget-${id}`}
          className="min-w-0 truncate font-display text-base font-semibold tracking-[-0.015em]"
        >
          {def.title}
        </h2>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {action}
          <Button
            variant="ghost"
            size="icon-sm"
            aria-expanded={!folded}
            aria-label={`${folded ? 'Unfold' : 'Fold'} ${def.title}`}
            onClick={() => toggle(id)}
            className="-my-2 -mr-2"
          >
            <ChevronDown
              aria-hidden
              className={cn(
                'transition-transform duration-(--duration-base) ease-out-soft',
                !folded && 'rotate-180',
              )}
            />
          </Button>
        </div>
      </header>
      {!folded && (
        <div className={cn('flex-1', plain ? 'mt-2' : 'mt-4')}>
          <Contents>{children}</Contents>
        </div>
      )}
    </section>
  );
}

function Row({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-border/70 py-2.5 last:border-b-0">
      <dt className="text-sm text-muted-foreground">{term}</dt>
      <dd className="text-right text-sm font-medium tabular">{children}</dd>
    </div>
  );
}

function AccountSecurityWidget({ data, now }: { data: AccountSecurityWidgetData; now: Date }) {
  const failed = data.failedSignInsSincePrevious;
  return (
    <LiveWidgetFrame
      id="account-security"
      action={<WidgetLink to="/settings#sessions">Manage</WidgetLink>}
    >
      <dl>
        <Row term="Signed in on this device">
          {formatRelative(new Date(data.currentSessionStartedAt), now)}
        </Row>
        <Row term="Previous sign-in">
          {data.previousSignInAt
            ? formatDateTime(new Date(data.previousSignInAt))
            : 'None before this one'}
        </Row>
        <Row term="Failed attempts since then">
          {failed > 0 ? (
            <span className="inline-flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5 text-warning">
                <TriangleAlert aria-hidden className="size-3.5" />
                {failed}
              </span>
              <Link
                to="/settings#activity"
                className="font-normal text-foreground underline decoration-border underline-offset-4 hover:decoration-current"
              >
                Review
              </Link>
            </span>
          ) : (
            '0'
          )}
        </Row>
        <Row term="Active sessions">{data.activeSessions}</Row>
        <Row term="Password last changed">{formatDateTime(new Date(data.passwordChangedAt))}</Row>
      </dl>
    </LiveWidgetFrame>
  );
}

export function LiveWidget({
  payload,
  now,
  size,
  span,
  eager = true,
}: {
  payload: DashboardWidgetPayload;
  now: Date;
  size?: DashboardWidgetSize;
  span?: WidgetSpan;
  eager?: boolean;
}) {
  return (
    <SizeContext.Provider value={{ size: size ?? null, span, eager }}>
      <WidgetBody payload={payload} now={now} />
    </SizeContext.Provider>
  );
}

function WidgetBody({ payload, now }: { payload: DashboardWidgetPayload; now: Date }) {
  if (payload.status === 'error') {
    return (
      <LiveWidgetFrame id={payload.id}>
        <p className="text-sm text-destructive">{payload.message}</p>
      </LiveWidgetFrame>
    );
  }
  if (payload.status !== 'ready') return null;
  switch (payload.id) {
    case 'account-security':
      return <AccountSecurityWidget data={payload.data} now={now} />;
    case 'schedule-today':
      return (
        <LiveWidgetFrame
          id="schedule-today"
          action={<WidgetLink to="/schedule">Open calendar</WidgetLink>}
        >
          <ScheduleTodayContent data={payload.data} now={now} />
        </LiveWidgetFrame>
      );
    case 'tasks-progress':
      return (
        <LiveWidgetFrame
          id="tasks-progress"
          action={<WidgetLink to="/tasks">All tasks</WidgetLink>}
        >
          <TasksProgressContent data={payload.data} />
        </LiveWidgetFrame>
      );
    case 'weekly-productivity':
      return (
        <LiveWidgetFrame id="weekly-productivity">
          <WeeklyProductivityContent data={payload.data} today={todayLocal(now)} />
        </LiveWidgetFrame>
      );
    case 'daily-allowance':
      return (
        <LiveWidgetFrame id="daily-allowance" action={<WidgetLink to="/budget">Budget</WidgetLink>}>
          <DailyAllowanceContent data={payload.data} />
        </LiveWidgetFrame>
      );
    case 'monthly-budget':
      return (
        <LiveWidgetFrame
          id="monthly-budget"
          action={<WidgetLink to="/finance">Finance</WidgetLink>}
        >
          <MonthlyBudgetContent data={payload.data} />
        </LiveWidgetFrame>
      );
    case 'upcoming-bills':
      return (
        <LiveWidgetFrame
          id="upcoming-bills"
          action={<WidgetLink to="/bills">All bills</WidgetLink>}
        >
          <UpcomingBillsContent data={payload.data} />
        </LiveWidgetFrame>
      );
    case 'savings-progress':
      return (
        <LiveWidgetFrame
          id="savings-progress"
          action={<WidgetLink to="/savings">Savings</WidgetLink>}
        >
          <SavingsProgressContent data={payload.data} />
        </LiveWidgetFrame>
      );
    case 'smart-suggestions':
      return (
        <LiveWidgetFrame
          id="smart-suggestions"
          action={<WidgetLink to="/reports">Reports</WidgetLink>}
        >
          <SuggestionsContent data={payload.data} />
        </LiveWidgetFrame>
      );
    case 'wellness-reminders':
      return (
        <LiveWidgetFrame
          id="wellness-reminders"
          action={<WidgetLink to="/health">Health</WidgetLink>}
        >
          <WellnessContent data={payload.data} />
        </LiveWidgetFrame>
      );
    case 'sleep-summary':
      return (
        <LiveWidgetFrame id="sleep-summary" action={<WidgetLink to="/sleep">Sleep</WidgetLink>}>
          <SleepContent data={payload.data} />
        </LiveWidgetFrame>
      );
    case 'habit-completion':
      return (
        <LiveWidgetFrame
          id="habit-completion"
          action={<WidgetLink to="/habits">Habits</WidgetLink>}
        >
          <HabitsContent data={payload.data} />
        </LiveWidgetFrame>
      );
    case 'household-reminders':
      return (
        <LiveWidgetFrame
          id="household-reminders"
          action={<WidgetLink to="/household">Household</WidgetLink>}
        >
          <HouseholdContent data={payload.data} />
        </LiveWidgetFrame>
      );
    case 'planned-meals':
      return (
        <LiveWidgetFrame id="planned-meals" action={<WidgetLink to="/meals">Meal plan</WidgetLink>}>
          <PlannedMealsContent data={payload.data} />
        </LiveWidgetFrame>
      );
    case 'nutrition-today':
      return (
        <LiveWidgetFrame
          id="nutrition-today"
          action={<WidgetLink to="/nutrition">Nutrition</WidgetLink>}
        >
          <NutritionTodayContent data={payload.data} />
        </LiveWidgetFrame>
      );
    case 'daily-summary':
      return (
        <LiveWidgetFrame
          id="daily-summary"
          plain
          action={<WidgetLink to="/schedule">Schedule</WidgetLink>}
        >
          <DailySummaryContent data={payload.data} />
        </LiveWidgetFrame>
      );
    case 'partner-activity':
      // Only with a partner: alone there's nothing to show.
      if (!payload.data.connected) return null;
      return (
        <LiveWidgetFrame
          id="partner-activity"
          action={<WidgetLink to="/together">Together</WidgetLink>}
        >
          <PartnerActivityContent data={payload.data} />
        </LiveWidgetFrame>
      );
    case 'shared-expenses':
      if (!payload.data.connected) return null;
      return (
        <LiveWidgetFrame
          id="shared-expenses"
          action={<WidgetLink to="/shared-expenses">Open</WidgetLink>}
        >
          <SharedExpensesContent data={payload.data} />
        </LiveWidgetFrame>
      );
    case 'wellness-week':
      return (
        <LiveWidgetFrame
          id="wellness-week"
          action={<WidgetLink to="/wellness">Wellness</WidgetLink>}
        >
          <WellnessWeekContent data={payload.data} />
        </LiveWidgetFrame>
      );
  }
}
