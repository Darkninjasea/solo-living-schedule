import {
  cookingIdeasPrompt,
  foodPhotoPrompt,
  matchRecipesToStock,
  stockForCooking,
  type MealSlot,
} from '@sls/shared';
import {
  PHOTO_MAX_BYTES,
  parseAiRecipeIdeas,
  parseFoodPhotoResult,
  type CookingIdeasRequestInput,
  type FoodPhotoItem,
  type PhotoConfirmInput,
} from '@sls/validation';
import { AppError } from '../../utils/errors.ts';
import type { IntelligenceCore } from './intelligence.service.ts';

export interface FoodPhotoAnalysisDTO {
  id: string;
  meal: MealSlot;
  status: 'PENDING' | 'CONFIRMED' | 'DISCARDED';
  items: FoodPhotoItem[];
  notes: string;
  createdAt: string;
}

/** The Cooking Guide (stock matching without AI, ideas with AI) and food-photo estimates. */
export class CookingService {
  constructor(private readonly core: IntelligenceCore) {}

  private get prisma() {
    return this.core.ctx.prisma;
  }

  async matches(userId: string) {
    const s = this.core.services;
    const [recipes, stock] = await Promise.all([
      s.recipes.list(userId, { favorite: undefined }),
      s.groceries.inventory(userId, {}),
    ]);
    return matchRecipesToStock(recipes, stock.items);
  }

  async ideas(userId: string, req: CookingIdeasRequestInput, now = new Date()) {
    const { ai } = await this.core.requireAi(userId);
    const stock = req.useStock
      ? stockForCooking((await this.core.services.groceries.inventory(userId, {})).items)
      : [];
    const prompt = cookingIdeasPrompt(req, stock);
    const raw = await this.core.callAi(() => ai.json({ ...prompt, maxTokens: 4000 }));
    const { ideas, note } = parseAiRecipeIdeas(raw);
    return { ideas, note, generatedAt: now.toISOString() };
  }

  async analyzePhoto(
    userId: string,
    input: { meal: MealSlot; image: string; mediaType: string },
  ): Promise<FoodPhotoAnalysisDTO> {
    const { ai } = await this.core.requireAi(userId);
    if (!ai.images) throw new AppError(503, 'SERVICE_UNAVAILABLE', 'This AI cannot read photos.');
    const bytes = Buffer.byteLength(input.image, 'base64');
    if (bytes > PHOTO_MAX_BYTES) {
      throw new AppError(413, 'PAYLOAD_TOO_LARGE', 'Use a photo under 4 MB.');
    }
    const raw = await this.core.callAi(() =>
      ai.json({
        system: 'You estimate food portions and nutrition from photos, carefully and honestly.',
        user: foodPhotoPrompt(input.meal),
        images: [{ mediaType: input.mediaType, data: input.image }],
        maxTokens: 1500,
      }),
    );
    const result = parseFoodPhotoResult(raw);
    // The photo is not kept; only the estimate, sealed.
    const row = await this.prisma.foodPhotoAnalysis.create({
      data: {
        userId,
        meal: input.meal,
        resultSealed: this.core.sealJson(result),
        provider: ai.name,
      },
    });
    return {
      id: row.id,
      meal: row.meal,
      status: row.status,
      ...result,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private async pending(userId: string, id: string) {
    const row = await this.prisma.foodPhotoAnalysis.findFirst({ where: { id, userId } });
    if (!row) throw AppError.notFound('Photo estimate not found');
    if (row.status !== 'PENDING') throw AppError.conflict('This estimate was already handled.');
    return row;
  }

  /** Logs the items the owner kept (as edited) as estimated nutrition entries. */
  async confirmPhoto(userId: string, id: string, input: PhotoConfirmInput, now = new Date()) {
    await this.pending(userId, id);
    const ids: string[] = [];
    for (const item of input.items) {
      const log = await this.core.services.nutrition.addLog(userId, {
        kind: 'MANUAL',
        date: input.date,
        meal: input.meal,
        name: item.name,
        servings: '1',
        nutrition: item.nutrition,
        nutritionSource: 'ESTIMATE',
      });
      ids.push(log.id);
    }
    await this.prisma.foodPhotoAnalysis.update({
      where: { id },
      data: { status: 'CONFIRMED', foodLogIds: ids, decidedAt: now },
    });
    return { logged: ids.length };
  }

  async discardPhoto(userId: string, id: string, now = new Date()) {
    await this.pending(userId, id);
    await this.prisma.foodPhotoAnalysis.update({
      where: { id },
      data: { status: 'DISCARDED', decidedAt: now },
    });
  }
}
