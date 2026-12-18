import { parseMoney, toMoneyString, type Centavos, type PaymentMethodDTO } from '@sls/shared';
import type { Prisma } from '../../lib/prisma.ts';
import { AppError } from '../../utils/errors.ts';

export { dbDateToLocal, localDateToDb } from '../schedules/schedule-mapping.ts';

/** DECIMAL(15,2) from the database → integer centavos. */
export const cents = (value: Prisma.Decimal): Centavos => parseMoney(value.toFixed(2));
export const centsOrNull = (value: Prisma.Decimal | null): Centavos | null =>
  value === null ? null : cents(value);

/** Centavos → the decimal string written to DECIMAL columns and sent over the API. */
export const money = (value: Centavos): string => toMoneyString(value);
export const moneyOrNull = (value: Centavos | null): string | null =>
  value === null ? null : toMoneyString(value);

export const toPaymentMethodDTO = (
  row: { id: string; slug: string; name: string } | null,
): PaymentMethodDTO | null => (row ? { id: row.id, slug: row.slug, name: row.name } : null);

export const linkedRecord = (message: string) => new AppError(409, 'LINKED_RECORD', message);
