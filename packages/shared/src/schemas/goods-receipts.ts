import { z } from 'zod';
import { parseDecimal, toAverageCost } from '../money/index.js';
import { PART_UNITS, parseQuantity } from '../quantity/index.js';
import { MAX_RECEIPT_LINES, MAX_RECEIPT_QUANTITY, unitPriceProblem } from '../receipts/index.js';
import { StoredFileSchema } from './files.js';
import { PaginationSchema, SPK_PAGE_SIZES } from './spks.js';

/**
 * TASK-303 (specs/design.md 5.40, REQ-INV-004, REQ-INV-005, DEC-177, DEC-179): Goods Receipt and GR
 * correction. Quantities and prices travel as text, as PostgreSQL NUMERIC returns them.
 */

/** What may be done on the list of Goods Receipts. */
export const GOODS_RECEIPTS_PAGE_ACTIONS = ['create'] as const;
export type GoodsReceiptsPageAction = (typeof GOODS_RECEIPTS_PAGE_ACTIONS)[number];

/** What may be done to one Goods Receipt. */
export const GOODS_RECEIPT_ACTIONS = ['edit', 'post', 'delete', 'correct'] as const;
export type GoodsReceiptAction = (typeof GOODS_RECEIPT_ACTIONS)[number];

export const GOODS_RECEIPT_STATUSES = ['Draft', 'Posted'] as const;
export type GoodsReceiptStatus = (typeof GOODS_RECEIPT_STATUSES)[number];

const optionalText = (max: number, error: string) =>
  z
    .string()
    .trim()
    .max(max, { error })
    .nullable()
    .overwrite((text) => (text === '' ? null : text));

/** A quantity of any unit; the whole-number rule of pcs and set needs the part (DEC-177). */
function quantityProblem(value: string, allowZero: boolean): string | null {
  let plain: string;
  try {
    plain = parseQuantity(value, 'L');
  } catch {
    return 'Enter the quantity as a plain number with at most 2 decimals, such as 1000 or 2,5.';
  }
  const quantity = parseDecimal(plain);
  if (quantity.gt(MAX_RECEIPT_QUANTITY)) return 'The quantity is at most 1.000.000.';
  if (allowZero) return quantity.lt(0) ? 'The quantity is zero or more.' : null;
  return quantity.lte(0) ? 'The quantity is more than 0.' : null;
}

const checked = (problemOf: (value: string) => string | null, stored: (value: string) => string) =>
  z
    .string()
    .superRefine((value, ctx) => {
      const message = problemOf(value);
      if (message) ctx.addIssue({ code: 'custom', message, continue: false });
    })
    .overwrite(stored);

const quantity = checked(
  (value) => quantityProblem(value, false),
  (value) => parseQuantity(value, 'L'),
);
const correctedQuantity = checked(
  (value) => quantityProblem(value, true),
  (value) => parseQuantity(value, 'L'),
);
const unitPrice = checked(unitPriceProblem, toAverageCost);

const date = (error: string) => z.iso.date({ error });

const line = {
  sku: z.string().min(1).max(40),
  expiryDate: date('Enter the expiry date as a date.').nullable(),
  /** Only a rack that a person typed; null means the rack of the part (DEC-179 (6)). */
  rack: optionalText(30, 'A rack has at most 30 characters.'),
};
const head = {
  receivedDate: date('Enter the date.'),
  poNumber: optionalText(40, 'A PO number has at most 40 characters.'),
};
const INVOICE_TOO_LONG = 'An invoice or delivery note number has at most 60 characters.';
const TOO_MANY_LINES = `A Goods Receipt has at most ${MAX_RECEIPT_LINES} items.`;

const version = z
  .number({ error: 'Reload the Goods Receipt before saving it again.' })
  .int({ error: 'Reload the Goods Receipt before saving it again.' })
  .positive({ error: 'Reload the Goods Receipt before saving it again.' });

const draft = {
  ...head,
  vendorId: z.number().int().positive().nullable(),
  invoiceNumber: optionalText(60, INVOICE_TOO_LONG),
  lines: z
    .array(
      z.strictObject({ ...line, quantity: quantity.nullable(), unitPrice: unitPrice.nullable() }),
    )
    .max(MAX_RECEIPT_LINES, { error: TOO_MANY_LINES }),
};

/** Save draft: what is not known yet may be empty. */
export const GoodsReceiptDraftRequestSchema = z.strictObject(draft);
export type GoodsReceiptDraftRequest = z.infer<typeof GoodsReceiptDraftRequestSchema>;

export const GoodsReceiptUpdateRequestSchema = z.strictObject({ ...draft, version });
export type GoodsReceiptUpdateRequest = z.infer<typeof GoodsReceiptUpdateRequestSchema>;

/** Post receipt: the whole receipt, complete. */
export const GoodsReceiptPostRequestSchema = z.strictObject({
  ...head,
  vendorId: z.number({ error: 'Choose a supplier.' }).int().positive(),
  invoiceNumber: z
    .string({ error: 'Enter the invoice or delivery note number.' })
    .trim()
    .min(1, { error: 'Enter the invoice or delivery note number.' })
    .max(60, { error: INVOICE_TOO_LONG }),
  lines: z
    .array(
      z.strictObject({
        ...line,
        quantity: z.string({ error: 'Enter a quantity.' }).pipe(quantity),
        unitPrice: z.string({ error: 'Enter a unit price; 0 for a free part.' }).pipe(unitPrice),
      }),
    )
    .min(1, { error: 'Add at least one item.' })
    .max(MAX_RECEIPT_LINES, { error: TOO_MANY_LINES }),
  version,
});
export type GoodsReceiptPostRequest = z.infer<typeof GoodsReceiptPostRequestSchema>;

/** Delete draft. */
export const GoodsReceiptVersionRequestSchema = z.strictObject({ version });
export type GoodsReceiptVersionRequest = z.infer<typeof GoodsReceiptVersionRequestSchema>;

/** REQ-INV-005: the figures that should be right, not the difference. */
export const GrCorrectionRequestSchema = z.strictObject({
  lineId: z.number({ error: 'Choose the line to correct.' }).int().positive(),
  quantity: z.string({ error: 'Enter a quantity.' }).pipe(correctedQuantity),
  unitPrice: z.string({ error: 'Enter a unit price; 0 for a free part.' }).pipe(unitPrice),
  reason: z
    .string()
    .trim()
    .min(1, { error: 'Give a reason for the correction.' })
    .max(500, { error: 'A reason has at most 500 characters.' }),
  invoiceFileId: z.number().int().positive().nullable(),
  version,
});
export type GrCorrectionRequest = z.infer<typeof GrCorrectionRequestSchema>;

export const GoodsReceiptListQuerySchema = z.object({
  /** In the GR number, the vendor, the PO number and the invoice number. */
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce
    .number()
    .int()
    .refine((size) => (SPK_PAGE_SIZES as readonly number[]).includes(size), {
      error: 'Choose 10, 20, 50 or 100 per page.',
    })
    .default(20),
});
export type GoodsReceiptListQuery = z.infer<typeof GoodsReceiptListQuerySchema>;

export const GoodsReceiptListItemSchema = z.object({
  id: z.number().int(),
  number: z.string(),
  status: z.enum(GOODS_RECEIPT_STATUSES),
  vendorName: z.string().nullable(),
  poNumber: z.string().nullable(),
  lineCount: z.number().int(),
  /** With the corrections. */
  total: z.string(),
  /** The WIB day of posting. */
  postedDate: z.string().nullable(),
});
export type GoodsReceiptListItem = z.infer<typeof GoodsReceiptListItemSchema>;

export const GoodsReceiptListResponseSchema = z.object({
  receipts: z.array(GoodsReceiptListItemSchema),
  pagination: PaginationSchema,
  allowedActions: z.array(z.enum(GOODS_RECEIPTS_PAGE_ACTIONS)),
});
export type GoodsReceiptListResponse = z.infer<typeof GoodsReceiptListResponseSchema>;

export const GoodsReceiptLineSchema = z.object({
  id: z.number().int(),
  sku: z.string(),
  partName: z.string(),
  unit: z.enum(PART_UNITS),
  /** Quantity, price and total as they are after the corrections. */
  quantity: z.string().nullable(),
  unitPrice: z.string().nullable(),
  total: z.string(),
  expiryDate: z.string().nullable(),
  /** The rack of this line; null while the draft follows the rack of the part. */
  rack: z.string().nullable(),
  partRack: z.string().nullable(),
});
export type GoodsReceiptLine = z.infer<typeof GoodsReceiptLineSchema>;

export const GrCorrectionSchema = z.object({
  id: z.number().int(),
  number: z.string(),
  postedAt: z.string(),
  sku: z.string(),
  partName: z.string(),
  unit: z.enum(PART_UNITS),
  quantityBefore: z.string(),
  quantityAfter: z.string(),
  priceBefore: z.string(),
  priceAfter: z.string(),
  reason: z.string(),
  byName: z.string(),
  file: StoredFileSchema.nullable(),
});
export type GrCorrection = z.infer<typeof GrCorrectionSchema>;

export const GoodsReceiptSchema = z.object({
  id: z.number().int(),
  number: z.string(),
  status: z.enum(GOODS_RECEIPT_STATUSES),
  version: z.number().int(),
  receivedDate: z.string(),
  vendor: z.object({ id: z.number().int(), name: z.string(), isActive: z.boolean() }).nullable(),
  poNumber: z.string().nullable(),
  invoiceNumber: z.string().nullable(),
  total: z.string(),
  posted: z.object({ at: z.string(), byName: z.string() }).nullable(),
  lines: z.array(GoodsReceiptLineSchema),
  /** Newest first. */
  corrections: z.array(GrCorrectionSchema),
  allowedActions: z.array(z.enum(GOODS_RECEIPT_ACTIONS)),
});
export type GoodsReceipt = z.infer<typeof GoodsReceiptSchema>;

/**
 * The answer of every write. It is kept under the idempotency key, so it holds no signed file link;
 * the pages read the receipt itself.
 */
export const GoodsReceiptSavedSchema = GoodsReceiptSchema.pick({
  id: true,
  number: true,
  status: true,
  version: true,
  allowedActions: true,
});
export type GoodsReceiptSaved = z.infer<typeof GoodsReceiptSavedSchema>;
export const GoodsReceiptSavedResponseSchema = z.object({ receipt: GoodsReceiptSavedSchema });
export type GoodsReceiptSavedResponse = z.infer<typeof GoodsReceiptSavedResponseSchema>;

/** The answer of the detail. */
export const GoodsReceiptResponseSchema = z.object({ receipt: GoodsReceiptSchema });
export type GoodsReceiptResponse = z.infer<typeof GoodsReceiptResponseSchema>;
