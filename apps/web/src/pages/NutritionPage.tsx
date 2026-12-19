import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  Droplet,
  Pencil,
  Plus,
  Search,
  Target,
  Trash2,
  Camera,
} from 'lucide-react';
import {
  APP_TIMEZONE,
  FOOD_STATES,
  FOOD_STATE_LABELS,
  MEAL_SLOTS,
  MEAL_SLOT_LABELS,
  NUTRITION_ORIGIN_LABELS,
  addDays,
  parseQuantity,
  todayLocal,
  type FoodDTO,
  type FoodLogDTO,
  type FoodState,
  type MealSlot,
  type NutritionDTO,
  type NutritionSource,
  type NutritionTargetsDTO,
} from '@sls/shared';
import {
  foodInputSchema,
  foodLogInputSchema,
  foodLogPatchSchema,
  nutritionTargetsSchema,
} from '@sls/validation';
import {
  Badge,
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  Field,
  Input,
  Label,
  SegmentedControl,
  Select,
  Skeleton,
  Spinner,
  cn,
  toast,
} from '@sls/ui';
import { PageHeader, dayLabel } from '../features/finance/finance-ui';
import { PhotoEstimateDialog } from '../features/intelligence/photo-estimate';
import {
  MacroSplitBar,
  NutrientRow,
  WeekBars,
  grams,
  kcal,
  ml,
} from '../features/kitchen/nutrition-ui';
import { useFormErrors } from '../hooks/useFormErrors';
import { IS_CLAUDE } from '../services/platform';
import { errorMessage } from '../services/api';
import { nutritionApi, recipesApi } from '../services/endpoints';
import { queryKeys } from '../services/query-client';
import { useAccess } from '../hooks/useAccess';

type DialogState =
  | { kind: 'log'; meal: MealSlot }
  | { kind: 'foods' }
  | { kind: 'photo' }
  | { kind: 'targets'; targets: NutritionTargetsDTO }
  | { kind: 'edit'; entry: FoodLogDTO };

const NUTRIENTS = ['kcal', 'protein', 'carbs', 'fat', 'fiber'] as const;
const NUTRIENT_LABELS: Record<(typeof NUTRIENTS)[number], string> = {
  kcal: 'Calories (kcal)',
  protein: 'Protein (g)',
  carbs: 'Carbohydrates (g)',
  fat: 'Fat (g)',
  fiber: 'Fiber (g)',
};
const SOURCE_LABELS: Record<NutritionSource, string> = {
  LABEL: 'From a label',
  ESTIMATE: 'My estimate',
};

/** The meal that fits the current time in Manila; only a starting choice. */
function mealForNow(): MealSlot {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      hourCycle: 'h23',
      timeZone: APP_TIMEZONE,
    }).format(new Date()),
  );
  if (hour < 10) return 'BREAKFAST';
  if (hour < 15) return 'LUNCH';
  if (hour >= 17 && hour < 22) return 'DINNER';
  return 'SNACK';
}

const num = (v: string) => (v.trim() === '' ? Number.NaN : Number(v));
const optionalNum = (v: string) => (v.trim() === '' ? null : Number(v));

export function NutritionPage() {
  const qc = useQueryClient();
  const today = todayLocal();
  const [date, setDate] = useState(today);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const day = useQuery({
    queryKey: queryKeys.nutritionDay(date),
    queryFn: () => nutritionApi.day(date),
    placeholderData: keepPreviousData,
  });
  const week = useQuery({
    queryKey: queryKeys.nutritionWeek(date),
    queryFn: () => nutritionApi.week(date),
    placeholderData: keepPreviousData,
  });

  useEffect(() => {
    document.title = 'Nutrition Tracker · SOLO LIVING SCHEDULE';
  }, []);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.nutritionAll });
    void qc.invalidateQueries({ queryKey: queryKeys.dashboard });
  };
  const run = async (action: () => Promise<unknown>, done?: string) => {
    try {
      await action();
      if (done) toast.success(done);
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const d = day.data;
  const byMeal = useMemo(() => {
    const groups = new Map<MealSlot, FoodLogDTO[]>(MEAL_SLOTS.map((m) => [m, []]));
    for (const e of d?.entries ?? []) groups.get(e.meal)!.push(e);
    return groups;
  }, [d]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Nutrition Tracker"
        subtitle="What you ate and drank each day, against targets you set yourself."
        actions={
          <>
            <Button variant="outline" onClick={() => setDialog({ kind: 'foods' })}>
              My foods
            </Button>
            <Button
              variant="outline"
              disabled={!d}
              onClick={() => d && setDialog({ kind: 'targets', targets: d.targets })}
            >
              <Target aria-hidden />
              Targets
            </Button>
            <Button variant="outline" onClick={() => setDialog({ kind: 'photo' })}>
              <Camera aria-hidden />
              From a photo
            </Button>
            <Button onClick={() => setDialog({ kind: 'log', meal: mealForNow() })}>
              <Plus aria-hidden />
              Log food
            </Button>
          </>
        }
      />

      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Previous day"
          onClick={() => setDate(addDays(date, -1))}
        >
          <ChevronLeft aria-hidden />
        </Button>
        <h2 className="min-w-52 text-center font-display text-lg font-semibold" aria-live="polite">
          {date === today
            ? 'Today'
            : dayLabel(date, { weekday: 'long', month: 'long', day: 'numeric' })}
        </h2>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Next day"
          onClick={() => setDate(addDays(date, 1))}
        >
          <ChevronRight aria-hidden />
        </Button>
        {date !== today && (
          <Button variant="outline" size="sm" onClick={() => setDate(today)}>
            Today
          </Button>
        )}
      </div>

      {day.isError && <p className="text-sm text-destructive">{errorMessage(day.error)}</p>}
      {day.isPending && <Skeleton className="h-64" />}
      {d && (
        <>
          <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
            <section
              className="glass flex flex-col gap-5 rounded-panel p-5"
              aria-label="Day totals"
            >
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="text-sm text-muted-foreground">Eaten</p>
                  <p className="font-display text-4xl font-semibold tracking-[-0.03em] tabular">
                    {d.totals.kcal.toLocaleString('en-PH')}
                    <span className="ml-1.5 text-base font-normal text-muted-foreground">kcal</span>
                  </p>
                </div>
                {d.remaining.kcal !== null && (
                  <p className="text-right text-sm text-muted-foreground tabular">
                    {d.remaining.kcal >= 0
                      ? `${kcal(d.remaining.kcal)} left of ${kcal(d.targets.kcal!)}`
                      : `${kcal(-d.remaining.kcal)} above your ${kcal(d.targets.kcal!)} target`}
                  </p>
                )}
              </div>
              <NutrientRow
                label="Calories"
                value={d.totals.kcal}
                target={d.targets.kcal}
                format={kcal}
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <NutrientRow
                  label="Protein"
                  value={d.totals.protein}
                  target={d.targets.protein}
                  format={grams}
                />
                <NutrientRow
                  label="Carbohydrates"
                  value={d.totals.carbs}
                  target={d.targets.carbs}
                  format={grams}
                />
                <NutrientRow
                  label="Fat"
                  value={d.totals.fat}
                  target={d.targets.fat}
                  format={grams}
                />
                <NutrientRow
                  label="Fiber"
                  value={d.totals.fiber}
                  target={d.targets.fiber}
                  format={grams}
                />
              </div>
              <MacroSplitBar totals={d.totals} />
              {d.includesEstimates && (
                <p className="text-xs text-muted-foreground">
                  Some of these numbers are estimates, so the totals are approximate.
                </p>
              )}
            </section>

            <WaterCard
              date={date}
              waterMl={d.waterMl}
              target={d.targets.waterMl}
              entries={d.water}
              run={run}
            />
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {MEAL_SLOTS.map((meal) => {
              const entries = byMeal.get(meal) ?? [];
              const total = entries.reduce((s, e) => s + e.nutrition.kcal, 0);
              return (
                <section
                  key={meal}
                  className="glass flex flex-col gap-3 rounded-panel p-5"
                  aria-label={MEAL_SLOT_LABELS[meal]}
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-base font-semibold">
                      {MEAL_SLOT_LABELS[meal]}
                      {entries.length > 0 && (
                        <span className="ml-2 text-sm font-normal text-muted-foreground tabular">
                          {kcal(total)}
                        </span>
                      )}
                    </h3>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setDialog({ kind: 'log', meal })}
                      aria-label={`Add to ${MEAL_SLOT_LABELS[meal].toLowerCase()}`}
                    >
                      <Plus aria-hidden />
                      Add
                    </Button>
                  </div>
                  {entries.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Nothing logged.</p>
                  ) : (
                    <ul className="flex flex-col divide-y divide-border">
                      {entries.map((e) => (
                        <li key={e.id} className="flex items-start gap-3 py-2 first:pt-0 last:pb-0">
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium">{e.name}</p>
                            <p className="text-xs text-muted-foreground tabular">
                              {servingsText(e)}
                              {e.state && `, ${FOOD_STATE_LABELS[e.state].toLowerCase()}`}
                              {`, ${grams(e.nutrition.protein)} protein`}
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1">
                            <span className="text-sm tabular">{kcal(e.nutrition.kcal)}</span>
                            {e.correctedAt ? (
                              <Badge variant="default">{NUTRITION_ORIGIN_LABELS.CORRECTED}</Badge>
                            ) : e.nutritionSource === 'ESTIMATE' ? (
                              <Badge variant="muted">Estimate</Badge>
                            ) : (
                              <Badge variant="success">Label</Badge>
                            )}
                          </div>
                          {!IS_CLAUDE && (
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Correct ${e.name}`}
                              onClick={() => setDialog({ kind: 'edit', entry: e })}
                            >
                              <Pencil aria-hidden />
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Remove ${e.name}`}
                            onClick={() => run(() => nutritionApi.removeLog(e.id), 'Entry removed')}
                          >
                            <Trash2 aria-hidden />
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
        </>
      )}

      {week.data && (
        <section className="glass flex flex-col gap-4 rounded-panel p-5" aria-label="Weekly report">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-display text-base font-semibold">
              Week of {dayLabel(week.data.start, { month: 'long', day: 'numeric' })}
            </h3>
            <p className="text-sm text-muted-foreground">
              {week.data.daysLogged === 0
                ? 'Nothing logged this week.'
                : `${week.data.daysLogged} of 7 days logged`}
            </p>
          </div>
          <WeekBars week={week.data} selected={date} onSelect={setDate} />
          {week.data.daysLogged > 0 && (
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3 lg:grid-cols-6">
              {(
                [
                  ['Calories', kcal(week.data.averages.kcal)],
                  ['Protein', grams(week.data.averages.protein)],
                  ['Carbohydrates', grams(week.data.averages.carbs)],
                  ['Fat', grams(week.data.averages.fat)],
                  ['Fiber', grams(week.data.averages.fiber)],
                  ['Water', ml(week.data.averages.waterMl)],
                ] as const
              ).map(([label, value]) => (
                <div key={label}>
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="font-medium tabular">{value}</dd>
                </div>
              ))}
              <p className="col-span-full text-xs text-muted-foreground">
                Daily averages over the days you logged.
              </p>
            </dl>
          )}
        </section>
      )}

      <p className="text-xs text-muted-foreground">
        This tracker adds up what you record. It does not give medical or diet advice. If you have a
        health condition, ask a doctor or dietitian which targets suit you.
      </p>

      <Dialog open={dialog !== null} onOpenChange={(open) => !open && setDialog(null)}>
        {dialog?.kind === 'log' && (
          <LogFoodDialog
            date={date}
            meal={dialog.meal}
            onClose={() => setDialog(null)}
            onDone={refresh}
            onOpenFoods={() => setDialog({ kind: 'foods' })}
          />
        )}
        {dialog?.kind === 'foods' && <FoodsDialog onClose={() => setDialog(null)} />}
        {dialog?.kind === 'edit' && (
          <CorrectEntryDialog
            entry={dialog.entry}
            onClose={() => setDialog(null)}
            onDone={refresh}
          />
        )}
        {dialog?.kind === 'photo' && (
          <PhotoEstimateDialog
            date={date}
            defaultMeal={mealForNow()}
            onDone={(logged) => {
              setDialog(null);
              if (logged > 0) refresh();
            }}
          />
        )}
        {dialog?.kind === 'targets' && (
          <TargetsDialog
            targets={dialog.targets}
            onClose={() => setDialog(null)}
            onDone={refresh}
          />
        )}
      </Dialog>
    </div>
  );
}

function servingsText(e: FoodLogDTO) {
  const n = e.servings;
  if (e.servingLabel) return `${n} × ${e.servingLabel}`;
  return `${n} ${n === '1' ? 'serving' : 'servings'}`;
}

// ── Water ────────────────────────────────────────────────────────────────────

function WaterCard({
  date,
  waterMl,
  target,
  entries,
  run,
}: {
  date: string;
  waterMl: number;
  target: number | null;
  entries: Array<{ id: string; ml: number; createdAt: string }>;
  run: (action: () => Promise<unknown>, done?: string) => Promise<void>;
}) {
  const [custom, setCustom] = useState('');
  const add = (amount: number) => run(() => nutritionApi.addWater({ date, ml: amount }));
  const time = (iso: string) =>
    new Intl.DateTimeFormat('en-PH', { timeStyle: 'short', timeZone: APP_TIMEZONE }).format(
      new Date(iso),
    );
  return (
    <section className="glass flex flex-col gap-4 rounded-panel p-5" aria-label="Water">
      <div>
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <Droplet aria-hidden className="size-4" />
          Water
        </p>
        <p className="font-display text-4xl font-semibold tracking-[-0.03em] tabular">
          {waterMl.toLocaleString('en-PH')}
          <span className="ml-1.5 text-base font-normal text-muted-foreground">ml</span>
        </p>
      </div>
      <NutrientRow label="Today" value={waterMl} target={target} format={ml} />
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => add(250)}>
          Add 250 ml
        </Button>
        <Button variant="outline" size="sm" onClick={() => add(500)}>
          Add 500 ml
        </Button>
      </div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const amount = Number(custom);
          if (!Number.isInteger(amount) || amount < 1 || amount > 5000) {
            toast.error('Enter whole millilitres from 1 to 5,000');
            return;
          }
          void add(amount).then(() => setCustom(''));
        }}
      >
        <Input
          aria-label="Other amount in ml"
          placeholder="Other amount (ml)"
          inputMode="numeric"
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
        />
        <Button type="submit" variant="outline">
          Add
        </Button>
      </form>
      {entries.length > 0 && (
        <ul className="flex flex-col gap-1 text-sm" aria-label="Water entries">
          {entries.map((w) => (
            <li key={w.id} className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground tabular">{time(w.createdAt)}</span>
              <span className="ml-auto tabular">{ml(w.ml)}</span>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Remove ${ml(w.ml)} of water`}
                onClick={() => run(() => nutritionApi.removeWater(w.id))}
              >
                <Trash2 aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ── Log food ─────────────────────────────────────────────────────────────────

type Source = 'FOOD' | 'RECIPE' | 'MANUAL';

function LogFoodDialog({
  date,
  meal: initialMeal,
  onClose,
  onDone,
  onOpenFoods,
}: {
  date: string;
  meal: MealSlot;
  onClose: () => void;
  onDone: () => void;
  onOpenFoods: () => void;
}) {
  const { errors, validate, fromServer } = useFormErrors();
  const [source, setSource] = useState<Source>('FOOD');
  const [meal, setMeal] = useState<MealSlot>(initialMeal);
  const [servings, setServings] = useState('1');
  const [search, setSearch] = useState('');
  const [foodId, setFoodId] = useState('');
  const [recipeId, setRecipeId] = useState('');
  const [manual, setManual] = useState({
    name: '',
    state: '' as FoodState | '',
    kcal: '',
    protein: '',
    carbs: '',
    fat: '',
    fiber: '',
    nutritionSource: 'ESTIMATE' as NutritionSource,
  });
  const [saving, setSaving] = useState(false);
  const mayReadRecipes = useAccess().can('meals.manage');

  const foods = useQuery({
    queryKey: queryKeys.foods(search.trim()),
    queryFn: () => nutritionApi.foods(search.trim() || undefined),
    placeholderData: keepPreviousData,
  });
  const recipes = useQuery({
    queryKey: queryKeys.recipes({}),
    queryFn: () => recipesApi.list({}),
    enabled: source === 'RECIPE' && mayReadRecipes,
  });

  const picked: { per: NutritionDTO; source: NutritionSource } | null = (() => {
    if (source === 'FOOD') {
      const f = foods.data?.items.find((x) => x.id === foodId);
      return f ? { per: f.nutrition, source: f.source } : null;
    }
    if (source === 'RECIPE') {
      const r = recipes.data?.items.find((x) => x.id === recipeId);
      return r?.nutrition ? { per: r.nutrition, source: r.nutritionSource ?? 'ESTIMATE' } : null;
    }
    const n = NUTRIENTS.map((k) => num(manual[k]));
    if (n.some((v) => Number.isNaN(v))) return null;
    return {
      per: { kcal: n[0]!, protein: n[1]!, carbs: n[2]!, fat: n[3]!, fiber: n[4]! },
      source: manual.nutritionSource,
    };
  })();
  let preview: string | null = null;
  try {
    if (picked) {
      const factor = parseQuantity(servings) / 1000;
      preview = `${kcal(Math.round(picked.per.kcal * factor))}, ${grams(Math.round(picked.per.protein * factor * 10) / 10)} protein`;
    }
  } catch {
    preview = null;
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const base = { date, meal, servings: servings.trim() };
    const values =
      source === 'FOOD'
        ? { kind: 'FOOD', ...base, foodId }
        : source === 'RECIPE'
          ? { kind: 'RECIPE', ...base, recipeId }
          : {
              kind: 'MANUAL',
              ...base,
              name: manual.name,
              state: manual.state || null,
              nutrition: {
                kcal: num(manual.kcal),
                protein: num(manual.protein),
                carbs: num(manual.carbs),
                fat: num(manual.fat),
                fiber: num(manual.fiber),
              },
              nutritionSource: manual.nutritionSource,
            };
    const input = validate(foodLogInputSchema, values);
    if (!input) return;
    setSaving(true);
    try {
      const { entry } = await nutritionApi.log(input);
      toast.success(`${entry.name} logged to ${MEAL_SLOT_LABELS[entry.meal].toLowerCase()}`);
      onDone();
      onClose();
    } catch (err) {
      if (!fromServer(err)) toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const loggable = recipes.data?.items.filter((r) => r.nutrition) ?? [];
  const unloggable = (recipes.data?.items.length ?? 0) - loggable.length;

  return (
    <DialogContent title="Log food" size="lg">
      <form onSubmit={submit} noValidate className="contents">
        <DialogBody className="flex flex-col gap-4">
          <SegmentedControl
            label="Where the food comes from"
            value={source}
            onValueChange={setSource}
            options={[
              { value: 'FOOD' as const, label: 'My foods' },
              ...(mayReadRecipes ? [{ value: 'RECIPE' as const, label: 'Recipes' }] : []),
              { value: 'MANUAL' as const, label: 'Enter manually' },
            ]}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="log-meal">Meal</Label>
              <Select
                id="log-meal"
                value={meal}
                onChange={(e) => setMeal(e.target.value as MealSlot)}
              >
                {MEAL_SLOTS.map((m) => (
                  <option key={m} value={m}>
                    {MEAL_SLOT_LABELS[m]}
                  </option>
                ))}
              </Select>
            </div>
            <Field
              id="log-servings"
              label="Servings"
              inputMode="decimal"
              value={servings}
              onChange={(e) => setServings(e.target.value)}
              error={errors.servings}
              hint="For example 1, 0.5 or 1.5"
            />
          </div>

          {source === 'FOOD' && (
            <div className="flex flex-col gap-2">
              <div className="relative">
                <Search
                  aria-hidden
                  className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  aria-label="Search my foods"
                  placeholder="Search my foods"
                  className="pl-9"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              {foods.data && foods.data.items.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  {search ? 'No foods match.' : 'No foods saved yet.'}{' '}
                  <button type="button" className="text-primary underline" onClick={onOpenFoods}>
                    Add foods you eat often
                  </button>{' '}
                  with the numbers from their labels.
                </p>
              )}
              <PickList
                label="My foods"
                value={foodId}
                onChange={setFoodId}
                items={(foods.data?.items ?? []).map((f: FoodDTO) => ({
                  id: f.id,
                  name: f.brand ? `${f.name} (${f.brand})` : f.name,
                  detail: `${FOOD_STATE_LABELS[f.state]}, ${f.servingLabel}`,
                  kcal: f.nutrition.kcal,
                  estimate: f.source === 'ESTIMATE',
                }))}
              />
              {errors.foodId && <p className="text-sm text-destructive">{errors.foodId}</p>}
            </div>
          )}

          {source === 'RECIPE' && (
            <div className="flex flex-col gap-2">
              {recipes.isPending && <Skeleton className="h-24" />}
              {recipes.data && loggable.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  No recipes have nutrition per serving yet. Add it in the Recipe Library to log
                  them here.
                </p>
              )}
              <PickList
                label="Recipes"
                value={recipeId}
                onChange={setRecipeId}
                items={loggable.map((r) => ({
                  id: r.id,
                  name: r.name,
                  detail: '1 serving',
                  kcal: r.nutrition!.kcal,
                  estimate: r.nutritionSource !== 'LABEL',
                }))}
              />
              {unloggable > 0 && loggable.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  {unloggable === 1 ? '1 recipe has' : `${unloggable} recipes have`} no nutrition
                  per serving, so {unloggable === 1 ? "it isn't" : "they aren't"} listed.
                </p>
              )}
              {errors.recipeId && <p className="text-sm text-destructive">{errors.recipeId}</p>}
            </div>
          )}

          {source === 'MANUAL' && (
            <div className="flex flex-col gap-3">
              <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
                <Field
                  id="log-name"
                  label="Food"
                  value={manual.name}
                  onChange={(e) => setManual({ ...manual, name: e.target.value })}
                  error={errors.name}
                />
                <div className="flex flex-col gap-2">
                  <Label htmlFor="log-state">Form</Label>
                  <Select
                    id="log-state"
                    value={manual.state}
                    onChange={(e) =>
                      setManual({ ...manual, state: e.target.value as FoodState | '' })
                    }
                  >
                    <option value="">Not specified</option>
                    {FOOD_STATES.map((s) => (
                      <option key={s} value={s}>
                        {FOOD_STATE_LABELS[s]}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 text-sm font-medium">Per serving</legend>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                  {NUTRIENTS.map((k) => (
                    <Field
                      key={k}
                      id={`log-${k}`}
                      label={NUTRIENT_LABELS[k]}
                      inputMode="decimal"
                      value={manual[k]}
                      onChange={(e) => setManual({ ...manual, [k]: e.target.value })}
                      error={errors[`nutrition.${k}`]}
                    />
                  ))}
                </div>
              </fieldset>
              <div className="flex items-center gap-2">
                <Label htmlFor="log-source">Numbers</Label>
                <Select
                  id="log-source"
                  className="w-44"
                  value={manual.nutritionSource}
                  onChange={(e) =>
                    setManual({ ...manual, nutritionSource: e.target.value as NutritionSource })
                  }
                >
                  <option value="ESTIMATE">{SOURCE_LABELS.ESTIMATE}</option>
                  <option value="LABEL">{SOURCE_LABELS.LABEL}</option>
                </Select>
              </div>
            </div>
          )}

          {preview && (
            <p className="text-sm text-muted-foreground" aria-live="polite">
              This entry: <span className="text-foreground tabular">{preview}</span>
              {picked?.source === 'ESTIMATE' && ' (estimate)'}
            </p>
          )}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving && <Spinner label="Saving" />}
            Log food
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

function PickList({
  label,
  value,
  onChange,
  items,
}: {
  label: string;
  value: string;
  onChange: (id: string) => void;
  items: Array<{ id: string; name: string; detail: string; kcal: number; estimate: boolean }>;
}) {
  if (items.length === 0) return null;
  return (
    <ul
      role="radiogroup"
      aria-label={label}
      className="flex max-h-64 flex-col gap-1 overflow-y-auto"
    >
      {items.map((i) => (
        <li key={i.id}>
          <button
            type="button"
            role="radio"
            aria-checked={value === i.id}
            onClick={() => onChange(i.id)}
            className={cn(
              'flex w-full items-center gap-3 rounded-control border px-3 py-2 text-left text-sm',
              value === i.id
                ? 'border-primary/60 bg-primary/10'
                : 'border-transparent hover:bg-surface',
            )}
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{i.name}</span>
              <span className="block truncate text-xs text-muted-foreground">{i.detail}</span>
            </span>
            {i.estimate && <Badge variant="muted">Estimate</Badge>}
            <span className="tabular">{kcal(i.kcal)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

// ── My foods ─────────────────────────────────────────────────────────────────

function FoodsDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<FoodDTO | 'new' | null>(null);
  const foods = useQuery({ queryKey: queryKeys.foods(''), queryFn: () => nutritionApi.foods() });
  const refresh = () => void qc.invalidateQueries({ queryKey: ['nutrition', 'foods'] });

  if (editing) {
    return (
      <FoodForm
        food={editing === 'new' ? null : editing}
        onBack={() => setEditing(null)}
        onSaved={() => {
          refresh();
          setEditing(null);
        }}
      />
    );
  }
  return (
    <DialogContent title="My foods" size="lg">
      <DialogBody className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">
          Foods you eat often, with numbers per serving. Raw, cooked and packaged versions are kept
          as separate foods because their numbers differ. Editing a food changes future entries
          only; past days keep what was logged.
        </p>
        {foods.isPending && <Skeleton className="h-24" />}
        {foods.data && foods.data.items.length === 0 && (
          <p className="text-sm text-muted-foreground">No foods saved yet.</p>
        )}
        {foods.data && foods.data.items.length > 0 && (
          <ul className="flex flex-col divide-y divide-border" aria-label="Saved foods">
            {foods.data.items.map((f) => (
              <li key={f.id} className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {f.name}
                    {f.brand && <span className="text-muted-foreground"> ({f.brand})</span>}
                  </p>
                  <p className="text-xs text-muted-foreground tabular">
                    {FOOD_STATE_LABELS[f.state]}, {f.servingLabel}: {kcal(f.nutrition.kcal)},{' '}
                    {grams(f.nutrition.protein)} protein
                  </p>
                </div>
                <Badge variant={f.source === 'LABEL' ? 'outline' : 'muted'}>
                  {f.source === 'LABEL' ? 'Label' : 'Estimate'}
                </Badge>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Edit ${f.name}`}
                  onClick={() => setEditing(f)}
                >
                  <Pencil aria-hidden />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Delete ${f.name}`}
                  onClick={async () => {
                    try {
                      await nutritionApi.removeFood(f.id);
                      toast.success(`${f.name} deleted`);
                      refresh();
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
      </DialogBody>
      <DialogFooter className="justify-between">
        <Button variant="ghost" onClick={onClose}>
          Done
        </Button>
        <Button onClick={() => setEditing('new')}>
          <Plus aria-hidden />
          Add food
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

function FoodForm({
  food,
  onBack,
  onSaved,
}: {
  food: FoodDTO | null;
  onBack: () => void;
  onSaved: () => void;
}) {
  const { errors, validate, fromServer } = useFormErrors();
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: food?.name ?? '',
    brand: food?.brand ?? '',
    state: food?.state ?? ('COOKED' as FoodState),
    servingLabel: food?.servingLabel ?? '',
    kcal: food ? String(food.nutrition.kcal) : '',
    protein: food ? String(food.nutrition.protein) : '',
    carbs: food ? String(food.nutrition.carbs) : '',
    fat: food ? String(food.nutrition.fat) : '',
    fiber: food ? String(food.nutrition.fiber) : '',
    source: food?.source ?? ('LABEL' as NutritionSource),
  });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const input = validate(foodInputSchema, {
      name: form.name,
      brand: form.brand.trim() || null,
      state: form.state,
      servingLabel: form.servingLabel,
      nutrition: {
        kcal: num(form.kcal),
        protein: num(form.protein),
        carbs: num(form.carbs),
        fat: num(form.fat),
        fiber: num(form.fiber),
      },
      source: form.source,
    });
    if (!input) return;
    setSaving(true);
    try {
      if (food) await nutritionApi.updateFood(food.id, input);
      else await nutritionApi.createFood(input);
      toast.success(food ? 'Food updated' : `${input.name} added`);
      onSaved();
    } catch (err) {
      if (!fromServer(err)) toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <DialogContent title={food ? `Edit ${food.name}` : 'Add a food'} size="lg">
      <form onSubmit={submit} noValidate className="contents">
        <DialogBody className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              id="food-name"
              label="Name"
              placeholder="White rice"
              value={form.name}
              onChange={(e) => set('name', e.target.value)}
              error={errors.name}
            />
            <Field
              id="food-brand"
              label="Brand (optional)"
              value={form.brand}
              onChange={(e) => set('brand', e.target.value)}
              error={errors.brand}
            />
            <div className="flex flex-col gap-2">
              <Label htmlFor="food-state">Form</Label>
              <Select
                id="food-state"
                value={form.state}
                onChange={(e) => set('state', e.target.value as FoodState)}
              >
                {FOOD_STATES.map((s) => (
                  <option key={s} value={s}>
                    {FOOD_STATE_LABELS[s]}
                  </option>
                ))}
              </Select>
            </div>
            <Field
              id="food-serving"
              label="One serving is"
              placeholder="1 cup cooked (158 g)"
              value={form.servingLabel}
              onChange={(e) => set('servingLabel', e.target.value)}
              error={errors.servingLabel}
            />
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">Per serving</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {NUTRIENTS.map((k) => (
                <Field
                  key={k}
                  id={`food-${k}`}
                  label={NUTRIENT_LABELS[k]}
                  inputMode="decimal"
                  value={form[k]}
                  onChange={(e) => set(k, e.target.value)}
                  error={errors[`nutrition.${k}`]}
                />
              ))}
            </div>
          </fieldset>
          <div className="flex items-center gap-2">
            <Label htmlFor="food-source">Numbers</Label>
            <Select
              id="food-source"
              className="w-44"
              value={form.source}
              onChange={(e) => set('source', e.target.value as NutritionSource)}
            >
              <option value="LABEL">{SOURCE_LABELS.LABEL}</option>
              <option value="ESTIMATE">{SOURCE_LABELS.ESTIMATE}</option>
            </Select>
          </div>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onBack}>
            Back
          </Button>
          <Button type="submit" disabled={saving}>
            {saving && <Spinner label="Saving" />}
            {food ? 'Save food' : 'Add food'}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

// ── Targets ──────────────────────────────────────────────────────────────────

function TargetsDialog({
  targets,
  onClose,
  onDone,
}: {
  targets: NutritionTargetsDTO;
  onClose: () => void;
  onDone: () => void;
}) {
  const { errors, validate, fromServer } = useFormErrors();
  const [saving, setSaving] = useState(false);
  const fields = ['kcal', 'protein', 'carbs', 'fat', 'fiber', 'waterMl'] as const;
  const [form, setForm] = useState(
    Object.fromEntries(
      fields.map((k) => [k, targets[k] === null ? '' : String(targets[k])]),
    ) as Record<(typeof fields)[number], string>,
  );
  const labels: Record<(typeof fields)[number], string> = {
    ...NUTRIENT_LABELS,
    waterMl: 'Water (ml)',
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const input = validate(
      nutritionTargetsSchema,
      Object.fromEntries(fields.map((k) => [k, optionalNum(form[k])])),
    );
    if (!input) return;
    setSaving(true);
    try {
      await nutritionApi.setTargets(input);
      toast.success('Targets saved');
      onDone();
      onClose();
    } catch (err) {
      if (!fromServer(err)) toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <DialogContent title="Daily targets" size="md">
      <form onSubmit={submit} noValidate className="contents">
        <DialogBody className="flex flex-col gap-4">
          <p className="text-sm text-muted-foreground">
            Set only the targets you want to follow; leave the rest empty. The app does not suggest
            numbers. If you have a health condition, ask a doctor or dietitian what suits you.
          </p>
          <div className="grid grid-cols-2 gap-3">
            {fields.map((k) => (
              <Field
                key={k}
                id={`target-${k}`}
                label={labels[k]}
                inputMode="decimal"
                value={form[k]}
                onChange={(e) => setForm({ ...form, [k]: e.target.value })}
                error={errors[k]}
              />
            ))}
          </div>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving && <Spinner label="Saving" />}
            Save targets
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

/**
 * V2: correct a logged entry by hand. Changing only the servings rescales its numbers; entering
 * new numbers replaces them and marks the entry as corrected (instead of label or estimate).
 */
function CorrectEntryDialog({
  entry,
  onClose,
  onDone,
}: {
  entry: FoodLogDTO;
  onClose: () => void;
  onDone: () => void;
}) {
  const { errors, validate, fromServer } = useFormErrors();
  const [saving, setSaving] = useState(false);
  const [servings, setServings] = useState(entry.servings);
  const [numbers, setNumbers] = useState<Record<(typeof NUTRIENTS)[number], string>>(() => ({
    kcal: String(entry.nutrition.kcal),
    protein: String(entry.nutrition.protein),
    carbs: String(entry.nutrition.carbs),
    fat: String(entry.nutrition.fat),
    fiber: String(entry.nutrition.fiber),
  }));
  const changedNumbers = NUTRIENTS.some((k) => Number(numbers[k]) !== entry.nutrition[k]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const patch = validate(foodLogPatchSchema, {
      ...(servings !== entry.servings ? { servings } : {}),
      ...(changedNumbers
        ? {
            nutrition: Object.fromEntries(NUTRIENTS.map((k) => [k, Number(numbers[k])])),
          }
        : {}),
    });
    if (!patch) return;
    setSaving(true);
    try {
      await nutritionApi.updateLog(entry.id, patch);
      toast.success('Entry corrected');
      onDone();
      onClose();
    } catch (err) {
      if (!fromServer(err)) toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  return (
    <DialogContent
      title={`Correct “${entry.name}”`}
      description={
        entry.correctedAt
          ? 'You corrected these numbers before.'
          : entry.nutritionSource === 'LABEL'
            ? 'These numbers came from a food label.'
            : 'These numbers are an estimate.'
      }
      size="md"
    >
      <form onSubmit={submit} noValidate className="contents">
        <DialogBody className="flex flex-col gap-4">
          <Field
            id="correct-servings"
            label="Servings eaten"
            inputMode="decimal"
            hint="Changing only this scales the numbers below."
            value={servings}
            onChange={(e) => setServings(e.target.value)}
            error={errors.servings}
          />
          <fieldset className="grid gap-3 sm:grid-cols-5">
            <legend className="mb-2 text-sm font-medium">Totals for what you ate</legend>
            {NUTRIENTS.map((k) => (
              <Field
                key={k}
                id={`correct-${k}`}
                label={NUTRIENT_LABELS[k]}
                inputMode="decimal"
                value={numbers[k]}
                onChange={(e) => setNumbers((n) => ({ ...n, [k]: e.target.value }))}
                error={errors[`nutrition.${k}`]}
              />
            ))}
          </fieldset>
          <p className="text-xs text-muted-foreground">
            New numbers replace the logged ones and the entry shows as corrected by you.
          </p>
          {errors.form && <p className="text-sm text-destructive">{errors.form}</p>}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving && <Spinner label="Saving" />}
            Save correction
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
