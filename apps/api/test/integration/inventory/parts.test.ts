import {
  PART_ACTIONS,
  wibCalendarDay,
  type Part,
  type PartAction,
  type PartDetailResponse,
  type PartListResponse,
  type StockCardsResponse,
} from '@bmi/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MODULES } from '../../../src/app.modules.js';
import { NoLowStockAlert } from '../../../src/core/inventory/low-stock.js';
import { StockLedger } from '../../../src/core/inventory/stock-ledger.js';
import { DrizzleStockLedgerGateway } from '../../../src/infra/db/stock-ledger-gateway.js';
import { DrizzleUnitOfWork } from '../../../src/infra/db/unit-of-work.js';
import type { StockMovement } from '../../../src/ports/stock-ledger.js';
import { findContractBreaks, type ContractCase } from '../harness/allowed-actions-contract.js';
import { testPool } from '../harness/database.js';
import { FakeClock } from '../harness/fake-clock.js';
import {
  codelessRow,
  insertModuleRow,
  insertSpkWithSteps,
  insertVehicle,
  startEngineApp,
  type EngineApp,
} from '../harness/modules.js';
import { openTransaction, untilBlocking } from '../harness/locks.js';
import { insertOpnameRow, insertPart, insertPlannedLine } from '../harness/parts.js';
import { insertIssueLine, insertReceiptLine } from '../harness/stock-lines.js';

// TASK-302 (specs/design.md 5.39, REQ-INV-001 to REQ-INV-003, AC-INV-005, DEC-178): the parts master
// through the API.

const STEP = 'Parts_Api_Step';
const STALE = 'Someone else saved this record first. Reload it and try again.';
const LOCKED = 'SKU and unit are locked: an SPK or a document names this part.';
const TAKEN = 'Another part already uses this SKU.';

const clock = FakeClock.atWib('2026-12-13 10:00');
let engine: EngineApp;
let warehouseId = 0;
let vehicleId = 0;
let keys = 0;
let sequence = 0;

const nextKey = () => `parts-${process.pid}-${(keys += 1)}`;
const newSku = () => `PART-${(sequence += 1)}`;

const call = (
  who: string,
  method: string,
  path: string,
  body?: unknown,
  key = nextKey(),
): Promise<Response> =>
  fetch(`${engine.baseUrl}${path}`, {
    method,
    headers: {
      ...engine.auth(who),
      'Content-Type': 'application/json',
      ...(method === 'GET' ? {} : { 'Idempotency-Key': key }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

async function read<T>(response: Response, status = 200): Promise<T> {
  const body = (await response.json()) as T & { message?: string };
  expect(`${response.status} ${body.message ?? ''}`.trim()).toBe(String(status));
  return body;
}
/** The status and the sentence of a refusal. */
async function refusal(response: Response): Promise<[number, string]> {
  return [response.status, ((await response.json()) as { message: string }).message];
}
const partOf = async (response: Response, status = 200) =>
  (await read<{ part: Part }>(response, status)).part;

const fields = (change: Record<string, unknown> = {}) => ({
  sku: newSku(),
  name: 'Oil filter',
  category: 'Filter',
  unit: 'pcs',
  brand: 'Sakura',
  reorderPoint: '5',
  rack: 'A-12',
  ...change,
});
const create = (change: Record<string, unknown> = {}, key = nextKey()) =>
  call('warehouse', 'POST', '/parts', fields(change), key);
const added = async (change: Record<string, unknown> = {}) => partOf(await create(change), 201);

/** An edit of every field of the part, as the form sends it. */
const editOf = (part: Part, change: Record<string, unknown> = {}) => ({
  sku: part.sku,
  name: part.name,
  category: part.category ?? 'Other',
  unit: part.unit,
  brand: part.brand,
  reorderPoint: part.reorderPoint,
  rack: part.rack,
  version: part.version,
  reason: 'Counted again.',
  ...change,
});
const edit = (part: Part, change: Record<string, unknown> = {}, key = nextKey()) =>
  call('warehouse', 'PATCH', `/parts/${part.id}`, editOf(part, change), key);
const toggle = (part: Part, action: 'deactivate' | 'activate', version = part.version) =>
  call('warehouse', 'POST', `/parts/${part.id}/${action}`, { version });
const detail = async (id: number) =>
  read<PartDetailResponse>(await call('warehouse', 'GET', `/parts/${id}`));

async function post(movement: StockMovement, spkId?: number, at = clock.now()): Promise<void> {
  const ledgerOf = new DrizzleUnitOfWork(
    testPool(),
    (tx) => new StockLedger(new DrizzleStockLedgerGateway(tx), new NoLowStockAlert()),
  );
  const issuedTo = spkId === undefined ? null : { spkId, vehicleId };
  await ledgerOf.run((ledger) =>
    ledger.post({ number: 'DOC-1', userId: warehouseId, at, issuedTo }, [movement]),
  );
}
/** Posts a receipt; its draft document is marked as posted, so it blocks nothing. */
async function receive(sku: string, qty: string): Promise<void> {
  const receiptItemId = await insertReceiptLine(sku, warehouseId, { qty });
  await testPool().query(
    `UPDATE goods_receipts SET status = 'Posted', posted_by = $2, posted_at = now()
     WHERE id = (SELECT goods_receipt_id FROM goods_receipt_items WHERE id = $1)`,
    [receiptItemId, warehouseId],
  );
  await post({ type: 'GR', sku, receiptItemId, qty, unitPrice: '100' });
}
async function issue(sku: string, qty: string, at?: Date): Promise<{ spkId: number }> {
  const { spkId, stepIds } = await insertSpkWithSteps(vehicleId, warehouseId, [STEP], 'Completed');
  const to = { spkId, stepId: stepIds[0] ?? 0, vehicleId, userId: warehouseId };
  const issueItemId = await insertIssueLine(sku, to, { qty });
  await post({ type: 'GI', sku, issueItemId, qty }, spkId, at);
  return { spkId };
}

interface AuditRecord {
  action: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string | null;
  user_role: string;
}
async function auditOf(id: number): Promise<AuditRecord[]> {
  const { rows } = await testPool().query<AuditRecord>(
    `SELECT action, before, after, reason, user_role FROM audit_logs
     WHERE entity = 'part' AND entity_id = $1 ORDER BY id`,
    [id],
  );
  return rows;
}

beforeAll(async () => {
  engine = await startEngineApp(MODULES, clock);
  await insertModuleRow(codelessRow(STEP, 'Parts step'));
  warehouseId = await engine.account('warehouse', 'Warehouse_Manager');
  await engine.account('planner', 'Planner');
  await engine.account('admin', 'System_Admin');
  vehicleId = await insertVehicle();
});

afterAll(async () => {
  await engine.app.close();
});

/** Sends a write while a receipt line of the part is written but not committed, then commits it. */
async function duringReceipt(sku: string, write: () => Promise<Response>): Promise<Response> {
  const receipt = await openTransaction();
  let open = true;
  try {
    await insertReceiptLine(sku, warehouseId, {}, receipt.client);
    const answer = write();
    answer.catch(() => undefined);
    await untilBlocking(receipt.pid);
    open = false;
    await receipt.end('COMMIT');
    return await answer;
  } finally {
    if (open) await receipt.end('ROLLBACK');
  }
}

describe('AC-INV-005 REQ-INV-003 deactivate a part', () => {
  it('REQ-INV-003 NFR-01 a receipt line that is being written stops the deactivation', async () => {
    const part = await added();
    const answer = await duringReceipt(part.sku, () => toggle(part, 'deactivate'));
    const [status, sentence] = await refusal(answer);
    expect(status).toBe(409);
    expect(sentence).toMatch(/^Goods Receipt .+ is a draft\.$/);
    expect((await detail(part.id)).part.isActive).toBe(true);
  });

  it('REQ-INV-003 NFR-01 a receipt line that is being written locks the unit', async () => {
    const part = await added();
    const answer = await duringReceipt(part.sku, () => edit(part, { unit: 'L' }));
    expect(await refusal(answer)).toEqual([409, LOCKED]);
    expect((await detail(part.id)).part.unit).toBe('pcs');
  });

  it('AC-INV-005 refused with 3 in stock: the part stays active and nothing is recorded', async () => {
    const part = await added();
    await receive(part.sku, '3');
    expect(await refusal(await toggle(part, 'deactivate'))).toEqual([
      409,
      '3 pcs are still in stock.',
    ]);
    const { part: after, deactivateBlock } = await detail(part.id);
    expect(after).toMatchObject({ isActive: true, version: part.version, status: 'Low' });
    expect(after.allowedActions).toEqual(['edit']);
    expect(deactivateBlock).toBe('3 pcs are still in stock.');
    expect((await auditOf(part.id)).map((record) => record.action)).toEqual(['create']);
  });

  it('AC-INV-005 accepted at quantity 0, and activated again', async () => {
    const part = await added();
    const off = await partOf(await toggle(part, 'deactivate'));
    expect(off).toMatchObject({
      isActive: false,
      status: 'Inactive',
      version: 2,
      allowedActions: ['edit', 'activate'],
    });
    const on = await partOf(await toggle(off, 'activate'));
    expect(on).toMatchObject({
      isActive: true,
      status: 'Out of stock',
      version: 3,
      allowedActions: ['edit', 'deactivate'],
    });
    const records = await auditOf(part.id);
    expect(records.map((record) => record.action)).toEqual(['create', 'deactivate', 'activate']);
    expect(records[1]).toMatchObject({
      before: { isActive: true },
      after: { isActive: false },
      user_role: 'Warehouse_Manager',
    });
  });

  it('REQ-INV-003 each open document alone blocks it, by its number', async () => {
    const onSpk = await added();
    const { spkId } = await insertSpkWithSteps(vehicleId, warehouseId, [STEP], 'Active');
    await insertPlannedLine(onSpk.sku, spkId);
    const { rows } = await testPool().query<{ spk_number: string }>(
      'SELECT spk_number FROM spks WHERE id = $1',
      [spkId],
    );
    expect(await refusal(await toggle(onSpk, 'deactivate'))).toEqual([
      409,
      `${rows[0]?.spk_number} is open.`,
    ]);

    const onReceipt = await added();
    await insertReceiptLine(onReceipt.sku, warehouseId);
    const [status, sentence] = await refusal(await toggle(onReceipt, 'deactivate'));
    expect(status).toBe(409);
    expect(sentence).toMatch(/^Goods Receipt GR-\S+ is a draft\.$/);

    const onOpname = await added();
    const number = await insertOpnameRow(onOpname.sku, warehouseId, 'Pending_Approval');
    expect(await refusal(await toggle(onOpname, 'deactivate'))).toEqual([
      409,
      `Stock opname ${number} is not approved yet.`,
    ]);
  });

  it('REQ-INV-003 a part that is already in that state is refused before its version', async () => {
    const part = await added();
    expect(await refusal(await toggle(part, 'activate', 9))).toEqual([
      403,
      'This part is already active.',
    ]);
    const off = await partOf(await toggle(part, 'deactivate'));
    expect(await refusal(await toggle(off, 'deactivate', 9))).toEqual([
      403,
      'This part is already inactive.',
    ]);
    expect(await refusal(await toggle(off, 'activate', 1))).toEqual([409, STALE]);
  });

  it('REQ-IAM-014 DEC-93 the API accepts what allowedActions lists and refuses the rest', async () => {
    const send =
      (make: () => Promise<Part>) =>
      async (action: PartAction): Promise<number> => {
        const part = await make();
        const response = action === 'edit' ? await edit(part) : await toggle(part, action);
        return response.status;
      };
    const cases: [string, () => Promise<Part>][] = [
      ['an active part', () => added()],
      [
        'a part with stock',
        async () => {
          const part = await added();
          await receive(part.sku, '1');
          return (await detail(part.id)).part;
        },
      ],
      ['an inactive part', async () => partOf(await toggle(await added(), 'deactivate'))],
    ];
    const contract = cases.map(([label, make]): ContractCase<PartAction> => ({
      label,
      listed: async () => (await make()).allowedActions,
      send: send(make),
    }));
    expect(await findContractBreaks(PART_ACTIONS, contract, [403, 409])).toEqual([]);
  });
});

describe('REQ-INV-001 REQ-INV-002 add a part', () => {
  it('REQ-INV-002 starts without stock and cost, with the known spelling of its category', async () => {
    const sku = newSku();
    const part = await added({ sku: ` ${sku.toLowerCase()} `, category: ' oil ', unit: 'L' });
    expect(part).toMatchObject({
      sku,
      category: 'Oil',
      unit: 'L',
      quantity: '0.00',
      averageCost: '0.0000',
      reorderPoint: '5.00',
      status: 'Out of stock',
      isActive: true,
      version: 1,
      allowedActions: ['edit', 'deactivate'],
    });
    expect(await auditOf(part.id)).toEqual([
      {
        action: 'create',
        before: null,
        after: {
          sku,
          name: 'Oil filter',
          category: 'Oil',
          unit: 'L',
          brand: 'Sakura',
          reorderPoint: '5.00',
          rack: 'A-12',
          isActive: true,
        },
        reason: null,
        user_role: 'Warehouse_Manager',
      },
    ]);
  });

  it('REQ-INV-002 BR-06 takes no quantity and no cost', async () => {
    expect((await create({ quantity: '5' })).status).toBe(400);
    expect((await create({ averageCost: '100' })).status).toBe(400);
    expect((await create({ unit: 'pcs', reorderPoint: '2.5' })).status).toBe(400);
  });

  it('REQ-INV-002 DEC-176 a SKU is used once, also after a delete', async () => {
    const part = await added();
    expect(await refusal(await create({ sku: part.sku.toLowerCase() }))).toEqual([409, TAKEN]);
    await testPool().query('UPDATE parts_catalog SET deleted_at = now() WHERE id = $1', [part.id]);
    expect(await refusal(await create({ sku: part.sku }))).toEqual([409, TAKEN]);
    expect(await refusal(await call('warehouse', 'GET', `/parts/${part.id}`))).toEqual([
      404,
      'This part does not exist.',
    ]);
  });

  it('REQ-INV-002 NFR-01 two people add one SKU at the same time: one part', async () => {
    const sku = newSku();
    const results = await Promise.all([create({ sku }), create({ sku })]);
    expect(results.map((response) => response.status).sort()).toEqual([201, 409]);
    const loser = results.find((response) => response.status === 409);
    expect(loser && (await refusal(loser))).toEqual([409, TAKEN]);
    const { rows } = await testPool().query('SELECT id FROM parts_catalog WHERE sku = $1', [sku]);
    expect(rows).toHaveLength(1);
  });

  it('NFR-01 the same key gives the same answer once; with another body it is refused', async () => {
    const key = nextKey();
    const body = fields();
    const first = await call('warehouse', 'POST', '/parts', body, key);
    const again = await call('warehouse', 'POST', '/parts', body, key);
    const part = await partOf(first, 201);
    expect(await partOf(again, 201)).toEqual(part);
    expect(await auditOf(part.id)).toHaveLength(1);
    const other = await call('warehouse', 'POST', '/parts', { ...body, name: 'Other' }, key);
    expect(other.status).toBe(409);
    expect(await auditOf(part.id)).toHaveLength(1);
  });
});

describe('REQ-INV-001 REQ-INV-002 edit a part', () => {
  it('REQ-INV-002 needs a reason and records it with the fields before and after', async () => {
    const part = await added();
    expect((await edit(part, { reason: '  ' })).status).toBe(400);
    const after = await partOf(await edit(part, { rack: 'B-01', reason: 'Moved.' }));
    expect(after).toMatchObject({ rack: 'B-01', version: 2 });
    expect((await auditOf(part.id))[1]).toMatchObject({
      action: 'update',
      before: { rack: 'A-12', isActive: true },
      after: { rack: 'B-01', isActive: true },
      reason: 'Moved.',
    });
  });

  it('NFR-03 a stale version is refused; stock that moved meanwhile does not make it stale', async () => {
    const part = await added();
    await receive(part.sku, '5');
    await issue(part.sku, '2');
    expect(await partOf(await edit(part))).toMatchObject({ version: 2, quantity: '3.00' });
    expect(await refusal(await edit(part))).toEqual([409, STALE]);
    expect(await refusal(await call('warehouse', 'PATCH', '/parts/999999', editOf(part)))).toEqual([
      404,
      'This part does not exist.',
    ]);
  });

  it('REQ-INV-001 DEC-178 SKU and unit are locked once a document names the part', async () => {
    const part = await added();
    expect((await detail(part.id)).lock).toBeNull();
    const renamed = await partOf(await edit(part, { sku: newSku(), unit: 'set' }));
    expect(renamed.unit).toBe('set');
    await insertReceiptLine(renamed.sku, warehouseId);
    expect((await detail(part.id)).lock).toBe(LOCKED);
    expect(await refusal(await edit(renamed, { sku: newSku() }))).toEqual([409, LOCKED]);
    expect(await refusal(await edit(renamed, { unit: 'pcs' }))).toEqual([409, LOCKED]);
    expect(await partOf(await edit(renamed, { name: 'Filter, oil', rack: null }))).toMatchObject({
      name: 'Filter, oil',
      rack: null,
    });
  });

  it('REQ-INV-001 DEC-177 a change to a counted unit checks the reorder point again', async () => {
    const part = await added({ unit: 'L', reorderPoint: '2.5' });
    expect((await edit(part, { unit: 'pcs' })).status).toBe(400);
    expect(await partOf(await edit(part, { unit: 'pcs', reorderPoint: '3' }))).toMatchObject({
      unit: 'pcs',
      reorderPoint: '3.00',
    });
  });

  it('REQ-INV-001 two parts renamed to one SKU at the same time: one of them', async () => {
    const [one, two] = [await added(), await added()];
    const sku = newSku();
    const results = await Promise.all([edit(one, { sku }), edit(two, { sku })]);
    expect(results.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(await refusal(await edit(await added(), { sku }))).toEqual([409, TAKEN]);
  });

  it('REQ-INV-001 DEC-178 the only part of a category can correct its capitals', async () => {
    const part = await added({ category: 'ban dalam' });
    expect((await added({ category: 'BAN DALAM' })).category).toBe('ban dalam');
    await testPool().query(
      `UPDATE parts_catalog SET category = 'Other' WHERE category = 'ban dalam' AND id <> $1`,
      [part.id],
    );
    expect((await partOf(await edit(part, { category: 'Ban Dalam' }))).category).toBe('Ban Dalam');
  });

  it('REQ-INV-001 an inactive part can be edited and stays inactive', async () => {
    const off = await partOf(await toggle(await added(), 'deactivate'));
    expect(await partOf(await edit(off, { rack: 'C-09' }))).toMatchObject({
      rack: 'C-09',
      isActive: false,
      allowedActions: ['edit', 'activate'],
    });
  });
});

describe('REQ-INV-001 read the parts', () => {
  it('REQ-INV-001 the list has every part by SKU, the summary and the categories', async () => {
    const off = await partOf(await toggle(await added({ category: 'Zz last' }), 'deactivate'));
    const list = await read<PartListResponse>(await call('warehouse', 'GET', '/parts'));
    const skus = list.parts.map((part) => part.sku);
    expect(skus).toContain(off.sku);
    expect(list.parts.find((part) => part.sku === off.sku)?.status).toBe('Inactive');
    expect(list.allowedActions).toEqual(['create', 'receive', 'export']);
    expect(list.categories.slice(0, 5)).toEqual(['Filter', 'Oil', 'Brake', 'Clutch', 'Other']);
    expect(list.categories).toContain('Zz last');
    expect(list.summary.active).toBe(list.parts.filter((part) => part.isActive).length);
    expect(list.summary.outOfStock).toBe(
      list.parts.filter((part) => part.status === 'Out of stock').length,
    );
    const { rows } = await testPool().query<{ sku: string }>(
      'SELECT sku FROM parts_catalog WHERE deleted_at IS NULL ORDER BY sku',
    );
    expect(skus).toEqual(rows.map((row) => row.sku));
  });

  it('REQ-INV-001 the detail shows where the part was used, the cards are newest first', async () => {
    const part = await added();
    await receive(part.sku, '10');
    // 03:00 on the next day in WIB (NFR-14)
    const { spkId } = await issue(part.sku, '4', new Date('2026-12-13T20:00:00Z'));
    const { usedOn } = await detail(part.id);
    expect(usedOn).toEqual({
      total: 1,
      rows: [
        {
          spkId,
          spkNumber: expect.stringMatching(/^SPK-/) as string,
          vehicleId,
          licensePlate: expect.stringMatching(/^B /) as string,
          quantity: '4.00',
          date: '2026-12-14',
        },
      ],
    });
    const { pagination, cards } = await read<StockCardsResponse>(
      await call('warehouse', 'GET', `/parts/${part.id}/stock-cards`),
    );
    expect(pagination.total).toBe(2);
    expect(cards).toMatchObject([
      { type: 'GI', date: '2026-12-14', qtyOut: '4.00', balanceAfter: '6.00' },
      { type: 'GR', date: '2026-12-13', qtyIn: '10.00', documentNumber: 'DOC-1' },
    ]);
    expect((await call('warehouse', 'GET', '/parts/999999/stock-cards')).status).toBe(404);
  });

  it('REQ-IAM-013 only who has inventory.manage reads or changes parts', async () => {
    const part = await added();
    const routes: [string, string, unknown?][] = [
      ['GET', '/parts'],
      ['GET', `/parts/${part.id}`],
      ['GET', `/parts/${part.id}/stock-cards`],
      ['POST', '/parts', fields()],
      ['PATCH', `/parts/${part.id}`, editOf(part)],
      ['POST', `/parts/${part.id}/deactivate`, { version: 1 }],
      ['POST', `/parts/${part.id}/activate`, { version: 2 }],
    ];
    const statuses = async (who: string) => {
      const answers: number[] = [];
      for (const [method, path, body] of routes) {
        answers.push((await call(who, method, path, body)).status);
      }
      return answers;
    };
    expect(await statuses('planner')).toEqual([403, 403, 403, 403, 403, 403, 403]);
    // The edit raises the version to 2, so the deactivation with version 1 is stale.
    expect(await statuses('admin')).toEqual([200, 200, 200, 201, 200, 409, 403]);
  });

  it('REQ-IAM-007 NFR-02 the audit log names a part by its SKU in the area Inventory', async () => {
    const sku = await insertPart(newSku());
    const { rows } = await testPool().query<{ id: string }>(
      'SELECT id FROM parts_catalog WHERE sku = $1',
      [sku],
    );
    const { part } = await detail(Number(rows[0]?.id));
    await partOf(await edit(part, { category: 'Filter' }));
    const day = (shift: number) => wibCalendarDay(new Date(Date.now() + shift * 86_400_000));
    const log = async (area: string) =>
      read<{ items: { record: string; action: string }[] }>(
        await call(
          'admin',
          'GET',
          `/audit-logs?area=${area}&from=${day(-30)}&to=${day(30)}&pageSize=100`,
        ),
      );
    const named = { record: sku, action: 'update' };
    expect((await log('Inventory')).items).toContainEqual(expect.objectContaining(named));
    expect((await log('Settings')).items).not.toContainEqual(expect.objectContaining(named));
  });
});
