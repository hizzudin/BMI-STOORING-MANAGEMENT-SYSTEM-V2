import type { PartUnit } from '@bmi/shared';
import { testPool } from './database.js';

/** TASK-301: a catalog part with no stock; a SKU on a part line must exist (DEC-124). */
export async function insertPart(
  sku: string,
  name = `Part ${sku}`,
  unit: PartUnit = 'pcs',
): Promise<string> {
  await testPool().query(
    `INSERT INTO parts_catalog (sku, part_name, unit) VALUES ($1, $2, $3)
     ON CONFLICT (sku) DO NOTHING`,
    [sku, name, unit],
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

/** TASK-302: a stock opname with one line that names the part; returns its number. */
export async function insertOpnameRow(
  sku: string,
  userId: number,
  status: 'Draft' | 'Pending_Approval' | 'Approved',
): Promise<string> {
  const number = `SA-T${process.pid}-${(opnames += 1)}`;
  await testPool().query(
    `WITH sheet AS (
       INSERT INTO stock_adjustments (sa_number, adjustment_date, counted_by, status)
       VALUES ($1, '2026-12-13', $2, $3) RETURNING id)
     INSERT INTO stock_adjustment_items (stock_adjustment_id, sku, system_qty, physical_qty)
     SELECT id, $4, 0, 0 FROM sheet`,
    [number, userId, status, sku],
  );
  return number;
}
