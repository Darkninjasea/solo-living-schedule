/**
 * The AI Personal Assistant's tools and rules, shared by both editions.
 *
 * The assistant reads the owner's records only through these tools, each of which calls the
 * app's own owner-scoped services and returns a small summary. It cannot change anything: the
 * propose_* tools record a proposal that the owner confirms or dismisses in the app, and there
 * are no tools at all for payments, transactions, deletions or health records. Sleep is only
 * readable when the owner has allowed health data to be used with AI.
 *
 * Without an AI, quickAnswer() gives the same lookups directly, as calculated answers.
 */
import { matchRecipesToStock } from './cooking.js';
import {
  addDays,
  formatLocalTime12,
  isLocalDate,
  todayLocal,
  toLocalTime,
  diffDays,
  weekdayOf,
  type LocalDate,
} from './local-date.js';
import { formatPeso, parseMoney } from './money.js';
import { daySummaryText, optimizeDay } from './optimizer.js';
import { buildRecommendations } from './recommendations.js';
import { buildReport, reportForAi, REPORT_KINDS, type IntelligenceSource } from './reports.js';
import { formatSleepMinutes } from './sleep.js';

export const ASSISTANT_ACTION_TYPES = [
  'create_task',
  'create_event',
  'add_shopping_items',
  'move_event',
  'plan_meals',
] as const;
export type AssistantActionType = (typeof ASSISTANT_ACTION_TYPES)[number];
export type AssistantActionStatus = 'PROPOSED' | 'CONFIRMED' | 'DISMISSED' | 'FAILED';

export interface AssistantActionDTO {
  id: string;
  type: AssistantActionType;
  summary: string;
  payload: Record<string, unknown>;
  status: AssistantActionStatus;
  /** What happened when it was confirmed (or why it failed). */
  result: string | null;
}

export interface AssistantMessageDTO {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  /** The tools used to answer, in plain words ("Tasks", "Budget"). */
  lookedAt: string[];
  actions: AssistantActionDTO[];
  createdAt: string;
}

export interface AssistantConversationDTO {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface AssistantConversationDetail {
  conversation: AssistantConversationDTO;
  messages: AssistantMessageDTO[];
}

export interface AiStatusDTO {
  /** An AI is available to this app (a server provider, or Claude in the Claude edition). */
  available: boolean;
  provider: 'anthropic' | 'claude' | null;
  /** The owner turned AI features on in Settings. */
  enabled: boolean;
  decidedAt: string | null;
  /** Sleep and health data may be included (the separate Health consent). */
  healthAllowed: boolean;
  /** Photo estimates need image support. */
  images: boolean;
}

export interface AssistantTool {
  name: string;
  /** Shown to the owner as what was looked at. */
  label: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute(input: unknown): Promise<unknown>;
}

export interface AssistantToolContext {
  src: IntelligenceSource;
  now: Date;
  includeHealth: boolean;
  /** Validates and records a proposal; throws an Error the AI is shown when it is invalid. */
  propose(type: AssistantActionType, input: unknown): Promise<{ id: string; summary: string }>;
}

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
const str = (description: string, extra: Record<string, unknown> = {}) => ({
  type: 'string',
  description,
  ...extra,
});
const date = (description: string) => str(`${description} (YYYY-MM-DD)`);

const input = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
const dateArg = (value: unknown, fallback: LocalDate) =>
  typeof value === 'string' && isLocalDate(value) ? value : fallback;

export function createAssistantTools(ctx: AssistantToolContext): AssistantTool[] {
  const { src, now } = ctx;
  const tz = src.timeZone;
  const today = todayLocal(now, tz);
  const time = (iso: string) => formatLocalTime12(toLocalTime(new Date(iso), tz));

  const tools: AssistantTool[] = [
    {
      name: 'get_today',
      label: 'Today',
      description:
        "Today's schedule, tasks due and overdue, bills due in the next 3 days, money left to spend today, and habits still open.",
      inputSchema: obj({}),
      async execute() {
        const [occ, tasks, bills, budget, habits] = await Promise.all([
          src.occurrences(today, today),
          src.tasks(),
          src.bills(),
          src.budget(today.slice(0, 7)),
          src.habits(),
        ]);
        return {
          date: today,
          schedule: occ.map((o) => ({
            title: o.title,
            kind: o.kind,
            time: o.allDay ? 'all day' : `${time(o.startAt)}–${time(o.endAt)}`,
            location: o.location,
          })),
          tasksDueToday: tasks
            .filter((t) => !t.completedAt && t.dueDate === today)
            .map((t) => t.title),
          overdueTasks: tasks.filter((t) => !t.completedAt && t.overdue).map((t) => t.title),
          billsDueSoon: bills
            .filter(
              (b) =>
                b.nextDue && b.nextDue.status !== 'paid' && diffDays(today, b.nextDue.date) <= 3,
            )
            .map((b) => ({ name: b.name, due: b.nextDue!.date, amount: b.nextDue!.amount })),
          overdueBills: bills.filter((b) => b.overdue.length).map((b) => b.name),
          leftToSpendToday: budget.configured ? budget.status.leftToday : null,
          habitsOpen: habits.filter((h) => h.today === 'OPEN').map((h) => h.name),
        };
      },
    },
    {
      name: 'get_report',
      label: 'Reports',
      description:
        'The calculated daily, weekly or monthly report: money, bills, savings, meals, food logged, tasks, events and habits (and sleep when allowed).',
      inputSchema: obj(
        {
          kind: str('daily, weekly or monthly', { enum: [...REPORT_KINDS] }),
          date: date('Any date inside the period; defaults to today'),
        },
        ['kind'],
      ),
      async execute(raw) {
        const a = input(raw);
        const kind = REPORT_KINDS.includes(a.kind as never)
          ? (a.kind as (typeof REPORT_KINDS)[number])
          : 'weekly';
        const anchor = dateArg(a.date, today);
        if (anchor > today) return { error: 'That period has not started yet.' };
        const report = await buildReport(src, kind, anchor, now);
        return reportForAi(report, ctx.includeHealth);
      },
    },
    {
      name: 'list_tasks',
      label: 'Tasks',
      description: 'Tasks: open ones (with due dates), overdue ones, or recently completed ones.',
      inputSchema: obj({
        status: str('open, overdue or completed', { enum: ['open', 'overdue', 'completed'] }),
      }),
      async execute(raw) {
        const status = input(raw).status;
        const tasks = await src.tasks();
        const pick =
          status === 'completed'
            ? tasks
                .filter((t) => t.completedAt)
                .sort((a, b) => b.completedAt!.localeCompare(a.completedAt!))
            : tasks.filter((t) => !t.completedAt && (status !== 'overdue' || t.overdue));
        return pick.slice(0, 30).map((t) => ({
          title: t.title,
          priority: t.priority,
          due: t.dueDate ? `${t.dueDate}${t.dueTime ? ` ${t.dueTime}` : ''}` : null,
          overdue: t.overdue,
          category: t.category?.name ?? null,
          completed: t.completedAt,
        }));
      },
    },
    {
      name: 'list_events',
      label: 'Schedule',
      description: 'Events and routines between two dates (at most 31 days).',
      inputSchema: obj({ from: date('First day'), to: date('Last day') }, ['from', 'to']),
      async execute(raw) {
        const a = input(raw);
        const from = dateArg(a.from, today);
        let to = dateArg(a.to, from);
        if (to < from) to = from;
        if (diffDays(from, to) > 30) to = addDays(from, 30);
        const occ = await src.occurrences(from, to);
        return occ.slice(0, 60).map((o) => ({
          title: o.title,
          kind: o.kind,
          date: todayLocal(new Date(o.startAt), tz),
          time: o.allDay ? 'all day' : `${time(o.startAt)}–${time(o.endAt)}`,
          location: o.location,
          category: o.category?.name ?? null,
        }));
      },
    },
    {
      name: 'get_budget',
      label: 'Budget',
      description:
        "A month's budget: what is available, spent and remaining, and each category's limit and spending.",
      inputSchema: obj({ month: str('YYYY-MM; defaults to this month') }),
      async execute(raw) {
        const m = input(raw).month;
        const month = typeof m === 'string' && /^\d{4}-\d{2}$/.test(m) ? m : today.slice(0, 7);
        const b = await src.budget(month);
        return {
          month: b.month,
          configured: b.configured,
          availableLiving: b.status.availableLiving,
          spentLiving: b.status.spentLiving,
          remaining: b.status.remaining,
          percentUsed: b.status.percentUsed,
          dailyAllowance: b.status.dailyAllowance,
          leftToday: b.status.leftToday,
          overspent: b.status.overspent,
          categories: b.lines
            .filter((l) => l.limit !== null || l.spent !== '0.00')
            .map((l) => ({ name: l.name, limit: l.limit, spent: l.spent, percent: l.percent })),
        };
      },
    },
    {
      name: 'list_bills',
      label: 'Bills',
      description: 'Active bills with their next due date, amount and any overdue payments.',
      inputSchema: obj({}),
      async execute() {
        const bills = await src.bills();
        return bills.map((b) => ({
          name: b.name,
          amount: b.amount,
          frequency: b.frequency,
          nextDue: b.nextDue ? { date: b.nextDue.date, status: b.nextDue.status } : null,
          overdue: b.overdue.map((o) => o.date),
        }));
      },
    },
    {
      name: 'list_stock',
      label: 'Pantry and fridge',
      description: 'Food and household stock with quantities, expiry and low-stock flags.',
      inputSchema: obj({
        filter: str('all, expiring or low', { enum: ['all', 'expiring', 'low'] }),
      }),
      async execute(raw) {
        const filter = input(raw).filter;
        const items = await src.inventory();
        return items
          .filter((i) =>
            filter === 'expiring'
              ? i.daysToExpiry !== null && i.daysToExpiry <= 3
              : filter === 'low'
                ? i.lowStock
                : true,
          )
          .slice(0, 60)
          .map((i) => ({
            name: i.name,
            quantity: `${i.quantity}${i.unit ? ` ${i.unit}` : ''}`,
            location: i.location,
            expiresOn: i.expiresOn,
            lowStock: i.lowStock,
          }));
      },
    },
    {
      name: 'search_recipes',
      label: 'Recipes',
      description:
        "The owner's saved recipes, optionally filtered by a word in the name or an ingredient, with how much of each is in stock.",
      inputSchema: obj({ query: str('A word to look for; empty for all') }),
      async execute(raw) {
        const q = String(input(raw).query ?? '')
          .trim()
          .toLowerCase();
        const [recipes, stock] = await Promise.all([src.recipes(), src.inventory()]);
        const found = q
          ? recipes.filter(
              (r) =>
                r.name.toLowerCase().includes(q) ||
                r.ingredients.some((i) => i.name.toLowerCase().includes(q)),
            )
          : recipes;
        return matchRecipesToStock(found, stock)
          .slice(0, 20)
          .map((m) => ({
            name: m.name,
            difficulty: m.difficulty,
            minutes: m.totalMinutes,
            servings: m.servings,
            inStockPercent: m.coverage,
            missing: m.missing,
            estimatedCostPerServing: m.estimatedCostPerServing,
          }));
      },
    },
    {
      name: 'list_shopping_lists',
      label: 'Shopping lists',
      description: 'Open shopping lists with their ids and how many items are left to buy.',
      inputSchema: obj({}),
      async execute() {
        const lists = await src.shoppingLists();
        return lists
          .filter((l) => !l.completedAt)
          .map((l) => ({ id: l.id, name: l.name, items: l.itemCount, bought: l.purchasedCount }));
      },
    },
    {
      name: 'list_habits',
      label: 'Habits',
      description: "Habits with today's state, current streak and this week's progress.",
      inputSchema: obj({}),
      async execute() {
        const habits = await src.habits();
        return habits.map((h) => ({
          name: h.name,
          rule: h.ruleText,
          today: h.today,
          streak: h.streak.current,
          thisWeek: `${h.week.done} of ${h.week.target}`,
        }));
      },
    },
    {
      name: 'get_suggestions',
      label: 'Suggestions',
      description:
        'Rule-based suggestions from the records (bills, budget pace, overdue tasks, food to use up, and so on), each with what it is based on.',
      inputSchema: obj({}),
      async execute() {
        return (await buildRecommendations(src, now))
          .filter((r) => ctx.includeHealth || r.area !== 'sleep')
          .map((r) => ({ title: r.title, basis: r.basis }));
      },
    },
  ];

  if (ctx.includeHealth) {
    tools.push({
      name: 'get_sleep',
      label: 'Sleep',
      description:
        'Sleep logged over the last days (descriptive only): duration, bedtime and wake time per night, and the sleep goal.',
      inputSchema: obj({ days: { type: 'integer', minimum: 1, maximum: 30 } }),
      async execute(raw) {
        const n = Number(input(raw).days) || 7;
        const days = Math.min(30, Math.max(1, Math.round(n)));
        const [logs, goal] = await Promise.all([
          src.sleepLogs(addDays(today, 1 - days), today),
          src.sleepGoal(),
        ]);
        return {
          goal: { bedtime: goal.bedtime, wakeTime: goal.wakeTime, minutes: goal.durationMinutes },
          nights: logs.map((l) => ({
            date: l.date,
            bedtime: l.bedtime,
            wakeTime: l.wakeTime,
            slept: formatSleepMinutes(l.sleepMinutes),
            quality: l.quality,
          })),
        };
      },
    });
  }

  // ── V2 phase 5: schedule optimisation, meal planning, shared life, wellness ──
  if (src.dayPlan) {
    const dayPlan = src.dayPlan.bind(src);
    tools.push({
      name: 'suggest_schedule',
      label: 'Schedule suggestions',
      description:
        'Check one day for overlaps, tasks due without a time and an overfull day, with suggested fixes. To apply a suggested move, call propose_move with its move fields.',
      inputSchema: obj({ date: date('The day to check; today when left out') }),
      async execute(raw) {
        const plan = await dayPlan(dateArg(input(raw).date, today));
        return {
          date: plan.date,
          headline: plan.headline,
          summary: plan.summary,
          suggestions: plan.suggestions.map((x) => ({
            kind: x.kind,
            title: x.title,
            reason: x.reason,
            ...(x.move ? { move: x.move } : {}),
            ...(x.task ? { task: x.task } : {}),
          })),
        };
      },
    });
  }
  if (src.mealSuggestions) {
    const suggest = src.mealSuggestions.bind(src);
    tools.push({
      name: 'suggest_meals',
      label: 'Meal suggestions',
      description:
        'Suggest breakfast, lunch and dinner for a day from the owner’s own recipes, with estimated calories and protein against their targets. To plan them, call propose_meal_plan.',
      inputSchema: obj({
        date: date('The day; tomorrow when left out'),
        people: {
          type: 'integer',
          minimum: 1,
          maximum: 2,
          description: '2 to cook for both partners',
        },
      }),
      async execute(raw) {
        const i = input(raw);
        const r = await suggest(dateArg(i.date, addDays(today, 1)), Number(i.people) === 2 ? 2 : 1);
        return r;
      },
    });
  }
  if (src.sharedSummary) {
    const shared = src.sharedSummary.bind(src);
    tools.push({
      name: 'get_shared',
      label: 'Shared responsibilities',
      description:
        'What the owner shares with their partner: shared expenses balance, chores and whose turn, tasks between them, and shared challenges.',
      inputSchema: obj({}),
      async execute() {
        return (await shared()) ?? { partner: null, note: 'No partner is connected.' };
      },
    });
  }
  if (ctx.includeHealth && src.wellnessWeek) {
    const week = src.wellnessWeek.bind(src);
    tools.push({
      name: 'get_wellness',
      label: 'Wellness',
      description:
        'This week’s exercise, water, sleep and daily check-ins (mood, energy, stress), with general insights. Descriptive only, never a diagnosis.',
      inputSchema: obj({}),
      async execute() {
        const w = await week(today);
        if (!w) return { note: 'No wellness data.' };
        return {
          totals: w.totals,
          goals: w.goals,
          insights: w.insights.map((x) => `${x.title}: ${x.text}`),
        };
      },
    });
  }

  const propose = (type: AssistantActionType) => async (raw: unknown) => {
    try {
      const { id, summary } = await ctx.propose(type, raw);
      return {
        status: 'proposed',
        id,
        summary,
        note: 'Nothing has changed yet. The owner will confirm or dismiss this in the app.',
      };
    } catch (error) {
      return { status: 'invalid', error: error instanceof Error ? error.message : 'Invalid' };
    }
  };

  tools.push(
    {
      name: 'propose_task',
      label: 'Proposed a task',
      description: 'Propose a new task. The owner must confirm it before it is created.',
      inputSchema: obj(
        {
          title: str('Short task title'),
          dueDate: date('Optional due date'),
          dueTime: str('Optional due time, HH:MM 24-hour'),
          priority: str('LOW, MEDIUM, HIGH or URGENT', {
            enum: ['LOW', 'MEDIUM', 'HIGH', 'URGENT'],
          }),
          notes: str('Optional notes'),
        },
        ['title'],
      ),
      execute: propose('create_task'),
    },
    {
      name: 'propose_event',
      label: 'Proposed an event',
      description:
        'Propose a one-time calendar event. The owner must confirm it before it is added.',
      inputSchema: obj(
        {
          title: str('Event title'),
          date: date('Day of the event'),
          startTime: str('Start, HH:MM 24-hour'),
          endTime: str('End, HH:MM 24-hour, after the start'),
          location: str('Optional place'),
          description: str('Optional notes'),
        },
        ['title', 'date', 'startTime', 'endTime'],
      ),
      execute: propose('create_event'),
    },
    {
      name: 'propose_shopping_items',
      label: 'Proposed shopping items',
      description:
        'Propose adding items to an open shopping list (by id from list_shopping_lists), or to a new list. The owner must confirm.',
      inputSchema: obj(
        {
          listId: str('Id of an open list; leave out to make a new list'),
          newListName: str('Name for a new list when no listId is given'),
          items: {
            type: 'array',
            minItems: 1,
            maxItems: 30,
            items: obj(
              {
                name: str('Item name'),
                quantity: str('Optional amount as a number, like "2" or "0.5"'),
                unit: str('Optional unit: g, kg, ml, l, piece, pack, can, bunch…'),
              },
              ['name'],
            ),
          },
        },
        ['items'],
      ),
      execute: propose('add_shopping_items'),
    },
  );
  if (src.dayPlan) {
    tools.push({
      name: 'propose_move',
      label: 'Proposed a move',
      description:
        'Propose moving one schedule occurrence to a new time that day (use the move fields from suggest_schedule). The owner must confirm.',
      inputSchema: obj(
        {
          scheduleId: str('The schedule id'),
          originalStart: { type: 'integer', description: 'The occurrence’s originalStart' },
          title: str('Its title, for the summary'),
          date: date('The day'),
          startTime: str('New start, HH:MM 24-hour'),
          endTime: str('New end, HH:MM 24-hour'),
        },
        ['scheduleId', 'originalStart', 'date', 'startTime', 'endTime'],
      ),
      execute: propose('move_event'),
    });
  }
  if (src.mealSuggestions) {
    tools.push({
      name: 'propose_meal_plan',
      label: 'Proposed meals',
      description:
        'Propose adding meals to the meal plan for one day (recipes by id from suggest_meals, or a short description). The owner must confirm.',
      inputSchema: obj(
        {
          date: date('The day'),
          meals: {
            type: 'array',
            minItems: 1,
            maxItems: 4,
            items: obj(
              {
                meal: str('BREAKFAST, LUNCH, DINNER or SNACK', {
                  enum: ['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK'],
                }),
                recipeId: str('A recipe id'),
                title: str('A short description when there is no recipe'),
                servings: str('Servings, like "1" or "2"'),
              },
              ['meal', 'servings'],
            ),
          },
        },
        ['date', 'meals'],
      ),
      execute: propose('plan_meals'),
    });
  }
  return tools;
}

export function assistantSystemPrompt(opts: {
  now: Date;
  timeZone: string;
  includeHealth: boolean;
}): string {
  const today = todayLocal(opts.now, opts.timeZone);
  const weekday = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][
    weekdayOf(today)
  ];
  return [
    'You are the assistant inside SOLO LIVING SCHEDULE, a personal life-management app for one',
    'person who lives alone in the Philippines.',
    `Today is ${weekday}, ${today}; the time is ${toLocalTime(opts.now, opts.timeZone)} (${opts.timeZone}). Money is in Philippine pesos (₱).`,
    'Use the tools to look at the owner’s actual records before answering anything about them.',
    'Never invent records, amounts, dates or statistics. If a tool returns nothing, say there is',
    'nothing recorded. Quote figures as the tools give them.',
    'You cannot change anything yourself. To create a task, a one-time event or shopping-list',
    'items, move something in the schedule or plan meals, call the matching propose_ tool, then',
    'tell the owner it is waiting for their confirmation below your message. Propose only what',
    'they asked for. For a better day use suggest_schedule; for meal plans use suggest_meals',
    '(estimates are estimates: say so); for what they share with their partner use get_shared.',
    'You cannot make or record payments, add or edit transactions, delete anything, or change',
    'health records. If asked, say so and point them to the right page in the app.',
    opts.includeHealth
      ? 'Sleep data is available through get_sleep. Describe it; never diagnose.'
      : 'Sleep and health data are not available to you: the owner has not allowed AI to use them. Say so if asked.',
    'For health questions give only general information and suggest a health professional; in',
    'an emergency tell them to call 911 now. No financial-product or investment advice.',
    'Answer briefly and practically, in plain text with short lines or simple dashes for lists.',
  ].join(' ');
}

// ── Answers without AI ─────────────────────────────────────────────────────

export const QUICK_QUESTIONS = [
  { id: 'today', label: 'What’s on today?' },
  { id: 'week', label: 'What’s due this week?' },
  { id: 'budget', label: 'How is my budget?' },
  { id: 'cook', label: 'What can I cook with what I have?' },
  { id: 'suggestions', label: 'Any suggestions?' },
  { id: 'better', label: 'How can today go better?' },
] as const;
export type QuickQuestionId = (typeof QUICK_QUESTIONS)[number]['id'];
export const isQuickQuestion = (v: unknown): v is QuickQuestionId =>
  QUICK_QUESTIONS.some((q) => q.id === v);

export interface QuickAnswerDTO {
  id: QuickQuestionId;
  title: string;
  lines: string[];
  link: string;
}

export async function quickAnswer(
  id: QuickQuestionId,
  src: IntelligenceSource,
  now: Date = new Date(),
): Promise<QuickAnswerDTO> {
  const tz = src.timeZone;
  const today = todayLocal(now, tz);
  const time = (iso: string) => formatLocalTime12(toLocalTime(new Date(iso), tz));
  const title = QUICK_QUESTIONS.find((q) => q.id === id)!.label;

  if (id === 'better') {
    const [occ, tasks] = await Promise.all([src.occurrences(today, today), src.tasks()]);
    const plan = optimizeDay({
      date: today,
      occurrences: occ,
      tasks: tasks.filter((t) => !t.completedAt),
      timeZone: tz,
      now,
    });
    return {
      id,
      title,
      lines: [plan.headline, ...plan.suggestions.map((x) => `${x.title}. ${x.reason}`)],
      link: `/schedule?date=${today}&optimize=1`,
    };
  }
  if (id === 'today') {
    const [occ, tasks] = await Promise.all([src.occurrences(today, today), src.tasks()]);
    const summary = daySummaryText({ occurrences: occ, tasks, today, now, timeZone: tz });
    const lines = occ
      .sort((a, b) => a.startAt.localeCompare(b.startAt))
      .map((o) => `${o.allDay ? 'All day' : time(o.startAt)} – ${o.title}`);
    const due = tasks.filter((t) => !t.completedAt && (t.dueDate === today || t.overdue));
    for (const t of due) lines.push(`Task${t.overdue ? ' (overdue)' : ''}: ${t.title}`);
    return {
      id,
      title,
      lines: lines.length ? [summary, ...lines] : ['Nothing scheduled and no tasks due today.'],
      link: '/schedule',
    };
  }
  if (id === 'week') {
    const end = addDays(today, 6);
    const [tasks, bills] = await Promise.all([src.tasks(), src.bills()]);
    const lines = [
      ...tasks
        .filter((t) => !t.completedAt && t.dueDate && t.dueDate <= end)
        .sort((a, b) => a.dueDate!.localeCompare(b.dueDate!))
        .map((t) => `${t.dueDate}${t.overdue ? ' (overdue)' : ''} – ${t.title}`),
      ...bills
        .filter((b) => b.nextDue && b.nextDue.status !== 'paid' && b.nextDue.date <= end)
        .map((b) => `${b.nextDue!.date} – ${b.name}, ${formatPeso(parseMoney(b.nextDue!.amount))}`),
    ];
    return {
      id,
      title,
      lines: lines.length ? lines : ['No tasks or bills due in the next 7 days.'],
      link: '/tasks',
    };
  }
  if (id === 'budget') {
    const b = await src.budget(today.slice(0, 7));
    if (!b.configured)
      return { id, title, lines: ['No budget is set for this month yet.'], link: '/budget' };
    const s = b.status;
    const lines = [
      `${formatPeso(parseMoney(s.spentLiving))} spent of ${formatPeso(parseMoney(s.availableLiving))} available; ${formatPeso(parseMoney(s.remaining))} left${s.percentUsed !== null ? ` (${s.percentUsed}% used)` : ''}.`,
      ...(s.leftToday !== null ? [`Left for today: ${formatPeso(parseMoney(s.leftToday))}.`] : []),
      ...b.lines
        .filter((l) => l.percent !== null && l.percent >= 80)
        .map((l) => `${l.name}: ${l.percent}% of its limit used.`),
    ];
    return { id, title, lines, link: '/budget' };
  }
  if (id === 'cook') {
    const [recipes, stock] = await Promise.all([src.recipes(), src.inventory()]);
    const matches = matchRecipesToStock(recipes, stock)
      .filter((m) => m.coverage >= 50)
      .slice(0, 5);
    const lines = matches.map(
      (m) =>
        `${m.name}: ${m.coverage}% in stock` +
        (m.missing.length ? `, missing ${m.missing.join(', ')}` : '') +
        (m.usesExpiring.length ? ` (uses ${m.usesExpiring.join(', ')} before it expires)` : ''),
    );
    return {
      id,
      title,
      lines: lines.length
        ? lines
        : [
            recipes.length
              ? 'None of your saved recipes is at least half in stock.'
              : 'No recipes saved yet.',
          ],
      link: '/cooking',
    };
  }
  const recs = await buildRecommendations(src, now);
  return {
    id,
    title,
    lines: recs.length
      ? recs.slice(0, 6).map((r) => `${r.title} – ${r.basis}`)
      : ['Nothing needs attention right now.'],
    link: '/reports',
  };
}
