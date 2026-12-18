import { PAYMENT_METHOD_DEFINITIONS, type PaymentMethodDTO } from '@sls/shared';
import type { AppContext } from '../../context.ts';
import type { Prisma } from '../../lib/prisma.ts';
import { AppError } from '../../utils/errors.ts';
import { toPaymentMethodDTO } from './finance-common.ts';

type Db = AppContext['prisma'] | Prisma.TransactionClient;

/** The six payment methods from the specification, created per owner on first use. */
export class PaymentMethodService {
  constructor(private readonly ctx: AppContext) {}

  async ensureForUser(userId: string, db: Db = this.ctx.prisma): Promise<void> {
    const existing = await db.paymentMethod.count({ where: { userId, isSystem: true } });
    if (existing >= PAYMENT_METHOD_DEFINITIONS.length) return;
    await db.paymentMethod.createMany({
      data: PAYMENT_METHOD_DEFINITIONS.map((m, index) => ({
        userId,
        slug: m.slug,
        name: m.name,
        sortOrder: index + 1,
        isSystem: true,
      })),
      skipDuplicates: true,
    });
  }

  async list(userId: string): Promise<PaymentMethodDTO[]> {
    await this.ensureForUser(userId);
    const rows = await this.ctx.prisma.paymentMethod.findMany({
      where: { userId },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    return rows.map((r) => toPaymentMethodDTO(r)!);
  }

  /** Undefined leaves it unchanged; null clears it; anything else must be the owner's. */
  async resolve(userId: string, id: string | null | undefined): Promise<string | null | undefined> {
    if (id === undefined || id === null) return id;
    await this.ensureForUser(userId);
    const found = await this.ctx.prisma.paymentMethod.findFirst({
      where: { id, userId },
      select: { id: true },
    });
    if (!found)
      throw AppError.invalidField('paymentMethodId', 'Choose one of your payment methods');
    return found.id;
  }
}
