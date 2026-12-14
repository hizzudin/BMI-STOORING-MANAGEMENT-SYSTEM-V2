import type { StockTxType } from '@bmi/shared';
import { and, asc, count, desc, eq, gte, inArray, isNull, lt, sql, type SQL } from 'drizzle-orm';
import type {
  StockCardGateway,
  StockCardGateways,
  StockCardPart,
  StockCardRow,
  StockPeriod,
  StockTotals,
} from '../../ports/stock-cards.js';
import { DrizzleExportLogGateway } from './audit-log-gateways.js';
import { DrizzlePartGateway } from './part-gateways.js';
import { partsCatalog, spks, stockCards, users, vehicles } from './schema/index.js';
import type { DbTransaction } from './unit-of-work.js';

/**
 * Always `gte` and `lt` on the column, also inside a sum: tx_at has no time zone, and a Date in a raw
 * `sql` template would be sent in the local time of this process (specs/design.md 5.41).
 */
const inPeriod = ({ from, until }: StockPeriod): SQL | undefined =>
  and(
    from ? gte(stockCards.txAt, from) : undefined,
    until ? lt(stockCards.txAt, until) : undefined,
  );

const NO_STOCK: StockTotals = {
  opening: '0',
  qtyIn: '0',
  qtyOut: '0',
  closing: '0',
  movements: 0,
};

/** TASK-304 (specs/design.md 5.41, REQ-INV-007, REQ-INV-008): the stock card in PostgreSQL. */
export class DrizzleStockCardGateway implements StockCardGateway {
  constructor(private readonly tx: DbTransaction) {}

  async page(
    sku: string,
    period: StockPeriod,
    window: { offset: number; limit: number },
  ): Promise<{ total: number; rows: StockCardRow[] }> {
    const condition = and(eq(stockCards.sku, sku), inPeriod(period));
    const [counted] = await this.tx.select({ total: count() }).from(stockCards).where(condition);
    const rows = await this.cards()
      .where(condition)
      .orderBy(desc(stockCards.id))
      .limit(window.limit)
      .offset(window.offset);
    return { total: counted?.total ?? 0, rows };
  }

  parts({ partId, category }: { partId?: number; category?: string }): Promise<StockCardPart[]> {
    return this.tx
      .select({
        id: partsCatalog.id,
        sku: partsCatalog.sku,
        name: partsCatalog.partName,
        category: partsCatalog.category,
        unit: partsCatalog.unit,
      })
      .from(partsCatalog)
      .where(
        and(
          isNull(partsCatalog.deletedAt),
          partId === undefined ? undefined : eq(partsCatalog.id, partId),
          category === undefined ? undefined : eq(partsCatalog.category, category),
        ),
      )
      .orderBy(asc(partsCatalog.sku));
  }

  async totals(
    skus: readonly string[],
    period: StockPeriod,
    types: readonly StockTxType[],
  ): Promise<Map<string, StockTotals>> {
    const { qtyIn, qtyOut } = stockCards;
    const before = period.from ? lt(stockCards.txAt, period.from) : sql`false`;
    const inside = inPeriod(period) ?? sql`true`;
    const sum = (amount: SQL, condition: SQL | undefined) =>
      sql<string>`coalesce(sum(${amount}) FILTER (WHERE ${condition}), 0)::text`;
    const change = sql`${qtyIn} - ${qtyOut}`;
    const rows = await this.tx
      .select({
        sku: stockCards.sku,
        opening: sum(change, before),
        qtyIn: sum(sql`${qtyIn}`, inside),
        qtyOut: sum(sql`${qtyOut}`, inside),
        closing: sum(change, period.until ? lt(stockCards.txAt, period.until) : sql`true`),
        movements: sql<number>`(count(*) FILTER (WHERE ${and(
          inside,
          inArray(stockCards.transactionType, [...types]),
        )}))::int`,
      })
      .from(stockCards)
      .where(inArray(stockCards.sku, [...skus]))
      .groupBy(stockCards.sku);
    const found = new Map(rows.map(({ sku, ...totals }) => [sku, totals]));
    return new Map(skus.map((sku) => [sku, found.get(sku) ?? NO_STOCK]));
  }

  rows(
    skus: readonly string[],
    period: StockPeriod,
    types: readonly StockTxType[],
  ): Promise<StockCardRow[]> {
    return this.cards()
      .where(
        and(
          inArray(stockCards.sku, [...skus]),
          inArray(stockCards.transactionType, [...types]),
          inPeriod(period),
        ),
      )
      .orderBy(asc(stockCards.sku), asc(stockCards.id));
  }

  private cards() {
    return this.tx
      .select({
        id: stockCards.id,
        sku: stockCards.sku,
        at: stockCards.txAt,
        type: stockCards.transactionType,
        documentNumber: stockCards.referenceDocId,
        spk: { id: spks.id, number: spks.spkNumber },
        vehicle: { id: vehicles.id, plate: vehicles.licensePlate },
        qtyIn: stockCards.qtyIn,
        qtyOut: stockCards.qtyOut,
        balanceAfter: stockCards.balanceAfter,
        unitCost: stockCards.unitCost,
        averageAfter: stockCards.averageAfter,
        userName: users.name,
      })
      .from(stockCards)
      .innerJoin(users, eq(users.id, stockCards.userId))
      .leftJoin(spks, eq(spks.id, stockCards.spkId))
      .leftJoin(vehicles, eq(vehicles.id, stockCards.vehicleId));
  }
}

export const stockCardGateways = (tx: DbTransaction): StockCardGateways => ({
  parts: new DrizzlePartGateway(tx),
  stockCards: new DrizzleStockCardGateway(tx),
  exportLogs: new DrizzleExportLogGateway(tx),
});
