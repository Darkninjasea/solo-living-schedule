import {
  nutritionFromDTO,
  nutritionToDTO,
  parseMoney,
  recipeCategoryName,
  toMoneyString,
  type RecipeCategory,
  type RecipeDTO,
} from '@sls/shared';
import type { RecipeInput, RecipeListQuery, RecipePatchInput } from '@sls/validation';
import type { AppContext } from '../../context.ts';
import type { Prisma } from '../../lib/prisma.ts';
import { AppError } from '../../utils/errors.ts';

const recipeInclude = {
  ingredients: { orderBy: { position: 'asc' } },
  steps: { orderBy: { position: 'asc' } },
} satisfies Prisma.RecipeInclude;
type RecipeRow = Prisma.RecipeGetPayload<{ include: typeof recipeInclude }>;

/** Trailing zeros off a DECIMAL(10,3): 1.500 → "1.5". */
const quantityText = (q: Prisma.Decimal | null) =>
  q === null ? null : q.toFixed(3).replace(/\.?0+$/, '');

function nutritionColumns(input: Pick<RecipeInput, 'nutrition' | 'nutritionSource'>) {
  if (!input.nutrition) {
    return {
      kcal: null,
      proteinTenths: null,
      carbsTenths: null,
      fatTenths: null,
      fiberTenths: null,
      nutritionSource: null,
    };
  }
  const n = nutritionFromDTO(input.nutrition);
  return {
    kcal: n.kcal,
    proteinTenths: n.protein,
    carbsTenths: n.carbs,
    fatTenths: n.fat,
    fiberTenths: n.fiber,
    nutritionSource: input.nutritionSource ?? 'ESTIMATE',
  };
}

function childRows(input: Pick<RecipeInput, 'ingredients' | 'steps'>) {
  return {
    ingredients: input.ingredients.map((i, position) => ({
      position,
      name: i.name,
      quantity: i.quantity ?? null,
      unit: i.unit ?? null,
      note: i.note ?? null,
      estimatedCost: i.estimatedCost ?? null,
    })),
    steps: input.steps.map((s, position) => ({
      position,
      text: s.text,
      timerMinutes: s.timerMinutes ?? null,
    })),
  };
}

export class RecipeService {
  constructor(private readonly ctx: AppContext) {}

  toDTO(row: RecipeRow): RecipeDTO {
    const costs = row.ingredients.filter((i) => i.estimatedCost !== null);
    const known = row.kcal !== null;
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      category: row.category as RecipeCategory,
      categoryName: recipeCategoryName(row.category),
      difficulty: row.difficulty,
      servings: row.servings,
      prepMinutes: row.prepMinutes,
      cookMinutes: row.cookMinutes,
      temperature: row.temperature,
      equipment: Array.isArray(row.equipment) ? (row.equipment as string[]) : [],
      safetyNotes: row.safetyNotes,
      favorite: row.favorite,
      nutrition: known
        ? nutritionToDTO({
            kcal: row.kcal ?? 0,
            protein: row.proteinTenths ?? 0,
            carbs: row.carbsTenths ?? 0,
            fat: row.fatTenths ?? 0,
            fiber: row.fiberTenths ?? 0,
          })
        : null,
      nutritionSource: known ? row.nutritionSource : null,
      estimatedCost:
        costs.length > 0
          ? toMoneyString(
              costs.reduce((sum, i) => sum + parseMoney(i.estimatedCost!.toFixed(2)), 0),
            )
          : null,
      ingredients: row.ingredients.map((i) => ({
        id: i.id,
        name: i.name,
        quantity: quantityText(i.quantity),
        unit: i.unit,
        note: i.note,
        estimatedCost: i.estimatedCost?.toFixed(2) ?? null,
        position: i.position,
      })),
      steps: row.steps.map((s) => ({
        id: s.id,
        text: s.text,
        timerMinutes: s.timerMinutes,
        position: s.position,
      })),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private async getRow(userId: string, id: string): Promise<RecipeRow> {
    const row = await this.ctx.prisma.recipe.findFirst({
      where: { id, userId },
      include: recipeInclude,
    });
    if (!row) throw AppError.notFound('Recipe not found');
    return row;
  }

  async get(userId: string, id: string): Promise<RecipeDTO> {
    return this.toDTO(await this.getRow(userId, id));
  }

  async list(userId: string, q: RecipeListQuery): Promise<RecipeDTO[]> {
    const rows = await this.ctx.prisma.recipe.findMany({
      where: {
        userId,
        ...(q.category ? { category: q.category } : {}),
        ...(q.difficulty ? { difficulty: q.difficulty } : {}),
        ...(q.favorite !== undefined ? { favorite: q.favorite } : {}),
        ...(q.q
          ? {
              OR: [
                { name: { contains: q.q } },
                { description: { contains: q.q } },
                { ingredients: { some: { name: { contains: q.q } } } },
              ],
            }
          : {}),
      },
      include: recipeInclude,
      orderBy: [{ favorite: 'desc' }, { name: 'asc' }],
    });
    return rows.map((r) => this.toDTO(r));
  }

  async create(userId: string, input: RecipeInput): Promise<RecipeDTO> {
    const { ingredients, steps } = childRows(input);
    const row = await this.ctx.prisma.recipe.create({
      data: {
        userId,
        name: input.name,
        description: input.description ?? null,
        category: input.category,
        difficulty: input.difficulty,
        servings: input.servings,
        prepMinutes: input.prepMinutes,
        cookMinutes: input.cookMinutes,
        temperature: input.temperature ?? null,
        equipment: input.equipment,
        safetyNotes: input.safetyNotes ?? null,
        favorite: input.favorite,
        ...nutritionColumns(input),
        ingredients: { create: ingredients },
        steps: { create: steps },
      },
      include: recipeInclude,
    });
    return this.toDTO(row);
  }

  /** Ingredients and steps, when sent, replace the old lists as a whole. */
  async update(userId: string, id: string, patch: RecipePatchInput): Promise<RecipeDTO> {
    const row = await this.getRow(userId, id);
    const data: Prisma.RecipeUpdateInput = {};
    for (const key of [
      'name',
      'description',
      'category',
      'difficulty',
      'servings',
      'prepMinutes',
      'cookMinutes',
      'temperature',
      'safetyNotes',
      'favorite',
    ] as const) {
      if (patch[key] !== undefined) (data as Record<string, unknown>)[key] = patch[key];
    }
    if (patch.equipment !== undefined) data.equipment = patch.equipment;
    if (patch.nutrition !== undefined) Object.assign(data, nutritionColumns(patch as RecipeInput));
    await this.ctx.prisma.$transaction(async (tx) => {
      await tx.recipe.update({ where: { id: row.id }, data });
      if (patch.ingredients) {
        await tx.recipeIngredient.deleteMany({ where: { recipeId: row.id } });
        await tx.recipeIngredient.createMany({
          data: childRows({ ingredients: patch.ingredients, steps: [] }).ingredients.map((i) => ({
            ...i,
            recipeId: row.id,
          })),
        });
      }
      if (patch.steps) {
        await tx.recipeStep.deleteMany({ where: { recipeId: row.id } });
        await tx.recipeStep.createMany({
          data: childRows({ ingredients: [], steps: patch.steps }).steps.map((s) => ({
            ...s,
            recipeId: row.id,
          })),
        });
      }
    });
    return this.get(userId, id);
  }

  async remove(userId: string, id: string): Promise<void> {
    const row = await this.getRow(userId, id);
    await this.ctx.prisma.recipe.deleteMany({ where: { id: row.id, userId } });
  }
}
