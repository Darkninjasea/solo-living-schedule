import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  ShieldAlert,
  Timer,
} from 'lucide-react';
import {
  DIFFICULTY_LABELS,
  formatPeso,
  formatQuantity,
  parseMoney,
  parseQuantity,
  scaleInt,
  type RecipeDTO,
  type RecipeIngredientDTO,
} from '@sls/shared';
import { Badge, Button, DialogBody, DialogContent, DialogFooter, cn } from '@sls/ui';

/** "1 kg", "0.5 cup", or just the note for "to taste". */
export function ingredientAmount(i: RecipeIngredientDTO, servings: number, base: number): string {
  if (!i.quantity) return '';
  const q = formatQuantity(scaleInt(parseQuantity(i.quantity), servings, base));
  return [q, i.unit].filter(Boolean).join(' ');
}

export function ServingsStepper({
  value,
  onChange,
}: {
  value: number;
  onChange: (n: number) => void;
}) {
  return (
    <div className="flex items-center gap-2" role="group" aria-label="Servings">
      <Button
        variant="outline"
        size="icon-sm"
        aria-label="Fewer servings"
        disabled={value <= 1}
        onClick={() => onChange(value - 1)}
      >
        <Minus aria-hidden />
      </Button>
      <span className="min-w-20 text-center text-sm tabular" aria-live="polite">
        {value} {value === 1 ? 'serving' : 'servings'}
      </span>
      <Button
        variant="outline"
        size="icon-sm"
        aria-label="More servings"
        disabled={value >= 50}
        onClick={() => onChange(value + 1)}
      >
        <Plus aria-hidden />
      </Button>
    </div>
  );
}

const minutes = (m: number) =>
  m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`;

/** The recipe at any number of servings: ingredients and cost scale, nutrition stays per serving. */
export function RecipeDetails({
  recipe,
  onCook,
}: {
  recipe: RecipeDTO;
  onCook: (servings: number) => void;
}) {
  const [servings, setServings] = useState(recipe.servings);
  const cost = recipe.estimatedCost
    ? scaleInt(parseMoney(recipe.estimatedCost), servings, recipe.servings)
    : null;
  return (
    <div className="flex flex-col gap-5">
      {recipe.description && (
        <p className="text-[0.9375rem] text-muted-foreground">{recipe.description}</p>
      )}
      <div className="flex flex-wrap gap-2 text-sm">
        <Badge variant="outline">{DIFFICULTY_LABELS[recipe.difficulty]}</Badge>
        <Badge variant="outline">{recipe.categoryName}</Badge>
        <Badge variant="outline">Prep {minutes(recipe.prepMinutes)}</Badge>
        <Badge variant="outline">Cook {minutes(recipe.cookMinutes)}</Badge>
        {recipe.temperature && <Badge variant="outline">{recipe.temperature}</Badge>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ServingsStepper value={servings} onChange={setServings} />
        <Button onClick={() => onCook(servings)}>
          <Play aria-hidden />
          Start cooking
        </Button>
      </div>

      <section aria-labelledby="ingredients-heading">
        <h3 id="ingredients-heading" className="mb-2 font-medium">
          Ingredients
        </h3>
        <ul className="flex flex-col divide-y divide-border/70 text-[0.9375rem]">
          {recipe.ingredients.map((i) => (
            <li key={i.id} className="flex justify-between gap-3 py-1.5">
              <span>
                {i.name}
                {i.note && <span className="text-muted-foreground">, {i.note}</span>}
              </span>
              <span className="tabular text-muted-foreground">
                {ingredientAmount(i, servings, recipe.servings) || 'to taste'}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {recipe.equipment.length > 0 && (
        <section aria-labelledby="equipment-heading">
          <h3 id="equipment-heading" className="mb-2 font-medium">
            Equipment
          </h3>
          <p className="text-[0.9375rem] text-muted-foreground">{recipe.equipment.join(', ')}</p>
        </section>
      )}

      <section aria-labelledby="steps-heading">
        <h3 id="steps-heading" className="mb-2 font-medium">
          Steps
        </h3>
        <ol className="flex list-decimal flex-col gap-2 pl-5 text-[0.9375rem]">
          {recipe.steps.map((s) => (
            <li key={s.id}>
              {s.text}
              {s.timerMinutes && (
                <span className="text-muted-foreground"> ({minutes(s.timerMinutes)})</span>
              )}
            </li>
          ))}
        </ol>
      </section>

      {recipe.safetyNotes && (
        <p className="flex gap-2 rounded-control border border-warning/40 p-3 text-sm">
          <ShieldAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
          {recipe.safetyNotes}
        </p>
      )}

      <div className="grid gap-3 text-sm sm:grid-cols-2">
        <div className="glass rounded-control p-3">
          <p className="text-muted-foreground">Nutrition per serving</p>
          {recipe.nutrition ? (
            <>
              <p className="mt-1 tabular">
                {recipe.nutrition.kcal} kcal, protein {recipe.nutrition.protein} g, carbs{' '}
                {recipe.nutrition.carbs} g, fat {recipe.nutrition.fat} g, fiber{' '}
                {recipe.nutrition.fiber} g
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {recipe.nutritionSource === 'LABEL' ? 'From a label' : 'Estimate'}
              </p>
            </>
          ) : (
            <p className="mt-1">Not entered</p>
          )}
        </div>
        <div className="glass rounded-control p-3">
          <p className="text-muted-foreground">Estimated cost</p>
          {cost !== null ? (
            <>
              <p className="mt-1 tabular">
                {formatPeso(cost)} for {servings}, about {formatPeso(scaleInt(cost, 1, servings))}{' '}
                each
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Estimate from ingredient prices you entered
              </p>
            </>
          ) : (
            <p className="mt-1">Add ingredient prices to estimate it</p>
          )}
        </div>
      </div>
    </div>
  );
}

function useCountdown(totalSeconds: number) {
  const [left, setLeft] = useState(totalSeconds);
  const [started, setStarted] = useState(false);
  // Running stops by itself at zero; no extra state to keep in sync.
  const running = started && left > 0;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [running]);
  return {
    left,
    running,
    toggle: () => setStarted((r) => !r),
    reset: () => {
      setLeft(totalSeconds);
      setStarted(false);
    },
  };
}

function StepTimer({ minutes: m }: { minutes: number }) {
  const { left, running, toggle, reset } = useCountdown(m * 60);
  const mm = String(Math.floor(left / 60)).padStart(2, '0');
  const ss = String(left % 60).padStart(2, '0');
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span
        className={cn('font-display text-4xl font-semibold tabular', left === 0 && 'text-success')}
        aria-live="polite"
      >
        <Timer aria-hidden className="mr-2 inline size-7 align-[-0.15em]" />
        {mm}:{ss}
      </span>
      <Button variant="secondary" onClick={toggle} disabled={left === 0}>
        {running ? <Pause aria-hidden /> : <Play aria-hidden />}
        {running ? 'Pause' : 'Start timer'}
      </Button>
      <Button variant="ghost" onClick={reset}>
        <RotateCcw aria-hidden />
        Reset
      </Button>
      {left === 0 && <span className="text-sm text-success">Time's up</span>}
    </div>
  );
}

/** Cook mode: one step at a time, large text, with the step's timer. */
export function CookMode({
  recipe,
  servings,
  onClose,
}: {
  recipe: RecipeDTO;
  servings: number;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(-1);
  const step = index >= 0 ? recipe.steps[index] : null;
  const last = index === recipe.steps.length - 1;
  return (
    <DialogContent
      title={recipe.name}
      description={`Cooking ${servings} ${servings === 1 ? 'serving' : 'servings'}`}
      size="lg"
    >
      <DialogBody className="flex min-h-72 flex-col gap-5">
        {index === -1 ? (
          <>
            <p className="font-medium">Get these ready first</p>
            <ul className="grid gap-1.5 text-[0.9375rem] sm:grid-cols-2">
              {recipe.ingredients.map((i) => (
                <li key={i.id}>
                  {ingredientAmount(i, servings, recipe.servings) || 'To taste:'} {i.name}
                  {i.note && <span className="text-muted-foreground">, {i.note}</span>}
                </li>
              ))}
            </ul>
            {recipe.equipment.length > 0 && (
              <p className="text-sm text-muted-foreground">
                You'll need: {recipe.equipment.join(', ')}.
              </p>
            )}
            {recipe.safetyNotes && (
              <p className="flex gap-2 text-sm">
                <ShieldAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
                {recipe.safetyNotes}
              </p>
            )}
          </>
        ) : (
          step && (
            <>
              <p className="text-sm text-muted-foreground">
                Step {index + 1} of {recipe.steps.length}
              </p>
              <p className="font-display text-2xl leading-snug">{step.text}</p>
              {step.timerMinutes && <StepTimer key={step.id} minutes={step.timerMinutes} />}
            </>
          )
        )}
      </DialogBody>
      <DialogFooter className="justify-between">
        <Button variant="ghost" onClick={() => (index <= -1 ? onClose() : setIndex(index - 1))}>
          <ChevronLeft aria-hidden />
          {index <= -1 ? 'Close' : 'Back'}
        </Button>
        <Button onClick={() => (last ? onClose() : setIndex(index + 1))}>
          {index === -1 ? 'Start' : last ? 'Done' : 'Next step'}
          {!last && <ChevronRight aria-hidden />}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
