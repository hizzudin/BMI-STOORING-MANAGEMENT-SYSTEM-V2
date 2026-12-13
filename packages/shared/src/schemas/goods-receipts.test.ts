import { describe, expect, it } from 'vitest';
import {
  GoodsReceiptDraftRequestSchema,
  GoodsReceiptListQuerySchema,
  GoodsReceiptPostRequestSchema,
  GoodsReceiptUpdateRequestSchema,
  GrCorrectionRequestSchema,
} from './goods-receipts.js';

const line = { sku: 'FLT-1', quantity: '10', unitPrice: '85000', expiryDate: null, rack: null };
const draft = {
  receivedDate: '2026-12-13',
  vendorId: null,
  poNumber: null,
  invoiceNumber: null,
  lines: [],
};
const full = { ...draft, vendorId: 3, invoiceNumber: 'INV-1', lines: [line], version: 1 };

/** The path and the sentence of the first problem. */
const problem = (schema: typeof GoodsReceiptPostRequestSchema, value: unknown) => {
  const issue = schema.safeParse(value).error?.issues[0];
  return issue && [issue.path.join('.'), issue.message];
};
const draftLine = (change: Partial<Record<keyof typeof line, unknown>>) =>
  GoodsReceiptDraftRequestSchema.safeParse({ ...draft, lines: [{ ...line, ...change }] });

describe('REQ-INV-004 goods receipt draft request (DEC-179)', () => {
  it('a draft may miss the vendor, the invoice number, the lines, a quantity and a price', () => {
    expect(GoodsReceiptDraftRequestSchema.parse(draft)).toEqual(draft);
    expect(draftLine({ quantity: null, unitPrice: null }).success).toBe(true);
  });

  it('writes the figures as they are stored and an empty text as null', () => {
    const parsed = GoodsReceiptDraftRequestSchema.parse({
      ...draft,
      invoiceNumber: '  ',
      poNumber: ' PO-1 ',
      lines: [{ ...line, quantity: '2.5', unitPrice: '85000.5', rack: ' ' }],
    });
    expect(parsed).toMatchObject({ invoiceNumber: null, poNumber: 'PO-1' });
    expect(parsed.lines[0]).toEqual({
      ...line,
      quantity: '2.50',
      unitPrice: '85000.5000',
      rack: null,
    });
  });

  it.each(['0', '-1', '1000000.01', '1.234', '1,5', 'abc'])('refuses the quantity %s', (value) => {
    expect(draftLine({ quantity: value }).success).toBe(false);
  });

  it.each(['-1', '1000000000.0001', '1.23456', '85,5', 'x'])('refuses the price %s', (value) => {
    expect(draftLine({ unitPrice: value }).success).toBe(false);
  });

  it('accepts the limits', () => {
    expect(draftLine({ quantity: '1000000', unitPrice: '1000000000' }).success).toBe(true);
    expect(draftLine({ quantity: '0.01', unitPrice: '0' }).success).toBe(true);
    expect(draftLine({ expiryDate: '2020-01-01' }).success).toBe(true);
    expect(draftLine({ rack: 'R'.repeat(30) }).success).toBe(true);
    expect(draftLine({ rack: 'R'.repeat(31) }).success).toBe(false);
  });

  it('refuses an impossible date, an unknown key, a long number and 201 lines', () => {
    const refuses = (change: object) =>
      expect(GoodsReceiptDraftRequestSchema.safeParse({ ...draft, ...change }).success).toBe(false);
    refuses({ receivedDate: '2026-02-30' });
    refuses({ receivedDate: '' });
    refuses({ total: '1' });
    refuses({ poNumber: 'P'.repeat(41) });
    refuses({ invoiceNumber: 'I'.repeat(61) });
    refuses({ lines: Array.from({ length: 201 }, () => line) });
    expect(
      GoodsReceiptDraftRequestSchema.safeParse({
        ...draft,
        lines: Array.from({ length: 200 }, () => line),
      }).success,
    ).toBe(true);
  });

  it('a save carries the version it was read at (NFR-03)', () => {
    expect(GoodsReceiptUpdateRequestSchema.safeParse(draft).success).toBe(false);
    expect(GoodsReceiptUpdateRequestSchema.parse({ ...draft, version: 2 }).version).toBe(2);
  });
});

describe('REQ-INV-004 posting request (DEC-179)', () => {
  it('is complete without a PO number, an expiry date and a rack', () => {
    expect(GoodsReceiptPostRequestSchema.safeParse(full).success).toBe(true);
    expect(
      GoodsReceiptPostRequestSchema.safeParse({ ...full, lines: [{ ...line, unitPrice: '0' }] })
        .success,
    ).toBe(true);
  });

  it('names each field that is missing', () => {
    const of = (change: object) => problem(GoodsReceiptPostRequestSchema, { ...full, ...change });
    expect(of({ vendorId: null })).toEqual(['vendorId', 'Choose a supplier.']);
    expect(of({ invoiceNumber: ' ' })).toEqual([
      'invoiceNumber',
      'Enter the invoice or delivery note number.',
    ]);
    expect(of({ lines: [] })).toEqual(['lines', 'Add at least one item.']);
    expect(of({ lines: [{ ...line, quantity: null }] })).toEqual([
      'lines.0.quantity',
      'Enter a quantity.',
    ]);
    expect(of({ lines: [line, { ...line, unitPrice: null }] })).toEqual([
      'lines.1.unitPrice',
      'Enter a unit price; 0 for a free part.',
    ]);
  });
});

describe('REQ-INV-005 correction request (DEC-177, DEC-179)', () => {
  const correction = {
    lineId: 7,
    quantity: '0',
    unitPrice: '85000',
    reason: 'Never delivered',
    invoiceFileId: null,
    version: 2,
  };

  it('a quantity can be corrected to 0, with a reason', () => {
    expect(GrCorrectionRequestSchema.parse(correction).quantity).toBe('0.00');
    expect(GrCorrectionRequestSchema.safeParse({ ...correction, quantity: '-1' }).success).toBe(
      false,
    );
    expect(GrCorrectionRequestSchema.safeParse({ ...correction, reason: ' ' }).success).toBe(false);
    expect(
      GrCorrectionRequestSchema.safeParse({ ...correction, reason: 'r'.repeat(501) }).success,
    ).toBe(false);
  });
});

describe('REQ-INV-004 the list query', () => {
  it('starts at page 1 with 20 rows', () => {
    expect(GoodsReceiptListQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 });
    expect(GoodsReceiptListQuerySchema.parse({ q: ' gr-1 ', page: '2' })).toEqual({
      q: 'gr-1',
      page: 2,
      pageSize: 20,
    });
    expect(GoodsReceiptListQuerySchema.safeParse({ pageSize: '7' }).success).toBe(false);
  });
});
