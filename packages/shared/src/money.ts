/**
 * Money as whole centavos (integers). Amounts travel over the API as decimal strings such as
 * "1234.50" and are stored as DECIMAL(15,2); in code they are integer centavos, so adding,
 * subtracting and comparing are exact. Nothing here uses floating-point arithmetic on money.
 *
 * DECIMAL(15,2) tops out at 9,999,999,999,999.99, i.e. 999,999,999,999,999 centavos, which is
 * well inside Number.MAX_SAFE_INTEGER; products that could exceed it use BigInt.
 */

export type Centavos = number;

export const MAX_CENTAVOS = 999_999_999_999_999;
/** The largest amount a single entry may have (₱99,999,999.99). */
export const MAX_ENTRY_CENTAVOS = 9_999_999_999;

const MONEY_PATTERN = /^-?\d{1,13}(\.\d{1,2})?$/;

/** True for a plain decimal amount with at most two decimals ("1500", "1500.5", "1500.50"). */
export function isMoneyString(value: unknown): value is string {
  return typeof value === 'string' && MONEY_PATTERN.test(value);
}

/** "1,234.50" or "1234.5" → 123450. Commas are allowed as grouping; more than 2 decimals is not. */
export function parseMoney(value: string): Centavos {
  const cleaned = value.trim().replace(/,/g, '');
  if (!MONEY_PATTERN.test(cleaned)) throw new Error(`Not an amount: ${value}`);
  const negative = cleaned.startsWith('-');
  const [whole = '0', fraction = ''] = cleaned.replace('-', '').split('.');
  const centavos = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return negative ? -centavos : centavos;
}

/** 123450 → "1234.50" (the API and database format). */
export function toMoneyString(centavos: Centavos): string {
  assertCentavos(centavos);
  const negative = centavos < 0;
  const abs = Math.abs(centavos);
  const whole = Math.trunc(abs / 100);
  const fraction = String(abs % 100).padStart(2, '0');
  return `${negative ? '-' : ''}${whole}.${fraction}`;
}

const groupFormat = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 0 });

/** 123450 → "₱1,234.50"; negatives as "−₱1,234.50". */
export function formatPeso(centavos: Centavos, options: { signed?: boolean } = {}): string {
  assertCentavos(centavos);
  const abs = Math.abs(centavos);
  const text = `₱${groupFormat.format(Math.trunc(abs / 100))}.${String(abs % 100).padStart(2, '0')}`;
  if (centavos < 0) return `−${text}`;
  return options.signed && centavos > 0 ? `+${text}` : text;
}

/** "₱1,234" style for chart labels (rounded down to whole pesos). */
export function formatPesoShort(centavos: Centavos): string {
  const abs = Math.abs(centavos);
  const text = `₱${groupFormat.format(Math.trunc(abs / 100))}`;
  return centavos < 0 ? `−${text}` : text;
}

export function assertCentavos(value: number): void {
  if (!Number.isSafeInteger(value)) throw new Error(`Not a whole number of centavos: ${value}`);
}

export function sumCentavos(values: Iterable<Centavos>): Centavos {
  let total = 0;
  for (const v of values) total += v;
  assertCentavos(total);
  return total;
}

/** Integer division rounded down (toward negative infinity), exact for safe integers. */
export function divideFloor(centavos: Centavos, divisor: number): Centavos {
  if (!Number.isSafeInteger(divisor) || divisor <= 0)
    throw new Error('Divisor must be a positive integer');
  const remainder = ((centavos % divisor) + divisor) % divisor;
  return (centavos - remainder) / divisor;
}

/** Whole percent of part in whole, rounded down. Null when whole is zero or less. */
export function percentOf(part: Centavos, whole: Centavos): number | null {
  if (whole <= 0) return null;
  return Number((BigInt(Math.max(0, part)) * 100n) / BigInt(whole));
}
