# Phase 4 plan: Independent Living

Working plan for Phase 4, kept in the repository so the build can continue across sessions.
Each part is finished in both editions (server + Claude), tested and documented before the next.

## Order

1. **Recipes and cooking guide** — recipes with ingredients (exact quantity + unit), steps with
   optional timers, equipment, temperature, safety guidance, servings, prep/cook time, difficulty
   (Beginner, Intermediate, Advanced), categories, favorites, search, portion scaling, nutrition
   per serving and estimated cost (both labelled as estimates unless entered from a label). Cook
   mode: one step at a time with running timers, inside the Recipe Library. The AI Cooking Guide
   module (AI suggestions, substitutions, photo analysis) stays in Phase 6, as modules.ts says.
2. **Nutrition tracker** — daily targets (calories, protein, carbs, fat, fiber, water), food log
   entries that store a **snapshot** of the nutrition at log time (editing a food later never
   changes history), raw/cooked/packaged state on every food, water log, consumed vs remaining,
   macro chart, weekly report. Food database = the owner's own foods (from package labels or
   their estimates, source recorded) plus their recipes. No built-in database of numbers: a real
   one needs a licensed source (FNRI Philippine FCT or USDA FoodData Central) and is listed as a
   limitation rather than invented.
3. **Meal planner** — week and month views, slots (breakfast, lunch, dinner, snack), plan a
   recipe or free text with servings, estimated cost and nutrition per day/week, meal history,
   "Mark as eaten" creates a nutrition log only when the owner confirms (a plan is never a
   consumed meal), and grocery-list generation (ingredients for a date range minus inventory).
4. **Groceries and inventory** — shopping lists with quantity, unit, estimated price, actual
   price, purchased status; confirming a purchase can record one Finance expense (groceries)
   — estimates never count as spending; pantry/fridge/freezer/household inventory with
   quantities, expiry dates, low-stock thresholds, usage (cooking a recipe can deduct).
5. **Household** — chores with categories (cleaning, laundry, maintenance, utilities, shopping,
   other), recurring daily / weekly (weekdays) / monthly, completion history, reminders via the
   notifications job, overdue detection.
6. **Habits and goals** — habits with daily or N-per-week targets, rest days, check-ins,
   current/best streaks (rest days don't break a streak), calendar history; goals with target,
   unit, deadline, progress entries and optional linked habits. Wording never presents habit
   completion as proof of health improvement.

Dashboard widgets: `planned-meals`, `nutrition-today`, `household-reminders`, `habit-completion`.

## Shared rules (packages/shared)

- Quantities as decimal strings with up to 3 places ("0.250"), computed in thousandths
  (integers), like money in centavos.
- Nutrition values as integers: kcal ×1, grams ×10 (one decimal place), water in ml.
- Scaling = value × newServings / baseServings, rounded half-up at the stored precision.
- Streaks computed from check-ins and the habit's schedule; today not yet done doesn't break it.

## Status

- [x] 1 Recipes and cooking guide — shared `kitchen.ts` (quantities in thousandths, nutrition
      integers, scaling, macro split); `recipes`, `recipe_ingredients`, `recipe_steps` tables
      (migration `20261215010000_recipes`); `/recipes` API; Recipe Library page with editor,
      scaled view and cook mode (`features/kitchen/recipe-view.tsx`); Claude edition
      (`local/kitchen.ts`, `recipes` collection); tests: `tests/integration/recipes.test.ts`,
      kitchen unit test in `finance.test.ts`, e2e `kitchen.spec.ts` + Claude edition recipe test
      (shared steps in `tests/e2e/recipe-steps.ts`)
- [x] 2 Nutrition — `foods`, `nutrition_targets`, `food_logs` (snapshot: name and totals copied,
      `source_id` without a foreign key) and `water_logs` tables (migration
      `20261215020000_nutrition`); `/nutrition` API (foods, targets, day, week, logs, water);
      Nutrition Tracker page (`pages/NutritionPage.tsx`, charts in
      `features/kitchen/nutrition-ui.tsx`, macro colours checked with the palette validator);
      `nutrition-today` widget (ready once CURRENT_PHASE is 4); Claude edition `foods`,
      `foodlogs` and `waterlogs` (month documents, like transactions) and `nutritiontargets`;
      tests: `tests/integration/nutrition.test.ts`, Claude edition unit tests, e2e in
      `kitchen.spec.ts` and `claude-edition.spec.ts` (shared steps in `nutrition-steps.ts`)
- [x] 3 Meal planner — `meal_plans` table (status PLANNED/EATEN/SKIPPED, recipe link set null
      when the recipe is deleted, unique `food_log_id`; migration `20261215030000_meal_plans`);
      `/meal-plans` API (range ≤ 42 days, create/patch/delete, eaten/skip/undo, groceries);
      "eaten" claims the row with a conditional update so it happens once, and only then makes a
      `MEAL_PLAN` nutrition snapshot; undo removes that entry. Meal Planner page with week and
      month views, history, grocery list (`pages/MealPlannerPage.tsx`); `planned-meals` widget;
      Claude edition `mealplans` (month documents; the entry id comes from the plan id, so two
      devices can't log it twice); tests: `tests/integration/meal-plans.test.ts`, Claude edition
      unit tests, e2e in `kitchen.spec.ts` and `claude-edition.spec.ts` (`meal-steps.ts`)
- [x] 4 Groceries and inventory — `shopping_lists` (+ `completed_at`, unique `transaction_id`
      set null if the expense is deleted), `shopping_items`, `inventory_items`, `inventory_usage`
      tables; notification types `INVENTORY_ALERT`, `CHORE_REMINDER` (migration
      `20261215040000_groceries`); `/groceries` (lists, items, from-plan minus stock, complete)
      and `/inventory` (stock, adjust, usage, use-recipe) APIs. Confirming a purchase claims the
      list once and may record one Groceries expense for the amount paid; estimates never reach
      Finance. Stock never goes below zero; low-stock notice when it first reaches its level;
      expiry notice at 8:00 the day before. Grocery Manager page (`pages/GroceriesPage.tsx`,
      `features/kitchen/shopping-lists.tsx`, `inventory.tsx`); "Make a shopping list" in the
      Meal Planner; Claude edition `local/groceries.ts` (`shoppinglists`, `inventory`
      collections; expense id derived from the list id); tests:
      `tests/integration/groceries.test.ts`, Claude edition unit tests, e2e (`grocery-steps.ts`)
- [x] 5 Household — shared `household.ts` (categories, ONCE/DAILY/WEEKLY/MONTHLY every N,
      weekdays, day of month clamped to short months, due dates, overdue = latest missed due
      date except for daily chores); `chores` and `chore_completions` (unique chore + date;
      migration `20261215050000_household`); `/household` API (chores, agenda, done/undo,
      history); `CHORE_REMINDER` notices at the chore's time; Household page with Today, Coming
      up, All chores and links to household supplies and utility bills; `household-reminders`
      widget; Claude edition `local/household.ts` (`chores`, `chorelog` month documents, id from
      chore + date); tests: `tests/unit/household.test.ts`, `tests/integration/household.test.ts`,
      Claude edition unit test, e2e (`household-steps.ts`)
- [x] 6 Habits and goals — shared `habits.ts` (areas, DAILY with rest weekdays or N per week, day
      states, current and best streaks, week progress, goal periods); `habits`, `habit_checkins`
      (unique habit + date), `goals`, `goal_entries` (migration `20261215060000_habits_goals`);
      `/habits` (check-in, calendar) and `/goals` (entries; a linked habit's done days count 1
      each); Habit Tracker and Goals pages; `habit-completion` widget; Claude edition
      `local/habits.ts` (`habits`, `habitlog`, `goals`, `goallog`); tests:
      `tests/unit/habits.test.ts`, `tests/integration/habits.test.ts`, Claude edition unit test,
      e2e (`habit-steps.ts`)
- [x] Widgets, Claude edition, docs, release — CURRENT_PHASE = 4; all suites green; artifact
      republished; `solo-living-schedule-phase4.zip`
