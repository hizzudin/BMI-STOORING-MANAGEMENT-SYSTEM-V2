import { describe, expect, it } from 'vitest';
import type { StockMovement, StockPosition } from '../../ports/stock-ledger.js';
import { applyMovement, StockLedgerError } from './stock-movement.js';
import type { ReplayCard } from './stock-replay.js';

// TASK-301, TASK-316 (specs/design.md 5.37 and 5.38, BR-06, DEC-176, DEC-177, TX-03, TX-06, TX-07,
// NFR-16): one movement on the quantity and the moving average cost of a SKU. Corrections and reversals
// need a history: see stock-ledger.spec.ts.

const SKU = 'SKU-1';
/** A position in pcs; the quantity has 2 decimals, as stored. */
const at = (qty: string, averageCost: string): StockPosition => ({
  id: 1,
  name: 'Part',
  unit: 'pcs',
  isActive: true,
  qty: `${qty}.00`,
  reorderPoint: '0.00',
  averageCost,
});

type Bare<T> = T extends unknown ? Omit<T, 'sku' | 'receiptItemId' | 'issueItemId'> : never;
const apply = (
  position: StockPosition,
  movement: Bare<StockMovement>,
  history: readonly ReplayCard[] = [],
) =>
  applyMovement(
    position,
    { receiptItemId: 1, issueItemId: 1, ...movement, sku: SKU } as unknown as StockMovement,
    history,
  );

const received = (qtyIn: string, unitCost: string): ReplayCard => ({
  type: 'GR',
  receiptItemId: 1,
  issueItemId: null,
  qtyIn,
  qtyOut: '0.00',
  unitCost,
});
const free = [received('1.00', '0.0000')];

function refusal(work: () => unknown): StockLedgerError {
  try {
    work();
  } catch (error) {
    if (error instanceof StockLedgerError) return error;
    throw error;
  }
  throw new Error('The movement was not refused.');
}

describe('stock ledger: one movement', () => {
  describe('receipt, issue and reversal', () => {
    it('TX-06 10 at Rp 100.000 onto 10 at Rp 80.000 is 20 at Rp 90.000 (figures of AC-INV-001)', () => {
      expect(apply(at('10', '80000.0000'), { type: 'GR', qty: '10', unitPrice: '100000' })).toEqual(
        {
          position: at('20', '90000.0000'),
          qtyIn: '10.00',
          qtyOut: '0.00',
          unitCost: '100000.0000',
          writesCard: true,
        },
      );
    });

    it('NFR-16 the average is rounded half up to 4 decimals', () => {
      // (10 + 20.0002) / 3 = 10.000066...
      const { position } = apply(at('1', '10'), { type: 'GR', qty: '2', unitPrice: '10.0001' });
      expect(position).toEqual(at('3', '10.0001'));
      // (0 + 0.0001) / 2 = 0.00005, a tie.
      expect(
        apply(at('1', '0'), { type: 'GR', qty: '1', unitPrice: '0.0001' }, free).position,
      ).toEqual(at('2', '0.0001'));
    });

    it('TX-06 5 at Rp 120.000 onto 10 at Rp 100.000 is 15 at Rp 106.666,6667 (figures of AC-PTR-001)', () => {
      const { position } = apply(at('10', '100000'), { type: 'GR', qty: '5', unitPrice: '120000' });
      expect(position).toEqual(at('15', '106666.6667'));
    });

    it('NFR-16 a price counts at the 4 decimals its card and document keep', () => {
      expect(
        apply(at('1', '0'), { type: 'GR', qty: '1', unitPrice: '0.00006' }, free),
      ).toMatchObject({
        position: at('2', '0.0001'),
        unitCost: '0.0001',
      });
    });

    it('NFR-16 decimals never go through a binary float', () => {
      expect(apply(at('1', '0.1'), { type: 'GR', qty: '1', unitPrice: '0.2' }).position).toEqual(
        at('2', '0.1500'),
      );
    });

    it('TX-06 a receipt onto an empty SKU takes the receipt price, not the old average', () => {
      expect(apply(at('0', '50'), { type: 'GR', qty: '4', unitPrice: '80' }).position).toEqual(
        at('4', '80.0000'),
      );
    });

    it('TX-03 an issue takes the average cost and leaves it unchanged', () => {
      expect(apply(at('20', '90000.0000'), { type: 'GI', qty: '5' })).toEqual({
        position: at('15', '90000.0000'),
        qtyIn: '0.00',
        qtyOut: '5.00',
        unitCost: '90000.0000',
        writesCard: true,
      });
    });

    it('DEC-176 an issue of the last units keeps the last average cost', () => {
      expect(apply(at('5', '90000'), { type: 'GI', qty: '5' }).position).toEqual(
        at('0', '90000.0000'),
      );
    });

    it('BR-06 an issue of 8 with 5 in stock is refused and names the 5 (figures of AC-STK-001)', () => {
      const error = refusal(() => apply(at('5', '1'), { type: 'GI', qty: '8' }));
      expect(error).toMatchObject({ code: 'NotEnoughStock', sku: SKU, available: '5.00' });
    });
  });

  describe('stock opname and opening balance', () => {
    it('DEC-177 TX-07 an opname applies its variance and keeps the average', () => {
      expect(apply(at('10', '50'), { type: 'SA', variance: '-3' })).toEqual({
        position: at('7', '50.0000'),
        qtyIn: '0.00',
        qtyOut: '3.00',
        unitCost: '50.0000',
        writesCard: true,
      });
      expect(apply(at('10', '50'), { type: 'SA', variance: '2' })).toMatchObject({
        position: at('12', '50.0000'),
        qtyIn: '2.00',
        qtyOut: '0.00',
      });
    });

    it('TX-07 an opname without a variance writes no card', () => {
      expect(apply(at('10', '50'), { type: 'SA', variance: '0' })).toMatchObject({
        position: at('10', '50.0000'),
        writesCard: false,
      });
    });

    it('DEC-177 a shortage larger than the stock of this moment is refused', () => {
      const error = refusal(() => apply(at('5', '50'), { type: 'SA', variance: '-6' }));
      expect(error).toMatchObject({ code: 'NotEnoughStock', sku: SKU, available: '5.00' });
    });

    it('DEC-177 a surplus of a part without a cost is refused; a price of 0 is a cost', () => {
      const surplus = { type: 'SA', variance: '3' } as const;
      expect(refusal(() => apply(at('0', '0'), surplus))).toMatchObject({
        code: 'NoCost',
        sku: SKU,
      });
      expect(apply(at('1', '0'), surplus, free).position).toEqual(at('4', '0.0000'));
    });

    it('BR-06 an opening balance of 420 at Rp 76.500 sets stock and cost (figures of AC-INV-006)', () => {
      expect(apply(at('0', '0'), { type: 'OB', countedQty: '420', unitCost: '76500' })).toEqual({
        position: at('420', '76500.0000'),
        qtyIn: '420.00',
        qtyOut: '0.00',
        unitCost: '76500.0000',
        writesCard: true,
      });
    });

    it('REQ-INV-013 an opening balance entered again replaces the earlier one', () => {
      expect(apply(at('5', '10'), { type: 'OB', countedQty: '3', unitCost: '12' })).toMatchObject({
        position: at('3', '12.0000'),
        qtyIn: '0.00',
        qtyOut: '2.00',
      });
      expect(apply(at('5', '10'), { type: 'OB', countedQty: '5', unitCost: '12' })).toMatchObject({
        position: at('5', '12.0000'),
        qtyIn: '0.00',
        qtyOut: '0.00',
        writesCard: true,
      });
    });

    it('DEC-177 an opening balance that changes nothing still writes its card', () => {
      const same = { type: 'OB', countedQty: '5', unitCost: '10' } as const;
      expect(apply(at('5', '10.0000'), same)).toMatchObject({
        position: at('5', '10.0000'),
        qtyIn: '0.00',
        qtyOut: '0.00',
        writesCard: true,
      });
    });
  });

  describe('input that is no movement', () => {
    const unread = ['1.5', '1.505', '2,5', '1e3', '', 'ten', '100000000'];
    const bad: [string, Bare<StockMovement>][] = [
      ...['0', '-1', ...unread].flatMap((qty): [string, Bare<StockMovement>][] => [
        [`GR of "${qty}"`, { type: 'GR', qty, unitPrice: '1' }],
        [`GI of "${qty}"`, { type: 'GI', qty }],
      ]),
      ...['-1', ...unread].map((countedQty): [string, Bare<StockMovement>] => [
        `OB of "${countedQty}"`,
        { type: 'OB', countedQty, unitCost: '1' },
      ]),
      ...unread.map((variance): [string, Bare<StockMovement>] => [
        `SA of "${variance}"`,
        { type: 'SA', variance },
      ]),
      ['GR at -1', { type: 'GR', qty: '1', unitPrice: '-1' }],
      ['OB at -1', { type: 'OB', countedQty: '1', unitCost: '-1' }],
      ['GR at a text', { type: 'GR', qty: '1', unitPrice: 'ten' }],
    ];
    it.each(bad)('BR-06 stock ledger refuses %s', (_name, movement) => {
      expect(refusal(() => apply(at('10', '1'), movement))).toMatchObject({
        code: 'InvalidMovement',
        sku: SKU,
      });
    });
  });

  describe('fractions (DEC-177)', () => {
    const litres = (qty: string, averageCost: string): StockPosition => ({
      id: 1,
      name: 'Part',
      unit: 'L',
      isActive: true,
      qty,
      reorderPoint: '0.00',
      averageCost,
    });

    it('DEC-177 2,5 L at Rp 40.000 and 1,25 L at Rp 46.000 are 3,75 L at Rp 42.000', () => {
      const receipt = { type: 'GR', qty: '1.25', unitPrice: '46000' } as const;
      expect(apply(litres('2.50', '40000'), receipt)).toMatchObject({
        position: litres('3.75', '42000.0000'),
        qtyIn: '1.25',
        qtyOut: '0.00',
      });
    });

    it('DEC-177 an issue of 0,1 L leaves exactly 0,2 of 0,3 L', () => {
      expect(apply(litres('0.30', '1'), { type: 'GI', qty: '0.1' })).toMatchObject({
        position: { qty: '0.20' },
        qtyOut: '0.10',
      });
    });
  });
});
