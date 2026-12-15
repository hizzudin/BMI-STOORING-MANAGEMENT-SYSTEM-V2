import type { GoodsReceipt, Part, PartUnit } from '@bmi/shared';
import type { NodePgClient } from 'drizzle-orm/node-postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LowStockAlert } from '../../../src/core/inventory/low-stock.js';
import { StockLedger } from '../../../src/core/inventory/stock-ledger.js';
import { seedPart } from '../../../src/infra/db/seed-part.js';
import { DrizzleLowStockGateway } from '../../../src/infra/db/low-stock-gateways.js';
import { DrizzleNotificationGateway } from '../../../src/infra/db/notification-gateways.js';
import { DrizzleStockLedgerGateway } from '../../../src/infra/db/stock-ledger-gateway.js';
import { DrizzleSystemModeGateway } from '../../../src/infra/db/system-mode-gateways.js';
import { DrizzleUnitOfWork } from '../../../src/infra/db/unit-of-work.js';
import type { StockDocument, StockMovement } from '../../../src/ports/stock-ledger.js';
import { testPool } from '../harness/database.js';
import { openTransaction, untilBlocked } from '../harness/locks.js';
import {
  codelessRow,
  insertModuleRow,
  insertSpkWithSteps,
  insertVehicle,
} from '../harness/modules.js';
import { insertOpnameRow, insertPart } from '../harness/parts.js';
import {
  insertIssueDocument,
  insertIssueLine,
  insertReceiptLine,
  type IssuedTo,
} from '../harness/stock-lines.js';
import { refusal, startReceipts, tag, type Receipts } from './receipt-harness.js';

// TASK-305 (specs/design.md 5.42, REQ-INV-009, DEC-181, DEC-182): the Low Stock alert through the real
// routes and the stock ledger. The alert tests of part writes and Go live are added by their tasks.

const STEP = 'Low_Stock_Step';

let app: Receipts;
let issuedTo: IssuedTo;

const setMode = async (mode: 'Live' | 'Setup') => {
  await testPool().query(
    `INSERT INTO app_settings (setting_key, setting_value) VALUES ('system_mode', $1::jsonb)
     ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value`,
    [JSON.stringify(mode)],
  );
};

/** A fresh database has no system_mode row at all (TASK-305 review I-1). */
const clearMode = async () => {
  await testPool().query(
    `DELETE FROM app_settings WHERE setting_key IN ('system_mode', 'went_live_at')`,
  );
};

/** The ledger with the real alert, in one transaction of its own (TASK-305). */
const postLedger = (document: StockDocument, movements: readonly StockMovement[]) =>
  new DrizzleUnitOfWork(testPool(), (tx) => ({
    ledger: new StockLedger(
      new DrizzleStockLedgerGateway(tx),
      new LowStockAlert({
        notifications: new DrizzleNotificationGateway(tx),
        systemMode: new DrizzleSystemModeGateway(tx),
        lowStock: new DrizzleLowStockGateway(tx),
      }),
    ),
  })).run(({ ledger }) => ledger.post(document, movements));

const docOf = (number: string, sold = false): StockDocument => ({
  number,
  userId: app.warehouseId,
  at: app.clock.now(),
  issuedTo: sold ? { spkId: issuedTo.spkId, vehicleId: issuedTo.vehicleId } : null,
});

const newPart = async (reorderPoint: string, unit: PartUnit = 'pcs'): Promise<string> => {
  const sku = tag('LS').toUpperCase();
  await insertPart(sku, `Part ${sku}`, unit, reorderPoint);
  return sku;
};

const resetLimits = async (): Promise<void> => {
  await testPool().query(`UPDATE parts_catalog SET reorder_point = '0'`);
};

const goLive = (key = tag('golive')) =>
  app.call(
    'admin',
    'POST',
    '/system-mode/go-live',
    {
      reason: 'Ready for go live',
      confirmation: 'GO LIVE',
    },
    key,
  );

const backToSetup = () =>
  app.call('admin', 'POST', '/system-mode/back-to-setup', {
    reason: 'Check the setup again',
    confirmation: 'BACK TO SETUP',
  });

const goLiveAuditId = async (): Promise<number> => {
  const { rows } = await testPool().query<{ id: number }>(
    `SELECT id::int AS id FROM audit_logs WHERE entity = 'system_mode' AND action = 'go_live'
     ORDER BY id DESC LIMIT 1`,
  );
  return Number(rows[0]?.id);
};

/** Stock through a Goods Receipt (which raises stock, so it raises no alert). */
const receive = async (sku: string, qty: string, unitPrice = '100'): Promise<void> => {
  const receiptItemId = await insertReceiptLine(sku, app.warehouseId, { qty, unitPrice });
  await postLedger(docOf(tag('GR')), [{ type: 'GR', sku, receiptItemId, qty, unitPrice }]);
};

const cardIds = async (sku: string, type: string): Promise<number[]> => {
  const { rows } = await testPool().query<{ id: number }>(
    `SELECT id::int AS id FROM stock_cards WHERE sku = $1 AND transaction_type = $2 ORDER BY id`,
    [sku, type],
  );
  return rows.map(({ id }) => id);
};
const partIdOf = async (sku: string): Promise<number> => (await app.stockOf(sku)).id;

beforeAll(async () => {
  app = await startReceipts('2026-12-15 10:00');
  await insertModuleRow(codelessRow(STEP, 'Low stock step'));
  const vehicleId = await insertVehicle();
  const spk = await insertSpkWithSteps(vehicleId, app.warehouseId, [STEP]);
  issuedTo = { spkId: spk.spkId, stepId: spk.stepIds[0] ?? 0, vehicleId, userId: app.warehouseId };
});
afterAll(async () => {
  await app.engine.app.close();
});
beforeEach(async () => {
  await app.clearNotifications();
});

const correct = (
  receipt: GoodsReceipt,
  quantity: string,
  change: Record<string, unknown> = {},
  key = tag('corr'),
) =>
  app.call(
    'warehouse',
    'POST',
    `/goods-receipts/${receipt.id}/corrections`,
    {
      lineId: receipt.lines[0]?.id,
      quantity,
      unitPrice: receipt.lines[0]?.unitPrice,
      reason: 'One filter was broken',
      invoiceFileId: null,
      version: receipt.version,
      ...change,
    },
    key,
  );

const corrected = async (
  receipt: GoodsReceipt,
  quantity: string,
  change: Record<string, unknown> = {},
  key?: string,
): Promise<GoodsReceipt> => {
  await app.saved(await correct(receipt, quantity, change, key), 201);
  return app.detail(receipt.id);
};

const createPart = async (
  overrides: Record<string, unknown> = {},
  who = 'warehouse',
): Promise<Part> => {
  const sku = tag('LSAPI').toUpperCase();
  const body = {
    sku,
    name: `API ${sku}`,
    category: 'Other',
    unit: 'pcs',
    brand: null,
    rack: null,
    reorderPoint: '0',
    ...overrides,
  };
  const answer = await app.read<{ part: Part }>(await app.call(who, 'POST', '/parts', body), 201);
  return answer.part;
};

const editPart = (part: Part, change: Record<string, unknown>, who = 'warehouse') =>
  app.call(who, 'PATCH', `/parts/${part.id}`, {
    sku: part.sku,
    name: part.name,
    category: part.category ?? 'Other',
    unit: part.unit,
    brand: part.brand,
    rack: part.rack,
    reorderPoint: part.reorderPoint,
    version: part.version,
    reason: 'Set the limit',
    ...change,
  });

const activatePart = (part: Part, who = 'warehouse') =>
  app.call(who, 'POST', `/parts/${part.id}/activate`, { version: part.version });

const deactivatePart = (part: Part, who = 'warehouse') =>
  app.call(who, 'POST', `/parts/${part.id}/deactivate`, { version: part.version });

describe('REQ-INV-009 a part write raises the alert', () => {
  it('REQ-INV-009 a new part with a reorder point at 0 sends no notice', async () => {
    const part = await createPart({ reorderPoint: '5' });
    expect(part.reorderPoint).toBe('5.00');
    expect(await app.allNotifications()).toEqual([]);
  });

  it('REQ-INV-009 raising the reorder point to a value at or above the stock sends one notice with the part key', async () => {
    const part = await createPart({ reorderPoint: '2', name: 'Brake pad alert' });
    expect(await app.allNotifications()).toEqual([]);
    const response = await editPart(part, { reorderPoint: '5' });
    const raised = await app.read<{ part: Part }>(response, 200).then(({ part: one }) => one);
    expect(raised.version).toBe(part.version + 1);
    const notices = await app.notificationsOf(app.warehouseId);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({
      kind: 'Alert',
      title: 'Low stock: Brake pad alert',
      body: `SKU: ${part.sku} · Quantity: 0 pcs · Reorder point: 5 pcs`,
      linkRecord: `/inventory/${part.id}`,
      dedupeKey: `low-stock:part:${part.id}:${raised.version}`,
    });
    expect(await app.notificationsOf(app.secondId)).toHaveLength(1);
    expect((await app.allNotifications()).map(({ userId }) => userId)).not.toContain(app.adminId);
    expect((await app.allNotifications()).map(({ userId }) => userId)).not.toContain(app.plannerId);
  });

  it('REQ-INV-009 lowering or keeping the reorder point, or editing another field, sends no notice', async () => {
    const part = await createPart({ reorderPoint: '2' });
    await app.read(await editPart(part, { rack: 'B-01' }), 200);
    const again = await app.read<{ part: Part }>(
      await editPart(
        (
          await app.read<{ part: Part }>(
            await app.call('warehouse', 'GET', `/parts/${part.id}`),
            200,
          )
        ).part,
        { reorderPoint: '2' },
      ),
      200,
    );
    expect(await app.allNotifications()).toEqual([]);
    await app.read(
      await editPart(again.part, { reorderPoint: '1', version: again.part.version }),
      200,
    );
    expect(await app.allNotifications()).toEqual([]);
  });

  it('REQ-INV-009 activating an inactive part at 0 with a reorder point sends one notice; deactivation sends none', async () => {
    const part = await createPart({ reorderPoint: '2' });
    const inactive = await app.read<{ part: Part }>(await deactivatePart(part), 200);
    expect(await app.allNotifications()).toEqual([]);
    await app.read(await activatePart(inactive.part), 200);
    const notices = await app.notificationsOf(app.warehouseId);
    expect(notices).toHaveLength(1);
    expect(notices[0]?.dedupeKey).toBe(`low-stock:part:${part.id}:${inactive.part.version + 1}`);
    expect(notices[0]?.body).toBe(`SKU: ${part.sku} · Quantity: 0 pcs · Reorder point: 2 pcs`);
  });

  it('REQ-INV-009 raising the reorder point in Setup sends no notice', async () => {
    const part = await createPart({ reorderPoint: '2' });
    await setMode('Setup');
    try {
      await app.read(await editPart(part, { reorderPoint: '5' }, 'admin'), 200);
      expect(await app.allNotifications()).toEqual([]);
    } finally {
      await setMode('Live');
    }
  });

  it('REQ-INV-009 the recipients are the active Warehouse Managers; a System Admin-only account gets none (one role per account, BR-14)', async () => {
    const part = await createPart({ reorderPoint: '2' });
    await app.read(await editPart(part, { reorderPoint: '5' }), 200);
    expect(await app.notificationsOf(app.warehouseId)).toHaveLength(1);
    expect(await app.notificationsOf(app.secondId)).toHaveLength(1);
    expect(await app.notificationsOf(app.adminId)).toEqual([]);
    expect(await app.notificationsOf(app.plannerId)).toEqual([]);
  });
});

describe('REQ-INV-009 a Go live raises the alert', () => {
  it('REQ-INV-009 a Go live sends one notice per active low part to each active Warehouse Manager', async () => {
    await resetLimits();
    const lowZero = await createPart({ reorderPoint: '5' });
    const lowExact = await createPart({ reorderPoint: '5' });
    await receive(lowExact.sku, '5');
    const above = await createPart({ reorderPoint: '5' });
    await receive(above.sku, '6');
    const none = await createPart({ reorderPoint: '0' });
    const inactive = await createPart({ reorderPoint: '5' });
    await app.read(await deactivatePart(inactive), 200);
    const deleted = await createPart({ reorderPoint: '5' });
    await testPool().query('UPDATE parts_catalog SET deleted_at = now() WHERE id = $1', [
      deleted.id,
    ]);
    await setMode('Setup');
    expect(await app.allNotifications()).toEqual([]);
    expect((await goLive()).status).toBe(200);
    const auditId = await goLiveAuditId();
    const notices = await app.allNotifications();
    expect(notices).toHaveLength(4);
    expect(new Set(notices.map(({ userId }) => userId))).toEqual(
      new Set([app.warehouseId, app.secondId]),
    );
    expect(notices.map(({ dedupeKey }) => dedupeKey).sort()).toEqual(
      [
        `low-stock:go-live:${auditId}:${lowZero.sku}`,
        `low-stock:go-live:${auditId}:${lowZero.sku}`,
        `low-stock:go-live:${auditId}:${lowExact.sku}`,
        `low-stock:go-live:${auditId}:${lowExact.sku}`,
      ].sort(),
    );
    for (const notice of notices) {
      expect(notice.linkRecord).toMatch(/^\/inventory\/\d+$/);
      expect(notice.body).toMatch(
        /^SKU: .+ · Quantity: 0 pcs · Reorder point: 5 pcs$|^SKU: .+ · Quantity: 5 pcs · Reorder point: 5 pcs$/,
      );
      expect(await app.deliveriesOf(notice.id)).toEqual([{ channel: 'InApp', status: 'Sent' }]);
    }
    expect(notices.map(({ linkRecord }) => linkRecord)).not.toContain(`/inventory/${above.id}`);
    expect(notices.map(({ linkRecord }) => linkRecord)).not.toContain(`/inventory/${none.id}`);
  });

  it('REQ-INV-009 a Go live retried with the same Idempotency-Key adds no notice', async () => {
    await resetLimits();
    await createPart({ reorderPoint: '5' });
    await setMode('Setup');
    const key = tag('golive');
    expect((await goLive(key)).status).toBe(200);
    const auditId = await goLiveAuditId();
    expect(await app.allNotifications()).toHaveLength(2);
    expect((await goLive(key)).status).toBe(200);
    expect(await app.allNotifications()).toHaveLength(2);
    expect(await goLiveAuditId()).toBe(auditId);
  });

  it('REQ-INV-009 a Go live with no system_mode row creates it as Setup first and still sweeps', async () => {
    await resetLimits();
    await createPart({ reorderPoint: '5' });
    await testPool().query(`DELETE FROM app_settings WHERE setting_key = 'system_mode'`);
    expect((await goLive()).status).toBe(200);
    expect(await app.allNotifications()).toHaveLength(2);
    expect(await app.notificationsOf(app.adminId)).toEqual([]);
  });
});

describe('REQ-INV-009 the alert and Go live share the system_mode row', () => {
  it('REQ-INV-009 the alert waits for the Go live exclusive lock', async () => {
    const sku = await newPart('5');
    const part = {
      id: await partIdOf(sku),
      sku,
      name: `Part ${sku}`,
      unit: 'pcs' as const,
      quantity: '0.00',
      reorderPoint: '5.00',
      isActive: true,
    };
    const hold = await openTransaction();
    const moving = await openTransaction();
    await new DrizzleSystemModeGateway(hold.tx).read({ lock: 'update' });
    let settled = false;
    const work = new LowStockAlert({
      notifications: new DrizzleNotificationGateway(moving.tx),
      systemMode: new DrizzleSystemModeGateway(moving.tx),
      lowStock: new DrizzleLowStockGateway(moving.tx),
    })
      .movements([{ cardId: 424242, before: '6.00', part }])
      .then(() => {
        settled = true;
      });
    await untilBlocked(moving.pid);
    expect(settled).toBe(false);
    await hold.end('COMMIT');
    await work;
    await moving.end('COMMIT');
    expect(await app.notificationsOf(app.warehouseId)).toHaveLength(1);
  });

  it('REQ-INV-009 Go live waits for the shared mode lock of an alert', async () => {
    const hold = await openTransaction();
    const waiting = await openTransaction();
    await new DrizzleSystemModeGateway(hold.tx).read({ lock: 'share' });
    let settled = false;
    const work = new DrizzleSystemModeGateway(waiting.tx).read({ lock: 'update' }).then(() => {
      settled = true;
    });
    await untilBlocked(waiting.pid);
    expect(settled).toBe(false);
    await hold.end('COMMIT');
    await work;
    await waiting.end('COMMIT');
  });

  it('REQ-INV-009 a Go live in a new database holds the row so the alert waits and then sends', async () => {
    const sku = await newPart('5');
    const part = {
      id: await partIdOf(sku),
      sku,
      name: `Part ${sku}`,
      unit: 'pcs' as const,
      quantity: '0.00',
      reorderPoint: '5.00',
      isActive: true,
    };
    await clearMode();
    const go = await openTransaction();
    const alertTx = await openTransaction();
    await new DrizzleSystemModeGateway(go.tx).read({ lock: 'update' });
    await new DrizzleSystemModeGateway(go.tx).write('Live', new Date());
    let settled = false;
    const work = new LowStockAlert({
      notifications: new DrizzleNotificationGateway(alertTx.tx),
      systemMode: new DrizzleSystemModeGateway(alertTx.tx),
      lowStock: new DrizzleLowStockGateway(alertTx.tx),
    })
      .movements([{ cardId: 424243, before: '6.00', part }])
      .then(() => {
        settled = true;
      });
    await untilBlocked(alertTx.pid);
    expect(settled).toBe(false);
    await go.end('COMMIT');
    await work;
    await alertTx.end('COMMIT');
    const notices = await app.notificationsOf(app.warehouseId);
    expect(notices).toHaveLength(1);
    expect(notices[0]?.dedupeKey).toBe('low-stock:card:424243');
  });

  it('REQ-INV-009 a movement in a new database holds the row so Go live waits and then sweeps it', async () => {
    await resetLimits();
    const sku = await newPart('5');
    await receive(sku, '6');
    const issue = await insertIssueDocument([sku], issuedTo, ['2']);
    await clearMode();
    const move = await openTransaction();
    const go = await openTransaction();
    const ledger = new StockLedger(
      new DrizzleStockLedgerGateway(move.tx),
      new LowStockAlert({
        notifications: new DrizzleNotificationGateway(move.tx),
        systemMode: new DrizzleSystemModeGateway(move.tx),
        lowStock: new DrizzleLowStockGateway(move.tx),
      }),
    );
    await ledger.post(docOf(issue.number, true), [
      { type: 'GI', sku, issueItemId: issue.itemIds[0] ?? 0, qty: '2' },
    ]);
    let settled = false;
    const work = (async () => {
      const mode = new DrizzleSystemModeGateway(go.tx);
      await mode.read({ lock: 'update' });
      await mode.write('Live');
      await new LowStockAlert({
        notifications: new DrizzleNotificationGateway(go.tx),
        systemMode: mode,
        lowStock: new DrizzleLowStockGateway(go.tx),
      }).goLive(777);
    })().then(() => {
      settled = true;
    });
    await untilBlocked(go.pid);
    expect(settled).toBe(false);
    await move.end('COMMIT');
    await work;
    await go.end('COMMIT');
    const notices = await app.notificationsOf(app.warehouseId);
    expect(notices).toHaveLength(1);
    expect(notices[0]?.dedupeKey).toBe(`low-stock:go-live:777:${sku}`);
  });
});

describe('REQ-INV-009 a movement raises the alert through the real routes', () => {
  it('REQ-INV-009 a GR correction that brings a part to its limit alerts each active Warehouse Manager once', async () => {
    const sku = await app.part({ reorderPoint: '2', name: 'Oil filter alert' });
    const receipt = await app.posted([{ sku, quantity: '3', unitPrice: '100' }]);
    expect(await app.allNotifications()).toEqual([]);
    await corrected(receipt, '2');
    const [card] = await cardIds(sku, 'GRC');
    const notices = await app.notificationsOf(app.warehouseId);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({
      kind: 'Alert',
      title: 'Low stock: Oil filter alert',
      body: `SKU: ${sku} · Quantity: 2 pcs · Reorder point: 2 pcs`,
      linkRecord: `/inventory/${await partIdOf(sku)}`,
      dedupeKey: `low-stock:card:${card}`,
    });
    expect(await app.notificationsOf(app.secondId)).toHaveLength(1);
    const all = await app.allNotifications();
    expect(new Set(all.map(({ userId }) => userId))).toEqual(
      new Set([app.warehouseId, app.secondId]),
    );
    const [notice] = notices;
    expect(notice && (await app.deliveriesOf(notice.id))).toEqual([
      { channel: 'InApp', status: 'Sent' },
    ]);
  });

  it('REQ-INV-009 the same correction with the same Idempotency-Key adds no notice', async () => {
    const sku = await app.part({ reorderPoint: '2' });
    const receipt = await app.posted([{ sku, quantity: '3' }]);
    const key = tag('same');
    await app.saved(await correct(receipt, '2', {}, key), 201);
    const before = await app.allNotifications();
    expect(before).toHaveLength(2);
    await app.saved(await correct(receipt, '2', {}, key), 201);
    expect(await app.allNotifications()).toHaveLength(before.length);
  });

  it('REQ-INV-009 a refused correction leaves no notice', async () => {
    const sku = await app.part({ reorderPoint: '2' });
    const receipt = await app.posted([{ sku, quantity: '3' }]);
    const sheet = await insertOpnameRow(sku, app.warehouseId, 'Pending_Approval');
    const [status, sentence] = await refusal(await correct(receipt, '2'));
    expect(status).toBe(409);
    expect(sentence).toContain(sheet);
    expect(await app.allNotifications()).toEqual([]);
  });

  it('REQ-INV-009 a second fall sends a second notice with its own card key', async () => {
    const sku = await app.part({ reorderPoint: '2' });
    const receipt = await app.posted([{ sku, quantity: '3' }]);
    const first = await corrected(receipt, '2');
    await corrected(first, '1');
    const notices = await app.notificationsOf(app.warehouseId);
    expect(notices).toHaveLength(2);
    expect(notices.map(({ dedupeKey }) => dedupeKey)).toEqual(
      (await cardIds(sku, 'GRC')).map((id) => `low-stock:card:${id}`),
    );
  });

  it('REQ-INV-009 a price-only correction and a Goods Receipt that raises the stock send none', async () => {
    const sku = await app.part({ reorderPoint: '5' });
    const receipt = await app.posted([{ sku, quantity: '2', unitPrice: '100' }]);
    expect(await app.allNotifications()).toEqual([]);
    await app.saved(await correct(receipt, '2', { unitPrice: '120' }), 201);
    expect(await app.allNotifications()).toEqual([]);
    await app.posted([{ sku, quantity: '3' }]);
    expect(await app.allNotifications()).toEqual([]);
  });
});

describe('REQ-INV-009 a movement raises the alert through the stock ledger', () => {
  it('REQ-INV-009 a Goods Issue document with five parts at their limit sends five notices', async () => {
    const skus: string[] = [];
    for (let one = 0; one < 5; one += 1) {
      const sku = await newPart('5');
      await receive(sku, '6');
      skus.push(sku);
    }
    const issue = await insertIssueDocument(skus, issuedTo, ['1', '1', '1', '1', '1']);
    await postLedger(docOf(issue.number, true), [
      { type: 'GI', sku: skus[0] ?? '', issueItemId: issue.itemIds[0] ?? 0, qty: '1' },
      { type: 'GI', sku: skus[1] ?? '', issueItemId: issue.itemIds[1] ?? 0, qty: '1' },
      { type: 'GI', sku: skus[2] ?? '', issueItemId: issue.itemIds[2] ?? 0, qty: '1' },
      { type: 'GI', sku: skus[3] ?? '', issueItemId: issue.itemIds[3] ?? 0, qty: '1' },
      { type: 'GI', sku: skus[4] ?? '', issueItemId: issue.itemIds[4] ?? 0, qty: '1' },
    ]);
    expect(await app.notificationsOf(app.warehouseId)).toHaveLength(5);
    expect(await app.allNotifications()).toHaveLength(10);
  });

  it('REQ-INV-009 two reducing lines of one SKU in one document send two notices keyed by their cards', async () => {
    const sku = await newPart('3');
    await receive(sku, '4');
    const issue = await insertIssueDocument([sku, sku], issuedTo, ['1', '1']);
    await postLedger(docOf(issue.number, true), [
      { type: 'GI', sku, issueItemId: issue.itemIds[0] ?? 0, qty: '1' },
      { type: 'GI', sku, issueItemId: issue.itemIds[1] ?? 0, qty: '1' },
    ]);
    const notices = await app.notificationsOf(app.warehouseId);
    expect(notices).toHaveLength(2);
    expect(notices.map(({ dedupeKey }) => dedupeKey)).toEqual(
      (await cardIds(sku, 'GI')).map((id) => `low-stock:card:${id}`),
    );
  });

  it('REQ-INV-009 a negative stock opname variance sends one notice', async () => {
    const sku = await newPart('5');
    await receive(sku, '5');
    const number = await insertOpnameRow(sku, app.warehouseId, 'Approved');
    await postLedger(docOf(number), [{ type: 'SA', sku, variance: '-1' }]);
    expect(await app.notificationsOf(app.warehouseId)).toHaveLength(1);
  });

  it('REQ-INV-009 an issue reversal (GIR) raises the stock and sends no notice', async () => {
    const sku = await newPart('5');
    await receive(sku, '10');
    const issueItemId = await insertIssueLine(sku, issuedTo, { qty: '8' });
    await postLedger(docOf(tag('GI'), true), [{ type: 'GI', sku, issueItemId, qty: '8' }]);
    expect(await app.notificationsOf(app.warehouseId)).toHaveLength(1);
    await postLedger(docOf(tag('GI'), true), [{ type: 'GIR', sku, issueItemId, qty: '8' }]);
    expect(await app.notificationsOf(app.warehouseId)).toHaveLength(1);
  });

  it('REQ-INV-009 an OB in Setup and a reducing movement in Setup send no notice', async () => {
    const obSku = await newPart('5');
    await receive(obSku, '5');
    const moveSku = await newPart('5');
    await receive(moveSku, '5');
    const issue = await insertIssueDocument([moveSku], issuedTo, ['2']);
    const obNumber = await insertOpnameRow(obSku, app.warehouseId, 'Approved', { kind: 'Opening' });
    await setMode('Setup');
    try {
      await postLedger(docOf(obNumber), [
        { type: 'OB', sku: obSku, countedQty: '1', unitCost: '100' },
      ]);
      await postLedger(docOf(issue.number, true), [
        { type: 'GI', sku: moveSku, issueItemId: issue.itemIds[0] ?? 0, qty: '2' },
      ]);
      expect(await app.allNotifications()).toEqual([]);
    } finally {
      await setMode('Live');
    }
  });

  it('REQ-INV-009 the seed helper leaves no notice when its issue makes a part low', async () => {
    const sku = tag('SEEDP').toUpperCase();
    const client = await testPool().connect();
    try {
      await client.query('BEGIN');
      await seedPart(client as unknown as NodePgClient, {
        sku,
        name: 'Seed part',
        category: 'Other',
        unit: 'pcs',
        brand: null,
        reorderPoint: '2',
        rack: null,
        receipt: {
          number: tag('GR'),
          vendorId: app.supplierId,
          userId: app.warehouseId,
          qty: '2',
          unitPrice: '100',
        },
        issue: {
          number: tag('GI'),
          spkId: issuedTo.spkId,
          stepId: issuedTo.stepId,
          vehicleId: issuedTo.vehicleId,
          qty: '1',
        },
      });
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    expect((await app.stockOf(sku)).qty).toBe('1.00');
    expect(await app.allNotifications()).toEqual([]);
  });
});

// Last in the file: back to Setup revokes every role's sessions except the System Admin's.
describe('REQ-INV-009 back to Setup and another Go live', () => {
  it('REQ-INV-009 a back-to-setup sends no notice and a second Go live sends again for the parts still low', async () => {
    await resetLimits();
    const low = await createPart({ reorderPoint: '5' });
    await setMode('Setup');
    expect((await goLive()).status).toBe(200);
    const firstAudit = await goLiveAuditId();
    expect(await app.allNotifications()).toHaveLength(2);
    expect((await backToSetup()).status).toBe(200);
    expect(await app.allNotifications()).toHaveLength(2);
    expect((await goLive()).status).toBe(200);
    const secondAudit = await goLiveAuditId();
    expect(secondAudit).not.toBe(firstAudit);
    const notices = await app.notificationsOf(app.warehouseId);
    expect(notices).toHaveLength(2);
    expect(notices.map(({ dedupeKey }) => dedupeKey)).toContain(
      `low-stock:go-live:${firstAudit}:${low.sku}`,
    );
    expect(notices.map(({ dedupeKey }) => dedupeKey)).toContain(
      `low-stock:go-live:${secondAudit}:${low.sku}`,
    );
  });
});
