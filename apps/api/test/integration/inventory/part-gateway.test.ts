import { OPEN_SPK_STATUSES, parseDecimal, type SpkStatus } from '@bmi/shared';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { StockLedger } from '../../../src/core/inventory/stock-ledger.js';
import { DrizzlePartGateway } from '../../../src/infra/db/part-gateways.js';
import { DrizzleStockLedgerGateway } from '../../../src/infra/db/stock-ledger-gateway.js';
import { DrizzleUnitOfWork } from '../../../src/infra/db/unit-of-work.js';
import { ConcurrentUpdateError } from '../../../src/ports/errors.js';
import { PartNotOfferedError, PartSkuTakenError } from '../../../src/ports/parts.js';
import type { StockDocument, StockMovement } from '../../../src/ports/stock-ledger.js';
import { testPool } from '../harness/database.js';
import { openTransaction, untilBlocked, type OpenTransaction } from '../harness/locks.js';
import {
  codelessRow,
  insertModuleRow,
  insertSpkWithSteps,
  insertVehicle,
} from '../harness/modules.js';
import { insertOpnameRow, insertPart, insertPlannedLine } from '../harness/parts.js';
import { insertIssueLine, insertReceiptLine } from '../harness/stock-lines.js';
import { insertAccount } from '../iam/auth-harness.js';

// TASK-302 (specs/design.md 5.39, REQ-INV-001, REQ-INV-003, DEC-178): the parts of PostgreSQL, with
// its locks on real transactions.

const STEP = 'Part_Gateway_Step';
const AT = new Date('2026-12-12T03:00:00Z');

let userId = 0;
let vehicleId = 0;
let sequence = 0;
let sku = '';

const parts = <T>(work: (gateway: DrizzlePartGateway) => Promise<T>) =>
  new DrizzleUnitOfWork(testPool(), (tx) => new DrizzlePartGateway(tx)).run(work);

const post = (movements: StockMovement[], document: Partial<StockDocument> = {}) =>
  new DrizzleUnitOfWork(testPool(), (tx) => new StockLedger(new DrizzleStockLedgerGateway(tx))).run(
    (ledger) =>
      ledger.post({ number: 'DOC-1', userId, at: AT, issuedTo: null, ...document }, movements),
  );

async function idOf(one: string): Promise<number> {
  const { rows } = await testPool().query<{ id: string }>(
    'SELECT id FROM parts_catalog WHERE sku = $1',
    [one],
  );
  return Number(rows[0]?.id);
}

async function receive(one: string, qty: string, unitPrice = '100', number = 'GR-1') {
  const receiptItemId = await insertReceiptLine(one, userId, { qty, unitPrice });
  await post([{ type: 'GR', sku: one, receiptItemId, qty, unitPrice }], { number });
}

interface Job {
  spkId: number;
  stepIds: number[];
}

async function issue(one: string, job: Job, qty: string, step = 0, at = AT): Promise<number> {
  const stepId = job.stepIds[step] ?? 0;
  const issueItemId = await insertIssueLine(
    one,
    { spkId: job.spkId, stepId, vehicleId, userId },
    { qty },
  );
  const issuedTo = { spkId: job.spkId, vehicleId };
  await post([{ type: 'GI', sku: one, issueItemId, qty }], { issuedTo, at });
  return issueItemId;
}
const giveBack = (one: string, job: Job, issueItemId: number, qty: string, at = AT) =>
  post([{ type: 'GIR', sku: one, issueItemId, qty }], {
    issuedTo: { spkId: job.spkId, vehicleId },
    at,
  });

const newSpk = (modules = [STEP]): Promise<Job> =>
  insertSpkWithSteps(vehicleId, userId, modules, 'Active');

/** An SPK in this status that plans the part; returns its number. */
async function spkWithPart(one: string, status: SpkStatus): Promise<string> {
  const { spkId } = await insertSpkWithSteps(vehicleId, userId, [STEP], 'Draft');
  await insertPlannedLine(one, spkId);
  const { rows } = await testPool().query<{ spk_number: string }>(
    `UPDATE spks SET status = $2, cancel_reason = 'Not needed.' WHERE id = $1 RETURNING spk_number`,
    [spkId, status],
  );
  return rows[0]?.spk_number ?? '';
}

async function receiptOf(lineId: number): Promise<{ id: number; number: string }> {
  const { rows } = await testPool().query<{ id: number; number: string }>(
    `SELECT r.id::int AS id, r.gr_number AS number FROM goods_receipts r
     JOIN goods_receipt_items i ON i.goods_receipt_id = r.id WHERE i.id = $1`,
    [lineId],
  );
  if (!rows[0]) throw new Error('No receipt');
  return rows[0];
}

const NOTHING = { openSpks: [], draftReceipts: [], openOpnames: [] };

beforeAll(async () => {
  userId = (await insertAccount({ role: 'Warehouse_Manager' })).id;
  await insertModuleRow(codelessRow(STEP, 'Part step'));
  vehicleId = await insertVehicle();
});

beforeEach(async () => {
  sequence += 1;
  sku = await insertPart(`PG-${sequence}`);
});

describe('REQ-INV-003 part gateway', () => {
  describe('REQ-INV-001 what names a part', () => {
    const row = (text: string, params: unknown[]) => testPool().query(text, params);
    const namedBy: Record<string, () => Promise<unknown>> = {
      spk_parts: async () => insertPlannedLine(sku, (await newSpk()).spkId),
      spk_check_items: async () =>
        row(
          `INSERT INTO spk_check_items (assignment_id, line_no, sku, label) VALUES ($1, 1, $2, 'Hose')`,
          [(await newSpk()).stepIds[0], sku],
        ),
      spk_purchase_lines: async () => {
        const { spkId, stepIds } = await newSpk();
        const other = await insertPart(`PG-${sequence}-PLANNED`);
        const line = await insertPlannedLine(other, spkId);
        const { rows } = await testPool().query<{ id: string }>(
          `INSERT INTO spk_purchases (spk_id, assignment_id, vendor_other, receipt_date, bought_by)
           VALUES ($1, $2, 'Shop', '2026-12-13', $3) RETURNING id`,
          [spkId, stepIds[0], userId],
        );
        return row(
          `INSERT INTO spk_purchase_lines (purchase_id, spk_part_id, sku, item_name, quantity, unit_price, line_total)
           VALUES ($1, $2, $3, 'Part', 1, 10, 10)`,
          [rows[0]?.id, line, sku],
        );
      },
      goods_receipt_items: () => insertReceiptLine(sku, userId),
      goods_issue_items: async () => {
        const { spkId, stepIds } = await newSpk();
        return insertIssueLine(sku, { spkId, stepId: stepIds[0] ?? 0, vehicleId, userId });
      },
      stock_adjustment_items: () => insertOpnameRow(sku, userId, 'Approved'),
      stock_cards: () =>
        post([{ type: 'OB', sku, countedQty: '1', unitCost: '5' }], { number: 'OB-1' }),
    };

    it.each(Object.keys(namedBy))('REQ-INV-001 a line of %s names it', async (table) => {
      expect(await parts((gateway) => gateway.isNamed(sku))).toBe(false);
      await namedBy[table]?.();
      expect(await parts((gateway) => gateway.isNamed(sku))).toBe(true);
    });

    it('REQ-INV-001 these are all the foreign keys to the SKU', async () => {
      const { rows } = await testPool().query<{ name: string }>(
        `SELECT c.conrelid::regclass::text AS name FROM pg_constraint c
         JOIN pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = ANY (c.confkey)
         WHERE c.contype = 'f' AND c.confrelid = 'parts_catalog'::regclass AND a.attname = 'sku'`,
      );
      expect(rows.map(({ name }) => name).sort()).toEqual(Object.keys(namedBy).sort());
    });
  });

  describe('REQ-INV-003 what blocks a deactivation', () => {
    const blockers = () => parts((gateway) => gateway.blockers(sku));

    it.each(OPEN_SPK_STATUSES)('REQ-INV-003 an SPK in %s', async (status) => {
      const number = await spkWithPart(sku, status);
      expect(await blockers()).toEqual({ ...NOTHING, openSpks: [number] });
    });

    it.each(['Rejected', 'Completed', 'Cancelled'] as const)(
      'REQ-INV-003 not an SPK in %s',
      async (status) => {
        await spkWithPart(sku, status);
        expect(await blockers()).toEqual(NOTHING);
      },
    );

    it('REQ-INV-003 not a deleted SPK, and an SPK with two lines only once', async () => {
      const deleted = await spkWithPart(sku, 'Active');
      await testPool().query('UPDATE spks SET deleted_at = now() WHERE spk_number = $1', [deleted]);
      const job = await newSpk();
      await insertPlannedLine(sku, job.spkId);
      await insertPlannedLine(sku, job.spkId);
      expect((await blockers()).openSpks).toHaveLength(1);
    });

    it('REQ-INV-003 a draft receipt, not a posted or a deleted one', async () => {
      const draft = await receiptOf(await insertReceiptLine(sku, userId));
      const posted = await receiptOf(await insertReceiptLine(sku, userId));
      const deleted = await receiptOf(await insertReceiptLine(sku, userId));
      await testPool().query(
        `UPDATE goods_receipts SET status = 'Posted', posted_by = $2, posted_at = now() WHERE id = $1`,
        [posted.id, userId],
      );
      await testPool().query('UPDATE goods_receipts SET deleted_at = now() WHERE id = $1', [
        deleted.id,
      ]);
      expect(await blockers()).toEqual({ ...NOTHING, draftReceipts: [draft.number] });
    });

    it('REQ-INV-003 an opname that is not approved', async () => {
      const draft = await insertOpnameRow(sku, userId, 'Draft');
      const waiting = await insertOpnameRow(sku, userId, 'Pending_Approval');
      await insertOpnameRow(sku, userId, 'Approved');
      expect(await blockers()).toEqual({ ...NOTHING, openOpnames: [draft, waiting] });
    });

    it('REQ-INV-003 not a line of a Part Check', async () => {
      const { stepIds } = await newSpk();
      await testPool().query(
        `INSERT INTO spk_check_items (assignment_id, line_no, sku, label) VALUES ($1, 1, $2, 'Hose')`,
        [stepIds[0], sku],
      );
      expect(await blockers()).toEqual(NOTHING);
    });
  });

  describe('REQ-INV-001 the small tables', () => {
    const usedOn = () => parts((gateway) => gateway.usedOn(sku, 10));

    it('REQ-INV-001 one row per SPK: issued less returned, with the date of the last issue', async () => {
      await receive(sku, '100');
      const job = await newSpk([STEP, STEP]);
      const later = new Date('2026-12-13T03:00:00Z');
      const first = await issue(sku, job, '4');
      await issue(sku, job, '4', 1, later);
      await giveBack(sku, job, first, '1', new Date('2026-12-14T03:00:00Z'));
      const { total, rows } = await usedOn();
      expect(total).toBe(1);
      expect(rows).toEqual([
        {
          spkId: job.spkId,
          spkNumber: expect.stringMatching(/^SPK-REG-/) as string,
          vehicleId,
          licensePlate: expect.stringMatching(/^B /) as string,
          quantity: '7.00',
          lastIssuedAt: later,
        },
      ]);
    });

    it('REQ-INV-001 an SPK that gave everything back is left out', async () => {
      await receive(sku, '10');
      const job = await newSpk();
      await giveBack(sku, job, await issue(sku, job, '4'), '4');
      expect(await usedOn()).toEqual({ total: 0, rows: [] });
    });

    it('REQ-INV-001 the latest 10 SPKs of 11, newest first', async () => {
      await receive(sku, '100');
      const jobs: Job[] = [];
      for (let day = 1; day <= 11; day += 1) {
        const job = await newSpk();
        await issue(sku, job, '1', 0, new Date(Date.UTC(2026, 10, day)));
        jobs.push(job);
      }
      const { total, rows } = await usedOn();
      expect(total).toBe(11);
      expect(rows.map((row) => row.spkId)).toEqual(
        jobs
          .slice(1)
          .reverse()
          .map((job) => job.spkId),
      );
    });

    it('REQ-INV-001 the latest 10 stock cards of 12, by id', async () => {
      const lines: StockMovement[] = [];
      for (let qty = 1; qty <= 12; qty += 1) {
        const receiptItemId = await insertReceiptLine(sku, userId, { qty: String(qty) });
        lines.push({ type: 'GR', sku, receiptItemId, qty: String(qty), unitPrice: '100' });
      }
      await post(lines, { number: 'GR-12' });
      const { total, cards } = await parts((gateway) => gateway.latestCards(sku, 10));
      expect(total).toBe(12);
      expect(cards.map((card) => card.qtyIn)).toEqual(
        [12, 11, 10, 9, 8, 7, 6, 5, 4, 3].map((qty) => `${qty}.00`),
      );
      expect(cards[0]).toMatchObject({
        type: 'GR',
        documentNumber: 'GR-12',
        qtyOut: '0.00',
        balanceAfter: '78.00',
        at: AT,
      });
    });
  });

  describe('REQ-INV-001 the catalog', () => {
    const fields = {
      name: 'Oil filter',
      category: 'Filter',
      unit: 'pcs',
      brand: null,
      reorderPoint: '5.00',
      rack: 'A-12',
    } as const;

    it('REQ-INV-001 a part is added with no stock, read, changed and deactivated', async () => {
      const added = { ...fields, sku: `PG-${sequence}-NEW` };
      const id = await parts((gateway) => gateway.insert(added));
      const read = () => parts((gateway) => gateway.findById(id));
      expect(await read()).toEqual({
        ...added,
        id,
        quantity: '0.00',
        averageCost: '0.0000',
        isActive: true,
        version: 1,
      });
      await parts((gateway) => gateway.update(id, { ...added, rack: null }, 1));
      await parts((gateway) => gateway.setActive(id, false, 2));
      expect(await read()).toMatchObject({ rack: null, isActive: false, version: 3 });
      const stale = parts((gateway) => gateway.update(id, added, 2));
      await expect(stale).rejects.toBeInstanceOf(ConcurrentUpdateError);
    });

    it('REQ-INV-001 a SKU is taken once, also by a deleted part', async () => {
      const id = await idOf(sku);
      expect(await parts((gateway) => gateway.skuTaken(sku))).toBe(true);
      expect(await parts((gateway) => gateway.skuTaken(sku, id))).toBe(false);
      await testPool().query('UPDATE parts_catalog SET deleted_at = now() WHERE id = $1', [id]);
      expect(await parts((gateway) => gateway.findById(id))).toBeNull();
      expect(await parts((gateway) => gateway.skuTaken(sku))).toBe(true);
      await expect(parts((gateway) => gateway.insert({ ...fields, sku }))).rejects.toBeInstanceOf(
        PartSkuTakenError,
      );
      const other = await idOf(await insertPart(`PG-${sequence}-OTHER`));
      await expect(
        parts((gateway) => gateway.update(other, { ...fields, sku }, 1)),
      ).rejects.toBeInstanceOf(PartSkuTakenError);
    });

    it('REQ-INV-001 the list, the categories and the summary', async () => {
      const read = () =>
        parts(async (gateway) => ({
          list: await gateway.list(),
          summary: await gateway.summary(),
        }));
      const before = await read();
      const add = async (name: string, reorderPoint: string, stock?: [string, string]) => {
        const one = `PG-${sequence}-${name}`;
        await parts((gateway) =>
          gateway.insert({ ...fields, sku: one, reorderPoint, category: `PG ${name}` }),
        );
        if (stock) await receive(one, ...stock);
        return one;
      };
      await add('A-OK', '5', ['14', '85000.25']);
      await add('B-LOW', '4', ['4', '10']);
      await add('C-NONE-SET', '0', ['3', '0.3333']);
      await add('D-OUT', '5');
      const inactive = await add('E-INACTIVE', '5');
      await testPool().query('UPDATE parts_catalog SET is_active = false WHERE sku = $1', [
        inactive,
      ]);

      const after = await read();
      expect(after.summary.active - before.summary.active).toBe(4);
      expect(after.summary.belowReorder - before.summary.belowReorder).toBe(2);
      expect(after.summary.outOfStock - before.summary.outOfStock).toBe(1);
      const value = parseDecimal(after.summary.stockValue).minus(before.summary.stockValue);
      expect(value.toFixed()).toBe('1190044.4999');
      const mine = after.list.filter((part) => part.sku.startsWith(`PG-${sequence}-`));
      expect(mine.map((part) => part.sku.split('-').slice(2).join('-'))).toEqual([
        'A-OK',
        'B-LOW',
        'C-NONE-SET',
        'D-OUT',
        'E-INACTIVE',
      ]);

      const categories = (exceptId?: number) =>
        parts((gateway) => gateway.categoriesInUse(exceptId));
      expect((await categories()).slice(-5)).toEqual(
        ['A-OK', 'B-LOW', 'C-NONE-SET', 'D-OUT', 'E-INACTIVE'].map((name) => `PG ${name}`),
      );
      expect(await categories(await idOf(inactive))).not.toContain('PG E-INACTIVE');
    });
  });

  describe('REQ-INV-003 holdActive', () => {
    const hold = (skus: string[]) => parts((gateway) => gateway.holdActive(skus));

    it('REQ-INV-003 takes active parts in any order, and refuses the others by name', async () => {
      const other = await insertPart(`PG-${sequence}-B`);
      await expect(hold([other, sku, sku])).resolves.toBeUndefined();
      await expect(hold([])).resolves.toBeUndefined();
      await expect(hold([sku, 'PG-UNKNOWN'])).rejects.toMatchObject({ sku: 'PG-UNKNOWN' });
      await testPool().query('UPDATE parts_catalog SET is_active = false WHERE sku = $1', [other]);
      await expect(hold([sku, other])).rejects.toBeInstanceOf(PartNotOfferedError);
      await expect(hold([sku, other])).rejects.toMatchObject({ sku: other });
    });
  });

  describe('REQ-INV-003 NFR-01 nothing slips in between', () => {
    const open: OpenTransaction[] = [];
    const begin = async () => {
      const transaction = await openTransaction();
      open.push(transaction);
      return transaction;
    };
    const end = async (transaction: OpenTransaction, how: 'COMMIT' | 'ROLLBACK') => {
      open.splice(open.indexOf(transaction), 1);
      await transaction.end(how);
    };
    // A test that failed half-way would keep its locks and block the end of the run.
    afterEach(() => Promise.all(open.splice(0).map((transaction) => transaction.end('ROLLBACK'))));

    it.each([
      ['COMMIT', 1],
      ['ROLLBACK', 0],
    ] as const)(
      'REQ-INV-003 a part write waits for a line that is being written, then %s',
      async (how, named) => {
        const id = await idOf(sku);
        const receipt = await begin();
        await insertReceiptLine(sku, userId, {}, receipt.client);
        const write = await begin();
        const gateway = new DrizzlePartGateway(write.tx);
        const locked = gateway.findById(id, { forUpdate: true });
        await untilBlocked(write.pid);
        await end(receipt, how);
        await locked;
        expect((await gateway.blockers(sku)).draftReceipts).toHaveLength(named);
        await end(write, 'ROLLBACK');
      },
    );

    it.each(['before', 'after'])(
      'REQ-INV-003 a line that comes %s the update of a deactivation waits, then is refused',
      async (moment) => {
        const id = await idOf(sku);
        const write = await begin();
        const gateway = new DrizzlePartGateway(write.tx);
        const part = await gateway.findById(id, { forUpdate: true });
        const deactivate = () => gateway.setActive(id, false, part?.version ?? 0);
        if (moment === 'after') await deactivate();
        const receipt = await begin();
        const held = new DrizzlePartGateway(receipt.tx).holdActive([sku]);
        held.catch(() => undefined);
        await untilBlocked(receipt.pid);
        if (moment === 'before') await deactivate();
        await end(write, 'COMMIT');
        await expect(held).rejects.toMatchObject({ sku });
        await end(receipt, 'ROLLBACK');
      },
    );

    it('REQ-INV-003 two documents and a part write on one SKU finish without a deadlock', async () => {
      const id = await idOf(sku);
      const receipts = [await begin(), await begin()];
      const lines: StockMovement[] = [];
      for (const { client } of receipts) {
        const receiptItemId = await insertReceiptLine(sku, userId, {}, client);
        lines.push({ type: 'GR', sku, receiptItemId, qty: '10', unitPrice: '100' });
      }
      const write = await begin();
      const locked = new DrizzlePartGateway(write.tx).findById(id, { forUpdate: true });
      await untilBlocked(write.pid);
      await Promise.all(
        receipts.map(async (receipt, index) => {
          const ledger = new StockLedger(new DrizzleStockLedgerGateway(receipt.tx));
          await ledger.post({ number: `GR-${index}`, userId, at: AT, issuedTo: null }, [
            lines[index] as StockMovement,
          ]);
          await end(receipt, 'COMMIT');
        }),
      );
      expect((await locked)?.quantity).toBe('20.00');
      await end(write, 'COMMIT');
    });
  });
});
