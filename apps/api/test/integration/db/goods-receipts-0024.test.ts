import type pg from 'pg';
import { beforeAll, describe, expect, it } from 'vitest';
import { NoLowStockAlert } from '../../../src/core/inventory/low-stock.js';
import { StockLedger } from '../../../src/core/inventory/stock-ledger.js';
import { DrizzleStockLedgerGateway } from '../../../src/infra/db/stock-ledger-gateway.js';
import { testPool } from '../harness/database.js';
import { openTransaction } from '../harness/locks.js';
import { inSchemaBefore, insertOldUser, runMigrationFile } from '../harness/old-schema.js';
import { insertPart } from '../harness/parts.js';
import { insertReceiptLine } from '../harness/stock-lines.js';
import { insertAccount } from '../iam/auth-harness.js';

// TASK-303 (specs/design.md 5.40, DEC-179): drafts with empty fields, the moment a receipt was posted
// and a sheet approved, and a stock card that names a line of its own part.

const MIGRATION = '0024_goods_receipts.sql';
const query = (sql: string, params: unknown[] = []) => testPool().query(sql, params);

let userId: number;
let vendorId: number;

beforeAll(async () => {
  userId = (await insertAccount({ role: 'Warehouse_Manager' })).id;
  const { rows } = await query(
    `INSERT INTO vendors (code, name, vendor_type) VALUES ('M24', 'M24', 'Supplier') RETURNING id`,
  );
  vendorId = Number(rows[0]?.id);
});

describe('REQ-INV-004 migration 0024 goods receipts (DEC-179)', () => {
  const insertReceipt = (number: string, values: Record<string, unknown>) => {
    const row = { gr_number: number, received_date: '2026-12-13', created_by: userId, ...values };
    const names = Object.keys(row);
    return query(
      `INSERT INTO goods_receipts (${names.join(', ')})
       VALUES (${names.map((_, index) => `$${index + 1}`).join(', ')}) RETURNING id, version`,
      Object.values(row),
    );
  };
  const posted = { status: 'Posted', posted_by: 0, posted_at: '2026-12-13 03:00' };

  it('a draft may miss its vendor, invoice number, quantity and price', async () => {
    const { rows } = await insertReceipt('GR-M24-1', {});
    expect(rows[0]?.version).toBe(1);
    const sku = await insertPart('M24-1');
    await expect(
      query(`INSERT INTO goods_receipt_items (goods_receipt_id, sku) VALUES ($1, $2)`, [
        rows[0]?.id,
        sku,
      ]),
    ).resolves.toBeTruthy();
  });

  it.each([
    ['vendor', { invoice_number: 'INV' }],
    ['invoice number', { vendor_id: 0 }],
    ['time of posting', { vendor_id: 0, invoice_number: 'INV', posted_at: null }],
  ])('a posted receipt without its %s is refused', async (name, values) => {
    const row = { ...posted, posted_by: userId, ...values };
    if ('vendor_id' in row) row.vendor_id = vendorId;
    await expect(insertReceipt(`GR-M24-${name.slice(0, 3)}`, row)).rejects.toThrow(
      /check constraint/,
    );
  });

  it('a complete receipt is posted', async () => {
    await expect(
      insertReceipt('GR-M24-ok', {
        ...posted,
        posted_by: userId,
        vendor_id: vendorId,
        invoice_number: 'INV',
      }),
    ).resolves.toBeTruthy();
  });

  it('REQ-INV-005 an approved stock sheet has the time of its approval', async () => {
    const insertSheet = (number: string, approvedAt: string | null) =>
      query(
        `INSERT INTO stock_adjustments (sa_number, adjustment_date, counted_by, status, approved_at)
         VALUES ($1, '2026-12-13', $2, 'Approved', $3)`,
        [number, userId, approvedAt],
      );
    await expect(insertSheet('SA-M24-1', null)).rejects.toThrow(/check constraint/);
    await expect(insertSheet('SA-M24-2', '2026-12-13 03:00')).resolves.toBeTruthy();
  });
});

describe('BR-06 a card names a line of its own part (DEC-179)', () => {
  it('the ledger cannot post a receipt line for another part', async () => {
    const lineOfA = await insertReceiptLine(await insertPart('M24-A'), userId);
    const other = await insertPart('M24-B');
    const { tx, end } = await openTransaction();
    try {
      await expect(
        new StockLedger(new DrizzleStockLedgerGateway(tx), new NoLowStockAlert()).post(
          { number: 'GR-M24-X', userId, at: new Date(), issuedTo: null },
          [{ type: 'GR', sku: other, receiptItemId: lineOfA, qty: '1', unitPrice: '100' }],
        ),
      ).rejects.toMatchObject({ cause: { constraint: 'stock_cards_receipt_line_sku_fkey' } });
    } finally {
      await end('ROLLBACK');
    }
  });
});

describe('REQ-INV-004 migration 0024 on a database that holds rows', () => {
  const insertOldReceipt = async (client: pg.PoolClient, postedAt: string | null) => {
    const user = await insertOldUser(client);
    const { rows: vendor } = await client.query(
      `INSERT INTO vendors (code, name, vendor_type) VALUES ('V', 'V', 'Supplier') RETURNING id`,
    );
    const { rows: receipt } = await client.query(
      `INSERT INTO goods_receipts (gr_number, vendor_id, invoice_number, received_date, status,
         created_by, posted_by, posted_at)
       VALUES ('GR-OLD', $1, 'INV-OLD', '2026-12-12', 'Posted', $2, $2, $3) RETURNING id`,
      [vendor[0]?.id, user, postedAt],
    );
    await client.query(`INSERT INTO parts_catalog (sku, part_name) VALUES ('OLD', 'Old')`);
    await client.query(
      `INSERT INTO goods_receipt_items (goods_receipt_id, sku, qty, unit_price)
       VALUES ($1, 'OLD', 2.5, 100)`,
      [receipt[0]?.id],
    );
    await client.query('SET CONSTRAINTS ALL IMMEDIATE');
  };

  it('keeps a posted receipt as it is', async () => {
    await inSchemaBefore('0024', async (client) => {
      await insertOldReceipt(client, '2026-12-12 03:00');
      await runMigrationFile(client, MIGRATION);
      const { rows } = await client.query(
        `SELECT r.gr_number, r.invoice_number, r.version, i.qty, i.unit_price
         FROM goods_receipts r JOIN goods_receipt_items i ON i.goods_receipt_id = r.id`,
      );
      expect(rows).toEqual([
        {
          gr_number: 'GR-OLD',
          invoice_number: 'INV-OLD',
          version: 1,
          qty: '2.50',
          unit_price: '100.0000',
        },
      ]);
    });
  });

  it('fails on a posted receipt without its time', async () => {
    await inSchemaBefore('0024', async (client) => {
      await insertOldReceipt(client, null);
      await expect(runMigrationFile(client, MIGRATION)).rejects.toThrow(/goods_receipts/);
    });
  });
});
