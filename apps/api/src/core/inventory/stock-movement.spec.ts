import { describe, expect, it } from 'vitest';
import type { StockMovement, StockPosition } from '../../ports/stock-ledger.js';
import { applyMovement, StockLedgerError } from './stock-movement.js';

// TASK-301 (specs/design.md 5.37, BR-06, DEC-176, TX-05 to TX-07, NFR-16): one movement on the
// quantity and the moving average cost of a SKU.

const SKU = 'SKU-1';
/** A position in pcs; the quantity has 2 decimals, as stored. */
const at = (qty: string, averageCost: string): StockPosition => ({
  unit: 'pcs',
  qty: `${qty}.00`,
  averageCost,
});

type Bare<T> = T extends unknown ? Omit<T, 'sku' | 'receiptItemId' | 'issueItemId'> : never;
const apply = (position: StockPosition, movement: Bare<StockMovement>) =>
  applyMovement(position, {
    receiptItemId: 1,
    issueItemId: 1,
    ...movement,
    sku: SKU,
  } as unknown as StockMovement);

const correction = (
  lineQty: string,
  linePrice: string,
  change: { qtyChange?: string; newUnitPrice?: string },
) => ({
  type: 'GRC' as const,
  lineQty,
  linePrice,
  qtyChange: change.qtyChange ?? '0',
  newUnitPrice: change.newUnitPrice ?? null,
});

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
      expect(apply(at('1', '0'), { type: 'GR', qty: '1', unitPrice: '0.0001' }).position).toEqual(
        at('2', '0.0001'),
      );
    });

    it('TX-06 5 at Rp 120.000 onto 10 at Rp 100.000 is 15 at Rp 106.666,6667 (figures of AC-PTR-001)', () => {
      const { position } = apply(at('10', '100000'), { type: 'GR', qty: '5', unitPrice: '120000' });
      expect(position).toEqual(at('15', '106666.6667'));
    });

    it('NFR-16 a price counts at the 4 decimals its card and document keep', () => {
      expect(apply(at('1', '0'), { type: 'GR', qty: '1', unitPrice: '0.00006' })).toMatchObject({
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

    it('TX-05 a reversal returns the stock at the unit cost of the issue', () => {
      expect(apply(at('10', '100'), { type: 'GIR', qty: '10', unitCost: '80' })).toEqual({
        position: at('20', '90.0000'),
        qtyIn: '10.00',
        qtyOut: '0.00',
        unitCost: '80.0000',
        writesCard: true,
      });
    });
  });

  describe('receipt correction (DEC-176)', () => {
    it('DEC-176 a corrected price changes only the units still in stock', () => {
      const change = correction('10', '100000', { newUnitPrice: '120000' });
      expect(apply(at('6', '100000'), change)).toEqual({
        position: at('6', '120000.0000'),
        qtyIn: '0.00',
        qtyOut: '0.00',
        unitCost: '120000.0000',
        writesCard: true,
      });
    });

    it('DEC-176 a corrected price changes at most the quantity of its line', () => {
      const change = correction('5', '100', { newUnitPrice: '60' });
      expect(apply(at('20', '60'), change).position).toEqual(at('20', '50.0000'));
    });

    it('DEC-176 a quantity correction is valued at the price of its line', () => {
      expect(apply(at('6', '100'), correction('10', '100', { qtyChange: '-2' }))).toEqual({
        position: at('4', '100.0000'),
        qtyIn: '0.00',
        qtyOut: '2.00',
        unitCost: '100.0000',
        writesCard: true,
      });
      expect(apply(at('10', '50'), correction('10', '80', { qtyChange: '10' }))).toMatchObject({
        position: at('20', '65.0000'),
        qtyIn: '10.00',
        qtyOut: '0.00',
      });
    });

    it('DEC-176 a quantity and a price corrected together count the change at the new price', () => {
      const change = correction('10', '100', { qtyChange: '2', newUnitPrice: '120' });
      expect(apply(at('10', '100'), change).position).toEqual(at('12', '120.0000'));
    });

    it('DEC-176 a new price reaches the stock before the quantity change', () => {
      const change = correction('10', '100', { qtyChange: '-2', newUnitPrice: '120' });
      expect(apply(at('6', '100'), change).position).toEqual(at('4', '120.0000'));
    });

    it('DEC-176 the average stays when a quantity correction takes the value below zero', () => {
      expect(apply(at('10', '10'), correction('10', '100', { qtyChange: '-5' })).position).toEqual(
        at('5', '10.0000'),
      );
    });

    it('DEC-176 the average stays when a price correction takes the value below zero', () => {
      const change = correction('10', '100000', { newUnitPrice: '10000' });
      expect(apply(at('10', '60000'), change)).toMatchObject({
        position: at('10', '60000.0000'),
        unitCost: '10000.0000',
        writesCard: true,
      });
    });

    it('DEC-176 the average stays when the stock becomes, or already is, zero', () => {
      expect(apply(at('2', '100'), correction('2', '100', { qtyChange: '-2' })).position).toEqual(
        at('0', '100.0000'),
      );
      expect(apply(at('0', '100'), correction('5', '100', { newUnitPrice: '120' }))).toMatchObject({
        position: at('0', '100.0000'),
        writesCard: true,
      });
    });

    it('DEC-176 a correction that takes the receipt line below zero is refused', () => {
      const error = refusal(() => apply(at('10', '1'), correction('3', '1', { qtyChange: '-4' })));
      expect(error).toMatchObject({ code: 'LineBelowZero', sku: SKU, available: '3.00' });
    });

    it('DEC-176 a correction that takes the stock below zero is refused', () => {
      const error = refusal(() => apply(at('1', '1'), correction('5', '1', { qtyChange: '-2' })));
      expect(error).toMatchObject({ code: 'NotEnoughStock', sku: SKU, available: '1.00' });
    });
  });

  describe('stock opname and opening balance', () => {
    it('TX-07 an opname sets the counted quantity and keeps the average', () => {
      expect(apply(at('10', '50'), { type: 'SA', countedQty: '7' })).toEqual({
        position: at('7', '50.0000'),
        qtyIn: '0.00',
        qtyOut: '3.00',
        unitCost: '50.0000',
        writesCard: true,
      });
      expect(apply(at('10', '50'), { type: 'SA', countedQty: '12' })).toMatchObject({
        position: at('12', '50.0000'),
        qtyIn: '2.00',
        qtyOut: '0.00',
      });
    });

    it('TX-07 an opname without a variance writes no card', () => {
      expect(apply(at('10', '50'), { type: 'SA', countedQty: '10' })).toMatchObject({
        position: at('10', '50.0000'),
        writesCard: false,
      });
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
      expect(
        apply(at('5', '10.0000'), { type: 'OB', countedQty: '5', unitCost: '10' }),
      ).toMatchObject({
        writesCard: false,
      });
    });
  });

  describe('input that is no movement', () => {
    const unread = ['1.5', '1.505', '2,5', '1e3', '', 'ten', '100000000'];
    const bad: [string, Bare<StockMovement>][] = [
      ...['0', '-1', ...unread].flatMap((qty): [string, Bare<StockMovement>][] => [
        [`GR of "${qty}"`, { type: 'GR', qty, unitPrice: '1' }],
        [`GI of "${qty}"`, { type: 'GI', qty }],
        [`GIR of "${qty}"`, { type: 'GIR', qty, unitCost: '1' }],
      ]),
      ...['-1', ...unread].flatMap((countedQty): [string, Bare<StockMovement>][] => [
        [`SA of "${countedQty}"`, { type: 'SA', countedQty }],
        [`OB of "${countedQty}"`, { type: 'OB', countedQty, unitCost: '1' }],
      ]),
      ['GRC of 0.5', correction('5', '1', { qtyChange: '0.5' })],
      ['GR at -1', { type: 'GR', qty: '1', unitPrice: '-1' }],
      ['GIR at -1', { type: 'GIR', qty: '1', unitCost: '-1' }],
      ['GRC to -1', correction('5', '1', { newUnitPrice: '-1' })],
      ['GRC from -1', correction('5', '-1', { newUnitPrice: '1' })],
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
      unit: 'L',
      qty,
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
