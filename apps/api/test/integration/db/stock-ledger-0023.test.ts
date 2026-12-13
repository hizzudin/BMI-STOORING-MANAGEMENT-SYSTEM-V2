import { PART_UNITS } from '@bmi/shared';
import type pg from 'pg';
import { beforeAll, describe, expect, it } from 'vitest';
import { testPool } from '../harness/database.js';
import {
  codelessRow,
  insertModuleRow,
  insertSpkWithSteps,
  insertVehicle,
} from '../harness/modules.js';
import {
  inSchemaBefore,
  insertOldPartLine,
  insertOldUser,
  runMigrationFile,
} from '../harness/old-schema.js';
import { insertPart } from '../harness/parts.js';
import { insertIssueLine, insertReceiptLine, type IssuedTo } from '../harness/stock-lines.js';
import { insertAccount } from '../iam/auth-harness.js';

// TASK-316 (specs/design.md 5.38, BR-06, DEC-177): part quantities with two decimals, the units of a
// part, and the receipt or issue line that a stock card belongs to.

const MIGRATION = '0023_stock_ledger_revision.sql';

let to: IssuedTo;
let sequence = 0;

const query = (sql: string, params: unknown[] = []) => testPool().query(sql, params);
const nextSku = () => `M23-${(sequence += 1)}`;

interface Card {
  type: string;
  receiptItemId?: number;
  issueItemId?: number;
}

/** A card that moves nothing, so the stock of the part stays 0. */
const insertCard = (sku: string, card: Card) =>
  query(
    `INSERT INTO stock_cards (sku, transaction_type, reference_doc_id, balance_after, unit_cost,
       average_after, user_id, goods_receipt_item_id, goods_issue_item_id)
     VALUES ($1, $2, 'DOC-1', 0, 0, 0, $3, $4, $5)`,
    [sku, card.type, to.userId, card.receiptItemId ?? null, card.issueItemId ?? null],
  );

beforeAll(async () => {
  const userId = (await insertAccount({ role: 'Warehouse_Manager' })).id;
  await insertModuleRow(codelessRow('Stock_Card_Step', 'Issue step'));
  const vehicleId = await insertVehicle();
  const { spkId, stepIds } = await insertSpkWithSteps(vehicleId, userId, ['Stock_Card_Step']);
  to = { spkId, stepId: stepIds[0] ?? 0, vehicleId, userId };
});

describe('BR-06 migration 0023 stock ledger revision', () => {
  it.each([
    ['parts_catalog', 'stock_qty'],
    ['parts_catalog', 'reorder_point'],
    ['goods_receipt_items', 'qty'],
    ['gr_corrections', 'qty_change'],
    ['goods_issue_items', 'qty'],
    ['stock_adjustment_items', 'system_qty'],
    ['stock_adjustment_items', 'physical_qty'],
    ['stock_adjustment_items', 'variance'],
    ['stock_cards', 'qty_in'],
    ['stock_cards', 'qty_out'],
    ['stock_cards', 'balance_after'],
    ['spk_parts', 'planned_qty'],
    ['spk_parts', 'qty'],
  ])('BR-06 DEC-177 %s.%s has two decimals', async (table, column) => {
    const { rows } = await query(
      `SELECT data_type, numeric_precision, numeric_scale FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2`,
      [table, column],
    );
    expect(rows).toEqual([{ data_type: 'numeric', numeric_precision: 10, numeric_scale: 2 }]);
  });

  it('BR-06 DEC-177 the variance of an opname is still computed', async () => {
    const { rows: sheet } = await query(
      `INSERT INTO stock_adjustments (sa_number, adjustment_date, counted_by)
       VALUES ('SA-M23', '2026-12-13', $1) RETURNING id`,
      [to.userId],
    );
    const { rows } = await query(
      `INSERT INTO stock_adjustment_items (stock_adjustment_id, sku, system_qty, physical_qty,
         reason_code, explanation) VALUES ($1, $2, 4, 2.5, 'Lost', 'Spilled') RETURNING variance`,
      [sheet[0]?.id, await insertPart(nextSku())],
    );
    expect(rows).toEqual([{ variance: '-1.50' }]);
  });

  it('BR-06 DEC-177 a part has one of the eleven units', async () => {
    for (const unit of PART_UNITS) {
      await expect(insertPart(nextSku(), 'Any part', unit)).resolves.toBeTruthy();
    }
    await expect(
      query(`INSERT INTO parts_catalog (sku, part_name, unit) VALUES ($1, 'Any part', 'box')`, [
        nextSku(),
      ]),
    ).rejects.toThrow(/check constraint/);
  });

  it('BR-06 DEC-177 a card names its line exactly when its type has one', async () => {
    const sku = await insertPart(nextSku());
    const receiptItemId = await insertReceiptLine(sku, to.userId);
    const issueItemId = await insertIssueLine(sku, to);
    for (const type of ['GR', 'GRC']) {
      await expect(insertCard(sku, { type })).rejects.toThrow(/check constraint/);
      await expect(insertCard(sku, { type, issueItemId })).rejects.toThrow(/check constraint/);
      await expect(insertCard(sku, { type, receiptItemId })).resolves.toBeTruthy();
    }
    for (const type of ['GI', 'GIR']) {
      await expect(insertCard(sku, { type })).rejects.toThrow(/check constraint/);
      await expect(insertCard(sku, { type, receiptItemId })).rejects.toThrow(/check constraint/);
      await expect(insertCard(sku, { type, issueItemId })).resolves.toBeTruthy();
    }
    for (const type of ['SA', 'OB']) {
      await expect(insertCard(sku, { type, receiptItemId })).rejects.toThrow(/check constraint/);
      await expect(insertCard(sku, { type, issueItemId })).rejects.toThrow(/check constraint/);
      await expect(insertCard(sku, { type })).resolves.toBeTruthy();
    }
  });

  it('BR-06 DEC-177 a line is received and issued once, and corrected or returned many times', async () => {
    const sku = await insertPart(nextSku());
    const receiptItemId = await insertReceiptLine(sku, to.userId);
    const issueItemId = await insertIssueLine(sku, to);
    await insertCard(sku, { type: 'GR', receiptItemId });
    await insertCard(sku, { type: 'GI', issueItemId });
    await expect(insertCard(sku, { type: 'GR', receiptItemId })).rejects.toThrow(/duplicate key/);
    await expect(insertCard(sku, { type: 'GI', issueItemId })).rejects.toThrow(/duplicate key/);
    for (let time = 0; time < 2; time += 1) {
      await insertCard(sku, { type: 'GRC', receiptItemId });
      await insertCard(sku, { type: 'GIR', issueItemId });
    }
  });

  it('BR-06 stock still cannot change without a stock card', async () => {
    const sku = await insertPart(nextSku(), 'Engine oil', 'L');
    await expect(
      query(`UPDATE parts_catalog SET stock_qty = 2.5 WHERE sku = $1`, [sku]),
    ).rejects.toThrow(/stock card/);
  });
});

describe('BR-06 migration 0023 on a database that holds rows', () => {
  const insertOldPart = async (client: pg.PoolClient, sku: string, unit = 'pcs') => {
    await client.query(`INSERT INTO parts_catalog (sku, part_name, unit) VALUES ($1, 'Old', $2)`, [
      sku,
      unit,
    ]);
    // The stock check waits for the commit; a table with a waiting check cannot be altered.
    await client.query('SET CONSTRAINTS ALL IMMEDIATE');
  };

  it('BR-06 DEC-177 a whole quantity of an SPK part line keeps its value', async () => {
    await inSchemaBefore('0023', async (client) => {
      await insertOldPart(client, 'OLD-1');
      await insertOldPartLine(client, 'OLD-1', 4);
      await runMigrationFile(client, MIGRATION);
      const { rows } = await client.query(`SELECT planned_qty, qty FROM spk_parts`);
      expect(rows).toEqual([{ planned_qty: '0.00', qty: '4.00' }]);
    });
  });

  it('BR-06 DEC-177 fails on a part with another unit', async () => {
    await inSchemaBefore('0023', async (client) => {
      await insertOldPart(client, 'OLD-1', 'box');
      await expect(runMigrationFile(client, MIGRATION)).rejects.toThrow(/parts_catalog/);
    });
  });

  it('BR-06 DEC-177 fails on a receipt card without its line', async () => {
    await inSchemaBefore('0023', async (client) => {
      const userId = await insertOldUser(client);
      await insertOldPart(client, 'OLD-1');
      await client.query(
        `INSERT INTO stock_cards (sku, transaction_type, reference_doc_id, balance_after, unit_cost,
           average_after, user_id) VALUES ('OLD-1', 'GR', 'GR-1', 0, 0, 0, $1)`,
        [userId],
      );
      await expect(runMigrationFile(client, MIGRATION)).rejects.toThrow(/stock_cards/);
    });
  });
});
