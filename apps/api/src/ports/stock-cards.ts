import { STOCK_CARD_MESSAGES, type PartUnit, type StockTxType } from '@bmi/shared';
import type { ExportLogGateway } from './exports.js';
import type { PartGateway } from './parts.js';

/** TASK-304 (specs/design.md 5.41, REQ-INV-007, REQ-INV-008, DEC-180): reads of the stock ledger. */

/** The postings from `from` up to but not at `until`; an end without a value is open. */
export interface StockPeriod {
  from?: Date;
  until?: Date;
}

/** One row of §9.8 stock_cards with the names a person reads. */
export interface StockCardRow {
  id: number;
  sku: string;
  at: Date;
  type: StockTxType;
  documentNumber: string;
  spk: { id: number; number: string } | null;
  vehicle: { id: number; plate: string } | null;
  qtyIn: string;
  qtyOut: string;
  balanceAfter: string;
  unitCost: string;
  averageAfter: string;
  userName: string;
}

export interface StockCardPart {
  id: number;
  sku: string;
  name: string;
  category: string | null;
  unit: PartUnit;
}

/** The balances count every movement; `movements` only the types that were asked for. */
export interface StockTotals {
  opening: string;
  qtyIn: string;
  qtyOut: string;
  closing: string;
  movements: number;
}

export interface StockCardGateway {
  /** Newest first, by card id: the order in which the stock changed. */
  page(
    sku: string,
    period: StockPeriod,
    window: { offset: number; limit: number },
  ): Promise<{ total: number; rows: StockCardRow[] }>;
  /** By SKU; inactive parts count, deleted ones do not. */
  parts(scope: { partId?: number; category?: string }): Promise<StockCardPart[]>;
  /** One entry for every SKU, also without a card. */
  totals(
    skus: readonly string[],
    period: StockPeriod,
    types: readonly StockTxType[],
  ): Promise<Map<string, StockTotals>>;
  /** By SKU, then oldest first. */
  rows(
    skus: readonly string[],
    period: StockPeriod,
    types: readonly StockTxType[],
  ): Promise<StockCardRow[]>;
}

/** No part has the category that was asked for. */
export class StockCategoryNotFoundError extends Error {
  constructor() {
    super(STOCK_CARD_MESSAGES.noCategory);
    this.name = 'StockCategoryNotFoundError';
  }
}

/** DEC-180 (5): more movements than one export holds. */
export class StockExportTooLargeError extends Error {
  constructor() {
    super(STOCK_CARD_MESSAGES.tooLarge);
    this.name = 'StockExportTooLargeError';
  }
}

export interface StockCardGateways {
  parts: Pick<PartGateway, 'findById'>;
  stockCards: StockCardGateway;
  exportLogs: ExportLogGateway;
}
