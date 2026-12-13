import {
  GoodsReceiptDraftRequestSchema,
  GoodsReceiptPostRequestSchema,
  isWholeUnit,
  lineTotal,
  parseDecimal,
  priceProblem,
  receiptTotal,
  typedPrice,
  typedQuantity,
  unitLabel,
  type GoodsReceipt,
  type GoodsReceiptDraftRequest,
  type GoodsReceiptPostRequest,
  type PartListItem,
  type PartUnit,
} from '@bmi/shared';

/** One line of the form; everything stays as typed until it is sent. */
export interface ReceiptLineDraft {
  key: number;
  sku: string;
  partName: string;
  unit: PartUnit;
  quantity: string;
  unitPrice: string;
  expiryDate: string;
  /** DEC-179 (6): the rack a person typed or the draft keeps; null follows the rack of the part. */
  rack: string | null;
  partRack: string | null;
}

export interface ReceiptDraft {
  receivedDate: string;
  vendorId: string;
  poNumber: string;
  invoiceNumber: string;
  lines: ReceiptLineDraft[];
}

/** A sentence per field: `vendorId`, `lines`, or `<key of the line>.quantity`. */
export type Problems = Record<string, string>;

/**
 * A stored figure in a field: the plain number with a decimal comma (specs/design.md 5.39). Three
 * decimals get a fourth, because 48000,125 reads as a thousands separator (`priceProblem`).
 */
export function plainFigure(figure: string | null): string {
  const plain = figure === null ? '' : parseDecimal(figure).toFixed().replace('.', ',');
  return /,\d{3}$/.test(plain) ? `${plain}0` : plain;
}

/** A typed quantity for a request; blank is not known yet. */
export const quantityOf = (text: string) => (text.trim() === '' ? null : typedQuantity(text));

/** The same rule and words as the API: pcs and set are counted. */
export function wholeProblem(sku: string, unit: PartUnit, text: string): string | null {
  const typed = quantityOf(text);
  const fraction = typed !== null && /^\d+\.\d*[1-9]\d*$/.test(typed);
  return isWholeUnit(unit) && fraction
    ? `${sku} is counted in ${unitLabel(unit)}: enter a whole number.`
    : null;
}

/** What a line counts for while it is typed; an unreadable figure counts 0. */
export function figuresOf({ quantity, unitPrice }: { quantity: string; unitPrice: string }) {
  const readable = (value: string | null) =>
    value !== null && /^\d{1,10}(\.\d+)?$/.test(value) ? value : null;
  return {
    quantity: readable(quantityOf(quantity)),
    unitPrice: priceProblem(unitPrice) === null ? readable(typedPrice(unitPrice)) : null,
  };
}

export const totalOfLine = (line: ReceiptLineDraft) => lineTotal(figuresOf(line));
export const totalOf = (draft: ReceiptDraft) => receiptTotal(draft.lines.map(figuresOf));

export const lineOfPart = (part: PartListItem, key: number): ReceiptLineDraft => ({
  key,
  sku: part.sku,
  partName: part.name,
  unit: part.unit,
  quantity: '',
  unitPrice: '',
  expiryDate: '',
  rack: null,
  partRack: part.rack,
});

export const draftOfReceipt = (receipt: GoodsReceipt): ReceiptDraft => ({
  receivedDate: receipt.receivedDate,
  vendorId: receipt.vendor ? String(receipt.vendor.id) : '',
  poNumber: receipt.poNumber ?? '',
  invoiceNumber: receipt.invoiceNumber ?? '',
  lines: receipt.lines.map((line) => ({
    key: line.id,
    sku: line.sku,
    partName: line.partName,
    unit: line.unit,
    quantity: plainFigure(line.quantity),
    unitPrice: plainFigure(line.unitPrice),
    expiryDate: line.expiryDate ?? '',
    rack: line.rack,
    partRack: line.partRack,
  })),
});

const fieldsOf = (draft: ReceiptDraft) => ({
  receivedDate: draft.receivedDate,
  vendorId: draft.vendorId === '' ? null : Number(draft.vendorId),
  poNumber: draft.poNumber,
  invoiceNumber: draft.invoiceNumber.trim() === '' ? null : draft.invoiceNumber,
  lines: draft.lines.map((line) => ({
    sku: line.sku,
    quantity: quantityOf(line.quantity),
    unitPrice: typedPrice(line.unitPrice),
    expiryDate: line.expiryDate === '' ? null : line.expiryDate,
    // A rack that only says where the part is already is not a change.
    rack: line.rack?.trim() === (line.partRack ?? '') ? null : line.rack,
  })),
});

interface Issue {
  path: PropertyKey[];
  message: string;
}

function problemsOf(draft: ReceiptDraft, issues: readonly Issue[]): Problems {
  const problems: Problems = {};
  for (const { path, message } of issues) {
    const [field, index, part] = path;
    const line = typeof index === 'number' ? draft.lines[index] : undefined;
    problems[line ? `${line.key}.${String(part)}` : String(field)] ??= message;
  }
  // What only the text as typed shows: a thousands point, and a fraction of a counted part.
  for (const line of draft.lines) {
    const price = priceProblem(line.unitPrice);
    if (price) problems[`${line.key}.unitPrice`] = price;
    const whole = wholeProblem(line.sku, line.unit, line.quantity);
    if (whole) problems[`${line.key}.quantity`] = whole;
  }
  return problems;
}

type Checked<T> = { ok: true; data: T } | { ok: false; problems: Problems };

function checked<T>(
  draft: ReceiptDraft,
  parsed: { data?: T; error?: { issues: readonly Issue[] } },
): Checked<T> {
  const problems = problemsOf(draft, parsed.error?.issues ?? []);
  return parsed.data === undefined || Object.keys(problems).length > 0
    ? { ok: false, problems }
    : { ok: true, data: parsed.data };
}

/** DEC-179 (1): a draft may miss its figures, but what is typed must be readable. */
export const draftRequest = (draft: ReceiptDraft): Checked<GoodsReceiptDraftRequest> =>
  checked(draft, GoodsReceiptDraftRequestSchema.safeParse(fieldsOf(draft)));

/** Post receipt asks for everything. */
export const postRequest = (
  draft: ReceiptDraft,
  version: number,
): Checked<GoodsReceiptPostRequest> =>
  checked(draft, GoodsReceiptPostRequestSchema.safeParse({ ...fieldsOf(draft), version }));
