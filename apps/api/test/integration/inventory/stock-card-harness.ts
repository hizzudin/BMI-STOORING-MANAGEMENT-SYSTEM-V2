import type { StockCardsResponse } from '@bmi/shared';
import { NoLowStockAlert } from '../../../src/core/inventory/low-stock.js';
import { StockLedger } from '../../../src/core/inventory/stock-ledger.js';
import { DrizzleStockLedgerGateway } from '../../../src/infra/db/stock-ledger-gateway.js';
import { DrizzleUnitOfWork } from '../../../src/infra/db/unit-of-work.js';
import type { StockMovement } from '../../../src/ports/stock-ledger.js';
import { testPool } from '../harness/database.js';
import {
  codelessRow,
  insertModuleRow,
  insertSpkWithSteps,
  insertVehicle,
} from '../harness/modules.js';
import { insertIssueLine, insertReceiptLine, type IssuedTo } from '../harness/stock-lines.js';
import { startReceipts } from './receipt-harness.js';

// TASK-304 (specs/design.md 5.41): what the suites of the stock card and its export share.

/** A WIB time, '2026-12-01 00:10'. */
export const wib = (time: string) => new Date(`${time.replace(' ', 'T')}:00+07:00`);

/** The API on 2026-12-14, with an SPK that takes parts, and documents posted at a chosen time. */
export async function startStockCards() {
  const receipts = await startReceipts('2026-12-14 10:00');
  const { warehouseId, call, read, part, stockOf } = receipts;
  await insertModuleRow(codelessRow('Stock_Card_Step', 'Stock card step'));
  const vehicleId = await insertVehicle();
  const { spkId, stepIds } = await insertSpkWithSteps(vehicleId, warehouseId, ['Stock_Card_Step']);
  const issuedTo: IssuedTo = { spkId, stepId: stepIds[0] ?? 0, vehicleId, userId: warehouseId };
  const { rows } = await testPool().query<{ number: string; plate: string; user: string }>(
    `SELECT s.spk_number AS number, v.license_plate AS plate, u.name AS "user"
     FROM spks s JOIN vehicles v ON v.id = s.vehicle_id JOIN users u ON u.id = $2 WHERE s.id = $1`,
    [spkId, warehouseId],
  );
  if (!rows[0]) throw new Error('No SPK for the stock cards');

  const post = (number: string, at: Date, movement: StockMovement, sold = false) =>
    new DrizzleUnitOfWork(
      testPool(),
      (tx) => new StockLedger(new DrizzleStockLedgerGateway(tx), new NoLowStockAlert()),
    ).run((ledger) =>
      ledger.post(
        { number, userId: warehouseId, at, issuedTo: sold ? { spkId, vehicleId } : null },
        [movement],
      ),
    );
  const receive = async (
    sku: string,
    qty: string,
    time: string,
    number = 'GR-1',
    price = '100',
  ) => {
    const receiptItemId = await insertReceiptLine(sku, warehouseId, { qty, unitPrice: price });
    await post(number, wib(time), { type: 'GR', sku, receiptItemId, qty, unitPrice: price });
    return receiptItemId;
  };

  /** Part P of §5.41: five cards around the WIB midnight of 2026-12-01. */
  const example = async (): Promise<{ id: number; sku: string }> => {
    const sku = await part();
    const receiptItemId = await receive(sku, '10', '2026-11-30 23:30');
    const issueItemId = await insertIssueLine(sku, issuedTo, { qty: '2' });
    await post('GI-1', wib('2026-12-01 00:10'), { type: 'GI', sku, issueItemId, qty: '2' }, true);
    const correction = { type: 'GRC', sku, receiptItemId } as const;
    await post('GRC-1', wib('2026-12-05 09:00'), {
      ...correction,
      qtyChange: '-1',
      newUnitPrice: null,
    });
    await post('GRC-2', wib('2026-12-05 15:00'), {
      ...correction,
      qtyChange: '0',
      newUnitPrice: '120',
    });
    await post('GI-2', wib('2026-12-10 08:00'), { type: 'GIR', sku, issueItemId, qty: '1' }, true);
    return { id: (await stockOf(sku)).id, sku };
  };

  const cards = async (id: number, query = '', who = 'warehouse') =>
    read<StockCardsResponse>(await call(who, 'GET', `/parts/${id}/stock-cards${query}`));

  return { ...receipts, spkId, vehicleId, names: rows[0], receive, example, cards };
}
export type StockCards = Awaited<ReturnType<typeof startStockCards>>;
