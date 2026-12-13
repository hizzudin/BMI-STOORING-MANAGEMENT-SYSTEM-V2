import {
  GOODS_RECEIPT_ACTIONS,
  type GoodsReceiptAction,
  type GoodsReceiptListResponse,
} from '@bmi/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findContractBreaks, type ContractCase } from '../harness/allowed-actions-contract.js';
import { testPool } from '../harness/database.js';
import { openTransaction, untilBlocking, untilWaiting } from '../harness/locks.js';
import { GONE, refusal, STALE, startReceipts, tag, type Receipts } from './receipt-harness.js';

// TASK-303 (specs/design.md 5.40, REQ-INV-004, AC-INV-001, AC-INV-002, DEC-179): posting a receipt.
// The numbers in the names are the worked examples of the design note.

let app: Receipts;

beforeAll(async () => {
  app = await startReceipts();
});
afterAll(async () => {
  await app.engine.app.close();
});

/** A part with 10 in stock at Rp 80.000 each. */
const stocked = async (): Promise<string> => {
  const sku = await app.part({ rack: 'A-12' });
  await app.posted([{ sku }]);
  return sku;
};

describe('AC-INV-001 posting raises stock and average cost at once', () => {
  it('AC-INV-001 (1) 10 at 80.000 and 10 at 100.000 are 20 at 90.000, with one card', async () => {
    const sku = await stocked();
    const receipt = await app.posted([{ sku, unitPrice: '100000' }]);
    expect(await app.stockOf(sku)).toMatchObject({ qty: '20.00', average: '90000.0000' });
    const cards = await app.cardsOf(sku);
    expect(cards).toHaveLength(2);
    expect(cards[0]).toMatchObject({
      type: 'GR',
      documentNumber: receipt.number,
      qtyIn: '10.00',
      balanceAfter: '20.00',
    });
    expect(receipt).toMatchObject({
      status: 'Posted',
      total: '1000000.00',
      posted: { at: '2026-12-13T03:00:00.000Z', byName: expect.any(String) as string },
      allowedActions: ['correct'],
    });
    const list = await app.read<GoodsReceiptListResponse>(
      await app.call('warehouse', 'GET', `/goods-receipts?q=${receipt.number}`),
    );
    expect(list.receipts[0]).toMatchObject({ status: 'Posted', postedDate: '2026-12-13' });
  });

  it('(9) two lines of one part, 5 at 10.000 and 5 at 20.000, are two cards and 10 at 15.000', async () => {
    const sku = await app.part();
    await app.posted([
      { sku, quantity: '5', unitPrice: '10000' },
      { sku, quantity: '5', unitPrice: '20000' },
    ]);
    expect(await app.stockOf(sku)).toMatchObject({ qty: '10.00', average: '15000.0000' });
    expect((await app.cardsOf(sku)).map(({ type, qtyIn }) => [type, qtyIn])).toEqual([
      ['GR', '5.00'],
      ['GR', '5.00'],
    ]);
  });

  it('the figures of the request are saved and posted in one call', async () => {
    const [old, sku] = [await app.part(), await app.part({ unit: 'L' })];
    const receipt = await app.draft([{ sku: old }], { vendorId: null, invoiceNumber: null });
    const line = { sku, quantity: '0.33', unitPrice: '48500.5555', expiryDate: '2020-01-01' };
    await app.saved(await app.post(receipt, [line], { invoiceNumber: 'INV-9' }, 'second'));
    expect(await app.detail(receipt.id)).toMatchObject({
      version: 2,
      invoiceNumber: 'INV-9',
      total: '16005.18',
      lines: [{ sku, quantity: '0.33', unitPrice: '48500.5555', expiryDate: '2020-01-01' }],
    });
    expect((await app.stockOf(old)).qty).toBe('0.00');
    const records = await app.auditOf('goods_receipt', receipt.id);
    expect(records.map(({ action }) => action)).toEqual(['create', 'post']);
    expect(records[1]).toMatchObject({ before: { status: 'Draft' }, after: { status: 'Posted' } });
  });

  it('DEC-179 a free part is received at price 0', async () => {
    const sku = await app.part();
    await app.posted([{ sku, unitPrice: '0' }]);
    expect(await app.stockOf(sku)).toMatchObject({ qty: '10.00', average: '0.0000' });
  });

  it('an incomplete receipt is a 400 and nothing is posted', async () => {
    const sku = await app.part();
    const receipt = await app.draft([{ sku }]);
    const wrong: [object, unknown[]][] = [
      [{ vendorId: null }, [{ sku }]],
      [{ invoiceNumber: null }, [{ sku }]],
      [{}, []],
      [{}, [{ sku, quantity: null }]],
      [{}, [{ sku, unitPrice: null }]],
    ];
    for (const [change, lines] of wrong) {
      const answer = await app.post(
        receipt,
        lines as { sku: string }[],
        change as Record<string, unknown>,
      );
      expect(answer.status).toBe(400);
    }
    expect(await app.detail(receipt.id)).toMatchObject({ status: 'Draft', version: 1 });
  });

  it('(12) one refused line posts nothing of the receipt', async () => {
    const sku = await stocked();
    const refused = await app.part({ isActive: false });
    const receipt = await app.draft([{ sku }]);
    expect(
      await refusal(await app.post(receipt, [{ sku, rack: 'Z-99' }, { sku: refused }])),
    ).toEqual([409, `${refused} is not an active part of the catalog.`]);
    expect(await app.stockOf(sku)).toMatchObject({ qty: '10.00', rack: 'A-12' });
    expect(await app.detail(receipt.id)).toMatchObject({
      status: 'Draft',
      version: 1,
      lines: [{ sku, rack: null }],
    });
  });

  it('a draft whose vendor was deactivated is posted', async () => {
    const sku = await app.part();
    const vendorId = await app.vendor();
    const receipt = await app.draft([{ sku }], { vendorId });
    await testPool().query('UPDATE vendors SET is_active = false WHERE id = $1', [vendorId]);
    expect((await app.post(receipt, [{ sku }], { vendorId })).status).toBe(200);
  });

  it('NFR-01 the same key posts once; NFR-03 an old version posts nothing', async () => {
    const sku = await app.part();
    const receipt = await app.draft([{ sku }]);
    expect(await refusal(await app.post({ ...receipt, version: 9 }, [{ sku }]))).toEqual([
      409,
      STALE,
    ]);
    const key = tag('post');
    const send = async () => app.saved(await app.post(receipt, [{ sku }], {}, 'warehouse', key));
    expect(await send()).toEqual(await send());
    expect(await app.cardsOf(sku)).toHaveLength(1);
  });
});

describe('REQ-INV-004 the rack of a posted line (DEC-179)', () => {
  it('(13) an untouched rack follows the part that was moved in between', async () => {
    const sku = await app.part({ rack: 'A-12' });
    const receipt = await app.draft([{ sku }]);
    await testPool().query(`UPDATE parts_catalog SET rack_location = 'B-01' WHERE sku = $1`, [sku]);
    await app.saved(await app.post(receipt, [{ sku }]));
    expect((await app.detail(receipt.id)).lines[0]?.rack).toBe('B-01');
    expect(await app.stockOf(sku)).toMatchObject({ rack: 'B-01', version: 1 });
  });

  it('a changed rack becomes the rack of the part, with a record that names the receipt', async () => {
    const sku = await app.part({ rack: 'A-12' });
    const { number, lines } = await app.posted([{ sku, rack: 'C-03' }, { sku }]);
    expect(lines.map(({ rack }) => rack)).toEqual(['C-03', 'C-03']);
    const part = await app.stockOf(sku);
    expect(part).toMatchObject({ rack: 'C-03', version: 2 });
    expect(await app.auditOf('part', part.id)).toMatchObject([
      { action: 'update', before: { rack: 'A-12' }, after: { rack: 'C-03' }, reason: number },
    ]);
  });

  it('the last of two changed racks wins', async () => {
    const sku = await app.part({ rack: 'A-12' });
    await app.posted([
      { sku, rack: 'C-03' },
      { sku, rack: 'D-04' },
    ]);
    expect(await app.stockOf(sku)).toMatchObject({ rack: 'D-04', version: 2 });
  });
});

describe('AC-INV-002 a posted receipt is not edited', () => {
  it('AC-INV-002 (11) saving, posting and deleting are refused and point to GR correction', async () => {
    const sku = await app.part();
    const receipt = await app.posted([{ sku }]);
    const before = await app.detail(receipt.id);
    const sentence = `${receipt.number} is posted and cannot be edited. Correct it with a GR correction.`;
    const path = `/goods-receipts/${receipt.id}`;
    const { version } = receipt;
    const answers = [
      await app.call('warehouse', 'PATCH', path, { ...app.bodyOf([{ sku }]), version }),
      await app.post({ id: receipt.id, version: 1 }, [{ sku }]),
      await app.call('warehouse', 'POST', `${path}/delete`, { version }),
    ];
    for (const answer of answers) expect(await refusal(answer)).toEqual([403, sentence]);
    const after = await app.detail(receipt.id);
    expect(after).toEqual(before);
    expect((await app.stockOf(sku)).qty).toBe('10.00');
  });

  it('REQ-IAM-014 allowedActions are what the server accepts', async () => {
    const fresh = async (isPosted: boolean) => {
      const lines = [{ sku: await app.part() }];
      return isPosted ? app.posted(lines) : app.detail((await app.draft(lines)).id);
    };
    const caseOf = (label: string, isPosted: boolean): ContractCase<GoodsReceiptAction> => ({
      label,
      listed: async () => (await fresh(isPosted)).allowedActions,
      send: async (action) => {
        const { id, version, lines } = await fresh(isPosted);
        const path = `/goods-receipts/${id}`;
        const body = { ...app.bodyOf([{ sku: lines[0]?.sku ?? '' }]), version };
        const figures = { lineId: lines[0]?.id, quantity: '9', unitPrice: '80000' };
        const sent = {
          edit: () => app.call('second', 'PATCH', path, body),
          post: () => app.call('second', 'POST', `${path}/post`, body),
          delete: () => app.call('second', 'POST', `${path}/delete`, { version }),
          correct: () =>
            app.call('second', 'POST', `${path}/corrections`, {
              ...figures,
              reason: 'Counted again',
              invoiceFileId: null,
              version,
            }),
        };
        return (await sent[action]()).status;
      },
    });
    expect(
      await findContractBreaks(GOODS_RECEIPT_ACTIONS, [
        caseOf('A holder on a Draft', false),
        caseOf('A holder on a Posted receipt', true),
      ]),
    ).toEqual([]);
  });

  it('(17) a draft that was deleted in another window is not posted', async () => {
    const sku = await app.part();
    const receipt = await app.draft([{ sku }]);
    await app.call('second', 'POST', `/goods-receipts/${receipt.id}/delete`, { version: 1 });
    expect(await refusal(await app.post(receipt, [{ sku }]))).toEqual([404, GONE]);
    expect((await app.stockOf(sku)).qty).toBe('0.00');
  });
});

describe('REQ-INV-004 locks of posting', () => {
  const LOCK = 'SELECT 1 FROM parts_catalog WHERE sku = $1 FOR NO KEY UPDATE';

  it('two receipts with the parts in opposite order are both posted', async () => {
    const [a, b] = [await app.part(), await app.part()];
    const first = [{ sku: a }, { sku: b }];
    const second = [{ sku: b }, { sku: a }];
    const drafts = [await app.draft(first), await app.draft(second)] as const;
    const holder = await openTransaction();
    await holder.client.query(LOCK, [a]);
    const answers = Promise.all([app.post(drafts[0], first), app.post(drafts[1], second)]);
    await untilBlocking(holder.pid, 2);
    await holder.end('COMMIT');
    expect((await answers).map(({ status }) => status)).toEqual([200, 200]);
    expect([(await app.stockOf(a)).qty, (await app.stockOf(b)).qty]).toEqual(['20.00', '20.00']);
  });

  it('a part that is being deactivated is refused after the wait', async () => {
    const sku = await app.part();
    const receipt = await app.draft([]);
    const deactivation = await openTransaction();
    await deactivation.client.query('SELECT 1 FROM parts_catalog WHERE sku = $1 FOR UPDATE', [sku]);
    await deactivation.client.query('UPDATE parts_catalog SET is_active = false WHERE sku = $1', [
      sku,
    ]);
    const answer = app.post(receipt, [{ sku }]);
    await untilBlocking(deactivation.pid);
    await deactivation.end('COMMIT');
    expect(await refusal(await answer)).toEqual([
      409,
      `${sku} is not an active part of the catalog.`,
    ]);
  });

  it('a deactivation waits for a posting and then finds the stock', async () => {
    const [sku, held] = [await app.part(), await app.part()];
    const receipt = await app.draft([]);
    const { id, version } = await app.stockOf(sku);
    const holder = await openTransaction();
    await holder.client.query(LOCK, [held]);
    const posting = app.post(receipt, [{ sku }, { sku: held }]);
    await untilBlocking(holder.pid);
    const deactivation = app.call('second', 'POST', `/parts/${id}/deactivate`, { version });
    // Seen waiting for the posting, which itself waits for the holder.
    await untilWaiting(2);
    await holder.end('COMMIT');
    expect((await posting).status).toBe(200);
    expect(await refusal(await deactivation)).toEqual([409, '10 pcs are still in stock.']);
  });

  it('the time of posting is read after the parts are locked', async () => {
    const sku = await app.part();
    const receipt = await app.draft([{ sku }]);
    const approval = await openTransaction();
    await approval.client.query(LOCK, [sku]);
    const posting = app.post(receipt, [{ sku }]);
    await untilBlocking(approval.pid);
    app.clock.advanceMinutes(1);
    await approval.end('COMMIT');
    expect((await posting).status).toBe(200);
    app.clock.advanceMinutes(-1);
    const { rows } = await testPool().query<{ posted: string; card: string }>(
      `SELECT r.posted_at::text AS posted, c.tx_at::text AS card FROM goods_receipts r
       JOIN goods_receipt_items i ON i.goods_receipt_id = r.id
       JOIN stock_cards c ON c.goods_receipt_item_id = i.id WHERE r.id = $1`,
      [receipt.id],
    );
    expect(rows).toEqual([{ posted: '2026-12-13 03:01:00', card: '2026-12-13 03:01:00' }]);
  });
});
