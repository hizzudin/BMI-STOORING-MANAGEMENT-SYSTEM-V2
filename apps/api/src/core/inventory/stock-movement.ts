import {
  formatQuantity,
  parseDecimal,
  parseQuantity,
  roundHalfUp,
  toAverageCost,
} from '@bmi/shared';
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
    readonly available?: string,
  ) {
    super(message);
    this.name = 'StockLedgerError';
  }
}

export interface AppliedMovement {
  position: StockPosition;
  qtyIn: string;
  qtyOut: string;
  unitCost: string;
  /** False when the movement changed neither the stock nor the cost. */
  writesCard: boolean;
}

type Decimal = ReturnType<typeof parseDecimal>;

export function applyMovement(position: StockPosition, movement: StockMovement): AppliedMovement {
  const { sku } = movement;
  const average = parseDecimal(position.averageCost);
  const stock = parseDecimal(position.qty);

  switch (movement.type) {
    case 'GR':
    case 'GIR': {
      const added = readMoved(position, movement);
      const price = readPrice(sku, movement.type === 'GR' ? movement.unitPrice : movement.unitCost);
      const value = average.times(stock).plus(price.times(added));
      const qty = stock.plus(added);
      return applied(position, qty, value.div(qty), price);
    }
    case 'GRC':
      return correct(position, average, movement);
    case 'GI': {
      const issued = readMoved(position, movement);
      requireStock(sku, stock, issued);
      return applied(position, stock.minus(issued), average, average);
    }
    case 'SA':
      return skipUnchanged(
        position,
        applied(position, readCounted(position, movement), average, average),
      );
    case 'OB': {
      const cost = readPrice(sku, movement.unitCost);
      return skipUnchanged(
        position,
        applied(position, readCounted(position, movement), cost, cost),
      );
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
  const { sku } = movement;
  const stock = parseDecimal(position.qty);
  const lineQty = readQuantity(sku, movement.lineQty, position);
  const qtyChange = readQuantity(sku, movement.qtyChange, position);
  const linePrice = readPrice(sku, movement.linePrice);
  const price = movement.newUnitPrice === null ? linePrice : readPrice(sku, movement.newUnitPrice);
  if (lineQty.plus(qtyChange).lt(0)) {
    throw new StockLedgerError(
      'LineBelowZero',
      sku,
      `The receipt line of ${sku} has only ${formatQuantity(movement.lineQty)}.`,
      toQuantity(lineQty),
    );
  }
  requireStock(sku, stock, qtyChange.neg());

  const qty = stock.plus(qtyChange);
  const value = average
    .times(stock)
    .plus(price.minus(linePrice).times(lineQty.lt(stock) ? lineQty : stock))
    .plus(price.times(qtyChange));
  return applied(position, qty, qty.eq(0) || value.lt(0) ? average : value.div(qty), price);
}

function applied(
  before: StockPosition,
  qty: Decimal,
  averageCost: Decimal,
  unitCost: Decimal,
): AppliedMovement {
  const change = qty.minus(before.qty);
  const none = parseDecimal('0');
  return {
    position: {
      unit: before.unit,
      qty: toQuantity(qty),
      averageCost: toAverageCost(averageCost.toFixed()),
    },
    qtyIn: toQuantity(change.gt(0) ? change : none),
    qtyOut: toQuantity(change.lt(0) ? change.neg() : none),
    unitCost: toAverageCost(unitCost.toFixed()),
    writesCard: true,
  };
}

function skipUnchanged(before: StockPosition, after: AppliedMovement): AppliedMovement {
  const unchanged =
    parseDecimal(after.position.qty).eq(before.qty) &&
    after.position.averageCost === toAverageCost(before.averageCost);
  return { ...after, writesCard: !unchanged };
}

const toQuantity = (value: Decimal) => roundHalfUp(value.toFixed(), 2);

/** A quantity in the unit of the part: at most 2 decimals, whole for pcs and set (DEC-177). */
function readQuantity(sku: string, value: string, { unit }: StockPosition): Decimal {
  try {
    return parseDecimal(parseQuantity(value, unit));
  } catch (error) {
    throw invalid(sku, error instanceof Error ? error.message : 'Not a quantity.');
  }
}

function readMoved(position: StockPosition, movement: { sku: string; qty: string }): Decimal {
  const qty = readQuantity(movement.sku, movement.qty, position);
  if (qty.lte(0)) throw invalid(movement.sku, 'A moved quantity is more than zero.');
  return qty;
}

function readCounted(
  position: StockPosition,
  movement: { sku: string; countedQty: string },
): Decimal {
  const qty = readQuantity(movement.sku, movement.countedQty, position);
  if (qty.lt(0)) throw invalid(movement.sku, 'A counted quantity is zero or more.');
  return qty;
}

function requireStock(sku: string, available: Decimal, needed: Decimal): void {
  if (needed.gt(available)) {
    throw new StockLedgerError(
      'NotEnoughStock',
      sku,
      `Only ${formatQuantity(available.toFixed())} of ${sku} in stock.`,
      toQuantity(available),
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
