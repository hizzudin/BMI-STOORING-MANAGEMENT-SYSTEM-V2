import { cp, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type pg from 'pg';
import { beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../../../src/infra/db/migrate.js';
import {
  adminUrl,
  testPool,
  urlForDatabase,
  withConnection,
  workerDatabaseName,
} from '../harness/database.js';
import { insertPart } from '../harness/parts.js';
import { insertAccount } from '../iam/auth-harness.js';

// TASK-301 (specs/design.md 5.37, BR-06, DEC-124, DEC-176): the inventory tables of §9.7 and §9.8,
// the references earlier tasks left open, and the guard that stock never changes without a card.

const MIGRATIONS_DIR = join(import.meta.dirname, '../../../migrations');

const INVENTORY_TABLES = [
  'goods_issue_items',
  'goods_issues',
  'goods_receipt_items',
  'goods_receipts',
  'gr_corrections',
  'parts_catalog',
  'spk_purchase_lines',
  'spk_purchases',
  'stock_adjustment_items',
  'stock_adjustments',
  'stock_cards',
];

let userId = 0;
let sequence = 0;

const query = (sql: string, params: unknown[] = []) => testPool().query(sql, params);
const nextTag = () => `M22-${(sequence += 1)}`;

async function insertedId(sql: string, params: unknown[]): Promise<number> {
  const { rows } = await query(`${sql} RETURNING id`, params);
  return Number(rows[0]?.id);
}

async function insertReceiptLine(sku: string): Promise<number> {
  const vendorId = await insertedId(
    `INSERT INTO vendors (code, name, vendor_type) VALUES ($1, $1, 'Supplier')`,
    [nextTag()],
  );
  const receiptId = await insertedId(
    `INSERT INTO goods_receipts (gr_number, vendor_id, invoice_number, received_date, created_by)
     VALUES ($1, $2, 'INV-1', '2026-12-12', $3)`,
    [nextTag(), vendorId, userId],
  );
  return insertedId(
    `INSERT INTO goods_receipt_items (goods_receipt_id, sku, qty, unit_price) VALUES ($1, $2, 10, 100)`,
    [receiptId, sku],
  );
}

/** A card, and the part set to `stockQty`, in one transaction, as the ledger writes them. */
async function saveCard(
  sku: string,
  card: { qtyIn?: number; qtyOut?: number; balance: number },
  stockQty = card.balance,
): Promise<void> {
  const client = await testPool().connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO stock_cards (sku, transaction_type, reference_doc_id, qty_in, qty_out,
         balance_after, unit_cost, average_after, user_id)
       VALUES ($1, 'GR', 'GR-TEST', $2, $3, $4, 100, 100, $5)`,
      [sku, card.qtyIn ?? 0, card.qtyOut ?? 0, card.balance, userId],
    );
    await client.query(
      `UPDATE parts_catalog SET stock_qty = $2, average_cost = 100 WHERE sku = $1`,
      [sku, stockQty],
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

beforeAll(async () => {
  userId = (await insertAccount({ role: 'Warehouse_Manager' })).id;
});

describe('BR-06 migration 0022 inventory', () => {
  it('BR-06 the eleven tables exist with the standard columns of §9.0', async () => {
    const { rows } = await query(
      `SELECT table_name, array_agg(column_name::text) AS columns FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = ANY($1) GROUP BY table_name ORDER BY table_name`,
      [INVENTORY_TABLES],
    );
    expect(rows.map((row) => row.table_name)).toEqual(INVENTORY_TABLES);
    for (const row of rows) {
      expect(row.columns).toEqual(expect.arrayContaining(['id', 'created_at', 'updated_at']));
    }
    const softDeleted = rows.filter((row) => row.columns.includes('deleted_at'));
    expect(softDeleted.map((row) => row.table_name)).toEqual(['goods_receipts', 'parts_catalog']);
  });

  it.each([
    ['spk_parts', 'sku', 'parts_catalog'],
    ['spk_parts', 'goods_issue_item_id', 'goods_issue_items'],
    ['spk_check_items', 'sku', 'parts_catalog'],
    ['gr_corrections', 'goods_receipt_item_id', 'goods_receipt_items'],
  ])('BR-06 DEC-124 %s.%s references %s (ON DELETE RESTRICT)', async (table, column, target) => {
    const { rows } = await query(
      `SELECT confrel.relname AS target, c.confdeltype AS on_delete
       FROM pg_constraint c
       JOIN pg_class rel ON rel.oid = c.conrelid
       JOIN pg_class confrel ON confrel.oid = c.confrelid
       JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
       WHERE c.contype = 'f' AND rel.relname = $1 AND a.attname = $2`,
      [table, column],
    );
    expect(rows).toEqual([{ target, on_delete: 'r' }]);
  });

  it.each(['gr_number_seq', 'grc_number_seq', 'gi_number_seq', 'sa_number_seq', 'ob_number_seq'])(
    'BR-06 NFR-15 %s exists and counts up',
    async (name) => {
      const first = await query(`SELECT nextval('${name}')::int AS value`);
      const second = await query(`SELECT nextval('${name}')::int AS value`);
      expect(second.rows[0]?.value).toBe(Number(first.rows[0]?.value) + 1);
    },
  );

  it('BR-06 a correction needs a reason and a change', async () => {
    const lineId = await insertReceiptLine(await insertPart(nextTag()));
    const correct = (qtyChange: number, price: number | null, reason: string) =>
      query(
        `INSERT INTO gr_corrections (correction_number, goods_receipt_item_id, qty_change,
           new_unit_price, reason, posted_by) VALUES ($1, $2, $3, $4, $5, $6)`,
        [nextTag(), lineId, qtyChange, price, reason, userId],
      );
    await expect(correct(-1, null, '  ')).rejects.toThrow(/check constraint/);
    await expect(correct(0, null, 'Wrong price')).rejects.toThrow(/check constraint/);
    await expect(correct(0, 120, 'Wrong price')).resolves.toBeTruthy();
  });

  it('BR-06 DEC-176 an opname variance needs a reason and a note, an opening line does not', async () => {
    const adjustmentId = await insertedId(
      `INSERT INTO stock_adjustments (sa_number, adjustment_date, counted_by) VALUES ($1, '2026-12-12', $2)`,
      [nextTag(), userId],
    );
    const line = async (
      physical: number,
      reason: string | null,
      note: string,
      cost: number | null,
    ) =>
      query(
        `INSERT INTO stock_adjustment_items (stock_adjustment_id, sku, system_qty, physical_qty,
           reason_code, explanation, unit_cost) VALUES ($1, $2, 0, $3, $4, $5, $6) RETURNING variance`,
        [adjustmentId, await insertPart(nextTag()), physical, reason, note, cost],
      );
    await expect(line(3, null, 'Found one box', null)).rejects.toThrow(/check constraint/);
    await expect(line(3, 'Found', ' ', null)).rejects.toThrow(/check constraint/);
    await expect(line(0, null, '', null)).resolves.toBeTruthy();
    expect((await line(3, 'Found', 'Found one box', null)).rows).toEqual([{ variance: 3 }]);
    await expect(line(420, null, '', 76500)).resolves.toBeTruthy();
  });

  it('BR-06 TX-18 a deleted part keeps its SKU; a deleted receipt frees its number', async () => {
    const sku = await insertPart(nextTag());
    await query(`UPDATE parts_catalog SET deleted_at = now() WHERE sku = $1`, [sku]);
    await expect(
      query(`INSERT INTO parts_catalog (sku, part_name) VALUES ($1, 'Again')`, [sku]),
    ).rejects.toThrow(/duplicate key/);

    await insertReceiptLine(await insertPart(nextTag()));
    const copyReceipt = () =>
      query(
        `INSERT INTO goods_receipts (gr_number, vendor_id, invoice_number, received_date, created_by)
         SELECT gr_number, vendor_id, invoice_number, received_date, created_by FROM goods_receipts
         ORDER BY id LIMIT 1`,
      );
    await expect(copyReceipt()).rejects.toThrow(/duplicate key/);
    await query(
      `UPDATE goods_receipts SET deleted_at = now() WHERE id = (SELECT min(id) FROM goods_receipts)`,
    );
    await expect(copyReceipt()).resolves.toBeTruthy();
  });

  it('BR-06 stock_cards refuses an UPDATE and a DELETE, and a row with both in and out', async () => {
    const sku = await insertPart(nextTag());
    await saveCard(sku, { qtyIn: 5, balance: 5 });
    await expect(query(`UPDATE stock_cards SET qty_in = 6 WHERE sku = $1`, [sku])).rejects.toThrow(
      /append-only/,
    );
    await expect(query(`DELETE FROM stock_cards WHERE sku = $1`, [sku])).rejects.toThrow(
      /append-only/,
    );
    await expect(saveCard(sku, { qtyIn: 2, qtyOut: 1, balance: 6 })).rejects.toThrow(
      /check constraint/,
    );
  });

  it('BR-06 stock and average cost cannot change without a stock card', async () => {
    const sku = await insertPart(nextTag());
    await expect(
      query(`UPDATE parts_catalog SET stock_qty = 5 WHERE sku = $1`, [sku]),
    ).rejects.toThrow(/stock card/);
    await expect(
      query(`UPDATE parts_catalog SET average_cost = 5 WHERE sku = $1`, [sku]),
    ).rejects.toThrow(/stock card/);
    await expect(
      query(`INSERT INTO parts_catalog (sku, part_name, stock_qty) VALUES ($1, 'Seeded', 5)`, [
        nextTag(),
      ]),
    ).rejects.toThrow(/stock card/);
    await expect(
      query(`UPDATE parts_catalog SET part_name = 'Renamed' WHERE sku = $1`, [sku]),
    ).resolves.toBeTruthy();
  });

  it('BR-06 a stock card that differs from the stock of its part is refused', async () => {
    const sku = await insertPart(nextTag());
    await expect(saveCard(sku, { qtyIn: 5, balance: 5 }, 4)).rejects.toThrow(/stock card/);
    const { rows } = await query(`SELECT count(*)::int AS total FROM stock_cards WHERE sku = $1`, [
      sku,
    ]);
    expect(rows).toEqual([{ total: 0 }]);
  });
});

describe('BR-06 migration 0022 on a database that holds rows', () => {
  async function insertPartLine(client: pg.Client, sku: string): Promise<void> {
    const one = async (sql: string, params: unknown[] = []) =>
      Number((await client.query(`${sql} RETURNING id`, params)).rows[0]?.id);
    const user = await one(
      `INSERT INTO users (name, email, password_hash) VALUES ('Planner', 'planner@bmi.test', 'x')`,
    );
    const layout = await one(
      `INSERT INTO chassis_layouts (code, name, definition, axle_count, tyre_count) VALUES ('L', 'L', '{}', 1, 2)`,
    );
    const klass = await one(
      `INSERT INTO vehicle_classes (code, name, default_chassis_layout_id) VALUES ('C', 'C', $1)`,
      [layout],
    );
    const vehicle = await one(
      `INSERT INTO vehicles (license_plate, vehicle_class_id, chassis_layout_id) VALUES ('B 1 X', $1, $2)`,
      [klass, layout],
    );
    const spk = await one(
      `INSERT INTO spks (spk_number, vehicle_id, title, category, request_source, description, created_by)
       VALUES ('SPK-1', $1, 'Old', 'PM', 'Manual_Planner', '', $2)`,
      [vehicle, user],
    );
    await one(`INSERT INTO spk_parts (spk_id, sku, part_name) VALUES ($1, $2, 'Old line')`, [
      spk,
      sku,
    ]);
  }

  it('BR-06 DEC-124 fails whole on a part line with an unknown SKU, and runs once it is resolved', async () => {
    const before = await mkdtemp(join(tmpdir(), 'bmi-inventory-'));
    const database = `${workerDatabaseName()}_inventory`;
    try {
      for (const name of await readdir(MIGRATIONS_DIR)) {
        if (name < '0022') await cp(join(MIGRATIONS_DIR, name), join(before, name));
      }
      await withConnection(adminUrl(), async (admin) => {
        await admin.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
        await admin.query(`CREATE DATABASE ${database}`);
      });
      await withConnection(urlForDatabase(database), async (client) => {
        await runMigrations(client, before);
        await insertPartLine(client, 'GHOST-1');
        await expect(runMigrations(client, MIGRATIONS_DIR)).rejects.toThrow(
          /0022_inventory\.sql failed.*foreign key/,
        );
        const { rows } = await client.query(`SELECT to_regclass('parts_catalog') AS found`);
        expect(rows).toEqual([{ found: null }]);

        await client.query(`UPDATE spk_parts SET sku = NULL, tyre_size = '11R22.5'`);
        expect((await runMigrations(client, MIGRATIONS_DIR))[0]).toBe('0022_inventory.sql');
      });
    } finally {
      await rm(before, { recursive: true });
      await withConnection(adminUrl(), (admin) =>
        admin.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`),
      );
    }
  });
});
