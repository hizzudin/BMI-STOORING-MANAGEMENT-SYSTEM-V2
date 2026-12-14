import {
  addWibDays,
  wibCalendarDay,
  wibDayStart,
  type StockCardQuery,
  type StockCardsResponse,
} from '@bmi/shared';
import { PartNotFoundError } from '../../ports/parts.js';
import type { StockCardGateways, StockCardRow, StockPeriod } from '../../ports/stock-cards.js';
import type { UnitOfWork } from '../../ports/unit-of-work.js';
import { ActionRefusedError, NOT_ALLOWED, type Actor } from '../iam/actions.js';

/** The WIB days asked for as instants (NFR-14); the last day counts whole. */
const periodOf = ({ from, to }: { from?: string; to?: string }): StockPeriod => ({
  ...(from ? { from: wibDayStart(from) } : {}),
  ...(to ? { until: wibDayStart(addWibDays(to, 1)) } : {}),
});

const cardOf = ({
  at,
  sku: _sku,
  unitCost: _cost,
  averageAfter: _average,
  ...row
}: StockCardRow) => ({
  ...row,
  date: wibCalendarDay(at),
});

/** TASK-304 (specs/design.md 5.41, REQ-INV-007, REQ-INV-008, DEC-180): the stock card of a part. */
export class StockCardService {
  constructor(private readonly unitOfWork: UnitOfWork<StockCardGateways>) {}

  list(actor: Actor, partId: number, query: StockCardQuery): Promise<StockCardsResponse> {
    this.assertReader(actor);
    const { page, pageSize } = query;
    return this.unitOfWork.run(async ({ parts, stockCards }) => {
      const part = await parts.findById(partId);
      if (!part) throw new PartNotFoundError();
      const { total, rows } = await stockCards.page(part.sku, periodOf(query), {
        offset: (page - 1) * pageSize,
        limit: pageSize,
      });
      return {
        cards: rows.map(cardOf),
        pagination: {
          page,
          pageSize,
          total,
          totalPages: Math.max(1, Math.ceil(total / pageSize)),
        },
      };
    });
  }

  private assertReader(actor: Actor): void {
    if (!actor.capabilities.has('inventory.manage')) {
      throw new ActionRefusedError('stock cards', NOT_ALLOWED);
    }
  }
}
