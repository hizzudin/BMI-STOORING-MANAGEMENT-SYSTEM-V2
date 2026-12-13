import { describe, expect, it } from 'vitest';
import { formatQuantity, isWholeUnit, PART_UNITS, type PartUnit, parseQuantity } from './index.js';

// TASK-316 (DEC-177 (6), specs/design.md 5.38): the quantity of a part in its unit.

describe('DEC-177 part quantity', () => {
  it('DEC-177 only pcs and set are counted in whole numbers', () => {
    expect(PART_UNITS.filter(isWholeUnit)).toEqual(['pcs', 'set']);
    expect(PART_UNITS).toHaveLength(11);
  });

  const accepted: [string, PartUnit, string][] = [
    ['2.5', 'L', '2.50'],
    ['4', 'pcs', '4.00'],
    ['4.00', 'pcs', '4.00'],
    ['-1.25', 'kg', '-1.25'],
    ['-0', 'L', '0.00'],
    ['0.10', 'm2', '0.10'],
    ['99999999.99', 'L', '99999999.99'],
  ];
  it.each(accepted)('DEC-177 reads %s %s as %s', (value, unit, expected) => {
    expect(parseQuantity(value, unit)).toBe(expected);
  });

  const refused: [string, PartUnit][] = [
    ['2.5', 'pcs'],
    ['2.5', 'set'],
    ['2.505', 'L'],
    ['2,5', 'L'],
    ['1e3', 'L'],
    ['', 'L'],
    [' 4', 'L'],
    ['ten', 'L'],
    ['NaN', 'L'],
    ['100000000', 'L'],
    ['-100000000', 'L'],
  ];
  it.each(refused)('DEC-177 refuses "%s" %s', (value, unit) => {
    expect(() => parseQuantity(value, unit)).toThrow(RangeError);
  });

  it.each([
    ['4.00', '4'],
    ['2.50', '2,5'],
    ['0.05', '0,05'],
    ['10.00', '10'],
    ['1000.00', '1000'],
    ['-1.50', '-1,5'],
  ])('DEC-177 prints %s as %s', (value, expected) => {
    expect(formatQuantity(value)).toBe(expected);
  });
});
