import { wibCalendarDay, type GoodsReceiptListResponse, type PartListResponse } from '@bmi/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testPool } from '../harness/database.js';
import { GONE, refusal, STALE, startReceipts, tag, type Receipts } from './receipt-harness.js';

// TASK-303 (specs/design.md 5.40, REQ-INV-004, DEC-179): drafts, the list, the detail and Delete draft.

let app: Receipts;
const EMPTY = {
  receivedDate: '2026-12-13',
  vendorId: null,
  poNumber: null,
  invoiceNumber: null,
  lines: [],
};
const VENDOR_REFUSED = 'Choose an active vendor of type Supplier or Shop.';

beforeAll(async () => {
  app = await startReceipts();
});
afterAll(async () => {
  await app.engine.app.close();
});

const save = (
  { id, version }: { id: number; version: number },
  body: Record<string, unknown>,
  who = 'warehouse',
) => app.call(who, 'PATCH', `/goods-receipts/${id}`, { ...body, version });
const remove = ({ id, version }: { id: number; version: number }) =>
  app.call('warehouse', 'POST', `/goods-receipts/${id}/delete`, { version });
const list = async (query = ''): Promise<GoodsReceiptListResponse> =>
  app.read(await app.call('warehouse', 'GET', `/goods-receipts${query}`));

describe('REQ-INV-004 goods receipt draft: saving', () => {
  it('an empty draft is saved and gets its number', async () => {
    const receipt = await app.saved(
      await app.call('warehouse', 'POST', '/goods-receipts', EMPTY),
      201,
    );
    expect(receipt.number).toMatch(/^GR-261213\d{4}$/);
    expect(receipt).toMatchObject({
      status: 'Draft',
      version: 1,
      allowedActions: ['edit', 'post', 'delete'],
    });
    expect(await app.detail(receipt.id)).toMatchObject({
      vendor: null,
      invoiceNumber: null,
      total: '0.00',
      posted: null,
      lines: [],
      corrections: [],
    });
  });

  it('NFR-14 the number has the WIB day of the first save', async () => {
    await app.engine.at(app.clock, '2026-12-14 06:30'); // 23:30 UTC on the 13th
    try {
      expect((await app.draft([])).number).toMatch(/^GR-261214/);
    } finally {
      await app.engine.at(app.clock, '2026-12-13 10:00');
    }
  });

  it('DEC-179 another holder of inventory.manage finishes the draft', async () => {
    const sku = await app.part();
    const receipt = await app.draft([{ sku, quantity: null, unitPrice: null }]);
    const after = await app.saved(
      await save(receipt, app.bodyOf([{ sku, quantity: '4', unitPrice: '270000' }]), 'second'),
    );
    expect(after.version).toBe(2);
    const { lines, total } = await app.detail(receipt.id);
    expect(lines).toMatchObject([
      { sku, partName: sku, unit: 'pcs', quantity: '4.00', unitPrice: '270000.0000' },
    ]);
    expect(total).toBe('1080000.00');
    const audit = await app.auditOf('goods_receipt', receipt.id);
    expect(audit.map(({ action }) => action)).toEqual(['create', 'update']);
    expect(audit[1]).toMatchObject({
      before: { lines: [{ sku, quantity: null }] },
      after: { lines: [{ sku, quantity: '4.00' }] },
    });
  });

  it('the date is today in WIB or earlier', async () => {
    const create = (receivedDate: string) =>
      app.call('warehouse', 'POST', '/goods-receipts', { ...EMPTY, receivedDate });
    expect(await refusal(await create('2026-12-14'))).toEqual([
      409,
      'The receipt date is today or earlier.',
    ]);
    expect((await create('2026-12-12')).status).toBe(201);
  });

  it('a vendor is an active Supplier or Shop', async () => {
    const create = (vendorId: number) =>
      app.call('warehouse', 'POST', '/goods-receipts', { ...EMPTY, vendorId });
    expect(await refusal(await create(await app.vendor('Workshop')))).toEqual([
      409,
      VENDOR_REFUSED,
    ]);
    expect(await refusal(await create(await app.vendor('Supplier', false)))).toEqual([
      409,
      VENDOR_REFUSED,
    ]);
    expect(await refusal(await create(99_999_999))).toEqual([409, VENDOR_REFUSED]);
    expect((await create(await app.vendor('Shop'))).status).toBe(201);
  });

  it('a draft keeps its vendor when that vendor is deactivated', async () => {
    const vendorId = await app.vendor();
    const receipt = await app.draft([], { vendorId });
    await testPool().query('UPDATE vendors SET is_active = false WHERE id = $1', [vendorId]);
    const after = await app.saved(await save(receipt, app.bodyOf([], { vendorId })));
    expect((await app.detail(receipt.id)).vendor).toMatchObject({ id: vendorId, isActive: false });
    const other = await app.saved(await save(after, app.bodyOf([])));
    expect(await refusal(await save(other, app.bodyOf([], { vendorId })))).toEqual([
      409,
      VENDOR_REFUSED,
    ]);
  });

  it('DEC-177 pcs and set are counted whole, also in a draft', async () => {
    const pcs = await app.part();
    const litres = await app.part({ unit: 'L' });
    const create = (sku: string) =>
      app.call('warehouse', 'POST', '/goods-receipts', app.bodyOf([{ sku, quantity: '2.5' }]));
    expect(await refusal(await create(pcs))).toEqual([
      409,
      `${pcs} is counted in pcs: enter a whole number.`,
    ]);
    expect((await create(litres)).status).toBe(201);
  });

  it('DEC-178 a draft names only active parts, and a refusal saves nothing', async () => {
    const inactive = await app.part({ isActive: false });
    const sku = await app.part();
    const receipt = await app.draft([{ sku }]);
    for (const refused of [inactive, 'NO-SUCH-PART']) {
      expect(await refusal(await save(receipt, app.bodyOf([{ sku }, { sku: refused }])))).toEqual([
        409,
        `${refused} is not an active part of the catalog.`,
      ]);
    }
    expect(await app.detail(receipt.id)).toMatchObject({ version: 1, lines: [{ sku }] });
  });

  it('DEC-179 a rack is kept only when it differs from the rack of the part', async () => {
    const sku = await app.part({ rack: 'A-12' });
    const receipt = await app.draft([
      { sku, rack: 'A-12' },
      { sku, rack: ' ' },
      { sku, rack: 'B-07' },
    ]);
    const { lines } = await app.detail(receipt.id);
    expect(lines.map(({ rack, partRack }) => [rack, partRack])).toEqual([
      [null, 'A-12'],
      [null, 'A-12'],
      ['B-07', 'A-12'],
    ]);
  });

  it('NFR-03 a save replaces the lines, and a save of an old version changes nothing', async () => {
    const [first, second] = [await app.part(), await app.part()];
    const receipt = await app.draft([{ sku: first }]);
    await app.saved(await save(receipt, app.bodyOf([{ sku: second }, { sku: second }])));
    expect(await refusal(await save(receipt, app.bodyOf([{ sku: first }])))).toEqual([409, STALE]);
    expect((await app.detail(receipt.id)).lines.map(({ sku }) => sku)).toEqual([second, second]);
  });

  it('NFR-01 the same key saves one draft', async () => {
    const poNumber = tag('ONCE');
    const create = (change = {}) =>
      app.call('warehouse', 'POST', '/goods-receipts', { ...EMPTY, poNumber, ...change }, poNumber);
    const first = await app.saved(await create(), 201);
    expect(await app.saved(await create(), 201)).toEqual(first);
    expect((await create({ invoiceNumber: 'X' })).status).toBe(409);
    expect((await list(`?q=${poNumber}`)).pagination.total).toBe(1);
  });

  it('a wrong field is a 400', async () => {
    const create = (change: object) =>
      app.call('warehouse', 'POST', '/goods-receipts', { ...EMPTY, ...change });
    expect((await create({ receivedDate: '2026-02-30' })).status).toBe(400);
    expect((await create({ lines: [{ sku: 'X', quantity: '0' }] })).status).toBe(400);
    expect((await create({ total: '5' })).status).toBe(400);
  });
});

describe('REQ-INV-004 goods receipt draft: Delete draft', () => {
  it('the draft is gone, blocks no part, and its number is not used again', async () => {
    const sku = await app.part();
    const { id: partId, version } = await app.stockOf(sku);
    const deactivate = () =>
      app.call('warehouse', 'POST', `/parts/${partId}/deactivate`, { version });
    const receipt = await app.draft([{ sku }]);
    expect(await refusal(await deactivate())).toEqual([
      409,
      `Goods Receipt ${receipt.number} is a draft.`,
    ]);

    expect((await remove({ ...receipt, version: 7 })).status).toBe(409);
    expect((await remove(receipt)).status).toBe(200);

    expect((await deactivate()).status).toBe(200);
    expect((await list(`?q=${receipt.number}`)).receipts).toEqual([]);
    const path = `/goods-receipts/${receipt.id}`;
    const gone = [
      await app.call('warehouse', 'GET', path),
      await save(receipt, app.bodyOf([])),
      await remove(receipt),
      await app.post(receipt, [{ sku: await app.part() }]),
    ];
    for (const answer of gone) expect(await refusal(answer)).toEqual([404, GONE]);
    expect((await app.draft([])).number).not.toBe(receipt.number);
    expect((await app.auditOf('goods_receipt', receipt.id)).map(({ action }) => action)).toEqual([
      'create',
      'delete',
    ]);
  });

  it('a receipt that never existed is a 404', async () => {
    expect(await refusal(await app.call('warehouse', 'GET', '/goods-receipts/99999999'))).toEqual([
      404,
      GONE,
    ]);
    expect((await app.call('warehouse', 'GET', '/goods-receipts/abc')).status).toBe(400);
  });
});

describe('REQ-INV-004 the list of Goods Receipts', () => {
  it('is newest first, 20 to a page, with the lines and the total of each', async () => {
    const run = tag('PAGE');
    const sku = await app.part();
    for (let index = 0; index < 21; index += 1) await app.draft([], { poNumber: run });
    const last = await app.draft(
      [
        { sku, quantity: '10', unitPrice: '85000' },
        { sku, quantity: null, unitPrice: '1' },
      ],
      { poNumber: run },
    );
    const first = await list(`?q=${run}`);
    expect(first.pagination).toEqual({ page: 1, pageSize: 20, total: 22, totalPages: 2 });
    expect(first.receipts[0]).toEqual({
      id: last.id,
      number: last.number,
      status: 'Draft',
      vendorName: expect.any(String) as string,
      poNumber: run,
      lineCount: 2,
      total: '850000.00',
      postedDate: null,
    });
    const ids = first.receipts.map(({ id }) => id);
    expect(ids).toEqual([...ids].sort((a, b) => b - a));
    expect((await list(`?q=${run}&page=2`)).receipts).toHaveLength(2);
    expect(first.allowedActions).toEqual(['create']);
  });

  it('searches the number, vendor, PO number and invoice number; % is only a character', async () => {
    const invoiceNumber = tag('50%');
    const receipt = await app.draft([], { invoiceNumber, vendorId: null });
    const found = async (q: string) =>
      (await list(`?q=${encodeURIComponent(q)}`)).receipts.map(({ id }) => id);
    expect(await found(receipt.number.toLowerCase())).toEqual([receipt.id]);
    expect(await found(invoiceNumber)).toEqual([receipt.id]);
    expect(await found('50%-')).toEqual([receipt.id]);
    expect(await found('5%-')).toEqual([]);
    const vendorId = await app.vendor('Shop');
    const ofVendor = await app.draft([], { vendorId });
    const { vendor } = await app.detail(ofVendor.id);
    expect(await found(vendor?.name ?? '')).toEqual([ofVendor.id]);
  });
});

describe('REQ-IAM-013 REQ-IAM-014 who may use Goods Receipts', () => {
  it('needs inventory.manage on every route', async () => {
    const sku = await app.part();
    const { id } = await app.draft([{ sku }]);
    const path = `/goods-receipts/${id}`;
    const correction = {
      lineId: 1,
      quantity: '1',
      unitPrice: '1',
      reason: 'No',
      invoiceFileId: null,
      version: 1,
    };
    const asked: [string, string, unknown?][] = [
      ['GET', '/goods-receipts'],
      ['GET', path],
      ['POST', '/goods-receipts', EMPTY],
      ['PATCH', path, { ...EMPTY, version: 1 }],
      ['POST', `${path}/post`, { ...app.bodyOf([{ sku }]), version: 1 }],
      ['POST', `${path}/delete`, { version: 1 }],
      ['POST', `${path}/corrections`, correction],
    ];
    for (const [method, route, body] of asked) {
      expect((await app.call('planner', method, route, body)).status).toBe(403);
    }
    expect((await app.call('admin', 'GET', '/goods-receipts')).status).toBe(200);
  });

  it('Inventory offers Goods Receipt to who may create one', async () => {
    const { allowedActions } = await app.read<PartListResponse>(
      await app.call('warehouse', 'GET', '/parts'),
    );
    expect(allowedActions).toEqual(['create', 'receive', 'export']);
  });

  it('REQ-IAM-007 the audit log names the receipt by its number, in the area Inventory', async () => {
    const receipt = await app.draft([]);
    const day = (shift: number) => wibCalendarDay(new Date(Date.now() + shift * 86_400_000));
    const { items } = await app.read<{ items: { record: string }[] }>(
      await app.call(
        'admin',
        'GET',
        `/audit-logs?area=Inventory&from=${day(-30)}&to=${day(30)}&pageSize=100`,
      ),
    );
    expect(items.map(({ record }) => record)).toContain(receipt.number);
  });
});
