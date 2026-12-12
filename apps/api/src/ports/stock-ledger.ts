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
 * One line of a document, by its stock card type (§9.8 stock_cards.tx_type). For GRC, the line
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
