import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type {
  GoodsReceipt,
  GoodsReceiptSaved,
  PartUnit,
  StockCardsResponse,
  VendorKind,
} from '@bmi/shared';
import { expect } from 'vitest';
import { MODULES } from '../../../src/app.modules.js';
import { testPool } from '../harness/database.js';
import { FakeClock } from '../harness/fake-clock.js';
import { startEngineApp, type EngineApp } from '../harness/modules.js';

// TASK-303 (specs/design.md 5.40): what the three suites of Goods Receipt and GR correction share.

const SEED_FORMATS = /INSERT INTO app_settings[\s\S]*?;/.exec(
  readFileSync(join(import.meta.dirname, '../../../migrations/0009_spks.sql'), 'utf8'),
)?.[0];

export const STALE = 'Someone else saved this record first. Reload it and try again.';
export const GONE = 'This Goods Receipt does not exist.';

/** The status and the sentence of a refusal. */
export async function refusal(response: Response): Promise<[number, string]> {
  return [response.status, ((await response.json()) as { message: string }).message];
}

export interface LineInput {
  sku: string;
  quantity?: string | null;
  unitPrice?: string | null;
  expiryDate?: string | null;
  rack?: string | null;
}
export const lineOf = (line: LineInput) => ({
  quantity: '10',
  unitPrice: '80000',
  expiryDate: null,
  rack: null,
  ...line,
});

export interface AuditRecord {
  action: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string | null;
}

let sequence = 0;
export const tag = (prefix: string) => `${prefix}-${process.pid}-${(sequence += 1)}`;

/** The API with the accounts `warehouse`, `second` (also a Warehouse Manager), `admin` and `planner`. */
export async function startReceipts(now = '2026-12-13 10:00') {
  if (!SEED_FORMATS) throw new Error('migration 0009 has no INSERT of numbering_formats');
  const clock = FakeClock.atWib(now);
  const engine: EngineApp = await startEngineApp(MODULES, clock);
  await testPool().query(SEED_FORMATS);
  const warehouseId = await engine.account('warehouse', 'Warehouse_Manager');
  const secondId = await engine.account('second', 'Warehouse_Manager');
  const adminId = await engine.account('admin', 'System_Admin');
  const plannerId = await engine.account('planner', 'Planner');

  const call = (
    who: string,
    method: string,
    path: string,
    body?: unknown,
    key = tag('receipt'),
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
  const read = async <T>(response: Response, status = 200): Promise<T> => {
    const body = (await response.json()) as T & { message?: string };
    expect(`${response.status} ${body.message ?? ''}`.trim()).toBe(String(status));
    return body;
  };

  const vendor = async (kind: VendorKind = 'Supplier', isActive = true): Promise<number> => {
    const name = tag('V').slice(0, 20);
    const { rows } = await testPool().query<{ id: string }>(
      `INSERT INTO vendors (code, name, vendor_type, is_active) VALUES ($1, $1, $2, $3) RETURNING id`,
      [name, kind, isActive],
    );
    return Number(rows[0]?.id);
  };
  const supplierId = await vendor();

  const part = async (
    options: {
      unit?: PartUnit;
      rack?: string | null;
      isActive?: boolean;
      reorderPoint?: string;
      name?: string;
    } = {},
  ): Promise<string> => {
    const sku = tag('GRP').toUpperCase();
    await testPool().query(
      `INSERT INTO parts_catalog (sku, part_name, unit, rack_location, is_active, reorder_point)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        sku,
        options.name ?? sku,
        options.unit ?? 'pcs',
        options.rack ?? null,
        options.isActive ?? true,
        options.reorderPoint ?? '0',
      ],
    );
    return sku;
  };

  /** A complete receipt; a change overrides a field. */
  const bodyOf = (lines: LineInput[], change: Record<string, unknown> = {}) => ({
    receivedDate: '2026-12-13',
    vendorId: supplierId,
    poNumber: null,
    invoiceNumber: 'INV-1',
    lines: lines.map(lineOf),
    ...change,
  });
  const saved = async (response: Response, status = 200): Promise<GoodsReceiptSaved> =>
    (await read<{ receipt: GoodsReceiptSaved }>(response, status)).receipt;
  const draft = async (lines: LineInput[], change: Record<string, unknown> = {}) =>
    saved(await call('warehouse', 'POST', '/goods-receipts', bodyOf(lines, change)), 201);
  const detail = async (id: number): Promise<GoodsReceipt> =>
    (await read<{ receipt: GoodsReceipt }>(await call('warehouse', 'GET', `/goods-receipts/${id}`)))
      .receipt;
  const post = (
    { id, version }: { id: number; version: number },
    lines: LineInput[],
    change: Record<string, unknown> = {},
    who = 'warehouse',
    key?: string,
  ) => call(who, 'POST', `/goods-receipts/${id}/post`, { ...bodyOf(lines, change), version }, key);
  /** A receipt of these lines, posted now. */
  const posted = async (lines: LineInput[], change: Record<string, unknown> = {}) => {
    const { id } = await saved(await post(await draft(lines, change), lines, change));
    return detail(id);
  };

  /** The notices of one user, oldest first (TASK-305). */
  const notificationsOf = async (userId: number) => {
    const { rows } = await testPool().query<{
      id: number;
      kind: string;
      title: string;
      body: string | null;
      linkRecord: string | null;
      dedupeKey: string | null;
    }>(
      `SELECT id::int AS id, kind, title, body, link_record AS "linkRecord",
              dedupe_key AS "dedupeKey"
       FROM notifications WHERE user_id = $1 ORDER BY id`,
      [userId],
    );
    return rows;
  };
  /** Every notice, with its user, oldest first (TASK-305). */
  const allNotifications = async () => {
    const { rows } = await testPool().query<{
      id: number;
      userId: number;
      title: string;
      body: string | null;
      linkRecord: string | null;
      dedupeKey: string | null;
    }>(
      `SELECT id::int AS id, user_id::int AS "userId", title, body, link_record AS "linkRecord",
              dedupe_key AS "dedupeKey"
       FROM notifications ORDER BY id`,
    );
    return rows;
  };
  const deliveriesOf = async (notificationId: number) => {
    const { rows } = await testPool().query<{ channel: string; status: string }>(
      `SELECT channel, status FROM notification_deliveries
       WHERE notification_id = $1 ORDER BY channel`,
      [notificationId],
    );
    return rows;
  };
  const clearNotifications = async () => {
    await testPool().query('DELETE FROM notification_deliveries');
    await testPool().query('DELETE FROM notifications');
  };

  const stockOf = async (sku: string) => {
    const { rows } = await testPool().query<{
      id: number;
      qty: string;
      average: string;
      rack: string | null;
      version: number;
    }>(
      `SELECT id::int AS id, stock_qty AS qty, average_cost AS average, rack_location AS rack, version
       FROM parts_catalog WHERE sku = $1`,
      [sku],
    );
    if (!rows[0]) throw new Error(`No part ${sku}`);
    return rows[0];
  };
  const cardsOf = async (sku: string) =>
    (
      await read<StockCardsResponse>(
        await call('warehouse', 'GET', `/parts/${(await stockOf(sku)).id}/stock-cards`),
      )
    ).cards;
  const auditOf = async (entity: string, id: number): Promise<AuditRecord[]> => {
    const { rows } = await testPool().query<AuditRecord>(
      `SELECT action, before, after, reason FROM audit_logs WHERE entity = $1 AND entity_id = $2 ORDER BY id`,
      [entity, id],
    );
    return rows;
  };

  return {
    clock,
    engine,
    warehouseId,
    secondId,
    adminId,
    plannerId,
    supplierId,
    call,
    read,
    vendor,
    part,
    bodyOf,
    saved,
    draft,
    detail,
    post,
    posted,
    notificationsOf,
    allNotifications,
    deliveriesOf,
    clearNotifications,
    stockOf,
    cardsOf,
    auditOf,
  };
}
export type Receipts = Awaited<ReturnType<typeof startReceipts>>;
