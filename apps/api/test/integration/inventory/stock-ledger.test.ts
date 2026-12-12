import { sql } from 'drizzle-orm';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { StockLedger } from '../../../src/core/inventory/stock-ledger.js';
import { DrizzleStockLedgerGateway } from '../../../src/infra/db/stock-ledger-gateway.js';
import { DrizzleUnitOfWork } from '../../../src/infra/db/unit-of-work.js';
import type { StockDocument, StockMovement } from '../../../src/ports/stock-ledger.js';
import { testPool } from '../harness/database.js';
import {
  codelessRow,
  insertModuleRow,
  insertSpkWithSteps,
  insertVehicle,
} from '../harness/modules.js';
import { insertPart } from '../harness/parts.js';
import { insertAccount } from '../iam/auth-harness.js';

// TASK-301 (specs/design.md 5.37, BR-06, DEC-176, NFR-01, NFR-03, TX-03, TX-05 to TX-07): a posted
// document on real transactions.

const AT = new Date('2026-12-12T03:00:00Z');
const LATER = new Date('2026-12-13T03:00:00Z');

let userId = 0;
let issuedTo: { spkId: number; vehicleId: number };
let sequence = 0;
let a = '';
let b = '';

const work = () =>
  new DrizzleUnitOfWork(testPool(), (tx) => ({
    tx,
    ledger: new StockLedger(new DrizzleStockLedgerGateway(tx)),
  }));

const documentOf = (overrides: Partial<StockDocument> = {}): StockDocument => ({
  number: 'GR-TEST-1',
  userId,
  at: AT,
  issuedTo: null,
  ...overrides,
});

const post = (movements: StockMovement[], overrides: Partial<StockDocument> = {}) =>
  work().run(({ ledger }) => ledger.post(documentOf(overrides), movements));

const receipt = (sku: string, qty: number, unitPrice = '100'): StockMovement => ({
  type: 'GR',
  sku,
  qty,
  unitPrice,
});
const issue = (sku: string, qty: number): StockMovement => ({ type: 'GI', sku, qty });

async function partOf(sku: string) {
  const { rows } = await testPool().query(
    `SELECT stock_qty, average_cost, last_movement_at, version, updated_at IS NOT NULL AS touched
     FROM parts_catalog WHERE sku = $1`,
    [sku],
  );
  return rows[0];
}

async function cardsOf(sku: string) {
  const { rows } = await testPool().query(
    `SELECT transaction_type, reference_doc_id, spk_id::int, vehicle_id::int, qty_in, qty_out,
       balance_after, unit_cost, average_after, user_id::int, tx_at
     FROM stock_cards WHERE sku = $1 ORDER BY id`,
    [sku],
  );
  return rows;
}

beforeAll(async () => {
  userId = (await insertAccount({ role: 'Warehouse_Manager' })).id;
  await insertModuleRow(codelessRow('Stock_Ledger_Step', 'Issue step'));
  const vehicleId = await insertVehicle();
  const { spkId } = await insertSpkWithSteps(vehicleId, userId, ['Stock_Ledger_Step']);
  issuedTo = { spkId, vehicleId };
});

beforeEach(async () => {
  sequence += 1;
  a = await insertPart(`LEDGER-${sequence}-A`);
  b = await insertPart(`LEDGER-${sequence}-B`);
});

describe('BR-06 stock ledger', () => {
  it('BR-06 TX-06 a receipt writes one card per line and updates each part', async () => {
    const posted = await post([receipt(a, 10, '80000'), receipt(b, 2, '1500.25')]);

    expect(posted).toEqual([
      {
        sku: a,
        qtyIn: 10,
        qtyOut: 0,
        unitCost: '80000.0000',
        balanceAfter: 10,
        averageAfter: '80000.0000',
      },
      {
        sku: b,
        qtyIn: 2,
        qtyOut: 0,
        unitCost: '1500.2500',
        balanceAfter: 2,
        averageAfter: '1500.2500',
      },
    ]);
    expect(await cardsOf(a)).toEqual([
      {
        transaction_type: 'GR',
        reference_doc_id: 'GR-TEST-1',
        spk_id: null,
        vehicle_id: null,
        qty_in: 10,
        qty_out: 0,
        balance_after: 10,
        unit_cost: '80000.0000',
        average_after: '80000.0000',
        user_id: userId,
        tx_at: AT,
      },
    ]);
    expect(await cardsOf(b)).toHaveLength(1);
    expect(await partOf(a)).toEqual({
      stock_qty: 10,
      average_cost: '80000.0000',
      last_movement_at: AT,
      version: 1,
      touched: true,
    });
  });

  it('BR-06 the same SKU twice in one document moves in the order of the lines', async () => {
    const posted = await post([receipt(a, 10, '100'), receipt(a, 5, '130')]);
    expect(posted.map((line) => [line.balanceAfter, line.averageAfter])).toEqual([
      [10, '100.0000'],
      [15, '110.0000'],
    ]);
    expect((await cardsOf(a)).map((card) => card.balance_after)).toEqual([10, 15]);
    expect(await partOf(a)).toMatchObject({ stock_qty: 15, average_cost: '110.0000' });
  });

  it('TX-03 TX-05 an issue and its reversal name the SPK and the vehicle, and give the cost', async () => {
    await post([receipt(a, 10, '80000')]);
    const [line] = await post([issue(a, 4)], { number: 'GI-TEST-1', issuedTo, at: LATER });
    expect(line).toMatchObject({ qtyOut: 4, unitCost: '80000.0000', balanceAfter: 6 });
    await post([{ type: 'GIR', sku: a, qty: 4, unitCost: '80000' }], {
      number: 'GI-TEST-2',
      issuedTo,
    });
    const [, out, back] = await cardsOf(a);
    expect(out).toMatchObject({
      transaction_type: 'GI',
      reference_doc_id: 'GI-TEST-1',
      spk_id: issuedTo.spkId,
      vehicle_id: issuedTo.vehicleId,
      qty_out: 4,
      tx_at: LATER,
    });
    expect(back).toMatchObject({
      transaction_type: 'GIR',
      reference_doc_id: 'GI-TEST-2',
      spk_id: issuedTo.spkId,
      vehicle_id: issuedTo.vehicleId,
      qty_in: 4,
      balance_after: 10,
    });
  });

  it('DEC-176 REQ-INV-012 a price correction writes a 0 in, 0 out card and is no movement', async () => {
    await post([receipt(a, 6, '100000')]);
    await post(
      [
        {
          type: 'GRC',
          sku: a,
          lineQty: 10,
          linePrice: '100000',
          qtyChange: 0,
          newUnitPrice: '120000',
        },
      ],
      { number: 'GRC-TEST-1', at: LATER },
    );
    expect((await cardsOf(a))[1]).toMatchObject({
      transaction_type: 'GRC',
      qty_in: 0,
      qty_out: 0,
      balance_after: 6,
      unit_cost: '120000.0000',
      average_after: '120000.0000',
      tx_at: LATER,
    });
    expect(await partOf(a)).toMatchObject({
      stock_qty: 6,
      average_cost: '120000.0000',
      last_movement_at: AT,
    });
  });

  it('TX-07 an opname writes a card only for a line with a variance', async () => {
    await post([receipt(a, 10), receipt(b, 10)]);
    const posted = await post(
      [
        { type: 'SA', sku: a, countedQty: 10 },
        { type: 'SA', sku: b, countedQty: 7 },
      ],
      { number: 'SA-TEST-1', at: LATER },
    );
    expect(posted.map((line) => line.balanceAfter)).toEqual([10, 7]);
    expect(await cardsOf(a)).toHaveLength(1);
    expect(await partOf(a)).toMatchObject({ stock_qty: 10, last_movement_at: AT });
    expect((await cardsOf(b))[1]).toMatchObject({ transaction_type: 'SA', qty_out: 3 });
  });

  it('BR-06 an opening balance sets the stock and the cost', async () => {
    await post([{ type: 'OB', sku: a, countedQty: 420, unitCost: '76500' }], {
      number: 'OB-TEST-1',
    });
    expect(await partOf(a)).toMatchObject({ stock_qty: 420, average_cost: '76500.0000' });
    expect(await cardsOf(a)).toMatchObject([
      { transaction_type: 'OB', reference_doc_id: 'OB-TEST-1', qty_in: 420 },
    ]);
  });

  it('NFR-01 AC-STK-001 one refused line leaves the whole document unposted', async () => {
    await post([receipt(a, 10), receipt(b, 5)]);
    await expect(post([issue(a, 4), issue(b, 8)], { issuedTo })).rejects.toMatchObject({
      code: 'NotEnoughStock',
      sku: b,
      available: 5,
    });
    expect(await partOf(a)).toMatchObject({ stock_qty: 10 });
    expect(await partOf(b)).toMatchObject({ stock_qty: 5 });
    expect(await cardsOf(a)).toHaveLength(1);
    expect(await cardsOf(b)).toHaveLength(1);
  });

  it('NFR-01 a failure of the caller after the post leaves nothing', async () => {
    const failed = work().run(async ({ ledger }) => {
      await ledger.post(documentOf(), [receipt(a, 10)]);
      throw new Error('The document could not be saved.');
    });
    await expect(failed).rejects.toThrow('The document could not be saved.');
    expect(await partOf(a)).toMatchObject({ stock_qty: 0, last_movement_at: null });
    expect(await cardsOf(a)).toEqual([]);
  });

  it('BR-06 a document with no number, or an issue with no SPK, is refused', async () => {
    await post([receipt(a, 10)]);
    await expect(post([receipt(a, 1)], { number: '  ' })).rejects.toMatchObject({
      code: 'InvalidMovement',
    });
    await expect(post([issue(a, 1)])).rejects.toMatchObject({ code: 'InvalidMovement', sku: a });
    await expect(post([{ type: 'GIR', sku: a, qty: 1, unitCost: '100' }])).rejects.toMatchObject({
      code: 'InvalidMovement',
      sku: a,
    });
    expect(await cardsOf(a)).toHaveLength(1);
  });

  it('BR-06 an unknown or a deleted SKU is refused', async () => {
    await expect(post([receipt('LEDGER-NONE', 1)])).rejects.toMatchObject({
      code: 'UnknownPart',
      sku: 'LEDGER-NONE',
    });
    await testPool().query(`UPDATE parts_catalog SET deleted_at = now() WHERE sku = $1`, [b]);
    await expect(post([receipt(a, 1), receipt(b, 1)])).rejects.toMatchObject({
      code: 'UnknownPart',
      sku: b,
    });
    expect(await cardsOf(a)).toEqual([]);
  });

  it('BR-06 AC-STK-001 two issues of the last units at once: one is posted, one is refused', async () => {
    await post([receipt(a, 5)]);
    let second: Promise<unknown> = Promise.resolve();
    const first = work().run(async ({ ledger }) => {
      await ledger.post(documentOf({ number: 'GI-TEST-1', issuedTo }), [issue(a, 5)]);
      // The second issue starts while the first one is posted but not yet committed.
      second = post([issue(a, 5)], { number: 'GI-TEST-2', issuedTo });
      second.catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    await first;
    const results = await Promise.allSettled([first, second]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const refused = results.find((result) => result.status === 'rejected');
    expect(refused?.reason).toMatchObject({ code: 'NotEnoughStock', available: 0 });
    expect(await partOf(a)).toMatchObject({ stock_qty: 0 });
    expect(await cardsOf(a)).toHaveLength(2);
  });

  it('TX-03 two documents that wrote lines for the same parts first do not deadlock', async () => {
    const { rows: vendor } = await testPool().query(
      `INSERT INTO vendors (code, name, vendor_type) VALUES ($1, $1, 'Supplier') RETURNING id`,
      [`LEDGER-${sequence}`],
    );
    let arrived = 0;
    let open: () => void = () => undefined;
    const bothWroteLines = new Promise<void>((resolve) => (open = resolve));

    const receive = (number: string, skus: string[]) =>
      work().run(async ({ tx, ledger }) => {
        const { rows } = await tx.execute(
          sql`INSERT INTO goods_receipts (gr_number, vendor_id, invoice_number, received_date, created_by)
              VALUES (${number}, ${vendor[0]?.id}, 'INV-1', '2026-12-12', ${userId}) RETURNING id`,
        );
        for (const sku of skus) {
          await tx.execute(
            sql`INSERT INTO goods_receipt_items (goods_receipt_id, sku, qty, unit_price)
                VALUES (${rows[0]?.['id']}, ${sku}, 10, 100)`,
          );
        }
        if ((arrived += 1) === 2) open();
        await bothWroteLines;
        await ledger.post(
          documentOf({ number }),
          skus.map((sku) => receipt(sku, 10)),
        );
      });

    await Promise.all([
      receive(`GR-LOCK-${sequence}-1`, [a, b]),
      receive(`GR-LOCK-${sequence}-2`, [b, a]),
    ]);
    expect(await partOf(a)).toMatchObject({ stock_qty: 20 });
    expect(await partOf(b)).toMatchObject({ stock_qty: 20 });
  });
});
