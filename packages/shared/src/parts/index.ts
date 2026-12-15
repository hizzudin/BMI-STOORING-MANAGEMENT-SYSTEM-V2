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

export interface LowStockNoticePart {
  id: number;
  name: string;
  sku: string;
  quantity: string;
  unit: PartUnit;
  reorderPoint: string;
}

/**
 * TASK-305 (specs/design.md 5.42, REQ-INV-009, DEC-181): the Low Stock notice and the part page it opens.
 * The quantity is the one after the movement (or the current one on a part write or Go live); the unit is
 * always printed, pcs included, and the numbers follow NFR-09.
 */
export function lowStockNotice(part: LowStockNoticePart): {
  title: string;
  body: string;
  link: string;
} {
  const withUnit = (value: string) => `${formatNumber(value)} ${unitLabel(part.unit)}`;
  return {
    title: `Low stock: ${part.name}`,
    body: `SKU: ${part.sku} · Quantity: ${withUnit(part.quantity)} · Reorder point: ${withUnit(part.reorderPoint)}`,
    link: `/inventory/${part.id}`,
  };
}
