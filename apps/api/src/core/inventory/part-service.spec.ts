import type { PartUnit } from '@bmi/shared';
import { describe, expect, it } from 'vitest';
import type { PartBlockers } from '../../ports/parts.js';
import { deactivateBlockOf } from './part-service.js';

// TASK-302 (specs/design.md 5.39, REQ-INV-003, DEC-178 (7)): the sentence that says what blocks.

const blockOf = (
  quantity: string,
  blockers: Partial<PartBlockers> = {},
  unit: PartUnit = 'pcs',
): string | null =>
  deactivateBlockOf(
    { quantity, unit },
    { openSpks: [], draftReceipts: [], openOpnames: [], ...blockers },
  );

describe('REQ-INV-003 what blocks the deactivation of a part', () => {
  it('REQ-INV-003 nothing', () => {
    expect(blockOf('0.00')).toBeNull();
  });

  it.each<[string, string, Partial<PartBlockers>, PartUnit]>([
    ['3 pcs are still in stock.', '3.00', {}, 'pcs'],
    ['2,5 L are still in stock.', '2.50', {}, 'L'],
    ['12.500 mL are still in stock.', '12500.00', {}, 'mL'],
    ['2 m² are still in stock.', '2.00', {}, 'm2'],
    ['SPK-A is open.', '0.00', { openSpks: ['SPK-A'] }, 'pcs'],
    ['SPK-A and SPK-B are open.', '0.00', { openSpks: ['SPK-A', 'SPK-B'] }, 'pcs'],
    ['Goods Receipt GR-A is a draft.', '0.00', { draftReceipts: ['GR-A'] }, 'pcs'],
    ['Goods Receipts GR-A and GR-B are drafts.', '0.00', { draftReceipts: ['GR-A', 'GR-B'] }, 'L'],
    ['Stock opname SA-A is not approved yet.', '0.00', { openOpnames: ['SA-A'] }, 'pcs'],
    [
      'Stock opnames SA-A, SA-B and SA-C are not approved yet.',
      '0.00',
      { openOpnames: ['SA-A', 'SA-B', 'SA-C'] },
      'pcs',
    ],
    [
      'SPK-1, SPK-2, SPK-3, SPK-4, SPK-5 and 2 more are open.',
      '0.00',
      { openSpks: [1, 2, 3, 4, 5, 6, 7].map((n) => `SPK-${n}`) },
      'pcs',
    ],
    [
      '1 pcs are still in stock. SPK-A is open. Goods Receipt GR-A is a draft. Stock opname SA-A is not approved yet.',
      '1.00',
      { openSpks: ['SPK-A'], draftReceipts: ['GR-A'], openOpnames: ['SA-A'] },
      'pcs',
    ],
  ])('REQ-INV-003 %s', (sentence, quantity, blockers, unit) => {
    expect(blockOf(quantity, blockers, unit)).toBe(sentence);
  });
});
