import {
  formatQuantity,
  parseDecimal,
  parseQuantity,
  roundHalfUp,
  toAverageCost,
} from '@bmi/shared';
import type { StockMovement, StockPosition } from '../../ports/stock-ledger.js';
import { averageWith, correctedLine, replay, type ReplayCard } from './stock-replay.js';

// TASK-301, TASK-316 (specs/design.md 5.37 and 5.38, BR-06, DEC-176, DEC-177, TX-03, TX-05 to TX-07,
// NFR-16): what one movement does to the quantity and the moving average cost of a SKU.

export type StockRefusal =
  | 'UnknownPart'
  | 'InactivePart'
  | 'UnknownLine'
  | 'NotEnoughStock'
  | 'LineBelowZero'
  | 'NoCost'
  | 'InvalidMovement';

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
  /** False only for an opname line without a variance. */
  writesCard: boolean;
}

type Decimal = ReturnType<typeof parseDecimal>;

/**
 * `history` holds the cards of this SKU so far. It may be empty for a GR, GI, SA or OB of a part whose
 * average cost is not 0; every other movement needs it.
 */
export function applyMovement(
  position: StockPosition,
  movement: StockMovement,
  history: readonly ReplayCard[],
): AppliedMovement {
  const { sku } = movement;
  const stock = parseDecimal(position.qty);

  switch (movement.type) {
    case 'GR':
      return receive(
        position,
        readMoved(position, movement),
        readPrice(sku, movement.unitPrice),
        history,
      );
    case 'GRC':
      return correct(position, movement, history);
    case 'GI': {
      const issued = readMoved(position, movement);
      requireStock(sku, stock, issued);
      return applied(position, stock.minus(issued), position.averageCost, position.averageCost);
    }
    case 'GIR': {
      const returned = readMoved(position, movement);
      const cost = replay(history).issueCosts.get(movement.issueItemId);
      if (cost === undefined) throw unknownLine(sku, 'issue');
      if (cost === null) {
        // Units without a cost come back without one: the average stays.
        return applied(position, stock.plus(returned), position.averageCost, position.averageCost);
      }
      return receive(position, returned, cost, history);
    }
    case 'SA': {
      const variance = readQuantity(sku, movement.variance, position);
      requireStock(sku, stock, variance.neg());
      if (variance.gt(0) && !hasCost(position, history)) {
        throw new StockLedgerError(
          'NoCost',
          sku,
          `${sku} never had a cost: it enters through a Goods Receipt.`,
        );
      }
      const after = applied(
        position,
        stock.plus(variance),
        position.averageCost,
        position.averageCost,
      );
      return { ...after, writesCard: !variance.eq(0) };
    }
    case 'OB': {
      const cost = readPrice(sku, movement.unitCost);
      const counted = readQuantity(sku, movement.countedQty, position);
      if (counted.lt(0)) throw invalid(sku, 'A counted quantity is zero or more.');
      return applied(position, counted, cost, cost);
    }
  }
}

/** An average of 0 is a cost only when the history says so: a part received for nothing (DEC-177). */
const hasCost = (position: StockPosition, history: readonly ReplayCard[]): boolean =>
  !parseDecimal(position.averageCost).eq(0) || replay(history).hasCost;

function receive(
  position: StockPosition,
  added: Decimal,
  cost: string,
  history: readonly ReplayCard[],
): AppliedMovement {
  const stock = { ...position, hasCost: hasCost(position, history) };
  const average = averageWith(stock, added.toFixed(), cost);
  return applied(position, parseDecimal(position.qty).plus(added), average, cost);
}

/** DEC-177: the average as if the receipt line had been right from the start. */
function correct(
  position: StockPosition,
  movement: Extract<StockMovement, { type: 'GRC' }>,
  history: readonly ReplayCard[],
): AppliedMovement {
  const { sku, type, receiptItemId } = movement;
  const line = correctedLine(history, receiptItemId);
  if (!line) throw unknownLine(sku, 'receipt');
  const change = readQuantity(sku, movement.qtyChange, position);
  const price =
    movement.newUnitPrice === null ? line.unitPrice : readPrice(sku, movement.newUnitPrice);
  if (change.plus(line.qty).lt(0)) {
    throw new StockLedgerError(
      'LineBelowZero',
      sku,
      `The receipt line of ${sku} has only ${formatQuantity(line.qty)}.`,
      line.qty,
    );
  }
  const stock = parseDecimal(position.qty);
  requireStock(sku, stock, change.neg());
  const moved = applied(position, stock.plus(change), position.averageCost, price);
  const { averageCost } = replay([
    ...history,
    { ...moved, type, receiptItemId, issueItemId: null },
  ]);
  return { ...moved, position: { ...moved.position, averageCost } };
}

function applied(
  before: StockPosition,
  qty: Decimal,
  averageCost: string,
  unitCost: string,
): AppliedMovement {
  const change = qty.minus(before.qty);
  const none = parseDecimal('0');
  return {
    position: {
      id: before.id,
      name: before.name,
      unit: before.unit,
      isActive: before.isActive,
      qty: toQuantity(qty),
      reorderPoint: before.reorderPoint,
      averageCost: toAverageCost(averageCost),
    },
    qtyIn: toQuantity(change.gt(0) ? change : none),
    qtyOut: toQuantity(change.lt(0) ? change.neg() : none),
    unitCost: toAverageCost(unitCost),
    writesCard: true,
  };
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
function readPrice(sku: string, value: string): string {
  let price: string;
  try {
    price = toAverageCost(value);
  } catch {
    throw invalid(sku, 'A price is a decimal number.');
  }
  if (parseDecimal(price).lt(0)) throw invalid(sku, 'A price is zero or more.');
  return price;
}

const unknownLine = (sku: string, document: 'receipt' | 'issue'): StockLedgerError =>
  new StockLedgerError('UnknownLine', sku, `This ${document} line of ${sku} was never posted.`);

const invalid = (sku: string, message: string): StockLedgerError =>
  new StockLedgerError('InvalidMovement', sku, `${sku}: ${message}`);
