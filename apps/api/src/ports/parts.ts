import type { PartUnit, StockTxType } from '@bmi/shared';
import type { AuditGateway } from './accounts.js';
import type { IdempotencyGateway } from './idempotency.js';

/** TASK-302 (specs/design.md 5.39, REQ-INV-001, DEC-178): one part of the catalog. */
export interface PartRow {
  id: number;
  sku: string;
  name: string;
  category: string | null;
  unit: PartUnit;
  brand: string | null;
  quantity: string;
  reorderPoint: string;
  averageCost: string;
  rack: string | null;
  isActive: boolean;
  version: number;
}

/** What a person edits; quantity and average cost are written by the stock ledger only (BR-06). */
export type PartFields = Pick<
  PartRow,
  'sku' | 'name' | 'category' | 'unit' | 'brand' | 'reorderPoint' | 'rack'
>;

export interface PartCardRow {
  id: number;
  at: Date;
  type: StockTxType;
  documentNumber: string;
  qtyIn: string;
  qtyOut: string;
  balanceAfter: string;
}

/** One SPK that took the part from stock: issued less returned. */
export interface UsedOnRow {
  spkId: number;
  spkNumber: string;
  vehicleId: number;
  licensePlate: string;
  quantity: string;
  lastIssuedAt: Date;
}

export interface PartSummary {
  active: number;
  belowReorder: number;
  outOfStock: number;
  stockValue: string;
}

/** The open documents that name a part, by number, oldest first (REQ-INV-003). */
export interface PartBlockers {
  openSpks: string[];
  draftReceipts: string[];
  openOpnames: string[];
}

export interface PartGateway {
  /** By SKU, inactive parts included. */
  list(): Promise<PartRow[]>;
  /** Active parts only. */
  summary(): Promise<PartSummary>;
  /** Oldest first, also of inactive parts; an edit leaves its own part out. */
  categoriesInUse(exceptId?: number): Promise<string[]>;
  /** `forUpdate` waits for every document line that is being written for the part, and holds new ones. */
  findById(id: number, options?: { forUpdate?: boolean }): Promise<PartRow | null>;
  /** These parts, by SKU. After `holdActive` nobody can change their unit any more. */
  bySkus(skus: readonly string[]): Promise<PartRow[]>;
  /** Deleted parts count: a SKU is never used again (DEC-176). */
  skuTaken(sku: string, exceptId?: number): Promise<boolean>;
  /** Whether any line of any document names the SKU (DEC-178 (6)). */
  isNamed(sku: string): Promise<boolean>;
  blockers(sku: string): Promise<PartBlockers>;
  /** Newest first. */
  latestCards(sku: string, limit: number): Promise<{ total: number; cards: PartCardRow[] }>;
  usedOn(sku: string, limit: number): Promise<{ total: number; rows: UsedOnRow[] }>;
  /** Throws `PartSkuTakenError` when another save took the SKU first. */
  insert(fields: PartFields): Promise<number>;
  /** As `insert`, and `ConcurrentUpdateError` on a stale version. */
  update(id: number, fields: PartFields, version: number): Promise<void>;
  setActive(id: number, isActive: boolean, version: number): Promise<void>;
  /** A posted Goods Receipt that put the part on another rack (DEC-179 (6)). */
  moveRack(id: number, rack: string, version: number): Promise<void>;
  /**
   * For a document, in its own transaction, before it writes a new line or opens again: holds its
   * parts as active until it commits. Throws `PartNotOfferedError` for the first SKU that is not.
   */
  holdActive(skus: readonly string[]): Promise<void>;
}

export interface PartGateways {
  parts: PartGateway;
  audit: AuditGateway;
  idempotency: IdempotencyGateway;
}

export const PART_MESSAGES = {
  notFound: 'This part does not exist.',
  skuTaken: 'Another part already uses this SKU.',
  locked: 'SKU and unit are locked: an SPK or a document names this part.',
  alreadyInactive: 'This part is already inactive.',
  alreadyActive: 'This part is already active.',
} as const;

/** HTTP 404. */
export class PartNotFoundError extends Error {
  constructor() {
    super(PART_MESSAGES.notFound);
    this.name = 'PartNotFoundError';
  }
}

/** HTTP 409: a lock or an open document stops the write; the sentence names it. */
export class PartHeldError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PartHeldError';
  }
}

/** HTTP 409: another part has this SKU. */
export class PartSkuTakenError extends Error {
  constructor() {
    super(PART_MESSAGES.skuTaken);
    this.name = 'PartSkuTakenError';
  }
}

/** A document names a part that does not exist or is inactive. */
export class PartNotOfferedError extends Error {
  constructor(readonly sku: string) {
    super(`${sku} is not an active part of the catalog.`);
    this.name = 'PartNotOfferedError';
  }
}
