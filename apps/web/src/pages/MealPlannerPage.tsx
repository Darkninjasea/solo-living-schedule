import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  Coffee,
  Cookie,
  Plus,
  ShoppingBasket,
  Sparkles,
  Sun,
  UtensilsCrossed,
} from 'lucide-react';
import {
  MEAL_SLOTS,
  MEAL_SLOT_LABELS,
  addDays,
  formatPeso,
  isQuantityString,
  parseMoney,
  parseQuantity,
  scaleInt,
  todayLocal,
  toMoneyString,
  type MealFor,
  type MealSuggestionsResponse,
  type MealPlanDTO,
  type MealPlanDaySummary,
  type MealPlanRangeResponse,
  type MealSlot,
  type RecipeDTO,
} from '@sls/shared';
import { mealEatenSchema, mealPlanInputSchema, mealPlanPatchSchema } from '@sls/validation';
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
  Switch,
  Textarea,
  cn,
  toast,
} from '@sls/ui';
import { PageHeader, dayLabel, peso } from '../features/finance/finance-ui';
import { kcal } from '../features/kitchen/nutrition-ui';
import { shiftDate, viewRange, viewTitle } from '../features/schedule/calendar-utils';
import { useWeekStart } from '../features/schedule/useSchedule';
import { prefersReducedMotion } from '../lib/motion';
import { useFormErrors } from '../hooks/useFormErrors';
import { errorMessage } from '../services/api';
import { groceriesApi, mealPlansApi, recipesApi } from '../services/endpoints';
import { queryKeys } from '../services/query-client';
import { useAccess } from '../hooks/useAccess';
import { IS_CLAUDE } from '../services/platform';
import { api } from '../services/api';

type View = 'week' | 'month';
type DialogState =
  | { kind: 'plan'; date: string; meal: MealSlot; plan: MealPlanDTO | null }
  | { kind: 'meal'; plan: MealPlanDTO }
  | { kind: 'eaten'; plan: MealPlanDTO }
  | { kind: 'groceries'; from: string; to: string }
  | { kind: 'suggest' };

const STATUS_LABELS = { PLANNED: 'Planned', EATEN: 'Eaten', SKIPPED: 'Skipped' } as const;

export function MealPlannerPage() {
  const qc = useQueryClient();
  const today = todayLocal();
  const { weekStartsOn, ready } = useWeekStart();
  const [view, setView] = useState<View>('week');
  const [date, setDate] = useState(today);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const range = viewRange(view, date, weekStartsOn);
  const from = range.days[0]!;
  const to = range.days.at(-1)!;
  const plans = useQuery({
    queryKey: queryKeys.mealPlans(from, to),
    queryFn: () => mealPlansApi.range(from, to),
    placeholderData: keepPreviousData,
    enabled: ready,
  });
  const historyFrom = addDays(today, -13);
  const history = useQuery({
    queryKey: queryKeys.mealPlans(historyFrom, today),
    queryFn: () => mealPlansApi.range(historyFrom, today),
  });

  useEffect(() => {
    document.title = 'Meal Planner · SOLO LIVING SCHEDULE';
  }, []);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.mealPlansAll });
    void qc.invalidateQueries({ queryKey: queryKeys.nutritionAll });
    void qc.invalidateQueries({ queryKey: queryKeys.dashboard });
  };
  const thisPeriod = view === 'week' ? 'This week' : 'This month';
  const isCurrent = range.days.includes(today);
  const groceryFrom = from < today && to >= today ? today : from;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Meal Planner"
        subtitle="Plan your meals for the week or month. A planned meal only counts as eaten when you confirm it."
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => setDialog({ kind: 'groceries', from: groceryFrom, to })}
            >
              <ShoppingBasket aria-hidden />
              Grocery list
            </Button>
            <Button
              onClick={() =>
                setDialog({
                  kind: 'plan',
                  date: isCurrent ? today : from,
                  meal: 'DINNER',
                  plan: null,
                })
              }
            >
              <Plus aria-hidden />
              Plan a meal
            </Button>
            {!IS_CLAUDE && (
              <Button variant="outline" onClick={() => setDialog({ kind: 'suggest' })}>
                <Sparkles aria-hidden />
                Suggest meals
              </Button>
            )}
          </>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={view === 'week' ? 'Previous week' : 'Previous month'}
            onClick={() => setDate(shiftDate(view, date, -1))}
          >
            <ChevronLeft aria-hidden />
          </Button>
          <h2
            className="min-w-56 text-center font-display text-lg font-semibold"
            aria-live="polite"
          >
            {viewTitle(view, date, range)}
          </h2>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={view === 'week' ? 'Next week' : 'Next month'}
            onClick={() => setDate(shiftDate(view, date, 1))}
          >
            <ChevronRight aria-hidden />
          </Button>
          {!isCurrent && (
            <Button variant="outline" size="sm" onClick={() => setDate(today)}>
              {thisPeriod}
            </Button>
          )}
        </div>
        <SegmentedControl
          label="View"
          value={view}
          onValueChange={setView}
          options={[
            { value: 'week', label: 'Week' },
            { value: 'month', label: 'Month' },
          ]}
        />
      </div>

      {plans.isError && <p className="text-sm text-destructive">{errorMessage(plans.error)}</p>}
      {(!ready || plans.isPending) && <Skeleton className="h-96" />}
      {plans.data && view === 'week' && (
        <WeekView
          data={plans.data}
          today={today}
          onAdd={(d, meal) => setDialog({ kind: 'plan', date: d, meal, plan: null })}
          onOpen={(plan) => setDialog({ kind: 'meal', plan })}
        />
      )}
      {plans.data && view === 'month' && (
        <MonthView
          data={plans.data}
          month={date.slice(0, 7)}
          today={today}
          onPick={(d) => {
            setDate(d);
            setView('week');
          }}
        />
      )}
      {plans.data && (
        <PeriodSummary
          days={
            view === 'week'
              ? plans.data.days
              : plans.data.days.filter((d) => d.date.startsWith(date.slice(0, 7)))
          }
          label={view === 'week' ? 'Week total' : viewTitle('month', date, range)}
          mine={plans.data.mine}
        />
      )}

      <section className="glass flex flex-col gap-3 rounded-panel p-5" aria-label="Meal history">
        <h3 className="font-display text-base font-semibold">Last 14 days</h3>
        <MealHistory data={history.data} onOpen={(plan) => setDialog({ kind: 'meal', plan })} />
      </section>

      <Dialog open={dialog !== null} onOpenChange={(open) => !open && setDialog(null)}>
        {dialog?.kind === 'suggest' && (
          <SuggestMealsDialog onClose={() => setDialog(null)} onDone={refresh} />
        )}
        {dialog?.kind === 'plan' && (
          <PlanDialog
            key={dialog.plan?.id ?? 'new'}
            initial={dialog}
            onClose={() => setDialog(null)}
            onDone={refresh}
          />
        )}
        {dialog?.kind === 'meal' && (
          <MealDialog
            plan={dialog.plan}
            onClose={() => setDialog(null)}
            onDone={refresh}
            onEdit={() =>
              setDialog({
                kind: 'plan',
                date: dialog.plan.date,
                meal: dialog.plan.meal,
                plan: dialog.plan,
              })
            }
            onEaten={() => setDialog({ kind: 'eaten', plan: dialog.plan })}
          />
        )}
        {dialog?.kind === 'eaten' && (
          <EatenDialog plan={dialog.plan} onClose={() => setDialog(null)} onDone={refresh} />
        )}
        {dialog?.kind === 'groceries' && (
          <GroceriesDialog from={dialog.from} to={dialog.to} onClose={() => setDialog(null)} />
        )}
      </Dialog>
    </div>
  );
}

// ── Week and month ───────────────────────────────────────────────────────────

const SLOT_ICONS = {
  BREAKFAST: Coffee,
  LUNCH: Sun,
  DINNER: UtensilsCrossed,
  SNACK: Cookie,
} as const;

function MealChip({ plan, onOpen }: { plan: MealPlanDTO; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        'flex w-full flex-col items-start rounded-control border border-border bg-surface/45 px-2.5 py-1.5 text-left text-sm transition-[border-color,transform,box-shadow] duration-(--duration-base) hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-[0_10px_24px_-14px_rgb(0_229_255/0.7)]',
        plan.status === 'EATEN' && 'border-success/40',
        plan.status === 'SKIPPED' && 'opacity-60',
      )}
    >
      <span
        className={cn('w-full truncate font-medium', plan.status === 'SKIPPED' && 'line-through')}
      >
        {plan.title}
      </span>
      <span className="flex w-full flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground tabular">
        {plan.servings === '1' ? '1 serving' : `${plan.servings} servings`}
        {plan.nutrition && <span>{kcal(plan.nutrition.kcal)}</span>}
        {plan.status !== 'PLANNED' && (
          <Badge variant={plan.status === 'EATEN' ? 'success' : 'muted'} className="ml-auto">
            {STATUS_LABELS[plan.status]}
          </Badge>
        )}
      </span>
    </button>
  );
}

function WeekView({
  data,
  today,
  onAdd,
  onOpen,
}: {
  data: MealPlanRangeResponse;
  today: string;
  onAdd: (date: string, meal: MealSlot) => void;
  onOpen: (plan: MealPlanDTO) => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="sticky top-[4.5rem] z-20 lg:hidden">
        <div
          role="group"
          aria-label="Go to a day"
          className="glass-float grid grid-cols-7 rounded-panel p-1.5"
        >
          {data.days.map((day) => (
            <button
              key={day.date}
              type="button"
              aria-label={`Go to ${dayLabel(day.date, { weekday: 'long' })}`}
              onClick={() =>
                document.getElementById(`meals-${day.date}`)?.scrollIntoView({
                  behavior: prefersReducedMotion() ? 'auto' : 'smooth',
                  block: 'start',
                })
              }
              className={cn(
                'flex min-h-13 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-[11px] text-xs text-muted-foreground',
                day.date === today &&
                  'bg-primary/16 text-foreground shadow-[inset_0_0_0_1px_rgb(0_229_255/0.35)]',
              )}
            >
              {dayLabel(day.date, { weekday: 'short' })}
              <span className="font-display text-base font-semibold text-foreground tabular">
                {Number(day.date.slice(8))}
              </span>
              <span
                aria-hidden
                className={cn('size-1 rounded-full', day.meals > 0 && 'bg-primary')}
              />
            </button>
          ))}
        </div>
      </div>
      <div className="grid gap-3 lg:grid-cols-7">
        {data.days.map((day) => {
          const items = data.items.filter((p) => p.date === day.date);
          return (
            <section
              key={day.date}
              id={`meals-${day.date}`}
              aria-label={dayLabel(day.date, { weekday: 'long', month: 'long', day: 'numeric' })}
              className={cn(
                'glass-spot flex min-w-0 scroll-mt-40 flex-col gap-3 rounded-panel p-3',
                day.date === today &&
                  'border-primary/45 shadow-[0_0_44px_-18px_rgb(0_229_255/0.75)]',
              )}
            >
              <header>
                <p className="font-display text-sm font-semibold">
                  {dayLabel(day.date, { weekday: 'short' })} {Number(day.date.slice(8))}
                  {day.date === today && <span className="ml-1.5 text-xs text-primary">Today</span>}
                </p>
                {day.meals > 0 && (
                  <p className="text-xs text-muted-foreground tabular">
                    {day.nutrition.kcal > 0 && `${kcal(day.nutrition.kcal)}, `}
                    about {peso(day.estimatedCost)}
                  </p>
                )}
              </header>
              {MEAL_SLOTS.map((meal) => {
                const inSlot = items.filter((p) => p.meal === meal);
                const SlotIcon = SLOT_ICONS[meal];
                return (
                  <div key={meal} className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <SlotIcon aria-hidden className="size-3.5 text-primary/80" />
                        {MEAL_SLOT_LABELS[meal]}
                      </span>
                      <button
                        type="button"
                        className="inline-flex size-6 items-center justify-center rounded-control text-muted-foreground hover:bg-surface hover:text-foreground"
                        aria-label={`Plan ${MEAL_SLOT_LABELS[meal].toLowerCase()} for ${dayLabel(day.date, { weekday: 'long', month: 'long', day: 'numeric' })}`}
                        onClick={() => onAdd(day.date, meal)}
                      >
                        <Plus aria-hidden className="size-3.5" />
                      </button>
                    </div>
                    {inSlot.map((p) => (
                      <MealChip key={p.id} plan={p} onOpen={() => onOpen(p)} />
                    ))}
                  </div>
                );
              })}
            </section>
          );
        })}
      </div>
    </div>
  );
}

function MonthView({
  data,
  month,
  today,
  onPick,
}: {
  data: MealPlanRangeResponse;
  month: string;
  today: string;
  onPick: (date: string) => void;
}) {
  return (
    <div className="glass overflow-hidden rounded-panel">
      <div className="grid grid-cols-7 border-b border-border text-center text-xs text-muted-foreground">
        {data.days.slice(0, 7).map((d) => (
          <span key={d.date} className="py-2">
            {dayLabel(d.date, { weekday: 'short' })}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {data.days.map((d) => {
          const titles = data.items.filter((p) => p.date === d.date && p.status !== 'SKIPPED');
          const inMonth = d.date.startsWith(month);
          return (
            <button
              key={d.date}
              type="button"
              onClick={() => onPick(d.date)}
              aria-label={`${dayLabel(d.date, { weekday: 'long', month: 'long', day: 'numeric' })}: ${d.meals === 0 ? 'nothing planned' : `${d.meals} ${d.meals === 1 ? 'meal' : 'meals'}`}`}
              className={cn(
                'flex min-h-24 flex-col gap-1 border-r border-b border-border p-2 text-left text-xs hover:bg-surface/60 [&:nth-child(7n)]:border-r-0',
                !inMonth && 'text-muted-foreground/60',
              )}
            >
              <span
                className={cn(
                  'inline-flex size-6 items-center justify-center rounded-full text-sm',
                  d.date === today && 'bg-primary text-primary-foreground',
                )}
              >
                {Number(d.date.slice(8))}
              </span>
              {titles.slice(0, 2).map((p) => (
                <span key={p.id} className="hidden w-full truncate sm:block">
                  {p.title}
                </span>
              ))}
              {titles.length > 2 && (
                <span className="hidden text-muted-foreground sm:block">
                  +{titles.length - 2} more
                </span>
              )}
              {titles.length > 0 && (
                <span className="text-muted-foreground sm:hidden">{titles.length}</span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function PeriodSummary({
  days,
  label,
  mine,
}: {
  days: MealPlanDaySummary[];
  label: string;
  mine?: MealPlanRangeResponse['mine'];
}) {
  const people = useMealPeople();
  const meals = days.reduce((n, d) => n + d.meals, 0);
  if (meals === 0) {
    return <p className="text-sm text-muted-foreground">Nothing planned for these dates yet.</p>;
  }
  const kcalTotal = days.reduce((n, d) => n + d.nutrition.kcal, 0);
  const cost = toMoneyString(days.reduce((n, d) => n + parseMoney(d.estimatedCost), 0));
  const incomplete = days.some((d) => d.incomplete);
  const daysPlanned = days.filter((d) => d.meals > 0).length;
  return (
    <section className="holo flex flex-col gap-2 rounded-panel p-5" aria-label="Plan summary">
      <h3 className="font-display text-base font-semibold">{label}</h3>
      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-muted-foreground">Meals planned</dt>
          <dd className="font-medium tabular">{meals}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Estimated food cost</dt>
          <dd className="font-medium tabular">{peso(cost)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Planned calories</dt>
          <dd className="font-medium tabular">{kcal(kcalTotal)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Per planned day</dt>
          <dd className="font-medium tabular">{kcal(Math.round(kcalTotal / daysPlanned))}</dd>
        </div>
      </dl>
      {people && mine && <MySharePart mine={mine} dates={days.map((d) => d.date)} />}
      <p className="text-xs text-muted-foreground">
        Costs and calories are estimates from your recipes. They are not expenses or meals eaten.
        {incomplete && ' Some meals have no cost or nutrition, so the sums are partial.'}
      </p>
    </section>
  );
}

function MealHistory({
  data,
  onOpen,
}: {
  data: MealPlanRangeResponse | undefined;
  onOpen: (plan: MealPlanDTO) => void;
}) {
  if (!data) return <Skeleton className="h-16" />;
  const marked = data.items.filter((p) => p.status !== 'PLANNED').reverse();
  if (marked.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Meals you mark as eaten or skipped appear here.
      </p>
    );
  }
  const eaten = marked.filter((p) => p.status === 'EATEN').length;
  return (
    <>
      <p className="text-sm text-muted-foreground">
        {eaten} eaten, {marked.length - eaten} skipped.
      </p>
      <ul className="flex flex-col divide-y divide-border">
        {marked.slice(0, 10).map((p) => (
          <li key={p.id}>
            <button
              type="button"
              onClick={() => onOpen(p)}
              className="flex w-full items-center gap-3 py-2 text-left text-sm hover:text-primary"
            >
              <span className="w-24 shrink-0 text-muted-foreground">
                {dayLabel(p.date, { weekday: 'short', month: 'short', day: 'numeric' })}
              </span>
              <span className="w-20 shrink-0 text-muted-foreground">
                {MEAL_SLOT_LABELS[p.meal]}
              </span>
              <span className="min-w-0 flex-1 truncate">{p.title}</span>
              <Badge variant={p.status === 'EATEN' ? 'success' : 'muted'}>
                {STATUS_LABELS[p.status]}
              </Badge>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

// ── Dialogs ──────────────────────────────────────────────────────────────────

/** Estimated cost and calories of a recipe for some servings (thousandths). */
function recipeFigures(recipe: RecipeDTO, servings: string) {
  if (!isQuantityString(servings.trim()) || parseQuantity(servings.trim()) === 0) return null;
  const s = parseQuantity(servings.trim());
  return {
    kcal: recipe.nutrition ? scaleInt(recipe.nutrition.kcal, s, 1000) : null,
    cost: recipe.estimatedCost
      ? formatPeso(scaleInt(parseMoney(recipe.estimatedCost), s, recipe.servings * 1000))
      : null,
  };
}

function PlanDialog({
  initial,
  onClose,
  onDone,
}: {
  initial: { date: string; meal: MealSlot; plan: MealPlanDTO | null };
  onClose: () => void;
  onDone: () => void;
}) {
  const editing = initial.plan;
  const { errors, validate, fromServer } = useFormErrors();
  const [saving, setSaving] = useState(false);
  const [source, setSource] = useState<'recipe' | 'text'>(
    editing && !editing.recipeId ? 'text' : 'recipe',
  );
  const [form, setForm] = useState({
    date: initial.date,
    meal: initial.meal,
    recipeId: editing?.recipeId ?? '',
    title: editing && !editing.recipeId ? editing.title : '',
    servings: editing?.servings ?? '1',
    notes: editing?.notes ?? '',
    forWhom: (editing?.forWhom ?? 'BOTH') as MealFor,
  });
  const people = useMealPeople();
  const recipes = useQuery({
    queryKey: queryKeys.recipes({}),
    queryFn: () => recipesApi.list({}),
  });
  const recipe = recipes.data?.items.find((r) => r.id === form.recipeId);
  const figures = recipe ? recipeFigures(recipe, form.servings) : null;
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        const patch = validate(mealPlanPatchSchema, {
          date: form.date,
          meal: form.meal,
          servings: form.servings,
          notes: form.notes,
          ...(editing.recipeId ? {} : { title: form.title }),
          ...(people ? { forWhom: form.forWhom } : {}),
        });
        if (!patch) return;
        await mealPlansApi.update(editing.id, patch);
        toast.success('Meal updated');
      } else {
        const input = validate(mealPlanInputSchema, {
          date: form.date,
          meal: form.meal,
          servings: form.servings,
          notes: form.notes,
          recipeId: source === 'recipe' ? form.recipeId || null : null,
          title: source === 'text' ? form.title : null,
          ...(people ? { forWhom: form.forWhom } : {}),
        });
        if (!input) return;
        const { plan } = await mealPlansApi.create(input);
        toast.success(`${plan.title} planned`);
      }
      onDone();
      onClose();
    } catch (err) {
      if (!fromServer(err)) toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <DialogContent title={editing ? `Edit ${editing.title}` : 'Plan a meal'} size="md">
      <form onSubmit={submit} noValidate className="contents">
        <DialogBody className="flex flex-col gap-4">
          {!editing && (
            <SegmentedControl
              label="What to plan"
              value={source}
              onValueChange={setSource}
              options={[
                { value: 'recipe', label: 'A recipe' },
                { value: 'text', label: 'Something else' },
              ]}
            />
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              id="plan-date"
              type="date"
              label="Date"
              value={form.date}
              onChange={(e) => set('date', e.target.value)}
              error={errors.date}
            />
            <div className="flex flex-col gap-2">
              <Label htmlFor="plan-meal">Meal</Label>
              <Select
                id="plan-meal"
                value={form.meal}
                onChange={(e) => set('meal', e.target.value as MealSlot)}
              >
                {MEAL_SLOTS.map((m) => (
                  <option key={m} value={m}>
                    {MEAL_SLOT_LABELS[m]}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          {source === 'recipe' && !editing && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="plan-recipe">Recipe</Label>
              <Select
                id="plan-recipe"
                value={form.recipeId}
                onChange={(e) => set('recipeId', e.target.value)}
                aria-invalid={errors.title || errors.recipeId ? true : undefined}
              >
                <option value="">Choose a recipe</option>
                {recipes.data?.items.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </Select>
              {recipes.data?.items.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  No recipes yet. Add them in the Recipe Library, or plan something else.
                </p>
              )}
              {(errors.recipeId || errors.title) && (
                <p className="text-sm text-destructive">{errors.recipeId ?? errors.title}</p>
              )}
            </div>
          )}
          {editing?.recipeId && (
            <p className="text-sm">
              Recipe: <span className="font-medium">{editing.title}</span>
            </p>
          )}
          {source === 'text' && (
            <Field
              id="plan-title"
              label="Meal"
              placeholder="Pandesal and coffee"
              value={form.title}
              onChange={(e) => set('title', e.target.value)}
              error={errors.title}
            />
          )}
          <Field
            id="plan-servings"
            label="Servings"
            inputMode="decimal"
            value={form.servings}
            onChange={(e) => set('servings', e.target.value)}
            error={errors.servings}
            hint={recipe ? `The recipe makes ${recipe.servings}` : undefined}
          />
          {figures && (figures.kcal !== null || figures.cost) && (
            <p className="text-sm text-muted-foreground" aria-live="polite">
              Estimated{' '}
              {[
                figures.kcal !== null && kcal(figures.kcal),
                figures.cost && `${figures.cost} in ingredients`,
              ]
                .filter(Boolean)
                .join(', ')}
              .
            </p>
          )}
          {people && (
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium">Who it’s for</span>
              <SegmentedControl
                label="Who it’s for"
                value={form.forWhom}
                onValueChange={(v) => set('forWhom', v)}
                options={[
                  { value: 'BOTH', label: 'Both of you' },
                  { value: 'OWNER', label: people.owner },
                  { value: 'PARTNER', label: people.partner },
                ]}
              />
              <p className="text-xs text-muted-foreground">
                Each person marks their own portion as eaten; it goes to their own nutrition record
                and counts against their own targets.
              </p>
            </div>
          )}
          <div className="flex flex-col gap-2">
            <Label htmlFor="plan-notes">Notes (optional)</Label>
            <Textarea
              id="plan-notes"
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
            {editing ? 'Save meal' : 'Plan meal'}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

/** Your own planned intake (your share of shared meals) against your own targets. */
function MySharePart({ mine, dates }: { mine: MealPlanRangeResponse['mine']; dates: string[] }) {
  const inView = mine.days.filter((d) => dates.includes(d.date) && d.nutrition.kcal > 0);
  if (inView.length === 0) return null;
  const avg = (pick: (n: (typeof inView)[number]['nutrition']) => number) =>
    Math.round(inView.reduce((a, d) => a + pick(d.nutrition), 0) / inView.length);
  const kcalAvg = avg((n) => n.kcal);
  const protein = avg((n) => Number(n.protein));
  return (
    <p className="text-sm" data-testid="my-planned-intake">
      <span className="font-medium">Your share:</span> about {kcal(kcalAvg)} and {protein} g protein
      a planned day
      {mine.targets.kcal ? `, against your target of ${kcal(mine.targets.kcal)}` : ''}.
    </p>
  );
}

/** In a shared workspace: the two people a meal can be for (first names). */
function useMealPeople(): { owner: string; partner: string } | null {
  const { access, isPartner } = useAccess();
  const name = (n: string) => n.split(' ')[0] || n;
  if (isPartner) return { owner: name(access.ownerName), partner: 'Me' };
  if (access.partner) return { owner: 'Me', partner: name(access.partner.displayName) };
  return null;
}

function MealDialog({
  plan,
  onClose,
  onDone,
  onEdit,
  onEaten,
}: {
  plan: MealPlanDTO;
  onClose: () => void;
  onDone: () => void;
  onEdit: () => void;
  onEaten: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const act = async (action: () => Promise<unknown>, message: string) => {
    setBusy(true);
    try {
      await action();
      toast.success(message);
      onDone();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <DialogContent title={plan.title} size="md">
      <DialogBody className="flex flex-col gap-3 text-sm">
        <p className="text-muted-foreground">
          {MEAL_SLOT_LABELS[plan.meal]},{' '}
          {dayLabel(plan.date, { weekday: 'long', month: 'long', day: 'numeric' })}
        </p>
        <dl className="grid grid-cols-2 gap-3">
          <div>
            <dt className="text-muted-foreground">Status</dt>
            <dd>
              <Badge
                variant={
                  plan.status === 'EATEN'
                    ? 'success'
                    : plan.status === 'SKIPPED'
                      ? 'muted'
                      : 'default'
                }
              >
                {STATUS_LABELS[plan.status]}
              </Badge>
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Servings</dt>
            <dd className="tabular">{plan.servings}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Calories</dt>
            <dd className="tabular">
              {plan.nutrition
                ? `${kcal(plan.nutrition.kcal)}${plan.nutritionSource === 'ESTIMATE' ? ' (estimate)' : ''}`
                : 'Not known'}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Estimated cost</dt>
            <dd className="tabular">
              {plan.estimatedCost ? peso(plan.estimatedCost) : 'Not known'}
            </dd>
          </div>
        </dl>
        {plan.notes && <p className="whitespace-pre-wrap">{plan.notes}</p>}
        {plan.eaters.length > 1 || plan.eaters.some((e) => !e.isMe) ? (
          <ul className="flex flex-col gap-1.5" aria-label="Who it’s for">
            {plan.eaters.map((e) => (
              <li key={e.id} className="flex items-center gap-2">
                <span className="font-medium">{e.isMe ? 'You' : e.displayName}</span>
                <span className="text-muted-foreground">
                  · {e.plannedServings} serving{e.plannedServings === '1' ? '' : 's'} planned
                </span>
                <Badge variant={e.eaten ? 'success' : 'muted'} className="ml-auto">
                  {e.eaten ? 'Eaten' : 'Not yet'}
                </Badge>
              </li>
            ))}
          </ul>
        ) : null}
        {plan.eaters.find((e) => e.isMe)?.eaten && (
          <p className="text-muted-foreground">
            {plan.foodLogId
              ? 'Your portion is in your Nutrition Tracker. Undo removes that entry too.'
              : 'Your portion wasn’t added to your Nutrition Tracker.'}
          </p>
        )}
      </DialogBody>
      <DialogFooter className="flex-wrap justify-between gap-2">
        <Button
          variant="destructive"
          disabled={busy}
          onClick={() => act(() => mealPlansApi.remove(plan.id), 'Meal removed from the plan')}
        >
          Delete
        </Button>
        <div className="flex flex-wrap gap-2">
          {plan.status === 'PLANNED' && (
            <>
              <Button variant="ghost" disabled={busy} onClick={onEdit}>
                Edit
              </Button>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => act(() => mealPlansApi.skip(plan.id), 'Marked as skipped')}
              >
                Skip
              </Button>
            </>
          )}
          {(plan.status === 'SKIPPED' || plan.eaters.find((e) => e.isMe)?.eaten) && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => act(() => mealPlansApi.undo(plan.id), 'Back to planned')}
            >
              Undo {plan.status === 'SKIPPED' ? '"skipped"' : 'my "eaten"'}
            </Button>
          )}
          {plan.mayMarkEaten && (
            <Button disabled={busy} onClick={onEaten}>
              {plan.eaters.length > 1 ? 'I ate this' : 'Mark as eaten'}
            </Button>
          )}
        </div>
      </DialogFooter>
    </DialogContent>
  );
}

function EatenDialog({
  plan,
  onClose,
  onDone,
}: {
  plan: MealPlanDTO;
  onClose: () => void;
  onDone: () => void;
}) {
  const { errors, validate, fromServer } = useFormErrors();
  const mayLogNutrition = useAccess().can('nutrition.manage');
  const [servings, setServings] = useState(plan.servings);
  // V2: a partner logs nutrition only with that permission.
  const canLog = plan.nutrition !== null && mayLogNutrition;
  const [logNutrition, setLogNutrition] = useState(canLog);
  const [saving, setSaving] = useState(false);
  const perServing =
    plan.nutrition && isQuantityString(plan.servings)
      ? plan.nutrition.kcal / (parseQuantity(plan.servings) / 1000)
      : null;
  const eatenKcal =
    perServing !== null && isQuantityString(servings.trim()) && parseQuantity(servings.trim()) > 0
      ? Math.round((perServing * parseQuantity(servings.trim())) / 1000)
      : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const input = validate(mealEatenSchema, { servings, logNutrition: canLog && logNutrition });
    if (!input) return;
    setSaving(true);
    try {
      const res = await mealPlansApi.eaten(plan.id, input);
      toast.success(res.entry ? `${plan.title} eaten and logged` : `${plan.title} marked as eaten`);
      onDone();
      onClose();
    } catch (err) {
      if (!fromServer(err)) toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <DialogContent title={`Did you eat ${plan.title}?`} size="sm">
      <form onSubmit={submit} noValidate className="contents">
        <DialogBody className="flex flex-col gap-4">
          <Field
            id="eaten-servings"
            label="Servings eaten"
            inputMode="decimal"
            value={servings}
            onChange={(e) => setServings(e.target.value)}
            error={errors.servings}
          />
          <label className={cn('flex items-center gap-3 text-sm', !canLog && 'opacity-60')}>
            <Switch
              checked={canLog && logNutrition}
              onCheckedChange={setLogNutrition}
              disabled={!canLog}
            />
            Add to the Nutrition Tracker
          </label>
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {!canLog
              ? "This meal has no nutrition per serving, so it can't be logged. You can still mark it as eaten."
              : logNutrition && eatenKcal !== null
                ? `Adds ${kcal(eatenKcal)}${plan.nutritionSource === 'ESTIMATE' ? ' (estimate)' : ''} to ${MEAL_SLOT_LABELS[plan.meal].toLowerCase()}.`
                : 'Nothing will be added to your nutrition log.'}
          </p>
          {errors.logNutrition && <p className="text-sm text-destructive">{errors.logNutrition}</p>}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving && <Spinner label="Saving" />}
            Mark as eaten
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

function GroceriesDialog({
  from: initialFrom,
  to: initialTo,
  onClose,
}: {
  from: string;
  to: string;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [making, setMaking] = useState(false);
  const mayMakeList = useAccess().can('groceries.manage');
  const [from, setFrom] = useState(initialFrom);
  const [to, setTo] = useState(initialTo);
  const valid = from <= to;
  const list = useQuery({
    queryKey: queryKeys.plannedGroceries(from, to),
    queryFn: () => mealPlansApi.groceries(from, to),
    enabled: valid,
  });
  const g = list.data;
  return (
    <DialogContent title="Grocery list from your plan" size="lg">
      <DialogBody className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            id="groceries-from"
            type="date"
            label="From"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
          <Field
            id="groceries-to"
            type="date"
            label="To"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            error={valid ? undefined : 'End before start'}
          />
        </div>
        {list.isError && <p className="text-sm text-destructive">{errorMessage(list.error)}</p>}
        {list.isPending && valid && <Skeleton className="h-32" />}
        {g && g.items.length === 0 && (
          <p className="text-sm text-muted-foreground">
            No planned recipe meals in these dates.
            {g.otherMeals > 0 && ' Meals planned as free text have no ingredient list.'}
          </p>
        )}
        {g && g.items.length > 0 && (
          <>
            <p className="text-sm text-muted-foreground">
              Ingredients for {g.recipeMeals} planned recipe{' '}
              {g.recipeMeals === 1 ? 'meal' : 'meals'}, scaled to the servings you planned. Meals
              already eaten or skipped are left out.
              {g.otherMeals > 0 &&
                ` ${g.otherMeals} free-text ${g.otherMeals === 1 ? 'meal has' : 'meals have'} no ingredient list.`}
            </p>
            <table className="w-full text-sm">
              <caption className="sr-only">Ingredients to buy</caption>
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="py-1.5 font-normal">Ingredient</th>
                  <th className="py-1.5 font-normal">Amount</th>
                  <th className="py-1.5 text-right font-normal">Estimated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {g.items.map((i) => (
                  <tr key={`${i.name}|${i.unit ?? ''}`}>
                    <td className="py-2">
                      <span className="font-medium">{i.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {i.recipes.join(', ')}
                      </span>
                    </td>
                    <td className="py-2 tabular">
                      {i.quantity === null
                        ? 'To taste'
                        : `${i.quantity}${i.unit ? ` ${i.unit}` : ''}`}
                    </td>
                    <td className="py-2 text-right tabular">
                      {i.estimatedCost ? peso(i.estimatedCost) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {g.estimatedCost && (
              <p className="text-sm">
                Estimated total <span className="font-medium tabular">{peso(g.estimatedCost)}</span>
                <span className="text-muted-foreground">
                  {' '}
                  from your recipes' ingredient costs. Nothing is recorded as spending until you buy
                  it.
                </span>
              </p>
            )}
          </>
        )}
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          Done
        </Button>
        {g && g.items.length > 0 && mayMakeList && (
          <Button
            disabled={making}
            onClick={async () => {
              setMaking(true);
              try {
                const res = await groceriesApi.fromPlan({
                  name: `Meals ${dayLabel(from)} to ${dayLabel(to)}`,
                  from,
                  to,
                  subtractStock: true,
                });
                toast.success(`Shopping list made with ${res.items.length} items`);
                void qc.invalidateQueries({ queryKey: queryKeys.groceriesAll });
                onClose();
                navigate('/groceries');
              } catch (err) {
                toast.error(errorMessage(err));
              } finally {
                setMaking(false);
              }
            }}
          >
            {making && <Spinner label="Saving" />}
            Make a shopping list
          </Button>
        )}
      </DialogFooter>
    </DialogContent>
  );
}

/**
 * V2: a day of meals suggested from your recipes (what suits each meal, what's in stock, not
 * repeated, close to your own targets). Nothing is planned until you choose "Add to the plan".
 */
function SuggestMealsDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const people = useMealPeople();
  const { isPartner } = useAccess();
  const [date, setDate] = useState(addDays(todayLocal(), 1));
  const [both, setBoth] = useState(people !== null);
  const [chosen, setChosen] = useState<Set<string> | null>(null);
  const [saving, setSaving] = useState(false);
  const q = useQuery({
    queryKey: ['meal-suggest', date, both],
    queryFn: () =>
      api<MealSuggestionsResponse>(`/meal-plans/suggest?date=${date}&people=${both ? 2 : 1}`),
  });
  const items = q.data?.items ?? [];
  const picked = chosen ?? new Set(items.map((i) => i.meal));
  const toggle = (meal: string) => {
    const next = new Set(picked);
    if (next.has(meal)) next.delete(meal);
    else next.add(meal);
    setChosen(next);
  };
  const add = async () => {
    setSaving(true);
    try {
      const forWhom: MealFor | undefined = people
        ? both
          ? 'BOTH'
          : isPartner
            ? 'PARTNER'
            : 'OWNER'
        : undefined;
      const list = items.filter((i) => picked.has(i.meal));
      for (const i of list) {
        await mealPlansApi.create({
          date,
          meal: i.meal,
          recipeId: i.recipeId,
          title: null,
          servings: String(i.servings),
          notes: null,
          ...(forWhom ? { forWhom } : {}),
        });
      }
      toast.success(`Planned ${list.length === 1 ? '1 meal' : `${list.length} meals`}`);
      onDone();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  const t = q.data?.targets;
  return (
    <DialogContent
      title="Suggest meals"
      description="From your own recipes. Nothing is planned until you add them."
      size="md"
    >
      <DialogBody className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            id="suggest-date"
            label="For"
            type="date"
            min={todayLocal()}
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              setChosen(null);
            }}
          />
          {people && (
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium">Cooking for</span>
              <SegmentedControl
                label="Cooking for"
                value={both ? 'both' : 'me'}
                onValueChange={(v) => {
                  setBoth(v === 'both');
                  setChosen(null);
                }}
                options={[
                  { value: 'both', label: 'Both of you' },
                  { value: 'me', label: 'Just me' },
                ]}
              />
            </div>
          )}
        </div>
        {q.isPending ? (
          <Skeleton className="h-28" />
        ) : q.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {errorMessage(q.error)}
          </p>
        ) : (
          <>
            {items.length > 0 && (
              <ul className="flex flex-col gap-2" aria-label="Suggested meals">
                {items.map((i) => (
                  <li key={i.meal}>
                    <label
                      htmlFor={`suggest-${i.meal}`}
                      className="flex items-start gap-3 rounded-control border border-border/60 bg-background/30 p-3 text-sm"
                    >
                      <Switch
                        id={`suggest-${i.meal}`}
                        checked={picked.has(i.meal)}
                        onCheckedChange={() => toggle(i.meal)}
                        aria-label={`Add ${i.title} for ${MEAL_SLOT_LABELS[i.meal].toLowerCase()}`}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium">
                          {MEAL_SLOT_LABELS[i.meal]}: {i.title}
                        </span>
                        <span className="block text-muted-foreground">{i.reason}</span>
                      </span>
                      <span className="shrink-0 text-right text-xs text-muted-foreground tabular">
                        {i.kcal !== null ? kcal(Math.round(i.kcal / i.servings)) : 'No numbers'}
                        {i.protein !== null && (
                          <span className="block">
                            {Math.round(i.protein / i.servings)} g protein
                          </span>
                        )}
                        {i.nutritionSource === 'ESTIMATE' && (
                          <span className="block">estimate</span>
                        )}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
            {items.length > 0 && (
              <p className="text-sm" data-testid="suggest-totals">
                Each person: about {kcal(q.data.perPerson.kcal)} and {q.data.perPerson.protein} g
                protein
                {t?.kcal ? `, against your daily target of ${kcal(t.kcal)}` : ''}
                {t?.protein ? ` and ${t.protein} g protein` : ''}.
              </p>
            )}
            <p className="text-xs text-muted-foreground">{q.data.note}</p>
          </>
        )}
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button
          onClick={() => void add()}
          disabled={saving || picked.size === 0 || items.length === 0}
        >
          {saving && <Spinner label="Saving" />}
          Add to the plan
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
