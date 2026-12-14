import { describe, expect, it } from 'vitest';
import {
  STOCK_CARD_COLUMNS,
  STOCK_CARD_FIRST_COLUMNS,
  STOCK_CARD_MESSAGES,
  StockCardExportQuerySchema,
  StockCardQuerySchema,
} from './stock-cards.js';

// TASK-304 (specs/design.md 5.41, REQ-INV-007, REQ-INV-008, DEC-180).

const asked = { scope: 'all', types: 'GI', columns: '', format: 'xlsx' };
const problem = (schema: typeof StockCardExportQuerySchema, change: Record<string, unknown>) =>
  schema.safeParse({ ...asked, ...change }).error?.issues[0]?.message;

describe('REQ-INV-007 the query of the stock card', () => {
  it('opens with every movement, 20 on a page', () => {
    expect(StockCardQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 });
    expect(
      StockCardQuerySchema.parse({
        from: '2026-12-01',
        to: '2026-12-01',
        page: '2',
        pageSize: '10',
      }),
    ).toEqual({ from: '2026-12-01', to: '2026-12-01', page: 2, pageSize: 10 });
  });

  it.each(['2026-13-01', '2026-02-30', '1999-12-31', '2101-01-01', '9999-12-31', '01-12-2026', ''])(
    'refuses the date %s',
    (from) => {
      expect(StockCardQuerySchema.safeParse({ from }).error?.issues[0]?.message).toBe(
        STOCK_CARD_MESSAGES.date,
      );
    },
  );

  it('refuses a From date after the To date', () => {
    const result = StockCardQuerySchema.safeParse({ from: '2026-12-02', to: '2026-12-01' });
    expect(result.error?.issues[0]?.message).toBe(
      'The From date must be on or before the To date.',
    );
  });
});

describe('REQ-INV-008 the query of the export', () => {
  it('reads the types and columns as lists in the order of the file', () => {
    const query = StockCardExportQuerySchema.parse({
      ...asked,
      types: 'GIR,GI,GI',
      columns: 'user,document',
    });
    expect(query.types).toEqual(['GI', 'GIR']);
    expect(query.columns).toEqual(['document', 'user']);
    expect(StockCardExportQuerySchema.parse(asked).columns).toEqual([]);
  });

  it('refuses no type, an unknown type and an unknown column', () => {
    expect(problem(StockCardExportQuerySchema, { types: '' })).toBe(STOCK_CARD_MESSAGES.noType);
    expect(problem(StockCardExportQuerySchema, { types: 'GI,XX' })).toBeDefined();
    expect(problem(StockCardExportQuerySchema, { columns: 'price' })).toBeDefined();
    expect(problem(StockCardExportQuerySchema, { format: 'pdf' })).toBeDefined();
  });

  it('asks for the part or the category of its scope, and for nothing else', () => {
    expect(StockCardExportQuerySchema.parse({ ...asked, scope: 'part', partId: '7' }).partId).toBe(
      7,
    );
    expect(
      StockCardExportQuerySchema.parse({ ...asked, scope: 'category', category: 'Oil' }).category,
    ).toBe('Oil');
    for (const change of [
      { scope: 'part' },
      { scope: 'category' },
      { scope: 'all', partId: '7' },
      { scope: 'all', category: 'Oil' },
      { scope: 'part', partId: '7', category: 'Oil' },
    ]) {
      expect(problem(StockCardExportQuerySchema, change)).toBeDefined();
    }
  });

  it('starts with every column but the two costs (DEC-180 (3))', () => {
    expect(STOCK_CARD_COLUMNS.filter((c) => !STOCK_CARD_FIRST_COLUMNS.includes(c))).toEqual([
      'unitCost',
      'averageCost',
    ]);
  });
});
