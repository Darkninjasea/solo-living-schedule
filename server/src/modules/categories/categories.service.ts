import { TASK_CATEGORY_DEFINITIONS, type TaskCategoryDTO } from '@sls/shared';
import type { AppContext } from '../../context.ts';
import type { Prisma } from '../../lib/prisma.ts';
import { AppError } from '../../utils/errors.ts';

type Db = AppContext['prisma'] | Prisma.TransactionClient;

export function toCategoryDTO(row: {
  id: string;
  slug: string;
  name: string;
  color: string;
}): TaskCategoryDTO {
  return { id: row.id, slug: row.slug, name: row.name, color: row.color };
}

/** The nine built-in categories from the specification, created per owner on first use. */
export class CategoryService {
  constructor(private readonly ctx: AppContext) {}

  /** Idempotent: inserts any built-in category the owner is missing. */
  async ensureForUser(userId: string, db: Db = this.ctx.prisma): Promise<void> {
    const existing = await db.taskCategory.count({ where: { userId, isSystem: true } });
    if (existing >= TASK_CATEGORY_DEFINITIONS.length) return;
    await db.taskCategory.createMany({
      data: TASK_CATEGORY_DEFINITIONS.map((c, index) => ({
        userId,
        slug: c.slug,
        name: c.name,
        color: c.color,
        sortOrder: index + 1,
        isSystem: true,
      })),
      skipDuplicates: true,
    });
  }

  async list(userId: string): Promise<TaskCategoryDTO[]> {
    await this.ensureForUser(userId);
    const rows = await this.ctx.prisma.taskCategory.findMany({
      where: { userId },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    return rows.map(toCategoryDTO);
  }

  /** Confirms a category id belongs to the owner. Undefined leaves it unchanged; null clears it. */
  async resolve(
    userId: string,
    categoryId: string | null | undefined,
  ): Promise<string | null | undefined> {
    if (categoryId === undefined || categoryId === null) return categoryId;
    await this.ensureForUser(userId);
    const found = await this.ctx.prisma.taskCategory.findFirst({
      where: { id: categoryId, userId },
      select: { id: true },
    });
    if (!found) throw AppError.invalidField('categoryId', 'Choose one of your categories');
    return found.id;
  }
}
