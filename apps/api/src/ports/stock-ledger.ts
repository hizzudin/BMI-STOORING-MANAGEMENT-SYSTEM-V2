import type { PartUnit, StockTxType } from '@bmi/shared';

/**
 * TASK-301, TASK-316 (specs/design.md 5.37 and 5.38, BR-06, DEC-176, DEC-177, TX-03, TX-05 to TX-07):
 * the stock ledger. Every change of stock or average cost goes through a movement of a posted document.
 * Quantities are text with at most 2 decimals, whole for pcs and set.
 */

/** The stock of one SKU and its moving average cost, 4 decimals as text. */
export interface StockPosition {
  id: number;
  name: string;
  unit: PartUnit;
  /** An inactive part gets no stock (DEC-178). */
  isActive: boolean;
  qty: string;
  reorderPoint: string;
  averageCost: string;
}

/**
 * One line of a document, by its stock card type (§9.8 stock_cards.transaction_type). The document line
 * it names is saved first. GRC: a signed change, and a null new price means unchanged. GIR: the line of
 * the original issue; the cost comes from the history. SA: the signed variance of the count.
 */
export type StockMovement =
  | { type: 'GR'; sku: string; receiptItemId: number; qty: string; unitPrice: string }
  | {
      type: 'GRC';
      sku: string;
      receiptItemId: number;
      qtyChange: string;
      newUnitPrice: string | null;
    }
  | { type: 'GI'; sku: string; issueItemId: number; qty: string }
  | { type: 'GIR'; sku: string; issueItemId: number; qty: string }
  | { type: 'SA'; sku: string; variance: string }
  | { type: 'OB'; sku: string; countedQty: string; unitCost: string };

/** The posted document whose lines move the stock. */
export interface StockDocument {
  /** Its number: GR, GRC, GI, SA or OB; a reversal has its own GI number. */
  number: string;
  userId: number;
  /** The posting time of the caller's clock: `tx_at` and `last_movement_at`. */
  at: Date;
  /** The SPK and its vehicle; required for GI and GIR. */
  issuedTo: { spkId: number; vehicleId: number } | null;
}

/** One row of §9.8 stock_cards. */
export interface StockCardEntry {
  sku: string;
  type: StockTxType;
  documentNumber: string;
  spkId: number | null;
  vehicleId: number | null;
  /** GR and GRC: the receipt line. */
  receiptItemId: number | null;
  /** GI: its issue line; GIR: the line of the original issue. */
  issueItemId: number | null;
  qtyIn: string;
  qtyOut: string;
  balanceAfter: string;
  unitCost: string;
  averageAfter: string;
  userId: number;
  at: Date;
}

/** Runs inside the caller's unit of work, after the caller locked its SPK, step or document. */
export interface StockLedgerGateway {
  /**
   * The live parts among `skus`, locked in SKU order until the transaction ends (TX-03). A caller
   * that posts several documents in one transaction first locks the SKUs of all of them here.
   */
  lockPositions(skus: readonly string[]): Promise<Map<string, StockPosition>>;
  /** Every card of the locked `skus`, oldest first. */
  cardsOf(skus: readonly string[]): Promise<Map<string, StockCardEntry[]>>;
  /** Saves the cards in the order given and returns their ids in that same order (DEC-182). */
  insertCards(cards: readonly StockCardEntry[]): Promise<number[]>;
  /** A null `movedAt` means only the cost changed: `last_movement_at` stays (REQ-INV-012). */
  savePosition(sku: string, position: StockPosition, movedAt: Date | null): Promise<void>;
}
