import { describe, expect, it } from 'vitest';
import { lineTotal, priceProblem, receiptTotal, typedPrice } from './index.js';

describe('REQ-INV-004 goods receipt totals (NFR-16)', () => {
  it('a line total is quantity times unit price, rounded half up to 2 decimals', () => {
    expect(lineTotal({ quantity: '0.33', unitPrice: '48500.5555' })).toBe('16005.18');
    expect(lineTotal({ quantity: '10', unitPrice: '85000' })).toBe('850000.00');
    expect(lineTotal({ quantity: '1000000', unitPrice: '1000000000' })).toBe('1000000000000000.00');
  });

  it('a draft line without a quantity or a price counts 0', () => {
    expect(lineTotal({ quantity: null, unitPrice: '85000' })).toBe('0.00');
    expect(lineTotal({ quantity: '10', unitPrice: null })).toBe('0.00');
  });

  it('the receipt total adds the rounded line totals', () => {
    const half = { quantity: '0.01', unitPrice: '0.5' };
    expect(receiptTotal([half, half])).toBe('0.02');
    expect(receiptTotal([])).toBe('0.00');
  });
});

describe('REQ-INV-004 a unit price as a person types it', () => {
  it('a decimal comma becomes a point and a blank field is no price', () => {
    expect(typedPrice(' 85000,5 ')).toBe('85000.5');
    expect(typedPrice('85000')).toBe('85000');
    expect(typedPrice('  ')).toBeNull();
  });

  it.each(['85.000', '85.5', '1.250.000', '85,000', '1,250,000', ' 85,000 ', 'abc'])(
    '%s is refused: no thousands separator',
    (typed) => {
      expect(priceProblem(typed)).toBe(
        'Enter the price without a thousands separator, such as 85000 or 85000,50.',
      );
    },
  );

  it('a price is 0 to 1.000.000.000 with at most 4 decimals', () => {
    expect(priceProblem('-1')).toBe('The unit price is zero or more.');
    expect(priceProblem('1000000000,0001')).toBe('The unit price is at most 1.000.000.000.');
    expect(priceProblem('1000000001')).toBe('The unit price is at most 1.000.000.000.');
    expect(priceProblem('1,23456')).toBe('The unit price has at most 4 decimals.');
    expect(priceProblem('0')).toBeNull();
    expect(priceProblem('1000000000')).toBeNull();
    expect(priceProblem('48500,5555')).toBeNull();
    expect(priceProblem('48000,1250')).toBeNull();
    expect(priceProblem('')).toBeNull();
  });
});
