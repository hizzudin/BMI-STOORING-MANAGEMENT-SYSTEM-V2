import type { PartUnit } from '@bmi/shared';
import type { PoolClient } from 'pg';
import { testPool } from './database.js';

/** TASK-301: a catalog part with no stock; a SKU on a part line must exist (DEC-124). */
export async function insertPart(
  sku: string,
  name = `Part ${sku}`,
  unit: PartUnit = 'pcs',
  reorderPoint = '0',
): Promise<string> {
  await testPool().query(
    `INSERT INTO parts_catalog (sku, part_name, unit, reorder_point) VALUES ($1, $2, $3, $4)
     ON CONFLICT (sku) DO NOTHING`,
    [sku, name, unit, reorderPoint],
  );
  return sku;
}

/** TASK-302: a planned line of an SPK that names the part. */
export async function insertPlannedLine(sku: string, spkId: number, qty = '1'): Promise<number> {
  const { rows } = await testPool().query<{ id: string }>(
    `INSERT INTO spk_parts (spk_id, sku, part_name, planned_qty)
     SELECT $1, sku, part_name, $3 FROM parts_catalog WHERE sku = $2 RETURNING id`,
    [spkId, sku, qty],
  );
  return Number(rows[0]?.id);
}

let opnames = 0;

/** TASK-302: a stock sheet with one line that names the part; returns its number. */
export async function insertOpnameRow(
  sku: string,
  userId: number,
  status: 'Draft' | 'Pending_Approval' | 'Approved',
  {
    kind = 'Opname',
    approvedAt = new Date(),
  }: { kind?: 'Opname' | 'Opening'; approvedAt?: Date } = {},
  db: Pick<PoolClient, 'query'> = testPool(),
): Promise<string> {
  const number = `${kind === 'Opname' ? 'SA' : 'OB'}-T${process.pid}-${(opnames += 1)}`;
  await db.query(
    `WITH sheet AS (
       INSERT INTO stock_adjustments (sa_number, kind, adjustment_date, counted_by, status, approved_at)
       VALUES ($1, $2, '2026-12-13', $3, $4, $5::timestamptz AT TIME ZONE 'UTC') RETURNING id)
     INSERT INTO stock_adjustment_items (stock_adjustment_id, sku, system_qty, physical_qty)
     SELECT id, $6, 0, 0 FROM sheet`,
    [number, kind, userId, status, status === 'Approved' ? approvedAt.toISOString() : null, sku],
  );
  return number;
}
