import { z } from 'zod';
import { STOCK_TX_TYPES, type StockTxType } from '../enums/index.js';
import { PaginationSchema, SPK_PAGE_SIZES } from './spks.js';

/**
 * TASK-304 (specs/design.md 5.41, REQ-INV-007, REQ-INV-008, DEC-180): the stock card of a part and its
 * export. Quantities and costs travel as text, as PostgreSQL NUMERIC returns them.
 */

export const STOCK_TX_LABELS: Readonly<Record<StockTxType, string>> = {
  OB: 'Opening balance',
  GR: 'Goods Receipt',
  GRC: 'GR correction',
  GI: 'Goods issue',
  GIR: 'Issue reversal',
  SA: 'Stock opname',
};

/** DEC-180 (3): the columns of the file that can be chosen, in the order of the panel. */
export const STOCK_CARD_COLUMNS = [
  'document',
  'spk',
  'vehicle',
  'in',
  'out',
  'user',
  'unitCost',
  'averageCost',
] as const;
export type StockCardColumn = (typeof STOCK_CARD_COLUMNS)[number];

export const STOCK_CARD_COLUMN_LABELS: Readonly<Record<StockCardColumn, string>> = {
  document: 'Document',
  spk: 'SPK',
  vehicle: 'Vehicle',
  in: 'In',
  out: 'Out',
  user: 'User',
  unitCost: 'Unit cost',
  averageCost: 'Average cost',
};

/** The columns that are on at first: all but the two costs. */
export const STOCK_CARD_FIRST_COLUMNS: readonly StockCardColumn[] = STOCK_CARD_COLUMNS.filter(
  (column) => column !== 'unitCost' && column !== 'averageCost',
);

/** DEC-180 (5): the movements one export holds at most. */
export const STOCK_CARD_EXPORT_MAX = 10_000;

export const STOCK_CARD_EXPORT_FORMATS = ['xlsx', 'csv'] as const;
export type StockCardExportFormat = (typeof STOCK_CARD_EXPORT_FORMATS)[number];
export const STOCK_CARD_SCOPES = ['part', 'category', 'all'] as const;
export type StockCardScope = (typeof STOCK_CARD_SCOPES)[number];

export const STOCK_CARD_MESSAGES = {
  date: 'Enter a date from 2000 to 2100.',
  dateOrder: 'The From date must be on or before the To date.',
  pageSize: 'Choose 10, 20, 50 or 100 per page.',
  scope: 'Choose one part, one category or all parts.',
  noType: 'Choose at least one transaction type.',
  noCategory: 'No part has this category.',
  tooLarge:
    'Choose a shorter period, fewer types or one part: an export holds at most 10.000 movements.',
} as const;

const day = z.iso
  .date({ error: STOCK_CARD_MESSAGES.date, abort: true })
  .refine((value) => value >= '2000-01-01' && value <= '2100-12-31', {
    error: STOCK_CARD_MESSAGES.date,
  });

/** WIB calendar days of the posting (NFR-14); without one the period is open on that side. */
const period = { from: day.optional(), to: day.optional() };
const datesInOrder = (query: { from?: string | undefined; to?: string | undefined }) =>
  !query.from || !query.to || query.from <= query.to;
const dateOrder = { error: STOCK_CARD_MESSAGES.dateOrder, path: ['to'] };

/** REQ-INV-007: one page of the stock card. */
export const StockCardQuerySchema = z
  .object({
    ...period,
    page: z.coerce.number().int().positive().default(1),
    pageSize: z.coerce
      .number()
      .int()
      .refine((size) => (SPK_PAGE_SIZES as readonly number[]).includes(size), {
        error: STOCK_CARD_MESSAGES.pageSize,
      })
      .default(20),
  })
  .refine(datesInOrder, dateOrder);
export type StockCardQuery = z.infer<typeof StockCardQuerySchema>;

/** 'GIR,GI' → ['GI', 'GIR']: a list in a query string, in the order of the known codes. */
const listOf = <T extends string>(known: readonly T[], least: number, error: string) =>
  z
    .string()
    .transform((text) => (text === '' ? [] : text.split(',')))
    .pipe(z.array(z.enum(known)).min(least, { error }))
    .transform((chosen) => known.filter((code) => chosen.includes(code)));

/** REQ-INV-008: what the export holds. A part or a category comes with its own scope only. */
export const StockCardExportQuerySchema = z
  .object({
    ...period,
    scope: z.enum(STOCK_CARD_SCOPES, { error: STOCK_CARD_MESSAGES.scope }),
    partId: z.coerce.number().int().positive().optional(),
    category: z.string().min(1).max(60).optional(),
    types: listOf(STOCK_TX_TYPES, 1, STOCK_CARD_MESSAGES.noType),
    columns: listOf(STOCK_CARD_COLUMNS, 0, ''),
    format: z.enum(STOCK_CARD_EXPORT_FORMATS),
  })
  .refine(datesInOrder, dateOrder)
  .refine(
    ({ scope, partId, category }) =>
      (scope === 'part') === (partId !== undefined) &&
      (scope === 'category') === (category !== undefined),
    { error: STOCK_CARD_MESSAGES.scope, path: ['scope'] },
  );
export type StockCardExportQuery = z.infer<typeof StockCardExportQuerySchema>;

export const StockCardSchema = z.object({
  id: z.number().int(),
  /** The WIB day of the posting. */
  date: z.string(),
  type: z.enum(STOCK_TX_TYPES),
  documentNumber: z.string(),
  /** The SPK and the vehicle of an issue or its reversal, else null. */
  spk: z.object({ id: z.number().int(), number: z.string() }).nullable(),
  vehicle: z.object({ id: z.number().int(), plate: z.string() }).nullable(),
  qtyIn: z.string(),
  qtyOut: z.string(),
  balanceAfter: z.string(),
  userName: z.string(),
});
export type StockCard = z.infer<typeof StockCardSchema>;

export const StockCardsResponseSchema = z.object({
  cards: z.array(StockCardSchema),
  pagination: PaginationSchema,
});
export type StockCardsResponse = z.infer<typeof StockCardsResponseSchema>;
