import { parseDecimal, roundHalfUp } from '../money/index.js';

// DEC-177 (6): a part quantity has two decimals. It travels as text, as PostgreSQL NUMERIC returns it.

/** The units of a part; m2 and cm2 are shown as m² and cm². */
export const PART_UNITS = [
  'pcs',
  'set',
  'L',
  'mL',
  'kg',
  'g',
  'm',
  'cm',
  'mm',
  'm2',
  'cm2',
] as const;
export type PartUnit = (typeof PART_UNITS)[number];

/** The unit for a reader. */
export function unitLabel(unit: PartUnit): string {
  return unit.replace('2', '²');
}

const QUANTITY_DECIMALS = 2;
/** At most 8 digits before the point: the column is NUMERIC(10,2). */
const PLAIN_QUANTITY = /^-?\d{1,8}(\.\d{1,2})?$/;

/** pcs and set are counted; every other unit is measured and may have a fraction. */
export function isWholeUnit(unit: PartUnit): boolean {
  return unit === 'pcs' || unit === 'set';
}

/** The quantity as stored, 2 decimals; it may be negative, for a change. */
export function parseQuantity(value: string, unit: PartUnit): string {
  if (!PLAIN_QUANTITY.test(value)) {
    throw new RangeError(`Not a quantity with at most 2 decimals: ${value}`);
  }
  if (isWholeUnit(unit) && !parseDecimal(value).mod(1).eq(0)) {
    throw new RangeError(`A quantity in ${unit} is a whole number: ${value}`);
  }
  return roundHalfUp(value, QUANTITY_DECIMALS);
}

/**
 * A quantity for a reader: 4, 2,5 and 1000. Without a thousands dot, so the checksum of an SPK
 * document that already prints 1000 stays the same.
 */
export function formatQuantity(value: string): string {
  return parseDecimal(value).toFixed().replace('.', ',');
}
