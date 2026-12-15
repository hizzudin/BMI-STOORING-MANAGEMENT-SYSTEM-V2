import type { GoodsReceipt } from '@bmi/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NoLowStockAlert } from '../../../src/core/inventory/low-stock.js';
import { StockLedger } from '../../../src/core/inventory/stock-ledger.js';
import { DrizzlePartGateway } from '../../../src/infra/db/part-gateways.js';
import { DrizzleStockLedgerGateway } from '../../../src/infra/db/stock-ledger-gateway.js';
import type { DbTransaction } from '../../../src/infra/db/unit-of-work.js';
import { testPool } from '../harness/database.js';
import { openTransaction, untilBlocked, untilBlocking } from '../harness/locks.js';
import {
  codelessRow,
  insertModuleRow,
  insertSpkWithSteps,
  insertVehicle,
} from '../harness/modules.js';
import { insertOpnameRow } from '../harness/parts.js';
import { insertIssueLine, type IssuedTo } from '../harness/stock-lines.js';
import { refusal, STALE, startReceipts, tag, type Receipts } from './receipt-harness.js';

// TASK-303 (specs/design.md 5.40, REQ-INV-005, DEC-177, DEC-179): GR correction. The numbers in the
// names are the worked examples of the design note.

const STEP = 'Gr_Correction_Step';
const NOT_CHANGED = 'Change the quantity or the unit price.';

let app: Receipts;
let to: IssuedTo;

beforeAll(async () => {
  app = await startReceipts();
  await insertModuleRow(codelessRow(STEP, 'Issue step'));
  const vehicleId = await insertVehicle();
  const spk = await insertSpkWithSteps(vehicleId, app.warehouseId, [STEP]);
  to = { spkId: spk.spkId, stepId: spk.stepIds[0] ?? 0, vehicleId, userId: app.warehouseId };
});
afterAll(async () => {
  await app.engine.app.close();
});

const correct = (
  receipt: Pick<GoodsReceipt, 'id' | 'version' | 'lines'>,
  change: Record<string, unknown> = {},
  key?: string,
) =>
  app.call(
    'warehouse',
    'POST',
    `/goods-receipts/${receipt.id}/corrections`,
    {
      lineId: receipt.lines[0]?.id,
      quantity: receipt.lines[0]?.quantity,
      unitPrice: receipt.lines[0]?.unitPrice,
      reason: 'One filter was broken',
      invoiceFileId: null,
      version: receipt.version,
      ...change,
    },
    key,
  );
const corrected = async (receipt: GoodsReceipt, change: Record<string, unknown>) => {
  await app.saved(await correct(receipt, change), 201);
  return app.detail(receipt.id);
};

/** Example 1: 10 at 80.000, then this receipt of 10 at 100.000: 20 at 90.000. */
const example = async (): Promise<{ sku: string; receipt: GoodsReceipt }> => {
  const sku = await app.part();
  await app.posted([{ sku }]);
  return { sku, receipt: await app.posted([{ sku, unitPrice: '100000' }]) };
};

async function issue(sku: string, qty: string, tx: DbTransaction): Promise<void> {
  const issueItemId = await insertIssueLine(sku, to, { qty });
  await new StockLedger(new DrizzleStockLedgerGateway(tx), new NoLowStockAlert()).post(
    { number: tag('GI'), userId: to.userId, at: app.clock.now(), issuedTo: to },
    [{ type: 'GI', sku, issueItemId, qty }],
  );
}

const quantityBlocked = (why: string) =>
  `The quantity cannot be corrected: ${why}. The unit price can still be corrected.`;

describe('REQ-INV-005 GR correction: the figures', () => {
  it('(2) 10 at 100.000 becomes 9 at 99.000: stock 19 at 89.000', async () => {
    const { sku, receipt } = await example();
    const after = await corrected(receipt, { quantity: '9', unitPrice: '99000' });
    expect(await app.stockOf(sku)).toMatchObject({ qty: '19.00', average: '89000.0000' });
    expect(after).toMatchObject({
      version: receipt.version + 1,
      total: '891000.00',
      lines: [{ quantity: '9.00', unitPrice: '99000.0000', total: '891000.00' }],
      corrections: [
        {
          number: expect.stringMatching(/^GRC-261213\d{4}$/) as string,
          postedAt: '2026-12-13T03:00:00.000Z',
          sku,
          quantityBefore: '10.00',
          quantityAfter: '9.00',
          priceBefore: '100000.0000',
          priceAfter: '99000.0000',
          reason: 'One filter was broken',
          file: null,
        },
      ],
    });
    const [card] = await app.cardsOf(sku);
    expect(card).toMatchObject({
      type: 'GRC',
      documentNumber: after.corrections[0]?.number,
      qtyOut: '1.00',
      balanceAfter: '19.00',
    });
    const [, , record] = await app.auditOf('goods_receipt', receipt.id);
    expect(record).toMatchObject({
      action: 'correct',
      before: { sku, quantity: '10.00', unitPrice: '100000.0000' },
      after: { sku, quantity: '9.00', unitPrice: '99000.0000', number: card?.documentNumber },
      reason: 'One filter was broken',
    });
  });

  it('(3) a correction that takes the stock below zero changes nothing', async () => {
    const { sku, receipt } = await example();
    const { tx, end } = await openTransaction();
    await issue(sku, '15', tx);
    await end('COMMIT');
    expect(await refusal(await correct(receipt, { quantity: '4' }))).toEqual([
      409,
      `Only 5 of ${sku} in stock.`,
    ]);
    expect(await app.detail(receipt.id)).toEqual(receipt);
    expect((await app.stockOf(sku)).qty).toBe('5.00');
  });

  it('(8) a line that was never delivered is corrected to 0', async () => {
    const sku = await app.part();
    const receipt = await app.posted([{ sku, quantity: '5', unitPrice: '20000' }]);
    const after = await corrected(receipt, { quantity: '0' });
    expect(await app.stockOf(sku)).toMatchObject({ qty: '0.00', average: '0.0000' });
    expect(after).toMatchObject({ total: '0.00', lines: [{ quantity: '0.00' }] });
  });

  it('the page, the list and the ledger agree after four corrections', async () => {
    const sku = await app.part({ unit: 'L' });
    let receipt = await app.posted([{ sku, quantity: '10', unitPrice: '50000' }]);
    for (const change of [
      { quantity: '7.5' },
      { unitPrice: '48000.25' },
      { quantity: '12' },
      { quantity: '11', unitPrice: '47000' },
    ]) {
      receipt = await corrected(receipt, change);
    }
    expect(receipt.lines[0]).toMatchObject({ quantity: '11.00', unitPrice: '47000.0000' });
    expect(receipt.total).toBe('517000.00');
    expect(receipt.corrections.map((one) => [one.quantityBefore, one.quantityAfter])).toEqual([
      ['12.00', '11.00'],
      ['7.50', '12.00'],
      ['7.50', '7.50'],
      ['10.00', '7.50'],
    ]);
    expect(await app.stockOf(sku)).toMatchObject({ qty: '11.00', average: '47000.0000' });
    const { receipts } = await app.read<{ receipts: { total: string }[] }>(
      await app.call('warehouse', 'GET', `/goods-receipts?q=${receipt.number}`),
    );
    expect(receipts[0]?.total).toBe('517000.00');
  });
});

describe('REQ-INV-005 GR correction: what is refused', () => {
  it('(7) the second of two open pages is refused, not applied on top of the first', async () => {
    const { sku, receipt } = await example();
    await app.saved(await correct(receipt, { quantity: '9' }), 201);
    expect(await refusal(await correct(receipt, { quantity: '9' }))).toEqual([409, STALE]);
    expect((await app.stockOf(sku)).qty).toBe('19.00');
  });

  it('a correction that changes nothing', async () => {
    const { receipt } = await example();
    expect(await refusal(await correct(receipt))).toEqual([409, NOT_CHANGED]);
    const same = { quantity: '10', unitPrice: '100000.00' };
    expect(await refusal(await correct(receipt, same))).toEqual([409, NOT_CHANGED]);
  });

  it('a draft, a line of another receipt, a fraction of a pcs part and an empty reason', async () => {
    const { receipt } = await example();
    const other = await example();
    const draft = await app.draft([{ sku: other.sku }]);
    expect(await refusal(await correct(await app.detail(draft.id), { quantity: '9' }))).toEqual([
      403,
      `${draft.number} is a draft: edit it instead of correcting it.`,
    ]);
    expect(
      await refusal(await correct(receipt, { lineId: other.receipt.lines[0]?.id, quantity: '9' })),
    ).toEqual([404, 'This line is not in the Goods Receipt.']);
    expect(await refusal(await correct(receipt, { quantity: '9.5' }))).toEqual([
      409,
      `${receipt.lines[0]?.sku} is counted in pcs: enter a whole number.`,
    ]);
    expect((await correct(receipt, { quantity: '9', reason: ' ' })).status).toBe(400);
  });

  it('DEC-178 an inactive part gets no stock, but its price is corrected', async () => {
    const sku = await app.part();
    const receipt = await app.posted([{ sku }]);
    const { tx, end } = await openTransaction();
    await issue(sku, '10', tx);
    await end('COMMIT');
    await testPool().query('UPDATE parts_catalog SET is_active = false WHERE sku = $1', [sku]);
    expect(await refusal(await correct(receipt, { quantity: '11' }))).toEqual([
      409,
      `${sku} is inactive: activate the part first.`,
    ]);
    expect((await correct(receipt, { unitPrice: '90000' })).status).toBe(201);
  });

  it('NFR-01 the same key corrects once', async () => {
    const { sku, receipt } = await example();
    const key = tag('correct');
    const first = await app.saved(await correct(receipt, { quantity: '9' }, key), 201);
    expect(await app.saved(await correct(receipt, { quantity: '9' }, key), 201)).toEqual(first);
    expect((await app.stockOf(sku)).qty).toBe('19.00');
  });
});

describe('REQ-INV-005 GR correction: stock sheets (DEC-177, DEC-179)', () => {
  it.each(['Draft', 'Pending_Approval'] as const)(
    '(4) an opname in %s blocks the quantity, not the price',
    async (status) => {
      const { sku, receipt } = await example();
      const sheet = await insertOpnameRow(sku, app.warehouseId, status);
      const sentence = quantityBlocked(
        `stock opname ${sheet} counts this part and is not approved yet`,
      );
      expect(await refusal(await correct(receipt, { quantity: '9' }))).toEqual([409, sentence]);
      const both = { quantity: '9', unitPrice: '99000' };
      expect(await refusal(await correct(receipt, both))).toEqual([409, sentence]);
      await app.saved(await correct(receipt, { unitPrice: '99000' }), 201);
      expect(await app.stockOf(sku)).toMatchObject({ qty: '20.00', average: '89500.0000' });
    },
  );

  it('(5) (6) an opname approved at or after the posting blocks it, one approved before does not', async () => {
    const { sku, receipt } = await example();
    const at = (time: string) => new Date(`2026-12-13T${time}:00+07:00`);
    await insertOpnameRow(sku, app.warehouseId, 'Approved', { approvedAt: at('09:55') });
    const after = await corrected(receipt, { quantity: '9' });
    const sheet = await insertOpnameRow(sku, app.warehouseId, 'Approved', {
      approvedAt: at('10:00'),
    });
    expect(await refusal(await correct(after, { quantity: '8' }))).toEqual([
      409,
      quantityBlocked(`stock opname ${sheet} counted this part after the receipt was posted`),
    ]);
  });

  it('(14) (15) an opening balance blocks it when it was saved after the posting, not as a draft', async () => {
    const { sku, receipt } = await example();
    await insertOpnameRow(sku, app.warehouseId, 'Draft', { kind: 'Opening' });
    const after = await corrected(receipt, { quantity: '9' });
    const sheet = await insertOpnameRow(sku, app.warehouseId, 'Approved', {
      kind: 'Opening',
      approvedAt: new Date('2026-12-13T10:05:00+07:00'),
    });
    expect(await refusal(await correct(after, { quantity: '8' }))).toEqual([
      409,
      quantityBlocked(
        `opening balance ${sheet} set the stock of this part after the receipt was posted`,
      ),
    ]);
    expect((await correct(after, { unitPrice: '99000' })).status).toBe(201);
  });
});

describe('REQ-INV-005 GR correction: the corrected invoice (DEC-179)', () => {
  const NOT_USABLE = [409, 'This file cannot be used here.'];

  const insertFile = async (status = 'Ready', uploadedBy = app.warehouseId, profile = 'PDF') => {
    const { rows } = await testPool().query<{ id: string }>(
      `INSERT INTO stored_files (storage_key, profile, mime_type, original_name, status, sha256,
         reject_reason, uploaded_by)
       VALUES ($1, $6, 'application/pdf', 'invoice.pdf', $2, $3, $4, $5) RETURNING id`,
      [
        `test/${tag('file')}.pdf`,
        status,
        status === 'Ready' ? 'a'.repeat(64) : null,
        status === 'Rejected' ? 'The file could not be read.' : null,
        uploadedBy,
        profile,
      ],
    );
    return Number(rows[0]?.id);
  };

  it('a ready file is attached and comes back with a signed link', async () => {
    const { receipt } = await example();
    const invoiceFileId = await insertFile();
    const after = await corrected(receipt, { unitPrice: '99000', invoiceFileId });
    expect(after.corrections[0]?.file).toMatchObject({
      id: invoiceFileId,
      profile: 'PDF',
      fileUrl: expect.any(String) as string,
    });
    const again = await correct(after, { quantity: '9', invoiceFileId });
    expect(await refusal(again)).toEqual(NOT_USABLE);
  });

  it('a file of another person, a photo, a file that is pending, rejected, expired or unknown corrects nothing', async () => {
    const { receipt } = await example();
    const answer = async (invoiceFileId: number) =>
      refusal(await correct(receipt, { quantity: '9', invoiceFileId }));
    const { rows } = await testPool().query<{ id: string }>(
      'SELECT id FROM users WHERE id <> $1 LIMIT 1',
      [app.warehouseId],
    );
    expect(await answer(await insertFile('Ready', Number(rows[0]?.id)))).toEqual(NOT_USABLE);
    expect(await answer(await insertFile('Ready', app.warehouseId, 'Photo'))).toEqual(NOT_USABLE);
    expect(await answer(99_999_999)).toEqual(NOT_USABLE);
    expect(await answer(await insertFile('Pending'))).toEqual([
      409,
      'Wait until the file is ready.',
    ]);
    expect(await answer(await insertFile('Rejected'))).toEqual([
      409,
      'The file invoice.pdf failed: The file could not be read. Replace it and post again.',
    ]);
    expect(await answer(await insertFile('Expired'))).toEqual([
      409,
      'The file invoice.pdf has expired. Upload it again and post.',
    ]);
    expect(await app.detail(receipt.id)).toEqual(receipt);
  });
});

describe('REQ-INV-005 locks of a correction', () => {
  /** Holds the receipt line, so a correction stops at its own row, after it locked the part. */
  const holdLine = async (receipt: GoodsReceipt) => {
    const holder = await openTransaction();
    await holder.client.query('SELECT 1 FROM goods_receipt_items WHERE id = $1 FOR UPDATE', [
      receipt.lines[0]?.id,
    ]);
    return holder;
  };

  it('waits for an opname row that is written but not committed, then names it', async () => {
    const { sku, receipt } = await example();
    const opname = await openTransaction();
    const sheet = await insertOpnameRow(sku, app.warehouseId, 'Draft', {}, opname.client);
    const answer = correct(receipt, { quantity: '9' });
    await untilBlocking(opname.pid);
    await opname.end('COMMIT');
    expect(await refusal(await answer)).toEqual([
      409,
      quantityBlocked(`stock opname ${sheet} counts this part and is not approved yet`),
    ]);
  });

  it('an opname row that comes later waits and reads the corrected quantity', async () => {
    const { sku, receipt } = await example();
    const holder = await holdLine(receipt);
    const answer = correct(receipt, { quantity: '9' });
    await untilBlocking(holder.pid);
    const opname = await openTransaction();
    const held = new DrizzlePartGateway(opname.tx).holdActive([sku]);
    await untilBlocked(opname.pid);
    await holder.end('COMMIT');
    expect((await answer).status).toBe(201);
    await held;
    const { rows } = await opname.client.query<{ qty: string }>(
      'SELECT stock_qty AS qty FROM parts_catalog WHERE sku = $1',
      [sku],
    );
    await opname.end('ROLLBACK');
    expect(rows).toEqual([{ qty: '19.00' }]);
  });

  it('(16) an issue of 15 first: the correction waits and is refused', async () => {
    const { sku, receipt } = await example();
    const issuing = await openTransaction();
    await issue(sku, '15', issuing.tx);
    const answer = correct(receipt, { quantity: '4' });
    await untilBlocking(issuing.pid);
    await issuing.end('COMMIT');
    expect(await refusal(await answer)).toEqual([409, `Only 5 of ${sku} in stock.`]);
  });

  it('(16) the correction first: the issue waits and is refused', async () => {
    const { sku, receipt } = await example();
    const holder = await holdLine(receipt);
    const answer = correct(receipt, { quantity: '4' });
    await untilBlocking(holder.pid);
    // The issue line of the test refers to the part, so it is written by the waiting connection.
    const issuing = await openTransaction();
    const issued = new StockLedger(new DrizzleStockLedgerGateway(issuing.tx), new NoLowStockAlert())
      .post({ number: tag('GI'), userId: to.userId, at: app.clock.now(), issuedTo: to }, [
        { type: 'GI', sku, issueItemId: 1, qty: '15' },
      ])
      .then(
        () => 'posted',
        (error: Error) => error.message,
      );
    await untilBlocked(issuing.pid);
    await holder.end('COMMIT');
    expect((await answer).status).toBe(201);
    expect(await issued).toBe(`Only 14 of ${sku} in stock.`);
    await issuing.end('ROLLBACK');
    expect((await app.stockOf(sku)).qty).toBe('14.00');
  });

  it('the time of a correction is read after the part is locked', async () => {
    const { sku, receipt } = await example();
    const approval = await openTransaction();
    await approval.client.query('SELECT 1 FROM parts_catalog WHERE sku = $1 FOR NO KEY UPDATE', [
      sku,
    ]);
    const answer = correct(receipt, { unitPrice: '99000' });
    await untilBlocking(approval.pid);
    app.clock.advanceMinutes(1);
    await approval.end('COMMIT');
    expect((await answer).status).toBe(201);
    app.clock.advanceMinutes(-1);
    expect((await app.detail(receipt.id)).corrections[0]?.postedAt).toBe(
      '2026-12-13T03:01:00.000Z',
    );
  });
});
