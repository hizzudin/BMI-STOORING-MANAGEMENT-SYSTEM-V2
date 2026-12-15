import type { PoolClient } from 'pg';
import { testPool } from './database.js';

// TASK-316 (DEC-177): a stock card names its receipt or issue line, so a test needs a real one.

let sequence = 0;
const nextTag = (prefix: string) => `${prefix}-T${process.pid}-${(sequence += 1)}`;

type Queries = Pick<PoolClient, 'query'>;

async function insertedId(
  sql: string,
  params: unknown[],
  db: Queries = testPool(),
): Promise<number> {
  const { rows } = await db.query<{ id: string }>(`${sql} RETURNING id`, params);
  return Number(rows[0]?.id);
}

/** One line on a new Goods Receipt; with a client of its own the line stays uncommitted. */
export async function insertReceiptLine(
  sku: string,
  userId: number,
  line: { qty?: string; unitPrice?: string } = {},
  db: Queries = testPool(),
): Promise<number> {
  const vendorId = await insertedId(
    `INSERT INTO vendors (code, name, vendor_type) VALUES ($1, $1, 'Supplier')`,
    [nextTag('V').slice(0, 20)],
    db,
  );
  const receiptId = await insertedId(
    `INSERT INTO goods_receipts (gr_number, vendor_id, invoice_number, received_date, created_by)
     VALUES ($1, $2, 'INV-1', '2026-12-12', $3)`,
    [nextTag('GR'), vendorId, userId],
    db,
  );
  return insertedId(
    `INSERT INTO goods_receipt_items (goods_receipt_id, sku, qty, unit_price) VALUES ($1, $2, $3, $4)`,
    [receiptId, sku, line.qty ?? '10', line.unitPrice ?? '100'],
    db,
  );
}

export interface IssuedTo {
  spkId: number;
  stepId: number;
  vehicleId: number;
  userId: number;
}

/** One Goods Issue with several lines (TASK-305: one document, five parts). */
export async function insertIssueDocument(
  skus: readonly string[],
  to: IssuedTo,
  qtys: readonly string[] = [],
): Promise<{ number: string; itemIds: number[] }> {
  const number = nextTag('GI');
  const issueId = await insertedId(
    `INSERT INTO goods_issues (gi_number, spk_id, assignment_id, vehicle_id, issued_date, issued_by)
     VALUES ($1, $2, $3, $4, '2026-12-12', $5)`,
    [number, to.spkId, to.stepId, to.vehicleId, to.userId],
  );
  const itemIds: number[] = [];
  for (const [index, sku] of skus.entries()) {
    itemIds.push(
      await insertedId(
        `INSERT INTO goods_issue_items (goods_issue_id, sku, qty, unit_cost) VALUES ($1, $2, $3, $4)`,
        [issueId, sku, qtys[index] ?? '1', '100'],
      ),
    );
  }
  return { number, itemIds };
}

/** One line on a new Goods Issue. */
export async function insertIssueLine(
  sku: string,
  to: IssuedTo,
  line: { qty?: string; unitCost?: string } = {},
): Promise<number> {
  const issueId = await insertedId(
    `INSERT INTO goods_issues (gi_number, spk_id, assignment_id, vehicle_id, issued_date, issued_by)
     VALUES ($1, $2, $3, $4, '2026-12-12', $5)`,
    [nextTag('GI'), to.spkId, to.stepId, to.vehicleId, to.userId],
  );
  return insertedId(
    `INSERT INTO goods_issue_items (goods_issue_id, sku, qty, unit_cost) VALUES ($1, $2, $3, $4)`,
    [issueId, sku, line.qty ?? '1', line.unitCost ?? '100'],
  );
}
