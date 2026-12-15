import { sql } from 'drizzle-orm';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { NoLowStockAlert } from '../../../src/core/inventory/low-stock.js';
import { StockLedger } from '../../../src/core/inventory/stock-ledger.js';
import { replay } from '../../../src/core/inventory/stock-replay.js';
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
import { insertIssueLine, insertReceiptLine, type IssuedTo } from '../harness/stock-lines.js';
import { insertAccount } from '../iam/auth-harness.js';

// TASK-301, TASK-316 (specs/design.md 5.37 and 5.38, BR-06, DEC-176, DEC-177, NFR-01, NFR-03, TX-03, TX-05 to TX-07): a posted
// document on real transactions.

const AT = new Date('2026-12-12T03:00:00Z');
const LATER = new Date('2026-12-13T03:00:00Z');

let userId = 0;
let issuedTo: IssuedTo;
let sequence = 0;
let a = '';
let b = '';

const work = () =>
  new DrizzleUnitOfWork(testPool(), (tx) => ({
    tx,
    ledger: new StockLedger(new DrizzleStockLedgerGateway(tx), new NoLowStockAlert()),
  }));

/** A correction of a received line. */
const correction = (
  received: MovementOf<'GR'>,
  qtyChange: string,
  newUnitPrice: string | null = null,
): StockMovement => ({
  type: 'GRC',
  sku: received.sku,
  receiptItemId: received.receiptItemId,
  qtyChange,
  newUnitPrice,
});

const documentOf = (overrides: Partial<StockDocument> = {}): StockDocument => ({
  number: 'GR-TEST-1',
  userId,
  at: AT,
  issuedTo: null,
  ...overrides,
});

/** The document lines are saved first, as a document service does (specs/design.md 5.38). */
const post = async (
  movements: (StockMovement | Promise<StockMovement>)[],
  overrides: Partial<StockDocument> = {},
) => {
  const lines = await Promise.all(movements);
  return work().run(({ ledger }) => ledger.post(documentOf(overrides), lines));
};

type MovementOf<T extends StockMovement['type']> = Extract<StockMovement, { type: T }>;

const receipt = async (sku: string, qty: string, unitPrice = '100'): Promise<MovementOf<'GR'>> => ({
  type: 'GR',
  sku,
  receiptItemId: await insertReceiptLine(sku, userId, { qty, unitPrice }),
  qty,
  unitPrice,
});
const issue = async (sku: string, qty: string): Promise<MovementOf<'GI'>> => ({
  type: 'GI',
  sku,
  issueItemId: await insertIssueLine(sku, issuedTo, { qty }),
  qty,
});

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
  const { spkId, stepIds } = await insertSpkWithSteps(vehicleId, userId, ['Stock_Ledger_Step']);
  issuedTo = { spkId, stepId: stepIds[0] ?? 0, vehicleId, userId };
});

beforeEach(async () => {
  sequence += 1;
  a = await insertPart(`LEDGER-${sequence}-A`);
  b = await insertPart(`LEDGER-${sequence}-B`);
});

describe('BR-06 stock ledger', () => {
  it('BR-06 TX-06 a receipt writes one card per line and updates each part', async () => {
    const posted = await post([receipt(a, '10', '80000'), receipt(b, '2', '1500.25')]);

    expect(posted).toEqual([
      {
        sku: a,
        qtyIn: '10.00',
        qtyOut: '0.00',
        unitCost: '80000.0000',
        balanceAfter: '10.00',
        averageAfter: '80000.0000',
      },
      {
        sku: b,
        qtyIn: '2.00',
        qtyOut: '0.00',
        unitCost: '1500.2500',
        balanceAfter: '2.00',
        averageAfter: '1500.2500',
      },
    ]);
    expect(await cardsOf(a)).toEqual([
      {
        transaction_type: 'GR',
        reference_doc_id: 'GR-TEST-1',
        spk_id: null,
        vehicle_id: null,
        qty_in: '10.00',
        qty_out: '0.00',
        balance_after: '10.00',
        unit_cost: '80000.0000',
        average_after: '80000.0000',
        user_id: userId,
        tx_at: AT,
      },
    ]);
    expect(await cardsOf(b)).toHaveLength(1);
    expect(await partOf(a)).toEqual({
      stock_qty: '10.00',
      average_cost: '80000.0000',
      last_movement_at: AT,
      version: 1,
      touched: true,
    });
  });

  it('BR-06 the same SKU twice in one document moves in the order of the lines', async () => {
    const posted = await post([receipt(a, '10', '100'), receipt(a, '5', '130')]);
    expect(posted.map((line) => [line.balanceAfter, line.averageAfter])).toEqual([
      ['10.00', '100.0000'],
      ['15.00', '110.0000'],
    ]);
    expect((await cardsOf(a)).map((card) => card.balance_after)).toEqual(['10.00', '15.00']);
    expect(await partOf(a)).toMatchObject({ stock_qty: '15.00', average_cost: '110.0000' });
  });

  it('TX-03 TX-05 an issue and its reversal name the SPK and the vehicle, and give the cost', async () => {
    await post([receipt(a, '10', '80000')]);
    const issued = await issue(a, '4');
    const { issueItemId } = issued;
    const [line] = await post([issued], { number: 'GI-TEST-1', issuedTo, at: LATER });
    expect(line).toMatchObject({ qtyOut: '4.00', unitCost: '80000.0000', balanceAfter: '6.00' });
    await post([{ type: 'GIR', sku: a, issueItemId, qty: '4' }], {
      number: 'GI-TEST-2',
      issuedTo,
    });
    const [, out, back] = await cardsOf(a);
    expect(out).toMatchObject({
      transaction_type: 'GI',
      reference_doc_id: 'GI-TEST-1',
      spk_id: issuedTo.spkId,
      vehicle_id: issuedTo.vehicleId,
      qty_out: '4.00',
      tx_at: LATER,
    });
    expect(back).toMatchObject({
      transaction_type: 'GIR',
      reference_doc_id: 'GI-TEST-2',
      spk_id: issuedTo.spkId,
      vehicle_id: issuedTo.vehicleId,
      qty_in: '4.00',
      balance_after: '10.00',
    });
  });

  it('DEC-176 REQ-INV-012 a price correction writes a 0 in, 0 out card and is no movement', async () => {
    const received = await receipt(a, '6', '100000');
    await post([received]);
    await post(
      [
        {
          type: 'GRC',
          sku: a,
          receiptItemId: received.receiptItemId,
          qtyChange: '0',
          newUnitPrice: '120000',
        },
      ],
      { number: 'GRC-TEST-1', at: LATER },
    );
    expect((await cardsOf(a))[1]).toMatchObject({
      transaction_type: 'GRC',
      qty_in: '0.00',
      qty_out: '0.00',
      balance_after: '6.00',
      unit_cost: '120000.0000',
      average_after: '120000.0000',
      tx_at: LATER,
    });
    expect(await partOf(a)).toMatchObject({
      stock_qty: '6.00',
      average_cost: '120000.0000',
      last_movement_at: AT,
    });
  });

  it('TX-07 an opname writes a card only for a line with a variance', async () => {
    await post([receipt(a, '10'), receipt(b, '10')]);
    const posted = await post(
      [
        { type: 'SA', sku: a, variance: '0' },
        { type: 'SA', sku: b, variance: '-3' },
      ],
      { number: 'SA-TEST-1', at: LATER },
    );
    expect(posted.map((line) => line.balanceAfter)).toEqual(['10.00', '7.00']);
    expect(await cardsOf(a)).toHaveLength(1);
    expect(await partOf(a)).toMatchObject({ stock_qty: '10.00', last_movement_at: AT });
    expect((await cardsOf(b))[1]).toMatchObject({ transaction_type: 'SA', qty_out: '3.00' });
  });

  it('BR-06 DEC-177 a card names its line, and 2,5 L is stored as 2,5 L', async () => {
    const oil = await insertPart(`LEDGER-${sequence}-OIL`, 'Engine oil', 'L');
    const received = await receipt(oil, '18.75', '40000');
    await post([received]);
    const issued = await issue(oil, '2.5');
    await post([issued], { number: 'GI-TEST-1', issuedTo });
    const { rows } = await testPool().query(
      `SELECT goods_receipt_item_id::int AS receipt, goods_issue_item_id::int AS issue, qty_out
       FROM stock_cards WHERE sku = $1 ORDER BY id`,
      [oil],
    );
    expect(rows).toEqual([
      { receipt: received.receiptItemId, issue: null, qty_out: '0.00' },
      { receipt: null, issue: issued.issueItemId, qty_out: '2.50' },
    ]);
    expect(await partOf(oil)).toMatchObject({ stock_qty: '16.25' });
  });

  it('BR-06 an opening balance sets the stock and the cost', async () => {
    await post([{ type: 'OB', sku: a, countedQty: '420', unitCost: '76500' }], {
      number: 'OB-TEST-1',
    });
    expect(await partOf(a)).toMatchObject({ stock_qty: '420.00', average_cost: '76500.0000' });
    expect(await cardsOf(a)).toMatchObject([
      { transaction_type: 'OB', reference_doc_id: 'OB-TEST-1', qty_in: '420.00' },
    ]);
  });

  it('NFR-01 AC-STK-001 one refused line leaves the whole document unposted', async () => {
    await post([receipt(a, '10'), receipt(b, '5')]);
    await expect(post([issue(a, '4'), issue(b, '8')], { issuedTo })).rejects.toMatchObject({
      code: 'NotEnoughStock',
      sku: b,
      available: '5.00',
    });
    expect(await partOf(a)).toMatchObject({ stock_qty: '10.00' });
    expect(await partOf(b)).toMatchObject({ stock_qty: '5.00' });
    expect(await cardsOf(a)).toHaveLength(1);
    expect(await cardsOf(b)).toHaveLength(1);
  });

  it('NFR-01 a failure of the caller after the post leaves nothing', async () => {
    const received = await receipt(a, '10');
    const failed = work().run(async ({ ledger }) => {
      await ledger.post(documentOf(), [received]);
      throw new Error('The document could not be saved.');
    });
    await expect(failed).rejects.toThrow('The document could not be saved.');
    expect(await partOf(a)).toMatchObject({ stock_qty: '0.00', last_movement_at: null });
    expect(await cardsOf(a)).toEqual([]);
  });

  it('BR-06 a document with no number, or an issue with no SPK, is refused', async () => {
    await post([receipt(a, '10')]);
    await expect(post([receipt(a, '1')], { number: '  ' })).rejects.toMatchObject({
      code: 'InvalidMovement',
    });
    await expect(post([issue(a, '1')])).rejects.toMatchObject({ code: 'InvalidMovement', sku: a });
    await expect(post([{ type: 'GIR', sku: a, issueItemId: 0, qty: '1' }])).rejects.toMatchObject({
      code: 'InvalidMovement',
      sku: a,
    });
    expect(await cardsOf(a)).toHaveLength(1);
  });

  it('BR-06 an unknown or a deleted SKU is refused', async () => {
    await expect(post([{ ...(await receipt(a, '1')), sku: 'LEDGER-NONE' }])).rejects.toMatchObject({
      code: 'UnknownPart',
      sku: 'LEDGER-NONE',
    });
    await testPool().query(`UPDATE parts_catalog SET deleted_at = now() WHERE sku = $1`, [b]);
    await expect(post([receipt(a, '1'), receipt(b, '1')])).rejects.toMatchObject({
      code: 'UnknownPart',
      sku: b,
    });
    expect(await cardsOf(a)).toEqual([]);
  });

  it('BR-06 AC-STK-001 two issues of the last units at once: one is posted, one is refused', async () => {
    await post([receipt(a, '5')]);
    const [firstIssue, secondIssue] = [await issue(a, '5'), await issue(a, '5')];
    let second: Promise<unknown> = Promise.resolve();
    const first = work().run(async ({ ledger }) => {
      await ledger.post(documentOf({ number: 'GI-TEST-1', issuedTo }), [firstIssue]);
      // The second issue starts while the first one is posted but not yet committed.
      second = post([secondIssue], { number: 'GI-TEST-2', issuedTo });
      second.catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    await first;
    const results = await Promise.allSettled([first, second]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const refused = results.find((result) => result.status === 'rejected');
    expect(refused?.reason).toMatchObject({ code: 'NotEnoughStock', available: '0.00' });
    expect(await partOf(a)).toMatchObject({ stock_qty: '0.00' });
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
        const lines: StockMovement[] = [];
        for (const sku of skus) {
          const { rows: line } = await tx.execute(
            sql`INSERT INTO goods_receipt_items (goods_receipt_id, sku, qty, unit_price)
                VALUES (${rows[0]?.['id']}, ${sku}, 10, 100) RETURNING id`,
          );
          const receiptItemId = Number(line[0]?.['id']);
          lines.push({ type: 'GR', sku, receiptItemId, qty: '10', unitPrice: '100' });
        }
        if ((arrived += 1) === 2) open();
        await bothWroteLines;
        await ledger.post(documentOf({ number }), lines);
      });

    await Promise.all([
      receive(`GR-LOCK-${sequence}-1`, [a, b]),
      receive(`GR-LOCK-${sequence}-2`, [b, a]),
    ]);
    expect(await partOf(a)).toMatchObject({ stock_qty: '20.00' });
    expect(await partOf(b)).toMatchObject({ stock_qty: '20.00' });
  });
});

describe('BR-06 an inactive part gets no stock (DEC-178)', () => {
  const deactivate = (sku: string) =>
    testPool().query(`UPDATE parts_catalog SET is_active = false WHERE sku = $1`, [sku]);

  it('BR-06 DEC-178 a return to an inactive part is refused with its whole document', async () => {
    await post([receipt(a, '4')]);
    const issued = await issue(a, '4');
    await post([issued], { number: 'GI-TEST-1', issuedTo });
    await deactivate(a);
    const back: StockMovement = { type: 'GIR', sku: a, issueItemId: issued.issueItemId, qty: '1' };
    await expect(
      post([receipt(b, '5'), back], { number: 'GI-TEST-2', issuedTo }),
    ).rejects.toMatchObject({ code: 'InactivePart', sku: a });
    expect(await partOf(a)).toMatchObject({ stock_qty: '0.00' });
    expect(await partOf(b)).toMatchObject({ stock_qty: '0.00' });
    expect(await cardsOf(b)).toEqual([]);
  });

  it('BR-06 DEC-178 a price correction of an inactive part is posted', async () => {
    const received = await receipt(a, '4');
    await post([received]);
    await post([issue(a, '4')], { number: 'GI-TEST-1', issuedTo });
    await deactivate(a);
    await post([correction(received, '0', '120')], { number: 'GRC-TEST-1' });
    expect(await partOf(a)).toMatchObject({ stock_qty: '0.00', average_cost: '120.0000' });
  });
});

describe('BR-06 stock ledger revision', () => {
  const asGi = { number: 'GI-TEST-1' };
  const asGrc = { number: 'GRC-TEST-1' };

  /** The average of a SKU recomputed from what the database holds. */
  const replayed = (sku: string) =>
    work().run(async ({ tx }) => {
      const cards = await new DrizzleStockLedgerGateway(tx).cardsOf([sku]);
      return replay(cards.get(sku) ?? []).averageCost;
    });

  it('DEC-177 TX-06 a price correction recomputes the average of a partly issued receipt', async () => {
    const first = await receipt(a, '10', '100000');
    await post([first]);
    await post([issue(a, '8')], { ...asGi, issuedTo });
    await post([receipt(a, '10', '100000')]);
    await post([correction(first, '0', '120000')], asGrc);
    expect(await partOf(a)).toMatchObject({ stock_qty: '12.00', average_cost: '103333.3333' });
    expect((await cardsOf(a)).map((card) => card.transaction_type)).toEqual([
      'GR',
      'GI',
      'GR',
      'GRC',
    ]);
  });

  it('DEC-177 TX-06 a quantity correction recomputes the average', async () => {
    const second = await receipt(a, '10', '100000');
    await post([receipt(a, '10', '80000')]);
    await post([second]);
    await post([issue(a, '15')], { ...asGi, issuedTo });
    await post([correction(second, '-4')], asGrc);
    expect(await partOf(a)).toMatchObject({ stock_qty: '1.00', average_cost: '87500.0000' });
  });

  it('DEC-177 TX-06 one document corrects the same line twice', async () => {
    const received = await receipt(a, '10', '100');
    await post([received]);
    await post([correction(received, '-2'), correction(received, '0', '120')], asGrc);
    expect(await partOf(a)).toMatchObject({ stock_qty: '8.00', average_cost: '120.0000' });
  });

  it('DEC-177 TX-03 an issue saves its line with the average of the locked part', async () => {
    await post([receipt(a, '10', '100'), receipt(a, '5', '130')]);
    const issueItemId = await work().run(async ({ tx, ledger }) => {
      const positions = await new DrizzleStockLedgerGateway(tx).lockPositions([a]);
      const unitCost = positions.get(a)?.averageCost;
      const { rows: header } = await tx.execute(
        sql`INSERT INTO goods_issues (gi_number, spk_id, assignment_id, vehicle_id, issued_date, issued_by)
            VALUES (${`GI-ORDER-${sequence}`}, ${issuedTo.spkId}, ${issuedTo.stepId}, ${issuedTo.vehicleId},
              '2026-12-13', ${userId}) RETURNING id`,
      );
      const { rows: line } = await tx.execute(
        sql`INSERT INTO goods_issue_items (goods_issue_id, sku, qty, unit_cost)
            VALUES (${header[0]?.['id']}, ${a}, 4, ${unitCost}) RETURNING id`,
      );
      const id = Number(line[0]?.['id']);
      const movement: StockMovement = { type: 'GI', sku: a, issueItemId: id, qty: '4' };
      await ledger.post(documentOf({ ...asGi, issuedTo }), [movement]);
      return id;
    });
    const { rows } = await testPool().query(
      `SELECT i.unit_cost = c.unit_cost AS same, i.unit_cost FROM goods_issue_items i
       JOIN stock_cards c ON c.goods_issue_item_id = i.id WHERE i.id = $1`,
      [issueItemId],
    );
    expect(rows).toEqual([{ same: true, unit_cost: '110.0000' }]);
  });

  it('DEC-177 BR-07 TX-05 a reversal returns at the corrected cost, the issue keeps its own', async () => {
    const received = await receipt(a, '10', '1000000');
    await post([received]);
    const issued = await issue(a, '10');
    await post([issued], { ...asGi, issuedTo });
    const costOfIssue = () =>
      testPool()
        .query(`SELECT unit_cost FROM goods_issue_items WHERE id = $1`, [issued.issueItemId])
        .then(({ rows }) => rows);
    const before = await costOfIssue();
    await post([correction(received, '0', '100000')], asGrc);
    const [back] = await post(
      [{ type: 'GIR', sku: a, issueItemId: issued.issueItemId, qty: '10' }],
      { number: 'GI-TEST-2', issuedTo },
    );
    expect(back).toMatchObject({ unitCost: '100000.0000', averageAfter: '100000.0000' });
    expect(await costOfIssue()).toEqual(before);
  });

  it.each(['correction first', 'correction last'])(
    'DEC-177 NFR-03 a correction and other movements of the SKU at the same time, %s',
    async (order) => {
      const received = await receipt(a, '10', '100');
      await post([received]);
      const corrects = { lines: [correction(received, '0', '300')], as: asGrc };
      // The receipt after the issue makes the average depend on every card: without them it is 300.
      const moves = {
        lines: [await issue(a, '5'), await receipt(a, '10', '400')],
        as: { ...asGi, issuedTo },
      };
      const [one, two] = order === 'correction last' ? [moves, corrects] : [corrects, moves];
      let second: Promise<unknown> = Promise.resolve();
      await work().run(async ({ ledger }) => {
        await ledger.post(documentOf(one.as), one.lines);
        // The second one starts while the first one is posted but not yet committed.
        second = post(two.lines, two.as);
        second.catch(() => undefined);
        await new Promise((resolve) => setTimeout(resolve, 300));
      });
      await second;
      const part = await partOf(a);
      // (5 x 300 + 10 x 400) / 15, in either order
      expect(part).toMatchObject({ stock_qty: '15.00', average_cost: '366.6667' });
      expect(await replayed(a)).toBe(part.average_cost);
    },
  );

  it('DEC-177 NFR-01 TX-07 one refused line leaves the whole opname unposted', async () => {
    await post([receipt(a, '10')]);
    const sheet = post(
      [
        { type: 'SA', sku: a, variance: '-1' },
        { type: 'SA', sku: b, variance: '3' },
      ],
      { number: 'SA-TEST-1' },
    );
    await expect(sheet).rejects.toMatchObject({ code: 'NoCost', sku: b });
    expect(await partOf(a)).toMatchObject({ stock_qty: '10.00' });
    expect(await cardsOf(a)).toHaveLength(1);
  });
});
