import type { StockTxType } from '@bmi/shared';

/**
 * TASK-301 (specs/design.md 5.37, BR-06, DEC-176, TX-03, TX-05 to TX-07): the stock ledger. Every
 * change of stock or average cost goes through a movement of a posted document.
 */

/** The stock of one SKU: whole units and their moving average cost, 4 decimals as text. */
export interface StockPosition {
  qty: number;
  averageCost: string;
}

/**
 * One line of a document, by its stock card type (§9.8 stock_cards.transaction_type). For GRC, the line
 * quantity and price are the values after earlier corrections; a null new price means unchanged.
 */
export type StockMovement =
  | { type: 'GR'; sku: string; qty: number; unitPrice: string }
  | {
      type: 'GRC';
      sku: string;
      lineQty: number;
      linePrice: string;
      qtyChange: number;
      newUnitPrice: string | null;
    }
  | { type: 'GI'; sku: string; qty: number }
  | { type: 'GIR'; sku: string; qty: number; unitCost: string }
  | { type: 'SA'; sku: string; countedQty: number }
  | { type: 'OB'; sku: string; countedQty: number; unitCost: string };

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
  qtyIn: number;
  qtyOut: number;
  balanceAfter: number;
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
  /** Saves the cards in the order given. */
  insertCards(cards: readonly StockCardEntry[]): Promise<void>;
  /** A null `movedAt` means only the cost changed: `last_movement_at` stays (REQ-INV-012). */
  savePosition(sku: string, position: StockPosition, movedAt: Date | null): Promise<void>;
}
