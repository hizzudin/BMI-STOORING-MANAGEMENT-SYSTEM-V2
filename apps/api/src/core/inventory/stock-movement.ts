import { parseDecimal, toAverageCost } from '@bmi/shared';
import type { StockMovement, StockPosition } from '../../ports/stock-ledger.js';

// TASK-301 (specs/design.md 5.37, BR-06, DEC-176, TX-03, TX-05 to TX-07, NFR-16): what one
// movement does to the quantity and the moving average cost of a SKU.

export type StockRefusal = 'UnknownPart' | 'NotEnoughStock' | 'LineBelowZero' | 'InvalidMovement';

/** A movement the ledger refuses; the caller's transaction must roll back (NFR-01). */
export class StockLedgerError extends Error {
  constructor(
    readonly code: StockRefusal,
    readonly sku: string,
    message: string,
    /** The units there are, when there are not enough. */
    readonly available?: number,
  ) {
    super(message);
    this.name = 'StockLedgerError';
  }
}

export interface AppliedMovement {
  position: StockPosition;
  qtyIn: number;
  qtyOut: number;
  unitCost: string;
  /** False when the movement changed neither the stock nor the cost. */
  writesCard: boolean;
}

type Decimal = ReturnType<typeof parseDecimal>;

export function applyMovement(position: StockPosition, movement: StockMovement): AppliedMovement {
  const { sku } = movement;
  const average = parseDecimal(position.averageCost);

  switch (movement.type) {
    case 'GR':
    case 'GIR': {
      requireQuantity(sku, movement.qty, 1);
      const price = readPrice(sku, movement.type === 'GR' ? movement.unitPrice : movement.unitCost);
      const value = average.times(position.qty).plus(price.times(movement.qty));
      const qty = position.qty + movement.qty;
      return applied(position, qty, value.div(qty), price);
    }
    case 'GRC':
      return correct(position, average, movement);
    case 'GI': {
      requireQuantity(sku, movement.qty, 1);
      requireStock(sku, position.qty, movement.qty);
      return applied(position, position.qty - movement.qty, average, average);
    }
    case 'SA':
      requireQuantity(sku, movement.countedQty, 0);
      return skipUnchanged(position, applied(position, movement.countedQty, average, average));
    case 'OB': {
      requireQuantity(sku, movement.countedQty, 0);
      const cost = readPrice(sku, movement.unitCost);
      return skipUnchanged(position, applied(position, movement.countedQty, cost, cost));
    }
  }
}

/**
 * DEC-176: a new price reaches only the units of the line that can still be in stock, and a
 * quantity change counts at the corrected price. The average stays when no value or no stock is left.
 */
function correct(
  position: StockPosition,
  average: Decimal,
  movement: Extract<StockMovement, { type: 'GRC' }>,
): AppliedMovement {
  const { sku, lineQty, qtyChange } = movement;
  requireQuantity(sku, lineQty, 0);
  if (!Number.isSafeInteger(qtyChange)) {
    throw invalid(sku, 'A quantity change is a whole number.');
  }
  const linePrice = readPrice(sku, movement.linePrice);
  const price = movement.newUnitPrice === null ? linePrice : readPrice(sku, movement.newUnitPrice);
  if (lineQty + qtyChange < 0) {
    throw new StockLedgerError(
      'LineBelowZero',
      sku,
      `The receipt line of ${sku} has only ${lineQty}.`,
      lineQty,
    );
  }
  requireStock(sku, position.qty, -qtyChange);

  const qty = position.qty + qtyChange;
  const value = average
    .times(position.qty)
    .plus(price.minus(linePrice).times(Math.min(lineQty, position.qty)))
    .plus(price.times(qtyChange));
  return applied(position, qty, qty === 0 || value.lt(0) ? average : value.div(qty), price);
}

function applied(
  before: StockPosition,
  qty: number,
  averageCost: Decimal,
  unitCost: Decimal,
): AppliedMovement {
  return {
    position: { qty, averageCost: toAverageCost(averageCost.toFixed()) },
    qtyIn: Math.max(qty - before.qty, 0),
    qtyOut: Math.max(before.qty - qty, 0),
    unitCost: toAverageCost(unitCost.toFixed()),
    writesCard: true,
  };
}

function skipUnchanged(before: StockPosition, after: AppliedMovement): AppliedMovement {
  const unchanged =
    after.position.qty === before.qty &&
    after.position.averageCost === toAverageCost(before.averageCost);
  return { ...after, writesCard: !unchanged };
}

function requireQuantity(sku: string, qty: number, least: number): void {
  if (!Number.isSafeInteger(qty) || qty < least) {
    throw invalid(sku, `A quantity is a whole number of at least ${least}.`);
  }
}

function requireStock(sku: string, available: number, needed: number): void {
  if (needed > available) {
    throw new StockLedgerError(
      'NotEnoughStock',
      sku,
      `Only ${available} of ${sku} in stock.`,
      available,
    );
  }
}

/** Rounded first, so the average uses the price that the card and the document keep. */
function readPrice(sku: string, value: string): Decimal {
  let price: Decimal;
  try {
    price = parseDecimal(toAverageCost(value));
  } catch {
    throw invalid(sku, 'A price is a decimal number.');
  }
  if (price.lt(0)) throw invalid(sku, 'A price is zero or more.');
  return price;
}

function invalid(sku: string, message: string): StockLedgerError {
  return new StockLedgerError('InvalidMovement', sku, `${sku}: ${message}`);
}
