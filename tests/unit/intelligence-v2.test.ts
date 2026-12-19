import { describe, expect, it } from 'vitest';
import {
  daySummaryText,
  normalizeDashboardLayout,
  optimizeDay,
  suggestMeals,
  zonedTimeToUtc,
  type OccurrenceDTO,
  type RecipeDTO,
  type TaskDTO,
} from '@sls/shared';
import { parseAssistantAction } from '@sls/validation';

const TZ = 'Asia/Manila';
const DAY = '2026-12-21';
const at = (time: string, date = DAY) => zonedTimeToUtc(date, time, TZ).toISOString();
const occ = (title: string, start: string, end: string, over: Partial<OccurrenceDTO> = {}) =>
  ({
    scheduleId: `00000000-0000-7000-8000-${String(title.length).padStart(12, '0')}`,
    originalStart: new Date(at(start)).getTime(),
    startAt: at(start),
    endAt: at(end),
    allDay: false,
    title,
    status: 'PENDING',
    priority: 'MEDIUM',
    ...over,
  }) as OccurrenceDTO;
const task = (title: string, over: Partial<TaskDTO> = {}) =>
  ({
    id: title,
    title,
    dueDate: DAY,
    dueTime: null,
    priority: 'MEDIUM',
    completedAt: null,
    overdue: false,
    ...over,
  }) as TaskDTO;
// The evening before: nothing on the day has started.
const before = new Date(at('20:00', '2026-12-20'));

describe('optimizeDay', () => {
  it('moves the later of two overlapping items to the nearest free time', () => {
    const plan = optimizeDay({
      date: DAY,
      occurrences: [occ('Market run', '10:00', '11:00'), occ('Call the plumber', '10:30', '11:00')],
      tasks: [],
      timeZone: TZ,
      now: before,
    });
    expect(plan.summary.conflicts).toBe(1);
    const move = plan.suggestions.find((s) => s.kind === 'move')!;
    expect(move.title).toBe('Move “Call the plumber” to 11:00 AM');
    expect(move.move).toMatchObject({ date: DAY, startTime: '11:00', endTime: '11:30' });
    expect(plan.headline).toBe('1 overlap found. 1 suggestion to apply.');
  });

  it('keeps the more important one in place', () => {
    const plan = optimizeDay({
      date: DAY,
      occurrences: [
        occ('Gym', '18:00', '19:00'),
        occ('Doctor', '18:30', '19:00', { priority: 'URGENT' }),
      ],
      tasks: [],
      timeZone: TZ,
      now: before,
    });
    expect(plan.suggestions[0]!.move?.title).toBe('Gym');
    expect(plan.suggestions[0]!.move?.startTime).toBe('19:00');
  });

  it('gives tasks due that day a free half hour, most important first, avoiding busy time', () => {
    const plan = optimizeDay({
      date: DAY,
      occurrences: [occ('Work', '07:00', '12:00')],
      tasks: [
        task('Water plants', { priority: 'LOW' }),
        task('Pay electric bill', { priority: 'HIGH' }),
        task('Already timed', { dueTime: '09:00' }),
        task('Done', { completedAt: at('06:00') }),
      ],
      timeZone: TZ,
      now: before,
    });
    const times = plan.suggestions.filter((s) => s.kind === 'task-time').map((s) => s.task);
    expect(times).toEqual([
      { id: 'Pay electric bill', title: 'Pay electric bill', date: DAY, time: '12:00' },
      { id: 'Water plants', title: 'Water plants', date: DAY, time: '12:30' },
    ]);
  });

  it('never suggests the past, and points out a full day and a long stretch', () => {
    const now = new Date(at('13:10'));
    const plan = optimizeDay({
      date: DAY,
      occurrences: [occ('Shift', '08:00', '19:00'), occ('Meeting', '09:00', '10:00')],
      tasks: [task('Report')],
      timeZone: TZ,
      now,
    });
    // The overlap started in the past: nothing to move.
    expect(plan.suggestions.some((s) => s.kind === 'move')).toBe(false);
    expect(plan.suggestions.find((s) => s.kind === 'task-time')?.task?.time).toBe('19:00');
    expect(plan.suggestions.map((s) => s.kind)).toEqual(['task-time', 'overload', 'break']);
  });

  it('says so when the day already works', () => {
    const plan = optimizeDay({
      date: DAY,
      occurrences: [occ('Lunch', '12:00', '13:00')],
      tasks: [],
      timeZone: TZ,
      now: before,
    });
    expect(plan.suggestions).toEqual([]);
    expect(plan.headline).toMatch(/already works/);
  });
});

describe('daySummaryText', () => {
  it('reads like the specification’s example', () => {
    const now = new Date(at('08:00'));
    const text = daySummaryText({
      occurrences: [
        occ('Walk', '06:00', '06:30'),
        occ('Standup', '10:00', '10:15'),
        occ('Lunch', '12:00', '13:00'),
        occ('Gym', '18:00', '19:00'),
        occ('Read', '21:00', '21:30'),
      ],
      tasks: [task('Done one', { completedAt: at('07:30') })],
      today: DAY,
      now,
      timeZone: TZ,
    });
    expect(text).toBe(
      'You have 5 activities scheduled today. You have completed 1 task, and your next activity, “Standup”, starts at 10:00 AM.',
    );
  });
});

describe('suggestMeals', () => {
  const recipe = (over: Partial<RecipeDTO>): RecipeDTO =>
    ({
      id: over.name!,
      category: 'main',
      servings: 2,
      favorite: false,
      nutrition: null,
      nutritionSource: null,
      ingredients: [],
      ...over,
    }) as RecipeDTO;
  const recipes = [
    recipe({
      name: 'Tapsilog',
      category: 'breakfast',
      nutrition: { kcal: 550, protein: 30, carbs: 50, fat: 20, fiber: 1 },
      nutritionSource: 'ESTIMATE',
    }),
    recipe({
      name: 'Champorado',
      category: 'breakfast',
      nutrition: { kcal: 300, protein: 6, carbs: 60, fat: 4, fiber: 2 },
      nutritionSource: 'LABEL',
    }),
    recipe({
      name: 'Adobo',
      nutrition: { kcal: 650, protein: 40, carbs: 10, fat: 45, fiber: 1 },
      nutritionSource: 'LABEL',
    }),
    recipe({
      name: 'Sinigang',
      category: 'soup',
      nutrition: { kcal: 420, protein: 30, carbs: 20, fat: 20, fiber: 4 },
      nutritionSource: 'LABEL',
    }),
    recipe({ name: 'Leche flan', category: 'dessert' }),
  ];

  it('fills each open meal with a suitable, different recipe near the target', () => {
    const r = suggestMeals({
      date: DAY,
      slots: ['BREAKFAST', 'LUNCH', 'DINNER'],
      recipes,
      stock: [],
      recent: [],
      alreadyPlanned: [],
      targets: { kcal: 2000, protein: 90 },
      people: 2,
    });
    expect(r.items.map((i) => [i.meal, i.title, i.servings])).toEqual([
      ['BREAKFAST', 'Tapsilog', 2],
      ['LUNCH', 'Adobo', 2],
      ['DINNER', 'Sinigang', 2],
    ]);
    expect(r.perPerson).toEqual({ kcal: 1620, protein: 100, hasUnknown: false });
    expect(r.note).toMatch(/partly estimates/);
  });

  it('skips meals already planned and recipes had in the last days', () => {
    const r = suggestMeals({
      date: DAY,
      slots: ['BREAKFAST', 'LUNCH', 'DINNER'],
      recipes,
      stock: [],
      recent: [{ date: '2026-12-20', recipeId: 'Tapsilog' }],
      alreadyPlanned: ['DINNER'],
      targets: { kcal: null, protein: null },
      people: 1,
    });
    expect(r.items.map((i) => i.title)).toEqual(['Champorado', 'Adobo']);
    expect(r.alreadyPlanned).toEqual(['DINNER']);
  });

  it('says what to do with no recipes', () => {
    const r = suggestMeals({
      date: DAY,
      slots: ['LUNCH'],
      recipes: [],
      stock: [],
      recent: [],
      alreadyPlanned: [],
      targets: { kcal: null, protein: null },
      people: 1,
    });
    expect(r.items).toEqual([]);
    expect(r.note).toMatch(/Add a few recipes/);
  });
});

describe('assistant proposals and dashboard sizes', () => {
  it('validates a move and a meal plan before they can be proposed', () => {
    const move = parseAssistantAction('move_event', {
      scheduleId: '0193e0a4-1c2b-7c3d-8e4f-5a6b7c8d9e0f',
      originalStart: 1766282400000,
      title: 'Gym',
      date: DAY,
      startTime: '19:00',
      endTime: '20:00',
    });
    expect(move.summary).toBe('Move “Gym” to 7:00 PM–8:00 PM on 2026-12-21');
    expect(() =>
      parseAssistantAction('move_event', {
        scheduleId: 'nope',
        originalStart: 1,
        date: DAY,
        startTime: '19:00',
        endTime: '18:00',
      }),
    ).toThrow();
    const meals = parseAssistantAction('plan_meals', {
      date: DAY,
      meals: [{ meal: 'LUNCH', title: 'Pancit', servings: '2' }],
    });
    expect(meals.summary).toBe('Plan 1 meal on 2026-12-21: lunch (Pancit)');
    expect(() =>
      parseAssistantAction('plan_meals', { date: DAY, meals: [{ meal: 'LUNCH', servings: '1' }] }),
    ).toThrow();
  });

  it('keeps a chosen widget size and drops a bad one', () => {
    const layout = normalizeDashboardLayout([
      { id: 'schedule-today', visible: true, size: 'lg' },
      { id: 'tasks-progress', visible: true, size: 'huge' },
    ]);
    expect(layout[0]).toEqual({ id: 'schedule-today', visible: true, size: 'lg' });
    expect(layout[1]).toEqual({ id: 'tasks-progress', visible: true });
    expect(layout.map((l) => l.id)).toContain('daily-summary');
  });
});
