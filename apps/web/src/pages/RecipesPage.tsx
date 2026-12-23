import { EmptyState } from '../components/EmptyState';
import { useEffect, useState, type FormEvent } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Heart, Pencil, Plus, Search, Trash2, TriangleAlert, X, BookOpen } from 'lucide-react';
import {
  DIFFICULTY_LABELS,
  RECIPE_CATEGORIES,
  RECIPE_DIFFICULTIES,
  UNITS,
  formatPeso,
  parseMoney,
  type RecipeDTO,
  type RecipeDifficulty,
} from '@sls/shared';
import { recipeInputSchema } from '@sls/validation';
import {
  Alert,
  Badge,
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  Field,
  Input,
  Label,
  Select,
  Skeleton,
  Spinner,
  Switch,
  Textarea,
  cn,
  toast,
} from '@sls/ui';
import { PageHeader } from '../features/finance/finance-ui';
import { CookMode, RecipeDetails } from '../features/kitchen/recipe-view';
import { useFormErrors } from '../hooks/useFormErrors';
import { errorMessage } from '../services/api';
import { recipesApi } from '../services/endpoints';
import { queryKeys } from '../services/query-client';

type DialogState =
  | { kind: 'view'; recipe: RecipeDTO }
  | { kind: 'edit'; recipe: RecipeDTO | null }
  | { kind: 'cook'; recipe: RecipeDTO; servings: number };

export function RecipesPage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [favorites, setFavorites] = useState(false);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const filters = {
    q: q || undefined,
    category: category || undefined,
    favorite: favorites ? true : undefined,
  };
  const recipes = useQuery({
    queryKey: queryKeys.recipes(filters),
    queryFn: () => recipesApi.list(filters),
    placeholderData: keepPreviousData,
  });

  useEffect(() => {
    document.title = 'Recipe Library · SOLO LIVING SCHEDULE';
  }, []);
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);

  const refresh = () => void qc.invalidateQueries({ queryKey: queryKeys.recipesAll });
  const toggleFavorite = async (r: RecipeDTO) => {
    try {
      await recipesApi.update(r.id, { favorite: !r.favorite });
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Recipe Library"
        subtitle="Your recipes, scaled to any number of servings, with a step-by-step cook mode."
        actions={
          <Button onClick={() => setDialog({ kind: 'edit', recipe: null })}>
            <Plus aria-hidden />
            New recipe
          </Button>
        }
      />
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            aria-label="Search recipes"
            placeholder="Search by name or ingredient"
            className="pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <Select
          aria-label="Category"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="w-48"
        >
          <option value="">All categories</option>
          {RECIPE_CATEGORIES.map((c) => (
            <option key={c.slug} value={c.slug}>
              {c.name}
            </option>
          ))}
        </Select>
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={favorites} onCheckedChange={setFavorites} />
          Favorites only
        </label>
      </div>

      {recipes.isError && <p className="text-sm text-destructive">{errorMessage(recipes.error)}</p>}
      {recipes.isPending && <Skeleton className="h-48" />}
      {recipes.data && recipes.data.items.length === 0 && (
        <EmptyState
          Icon={BookOpen}
          title={q || category || favorites ? 'No recipes match' : 'No recipes yet'}
        >
          {q || category || favorites
            ? 'Try another word, or show every category.'
            : 'Add the dishes you cook, such as adobo or sinigang, with their ingredients and steps.'}
        </EmptyState>
      )}
      {recipes.data && recipes.data.items.length > 0 && (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-label="Recipes">
          {recipes.data.items.map((r) => (
            <li key={r.id} className="glass flex flex-col gap-2 rounded-panel p-5">
              <div className="flex items-start gap-2">
                <button
                  type="button"
                  className="min-w-0 flex-1 text-left font-display text-base font-semibold hover:underline"
                  onClick={() => setDialog({ kind: 'view', recipe: r })}
                >
                  {r.name}
                </button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={
                    r.favorite ? `Remove ${r.name} from favorites` : `Add ${r.name} to favorites`
                  }
                  aria-pressed={r.favorite}
                  onClick={() => toggleFavorite(r)}
                >
                  <Heart aria-hidden className={cn(r.favorite && 'fill-current text-primary')} />
                </Button>
              </div>
              <p className="text-sm text-muted-foreground">
                {r.categoryName}, {DIFFICULTY_LABELS[r.difficulty].toLowerCase()},{' '}
                {r.prepMinutes + r.cookMinutes} min, {r.servings}{' '}
                {r.servings === 1 ? 'serving' : 'servings'}
              </p>
              <div className="mt-auto flex flex-wrap gap-2 pt-1 text-xs">
                {r.nutrition && (
                  <Badge variant="outline">{r.nutrition.kcal} kcal per serving</Badge>
                )}
                {r.estimatedCost && (
                  <Badge variant="outline">about {formatPeso(parseMoney(r.estimatedCost))}</Badge>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={dialog !== null} onOpenChange={(open) => !open && setDialog(null)}>
        {dialog?.kind === 'view' && (
          <DialogContent title={dialog.recipe.name} size="lg">
            <DialogBody>
              <RecipeDetails
                recipe={dialog.recipe}
                onCook={(servings) => setDialog({ kind: 'cook', recipe: dialog.recipe, servings })}
              />
            </DialogBody>
            <DialogFooter className="justify-between">
              <Button
                variant="destructive"
                onClick={async () => {
                  try {
                    await recipesApi.remove(dialog.recipe.id);
                    toast.success('Recipe deleted');
                    setDialog(null);
                    refresh();
                  } catch (err) {
                    toast.error(errorMessage(err));
                  }
                }}
              >
                <Trash2 aria-hidden />
                Delete
              </Button>
              <Button
                variant="secondary"
                onClick={() => setDialog({ kind: 'edit', recipe: dialog.recipe })}
              >
                <Pencil aria-hidden />
                Edit
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
        {dialog?.kind === 'cook' && (
          <CookMode
            recipe={dialog.recipe}
            servings={dialog.servings}
            onClose={() => setDialog(null)}
          />
        )}
        {dialog?.kind === 'edit' && (
          <RecipeEditor
            key={dialog.recipe?.id ?? 'new'}
            recipe={dialog.recipe}
            onClose={() => setDialog(null)}
            onSaved={refresh}
          />
        )}
      </Dialog>
    </div>
  );
}

interface IngredientForm {
  name: string;
  quantity: string;
  unit: string;
  note: string;
  estimatedCost: string;
}
interface StepForm {
  text: string;
  timerMinutes: string;
}

const blankIngredient = (): IngredientForm => ({
  name: '',
  quantity: '',
  unit: '',
  note: '',
  estimatedCost: '',
});

function RecipeEditor({
  recipe,
  onClose,
  onSaved,
}: {
  recipe: RecipeDTO | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { errors, validate, fromServer } = useFormErrors();
  const [form, setForm] = useState({
    name: recipe?.name ?? '',
    description: recipe?.description ?? '',
    category: recipe?.category ?? 'main',
    difficulty: (recipe?.difficulty ?? 'BEGINNER') as RecipeDifficulty,
    servings: String(recipe?.servings ?? 2),
    prepMinutes: String(recipe?.prepMinutes ?? 10),
    cookMinutes: String(recipe?.cookMinutes ?? 20),
    temperature: recipe?.temperature ?? '',
    equipment: recipe?.equipment.join(', ') ?? '',
    safetyNotes: recipe?.safetyNotes ?? '',
    favorite: recipe?.favorite ?? false,
    kcal: recipe?.nutrition ? String(recipe.nutrition.kcal) : '',
    protein: recipe?.nutrition ? String(recipe.nutrition.protein) : '',
    carbs: recipe?.nutrition ? String(recipe.nutrition.carbs) : '',
    fat: recipe?.nutrition ? String(recipe.nutrition.fat) : '',
    fiber: recipe?.nutrition ? String(recipe.nutrition.fiber) : '',
    nutritionSource: recipe?.nutritionSource ?? 'ESTIMATE',
  });
  const [ingredients, setIngredients] = useState<IngredientForm[]>(
    recipe?.ingredients.map((i) => ({
      name: i.name,
      quantity: i.quantity ?? '',
      unit: i.unit ?? '',
      note: i.note ?? '',
      estimatedCost: i.estimatedCost ?? '',
    })) ?? [blankIngredient()],
  );
  const [steps, setSteps] = useState<StepForm[]>(
    recipe?.steps.map((s) => ({
      text: s.text,
      timerMinutes: s.timerMinutes ? String(s.timerMinutes) : '',
    })) ?? [{ text: '', timerMinutes: '' }],
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));
  const hasNutrition = [form.kcal, form.protein, form.carbs, form.fat, form.fiber].some(
    (v) => v.trim() !== '',
  );

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const num = (v: string) => (v.trim() === '' ? 0 : Number(v));
    const parsed = validate(recipeInputSchema, {
      name: form.name,
      description: form.description,
      category: form.category,
      difficulty: form.difficulty,
      servings: form.servings,
      prepMinutes: form.prepMinutes || '0',
      cookMinutes: form.cookMinutes || '0',
      temperature: form.temperature,
      equipment: form.equipment
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
      safetyNotes: form.safetyNotes,
      favorite: form.favorite,
      nutrition: hasNutrition
        ? {
            kcal: num(form.kcal),
            protein: num(form.protein),
            carbs: num(form.carbs),
            fat: num(form.fat),
            fiber: num(form.fiber),
          }
        : null,
      nutritionSource: hasNutrition ? form.nutritionSource : null,
      ingredients: ingredients
        .filter((i) => i.name.trim())
        .map((i) => ({
          name: i.name,
          quantity: i.quantity.trim() || null,
          unit: i.unit || null,
          note: i.note,
          estimatedCost: i.estimatedCost.trim() || null,
        })),
      steps: steps
        .filter((s) => s.text.trim())
        .map((s) => ({
          text: s.text,
          timerMinutes: s.timerMinutes.trim() ? Number(s.timerMinutes) : null,
        })),
    });
    if (!parsed) return;
    setSaving(true);
    try {
      if (recipe) await recipesApi.update(recipe.id, parsed);
      else await recipesApi.create(parsed);
      toast.success(recipe ? 'Recipe saved' : 'Recipe added');
      onSaved();
      onClose();
    } catch (err) {
      if (!fromServer(err)) setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const listError = (prefix: string) =>
    Object.entries(errors).find(([k]) => k === prefix || k.startsWith(`${prefix}.`))?.[1];

  return (
    <DialogContent title={recipe ? 'Edit recipe' : 'New recipe'} size="lg">
      <form noValidate onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
        <DialogBody className="flex flex-col gap-5">
          {error && (
            <Alert variant="destructive">
              <TriangleAlert aria-hidden />
              <span>{error}</span>
            </Alert>
          )}
          <Field
            id="recipe-name"
            label="Name"
            placeholder="Chicken adobo"
            value={form.name}
            onChange={(e) => set('name', e.target.value)}
            error={errors.name}
            autoFocus
          />
          <div className="flex flex-col gap-2">
            <Label htmlFor="recipe-description">Description</Label>
            <Textarea
              id="recipe-description"
              value={form.description}
              onChange={(e) => set('description', e.target.value)}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="flex flex-col gap-2">
              <Label htmlFor="recipe-category">Category</Label>
              <Select
                id="recipe-category"
                value={form.category}
                onChange={(e) => set('category', e.target.value as typeof form.category)}
              >
                {RECIPE_CATEGORIES.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="recipe-difficulty">Difficulty</Label>
              <Select
                id="recipe-difficulty"
                value={form.difficulty}
                onChange={(e) => set('difficulty', e.target.value as RecipeDifficulty)}
              >
                {RECIPE_DIFFICULTIES.map((d) => (
                  <option key={d} value={d}>
                    {DIFFICULTY_LABELS[d]}
                  </option>
                ))}
              </Select>
            </div>
            <Field
              id="recipe-servings"
              label="Servings"
              type="number"
              min={1}
              max={50}
              value={form.servings}
              onChange={(e) => set('servings', e.target.value)}
              error={errors.servings}
            />
            <Field
              id="recipe-prep"
              label="Prep (minutes)"
              type="number"
              min={0}
              value={form.prepMinutes}
              onChange={(e) => set('prepMinutes', e.target.value)}
              error={errors.prepMinutes}
            />
            <Field
              id="recipe-cook"
              label="Cook (minutes)"
              type="number"
              min={0}
              value={form.cookMinutes}
              onChange={(e) => set('cookMinutes', e.target.value)}
              error={errors.cookMinutes}
            />
            <Field
              id="recipe-temperature"
              label="Temperature"
              placeholder="Medium heat"
              value={form.temperature}
              onChange={(e) => set('temperature', e.target.value)}
              hint="Optional"
            />
          </div>
          <Field
            id="recipe-equipment"
            label="Equipment"
            placeholder="Pot with lid, knife"
            value={form.equipment}
            onChange={(e) => set('equipment', e.target.value)}
            hint="Separate with commas"
          />

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">Ingredients</legend>
            {ingredients.map((ing, i) => (
              <div
                key={i}
                className="grid grid-cols-[1fr_5rem_6.5rem_auto] gap-2 sm:grid-cols-[1fr_5rem_6.5rem_8rem_6rem_auto]"
              >
                <Input
                  aria-label={`Ingredient ${i + 1}`}
                  placeholder="Garlic"
                  value={ing.name}
                  onChange={(e) =>
                    setIngredients((all) =>
                      all.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)),
                    )
                  }
                />
                <Input
                  aria-label={`Quantity ${i + 1}`}
                  inputMode="decimal"
                  placeholder="Qty"
                  value={ing.quantity}
                  onChange={(e) =>
                    setIngredients((all) =>
                      all.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)),
                    )
                  }
                />
                <Select
                  aria-label={`Unit ${i + 1}`}
                  value={ing.unit}
                  onChange={(e) =>
                    setIngredients((all) =>
                      all.map((x, j) => (j === i ? { ...x, unit: e.target.value } : x)),
                    )
                  }
                >
                  <option value="">No unit</option>
                  {UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </Select>
                <Input
                  aria-label={`Note ${i + 1}`}
                  placeholder="Chopped"
                  className="hidden sm:block"
                  value={ing.note}
                  onChange={(e) =>
                    setIngredients((all) =>
                      all.map((x, j) => (j === i ? { ...x, note: e.target.value } : x)),
                    )
                  }
                />
                <Input
                  aria-label={`Estimated cost ${i + 1}`}
                  inputMode="decimal"
                  placeholder="₱"
                  className="hidden sm:block"
                  value={ing.estimatedCost}
                  onChange={(e) =>
                    setIngredients((all) =>
                      all.map((x, j) => (j === i ? { ...x, estimatedCost: e.target.value } : x)),
                    )
                  }
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove ingredient ${i + 1}`}
                  onClick={() => setIngredients((all) => all.filter((_, j) => j !== i))}
                >
                  <X aria-hidden />
                </Button>
              </div>
            ))}
            {listError('ingredients') && (
              <p className="text-sm text-destructive">{listError('ingredients')}</p>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="self-start"
              onClick={() => setIngredients((all) => [...all, blankIngredient()])}
            >
              <Plus aria-hidden />
              Add ingredient
            </Button>
            <p className="text-xs text-muted-foreground">
              Leave the quantity empty for "to taste". Costs are your estimates for the whole
              recipe.
            </p>
          </fieldset>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">Steps</legend>
            {steps.map((st, i) => (
              <div key={i} className="grid grid-cols-[1fr_6rem_auto] items-start gap-2">
                <Textarea
                  aria-label={`Step ${i + 1}`}
                  rows={2}
                  value={st.text}
                  onChange={(e) =>
                    setSteps((all) =>
                      all.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)),
                    )
                  }
                />
                <Input
                  aria-label={`Timer for step ${i + 1} (minutes)`}
                  type="number"
                  min={1}
                  placeholder="Timer"
                  value={st.timerMinutes}
                  onChange={(e) =>
                    setSteps((all) =>
                      all.map((x, j) => (j === i ? { ...x, timerMinutes: e.target.value } : x)),
                    )
                  }
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove step ${i + 1}`}
                  onClick={() => setSteps((all) => all.filter((_, j) => j !== i))}
                >
                  <X aria-hidden />
                </Button>
              </div>
            ))}
            {listError('steps') && <p className="text-sm text-destructive">{listError('steps')}</p>}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="self-start"
              onClick={() => setSteps((all) => [...all, { text: '', timerMinutes: '' }])}
            >
              <Plus aria-hidden />
              Add step
            </Button>
          </fieldset>

          <div className="flex flex-col gap-2">
            <Label htmlFor="recipe-safety">Food safety</Label>
            <Textarea
              id="recipe-safety"
              placeholder="Cook pork until no pink remains."
              value={form.safetyNotes}
              onChange={(e) => set('safetyNotes', e.target.value)}
            />
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">Nutrition per serving (optional)</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {(['kcal', 'protein', 'carbs', 'fat', 'fiber'] as const).map((k) => (
                <Field
                  key={k}
                  id={`recipe-${k}`}
                  label={
                    k === 'kcal' ? 'Calories (kcal)' : `${k[0]!.toUpperCase()}${k.slice(1)} (g)`
                  }
                  inputMode="decimal"
                  value={form[k]}
                  onChange={(e) => set(k, e.target.value)}
                  error={errors[`nutrition.${k}`]}
                />
              ))}
            </div>
            {hasNutrition && (
              <div className="flex items-center gap-2">
                <Label htmlFor="recipe-source">Source</Label>
                <Select
                  id="recipe-source"
                  value={form.nutritionSource}
                  onChange={(e) => set('nutritionSource', e.target.value as 'LABEL' | 'ESTIMATE')}
                  className="w-44"
                >
                  <option value="ESTIMATE">My estimate</option>
                  <option value="LABEL">From a label</option>
                </Select>
              </div>
            )}
          </fieldset>
          <label className="flex items-center gap-3 text-sm">
            <Switch checked={form.favorite} onCheckedChange={(v) => set('favorite', v)} />
            Favorite
          </label>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving && <Spinner label="Saving" />}
            {recipe ? 'Save recipe' : 'Add recipe'}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
