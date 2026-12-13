import { OPEN_SPK_STATUSES } from '@bmi/shared';
import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import {
  PartNotOfferedError,
  PartSkuTakenError,
  type PartBlockers,
  type PartCardRow,
  type PartFields,
  type PartGateway,
  type PartGateways,
  type PartRow,
  type PartSummary,
  type UsedOnRow,
} from '../../ports/parts.js';
import { DrizzleAuditGateway } from './account-gateways.js';
import { DrizzleIdempotencyGateway } from './idempotency-gateway.js';
import { updateWithVersion } from './optimistic-lock.js';
import {
  goodsIssueItems,
  goodsReceiptItems,
  goodsReceipts,
  partsCatalog,
  spkCheckItems,
  spkParts,
  spkPurchaseLines,
  spks,
  stockAdjustmentItems,
  stockAdjustments,
  stockCards,
  vehicles,
} from './schema/index.js';
import type { DbTransaction } from './unit-of-work.js';

const SKU_INDEX = 'parts_catalog_sku_key';

/** Every foreign key to `parts_catalog.sku` (a test compares them with the database). */
const SKU_REFERENCES: readonly AnyPgColumn[] = [
  spkParts.sku,
  spkCheckItems.sku,
  spkPurchaseLines.sku,
  goodsReceiptItems.sku,
  goodsIssueItems.sku,
  stockAdjustmentItems.sku,
  stockCards.sku,
];

const PART_COLUMNS = {
  id: partsCatalog.id,
  sku: partsCatalog.sku,
  name: partsCatalog.partName,
  category: partsCatalog.category,
  unit: partsCatalog.unit,
  brand: partsCatalog.brand,
  quantity: partsCatalog.stockQty,
  reorderPoint: partsCatalog.reorderPoint,
  averageCost: partsCatalog.averageCost,
  rack: partsCatalog.rackLocation,
  isActive: partsCatalog.isActive,
  version: partsCatalog.version,
};

const toColumns = ({ name, rack, ...fields }: PartFields) => ({
  ...fields,
  partName: name,
  rackLocation: rack,
});

/** The loser of two saves of one SKU gets the 409 sentence, not a database error (§5.39). */
async function refuseTakenSku<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    const cause = (error as { cause?: unknown }).cause ?? error;
    const { code, constraint } = cause as { code?: string; constraint?: string };
    if (code === '23505' && constraint === SKU_INDEX) throw new PartSkuTakenError();
    throw error;
  }
}

/** TASK-302 (specs/design.md 5.39, REQ-INV-001 to REQ-INV-003): the catalog of parts in PostgreSQL. */
export class DrizzlePartGateway implements PartGateway {
  constructor(private readonly tx: DbTransaction) {}

  list(): Promise<PartRow[]> {
    return this.tx
      .select(PART_COLUMNS)
      .from(partsCatalog)
      .where(isNull(partsCatalog.deletedAt))
      .orderBy(asc(partsCatalog.sku));
  }

  async summary(): Promise<PartSummary> {
    const { stockQty, reorderPoint, averageCost } = partsCatalog;
    const countOf = (condition?: SQL) =>
      sql<number>`(count(*) FILTER (WHERE ${condition ?? sql`true`}))::int`;
    const [row] = await this.tx
      .select({
        active: countOf(),
        belowReorder: countOf(sql`${reorderPoint} > 0 AND ${stockQty} <= ${reorderPoint}`),
        outOfStock: countOf(sql`${stockQty} = 0`),
        stockValue: sql<string>`coalesce(sum(${stockQty} * ${averageCost}), 0)::text`,
      })
      .from(partsCatalog)
      .where(and(eq(partsCatalog.isActive, true), isNull(partsCatalog.deletedAt)));
    if (!row) throw new Error('The parts summary returned no row');
    return row;
  }

  async categoriesInUse(exceptId?: number): Promise<string[]> {
    const rows = await this.tx
      .select({ category: partsCatalog.category })
      .from(partsCatalog)
      .where(
        and(
          isNotNull(partsCatalog.category),
          isNull(partsCatalog.deletedAt),
          exceptId === undefined ? undefined : ne(partsCatalog.id, exceptId),
        ),
      )
      .groupBy(partsCatalog.category)
      .orderBy(sql`min(${partsCatalog.id})`);
    return rows.flatMap(({ category }) => category ?? []);
  }

  /** UPDATE, not NO KEY UPDATE: only UPDATE waits for the key-share lock of a new line (§5.39). */
  async findById(id: number, options: { forUpdate?: boolean } = {}): Promise<PartRow | null> {
    const query = this.tx
      .select(PART_COLUMNS)
      .from(partsCatalog)
      .where(and(eq(partsCatalog.id, id), isNull(partsCatalog.deletedAt)));
    const [row] = await (options.forUpdate ? query.for('update') : query);
    return row ?? null;
  }

  async bySkus(skus: readonly string[]): Promise<PartRow[]> {
    if (skus.length === 0) return [];
    return this.tx
      .select(PART_COLUMNS)
      .from(partsCatalog)
      .where(and(inArray(partsCatalog.sku, [...skus]), isNull(partsCatalog.deletedAt)))
      .orderBy(asc(partsCatalog.sku));
  }

  async skuTaken(sku: string, exceptId?: number): Promise<boolean> {
    const rows = await this.tx
      .select({ id: partsCatalog.id })
      .from(partsCatalog)
      .where(
        and(
          eq(partsCatalog.sku, sku),
          exceptId === undefined ? undefined : ne(partsCatalog.id, exceptId),
        ),
      );
    return rows.length > 0;
  }

  async isNamed(sku: string): Promise<boolean> {
    const lines = SKU_REFERENCES.map(
      (column) => sql`EXISTS (SELECT 1 FROM ${column.table} WHERE ${column} = ${sku})`,
    );
    const { rows } = await this.tx.execute(sql`SELECT ${sql.join(lines, sql` OR `)} AS named`);
    return rows[0]?.['named'] === true;
  }

  async blockers(sku: string): Promise<PartBlockers> {
    const openSpks = await this.tx
      .select({ number: spks.spkNumber })
      .from(spkParts)
      .innerJoin(spks, eq(spks.id, spkParts.spkId))
      .where(
        and(
          eq(spkParts.sku, sku),
          inArray(spks.status, [...OPEN_SPK_STATUSES]),
          isNull(spks.deletedAt),
        ),
      )
      .groupBy(spks.id)
      .orderBy(asc(spks.id));
    const draftReceipts = await this.tx
      .select({ number: goodsReceipts.grNumber })
      .from(goodsReceiptItems)
      .innerJoin(goodsReceipts, eq(goodsReceipts.id, goodsReceiptItems.goodsReceiptId))
      .where(
        and(
          eq(goodsReceiptItems.sku, sku),
          eq(goodsReceipts.status, 'Draft'),
          isNull(goodsReceipts.deletedAt),
        ),
      )
      .groupBy(goodsReceipts.id)
      .orderBy(asc(goodsReceipts.id));
    const openOpnames = await this.tx
      .select({ number: stockAdjustments.saNumber })
      .from(stockAdjustmentItems)
      .innerJoin(stockAdjustments, eq(stockAdjustments.id, stockAdjustmentItems.stockAdjustmentId))
      .where(and(eq(stockAdjustmentItems.sku, sku), ne(stockAdjustments.status, 'Approved')))
      .orderBy(asc(stockAdjustments.id));
    const numbers = (rows: { number: string }[]) => rows.map(({ number }) => number);
    return {
      openSpks: numbers(openSpks),
      draftReceipts: numbers(draftReceipts),
      openOpnames: numbers(openOpnames),
    };
  }

  async latestCards(sku: string, limit: number): Promise<{ total: number; cards: PartCardRow[] }> {
    const rows = await this.tx
      .select({
        id: stockCards.id,
        at: stockCards.txAt,
        type: stockCards.transactionType,
        documentNumber: stockCards.referenceDocId,
        qtyIn: stockCards.qtyIn,
        qtyOut: stockCards.qtyOut,
        balanceAfter: stockCards.balanceAfter,
        total: sql<number>`(count(*) OVER ())::int`,
      })
      .from(stockCards)
      .where(eq(stockCards.sku, sku))
      .orderBy(desc(stockCards.id))
      .limit(limit);
    return { total: rows[0]?.total ?? 0, cards: rows.map(({ total: _total, ...card }) => card) };
  }

  async usedOn(sku: string, limit: number): Promise<{ total: number; rows: UsedOnRow[] }> {
    const kept = sql<string>`sum(${stockCards.qtyOut} - ${stockCards.qtyIn})`;
    const lastIssuedAt =
      sql`max(${stockCards.txAt}) FILTER (WHERE ${stockCards.transactionType} = 'GI')`.mapWith(
        stockCards.txAt,
      );
    const rows = await this.tx
      .select({
        spkId: spks.id,
        spkNumber: spks.spkNumber,
        vehicleId: vehicles.id,
        licensePlate: vehicles.licensePlate,
        quantity: kept,
        lastIssuedAt,
        total: sql<number>`(count(*) OVER ())::int`,
      })
      .from(stockCards)
      .innerJoin(spks, eq(spks.id, stockCards.spkId))
      .innerJoin(vehicles, eq(vehicles.id, spks.vehicleId))
      .where(and(eq(stockCards.sku, sku), inArray(stockCards.transactionType, ['GI', 'GIR'])))
      .groupBy(spks.id, vehicles.id)
      .having(sql`${kept} > 0`)
      .orderBy(desc(lastIssuedAt), desc(spks.id))
      .limit(limit);
    return { total: rows[0]?.total ?? 0, rows: rows.map(({ total: _total, ...row }) => row) };
  }

  insert(fields: PartFields): Promise<number> {
    return refuseTakenSku(async () => {
      const [row] = await this.tx
        .insert(partsCatalog)
        .values(toColumns(fields))
        .returning({ id: partsCatalog.id });
      if (!row) throw new Error('parts_catalog insert returned no row');
      return row.id;
    });
  }

  update(id: number, fields: PartFields, version: number): Promise<void> {
    return refuseTakenSku(() =>
      updateWithVersion(this.tx, partsCatalog, id, version, toColumns(fields)),
    );
  }

  setActive(id: number, isActive: boolean, version: number): Promise<void> {
    return updateWithVersion(this.tx, partsCatalog, id, version, { isActive });
  }

  moveRack(id: number, rack: string, version: number): Promise<void> {
    return updateWithVersion(this.tx, partsCatalog, id, version, { rackLocation: rack });
  }

  async holdActive(skus: readonly string[]): Promise<void> {
    if (skus.length === 0) return;
    const rows = await this.tx
      .select({ sku: partsCatalog.sku, isActive: partsCatalog.isActive })
      .from(partsCatalog)
      .where(and(inArray(partsCatalog.sku, [...skus]), isNull(partsCatalog.deletedAt)))
      .orderBy(asc(partsCatalog.sku))
      .for('key share');
    const active = new Set(rows.filter((row) => row.isActive).map((row) => row.sku));
    const refused = skus.find((sku) => !active.has(sku));
    if (refused !== undefined) throw new PartNotOfferedError(refused);
  }
}

export const partGateways = (tx: DbTransaction): PartGateways => ({
  parts: new DrizzlePartGateway(tx),
  audit: new DrizzleAuditGateway(tx),
  idempotency: new DrizzleIdempotencyGateway(tx),
});
