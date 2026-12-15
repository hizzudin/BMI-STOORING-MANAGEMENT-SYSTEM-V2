import { parseDecimal } from '@bmi/shared';
import { describe, expect, it } from 'vitest';
import type {
  StockCardEntry,
  StockDocument,
  StockLedgerGateway,
  StockMovement,
  StockPosition,
} from '../../ports/stock-ledger.js';
import { NoLowStockAlert } from './low-stock.js';
import { StockLedger } from './stock-ledger.js';
import { StockLedgerError } from './stock-movement.js';
import { replay } from './stock-replay.js';

// TASK-316 (specs/design.md 5.38, BR-06, DEC-177, TX-05 to TX-07): corrections, reversals and opnames
// on the history that the ledger itself wrote.

const SKU = 'SKU-1';
const OTHER = 'SKU-2';
const A = 1;
const A2 = 2;
const B = 3;
const ISSUE = 11;

const document: StockDocument = {
  number: 'DOC-1',
  userId: 1,
  at: new Date('2026-12-13T03:00:00Z'),
  issuedTo: { spkId: 1, vehicleId: 1 },
};

/** The stock ledger on memory. */
class Warehouse implements StockLedgerGateway {
  readonly cards: StockCardEntry[] = [];
  historyReads = 0;
  private nextCardId = 1;
  private readonly positions = new Map<string, StockPosition>(
    [SKU, OTHER].map((sku, index) => [
      sku,
      {
        id: index + 1,
        name: sku,
        unit: 'pcs',
        isActive: true,
        qty: '0.00',
        reorderPoint: '0.00',
        averageCost: '0.0000',
      },
    ]),
  );

  lockPositions(skus: readonly string[]) {
    return Promise.resolve(new Map([...this.positions].filter(([sku]) => skus.includes(sku))));
  }
  cardsOf(skus: readonly string[]) {
    this.historyReads += 1;
    return Promise.resolve(
      new Map(skus.map((sku) => [sku, this.cards.filter((card) => card.sku === sku)])),
    );
  }
  insertCards(cards: readonly StockCardEntry[]) {
    this.cards.push(...cards);
    return Promise.resolve(cards.map(() => this.nextCardId++));
  }
  savePosition(sku: string, position: StockPosition) {
    this.positions.set(sku, position);
    return Promise.resolve();
  }

  deactivate(sku = SKU): void {
    const position = this.positions.get(sku);
    if (position) this.positions.set(sku, { ...position, isActive: false });
  }
  /** One document per movement. */
  async run(movements: readonly StockMovement[]): Promise<void> {
    for (const movement of movements) await this.post([movement]);
  }
  post(movements: readonly StockMovement[]) {
    return new StockLedger(this, new NoLowStockAlert()).post(document, movements);
  }
  stock(sku = SKU): [string, string] {
    const { qty, averageCost } = this.positions.get(sku) ?? { qty: '', averageCost: '' };
    return [qty, averageCost];
  }
}

const gr = (receiptItemId: number, qty: string, unitPrice: string): StockMovement => ({
  type: 'GR',
  sku: SKU,
  receiptItemId,
  qty,
  unitPrice,
});
const grc = (
  receiptItemId: number,
  qtyChange: string,
  newUnitPrice: string | null = null,
): StockMovement => ({ type: 'GRC', sku: SKU, receiptItemId, qtyChange, newUnitPrice });
const gi = (qty: string, issueItemId = ISSUE): StockMovement => ({
  type: 'GI',
  sku: SKU,
  issueItemId,
  qty,
});
const gir = (qty: string, issueItemId = ISSUE): StockMovement => ({
  type: 'GIR',
  sku: SKU,
  issueItemId,
  qty,
});
const sa = (variance: string): StockMovement => ({ type: 'SA', sku: SKU, variance });
const ob = (countedQty: string, unitCost: string): StockMovement => ({
  type: 'OB',
  sku: SKU,
  countedQty,
  unitCost,
});

async function after(movements: readonly StockMovement[]): Promise<Warehouse> {
  const warehouse = new Warehouse();
  await warehouse.run(movements);
  return warehouse;
}

async function refusal(work: Promise<unknown>): Promise<StockLedgerError> {
  const error: unknown = await work.then(
    () => new Error('The movement was not refused.'),
    (reason: unknown) => reason,
  );
  if (error instanceof StockLedgerError) return error;
  throw error;
}

describe('stock ledger: corrections and reversals (DEC-177)', () => {
  const histories: [string, StockMovement[], string, string][] = [
    [
      'first example: the price of a receipt that was partly issued',
      [gr(A, '10', '100000'), gi('8'), gr(B, '10', '100000'), grc(A, '0', '120000')],
      '12.00',
      '103333.3333',
    ],
    [
      'second example: the quantity of a receipt',
      [gr(A, '10', '80000'), gr(B, '10', '100000'), gi('15'), grc(B, '-4')],
      '1.00',
      '87500.0000',
    ],
    [
      'the example of DEC-176 keeps its result',
      [gr(A, '10', '100000'), gi('4'), grc(A, '0', '120000')],
      '6.00',
      '120000.0000',
    ],
    [
      'units that left take their price with them',
      [gr(A, '10', '200'), gi('9'), gr(B, '10', '100'), grc(A, '0', '100')],
      '11.00',
      '100.0000',
    ],
    [
      'one line corrected twice',
      [gr(A, '10', '100'), gi('4'), grc(A, '0', '120'), grc(A, '0', '110')],
      '6.00',
      '110.0000',
    ],
    [
      'quantity and price corrected together',
      [gr(A, '10', '100'), grc(A, '2', '120')],
      '12.00',
      '120.0000',
    ],
    [
      'another line of the SKU stays as it is',
      [gr(A, '10', '100'), gr(A2, '10', '200'), gr(B, '20', '300'), grc(A2, '0', '400')],
      '40.00',
      '275.0000',
    ],
    [
      'a correction below what was issued',
      [gr(A, '10', '100'), gi('8'), gr(B, '10', '120'), grc(A, '-5')],
      '7.00',
      '120.0000',
    ],
    [
      'a correction after an opname',
      [gr(A, '10', '100'), sa('-2'), gr(B, '8', '200'), grc(A, '0', '120')],
      '16.00',
      '160.0000',
    ],
    [
      'a correction after an opening balance that changed nothing',
      [gr(A, '10', '100'), ob('10', '100'), grc(A, '0', '120')],
      '10.00',
      '100.0000',
    ],
    [
      'a correction when the stock is zero',
      [gr(A, '10', '100'), gi('10'), grc(A, '0', '120')],
      '0.00',
      '120.0000',
    ],
    [
      'a reversal after a price correction',
      [gr(A, '10', '1000000'), gi('10'), grc(A, '0', '100000'), gir('10')],
      '10.00',
      '100000.0000',
    ],
    [
      'a reversal in two parts',
      [gr(A, '10', '100'), gi('10'), grc(A, '0', '120'), gir('4'), gir('6')],
      '10.00',
      '120.0000',
    ],
    [
      'a reversal of an issue whose only receipt was corrected to 0',
      [gr(A, '10', '100000'), gi('8'), gr(B, '10', '120000'), grc(A, '-10'), gir('8')],
      '10.00',
      '104000.0000',
    ],
    [
      'units without a cost take the price of the next receipt',
      [gr(A, '10', '100'), sa('3'), grc(A, '-10'), gr(B, '10', '120')],
      '13.00',
      '120.0000',
    ],
    [
      'units received for nothing do count',
      [gr(A, '3', '0'), gr(B, '10', '120')],
      '13.00',
      '92.3077',
    ],
  ];
  const withoutCost = [gr(A, '10', '100'), sa('3'), grc(A, '-10'), gi('2')];
  it.each<[string, StockMovement[], string, string]>([
    ['before the next receipt', [gir('2'), gr(B, '10', '120')], '13.00', '120.0000'],
    ['after the next receipt', [gr(B, '10', '120'), gir('2')], '13.00', '120.0000'],
    [
      'and the receipt is corrected back',
      [gir('2'), gr(B, '10', '120'), grc(A, '10')],
      '23.00',
      '108.6957',
    ],
  ])(
    'DEC-177 units issued without a cost and returned %s have none',
    async (_name, movements, qty, averageCost) => {
      const warehouse = await after([...withoutCost, ...movements]);
      expect(warehouse.stock()).toEqual([qty, averageCost]);
      expect(replay(warehouse.cards).averageCost).toBe(averageCost);
    },
  );

  it.each(histories)('DEC-177 %s', async (_name, movements, qty, averageCost) => {
    expect((await after(movements)).stock()).toEqual([qty, averageCost]);
  });

  it('DEC-177 the card of a correction has the corrected price and the change', async () => {
    const warehouse = await after([gr(A, '10', '100'), grc(A, '0', '120'), grc(A, '-2')]);
    expect(warehouse.cards.slice(1)).toMatchObject([
      {
        type: 'GRC',
        receiptItemId: A,
        issueItemId: null,
        qtyIn: '0.00',
        qtyOut: '0.00',
        unitCost: '120.0000',
      },
      {
        type: 'GRC',
        receiptItemId: A,
        issueItemId: null,
        qtyIn: '0.00',
        qtyOut: '2.00',
        unitCost: '120.0000',
      },
    ]);
  });

  it('DEC-177 the card of a reversal has the corrected cost and the original line', async () => {
    const warehouse = await after([gr(A, '10', '100'), gi('4'), grc(A, '0', '120'), gir('1')]);
    expect(warehouse.cards.at(-1)).toMatchObject({
      type: 'GIR',
      receiptItemId: null,
      issueItemId: ISSUE,
      qtyIn: '1.00',
      unitCost: '120.0000',
    });
  });

  it('DEC-177 movements of one document see the movements before them', async () => {
    const warehouse = new Warehouse();
    const posted = await warehouse.post([
      gr(A, '10', '100'),
      gi('4'),
      grc(A, '0', '120'),
      grc(A, '-1'),
      gir('4'),
    ]);
    expect(posted.map((line) => [line.balanceAfter, line.averageAfter])).toEqual([
      ['10.00', '100.0000'],
      ['6.00', '100.0000'],
      ['6.00', '120.0000'],
      ['5.00', '120.0000'],
      ['9.00', '120.0000'],
    ]);
  });

  it('DEC-177 a correction of one line and then of another line of the SKU', async () => {
    const warehouse = await after([gr(A, '10', '100'), gr(A2, '10', '200')]);
    const posted = await warehouse.post([grc(A, '0', '120'), grc(A2, '0', '400')]);
    expect(posted.map((line) => line.averageAfter)).toEqual(['160.0000', '260.0000']);
  });

  it('DEC-177 a plain receipt or issue does not read the history', async () => {
    const warehouse = await after([gr(A, '10', '100')]);
    const before = warehouse.historyReads;
    await warehouse.run([gr(B, '10', '100'), gi('4'), sa('-1'), ob('3', '5')]);
    expect(warehouse.historyReads).toBe(before);
  });
});

describe('stock ledger: refusals (DEC-177)', () => {
  it('DEC-177 a correction that takes the receipt line below zero', async () => {
    const warehouse = await after([gr(A, '3', '1'), grc(A, '-1'), gr(B, '10', '1')]);
    expect(await refusal(warehouse.post([grc(A, '-3')]))).toMatchObject({
      code: 'LineBelowZero',
      sku: SKU,
      available: '2.00',
    });
  });

  it('DEC-177 a correction that takes the stock below zero', async () => {
    const warehouse = await after([gr(A, '5', '1'), gi('4')]);
    expect(await refusal(warehouse.post([grc(A, '-2')]))).toMatchObject({
      code: 'NotEnoughStock',
      sku: SKU,
      available: '1.00',
    });
  });

  it.each([
    ['a receipt line that was never posted', grc(B, '0', '5')],
    ['an issue line that was never posted', gir('1', 99)],
    ['the receipt line of another SKU', { ...grc(A, '0', '5'), sku: OTHER }],
    ['the issue line of another SKU', { ...gir('1'), sku: OTHER }],
  ])('DEC-177 %s', async (_name, movement) => {
    const warehouse = await after([gr(A, '10', '1'), gi('4')]);
    expect(await refusal(warehouse.post([movement as StockMovement]))).toMatchObject({
      code: 'UnknownLine',
      sku: movement.sku,
    });
  });

  it('DEC-177 a surplus after the only receipt was corrected to 0', async () => {
    const warehouse = await after([gr(A, '10', '1'), grc(A, '-10')]);
    expect(warehouse.stock()).toEqual(['0.00', '0.0000']);
    expect(await refusal(warehouse.post([sa('3')]))).toMatchObject({ code: 'NoCost', sku: SKU });
  });

  it('DEC-177 a surplus after units without a cost came back', async () => {
    const warehouse = await after([gr(A, '10', '100'), sa('3'), grc(A, '-10'), gi('2'), gir('2')]);
    expect(await refusal(warehouse.post([sa('1')]))).toMatchObject({ code: 'NoCost', sku: SKU });
  });

  it.each([
    ['a change of 0.5 pcs', grc(A, '0.5')],
    ['a change that is no number', grc(A, 'two')],
    ['a price below zero', grc(A, '0', '-1')],
    ['a price that is no number', grc(A, '0', 'ten')],
    ['a return of 0', gir('0')],
    ['a return of -1', gir('-1')],
    ['a return of 1.5 pcs', gir('1.5')],
  ])('BR-06 %s is no movement', async (_name, movement) => {
    const warehouse = await after([gr(A, '10', '1'), gi('4')]);
    expect(await refusal(warehouse.post([movement]))).toMatchObject({
      code: 'InvalidMovement',
      sku: SKU,
    });
  });
});

describe('stock ledger: BR-06 an inactive part gets no stock (DEC-178)', () => {
  /** A part with a history and no stock, deactivated. */
  const inactive = async () => {
    const warehouse = await after([gr(A, '10', '100'), gi('10')]);
    warehouse.deactivate();
    return warehouse;
  };

  it.each([
    ['a receipt', gr(B, '5', '100')],
    ['a quantity correction', grc(A, '2')],
    ['a return', gir('4')],
    ['an opname surplus', sa('1')],
    ['an opening balance', ob('3', '100')],
  ])('refuses %s', async (_name, movement) => {
    const warehouse = await inactive();
    const error = await refusal(warehouse.post([movement]));
    expect(error).toMatchObject({ code: 'InactivePart', sku: SKU });
    expect(error.message).toBe('SKU-1 is inactive: activate the part first.');
    expect(warehouse.cards).toHaveLength(2);
  });

  it('posts a correction of the price alone', async () => {
    const warehouse = await inactive();
    await warehouse.post([grc(A, '0', '120')]);
    expect(warehouse.stock()).toEqual(['0.00', '120.0000']);
  });

  it('looks at the result of the document, not at each line', async () => {
    const warehouse = await inactive();
    await warehouse.post([grc(A, '2'), grc(A, '-2')]);
    expect(warehouse.stock()[0]).toBe('0.00');
  });

  it('refuses the other SKU of the document with it', async () => {
    const warehouse = await inactive();
    const other: StockMovement = { ...gr(B, '5', '1'), sku: OTHER } as StockMovement;
    expect(await refusal(warehouse.post([other, gir('1')]))).toMatchObject({ sku: SKU });
    expect(warehouse.stock(OTHER)[0]).toBe('0.00');
  });
});

describe('stock ledger: live and recomputed', () => {
  /** mulberry32: the same numbers on every run. */
  function random(seed: number): (below: number) => number {
    let state = seed;
    return (below) => {
      state = (state + 0x6d2b79f5) | 0;
      let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
      mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
      return ((mixed ^ (mixed >>> 14)) >>> 0) % below;
    };
  }

  it.each([1, 2, 3])('NFR-16 BR-06 300 movements equal their replay (seed %i)', async (seed) => {
    const next = random(seed);
    const warehouse = new Warehouse();
    let line = 0;
    let issued: { line: number; left: number }[] = [];

    const anyMovement = (): StockMovement => {
      const stock = Number(warehouse.stock()[0]);
      const returnable = issued.filter((issue) => issue.left > 0);
      const kind = next(10);
      if (kind < 4 && stock > 0) {
        const qty = 1 + next(stock);
        issued = [...issued, { line: (line += 1), left: qty }];
        return gi(String(qty), line);
      }
      const back = returnable[next(Math.max(returnable.length, 1))];
      if (kind === 4 && back) {
        const qty = 1 + next(back.left);
        back.left -= qty;
        return gir(String(qty), back.line);
      }
      if (kind === 5 && stock > 0) return sa(String(next(3) - 1));
      if (kind === 6 && next(10) === 0) return ob(String(next(20)), String(next(500)));
      return gr((line += 1), String(1 + next(20)), `${next(1000)}.${next(10)}`);
    };
    const move = async (times: number) => {
      for (let time = 0; time < times; time += 1) {
        await warehouse.run([anyMovement()]);
        const [qty, averageCost] = warehouse.stock();
        expect(averageCost).toBe(replay(warehouse.cards).averageCost);
        const moved = warehouse.cards.reduce(
          (sum, card) => sum.plus(card.qtyIn).minus(card.qtyOut),
          parseDecimal('0'),
        );
        expect(moved.eq(qty)).toBe(true);
      }
    };

    await move(300);
    const receipts = warehouse.cards.filter((card) => card.type === 'GR');
    const wrong = receipts[next(receipts.length)]?.receiptItemId ?? 0;
    await warehouse.run([grc(wrong, '1', '777.5')]);
    await move(50);
  });
});
