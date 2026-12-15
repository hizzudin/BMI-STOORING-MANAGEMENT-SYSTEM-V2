import { describe, expect, it } from 'vitest';
import {
  categoryFrom,
  categoryList,
  isBelowReorder,
  lowStockNotice,
  partStatus,
  quantityText,
  typedQuantity,
} from './index.js';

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

describe('REQ-INV-001 NFR-09 parts: a quantity for a reader', () => {
  it.each([
    ['14.00', 'pcs', '14'],
    ['1250.00', 'pcs', '1.250'],
    ['12500.00', 'mL', '12.500 mL'],
    ['2.50', 'm2', '2,5 m²'],
    ['0.00', 'L', '0 L'],
    ['3.00', 'set', '3 set'],
  ] as const)('%s in %s reads %s', (quantity, unit, text) => {
    expect(quantityText(quantity, unit)).toBe(text);
  });
});

describe('REQ-INV-009 lowStockNotice: the title, body and link (DEC-181, DEC-182)', () => {
  const notice = (overrides: Partial<Parameters<typeof lowStockNotice>[0]> = {}) =>
    lowStockNotice({
      id: 12,
      name: 'Oil filter',
      sku: 'FLT-OIL-01',
      quantity: '3.00',
      unit: 'pcs',
      reorderPoint: '5.00',
      ...overrides,
    });

  it('REQ-INV-009 names the part, its SKU, the quantity with its unit, the reorder point and the part page', () => {
    expect(notice()).toEqual({
      title: 'Low stock: Oil filter',
      body: 'SKU: FLT-OIL-01 · Quantity: 3 pcs · Reorder point: 5 pcs',
      link: '/inventory/12',
    });
  });

  it('REQ-INV-009 prints pcs with its unit, a decimal comma and a thousands dot, and the stored reorder point', () => {
    expect(notice({ quantity: '2.50', unit: 'L', reorderPoint: '1250.00' })).toMatchObject({
      body: 'SKU: FLT-OIL-01 · Quantity: 2,5 L · Reorder point: 1.250 L',
    });
    expect(notice({ reorderPoint: '5.00' }).body).toContain('Reorder point: 5 pcs');
  });

  it('REQ-INV-009 prints m² and cm² through unitLabel', () => {
    expect(notice({ quantity: '2.00', unit: 'm2', reorderPoint: '3.00' }).body).toContain(
      'Quantity: 2 m² · Reorder point: 3 m²',
    );
    expect(notice({ quantity: '2.00', unit: 'cm2', reorderPoint: '3.00' }).body).toContain(
      'Quantity: 2 cm² · Reorder point: 3 cm²',
    );
  });

  it('REQ-INV-009 keeps a 150-character name and a numeric id link', () => {
    const name = 'N'.repeat(150);
    const result = notice({ name, id: 987654 });
    expect(result.title).toBe(`Low stock: ${name}`);
    expect(result.link).toBe('/inventory/987654');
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
