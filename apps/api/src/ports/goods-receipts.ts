import type { GoodsReceiptStatus, PartUnit } from '@bmi/shared';
import type { AuditGateway } from './accounts.js';
import type { FileGateway } from './files.js';
import type { IdempotencyGateway } from './idempotency.js';
import type { LowStockAlerts } from './low-stock.js';
import type { DocumentNumberGateway } from './numbering.js';
import type { PartGateway } from './parts.js';
import type { StockLedgerGateway } from './stock-ledger.js';
import type { VendorGateway } from './vendors.js';

/** TASK-303 (specs/design.md 5.40, REQ-INV-004, REQ-INV-005): the head of one Goods Receipt. */
export interface ReceiptRow {
  id: number;
  number: string;
  status: GoodsReceiptStatus;
  version: number;
  receivedDate: string;
  vendorId: number | null;
  vendorName: string | null;
  vendorActive: boolean | null;
  poNumber: string | null;
  invoiceNumber: string | null;
  postedAt: Date | null;
  postedByName: string | null;
}

export type ReceiptHead = Pick<
  ReceiptRow,
  'receivedDate' | 'vendorId' | 'poNumber' | 'invoiceNumber'
>;

/** A line as it is stored: what was typed or posted, without its corrections. */
export interface ReceiptLineRow {
  id: number;
  receiptId: number;
  partId: number;
  sku: string;
  partName: string;
  unit: PartUnit;
  partRack: string | null;
  quantity: string | null;
  unitPrice: string | null;
  expiryDate: string | null;
  rack: string | null;
}

export type NewReceiptLine = Pick<
  ReceiptLineRow,
  'sku' | 'quantity' | 'unitPrice' | 'expiryDate' | 'rack'
>;

export interface CorrectionRow {
  id: number;
  number: string;
  receiptId: number;
  lineId: number;
  qtyChange: string;
  /** Null: the price stayed as it was. */
  newUnitPrice: string | null;
  reason: string;
  postedAt: Date;
  byName: string;
  /** The corrected invoice in stored_files. */
  fileId: number | null;
}

export interface NewCorrection {
  number: string;
  lineId: number;
  qtyChange: string;
  newUnitPrice: string | null;
  reason: string;
  postedBy: number;
  postedAt: Date;
  /** The storage key of the corrected invoice. */
  invoiceFile: string | null;
}

/** A stock sheet that counted a part (DEC-177, DEC-179). */
export interface SheetRow {
  number: string;
  kind: 'Opname' | 'Opening';
  approved: boolean;
}

/** A deleted draft is found by none of these. */
export interface ReceiptGateway {
  /** Newest first; `search` is looked for in the number, vendor, PO number and invoice number. */
  page(query: {
    search: string;
    offset: number;
    limit: number;
  }): Promise<{ total: number; rows: ReceiptRow[] }>;
  findById(id: number, options?: { forUpdate?: boolean }): Promise<ReceiptRow | null>;
  /** The lines of these receipts, in the order they were saved. */
  linesOf(receiptIds: readonly number[]): Promise<ReceiptLineRow[]>;
  /** The corrections of these receipts, oldest first. */
  correctionsOf(receiptIds: readonly number[]): Promise<CorrectionRow[]>;
  insert(number: string, head: ReceiptHead, createdBy: number): Promise<number>;
  /** With `posted` the draft becomes Posted. Throws `ConcurrentUpdateError` on a stale version. */
  update(
    id: number,
    head: ReceiptHead,
    version: number,
    posted?: { by: number; at: Date },
  ): Promise<void>;
  replaceLines(id: number, lines: readonly NewReceiptLine[]): Promise<void>;
  remove(id: number, version: number, at: Date): Promise<void>;
  /** A line without a rack of its own takes the rack of its part. */
  fillRacks(id: number): Promise<void>;
  insertCorrection(correction: NewCorrection): Promise<void>;
  /** Raises the version, so a page that shows the figures of before is stale. */
  touch(id: number, version: number): Promise<void>;
  /**
   * The oldest stock sheet that names the SKU and forbids a change of a quantity received at
   * `since`: an opname that is not approved, or any sheet approved at or after `since`.
   */
  sheetAgainst(sku: string, since: Date): Promise<SheetRow | null>;
}

export interface ReceiptGateways {
  receipts: ReceiptGateway;
  parts: PartGateway;
  vendors: VendorGateway;
  numbers: DocumentNumberGateway;
  ledger: StockLedgerGateway;
  files: FileGateway;
  audit: AuditGateway;
  idempotency: IdempotencyGateway;
  /** TASK-305 (specs/design.md 5.42): the Low Stock alert of the ledger. */
  lowStockAlerts: LowStockAlerts;
}

/** HTTP 404. */
export class ReceiptNotFoundError extends Error {
  constructor(message = 'This Goods Receipt does not exist.') {
    super(message);
    this.name = 'ReceiptNotFoundError';
  }
}

/** HTTP 409: a date, a vendor, a quantity, a file or a stock sheet stops the write. */
export class ReceiptRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ReceiptRefusedError';
  }
}
