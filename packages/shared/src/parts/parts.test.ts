import { describe, expect, it } from 'vitest';
import { categoryFrom, categoryList, isBelowReorder, partStatus, typedQuantity } from './index.js';

const part = (quantity: string, reorderPoint: string, isActive = true) => ({
  quantity,
  reorderPoint,
  isActive,
});

describe('REQ-INV-001 parts: the status of a part (DEC-178)', () => {
  it.each([
    ['14', '5', 'OK'],
    ['4', '4', 'Low'],
    ['3', '0', 'OK'],
    ['0', '0', 'Out of stock'],
    ['0', '5', 'Out of stock'],
    ['2.50', '2.50', 'Low'],
    ['10.00', '9.00', 'OK'],
  ])('quantity %s with reorder point %s is %s', (quantity, reorderPoint, status) => {
    expect(partStatus(part(quantity, reorderPoint))).toBe(status);
  });

  it('an inactive part is Inactive, whatever its quantity', () => {
    expect(partStatus(part('0', '5', false))).toBe('Inactive');
  });

  it('DEC-178 (8) a reorder point of 0 is none: only a set one counts as below', () => {
    expect(isBelowReorder(part('0', '5'))).toBe(true);
    expect(isBelowReorder(part('4', '4'))).toBe(true);
    expect(isBelowReorder(part('0', '0'))).toBe(false);
    expect(isBelowReorder(part('5', '4'))).toBe(false);
    expect(isBelowReorder(part('0', '5', false))).toBe(false);
  });
});

describe('REQ-INV-001 parts: the category (DEC-178 (5))', () => {
  const known = ['Filter', 'Oil', 'Ban dalam'];

  it('takes the known spelling when only capitals and spaces differ', () => {
    expect(categoryFrom(' oil ', known)).toBe('Oil');
    expect(categoryFrom('BAN  DALAM', known)).toBe('Ban dalam');
  });

  it('keeps a new category as typed, and an exact match before one in other capitals', () => {
    expect(categoryFrom('Radiator', known)).toBe('Radiator');
    expect(categoryFrom('REM', ['Rem', 'REM'])).toBe('REM');
  });

  it('lists the five defaults, then those in use, without doubles', () => {
    expect(categoryList(['oil', 'Rem', 'REM'])).toEqual([
      'Filter',
      'Oil',
      'Brake',
      'Clutch',
      'Other',
      'Rem',
    ]);
  });
});

describe('REQ-INV-001 parts: a typed quantity', () => {
  it.each([
    ['2,5', '2.5'],
    [' 12 ', '12'],
    ['', '0'],
    [' ', '0'],
    ['1.000', '1.000'],
    ['1.000,5', '1.000,5'],
    ['-1', '-1'],
    ['abc', 'abc'],
  ])('%j becomes %j', (typed, sent) => {
    expect(typedQuantity(typed)).toBe(sent);
  });
});
