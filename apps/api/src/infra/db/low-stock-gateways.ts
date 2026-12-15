import { and, asc, eq, isNull } from 'drizzle-orm';
import type { LowStockGateway, LowStockPart } from '../../ports/low-stock.js';
import { partsCatalog } from './schema/index.js';
import type { DbTransaction } from './unit-of-work.js';

/**
 * TASK-305 (specs/design.md 5.42, DEC-181, DEC-182): the active, not deleted parts for the Go live
 * sweep. The alert filters them with `isBelowReorder` itself, so there is one rule and no second SQL
 * predicate; the soft-deleted parts are left out here because the rule does not know about deletion.
 */
export class DrizzleLowStockGateway implements LowStockGateway {
  constructor(private readonly tx: DbTransaction) {}

  activeParts(): Promise<LowStockPart[]> {
    return this.tx
      .select({
        id: partsCatalog.id,
        sku: partsCatalog.sku,
        name: partsCatalog.partName,
        unit: partsCatalog.unit,
        quantity: partsCatalog.stockQty,
        reorderPoint: partsCatalog.reorderPoint,
        isActive: partsCatalog.isActive,
      })
      .from(partsCatalog)
      .where(and(eq(partsCatalog.isActive, true), isNull(partsCatalog.deletedAt)))
      .orderBy(asc(partsCatalog.sku));
  }
}
