import {
  STOCK_CARD_FIRST_COLUMNS,
  STOCK_CARD_MESSAGES,
  STOCK_TX_TYPES,
  type StockCardExportQuery,
} from '@bmi/shared';
import ExcelJS from 'exceljs';
import pg from 'pg';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { StockCardService } from '../../../src/core/inventory/stock-card-service.js';
import type { Actor } from '../../../src/core/iam/actions.js';
import { stockCardGateways } from '../../../src/infra/db/stock-card-gateways.js';
import { DrizzleUnitOfWork } from '../../../src/infra/db/unit-of-work.js';
import { ExcelJsSpreadsheetWriter } from '../../../src/infra/files/exceljs-spreadsheet-writer.js';
import { PART_MESSAGES } from '../../../src/ports/parts.js';
import { testPool } from '../harness/database.js';
import { refusal } from './receipt-harness.js';
import { startStockCards, type StockCards } from './stock-card-harness.js';

// TASK-304 (specs/design.md 5.41, REQ-INV-008, DEC-180): the thirteen worked examples of the note.

let cards: StockCards;
let p: { id: number; sku: string };

beforeAll(async () => {
  cards = await startStockCards();
  p = await cards.example();
});
afterEach(() => {
  process.env['TZ'] = 'UTC';
  vi.restoreAllMocks();
});

const ALL_TYPES = STOCK_TX_TYPES.join(',');
const FIRST_COLUMNS = STOCK_CARD_FIRST_COLUMNS.join(',');
const ask = (change: Record<string, string | number> = {}, who = 'warehouse') => {
  const query = new URLSearchParams({
    types: ALL_TYPES,
    columns: FIRST_COLUMNS,
    format: 'xlsx',
    ...Object.fromEntries(Object.entries(change).map(([name, value]) => [name, String(value)])),
  });
  return cards.call(who, 'GET', `/stock-cards/export?${query}`);
};
const ofP = (change: Record<string, string | number> = {}) =>
  ask({ scope: 'part', partId: p.id, ...change });

const open = async (body: ArrayBuffer) => {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(body);
  return book;
};
const bookOf = async (response: Response) => {
  expect(response.status).toBe(200);
  return open(await response.arrayBuffer());
};
/** Every row of a sheet under its header, empty cells as null. */
const rowsOf = (book: ExcelJS.Workbook, name: string): unknown[][] => {
  const sheet = book.getWorksheet(name);
  if (!sheet) throw new Error(`No sheet ${name}`);
  return Array.from({ length: sheet.rowCount - 1 }, (_, row) =>
    Array.from({ length: sheet.columnCount }, (_, cell) => sheet.getCell(row + 2, cell + 1).value),
  );
};
/** Type, document, in, out and balance: what the worked examples say. */
const brief = (rows: unknown[][]) => rows.map((row) => [row[4], row[5], row[8], row[9], row[10]]);
const opening = (balance: number) => ['Opening balance of the period', null, null, null, balance];
const closing = (balance: number) => ['Closing balance of the period', null, null, null, balance];
const CARDS = [
  ['GR', 'GR-1', 10, null, 10],
  ['GI', 'GI-1', null, 2, 8],
  ['GRC', 'GRC-1', null, 1, 7],
  ['GRC', 'GRC-2', null, null, 7],
  ['GIR', 'GI-2', 1, null, 8],
];
const logged = async () => {
  const { rows } = await testPool().query(
    `SELECT user_id::int, export_type, file_format, parameters FROM export_logs ORDER BY id`,
  );
  return rows;
};
const summaryOf = (book: ExcelJS.Workbook, sku: string) =>
  rowsOf(book, 'Summary').find((row) => row[0] === sku);

async function examplesOneToFive() {
  const asked = async (change: Record<string, string>) =>
    brief(rowsOf(await bookOf(await ofP(change)), p.sku));
  expect(await asked({})).toEqual([opening(0), ...CARDS, closing(8)]);
  expect(await asked({ from: '2026-12-01' })).toEqual([opening(10), ...CARDS.slice(1), closing(8)]);
  expect(await asked({ from: '2026-12-01', to: '2026-12-05' })).toEqual([
    opening(10),
    ...CARDS.slice(1, 4),
    closing(7),
  ]);
  const still = { from: '2026-12-06', to: '2026-12-09' };
  expect(await asked(still)).toEqual([opening(7), closing(7)]);
  const all = await bookOf(await ask({ scope: 'all', ...still }));
  expect(all.getWorksheet(p.sku)).toBeUndefined();
  expect(summaryOf(all, p.sku)).toEqual([p.sku, p.sku, null, 'pcs', 7, 0, 0, 7]);
}

describe('REQ-INV-008 export of the stock card', () => {
  it('REQ-INV-008 examples 1 to 5: the period, the balances and the sheets', examplesOneToFive);

  it('REQ-INV-008 NFR-14 examples 1 to 5 are the same when the API runs in WIB', async () => {
    process.env['TZ'] = 'Asia/Jakarta';
    await examplesOneToFive();
  });

  it('REQ-INV-008 examples 6 and 7: fewer types leave the balances true', async () => {
    const issues = await bookOf(await ofP({ types: 'GI' }));
    expect(brief(rowsOf(issues, p.sku))).toEqual([
      ['Opening balance of the period (only GI below)', null, null, null, 0],
      CARDS[1],
      closing(8),
    ]);
    const openings = await bookOf(await ask({ scope: 'all', types: 'OB' }));
    expect(openings.getWorksheet(p.sku)).toBeUndefined();
    expect(summaryOf(openings, p.sku)).toEqual([p.sku, p.sku, null, 'pcs', 0, 11, 3, 8]);
  });

  it('REQ-INV-008 DEC-74 names the file and logs who exported what', async () => {
    const xlsx = await ofP({ from: '2026-12-01', to: '2026-12-05' });
    expect(xlsx.headers.get('content-type')).toContain('spreadsheetml.sheet');
    expect(xlsx.headers.get('content-disposition')).toBe(
      `attachment; filename="stock-card-${p.sku}-2026-12-14.xlsx"`,
    );
    const period = { from: '2026-12-01', to: '2026-12-05' };
    expect((await logged()).at(-1)).toEqual({
      user_id: cards.warehouseId,
      export_type: 'stock_card',
      file_format: 'xlsx',
      parameters: {
        scope: 'part',
        sku: p.sku,
        ...period,
        types: [...STOCK_TX_TYPES],
        columns: [...STOCK_CARD_FIRST_COLUMNS],
      },
    });
    const csv = await ask({ scope: 'all', format: 'csv', types: 'GI', columns: '' });
    expect(csv.headers.get('content-disposition')).toBe(
      'attachment; filename="stock-card-all-2026-12-14.csv"',
    );
    // Response.text() drops the byte order mark that Excel needs.
    expect(new TextDecoder('utf-8', { ignoreBOM: true }).decode(await csv.arrayBuffer())).toBe(
      [
        '﻿SKU,Part,Unit,Date,Type,Balance',
        `${p.sku},${p.sku},pcs,,Opening balance of the period (only GI below),0`,
        `${p.sku},${p.sku},pcs,2026-12-01,GI,8`,
        `${p.sku},${p.sku},pcs,,Closing balance of the period,8`,
        '',
      ].join('\r\n'),
    );
    expect((await logged()).at(-1)).toMatchObject({
      file_format: 'csv',
      parameters: { scope: 'all', types: ['GI'], columns: [] },
    });
  });

  it('REQ-INV-008 the numbers are numbers, and the costs come when asked', async () => {
    const sku = await cards.part({ unit: 'L' });
    await cards.receive(sku, '2.5', '2026-12-02 08:00', 'GR-L', '48500.5555');
    const { id } = await cards.stockOf(sku);
    const columns = 'in,unitCost,averageCost';
    const book = await bookOf(await ask({ scope: 'part', partId: id, columns }));
    expect(rowsOf(book, sku)[1]?.slice(2)).toEqual([
      'L',
      '2026-12-02',
      'GR',
      2.5,
      2.5,
      48500.5555,
      48500.5555,
    ]);
    const text = await (await ask({ scope: 'part', partId: id, columns, format: 'csv' })).text();
    expect(text.split('\r\n')[2]).toBe(
      `${sku},${sku},L,2026-12-02,GR,2.5,2.5,48500.5555,48500.5555`,
    );
  });

  it('REQ-INV-008 example 11: the names of the sheets fit Excel', async () => {
    const long = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ-1234';
    const named = ['SUMMARY', `${long}AAAAAAAAA`, `${long}BBBBBBBBB`];
    for (const sku of named) {
      await testPool().query(
        `INSERT INTO parts_catalog (sku, part_name, unit, category) VALUES ($1, $1, 'pcs', 'Names')`,
        [sku],
      );
      await cards.receive(sku, '1', '2026-12-03 08:00', 'GR-N');
    }
    const book = await bookOf(await ask({ scope: 'category', category: 'Names' }));
    expect(book.worksheets.map((sheet) => sheet.name)).toEqual([
      'Summary',
      long,
      `${long.slice(0, 29)}-2`,
      'SUMMARY-2',
    ]);
  });

  it('REQ-INV-008 example 12: a name that looks like a formula is text; inactive parts are in', async () => {
    const sku = await cards.part();
    await cards.receive(sku, '1', '2026-12-03 08:00', 'GR-F');
    await testPool().query(
      `UPDATE parts_catalog SET part_name = '=1+1', category = 'Formula', is_active = false WHERE sku = $1`,
      [sku],
    );
    const scope = { scope: 'category', category: 'Formula' };
    const book = await bookOf(await ask(scope));
    expect(rowsOf(book, sku).map((row) => row[1])).toEqual(['=1+1', '=1+1', '=1+1']);
    expect(summaryOf(book, sku)?.[1]).toBe('=1+1');
    const csv = await ask({ ...scope, format: 'csv' });
    expect(csv.headers.get('content-disposition')).toBe(
      'attachment; filename="stock-card-category-2026-12-14.csv"',
    );
    expect(await csv.text()).toContain(`${sku},'=1+1,pcs,`);
  });

  it('REQ-INV-008 examples 8 and 9: at most 10.000 movements of the chosen types', async () => {
    const sku = await cards.part();
    const { id } = await cards.stockOf(sku);
    // SA and OB need no line of a document; 4 of the first 10.000 are OB.
    const fill = async (first: number, last: number) => {
      await testPool().query(
        `WITH filled AS (
           INSERT INTO stock_cards (sku, transaction_type, reference_doc_id, qty_in, balance_after,
             unit_cost, average_after, user_id, tx_at)
           SELECT $1, (CASE WHEN n <= 4 THEN 'OB' ELSE 'SA' END)::stock_tx_t, 'SA-' || n, 1, n,
             100, 100, $2, '2026-12-01 03:00'
           FROM generate_series($3::int, $4::int) AS n ORDER BY n
         )
         UPDATE parts_catalog SET stock_qty = $4, average_cost = 100 WHERE sku = $1`,
        [sku, cards.warehouseId, first, last],
      );
    };
    const csv = { scope: 'part', partId: id, format: 'csv' };
    await fill(1, 10_000);
    const most = await ask(csv);
    expect(most.status).toBe(200);
    expect((await most.text()).split('\r\n')).toHaveLength(10_004);

    await fill(10_001, 10_001);
    const before = (await logged()).length;
    expect(await refusal(await ask(csv))).toEqual([400, STOCK_CARD_MESSAGES.tooLarge]);
    expect(await logged()).toHaveLength(before);
    const few = await ask({ ...csv, types: 'OB' });
    expect((await few.text()).trimEnd().split('\r\n')).toHaveLength(7);
  }, 120_000);

  it('REQ-INV-008 example 13: refuses an unknown part or category, a wrong form and another role', async () => {
    const before = (await logged()).length;
    expect(await refusal(await ask({ scope: 'category', category: 'Nothing' }))).toEqual([
      404,
      STOCK_CARD_MESSAGES.noCategory,
    ]);
    expect(await refusal(await ask({ scope: 'part', partId: 999_999 }))).toEqual([
      404,
      PART_MESSAGES.notFound,
    ]);
    expect((await ofP({ from: '2026-13-01' })).status).toBe(400);
    expect((await ofP({ types: '' })).status).toBe(400);
    expect((await ask({ scope: 'all' }, 'planner')).status).toBe(403);
    expect(await logged()).toHaveLength(before);
  });

  it('REQ-INV-008 example 10: the balances and the rows are of one moment', async () => {
    const sku = await cards.part();
    await cards.receive(sku, '3', '2026-12-02 08:00', 'GR-FIRST');
    const { id } = await cards.stockOf(sku);
    // Between the two queries a receipt is posted and the user signs in somewhere else.
    const between = async () => {
      await cards.receive(sku, '5', '2026-12-02 09:00', 'GR-LATE');
      await testPool().query(
        `UPDATE users SET failed_logins = failed_logins + 1, updated_at = now() WHERE id = $1`,
        [cards.warehouseId],
      );
    };
    const service = new StockCardService(
      new DrizzleUnitOfWork(testPool(), stockCardGateways),
      new DrizzleUnitOfWork(
        testPool(),
        (tx) => {
          const gateways = stockCardGateways(tx);
          const { stockCards } = gateways;
          return {
            ...gateways,
            stockCards: {
              page: stockCards.page.bind(stockCards),
              parts: stockCards.parts.bind(stockCards),
              totals: stockCards.totals.bind(stockCards),
              rows: async (...args) => {
                await between();
                return stockCards.rows(...args);
              },
            },
          };
        },
        'repeatable read',
      ),
      cards.clock,
      new ExcelJsSpreadsheetWriter(),
    );
    const actor = {
      user: { id: cards.warehouseId },
      capabilities: new Set(['inventory.manage']),
      systemMode: 'Live',
    } as unknown as Actor;
    const query: StockCardExportQuery = {
      scope: 'part',
      partId: id,
      types: [...STOCK_TX_TYPES],
      columns: [...STOCK_CARD_FIRST_COLUMNS],
      format: 'xlsx',
    };
    const before = (await logged()).length;
    const file = await service.export(actor, query);
    const first = ['GR', 'GR-FIRST', 3, null, 3];
    expect(brief(rowsOf(await open(new Uint8Array(file.body).buffer), sku))).toEqual([
      opening(0),
      first,
      closing(3),
    ]);
    expect(await logged()).toHaveLength(before + 1);

    // The route reads one state too, and has the receipt that was posted meanwhile.
    const sent = vi.spyOn(pg.Client.prototype, 'query');
    const next = await bookOf(await ask({ scope: 'part', partId: id }));
    expect(JSON.stringify(sent.mock.calls.map(([statement]) => statement))).toMatch(
      /repeatable read/i,
    );
    expect(brief(rowsOf(next, sku))).toEqual([
      opening(0),
      first,
      ['GR', 'GR-LATE', 5, null, 8],
      closing(8),
    ]);
  });
});
