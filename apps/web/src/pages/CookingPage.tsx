import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BookmarkPlus,
  ChefHat,
  Clock,
  ExternalLink,
  ShieldCheck,
  Sparkles,
  Timer,
} from 'lucide-react';
import {
  DIFFICULTY_LABELS,
  FOOD_SAFETY_SOURCE,
  FOOD_SAFETY_TIPS,
  RECIPE_DIFFICULTIES,
  SAFE_TEMPERATURES,
  formatPeso,
  parseMoney,
  recipeCategoryName,
  type CookMatchDTO,
  type RecipeDifficulty,
} from '@sls/shared';
import type { AiRecipeIdea } from '@sls/validation';
import { Badge, Button, Field, Label, Select, Skeleton, Spinner, Switch, toast } from '@sls/ui';
import { Meter, PageHeader } from '../features/finance/finance-ui';
import { AiNotice, AiTag, Panel } from '../features/intelligence/ai-ui';
import { aiReady, useAiStatus } from '../features/intelligence/ai-status';
import { errorMessage } from '../services/api';
import { cookingApi, recipesApi } from '../services/endpoints';
import { queryKeys } from '../services/query-client';

const minutes = (n: number) =>
  n >= 60 ? `${Math.floor(n / 60)} h ${n % 60 ? `${n % 60} min` : ''}`.trim() : `${n} min`;

export function CookingPage() {
  const matches = useQuery({
    queryKey: queryKeys.cookMatches,
    queryFn: async () => (await cookingApi.matches()).items,
  });
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="AI Cooking Guide"
        subtitle="What you can make from what you have, beginner-friendly ideas, and food-safety basics. Only the ideas use AI."
      />
      <Panel
        title="Cook with what you have"
        description="Your saved recipes, ranked by how much is in your pantry and fridge. Salt, oil and other staples are not counted."
        action={
          <Link to="/recipes" className="text-sm text-primary hover:underline">
            Recipe Library
          </Link>
        }
      >
        {matches.isPending ? (
          <Skeleton className="h-24" />
        ) : !matches.data || matches.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No recipes saved yet. Add one in the Recipe Library, or save an idea from below.
          </p>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {matches.data.slice(0, 8).map((m) => (
              <MatchCard key={m.recipeId} match={m} />
            ))}
          </ul>
        )}
      </Panel>
      <IdeasPanel />
      <SafetyPanel />
    </div>
  );
}

function MatchCard({ match: m }: { match: CookMatchDTO }) {
  return (
    <li className="glass-spot rounded-xl p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-medium">{m.name}</p>
          <p className="text-xs text-muted-foreground">
            {recipeCategoryName(m.category)} · {DIFFICULTY_LABELS[m.difficulty]}
            {m.totalMinutes > 0 && ` · ${minutes(m.totalMinutes)}`}
            {m.estimatedCostPerServing &&
              ` · about ${formatPeso(parseMoney(m.estimatedCostPerServing))} a serving`}
          </p>
        </div>
        <span className="font-display text-lg font-semibold tabular">{m.coverage}%</span>
      </div>
      <div className="mt-2">
        <Meter tone="gain" percent={m.coverage} label={`${m.name}: ingredients in stock`} />
      </div>
      <p className="mt-2 text-sm">
        {m.missing.length === 0 ? (
          <span className="text-success">Everything is in stock.</span>
        ) : (
          <>
            <span className="text-muted-foreground">Missing:</span> {m.missing.join(', ')}
          </>
        )}
      </p>
      {m.usesExpiring.length > 0 && (
        <Badge variant="warning" className="mt-2">
          Uses {m.usesExpiring.join(', ')} before it expires
        </Badge>
      )}
    </li>
  );
}

function IdeasPanel() {
  const status = useAiStatus();
  const ready = aiReady(status.data);
  const qc = useQueryClient();
  const [ingredients, setIngredients] = useState('');
  const [useStock, setUseStock] = useState(true);
  const [servings, setServings] = useState('1');
  const [budget, setBudget] = useState('');
  const [difficulty, setDifficulty] = useState<RecipeDifficulty | ''>('BEGINNER');
  const [dish, setDish] = useState('');
  const [saved, setSaved] = useState<Set<string>>(new Set());

  const ideas = useMutation({
    mutationFn: () =>
      cookingApi.ideas({
        ingredients: ingredients
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 20),
        useStock,
        servings: Math.min(12, Math.max(1, Number(servings) || 1)),
        budgetPerServing: budget.trim() || null,
        difficulty: difficulty || null,
        dish: dish.trim() || null,
      }),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const save = useMutation({
    mutationFn: (idea: AiRecipeIdea) => recipesApi.create(idea.recipe),
    onSuccess: (res) => {
      setSaved((s) => new Set(s).add(res.recipe.name));
      void qc.invalidateQueries({ queryKey: queryKeys.recipesAll });
      void qc.invalidateQueries({ queryKey: queryKeys.cookMatches });
      toast.success(`Saved “${res.recipe.name}” to your recipes`);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (ready) ideas.mutate();
  };

  return (
    <Panel
      title="Recipe ideas"
      description="Beginner-friendly suggestions, Filipino dishes included. Costs and nutrition are AI estimates; nothing is saved unless you choose to."
    >
      <AiNotice status={status.data} feature="recipe ideas" className="mb-4" />
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field
          id="idea-dish"
          label="Dish or craving (optional)"
          className="sm:col-span-2"
          value={dish}
          maxLength={80}
          placeholder="Sinigang, something quick, a soup…"
          onChange={(e) => setDish(e.target.value)}
        />
        <div className="flex flex-col gap-2">
          <Label htmlFor="idea-difficulty">Difficulty</Label>
          <Select
            id="idea-difficulty"
            value={difficulty}
            onChange={(e) => setDifficulty(e.target.value as RecipeDifficulty | '')}
          >
            <option value="">Any</option>
            {RECIPE_DIFFICULTIES.map((d) => (
              <option key={d} value={d}>
                {DIFFICULTY_LABELS[d]}
              </option>
            ))}
          </Select>
        </div>
        <Field
          id="idea-ingredients"
          label="Ingredients to use (comma-separated)"
          className="sm:col-span-2"
          value={ingredients}
          placeholder="eggs, tomato, leftover rice"
          onChange={(e) => setIngredients(e.target.value)}
        />
        <div className="grid grid-cols-2 gap-3">
          <Field
            id="idea-servings"
            label="Servings"
            type="number"
            min={1}
            max={12}
            value={servings}
            onChange={(e) => setServings(e.target.value)}
          />
          <Field
            id="idea-budget"
            label="₱ per serving"
            inputMode="decimal"
            value={budget}
            placeholder="Any"
            onChange={(e) => setBudget(e.target.value)}
          />
        </div>
        <div className="flex items-center gap-3 sm:col-span-2">
          <Switch id="idea-stock" checked={useStock} onCheckedChange={setUseStock} />
          <Label htmlFor="idea-stock">Use what’s in my pantry and fridge</Label>
        </div>
        <div className="flex items-end justify-end">
          <Button type="submit" disabled={!ready || ideas.isPending}>
            {ideas.isPending ? (
              <Spinner className="size-4" label="Thinking" />
            ) : (
              <Sparkles className="size-4" />
            )}
            Suggest recipes
          </Button>
        </div>
      </form>

      {ideas.data && (
        <div className="mt-6 flex flex-col gap-4" aria-live="polite">
          {ideas.data.ideas.length === 0 && (
            <p className="text-sm text-muted-foreground">
              No usable recipes came back. Try again, or change the request.
            </p>
          )}
          {ideas.data.note && <p className="text-sm text-muted-foreground">{ideas.data.note}</p>}
          {ideas.data.ideas.map((idea) => (
            <IdeaCard
              key={idea.recipe.name}
              idea={idea}
              saved={saved.has(idea.recipe.name)}
              saving={save.isPending && save.variables?.recipe.name === idea.recipe.name}
              onSave={() => save.mutate(idea)}
            />
          ))}
        </div>
      )}
    </Panel>
  );
}

function IdeaCard({
  idea,
  saved,
  saving,
  onSave,
}: {
  idea: AiRecipeIdea;
  saved: boolean;
  saving: boolean;
  onSave: () => void;
}) {
  const r = idea.recipe;
  const costs = r.ingredients.filter((i) => i.estimatedCost);
  const total = costs.reduce((s, i) => s + parseMoney(i.estimatedCost!), 0);
  return (
    <article className="rounded-xl border border-border/70 bg-surface/40 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <AiTag>AI suggestion · estimates</AiTag>
          <h3 className="mt-2 font-display text-lg font-semibold">{r.name}</h3>
          {r.description && (
            <p className="mt-1 max-w-prose text-sm text-muted-foreground">{r.description}</p>
          )}
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <ChefHat aria-hidden className="size-4" /> {DIFFICULTY_LABELS[r.difficulty]}
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock aria-hidden className="size-4" /> {minutes(r.prepMinutes + r.cookMinutes)}
            </span>
            <span>
              {r.servings} {r.servings === 1 ? 'serving' : 'servings'}
            </span>
            {costs.length > 0 && (
              <span>about {formatPeso(Math.round(total / r.servings))} a serving (estimate)</span>
            )}
            {r.nutrition && (
              <span>
                ~{r.nutrition.kcal} kcal, {r.nutrition.protein} g protein a serving (estimate)
              </span>
            )}
          </p>
        </div>
        <Button
          variant={saved ? 'secondary' : 'outline'}
          onClick={onSave}
          disabled={saved || saving}
        >
          <BookmarkPlus className="size-4" /> {saved ? 'Saved' : 'Save to my recipes'}
        </Button>
      </div>
      <div className="mt-4 grid gap-5 md:grid-cols-[1fr_1.4fr]">
        <div>
          <h4 className="mb-2 text-sm font-medium">Ingredients</h4>
          <ul className="space-y-1 text-sm">
            {r.ingredients.map((i) => (
              <li key={i.name}>
                {i.quantity ? `${i.quantity}${i.unit ? ` ${i.unit}` : ''} ` : ''}
                {i.name}
                {i.note && <span className="text-muted-foreground">, {i.note}</span>}
              </li>
            ))}
          </ul>
          {idea.substitutions.length > 0 && (
            <>
              <h4 className="mt-4 mb-2 text-sm font-medium">Substitutions</h4>
              <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                {idea.substitutions.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </>
          )}
        </div>
        <div>
          <h4 className="mb-2 text-sm font-medium">Steps</h4>
          <ol className="list-decimal space-y-2 pl-5 text-sm">
            {r.steps.map((s, n) => (
              <li key={n}>
                {s.text}
                {s.timerMinutes && (
                  <span className="ml-2 inline-flex items-center gap-1 text-xs text-primary">
                    <Timer aria-hidden className="size-3.5" /> {s.timerMinutes} min
                  </span>
                )}
              </li>
            ))}
          </ol>
          {r.safetyNotes && (
            <p className="mt-3 flex items-start gap-2 rounded-lg bg-warning/8 p-3 text-sm">
              <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
              {r.safetyNotes}
            </p>
          )}
        </div>
      </div>
    </article>
  );
}

function SafetyPanel() {
  return (
    <Panel
      title="Food safety"
      description="Cook to these inside temperatures, checked with a food thermometer at the thickest part."
      action={<ShieldCheck aria-hidden className="size-5 text-muted-foreground" />}
    >
      <div className="grid gap-6 lg:grid-cols-2">
        <table className="w-full text-sm">
          <caption className="sr-only">Safe minimum internal temperatures</caption>
          <thead>
            <tr className="text-left text-muted-foreground">
              <th scope="col" className="pb-2 font-normal">
                Food
              </th>
              <th scope="col" className="pb-2 font-normal">
                Cook to
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {SAFE_TEMPERATURES.map((t) => (
              <tr key={t.food}>
                <td className="py-2 pr-3">{t.food}</td>
                <td className="py-2">
                  <span className="font-medium tabular">{t.temperature}</span>
                  {t.note && <span className="block text-xs text-muted-foreground">{t.note}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <ul className="list-disc space-y-2 pl-5 text-sm">
          {FOOD_SAFETY_TIPS.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </div>
      <a
        href={FOOD_SAFETY_SOURCE.url}
        target="_blank"
        rel="noreferrer"
        className="mt-4 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary"
      >
        Source: {FOOD_SAFETY_SOURCE.name} <ExternalLink aria-hidden className="size-3" />
      </a>
    </Panel>
  );
}
