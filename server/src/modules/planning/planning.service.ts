import {
  MEAL_SLOTS,
  addDays,
  daySummaryText,
  optimizeDay,
  suggestMeals,
  todayLocal,
  type DayOptimization,
  type MealSlot,
  type MealSuggestionsResponse,
  type TaskDTO,
} from '@sls/shared';
import type { AppContext } from '../../context.ts';
import { currentScope } from '../../lib/request-scope.ts';
import type { GroceryService } from '../kitchen/groceries.service.ts';
import type { MealPlanService } from '../kitchen/meal-plans.service.ts';
import type { NutritionService } from '../kitchen/nutrition.service.ts';
import type { RecipeService } from '../kitchen/recipes.service.ts';
import type { ScheduleService } from '../schedules/schedules.service.ts';
import type { TaskService } from '../tasks/tasks.service.ts';

/**
 * V2 phase 5: the schedule optimiser and meal suggestions on the server. Both read through the
 * owner-scoped services, so a partner in the workspace only gets what they may see (schedules
 * and tasks are filtered by the request scope), and both only suggest: the screens apply a
 * suggestion through the normal endpoints, after the person confirms it.
 */
export class PlanningService {
  constructor(
    private readonly ctx: AppContext,
    private readonly schedules: ScheduleService,
    private readonly tasks: TaskService,
    private readonly kitchen: {
      mealPlans: MealPlanService;
      recipes: RecipeService;
      nutrition: NutritionService;
      groceries: GroceryService;
    },
  ) {}

  private get tz() {
    return this.ctx.config.timezone;
  }

  private async openTasks(userId: string): Promise<TaskDTO[]> {
    const items: TaskDTO[] = [];
    for (let page = 1; page <= 5; page++) {
      const r = await this.tasks.list(userId, { status: 'open', page, pageSize: 200 });
      items.push(...r.items);
      if (page >= r.totalPages) break;
    }
    return items;
  }

  async optimize(userId: string, date: string, now = new Date()): Promise<DayOptimization> {
    const [occ, tasks] = await Promise.all([
      this.schedules.listOccurrences(userId, date, addDays(date, 1)),
      this.openTasks(userId),
    ]);
    return optimizeDay({ date, occurrences: occ.occurrences, tasks, timeZone: this.tz, now });
  }

  /** The dashboard's day sentence and the optimiser's headline for today. */
  async today(userId: string, now = new Date()) {
    const today = todayLocal(now, this.tz);
    const [occ, all] = await Promise.all([
      this.schedules.listOccurrences(userId, today, addDays(today, 1)),
      this.tasks.list(userId, { status: 'all', page: 1, pageSize: 200 }),
    ]);
    const open = all.items.filter((t) => !t.completedAt);
    const plan = optimizeDay({
      date: today,
      occurrences: occ.occurrences,
      tasks: open,
      timeZone: this.tz,
      now,
    });
    return {
      text: daySummaryText({
        occurrences: occ.occurrences,
        tasks: all.items,
        today,
        now,
        timeZone: this.tz,
      }),
      headline: plan.headline,
      suggestions: plan.suggestions.filter((s) => s.kind === 'move' || s.kind === 'task-time')
        .length,
      conflicts: plan.summary.conflicts,
    };
  }

  /**
   * Meals for the still-open slots of a day. Targets are the viewer's own; stock is used only
   * when the viewer may see the owner's inventory.
   */
  async suggestMeals(
    ownerId: string,
    date: string,
    opts: { people: number; slots?: MealSlot[]; includeStock: boolean },
  ): Promise<MealSuggestionsResponse> {
    const viewerId = currentScope()?.actorId ?? ownerId;
    const [recipes, plans, recent, targets, stock] = await Promise.all([
      this.kitchen.recipes.list(ownerId, { favorite: undefined }),
      this.kitchen.mealPlans.range(ownerId, { from: date, to: date }),
      this.kitchen.mealPlans.range(ownerId, { from: addDays(date, -6), to: addDays(date, 2) }),
      this.kitchen.nutrition.getTargets(viewerId),
      opts.includeStock
        ? this.kitchen.groceries.inventory(ownerId, {}).then((r) => r.items)
        : Promise.resolve([]),
    ]);
    return suggestMeals({
      date,
      slots: opts.slots ?? MEAL_SLOTS.filter((s) => s !== 'SNACK'),
      recipes,
      stock,
      recent: recent.items.map((p) => ({ date: p.date, recipeId: p.recipeId })),
      alreadyPlanned: plans.items.filter((p) => p.status !== 'SKIPPED').map((p) => p.meal),
      targets: { kcal: targets.kcal, protein: targets.protein },
      people: opts.people,
    });
  }
}
