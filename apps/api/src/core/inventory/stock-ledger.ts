import { parseDecimal } from '@bmi/shared';
import type { LowStockAlerts, LowStockMovement } from '../../ports/low-stock.js';
import type {
  StockCardEntry,
  StockDocument,
  StockLedgerGateway,
  StockMovement,
  StockPosition,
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
 * TASK-301, TASK-316 (specs/design.md 5.37 and 5.38, BR-06): the only writer of stock, average cost and stock cards.
 * A document calls it in its own transaction; a refusal must roll that transaction back (NFR-01).
 */
export class StockLedger {
  constructor(
    private readonly gateway: StockLedgerGateway,
    /** TASK-305 (DEC-181, DEC-182): raises the Low Stock alert after the cards are written. */
    private readonly alerts: LowStockAlerts,
  ) {}

  /** Applies the movements in the order given and returns one result per movement. */
  async post(
    document: StockDocument,
    movements: readonly StockMovement[],
  ): Promise<PostedMovement[]> {
    requireDocument(document, movements);
    const positions = await this.gateway.lockPositions([
      ...new Set(movements.map((movement) => movement.sku)),
    ]);
    // Read after the lock, so a card of a document that was just committed is there.
    const past = await this.historyOf(movements, positions);

    const cards: StockCardEntry[] = [];
    const pending: { cardIndex: number; before: string; part: LowStockMovement['part'] }[] = [];
    const posted = movements.map((movement): PostedMovement => {
      const { sku, type } = movement;
      const before = positions.get(sku);
      if (!before) {
        throw new StockLedgerError('UnknownPart', sku, `${sku} is not in the parts catalog.`);
      }
      const { position, qtyIn, qtyOut, unitCost, writesCard } = applyMovement(before, movement, [
        ...(past.get(sku) ?? []),
        ...cards.filter((card) => card.sku === sku),
      ]);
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
        const cardIndex = cards.length;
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
        pending.push({
          cardIndex,
          before: before.qty,
          part: {
            id: before.id,
            sku,
            name: before.name,
            unit: before.unit,
            quantity: position.qty,
            reorderPoint: before.reorderPoint,
            isActive: before.isActive,
          },
        });
      }
      return line;
    });

    requireActive(positions);
    if (cards.length === 0) return posted;
    const cardIds = await this.gateway.insertCards(cards);
    for (const [sku, position] of positions) {
      const own = cards.filter((card) => card.sku === sku);
      if (own.length === 0) continue;
      const moved = own.some((card) => !isZero(card.qtyIn) || !isZero(card.qtyOut));
      await this.gateway.savePosition(sku, position, moved ? document.at : null);
    }
    // TASK-305 (DEC-181, DEC-182): after the cards and part rows, one event per card.
    await this.alerts.movements(
      pending.map(({ cardIndex, before: beforeQty, part }): LowStockMovement => {
        const cardId = cardIds[cardIndex];
        if (cardId === undefined) throw new Error('The stock ledger wrote no id for a card.');
        return { cardId, before: beforeQty, part };
      }),
    );
    return posted;
  }

  /** Only a correction, a reversal and a part whose average is 0 need the cards of before. */
  private async historyOf(
    movements: readonly StockMovement[],
    positions: ReadonlyMap<string, StockPosition>,
  ): Promise<Map<string, StockCardEntry[]>> {
    const skus = movements
      .filter(
        ({ sku, type }) =>
          type === 'GRC' || type === 'GIR' || isZero(positions.get(sku)?.averageCost ?? '0'),
      )
      .map(({ sku }) => sku);
    return skus.length === 0 ? new Map() : this.gateway.cardsOf([...new Set(skus)]);
  }
}

const isZero = (value: string) => parseDecimal(value).eq(0);
const needsSpk = (movement: StockMovement) => movement.type === 'GI' || movement.type === 'GIR';

/**
 * DEC-178: an inactive part has no stock, so a document may not leave it with any. The result counts,
 * not each line: a correction of the price alone is posted.
 */
function requireActive(positions: ReadonlyMap<string, StockPosition>): void {
  for (const [sku, { isActive, qty }] of positions) {
    if (!isActive && !isZero(qty)) {
      throw new StockLedgerError(
        'InactivePart',
        sku,
        `${sku} is inactive: activate the part first.`,
      );
    }
  }
}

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
