import { describe, expect, it } from 'vitest';
import { correctedFigures } from './receipt-figures.js';

// TASK-303 (specs/design.md 5.40, REQ-INV-005): the figures of a posted line after its corrections.

const line = { quantity: '10.00', unitPrice: '100000.0000' };
const quantity = (qtyChange: string) => ({ qtyChange, newUnitPrice: null });

describe('REQ-INV-005 the corrected figures of a receipt line', () => {
  it('a line without corrections keeps its figures', () => {
    expect(correctedFigures(line, [])).toEqual({ ...line, steps: [] });
  });

  it('adds the changes of the quantity and takes the last price', () => {
    expect(
      correctedFigures(line, [
        quantity('-1.00'),
        { qtyChange: '0.00', newUnitPrice: '99000.0000' },
        quantity('3.00'),
      ]),
    ).toEqual({
      quantity: '12.00',
      unitPrice: '99000.0000',
      steps: [
        {
          quantityBefore: '10.00',
          quantityAfter: '9.00',
          priceBefore: '100000.0000',
          priceAfter: '100000.0000',
        },
        {
          quantityBefore: '9.00',
          quantityAfter: '9.00',
          priceBefore: '100000.0000',
          priceAfter: '99000.0000',
        },
        {
          quantityBefore: '9.00',
          quantityAfter: '12.00',
          priceBefore: '99000.0000',
          priceAfter: '99000.0000',
        },
      ],
    });
  });

  it('a line can be corrected to 0', () => {
    expect(correctedFigures(line, [quantity('-10.00')]).quantity).toBe('0.00');
  });
});
