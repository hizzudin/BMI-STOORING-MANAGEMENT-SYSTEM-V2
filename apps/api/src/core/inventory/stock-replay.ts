import { parseDecimal, roundHalfUp, toAverageCost } from '@bmi/shared';
import type { StockCardEntry } from '../../ports/stock-ledger.js';

// TASK-316 (specs/design.md 5.38, BR-06, DEC-177, NFR-16): the history of a SKU applied again as if
// every receipt line had been right from the start.

export type ReplayCard = Pick<
  StockCardEntry,
  'type' | 'receiptItemId' | 'issueItemId' | 'qtyIn' | 'qtyOut' | 'unitCost'
>;

export interface Replayed {
  averageCost: string;
  /** False when no receipt, return or opening balance is left to give the units a cost. */
  hasCost: boolean;
  /** By issue line: its cost with the receipt lines as corrected; null when its units had none. */
  issueCosts: ReadonlyMap<number, string | null>;
}

export interface CorrectedLine {
  qty: string;
  unitPrice: string;
}

type Decimal = ReturnType<typeof parseDecimal>;

const change = (card: ReplayCard): Decimal => parseDecimal(card.qtyIn).minus(card.qtyOut);

/** Every received line with its corrections, in one pass. */
function correctedLines(cards: readonly ReplayCard[]): Map<number, CorrectedLine> {
  const lines = new Map<number, CorrectedLine>();
  for (const card of cards) {
    if (card.receiptItemId === null) continue;
    const before = lines.get(card.receiptItemId);
    if (!before && card.type !== 'GR') continue;
    const qty = change(card).plus(before?.qty ?? '0');
    lines.set(card.receiptItemId, {
      qty: roundHalfUp(qty.toFixed(), 2),
      unitPrice: toAverageCost(card.unitCost),
    });
  }
  return lines;
}

/** The receipt line with the corrections so far, or null when no GR card names it. */
export const correctedLine = (
  cards: readonly ReplayCard[],
  receiptItemId: number,
): CorrectedLine | null => correctedLines(cards).get(receiptItemId) ?? null;

/**
 * The average after new units come in. Stock below zero does not count: it exists only in a
 * recomputed history. Units without a cost take the cost of the new ones.
 */
export function averageWith(
  stock: { qty: string; averageCost: string; hasCost: boolean },
  added: string,
  cost: string,
): string {
  const before = parseDecimal(stock.qty);
  if (!stock.hasCost || before.lte(0)) return toAverageCost(cost);
  const value = before.times(stock.averageCost).plus(parseDecimal(cost).times(added));
  return toAverageCost(value.div(before.plus(added)).toFixed());
}

/** An issue at 0 from stock without a cost has no cost either; it is not a part received for nothing. */
const costOnCard = (card: ReplayCard): string | null =>
  parseDecimal(card.unitCost).eq(0) ? null : toAverageCost(card.unitCost);

/** `cards` are all cards of one SKU, oldest first. */
export function replay(cards: readonly ReplayCard[]): Replayed {
  const lines = correctedLines(cards);
  const issueCosts = new Map<number, string | null>();
  let qty = parseDecimal('0');
  let averageCost = toAverageCost('0');
  let hasCost = false;

  const receive = (added: string, cost: string) => {
    averageCost = averageWith({ qty: qty.toFixed(), averageCost, hasCost }, added, cost);
    hasCost = true;
    qty = qty.plus(added);
  };

  for (const card of cards) {
    switch (card.type) {
      case 'GR': {
        const line = lines.get(card.receiptItemId ?? 0);
        if (line && !parseDecimal(line.qty).eq(0)) receive(line.qty, line.unitPrice);
        break;
      }
      case 'GRC':
        break; // already in the GR
      case 'GI':
        if (card.issueItemId !== null) {
          issueCosts.set(card.issueItemId, hasCost ? averageCost : costOnCard(card));
        }
        qty = qty.plus(change(card));
        break;
      case 'GIR': {
        const cost = issueCosts.get(card.issueItemId ?? 0) ?? null;
        if (cost === null) qty = qty.plus(change(card));
        else receive(card.qtyIn, cost);
        break;
      }
      case 'SA':
        qty = qty.plus(change(card));
        break;
      case 'OB':
        averageCost = toAverageCost(card.unitCost);
        hasCost = true;
        qty = qty.plus(change(card));
        break;
    }
  }
  return { averageCost, hasCost, issueCosts };
}
