import type { GoodsReceiptStatus } from '@bmi/shared';
import { and, asc, count, desc, eq, gte, ilike, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import type {
  CorrectionRow,
  NewCorrection,
  NewReceiptLine,
  ReceiptGateway,
  ReceiptGateways,
  ReceiptHead,
  ReceiptLineRow,
  ReceiptRow,
  SheetRow,
} from '../../ports/goods-receipts.js';
import { LowStockAlert } from '../../core/inventory/low-stock.js';
import { DrizzleAuditGateway } from './account-gateways.js';
import { DrizzleFileGateway } from './file-gateways.js';
import { DrizzleIdempotencyGateway } from './idempotency-gateway.js';
import { DrizzleLowStockGateway } from './low-stock-gateways.js';
import { DrizzleNotificationGateway } from './notification-gateways.js';
import { updateWithVersion } from './optimistic-lock.js';
import { DrizzlePartGateway } from './part-gateways.js';
import {
  goodsReceiptItems,
  goodsReceipts,
  grCorrections,
  partsCatalog,
  stockAdjustmentItems,
  stockAdjustments,
  storedFiles,
  users,
  vendors,
} from './schema/index.js';
import { DrizzleDocumentNumbers } from './spk-gateways.js';
import { DrizzleStockLedgerGateway } from './stock-ledger-gateway.js';
import { DrizzleSystemModeGateway } from './system-mode-gateways.js';
import type { DbTransaction } from './unit-of-work.js';
import { DrizzleVendorGateway } from './vendor-gateways.js';

const COLUMNS = {
  id: goodsReceipts.id,
  number: goodsReceipts.grNumber,
  status: goodsReceipts.status,
  version: goodsReceipts.version,
  receivedDate: goodsReceipts.receivedDate,
  vendorId: goodsReceipts.vendorId,
  vendorName: vendors.name,
  vendorActive: vendors.isActive,
  poNumber: goodsReceipts.poNumber,
  invoiceNumber: goodsReceipts.invoiceNumber,
  postedAt: goodsReceipts.postedAt,
  postedByName: users.name,
};

const toRow = (row: Omit<ReceiptRow, 'status'> & { status: string }): ReceiptRow => ({
  ...row,
  status: row.status as GoodsReceiptStatus,
});

/** TASK-303 (specs/design.md 5.40, REQ-INV-004, REQ-INV-005): goods_receipts and gr_corrections. */
export class DrizzleReceiptGateway implements ReceiptGateway {
  constructor(private readonly tx: DbTransaction) {}

  async page({ search, offset, limit }: { search: string; offset: number; limit: number }) {
    const pattern = `%${search.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
    const condition = and(
      isNull(goodsReceipts.deletedAt),
      search === ''
        ? undefined
        : or(
            ...[
              goodsReceipts.grNumber,
              vendors.name,
              goodsReceipts.poNumber,
              goodsReceipts.invoiceNumber,
            ].map((column) => ilike(column, pattern)),
          ),
    );
    const [counted] = await this.tx
      .select({ total: count() })
      .from(goodsReceipts)
      .leftJoin(vendors, eq(vendors.id, goodsReceipts.vendorId))
      .where(condition);
    const rows = await this.joined()
      .where(condition)
      .orderBy(desc(goodsReceipts.id))
      .offset(offset)
      .limit(limit);
    return { total: counted?.total ?? 0, rows: rows.map(toRow) };
  }

  async findById(id: number, options: { forUpdate?: boolean } = {}): Promise<ReceiptRow | null> {
    if (options.forUpdate) {
      await this.tx
        .select({ id: goodsReceipts.id })
        .from(goodsReceipts)
        .where(eq(goodsReceipts.id, id))
        .for('update');
    }
    const [row] = await this.joined().where(
      and(eq(goodsReceipts.id, id), isNull(goodsReceipts.deletedAt)),
    );
    return row ? toRow(row) : null;
  }

  async linesOf(receiptIds: readonly number[]): Promise<ReceiptLineRow[]> {
    if (receiptIds.length === 0) return [];
    return this.tx
      .select({
        id: goodsReceiptItems.id,
        receiptId: goodsReceiptItems.goodsReceiptId,
        partId: partsCatalog.id,
        sku: goodsReceiptItems.sku,
        partName: partsCatalog.partName,
        unit: partsCatalog.unit,
        partRack: partsCatalog.rackLocation,
        quantity: goodsReceiptItems.qty,
        unitPrice: goodsReceiptItems.unitPrice,
        expiryDate: goodsReceiptItems.expiryDate,
        rack: goodsReceiptItems.rackLocation,
      })
      .from(goodsReceiptItems)
      .innerJoin(partsCatalog, eq(partsCatalog.sku, goodsReceiptItems.sku))
      .where(inArray(goodsReceiptItems.goodsReceiptId, [...receiptIds]))
      .orderBy(asc(goodsReceiptItems.id));
  }

  async correctionsOf(receiptIds: readonly number[]): Promise<CorrectionRow[]> {
    if (receiptIds.length === 0) return [];
    return this.tx
      .select({
        id: grCorrections.id,
        number: grCorrections.correctionNumber,
        receiptId: goodsReceiptItems.goodsReceiptId,
        lineId: grCorrections.goodsReceiptItemId,
        qtyChange: grCorrections.qtyChange,
        newUnitPrice: grCorrections.newUnitPrice,
        reason: grCorrections.reason,
        postedAt: grCorrections.postedAt,
        byName: users.name,
        fileId: storedFiles.id,
      })
      .from(grCorrections)
      .innerJoin(goodsReceiptItems, eq(goodsReceiptItems.id, grCorrections.goodsReceiptItemId))
      .innerJoin(users, eq(users.id, grCorrections.postedBy))
      .leftJoin(storedFiles, eq(storedFiles.storageKey, grCorrections.invoiceFileUrl))
      .where(inArray(goodsReceiptItems.goodsReceiptId, [...receiptIds]))
      .orderBy(asc(grCorrections.id));
  }

  async insert(number: string, head: ReceiptHead, createdBy: number): Promise<number> {
    const [row] = await this.tx
      .insert(goodsReceipts)
      .values({ ...head, grNumber: number, createdBy })
      .returning({ id: goodsReceipts.id });
    if (!row) throw new Error('goods_receipts insert returned no row');
    return row.id;
  }

  update(
    id: number,
    head: ReceiptHead,
    version: number,
    posted?: { by: number; at: Date },
  ): Promise<void> {
    return updateWithVersion(this.tx, goodsReceipts, id, version, {
      ...head,
      ...(posted ? { status: 'Posted', postedBy: posted.by, postedAt: posted.at } : {}),
    });
  }

  async replaceLines(id: number, lines: readonly NewReceiptLine[]): Promise<void> {
    await this.tx.delete(goodsReceiptItems).where(eq(goodsReceiptItems.goodsReceiptId, id));
    if (lines.length === 0) return;
    await this.tx.insert(goodsReceiptItems).values(
      lines.map(({ quantity, rack, ...line }) => ({
        ...line,
        goodsReceiptId: id,
        qty: quantity,
        rackLocation: rack,
      })),
    );
  }

  remove(id: number, version: number, at: Date): Promise<void> {
    return updateWithVersion(this.tx, goodsReceipts, id, version, { deletedAt: at });
  }

  async fillRacks(id: number): Promise<void> {
    await this.tx
      .update(goodsReceiptItems)
      .set({ rackLocation: sql`${partsCatalog.rackLocation}` })
      .from(partsCatalog)
      .where(
        and(
          eq(partsCatalog.sku, goodsReceiptItems.sku),
          eq(goodsReceiptItems.goodsReceiptId, id),
          isNull(goodsReceiptItems.rackLocation),
        ),
      );
  }

  async insertCorrection({
    number,
    lineId,
    invoiceFile,
    ...correction
  }: NewCorrection): Promise<void> {
    await this.tx.insert(grCorrections).values({
      ...correction,
      correctionNumber: number,
      goodsReceiptItemId: lineId,
      invoiceFileUrl: invoiceFile,
    });
  }

  touch(id: number, version: number): Promise<void> {
    return updateWithVersion(this.tx, goodsReceipts, id, version, {});
  }

  async sheetAgainst(sku: string, since: Date): Promise<SheetRow | null> {
    const [row] = await this.tx
      .select({
        number: stockAdjustments.saNumber,
        kind: stockAdjustments.kind,
        status: stockAdjustments.status,
      })
      .from(stockAdjustmentItems)
      .innerJoin(stockAdjustments, eq(stockAdjustments.id, stockAdjustmentItems.stockAdjustmentId))
      .where(
        and(
          eq(stockAdjustmentItems.sku, sku),
          or(
            and(eq(stockAdjustments.kind, 'Opname'), ne(stockAdjustments.status, 'Approved')),
            and(eq(stockAdjustments.status, 'Approved'), gte(stockAdjustments.approvedAt, since)),
          ),
        ),
      )
      .orderBy(asc(stockAdjustments.id))
      .limit(1);
    if (!row) return null;
    return {
      number: row.number,
      kind: row.kind as SheetRow['kind'],
      approved: row.status === 'Approved',
    };
  }

  private joined() {
    return this.tx
      .select(COLUMNS)
      .from(goodsReceipts)
      .leftJoin(vendors, eq(vendors.id, goodsReceipts.vendorId))
      .leftJoin(users, eq(users.id, goodsReceipts.postedBy))
      .$dynamic();
  }
}

export const receiptGateways = (tx: DbTransaction): ReceiptGateways => ({
  receipts: new DrizzleReceiptGateway(tx),
  parts: new DrizzlePartGateway(tx),
  vendors: new DrizzleVendorGateway(tx),
  numbers: new DrizzleDocumentNumbers(tx),
  ledger: new DrizzleStockLedgerGateway(tx),
  files: new DrizzleFileGateway(tx),
  audit: new DrizzleAuditGateway(tx),
  idempotency: new DrizzleIdempotencyGateway(tx),
  lowStockAlerts: new LowStockAlert({
    notifications: new DrizzleNotificationGateway(tx),
    systemMode: new DrizzleSystemModeGateway(tx),
    lowStock: new DrizzleLowStockGateway(tx),
  }),
});
