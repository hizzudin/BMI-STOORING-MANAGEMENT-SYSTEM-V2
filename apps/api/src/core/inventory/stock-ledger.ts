import { parseDecimal } from '@bmi/shared';
import type {
  StockCardEntry,
  StockDocument,
  StockLedgerGateway,
  StockMovement,
} from '../../ports/stock-ledger.js';
import { applyMovement, StockLedgerError } from './stock-movement.js';

export interface PostedMovement {
  sku: string;
  qtyIn: string;
  qtyOut: string;
  unitCost: string;
  balanceAfter: string;
  averageAfter: string;
}

/**
 * TASK-301 (specs/design.md 5.37, BR-06): the only writer of stock, average cost and stock cards.
 * A document calls it in its own transaction; a refusal must roll that transaction back (NFR-01).
 */
export class StockLedger {
  constructor(private readonly gateway: StockLedgerGateway) {}

  /** Applies the movements in the order given and returns one result per movement. */
  async post(
    document: StockDocument,
    movements: readonly StockMovement[],
  ): Promise<PostedMovement[]> {
    requireDocument(document, movements);
    const positions = await this.gateway.lockPositions([
      ...new Set(movements.map((movement) => movement.sku)),
    ]);

    const cards: StockCardEntry[] = [];
    const posted = movements.map((movement): PostedMovement => {
      const { sku, type } = movement;
      const before = positions.get(sku);
      if (!before) {
        throw new StockLedgerError('UnknownPart', sku, `${sku} is not in the parts catalog.`);
      }
      const { position, qtyIn, qtyOut, unitCost, writesCard } = applyMovement(before, movement);
      positions.set(sku, position);
      const line = {
        sku,
        qtyIn,
        qtyOut,
        unitCost,
        balanceAfter: position.qty,
        averageAfter: position.averageCost,
      };
      if (writesCard) {
        const issuedTo = needsSpk(movement) ? document.issuedTo : null;
        cards.push({
          ...line,
          type,
          documentNumber: document.number,
          spkId: issuedTo?.spkId ?? null,
          vehicleId: issuedTo?.vehicleId ?? null,
          receiptItemId: 'receiptItemId' in movement ? movement.receiptItemId : null,
          issueItemId: 'issueItemId' in movement ? movement.issueItemId : null,
          userId: document.userId,
          at: document.at,
        });
      }
      return line;
    });

    if (cards.length === 0) return posted;
    await this.gateway.insertCards(cards);
    for (const [sku, position] of positions) {
      const own = cards.filter((card) => card.sku === sku);
      if (own.length === 0) continue;
      const moved = own.some((card) => !isZero(card.qtyIn) || !isZero(card.qtyOut));
      await this.gateway.savePosition(sku, position, moved ? document.at : null);
    }
    return posted;
  }
}

const isZero = (qty: string) => parseDecimal(qty).eq(0);
const needsSpk = (movement: StockMovement) => movement.type === 'GI' || movement.type === 'GIR';

function requireDocument(document: StockDocument, movements: readonly StockMovement[]): void {
  const [first] = movements;
  if (first && document.number.trim() === '') {
    throw new StockLedgerError('InvalidMovement', first.sku, 'A stock movement needs a document.');
  }
  const unissued = document.issuedTo ? undefined : movements.find(needsSpk);
  if (unissued) {
    throw new StockLedgerError('InvalidMovement', unissued.sku, 'An issue names its SPK.');
  }
}
