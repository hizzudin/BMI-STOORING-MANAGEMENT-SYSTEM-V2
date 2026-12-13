import { formatNumber } from '../format/index.js';
import { parseDecimal } from '../money/index.js';
import { unitLabel, type PartUnit } from '../quantity/index.js';

// TASK-302 (specs/design.md 5.39, REQ-INV-001, DEC-178): what the catalog, its form and the API share.

export const DEFAULT_CATEGORIES = ['Filter', 'Oil', 'Brake', 'Clutch', 'Other'] as const;

export const PART_STATUSES = ['OK', 'Low', 'Out of stock', 'Inactive'] as const;
export type PartStatus = (typeof PART_STATUSES)[number];

interface Stock {
  isActive: boolean;
  quantity: string;
  reorderPoint: string;
}

/** Active, the reorder point is above 0 and the quantity is at or below it (DEC-178 (8)). */
export function isBelowReorder({ isActive, quantity, reorderPoint }: Stock): boolean {
  const limit = parseDecimal(reorderPoint);
  return isActive && limit.gt(0) && parseDecimal(quantity).lte(limit);
}

export function partStatus(part: Stock): PartStatus {
  if (!part.isActive) return 'Inactive';
  if (parseDecimal(part.quantity).eq(0)) return 'Out of stock';
  return isBelowReorder(part) ? 'Low' : 'OK';
}

/** DEC-178 (5): the known spelling when only capitals or spaces differ, else the category as typed. */
export function categoryFrom(typed: string, known: readonly string[]): string {
  const category = typed.trim().replace(/\s+/g, ' ');
  if (known.includes(category)) return category;
  return known.find((one) => one.toLowerCase() === category.toLowerCase()) ?? category;
}

/** The defaults, then the categories in use that are not among them. */
export function categoryList(inUse: readonly string[]): string[] {
  return inUse.reduce<string[]>(
    (list, category) =>
      list.some((one) => one.toLowerCase() === category.toLowerCase()) ? list : [...list, category],
    [...DEFAULT_CATEGORIES],
  );
}

/** A quantity on a screen: with a thousands dot (NFR-09), and without its unit for pcs. */
export function quantityText(quantity: string, unit: PartUnit): string {
  const number = formatNumber(quantity);
  return unit === 'pcs' ? number : `${number} ${unitLabel(unit)}`;
}

/** A quantity as a person types it: a decimal comma becomes a point and a blank is 0. */
export function typedQuantity(text: string): string {
  const typed = text.trim();
  if (typed === '') return '0';
  return /^-?\d+,\d+$/.test(typed) ? typed.replace(',', '.') : typed;
}
