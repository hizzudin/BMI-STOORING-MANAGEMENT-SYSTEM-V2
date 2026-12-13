import { describe, expect, it } from 'vitest';
import { averageWith, correctedLine, replay, type ReplayCard } from './stock-replay.js';

// TASK-316 (specs/design.md 5.38, BR-06, DEC-177, NFR-16): the history of a SKU applied again as if
// every receipt line had been right from the start.

const none = { receiptItemId: null, issueItemId: null, qtyIn: '0.00', qtyOut: '0.00' };
const A = 1;
const A2 = 2;
const B = 3;
const ISSUE = 11;

const gr = (receiptItemId: number, qtyIn: string, unitCost: string): ReplayCard => ({
  ...none,
  type: 'GR',
  receiptItemId,
  qtyIn,
  unitCost,
});
/** `change` is signed; `unitCost` is the price of the line after the correction, as the card has it. */
const grc = (receiptItemId: number, change: string, unitCost: string): ReplayCard => ({
  ...none,
  type: 'GRC',
  receiptItemId,
  ...signed(change),
  unitCost,
});
/** The card keeps the cost of that day; only a history without any cost uses it. */
const gi = (qtyOut: string, unitCost = '1'): ReplayCard => ({
  ...none,
  type: 'GI',
  issueItemId: ISSUE,
  qtyOut,
  unitCost,
});
const gir = (qtyIn: string): ReplayCard => ({
  ...none,
  type: 'GIR',
  issueItemId: ISSUE,
  qtyIn,
  unitCost: '1',
});
const sa = (change: string): ReplayCard => ({
  ...none,
  type: 'SA',
  ...signed(change),
  unitCost: '1',
});
const ob = (change: string, unitCost: string): ReplayCard => ({
  ...none,
  type: 'OB',
  ...signed(change),
  unitCost,
});
const signed = (change: string) =>
  change.startsWith('-') ? { qtyOut: change.slice(1) } : { qtyIn: change };

describe('stock ledger: replay', () => {
  const histories: [string, ReplayCard[], string][] = [
    [
      'DEC-177 first example: the price of a receipt that was partly issued',
      [gr(A, '10', '100000'), gi('8'), gr(B, '10', '100000'), grc(A, '0', '120000')],
      '103333.3333',
    ],
    [
      'DEC-177 second example: the quantity of a receipt',
      [gr(A, '10', '80000'), gr(B, '10', '100000'), gi('15'), grc(B, '-4', '100000')],
      '87500.0000',
    ],
    [
      'DEC-176 example: 10 received, 4 issued, the price corrected',
      [gr(A, '10', '100000'), gi('4'), grc(A, '0', '120000')],
      '120000.0000',
    ],
    [
      'units that left take their price with them',
      [gr(A, '10', '200'), gi('9'), gr(B, '10', '100'), grc(A, '0', '100')],
      '100.0000',
    ],
    [
      'one line corrected twice: the last price counts',
      [gr(A, '10', '100'), gi('4'), grc(A, '0', '120'), grc(A, '0', '110')],
      '110.0000',
    ],
    ['quantity and price corrected together', [gr(A, '10', '100'), grc(A, '2', '120')], '120.0000'],
    [
      'only the corrected line changes, not another line of the SKU',
      [gr(A, '10', '100'), gr(A2, '10', '200'), gr(B, '20', '300'), grc(A2, '0', '400')],
      '275.0000',
    ],
    [
      'a history below zero starts again at the next receipt',
      [gr(A, '10', '100'), gi('8'), gr(B, '10', '120'), grc(A, '-5', '100')],
      '120.0000',
    ],
    [
      'an opname in between keeps its change',
      [gr(A, '10', '100'), sa('-2'), gr(B, '8', '200'), grc(A, '0', '120')],
      '160.0000',
    ],
    [
      'an opening balance sets the cost again',
      [gr(A, '10', '100'), ob('0', '100'), grc(A, '0', '120')],
      '100.0000',
    ],
    [
      'a reversal returns at the corrected cost',
      [gr(A, '10', '1000000'), gi('10'), grc(A, '0', '100000'), gir('10')],
      '100000.0000',
    ],
    [
      'a reversal in two parts',
      [gr(A, '10', '100'), gi('10'), grc(A, '0', '120'), gir('4'), gir('6')],
      '120.0000',
    ],
    [
      'the first receipt corrected to 0 after an issue: the issue keeps the cost on its card',
      [
        gr(A, '10', '100000'),
        gi('8', '100000'),
        gr(B, '10', '120000'),
        grc(A, '-10', '100000'),
        gir('8'),
      ],
      '104000.0000',
    ],
    [
      'units without a cost take the price of the next receipt',
      [gr(A, '10', '100'), sa('3'), grc(A, '-10', '100'), gr(B, '10', '120')],
      '120.0000',
    ],
    ['a receipt at a price of 0 is a cost', [gr(A, '3', '0'), gr(B, '10', '120')], '92.3077'],
    ['fractions', [gr(A, '2.5', '40000'), gr(B, '1.25', '46000')], '42000.0000'],
  ];
  it.each(histories)('DEC-177 %s', (_name, cards, averageCost) => {
    expect(replay(cards)).toMatchObject({ averageCost, hasCost: true });
  });

  it('DEC-177 no receipt, or only a receipt corrected to 0, leaves no cost', () => {
    expect(replay([])).toMatchObject({ averageCost: '0.0000', hasCost: false });
    const cards = [gr(A, '10', '100'), grc(A, '-10', '100')];
    expect(replay(cards)).toMatchObject({ averageCost: '0.0000', hasCost: false });
  });

  it('DEC-177 gives every issue line its corrected cost', () => {
    const corrected = [gr(A, '10', '100'), gi('4', '100'), grc(A, '0', '120')];
    expect(replay(corrected).issueCosts).toEqual(new Map([[ISSUE, '120.0000']]));
    const gone = [gr(A, '10', '100'), gi('8', '100'), gr(B, '10', '7'), grc(A, '-10', '100')];
    expect(replay(gone).issueCosts).toEqual(new Map([[ISSUE, '100.0000']]));
  });
});

describe('stock ledger: a corrected receipt line', () => {
  it('DEC-177 adds its corrections, and takes the last price', () => {
    const cards = [
      gr(A, '10', '100'),
      grc(A, '-3', '100'),
      gr(B, '5', '7'),
      grc(A, '0', '120'),
      grc(A, '1', '120'),
    ];
    expect(correctedLine(cards, A)).toEqual({ qty: '8.00', unitPrice: '120.0000' });
    expect(correctedLine(cards, B)).toEqual({ qty: '5.00', unitPrice: '7.0000' });
  });

  it('DEC-177 a line that was not received has none', () => {
    expect(correctedLine([gr(A, '10', '100')], B)).toBeNull();
  });
});

describe('stock ledger: the average with new units', () => {
  it('DEC-177 counts no stock below zero, and no units without a cost', () => {
    const stock = { qty: '2', averageCost: '100', hasCost: true };
    expect(averageWith(stock, '2', '200')).toBe('150.0000');
    expect(averageWith({ ...stock, qty: '-3' }, '2', '200')).toBe('200.0000');
    expect(averageWith({ qty: '3', averageCost: '0', hasCost: false }, '2', '200')).toBe(
      '200.0000',
    );
  });
});
