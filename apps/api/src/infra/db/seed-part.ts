import type { PartUnit } from '@bmi/shared';
import { sql } from 'drizzle-orm';
import { drizzle, type NodePgClient } from 'drizzle-orm/node-postgres';
import { StockLedger } from '../../core/inventory/stock-ledger.js';
import { NoLowStockAlert } from '../../core/inventory/low-stock.js';
import { DrizzleStockLedgerGateway } from './stock-ledger-gateway.js';
import type { DbTransaction } from './unit-of-work.js';

export interface SeedPart {
  sku: string;
  name: string;
  category: string;
  unit: PartUnit;
  brand: string | null;
  reorderPoint: string;
  rack: string | null;
  isActive?: boolean;
  /** A posted receipt that brings the stock in; none leaves the part at 0. */
  receipt?: { number: string; vendorId: number; userId: number; qty: string; unitPrice: string };
  /** Units of that receipt that went to an SPK. */
  issue?: { number: string; spkId: number; stepId: number; vehicleId: number; qty: string };
}

/**
 * TASK-302: one part of the trial and e2e seeds. Its stock comes from a receipt posted through the
 * ledger (BR-06), so the caller's transaction commits with a card for it.
 */
export async function seedPart(client: NodePgClient, part: SeedPart): Promise<void> {
  const tx = drizzle(client) as unknown as DbTransaction;
  await tx.execute(
    sql`INSERT INTO parts_catalog (sku, part_name, category, unit, brand, reorder_point, rack_location, is_active)
        VALUES (${part.sku}, ${part.name}, ${part.category}, ${part.unit}, ${part.brand},
          ${part.reorderPoint}, ${part.rack}, ${part.isActive ?? true})`,
  );
  if (!part.receipt) return;
  const { number, vendorId, userId, qty, unitPrice } = part.receipt;
  const { rows: receipt } = await tx.execute(
    sql`INSERT INTO goods_receipts (gr_number, vendor_id, invoice_number, received_date, status, created_by,
          posted_by, posted_at)
        VALUES (${number}, ${vendorId}, 'INV-SEED', (now() AT TIME ZONE 'Asia/Jakarta')::date, 'Posted',
          ${userId}, ${userId}, now() AT TIME ZONE 'UTC')
        RETURNING id`,
  );
  const { rows: line } = await tx.execute(
    sql`INSERT INTO goods_receipt_items (goods_receipt_id, sku, qty, unit_price)
        VALUES (${receipt[0]?.['id']}, ${part.sku}, ${qty}, ${unitPrice}) RETURNING id`,
  );
  // TASK-305 (DEC-182): both seeds write Live; the seed never raises a Low Stock alert.
  const ledger = new StockLedger(new DrizzleStockLedgerGateway(tx), new NoLowStockAlert());
  await ledger.post({ number, userId, at: new Date(), issuedTo: null }, [
    { type: 'GR', sku: part.sku, receiptItemId: Number(line[0]?.['id']), qty, unitPrice },
  ]);
  if (!part.issue) return;
  const { spkId, stepId, vehicleId } = part.issue;
  const { rows: issue } = await tx.execute(
    sql`INSERT INTO goods_issues (gi_number, spk_id, assignment_id, vehicle_id, issued_date, issued_by)
        VALUES (${part.issue.number}, ${spkId}, ${stepId}, ${vehicleId},
          (now() AT TIME ZONE 'Asia/Jakarta')::date, ${userId})
        RETURNING id`,
  );
  const { rows: issued } = await tx.execute(
    sql`INSERT INTO goods_issue_items (goods_issue_id, sku, qty, unit_cost)
        VALUES (${issue[0]?.['id']}, ${part.sku}, ${part.issue.qty}, ${unitPrice}) RETURNING id`,
  );
  await ledger.post(
    { number: part.issue.number, userId, at: new Date(), issuedTo: { spkId, vehicleId } },
    [{ type: 'GI', sku: part.sku, issueItemId: Number(issued[0]?.['id']), qty: part.issue.qty }],
  );
}
