import {
  STOCK_CARD_COLUMN_LABELS,
  STOCK_TX_TYPES,
  wibCalendarDay,
  type StockCardColumn,
  type StockCardExportQuery,
} from '@bmi/shared';
import type { Cell, Sheet } from '../../ports/exports.js';
import type { StockCardPart, StockCardRow, StockTotals } from '../../ports/stock-cards.js';
import { toCsv } from '../exports/csv.js';

/** TASK-304 (specs/design.md 5.41, REQ-INV-008, DEC-180): what the file of the export holds. */

export interface ExportedPart {
  part: StockCardPart;
  totals: StockTotals;
  /** The movements of the chosen types in the period, oldest first. */
  rows: readonly StockCardRow[];
}

/** A NUMERIC of at most 14 digits, which a JavaScript number holds without a loss. */
const amount = (stored: string): number => Number(stored);
/** In and Out are empty when nothing moved, as on the screen. */
const moved = (stored: string): Cell => amount(stored) || null;

interface Column {
  label: string;
  /** Null for a column that is always in the file. */
  choice: StockCardColumn | null;
  movement(row: StockCardRow, part: StockCardPart): Cell;
  /** The opening and the closing balance fill the fixed columns only. */
  balance?(line: BalanceLine, part: StockCardPart): Cell;
}
interface BalanceLine {
  date: string | null;
  label: string;
  balance: string;
}

const fixed = (
  label: string,
  movement: Column['movement'],
  balance: NonNullable<Column['balance']>,
): Column => ({ label, choice: null, movement, balance });
const chosen = (choice: StockCardColumn, movement: Column['movement']): Column => ({
  label: STOCK_CARD_COLUMN_LABELS[choice],
  choice,
  movement,
});

const COLUMNS: readonly Column[] = [
  fixed(
    'SKU',
    (_row, part) => part.sku,
    (_line, part) => part.sku,
  ),
  fixed(
    'Part',
    (_row, part) => part.name,
    (_line, part) => part.name,
  ),
  fixed(
    'Unit',
    (_row, part) => part.unit,
    (_line, part) => part.unit,
  ),
  fixed(
    'Date',
    (row) => wibCalendarDay(row.at),
    (line) => line.date,
  ),
  fixed(
    'Type',
    (row) => row.type,
    (line) => line.label,
  ),
  chosen('document', (row) => row.documentNumber),
  chosen('spk', (row) => row.spk?.number ?? null),
  chosen('vehicle', (row) => row.vehicle?.plate ?? null),
  chosen('in', (row) => moved(row.qtyIn)),
  chosen('out', (row) => moved(row.qtyOut)),
  fixed(
    'Balance',
    (row) => amount(row.balanceAfter),
    (line) => amount(line.balance),
  ),
  chosen('unitCost', (row) => amount(row.unitCost)),
  chosen('averageCost', (row) => amount(row.averageAfter)),
  chosen('user', (row) => row.userName),
];

const SUMMARY = 'Summary';
const SUMMARY_HEADER = ['SKU', 'Part', 'Category', 'Unit', 'Opening', 'In', 'Out', 'Closing'];
const SHEET_NAME_MAX = 31;
/** Excel keeps History for itself; Summary is the first sheet of this file. */
const TAKEN_NAMES = [SUMMARY, 'History'];

/** One name for each SKU that Excel accepts: at most 31 characters, different without capitals. */
export function sheetNames(skus: readonly string[]): string[] {
  const used = new Set(TAKEN_NAMES.map((name) => name.toLowerCase()));
  return skus.map((sku) => {
    let name = sku.slice(0, SHEET_NAME_MAX);
    for (let n = 2; used.has(name.toLowerCase()); n += 1) {
      const suffix = `-${n}`;
      name = sku.slice(0, SHEET_NAME_MAX - suffix.length) + suffix;
    }
    used.add(name.toLowerCase());
    return name;
  });
}

const columnsOf = ({ columns }: StockCardExportQuery) =>
  COLUMNS.filter(({ choice }) => choice === null || columns.includes(choice));

/** A part by itself is always shown; among others only when it moved (DEC-180 (2)). */
const shown = (parts: readonly ExportedPart[], { scope }: StockCardExportQuery) =>
  parts.filter(({ rows }) => scope === 'part' || rows.length > 0);

function rowsOf({ part, totals, rows }: ExportedPart, query: StockCardExportQuery): Cell[][] {
  const columns = columnsOf(query);
  const balance = (line: BalanceLine) =>
    columns.map((column) => column.balance?.(line, part) ?? null);
  // With some types off the rows do not add up, so the file says which ones it holds.
  const only =
    query.types.length < STOCK_TX_TYPES.length ? ` (only ${query.types.join(', ')} below)` : '';
  return [
    balance({
      date: query.from ?? null,
      label: `Opening balance of the period${only}`,
      balance: totals.opening,
    }),
    ...rows.map((row) => columns.map((column) => column.movement(row, part))),
    balance({
      date: query.to ?? null,
      label: 'Closing balance of the period',
      balance: totals.closing,
    }),
  ];
}

/** One sheet for each part; more than one part starts with the Summary of all of them. */
export function stockCardSheets(
  parts: readonly ExportedPart[],
  query: StockCardExportQuery,
): Sheet[] {
  const header = columnsOf(query).map(({ label }) => label);
  const listed = shown(parts, query);
  const names = sheetNames(listed.map(({ part }) => part.sku));
  const cards = listed.map((exported, index) => ({
    name: names[index] ?? exported.part.sku,
    header,
    rows: rowsOf(exported, query),
  }));
  if (query.scope === 'part') return cards;
  const summary = parts.map(({ part, totals }) => [
    part.sku,
    part.name,
    part.category,
    part.unit,
    amount(totals.opening),
    amount(totals.qtyIn),
    amount(totals.qtyOut),
    amount(totals.closing),
  ]);
  return [{ name: SUMMARY, header: SUMMARY_HEADER, rows: summary }, ...cards];
}

/** One table for every part, with plain numbers (DEC-180 (6)). */
export function stockCardCsv(parts: readonly ExportedPart[], query: StockCardExportQuery): string {
  return toCsv(
    columnsOf(query).map(({ label }) => label),
    shown(parts, query)
      .flatMap((exported) => rowsOf(exported, query))
      .map((cells) => cells.map((cell) => (cell === null ? '' : String(cell)))),
  );
}
