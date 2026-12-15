import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type {
  StockCardEntry,
  StockLedgerGateway,
  StockPosition,
} from '../../ports/stock-ledger.js';
import { partsCatalog, stockCards } from './schema/index.js';
import type { DbTransaction } from './unit-of-work.js';

/** TASK-301, TASK-316 (specs/design.md 5.37 and 5.38, BR-06, TX-03): the stock ledger in PostgreSQL. */
export class DrizzleStockLedgerGateway implements StockLedgerGateway {
  constructor(private readonly tx: DbTransaction) {}

  /**
   * NO KEY UPDATE, not UPDATE: a document line that another transaction has just written holds a
   * key-share lock on its part, and two such documents would wait for each other.
   */
  async lockPositions(skus: readonly string[]): Promise<Map<string, StockPosition>> {
    const rows = await this.tx
      .select({
        id: partsCatalog.id,
        sku: partsCatalog.sku,
        name: partsCatalog.partName,
        unit: partsCatalog.unit,
        isActive: partsCatalog.isActive,
        qty: partsCatalog.stockQty,
        reorderPoint: partsCatalog.reorderPoint,
        averageCost: partsCatalog.averageCost,
      })
      .from(partsCatalog)
      .where(and(inArray(partsCatalog.sku, [...skus]), isNull(partsCatalog.deletedAt)))
      .orderBy(asc(partsCatalog.sku))
      .for('no key update');
    return new Map(rows.map(({ sku, ...position }) => [sku, position]));
  }

  async cardsOf(skus: readonly string[]): Promise<Map<string, StockCardEntry[]>> {
    const rows = await this.tx
      .select()
      .from(stockCards)
      .where(inArray(stockCards.sku, [...skus]))
      .orderBy(asc(stockCards.id));
    const bySku = new Map<string, StockCardEntry[]>(skus.map((sku) => [sku, []]));
    for (const row of rows) bySku.get(row.sku)?.push(toEntry(row));
    return bySku;
  }

  async insertCards(cards: readonly StockCardEntry[]): Promise<number[]> {
    const ids: number[] = [];
    // One by one, so each id belongs to the card of the movement that wrote it (DEC-182).
    for (const card of cards) {
      const [row] = await this.tx
        .insert(stockCards)
        .values({
          sku: card.sku,
          transactionType: card.type,
          referenceDocId: card.documentNumber,
          spkId: card.spkId,
          vehicleId: card.vehicleId,
          goodsReceiptItemId: card.receiptItemId,
          goodsIssueItemId: card.issueItemId,
          qtyIn: card.qtyIn,
          qtyOut: card.qtyOut,
          balanceAfter: card.balanceAfter,
          unitCost: card.unitCost,
          averageAfter: card.averageAfter,
          userId: card.userId,
          txAt: card.at,
        })
        .returning({ id: stockCards.id });
      if (!row) throw new Error('stock_cards insert returned no row');
      ids.push(Number(row.id));
    }
    return ids;
  }

  async savePosition(sku: string, position: StockPosition, movedAt: Date | null): Promise<void> {
    await this.tx
      .update(partsCatalog)
      .set({
        stockQty: position.qty,
        averageCost: position.averageCost,
        updatedAt: sql`now()`,
        ...(movedAt ? { lastMovementAt: movedAt } : {}),
      })
      .where(eq(partsCatalog.sku, sku));
  }
}

const toEntry = (row: typeof stockCards.$inferSelect): StockCardEntry => ({
  sku: row.sku,
  type: row.transactionType,
  documentNumber: row.referenceDocId,
  spkId: row.spkId,
  vehicleId: row.vehicleId,
  receiptItemId: row.goodsReceiptItemId,
  issueItemId: row.goodsIssueItemId,
  qtyIn: row.qtyIn,
  qtyOut: row.qtyOut,
  balanceAfter: row.balanceAfter,
  unitCost: row.unitCost,
  averageAfter: row.averageAfter,
  userId: row.userId,
  at: row.txAt,
});
