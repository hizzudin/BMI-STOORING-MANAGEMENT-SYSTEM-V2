import {
  addWibDays,
  STOCK_CARD_EXPORT_MAX,
  wibCalendarDay,
  wibDayStart,
  type StockCardExportQuery,
  type StockCardQuery,
  type StockCardsResponse,
} from '@bmi/shared';
import type { ClockPort } from '../../ports/clock.js';
import {
  EXPORT_CONTENT_TYPES,
  type ExportFile,
  type SpreadsheetWriter,
} from '../../ports/exports.js';
import { PartNotFoundError } from '../../ports/parts.js';
import {
  StockCategoryNotFoundError,
  StockExportTooLargeError,
  type StockCardGateways,
  type StockCardPart,
  type StockCardRow,
  type StockPeriod,
  type StockTotals,
} from '../../ports/stock-cards.js';
import type { UnitOfWork } from '../../ports/unit-of-work.js';
import { ActionRefusedError, NOT_ALLOWED, type Actor } from '../iam/actions.js';
import { stockCardCsv, stockCardSheets, type ExportedPart } from './stock-card-file.js';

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

/** Each part with its balances and its own rows. */
function exportedParts(
  parts: readonly StockCardPart[],
  totals: ReadonlyMap<string, StockTotals>,
  rows: readonly StockCardRow[],
): ExportedPart[] {
  const bySku = new Map<string, StockCardRow[]>(parts.map(({ sku }) => [sku, []]));
  for (const row of rows) bySku.get(row.sku)?.push(row);
  return parts.map((part) => {
    const balances = totals.get(part.sku);
    if (!balances) throw new Error(`No totals for ${part.sku}`);
    return { part, totals: balances, rows: bySku.get(part.sku) ?? [] };
  });
}

/** TASK-304 (specs/design.md 5.41, REQ-INV-007, REQ-INV-008, DEC-180): the stock card of a part. */
export class StockCardService {
  constructor(
    private readonly unitOfWork: UnitOfWork<StockCardGateways>,
    /** Reads one state in all its queries: the balances and the rows are of one moment. */
    private readonly snapshot: UnitOfWork<StockCardGateways>,
    private readonly clock: ClockPort,
    private readonly spreadsheet: SpreadsheetWriter,
  ) {}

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

  /** REQ-INV-008: the file, logged in export_logs (DEC-74); a refused export is not logged. */
  export(actor: Actor, query: StockCardExportQuery): Promise<ExportFile> {
    this.assertReader(actor);
    const { scope, partId, category, from, to, types, columns, format } = query;
    const period = periodOf(query);
    return this.snapshot.run(async ({ stockCards, exportLogs }) => {
      const parts = await stockCards.parts({
        ...(partId === undefined ? {} : { partId }),
        ...(category === undefined ? {} : { category }),
      });
      if (scope === 'part' && parts.length === 0) throw new PartNotFoundError();
      if (scope === 'category' && parts.length === 0) throw new StockCategoryNotFoundError();

      const skus = parts.map(({ sku }) => sku);
      const totals = await stockCards.totals(skus, period, types);
      const movements = [...totals.values()].reduce((sum, part) => sum + part.movements, 0);
      if (movements > STOCK_CARD_EXPORT_MAX) throw new StockExportTooLargeError();

      const body = await this.file(
        exportedParts(parts, totals, await stockCards.rows(skus, period, types)),
        query,
      );
      const [part] = parts;
      await exportLogs.write({
        userId: actor.user.id,
        exportType: 'stock_card',
        fileFormat: format,
        parameters: {
          scope,
          ...(scope === 'part' ? { sku: part?.sku } : {}),
          ...(category === undefined ? {} : { category }),
          ...(from ? { from } : {}),
          ...(to ? { to } : {}),
          types,
          columns,
        },
      });
      const subject = scope === 'part' ? part?.sku : scope;
      return {
        fileName: `stock-card-${subject}-${this.clock.wibToday()}.${format}`,
        contentType: EXPORT_CONTENT_TYPES[format],
        body,
      };
    });
  }

  private async file(
    parts: readonly ExportedPart[],
    query: StockCardExportQuery,
  ): Promise<Uint8Array> {
    return query.format === 'csv'
      ? new TextEncoder().encode(stockCardCsv(parts, query))
      : this.spreadsheet.xlsx(stockCardSheets(parts, query));
  }

  private assertReader(actor: Actor): void {
    if (!actor.capabilities.has('inventory.manage')) {
      throw new ActionRefusedError('stock cards', NOT_ALLOWED);
    }
  }
}
