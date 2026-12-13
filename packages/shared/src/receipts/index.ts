import { invoiceLineAmount, parseDecimal, toAmount } from '../money/index.js';

// TASK-303 (specs/design.md 5.40, REQ-INV-004, DEC-179): what the Goods Receipt form, its pages and
// the API share.

export const MAX_RECEIPT_LINES = 200;
export const MAX_RECEIPT_QUANTITY = 1_000_000;
export const MAX_UNIT_PRICE = 1_000_000_000;

export const PRICE_MESSAGES = {
  format: 'Enter the price without a thousands separator, such as 85000 or 85000,50.',
  negative: 'The unit price is zero or more.',
  tooHigh: 'The unit price is at most 1.000.000.000.',
  decimals: 'The unit price has at most 4 decimals.',
} as const;

interface LineFigures {
  quantity: string | null;
  unitPrice: string | null;
}

/** Quantity times unit price, rounded half up; 0 while one of them is empty. */
export function lineTotal({ quantity, unitPrice }: LineFigures): string {
  return quantity === null || unitPrice === null ? '0.00' : invoiceLineAmount(unitPrice, quantity);
}

/** The sum of the rounded line totals. */
export function receiptTotal(lines: readonly LineFigures[]): string {
  return toAmount(
    lines.reduce((sum, line) => sum.plus(lineTotal(line)), parseDecimal(0)).toFixed(),
  );
}

/** Why a plain decimal such as 85000.5 is no unit price, or null. */
export function unitPriceProblem(plain: string): string | null {
  const match = /^-?\d{1,15}(?:\.(\d+))?$/.exec(plain);
  if (!match) return PRICE_MESSAGES.format;
  const price = parseDecimal(plain);
  if (price.lt(0)) return PRICE_MESSAGES.negative;
  if (price.gt(MAX_UNIT_PRICE)) return PRICE_MESSAGES.tooHigh;
  return (match[1]?.length ?? 0) > 4 ? PRICE_MESSAGES.decimals : null;
}

/** A unit price as a person types it: a decimal comma becomes a point and a blank is no price. */
export function typedPrice(text: string): string | null {
  const typed = text.trim();
  return typed === '' ? null : typed.replace(',', '.');
}

/**
 * Why a typed unit price is refused, or null. Every point is refused, because 85.000 can mean 85000
 * and 85; so are exactly three digits after the comma, as 85,000 can mean the same two.
 */
export function priceProblem(text: string): string | null {
  if (text.includes('.') || /,\d{3}$/.test(text.trim())) return PRICE_MESSAGES.format;
  const plain = typedPrice(text);
  return plain === null ? null : unitPriceProblem(plain);
}
