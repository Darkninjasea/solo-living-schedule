/**
 * Answers the web client's /api/v1 requests inside the page (Claude edition). Same paths,
 * same validation, same response bodies and error codes as the Express server, so the
 * screens don't know the difference.
 */
import {
  activityStatusSchema,
  aiSettingsSchema,
  assistantChatSchema,
  automationKindSchema,
  automationRulePatchSchema,
  cookingIdeasRequestSchema,
  photoAnalyzeSchema,
  photoConfirmSchema,
  quickQuestionSchema,
  reportQuerySchema,
  reportSummaryRequestSchema,
  HEALTH_RECORD_SCHEMAS,
  healthCheckSchema,
  healthConsentSchema,
  healthKindParamSchema,
  healthProfileSchema,
  healthReportQuerySchema,
  healthSummaryQuerySchema,
  sleepGoalSchema,
  sleepImportSchema,
  sleepLogInputSchema,
  sleepLogListQuerySchema,
  sleepLogPatchSchema,
  sleepReminderInputSchema,
  sleepReminderPatchSchema,
  billInputSchema,
  billListQuerySchema,
  billPatchSchema,
  billPaySchema,
  billPaymentParamsSchema,
  budgetInputSchema,
  monthQuerySchema,
  savingsEntryInputSchema,
  savingsGoalInputSchema,
  savingsGoalListQuerySchema,
  savingsGoalPatchSchema,
  transactionExportQuerySchema,
  transactionInputSchema,
  transactionListQuerySchema,
  transactionPatchSchema,
  idParamSchema,
  recipeInputSchema,
  recipeListQuerySchema,
  recipePatchSchema,
  foodInputSchema,
  goalEntryInputSchema,
  goalInputSchema,
  goalPatchSchema,
  habitCalendarQuerySchema,
  habitCheckinSchema,
  habitInputSchema,
  habitPatchSchema,
  choreAgendaQuerySchema,
  choreCompleteSchema,
  choreDateParamsSchema,
  choreInputSchema,
  chorePatchSchema,
  completeListSchema,
  inventoryAdjustSchema,
  inventoryItemInputSchema,
  inventoryItemPatchSchema,
  inventoryListQuerySchema,
  listFromPlanSchema,
  searchQuerySchema,
  shoppingItemInputSchema,
  shoppingItemPatchSchema,
  shoppingListInputSchema,
  shoppingListPatchSchema,
  useRecipeSchema,
  mealEatenSchema,
  mealPlanInputSchema,
  mealPlanPatchSchema,
  mealPlanRangeQuerySchema,
  foodListQuerySchema,
  foodLogInputSchema,
  foodPatchSchema,
  nutritionDayQuerySchema,
  nutritionTargetsSchema,
  waterLogInputSchema,
  moveOccurrenceSchema,
  notificationListQuerySchema,
  occurrenceParamsSchema,
  occurrenceRangeSchema,
  scheduleIdParamsSchema,
  scheduleInputSchema,
  schedulePatchSchema,
  stepCompletionParamsSchema,
  taskInputSchema,
  taskListQuerySchema,
  taskPatchSchema,
  updateDashboardLayoutSchema,
  updatePreferencesSchema,
  updateProfileSchema,
} from '@sls/validation';
import { ApiError } from '../services/api-error';
import { StorageError } from './backend';
import { getRuntime } from './runtime';
import { BILL_CATEGORIES, EXPENSE_CATEGORIES, INCOME_CATEGORIES } from '@sls/shared';
import { PAYMENT_METHODS } from './finance';
import { CATEGORIES, parseWith } from './services';
import { ON_DEVICE } from './edition';
import { searchLocal } from './search';

const slugs = (list: ReadonlyArray<{ slug: string; name: string }>) =>
  list.map(({ slug, name }) => ({ slug, name }));

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

interface Request {
  method: Method;
  segments: string[];
  query: Record<string, string>;
  body: unknown;
}

const notAvailable = () =>
  new ApiError(
    404,
    'NOT_FOUND',
    ON_DEVICE
      ? "This isn't part of this version of the app."
      : "This isn't part of the Claude version of the app.",
  );

async function route(req: Request): Promise<unknown> {
  const rt = getRuntime();
  const { method, segments: s, query, body } = req;
  const [root, a, b, c, d, e] = s;
  const is = (m: Method, length: number) => method === m && s.length === length;

  switch (root) {
    case 'auth':
      if (is('GET', 2) && a === 'setup-status')
        return {
          setupRequired: false,
          setupTokenRequired: false,
          registration: 'invite-only',
          emailDelivery: false,
        };
      if (is('GET', 2) && a === 'me') return rt.settings.me(rt.startedAt);
      if (is('GET', 2) && a === 'csrf') return { csrfToken: '' };
      if (is('POST', 2) && a === 'logout') return { csrfToken: '' };
      throw notAvailable();

    case 'settings':
      if (is('GET', 1)) return rt.settings.get();
      if (is('PATCH', 2) && a === 'profile')
        return rt.settings.updateProfile(parseWith(updateProfileSchema, body));
      if (is('PATCH', 2) && a === 'preferences')
        return rt.settings.updatePreferences(parseWith(updatePreferencesSchema, body));
      if (a === 'dashboard-layout' && s.length === 2) {
        if (method === 'PUT') {
          const { layout } = parseWith(updateDashboardLayoutSchema, body);
          return { layout: await rt.settings.saveLayout(layout) };
        }
        if (method === 'DELETE') return { layout: await rt.settings.resetLayout() };
      }
      throw notAvailable();

    case 'task-categories':
      if (is('GET', 1)) return { items: CATEGORIES };
      throw notAvailable();

    // V2 Together: this edition is one person's, so there is never a partner to show.
    case 'together': {
      if (!is('GET', 1)) throw notAvailable();
      const me = (await rt.settings.me(rt.startedAt)) as {
        user: { id: string; displayName: string };
      };
      return {
        connected: false,
        myRole: null,
        roleLabel: null,
        since: null,
        me: { id: me.user.id, displayName: me.user.displayName, username: null, avatarUrl: null },
        partner: null,
        waitingForPartner: false,
        today: { mine: 0, theirs: 0, together: 0, chores: 0 },
        openTasks: { mine: 0, theirs: 0, together: 0 },
        freeTogether: [],
      };
    }

    case 'dashboard':
      if (is('GET', 1)) return rt.dashboard.getWithSuggestions();
      throw notAvailable();

    case 'schedules': {
      if (is('GET', 1)) {
        const { start, end } = parseWith(occurrenceRangeSchema, query);
        return rt.schedules.listOccurrences(start, end);
      }
      if (is('POST', 1)) return rt.schedules.create(parseWith(scheduleInputSchema, body));
      if (s.length === 2) {
        const { id } = parseWith(scheduleIdParamsSchema, { id: a });
        if (method === 'GET') return { schedule: rt.schedules.get(id) };
        if (method === 'PATCH')
          return rt.schedules.update(id, parseWith(schedulePatchSchema, body));
        if (method === 'DELETE') return rt.schedules.remove(id);
      }
      if (s.length === 4 && b === 'occurrences') {
        const { id, originalStart } = parseWith(occurrenceParamsSchema, {
          id: a,
          originalStart: c,
        });
        if (method === 'PUT')
          return rt.schedules.moveOccurrence(
            id,
            originalStart,
            parseWith(moveOccurrenceSchema, body),
          );
        if (method === 'DELETE') return rt.schedules.cancelOccurrence(id, originalStart);
      }
      if (method === 'PUT' && s.length === 5 && b === 'occurrences' && d === 'status') {
        const { id, originalStart } = parseWith(occurrenceParamsSchema, {
          id: a,
          originalStart: c,
        });
        const { status } = parseWith(activityStatusSchema, body);
        return { schedule: await rt.schedules.setOccurrenceStatus(id, originalStart, status) };
      }
      if (s.length === 6 && b === 'steps' && d === 'completions') {
        const p = parseWith(stepCompletionParamsSchema, { id: a, stepId: c, date: e });
        if (method === 'PUT') return rt.schedules.setStepCompletion(p.id, p.stepId, p.date, true);
        if (method === 'DELETE')
          return rt.schedules.setStepCompletion(p.id, p.stepId, p.date, false);
      }
      throw notAvailable();
    }

    case 'tasks': {
      if (is('GET', 1)) return rt.tasks.list(parseWith(taskListQuerySchema, query));
      if (is('POST', 1)) return { task: await rt.tasks.create(parseWith(taskInputSchema, body)) };
      if (s.length >= 2) {
        const { id } = parseWith(idParamSchema, { id: a });
        if (is('GET', 2)) return { task: rt.tasks.get(id) };
        if (is('PATCH', 2))
          return { task: await rt.tasks.update(id, parseWith(taskPatchSchema, body)) };
        if (is('DELETE', 2)) return rt.tasks.remove(id);
        if (is('POST', 3) && b === 'complete')
          return { task: await rt.tasks.setCompleted(id, true), next: null };
        if (is('POST', 3) && b === 'reopen')
          return { task: await rt.tasks.setCompleted(id, false), next: null };
      }
      throw notAvailable();
    }

    // The same search as the server's, over this device's records (one person: no permissions).
    case 'search': {
      if (!is('GET', 1)) throw notAvailable();
      const { q } = parseWith(searchQuerySchema, query);
      return searchLocal(q, (segments, params = {}) =>
        route({ method: 'GET', segments, query: params, body: undefined }),
      );
    }

    case 'notifications': {
      if (is('GET', 1)) return rt.notifications.list(parseWith(notificationListQuerySchema, query));
      if (is('GET', 2) && a === 'unread-count') return { count: rt.notifications.unreadCount() };
      if (is('POST', 2) && a === 'read-all')
        return { updated: await rt.notifications.markAllRead() };
      if (is('PATCH', 3) && b === 'read') {
        const { id } = parseWith(idParamSchema, { id: a });
        return { notification: await rt.notifications.markRead(id) };
      }
      throw notAvailable();
    }

    case 'finance': {
      const fin = rt.finance;
      if (is('GET', 2) && a === 'options') {
        return {
          expenseCategories: slugs(EXPENSE_CATEGORIES),
          incomeCategories: slugs(INCOME_CATEGORIES),
          billCategories: slugs(BILL_CATEGORIES),
          paymentMethods: PAYMENT_METHODS,
        };
      }
      if (is('GET', 2) && a === 'summary') {
        const { month } = parseWith(monthQuerySchema, query);
        return fin.transactions.summary(month ?? fin.budgets.currentMonth());
      }
      if (a !== 'transactions') throw notAvailable();
      if (is('GET', 2)) return fin.transactions.list(parseWith(transactionListQuerySchema, query));
      if (is('POST', 2))
        return {
          transaction: await fin.transactions.create(parseWith(transactionInputSchema, body)),
        };
      if (is('GET', 3) && b === 'export') {
        const { from, to } = parseWith(transactionExportQuerySchema, query);
        return fin.transactions.exportCsv(from, to);
      }
      if (s.length === 3) {
        const { id } = parseWith(idParamSchema, { id: b });
        if (method === 'GET') return { transaction: fin.transactions.get(id) };
        if (method === 'PATCH')
          return {
            transaction: await fin.transactions.update(id, parseWith(transactionPatchSchema, body)),
          };
        if (method === 'DELETE') return fin.transactions.remove(id);
      }
      throw notAvailable();
    }

    case 'budgets': {
      if (is('GET', 1)) {
        const { month } = parseWith(monthQuerySchema, query);
        return rt.finance.budgets.get(month ?? rt.finance.budgets.currentMonth());
      }
      if (is('POST', 1)) return rt.finance.budgets.save(parseWith(budgetInputSchema, body));
      throw notAvailable();
    }

    case 'bills': {
      const bills = rt.finance.bills;
      if (is('GET', 1)) return { items: bills.list(parseWith(billListQuerySchema, query).status) };
      if (is('POST', 1)) return { bill: await bills.create(parseWith(billInputSchema, body)) };
      if (s.length >= 2) {
        if (is('DELETE', 4) && b === 'payments') {
          const p = parseWith(billPaymentParamsSchema, { id: a, paymentId: c });
          return bills.undoPayment(p.id, p.paymentId);
        }
        const { id } = parseWith(idParamSchema, { id: a });
        if (is('GET', 2)) return bills.detail(id);
        if (is('PATCH', 2))
          return { bill: await bills.update(id, parseWith(billPatchSchema, body)) };
        if (is('DELETE', 2)) return bills.remove(id);
        if (is('POST', 3) && b === 'pay')
          return bills.pay(id, parseWith(billPaySchema, body ?? {}));
      }
      throw notAvailable();
    }

    case 'savings': {
      const savings = rt.finance.savings;
      if (a === 'goals') {
        if (is('GET', 2))
          return savings.list(parseWith(savingsGoalListQuerySchema, query).archived);
        if (is('POST', 2))
          return { goal: await savings.create(parseWith(savingsGoalInputSchema, body)) };
        if (s.length === 3) {
          const { id } = parseWith(idParamSchema, { id: b });
          if (method === 'GET') return savings.detail(id);
          if (method === 'PATCH')
            return { goal: await savings.update(id, parseWith(savingsGoalPatchSchema, body)) };
          if (method === 'DELETE') return savings.remove(id);
        }
      }
      if (is('POST', 2) && a === 'entries')
        return savings.addEntry(parseWith(savingsEntryInputSchema, body));
      throw notAvailable();
    }

    case 'recipes': {
      if (is('GET', 1)) return { items: rt.recipes.list(parseWith(recipeListQuerySchema, query)) };
      if (is('POST', 1))
        return { recipe: await rt.recipes.create(parseWith(recipeInputSchema, body)) };
      if (s.length === 2) {
        const { id } = parseWith(idParamSchema, { id: a });
        if (method === 'GET') return { recipe: rt.recipes.get(id) };
        if (method === 'PATCH')
          return { recipe: await rt.recipes.update(id, parseWith(recipePatchSchema, body)) };
        if (method === 'DELETE') return rt.recipes.remove(id);
      }
      throw notAvailable();
    }

    case 'habits': {
      const hb = rt.habits;
      if (is('GET', 1)) return { items: hb.habits() };
      if (is('POST', 1)) return { habit: await hb.createHabit(parseWith(habitInputSchema, body)) };
      if (s.length >= 2) {
        const { id } = parseWith(idParamSchema, { id: a });
        if (is('PATCH', 2))
          return { habit: await hb.updateHabit(id, parseWith(habitPatchSchema, body)) };
        if (is('DELETE', 2)) return hb.removeHabit(id);
        if (is('PUT', 3) && b === 'checkin')
          return { habit: await hb.checkin(id, parseWith(habitCheckinSchema, body)) };
        if (is('GET', 3) && b === 'calendar')
          return hb.calendar(id, parseWith(habitCalendarQuerySchema, query).month);
      }
      throw notAvailable();
    }

    case 'goals': {
      const hb = rt.habits;
      if (is('GET', 1)) return { items: hb.goals() };
      if (is('POST', 1)) return { goal: await hb.createGoal(parseWith(goalInputSchema, body)) };
      if (is('DELETE', 3) && a === 'entries')
        return hb.removeEntry(parseWith(idParamSchema, { id: b }).id);
      if (s.length >= 2) {
        const { id } = parseWith(idParamSchema, { id: a });
        if (is('GET', 2)) return hb.goal(id);
        if (is('PATCH', 2))
          return { goal: await hb.updateGoal(id, parseWith(goalPatchSchema, body)) };
        if (is('DELETE', 2)) return hb.removeGoal(id);
        if (is('POST', 3) && b === 'entries')
          return hb.addEntry(id, parseWith(goalEntryInputSchema, body));
      }
      throw notAvailable();
    }

    case 'ai': {
      const ai = rt.intelligence;
      if (is('GET', 2) && a === 'status') return { status: await ai.status() };
      if (is('PUT', 2) && a === 'settings')
        return { status: await ai.setEnabled(parseWith(aiSettingsSchema, body).enabled) };
      if (is('POST', 2) && a === 'chat') return ai.chat(parseWith(assistantChatSchema, body));
      if (a === 'conversations') {
        if (is('GET', 2)) return { items: ai.conversations() };
        const { id } = parseWith(idParamSchema, { id: b });
        if (is('GET', 3)) return ai.conversation(id);
        if (is('DELETE', 3)) return ai.removeConversation(id);
      }
      if (method === 'POST' && s.length === 6 && a === 'messages' && c === 'actions') {
        const messageId = parseWith(idParamSchema, { id: b }).id;
        const actionId = parseWith(idParamSchema, { id: d }).id;
        if (e === 'confirm') return { message: await ai.confirm(messageId, actionId) };
        if (e === 'dismiss') return { message: await ai.dismiss(messageId, actionId) };
      }
      if (is('GET', 3) && a === 'quick')
        return { answer: await ai.quick(parseWith(quickQuestionSchema, b) as never) };
      throw notAvailable();
    }

    case 'reports': {
      const ai = rt.intelligence;
      if (is('GET', 1)) {
        const q = parseWith(reportQuerySchema, query);
        return { report: await ai.report(q.kind, q.date) };
      }
      if (is('GET', 2) && (a === 'daily' || a === 'weekly' || a === 'monthly')) {
        const q = parseWith(reportQuerySchema, { ...query, kind: a });
        return { report: await ai.report(a, q.date) };
      }
      if (is('GET', 2) && a === 'history') return { items: ai.history() };
      if (is('GET', 2) && a === 'recommendations') return { items: await ai.recommendations() };
      if (is('POST', 2) && a === 'summary') {
        const { kind, date } = parseWith(reportSummaryRequestSchema, body);
        return ai.summarize(kind, date);
      }
      throw notAvailable();
    }

    case 'automations': {
      const ai = rt.intelligence;
      if (is('GET', 1)) return ai.automations();
      const kind = parseWith(automationKindSchema, a);
      if (is('PATCH', 2)) return ai.updateRule(kind, parseWith(automationRulePatchSchema, body));
      if (is('POST', 3) && b === 'run') return { log: await ai.runNow(kind) };
      throw notAvailable();
    }

    case 'cooking': {
      const ai = rt.intelligence;
      if (is('GET', 2) && a === 'matches') return { items: ai.matches() };
      if (is('POST', 2) && a === 'ideas')
        return ai.ideas(parseWith(cookingIdeasRequestSchema, body));
      throw notAvailable();
    }

    case 'health': {
      const hl = rt.health;
      if (a === 'profile') {
        if (is('GET', 2)) return { profile: hl.profile() };
        if (is('PATCH', 2))
          return { profile: await hl.setProfile(parseWith(healthProfileSchema, body)) };
      }
      if (a === 'consents') {
        if (is('GET', 2)) return { consent: hl.consent() };
        if (is('POST', 2))
          return { consent: await hl.setConsent(parseWith(healthConsentSchema, body)) };
      }
      if (a === 'ai') {
        if (is('GET', 3) && b === 'status') return hl.aiStatus();
        if (is('POST', 3) && b === 'check')
          return { result: await hl.check(parseWith(healthCheckSchema, body)) };
        if (b === 'history') {
          if (is('GET', 3)) return { items: hl.conversations() };
          const { id } = parseWith(idParamSchema, { id: c });
          if (is('GET', 4)) return hl.conversation(id);
          if (is('DELETE', 4)) return hl.removeConversation(id);
        }
        throw notAvailable();
      }
      if (is('GET', 2) && a === 'reports')
        return hl.report(parseWith(healthReportQuerySchema, query));
      if (is('GET', 2) && a === 'summary')
        return { summary: hl.summary(parseWith(healthSummaryQuerySchema, query)) };
      if (is('DELETE', 3) && a === 'records')
        return hl.removeRecord(parseWith(idParamSchema, { id: b }).id);
      if (is('DELETE', 2) && a === 'data') return hl.removeEverything();
      const { kind } = parseWith(healthKindParamSchema, { kind: a });
      if (is('GET', 2)) return { items: hl.list(kind) };
      if (is('POST', 2)) {
        const input = parseWith(HEALTH_RECORD_SCHEMAS[kind], body);
        return { record: await hl.create(kind, input as never) };
      }
      if (is('PATCH', 3)) {
        const { id } = parseWith(idParamSchema, { id: b });
        const input = parseWith(HEALTH_RECORD_SCHEMAS[kind], body);
        return { record: await hl.update(kind, id, input as never) };
      }
      throw notAvailable();
    }

    case 'sleep': {
      const sl = rt.sleep;
      if (a === 'logs') {
        if (is('GET', 2)) return { items: sl.list(parseWith(sleepLogListQuerySchema, query)) };
        if (is('POST', 2)) return { log: await sl.create(parseWith(sleepLogInputSchema, body)) };
        if (s.length === 3) {
          const { id } = parseWith(idParamSchema, { id: b });
          if (is('PATCH', 3))
            return { log: await sl.update(id, parseWith(sleepLogPatchSchema, body)) };
          if (is('DELETE', 3)) return sl.remove(id);
        }
      }
      if (a === 'goals') {
        if (is('GET', 2)) return { goal: sl.goal() };
        if (is('PATCH', 2)) return { goal: await sl.setGoal(parseWith(sleepGoalSchema, body)) };
      }
      if (is('GET', 2) && a === 'analytics') return sl.analytics();
      if (a === 'reminders') {
        if (is('GET', 2)) return { items: sl.reminders() };
        if (is('POST', 2))
          return { reminder: await sl.createReminder(parseWith(sleepReminderInputSchema, body)) };
        if (s.length === 3) {
          const { id } = parseWith(idParamSchema, { id: b });
          if (is('PATCH', 3))
            return {
              reminder: await sl.updateReminder(id, parseWith(sleepReminderPatchSchema, body)),
            };
          if (is('DELETE', 3)) return sl.removeReminder(id);
        }
      }
      if (a === 'imports') {
        if (is('GET', 2)) return { items: sl.imports() };
        if (is('POST', 2)) return sl.importCsv(parseWith(sleepImportSchema, body));
        if (is('DELETE', 3)) return sl.removeImport(parseWith(idParamSchema, { id: b }).id);
      }
      throw notAvailable();
    }

    case 'household': {
      const hh = rt.household;
      if (is('GET', 2) && a === 'agenda')
        return hh.agenda(parseWith(choreAgendaQuerySchema, query));
      if (a === 'chores') {
        if (is('GET', 2)) return { items: hh.list() };
        if (is('POST', 2)) return { chore: await hh.create(parseWith(choreInputSchema, body)) };
        if (s.length >= 3) {
          const { id } = parseWith(idParamSchema, { id: b });
          if (is('PATCH', 3))
            return { chore: await hh.update(id, parseWith(chorePatchSchema, body)) };
          if (is('DELETE', 3)) return hh.remove(id);
          if (is('POST', 4) && c === 'done')
            return { chore: await hh.complete(id, parseWith(choreCompleteSchema, body)) };
          if (is('DELETE', 5) && c === 'done') {
            const p = parseWith(choreDateParamsSchema, { id, date: d });
            return { chore: await hh.undo(p.id, p.date) };
          }
          if (is('GET', 4) && c === 'history') return { items: hh.history(id) };
        }
      }
      throw notAvailable();
    }

    case 'groceries': {
      const g = rt.groceries;
      if (a === 'lists') {
        if (is('GET', 2)) return { items: g.lists() };
        if (is('POST', 2)) return g.createList(parseWith(shoppingListInputSchema, body));
        if (is('POST', 3) && b === 'from-plan')
          return g.listFromPlan(parseWith(listFromPlanSchema, body));
        if (s.length >= 3) {
          const { id } = parseWith(idParamSchema, { id: b });
          if (is('GET', 3)) return g.detail(id);
          if (is('PATCH', 3)) return g.updateList(id, parseWith(shoppingListPatchSchema, body));
          if (is('DELETE', 3)) return g.removeList(id);
          if (is('POST', 4) && s[3] === 'items')
            return { item: await g.addItem(id, parseWith(shoppingItemInputSchema, body)) };
          if (is('POST', 4) && s[3] === 'complete')
            return g.complete(id, parseWith(completeListSchema, body));
        }
      }
      if (a === 'items' && s.length === 3) {
        const { id } = parseWith(idParamSchema, { id: b });
        if (method === 'PATCH')
          return { item: await g.updateItem(id, parseWith(shoppingItemPatchSchema, body)) };
        if (method === 'DELETE') return g.removeItem(id);
      }
      throw notAvailable();
    }

    case 'inventory': {
      const g = rt.groceries;
      if (is('GET', 1)) return g.inventory(parseWith(inventoryListQuerySchema, query));
      if (is('POST', 1))
        return { item: await g.createStock(parseWith(inventoryItemInputSchema, body)) };
      if (is('POST', 2) && a === 'use-recipe') return g.useRecipe(parseWith(useRecipeSchema, body));
      if (s.length >= 2) {
        const { id } = parseWith(idParamSchema, { id: a });
        if (is('PATCH', 2))
          return { item: await g.updateStock(id, parseWith(inventoryItemPatchSchema, body)) };
        if (is('DELETE', 2)) return g.removeStock(id);
        if (is('POST', 3) && b === 'adjust')
          return { item: await g.adjust(id, parseWith(inventoryAdjustSchema, body)) };
        if (is('GET', 3) && b === 'usage') return { items: g.usage(id) };
      }
      throw notAvailable();
    }

    case 'meal-plans': {
      const plans = rt.mealPlans;
      if (is('GET', 1)) return plans.range(parseWith(mealPlanRangeQuerySchema, query));
      if (is('GET', 2) && a === 'groceries')
        return plans.groceries(parseWith(mealPlanRangeQuerySchema, query));
      if (is('POST', 1)) return { plan: await plans.create(parseWith(mealPlanInputSchema, body)) };
      if (s.length >= 2) {
        const { id } = parseWith(idParamSchema, { id: a });
        if (s.length === 2 && method === 'PATCH')
          return { plan: await plans.update(id, parseWith(mealPlanPatchSchema, body)) };
        if (s.length === 2 && method === 'DELETE') return plans.remove(id);
        if (is('POST', 3) && b === 'eaten')
          return plans.markEaten(id, parseWith(mealEatenSchema, body));
        if (is('POST', 3) && b === 'skip') return { plan: await plans.markSkipped(id) };
        if (is('POST', 3) && b === 'undo') return { plan: await plans.undo(id) };
      }
      throw notAvailable();
    }

    case 'nutrition': {
      const n = rt.nutrition;
      if (a === 'foods') {
        if (is('GET', 2)) return { items: n.listFoods(parseWith(foodListQuerySchema, query).q) };
        if (is('POST', 2)) return { food: await n.createFood(parseWith(foodInputSchema, body)) };
        if (s.length === 3) {
          const { id } = parseWith(idParamSchema, { id: b });
          if (method === 'PATCH')
            return { food: await n.updateFood(id, parseWith(foodPatchSchema, body)) };
          if (method === 'DELETE') return n.removeFood(id);
        }
      }
      if (a === 'targets') {
        if (is('GET', 2)) return { targets: n.getTargets() };
        if (is('PUT', 2))
          return { targets: await n.setTargets(parseWith(nutritionTargetsSchema, body)) };
      }
      if (is('GET', 2) && a === 'day') return n.day(parseWith(nutritionDayQuerySchema, query).date);
      if (is('GET', 2) && a === 'week') {
        const date = parseWith(nutritionDayQuerySchema, query).date ?? n.day().date;
        return n.week(date, rt.settings.weekStartsOn());
      }
      if (is('POST', 2) && a === 'analyze-photo')
        return {
          analysis: await rt.intelligence.analyzePhoto(parseWith(photoAnalyzeSchema, body)),
        };
      if (method === 'POST' && s.length === 4 && a === 'photo-analyses') {
        const { id } = parseWith(idParamSchema, { id: b });
        if (c === 'confirm')
          return rt.intelligence.confirmPhoto(id, parseWith(photoConfirmSchema, body));
        if (c === 'discard') return rt.intelligence.discardPhoto(id);
      }
      if (a === 'logs') {
        if (is('POST', 2)) return { entry: await n.addLog(parseWith(foodLogInputSchema, body)) };
        if (is('DELETE', 3)) return n.removeLog(parseWith(idParamSchema, { id: b }).id);
      }
      if (a === 'water') {
        if (is('POST', 2)) return { water: await n.addWater(parseWith(waterLogInputSchema, body)) };
        if (is('DELETE', 3)) return n.removeWater(parseWith(idParamSchema, { id: b }).id);
      }
      throw notAvailable();
    }

    default:
      throw notAvailable();
  }
}

export async function localApi<T>(
  path: string,
  options: { method?: Method; body?: unknown } = {},
): Promise<T> {
  const url = new URL(path, 'https://local.invalid');
  const segments = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  const query = Object.fromEntries(url.searchParams.entries());
  // Bodies travel as JSON on the server; round-tripping keeps the same shapes (no Dates, no undefined).
  const body = options.body === undefined ? undefined : JSON.parse(JSON.stringify(options.body));

  await getRuntime().store.ready();
  try {
    const result = await route({ method: options.method ?? 'GET', segments, query, body });
    return (result === undefined ? undefined : result) as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error instanceof StorageError) {
      throw new ApiError(503, 'SERVICE_UNAVAILABLE', error.message);
    }
    console.error('[SOLO LIVING SCHEDULE] Unexpected error', error);
    throw new ApiError(500, 'INTERNAL_ERROR', 'Something went wrong. Please try again.');
  }
}
