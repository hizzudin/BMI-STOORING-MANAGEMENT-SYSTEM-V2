import { z } from 'zod';
import { STOCK_TX_TYPES } from '../enums/index.js';
import { parseDecimal } from '../money/index.js';
import { PART_STATUSES } from '../parts/index.js';
import { PART_UNITS, parseQuantity, type PartUnit } from '../quantity/index.js';

/**
 * TASK-302 (specs/design.md 5.39, REQ-INV-001 to REQ-INV-003, DEC-178): the parts master. Quantities
 * and costs travel as text, as PostgreSQL NUMERIC returns them; no request carries stock or cost.
 */

/** What may be done on Inventory. */
export const PARTS_PAGE_ACTIONS = ['create', 'receive'] as const;
export type PartsPageAction = (typeof PARTS_PAGE_ACTIONS)[number];

/** What may be done to one part. */
export const PART_ACTIONS = ['edit', 'deactivate', 'activate'] as const;
export type PartAction = (typeof PART_ACTIONS)[number];

/** The rows of the small stock card and of Used on. */
export const PART_LATEST_ROWS = 10;

const optionalText = (max: number, error: string) =>
  z
    .string()
    .trim()
    .max(max, { error })
    .nullable()
    .overwrite((text) => (text === '' ? null : text));

const fields = {
  // Checked before capitals: the dotless ı would become a plain I.
  sku: z
    .string()
    .trim()
    .min(1, { error: 'Enter a SKU.' })
    .max(40, { error: 'A SKU has at most 40 characters.' })
    .regex(/^[A-Za-z0-9][A-Za-z0-9-]*$/, {
      error: 'Use letters, digits and hyphens in the SKU, with a letter or digit first.',
    })
    .toUpperCase(),
  name: z
    .string()
    .trim()
    .min(1, { error: 'Enter a name.' })
    .max(150, { error: 'A name has at most 150 characters.' }),
  category: z
    .string()
    .trim()
    .min(1, { error: 'Choose or type a category.' })
    .max(60, { error: 'A category has at most 60 characters.' }),
  unit: z.enum(PART_UNITS, { error: 'Choose a unit from the list.' }),
  brand: optionalText(80, 'A brand has at most 80 characters.'),
  reorderPoint: z.string(),
  rack: optionalText(30, 'A rack has at most 30 characters.'),
};

const version = z
  .number({ error: 'Reload the part before saving it again.' })
  .int({ error: 'Reload the part before saving it again.' })
  .positive({ error: 'Reload the part before saving it again.' });

/** DEC-177: why a reorder point does not fit its unit, or null. */
function reorderPointProblem(value: string, unit: PartUnit): string | null {
  let plain: string;
  try {
    plain = parseQuantity(value, 'L');
  } catch {
    return 'Enter the reorder point as a plain number with at most 2 decimals, such as 1000 or 2,5.';
  }
  if (parseDecimal(plain).lt(0)) return 'The reorder point is zero or more.';
  try {
    parseQuantity(value, unit);
  } catch {
    return `The reorder point in ${unit} is a whole number.`;
  }
  return null;
}

/** Checks the reorder point in the unit of the same request and writes it as it is stored. */
function checkReorderPoint<T extends { unit: PartUnit; reorderPoint: string }>(
  request: T,
  ctx: z.RefinementCtx<T>,
): void {
  const message = reorderPointProblem(request.reorderPoint, request.unit);
  if (message) {
    ctx.addIssue({ code: 'custom', path: ['reorderPoint'], message, continue: false });
  }
}
const asStored = <T extends { unit: PartUnit; reorderPoint: string }>(request: T): T => ({
  ...request,
  reorderPoint: parseQuantity(request.reorderPoint, request.unit),
});

/** REQ-INV-002: Add part. Strict, so a quantity or a cost in it is refused. */
export const PartRequestSchema = z
  .strictObject(fields)
  .superRefine(checkReorderPoint)
  .overwrite(asStored);
export type PartRequest = z.infer<typeof PartRequestSchema>;

/** REQ-INV-002: Edit part, with its reason and the version on the screen (NFR-03). */
export const PartUpdateRequestSchema = z
  .strictObject({
    ...fields,
    version,
    reason: z
      .string()
      .trim()
      .min(1, { error: 'Give a reason for the change.' })
      .max(500, { error: 'A reason has at most 500 characters.' }),
  })
  .superRefine(checkReorderPoint)
  .overwrite(asStored);
export type PartUpdateRequest = z.infer<typeof PartUpdateRequestSchema>;

/** Deactivate and Activate part. */
export const PartStatusRequestSchema = z.strictObject({ version });
export type PartStatusRequest = z.infer<typeof PartStatusRequestSchema>;

export const PartSchema = z.object({
  id: z.number().int(),
  sku: z.string(),
  name: z.string(),
  category: z.string().nullable(),
  unit: z.enum(PART_UNITS),
  brand: z.string().nullable(),
  quantity: z.string(),
  reorderPoint: z.string(),
  averageCost: z.string(),
  rack: z.string().nullable(),
  status: z.enum(PART_STATUSES),
  isActive: z.boolean(),
  version: z.number().int(),
  allowedActions: z.array(z.enum(PART_ACTIONS)),
});
export type Part = z.infer<typeof PartSchema>;

/** The answer of every write. */
export const PartResponseSchema = z.object({ part: PartSchema });
export type PartResponse = z.infer<typeof PartResponseSchema>;

/** A row of the list has no actions: what blocks a deactivation is read for one part at a time. */
export const PartListItemSchema = PartSchema.omit({ allowedActions: true });
export type PartListItem = z.infer<typeof PartListItemSchema>;

export const PartListResponseSchema = z.object({
  parts: z.array(PartListItemSchema),
  /** Active parts only (specs/design.md 5.39 (b)). */
  summary: z.object({
    active: z.number().int(),
    belowReorder: z.number().int(),
    outOfStock: z.number().int(),
    stockValue: z.string(),
  }),
  categories: z.array(z.string()),
  allowedActions: z.array(z.enum(PARTS_PAGE_ACTIONS)),
});
export type PartListResponse = z.infer<typeof PartListResponseSchema>;

export const PartUsedOnSchema = z.object({
  spkId: z.number().int(),
  spkNumber: z.string(),
  vehicleId: z.number().int(),
  licensePlate: z.string(),
  /** Issued less returned. */
  quantity: z.string(),
  /** The WIB day of the last issue. */
  date: z.string(),
});
export type PartUsedOn = z.infer<typeof PartUsedOnSchema>;

export const PartDetailResponseSchema = z.object({
  part: PartSchema,
  /** Why SKU and unit are locked, or null. */
  lock: z.string().nullable(),
  /** Why the part cannot be deactivated, or null. */
  deactivateBlock: z.string().nullable(),
  categories: z.array(z.string()),
  usedOn: z.object({ total: z.number().int(), rows: z.array(PartUsedOnSchema) }),
});
export type PartDetailResponse = z.infer<typeof PartDetailResponseSchema>;

export const PartCardSchema = z.object({
  id: z.number().int(),
  /** The WIB day. */
  date: z.string(),
  type: z.enum(STOCK_TX_TYPES),
  documentNumber: z.string(),
  qtyIn: z.string(),
  qtyOut: z.string(),
  balanceAfter: z.string(),
});
export type PartCard = z.infer<typeof PartCardSchema>;

export const PartStockCardsResponseSchema = z.object({
  total: z.number().int(),
  cards: z.array(PartCardSchema),
});
export type PartStockCardsResponse = z.infer<typeof PartStockCardsResponseSchema>;
