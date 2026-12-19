/**
 * Phase 6 inputs: reports, automation rules, AI settings, assistant chat and proposals, the
 * cooking guide and photo estimates. AI answers are parsed leniently (the AI may add or
 * mis-shape fields) and then checked against the same schemas as the owner's own input, so
 * nothing an AI says is saved unless it would also be accepted from the owner.
 */
import { z } from 'zod';
import {
  AUTOMATION_KINDS,
  MEAL_SLOTS,
  MEAL_SLOT_LABELS,
  RECIPE_CATEGORY_SLUGS,
  RECIPE_DIFFICULTIES,
  REPORT_KINDS,
  UNITS,
  formatLocalTime12,
  isQuickQuestion,
  type AssistantActionType,
} from '@sls/shared';
import {
  localDateSchema,
  localTimeSchema,
  scheduleInputSchema,
  taskInputSchema,
} from './scheduling.js';
import {
  nutritionSchema,
  quantitySchema,
  recipeInputSchema,
  shoppingItemInputSchema,
  type RecipeInput,
} from './kitchen.js';

export const reportQuerySchema = z.object({
  kind: z.enum(REPORT_KINDS).default('weekly'),
  date: localDateSchema.optional(),
});
export type ReportQuery = z.infer<typeof reportQuerySchema>;

export const reportSummaryRequestSchema = z
  .object({ kind: z.enum(REPORT_KINDS), date: localDateSchema })
  .strict();

export const automationKindSchema = z.enum(AUTOMATION_KINDS, { message: 'Unknown automation' });

export const automationRulePatchSchema = z
  .object({
    enabled: z.boolean().optional(),
    time: localTimeSchema.optional(),
    weekdays: z
      .array(z.number().int().min(0).max(6))
      .min(1, 'Pick at least one day')
      .max(7)
      .refine((d) => new Set(d).size === d.length, 'Each day once')
      .optional(),
  })
  .strict()
  .refine((p) => Object.keys(p).length > 0, 'Nothing to update');
export type AutomationRulePatchInput = z.infer<typeof automationRulePatchSchema>;

export const aiSettingsSchema = z.object({ enabled: z.boolean() }).strict();

// ── Assistant ───────────────────────────────────────────────────────────────

export const assistantChatSchema = z
  .object({
    conversationId: z.uuid().optional(),
    message: z
      .string({ message: 'Type a message' })
      .trim()
      .min(1, 'Type a message')
      .max(2000, 'Keep a message under 2,000 characters'),
  })
  .strict();
export type AssistantChatInput = z.infer<typeof assistantChatSchema>;

export const quickQuestionSchema = z.string().refine(isQuickQuestion, 'Unknown question');

const proposedEventSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(120),
  date: localDateSchema,
  startTime: localTimeSchema,
  endTime: localTimeSchema,
  location: z.string().trim().max(160).nullable().optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  confirmConflicts: z.boolean().optional(),
});

const proposedItemsSchema = z
  .object({
    listId: z.uuid().nullable().optional(),
    newListName: z.string().trim().min(1).max(80).nullable().optional(),
    items: z.array(shoppingItemInputSchema).min(1, 'Add at least one item').max(30),
  })
  .transform((v) => ({
    listId: v.listId ?? null,
    newListName: v.listId ? null : (v.newListName ?? 'From the assistant'),
    items: v.items,
  }));

const clean = (raw: unknown): Record<string, unknown> => {
  if (!raw || typeof raw !== 'object') return {};
  // Drop empty strings and nulls the AI fills in for optional fields.
  return Object.fromEntries(
    Object.entries(raw as Record<string, unknown>).filter(([, v]) => v !== '' && v !== null),
  );
};

const firstIssue = (error: z.ZodError) => {
  const issue = error.issues[0];
  return issue ? `${issue.path.join('.') || 'input'}: ${issue.message}` : 'Invalid input';
};

/**
 * Checks a proposal from the assistant with the owner's own input rules and describes it.
 * Throws an Error with a readable message when it is invalid.
 */
/** V2: moving one occurrence, as the schedule optimiser suggests it. */
export const proposedMoveSchema = z
  .object({
    scheduleId: z.uuid({ message: 'Unknown schedule' }),
    originalStart: z.number().int().positive(),
    title: z.string().trim().max(200).optional(),
    date: localDateSchema,
    startTime: localTimeSchema,
    endTime: localTimeSchema,
    confirmConflicts: z.boolean().optional(),
  })
  .strict()
  .refine((m) => m.endTime > m.startTime, { path: ['endTime'], message: 'End after the start' });
export type ProposedMove = z.infer<typeof proposedMoveSchema>;

/** V2: meals for one day, from recipes or short descriptions. */
export const proposedMealsSchema = z
  .object({
    date: localDateSchema,
    meals: z
      .array(
        z
          .object({
            meal: z.enum(MEAL_SLOTS),
            recipeId: z.uuid().nullable().optional(),
            title: z.string().trim().min(1).max(100).nullable().optional(),
            servings: quantitySchema,
          })
          .strict()
          .refine((m) => m.recipeId || m.title, { message: 'A recipe or a description' }),
      )
      .min(1)
      .max(4),
  })
  .strict();
export type ProposedMeals = z.infer<typeof proposedMealsSchema>;

export function parseAssistantAction(
  type: AssistantActionType,
  raw: unknown,
): { payload: Record<string, unknown>; summary: string } {
  if (type === 'create_task') {
    const r = taskInputSchema.safeParse(clean(raw));
    if (!r.success) throw new Error(firstIssue(r.error));
    const t = r.data;
    const due = t.dueDate
      ? `, due ${t.dueDate}${t.dueTime ? ` at ${formatLocalTime12(t.dueTime)}` : ''}`
      : '';
    return { payload: t, summary: `Add task “${t.title}”${due}` };
  }
  if (type === 'create_event') {
    const r = proposedEventSchema.safeParse(clean(raw));
    if (!r.success) throw new Error(firstIssue(r.error));
    const e = r.data;
    const check = scheduleInputSchema.safeParse(eventToScheduleInput(e));
    if (!check.success) throw new Error(firstIssue(check.error));
    return {
      payload: e,
      summary: `Add event “${e.title}” on ${e.date}, ${formatLocalTime12(e.startTime)}–${formatLocalTime12(e.endTime)}${e.location ? ` at ${e.location}` : ''}`,
    };
  }
  if (type === 'move_event') {
    const r = proposedMoveSchema.safeParse(clean(raw));
    if (!r.success) throw new Error(firstIssue(r.error));
    const m = r.data;
    return {
      payload: m,
      summary: `Move ${m.title ? `“${m.title}”` : 'it'} to ${formatLocalTime12(m.startTime)}–${formatLocalTime12(m.endTime)} on ${m.date}`,
    };
  }
  if (type === 'plan_meals') {
    const input = clean(raw);
    if (Array.isArray(input.meals)) input.meals = input.meals.map((i) => clean(i));
    const r = proposedMealsSchema.safeParse(input);
    if (!r.success) throw new Error(firstIssue(r.error));
    const names = r.data.meals.map(
      (m) => `${MEAL_SLOT_LABELS[m.meal].toLowerCase()}${m.title ? ` (${m.title})` : ''}`,
    );
    return {
      payload: r.data,
      summary: `Plan ${r.data.meals.length === 1 ? '1 meal' : `${r.data.meals.length} meals`} on ${r.data.date}: ${names.join(', ')}`,
    };
  }
  const input = clean(raw);
  if (Array.isArray(input.items)) input.items = input.items.map((i) => clean(i));
  const r = proposedItemsSchema.safeParse(input);
  if (!r.success) throw new Error(firstIssue(r.error));
  const names = r.data.items.map((i) => i.name);
  const shown =
    names.length > 4
      ? `${names.slice(0, 4).join(', ')} and ${names.length - 4} more`
      : names.join(', ');
  return {
    payload: r.data,
    summary: `Add ${names.length === 1 ? '1 item' : `${names.length} items`} to ${r.data.listId ? 'a shopping list' : `a new list “${r.data.newListName}”`}: ${shown}`,
  };
}

export type ProposedEvent = z.infer<typeof proposedEventSchema>;
export type ProposedShoppingItems = z.output<typeof proposedItemsSchema>;

export function eventToScheduleInput(e: ProposedEvent) {
  return {
    kind: 'EVENT' as const,
    title: e.title,
    description: e.description ?? null,
    location: e.location ?? null,
    allDay: false,
    startDate: e.date,
    startTime: e.startTime,
    endDate: e.date,
    endTime: e.endTime,
    ...(e.confirmConflicts ? { confirmConflicts: true } : {}),
  };
}

// ── Report summary from an AI ───────────────────────────────────────────────

export const reportSummaryAiSchema = z.object({
  summary: z.string().max(2000).default(''),
  highlights: z.array(z.string().max(300)).max(6).default([]),
});

// ── Cooking guide ───────────────────────────────────────────────────────────

export const cookingIdeasRequestSchema = z
  .object({
    ingredients: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
    useStock: z.boolean().default(true),
    servings: z.number().int().min(1).max(12).default(1),
    budgetPerServing: z
      .string()
      .regex(/^\d{1,6}(\.\d{1,2})?$/, 'Use an amount like 80 or 80.50')
      .nullable()
      .optional()
      .transform((v) => v ?? null),
    difficulty: z
      .enum(RECIPE_DIFFICULTIES)
      .nullable()
      .optional()
      .transform((v) => v ?? null),
    dish: z
      .string()
      .trim()
      .max(80)
      .nullable()
      .optional()
      .transform((v) => v || null),
  })
  .strict();
export type CookingIdeasRequestInput = z.infer<typeof cookingIdeasRequestSchema>;

export interface AiRecipeIdea {
  recipe: RecipeInput;
  substitutions: string[];
}

const num = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const tenth = (v: unknown) => {
  const n = num(v);
  return Number.isFinite(n) ? Math.round(clamp(n, 0, 2000) * 10) / 10 : 0;
};

/** Turns the AI's recipe ideas into recipe inputs the library accepts; drops ones that fail. */
export function parseAiRecipeIdeas(value: unknown): { ideas: AiRecipeIdea[]; note: string } {
  const root = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const list = Array.isArray(root.recipes) ? root.recipes.slice(0, 3) : [];
  const ideas: AiRecipeIdea[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const ingredients = (Array.isArray(r.ingredients) ? r.ingredients : [])
      .slice(0, 60)
      .flatMap((raw) => {
        if (!raw || typeof raw !== 'object') return [];
        const i = raw as Record<string, unknown>;
        const name = str(i.name, 80);
        if (!name) return [];
        const q = num(i.quantity);
        const unit = (UNITS as readonly string[]).includes(String(i.unit)) ? String(i.unit) : null;
        const note = [str(i.note, 60), !unit && i.unit ? str(i.unit, 16) : '']
          .filter(Boolean)
          .join(', ');
        const cost = num(i.estimatedCost);
        return [
          {
            name,
            quantity: Number.isFinite(q) && q > 0 ? String(Math.round(q * 1000) / 1000) : null,
            unit: Number.isFinite(q) && q > 0 ? unit : null,
            note: note || null,
            estimatedCost:
              Number.isFinite(cost) && cost > 0 ? clamp(cost, 0.01, 99_999).toFixed(2) : null,
          },
        ];
      });
    const steps = (Array.isArray(r.steps) ? r.steps : []).slice(0, 60).flatMap((raw) => {
      const s = (raw && typeof raw === 'object' ? raw : { text: raw }) as Record<string, unknown>;
      const text = str(s.text, 1000);
      const t = num(s.timerMinutes);
      return text
        ? [
            {
              text,
              timerMinutes: Number.isFinite(t) && t >= 1 ? Math.round(clamp(t, 1, 600)) : null,
            },
          ]
        : [];
    });
    const n = (r.nutritionEstimate ?? {}) as Record<string, unknown>;
    const kcal = num(n.kcal);
    const nutrition =
      Number.isFinite(kcal) && kcal > 0
        ? {
            kcal: Math.round(clamp(kcal, 0, 20000)),
            protein: tenth(n.protein),
            carbs: tenth(n.carbs),
            fat: tenth(n.fat),
            fiber: tenth(n.fiber),
          }
        : null;
    const safety = [str(r.safetyNotes, 900)].filter(Boolean).join(' ');
    const candidate = {
      name: str(r.name, 100),
      description: str(r.description, 1000) || null,
      category: (RECIPE_CATEGORY_SLUGS as readonly string[]).includes(String(r.category))
        ? r.category
        : 'other',
      difficulty: (RECIPE_DIFFICULTIES as readonly string[]).includes(String(r.difficulty))
        ? r.difficulty
        : 'BEGINNER',
      servings: Math.round(clamp(num(r.servings) || 1, 1, 50)),
      prepMinutes: Math.round(clamp(num(r.prepMinutes) || 0, 0, 1440)),
      cookMinutes: Math.round(clamp(num(r.cookMinutes) || 0, 0, 1440)),
      temperature: str(r.temperature, 40) || null,
      equipment: (Array.isArray(r.equipment) ? r.equipment : [])
        .map((e) => str(e, 60))
        .filter(Boolean)
        .slice(0, 20),
      safetyNotes: safety || null,
      favorite: false,
      nutrition,
      nutritionSource: nutrition ? 'ESTIMATE' : null,
      ingredients,
      steps,
    };
    const parsed = recipeInputSchema.safeParse(candidate);
    if (!parsed.success) continue;
    ideas.push({
      recipe: parsed.data,
      substitutions: (Array.isArray(r.substitutions) ? r.substitutions : [])
        .map((s) => str(s, 200))
        .filter(Boolean)
        .slice(0, 6),
    });
  }
  return { ideas, note: str(root.note, 500) };
}

// ── Food photo estimates ────────────────────────────────────────────────────

export const PHOTO_MAX_BYTES = 4 * 1024 * 1024;
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export const CONFIDENCE_LEVELS = ['low', 'medium', 'high'] as const;
export type PhotoConfidence = (typeof CONFIDENCE_LEVELS)[number];

export interface FoodPhotoItem {
  name: string;
  portion: string;
  grams: number | null;
  nutrition: { kcal: number; protein: number; carbs: number; fat: number; fiber: number };
  confidence: PhotoConfidence;
}

export function parseFoodPhotoResult(value: unknown): { items: FoodPhotoItem[]; notes: string } {
  const root = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const items = (Array.isArray(root.items) ? root.items : []).slice(0, 12).flatMap((raw) => {
    if (!raw || typeof raw !== 'object') return [];
    const i = raw as Record<string, unknown>;
    const name = str(i.name, 100);
    if (!name) return [];
    const grams = num(i.grams);
    const kcal = num(i.kcal);
    const confidence = (CONFIDENCE_LEVELS as readonly string[]).includes(String(i.confidence))
      ? (i.confidence as PhotoConfidence)
      : 'low';
    return [
      {
        name,
        portion: str(i.portion, 80) || 'Portion not given',
        grams: Number.isFinite(grams) && grams > 0 ? Math.round(clamp(grams, 1, 5000)) : null,
        nutrition: {
          kcal: Number.isFinite(kcal) ? Math.round(clamp(kcal, 0, 20000)) : 0,
          protein: tenth(i.protein),
          carbs: tenth(i.carbs),
          fat: tenth(i.fat),
          fiber: tenth(i.fiber),
        },
        confidence,
      },
    ];
  });
  return { items, notes: str(root.notes, 800) };
}

export const photoAnalyzeSchema = z
  .object({
    meal: z.enum(MEAL_SLOTS).default('LUNCH'),
    /** Base64 image data without the data: prefix */
    image: z
      .string()
      .min(100, 'Choose a photo')
      .max(Math.ceil((PHOTO_MAX_BYTES * 4) / 3) + 8),
    mediaType: z.enum(PHOTO_TYPES, { message: 'Use a JPEG, PNG or WebP photo' }),
  })
  .strict();

export const photoConfirmSchema = z
  .object({
    date: localDateSchema,
    meal: z.enum(MEAL_SLOTS),
    items: z
      .array(
        z
          .object({
            name: z.string().trim().min(1, 'Name each item').max(100),
            nutrition: nutritionSchema,
          })
          .strict(),
      )
      .min(1, 'Keep at least one item')
      .max(12),
  })
  .strict();
export type PhotoConfirmInput = z.infer<typeof photoConfirmSchema>;
