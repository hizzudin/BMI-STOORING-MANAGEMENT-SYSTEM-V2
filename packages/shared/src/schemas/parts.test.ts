import { describe, expect, it } from 'vitest';
import { PartRequestSchema, PartUpdateRequestSchema } from './parts.js';

const request = {
  sku: ' flt-oil-01 ',
  name: ' Oil filter ',
  category: ' Filter ',
  unit: 'pcs',
  brand: ' Sakura ',
  reorderPoint: '5',
  rack: ' A-12 ',
};

const issues = (
  change: Record<string, unknown>,
  schema: typeof PartRequestSchema | typeof PartUpdateRequestSchema = PartRequestSchema,
) =>
  (schema.safeParse({ ...request, ...change }).error?.issues ?? []).map(({ path, message }) => ({
    field: path.join('.'),
    message,
  }));

describe('REQ-INV-001 parts: the request', () => {
  it('trims the texts, writes the SKU in capitals and the reorder point with 2 decimals', () => {
    expect(PartRequestSchema.parse(request)).toEqual({
      sku: 'FLT-OIL-01',
      name: 'Oil filter',
      category: 'Filter',
      unit: 'pcs',
      brand: 'Sakura',
      reorderPoint: '5.00',
      rack: 'A-12',
    });
  });

  it('a blank brand or rack is none', () => {
    expect(PartRequestSchema.parse({ ...request, brand: '  ', rack: null })).toMatchObject({
      brand: null,
      rack: null,
    });
  });

  it.each([
    ['', 'Enter a SKU.'],
    ['-X', 'Use letters, digits and hyphens in the SKU, with a letter or digit first.'],
    ['flt oil', 'Use letters, digits and hyphens in the SKU, with a letter or digit first.'],
    // Checked before capitals: the dotless ı would become a plain I.
    ['flt-oıl', 'Use letters, digits and hyphens in the SKU, with a letter or digit first.'],
    ['A'.repeat(41), 'A SKU has at most 40 characters.'],
  ])('DEC-178 (4) refuses the SKU %j', (sku, message) => {
    expect(issues({ sku })[0]).toEqual({ field: 'sku', message });
  });

  it('refuses a blank or a long name, category and reason with one sentence each', () => {
    expect(issues({ name: ' ' })[0]?.message).toBe('Enter a name.');
    expect(issues({ name: 'x'.repeat(151) })[0]?.message).toBe(
      'A name has at most 150 characters.',
    );
    expect(issues({ category: ' ' })[0]?.message).toBe('Choose or type a category.');
    expect(issues({ category: 'x'.repeat(61) })[0]?.message).toBe(
      'A category has at most 60 characters.',
    );
    const update = { version: 3, reason: ' ' };
    expect(issues(update, PartUpdateRequestSchema)[0]).toEqual({
      field: 'reason',
      message: 'Give a reason for the change.',
    });
  });

  it('DEC-177 reads the reorder point in the unit of the same request', () => {
    expect(PartRequestSchema.parse({ ...request, unit: 'L', reorderPoint: '2.5' })).toMatchObject({
      unit: 'L',
      reorderPoint: '2.50',
    });
    expect(issues({ reorderPoint: '2.5' })).toEqual([
      { field: 'reorderPoint', message: 'The reorder point in pcs is a whole number.' },
    ]);
  });

  it.each(['2.505', '1.000', '1.000,5', 'abc', ''])(
    'refuses %j as a reorder point in L',
    (reorderPoint) => {
      expect(issues({ unit: 'L', reorderPoint })).toEqual([
        {
          field: 'reorderPoint',
          message:
            'Enter the reorder point as a plain number with at most 2 decimals, such as 1000 or 2,5.',
        },
      ]);
    },
  );

  it('refuses a negative reorder point', () => {
    expect(issues({ reorderPoint: '-1' })).toEqual([
      { field: 'reorderPoint', message: 'The reorder point is zero or more.' },
    ]);
  });

  it('REQ-INV-002 refuses a quantity or an average cost: stock enters through a document', () => {
    expect(issues({ quantity: '5' })).toHaveLength(1);
    expect(issues({ averageCost: '100' })).toHaveLength(1);
  });
});
