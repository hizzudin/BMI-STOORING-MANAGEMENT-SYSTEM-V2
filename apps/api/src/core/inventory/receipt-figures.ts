import { parseDecimal, toAmount } from '@bmi/shared';
import type { CorrectionRow } from '../../ports/goods-receipts.js';

export interface Figures {
  quantity: string;
  unitPrice: string;
}

export interface CorrectionStep {
  quantityBefore: string;
  quantityAfter: string;
  priceBefore: string;
  priceAfter: string;
}

/**
 * TASK-303 (specs/design.md 5.40, REQ-INV-005): the figures of a posted line after its corrections,
 * oldest first, and what each of them changed. The stored line keeps what was posted.
 */
export function correctedFigures(
  { quantity, unitPrice }: Figures,
  corrections: readonly Pick<CorrectionRow, 'qtyChange' | 'newUnitPrice'>[],
): Figures & { steps: CorrectionStep[] } {
  let now: Figures = { quantity, unitPrice };
  const steps = corrections.map(({ qtyChange, newUnitPrice }): CorrectionStep => {
    const before = now;
    now = {
      quantity: toAmount(parseDecimal(before.quantity).plus(qtyChange).toFixed()),
      unitPrice: newUnitPrice ?? before.unitPrice,
    };
    return {
      quantityBefore: before.quantity,
      quantityAfter: now.quantity,
      priceBefore: before.unitPrice,
      priceAfter: now.unitPrice,
    };
  });
  return { ...now, steps };
}
