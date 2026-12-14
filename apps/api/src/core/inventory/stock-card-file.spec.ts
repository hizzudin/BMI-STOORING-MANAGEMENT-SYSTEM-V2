import { STOCK_CARD_FIRST_COLUMNS, STOCK_TX_TYPES, type StockCardExportQuery } from '@bmi/shared';
import { describe, expect, it } from 'vitest';
import type { StockCardRow } from '../../ports/stock-cards.js';
import { sheetNames, stockCardCsv, stockCardSheets, type ExportedPart } from './stock-card-file.js';

// TASK-304 (specs/design.md 5.41, REQ-INV-008, DEC-180): the file of the export, without a database.

const all: StockCardExportQuery = {
  scope: 'all',
  types: [...STOCK_TX_TYPES],
  columns: [...STOCK_CARD_FIRST_COLUMNS],
  format: 'xlsx',
};
const one: StockCardExportQuery = { ...all, scope: 'part', partId: 1 };

const row = (change: Partial<StockCardRow>): StockCardRow => ({
  id: 1,
  sku: 'P',
  at: new Date('2026-11-30T16:30:00Z'),
  type: 'GR',
  documentNumber: 'GR-1',
  spk: null,
  vehicle: null,
  qtyIn: '0.00',
  qtyOut: '0.00',
  balanceAfter: '10.00',
  unitCost: '100.0000',
  averageAfter: '100.0000',
  userName: 'Andi',
  ...change,
});
const issue = row({
  id: 2,
  at: new Date('2026-11-30T17:10:00Z'),
  type: 'GI',
  documentNumber: 'GI-1',
  spk: { id: 5, number: 'SPK-1' },
  vehicle: { id: 7, plate: 'B 9012 KX' },
  qtyOut: '2.00',
  balanceAfter: '8.00',
  unitCost: '48500.5555',
});
const priceOnly = row({
  id: 4,
  at: new Date('2026-12-05T08:00:00Z'),
  type: 'GRC',
  documentNumber: 'GRC-2',
  balanceAfter: '8.00',
});

const part = (
  sku: string,
  rows: StockCardRow[],
  change: Partial<ExportedPart> = {},
): ExportedPart => ({
  part: { id: 1, sku, name: `Name ${sku}`, category: 'Oil', unit: 'pcs' },
  totals: { opening: '10.00', qtyIn: '0', qtyOut: '2.00', closing: '8.00', movements: rows.length },
  rows,
  ...change,
});

describe('REQ-INV-008 the table of the export', () => {
  it('REQ-INV-008 starts with the opening balance and ends with the closing balance', () => {
    const [sheet] = stockCardSheets([part('P', [issue, priceOnly])], {
      ...one,
      from: '2026-12-01',
      to: '2026-12-05',
    });
    expect(sheet?.name).toBe('P');
    expect(sheet?.header).toEqual([
      'SKU',
      'Part',
      'Unit',
      'Date',
      'Type',
      'Document',
      'SPK',
      'Vehicle',
      'In',
      'Out',
      'Balance',
      'User',
    ]);
    const fixed = ['P', 'Name P', 'pcs'];
    const empty = [null, null, null, null, null];
    expect(sheet?.rows).toEqual([
      [...fixed, '2026-12-01', 'Opening balance of the period', ...empty, 10, null],
      [...fixed, '2026-12-01', 'GI', 'GI-1', 'SPK-1', 'B 9012 KX', null, 2, 8, 'Andi'],
      [...fixed, '2026-12-05', 'GRC', 'GRC-2', null, null, null, null, 8, 'Andi'],
      [...fixed, '2026-12-05', 'Closing balance of the period', ...empty, 8, null],
    ]);
  });

  it('REQ-INV-008 without a period the balance rows have no date', () => {
    const [sheet] = stockCardSheets([part('P', [issue])], one);
    expect([sheet?.rows[0]?.[3], sheet?.rows.at(-1)?.[3]]).toEqual([null, null]);
  });

  it('REQ-INV-008 DEC-180 the columns are the chosen ones, the costs before the user', () => {
    const none = stockCardSheets([part('P', [issue])], { ...one, columns: [] })[0];
    expect(none?.header).toEqual(['SKU', 'Part', 'Unit', 'Date', 'Type', 'Balance']);
    expect(none?.rows[1]).toEqual(['P', 'Name P', 'pcs', '2026-12-01', 'GI', 8]);
    const costs = stockCardSheets([part('P', [issue])], {
      ...one,
      columns: ['user', 'unitCost', 'averageCost'],
    })[0];
    expect(costs?.header.slice(5)).toEqual(['Balance', 'Unit cost', 'Average cost', 'User']);
    expect(costs?.rows[1]?.slice(5)).toEqual([8, 48500.5555, 100, 'Andi']);
  });

  it('REQ-INV-008 with fewer types the file names the types it holds', () => {
    const [sheet] = stockCardSheets([part('P', [issue])], { ...one, types: ['GI', 'GIR'] });
    expect(sheet?.rows[0]?.[4]).toBe('Opening balance of the period (only GI, GIR below)');
  });
});

describe('REQ-INV-008 the sheets and the CSV', () => {
  const moved = part('A', [issue]);
  const still = part('B', [], {
    totals: { opening: '7.50', qtyIn: '0', qtyOut: '0', closing: '7.50', movements: 0 },
  });

  it('REQ-INV-008 DEC-180 a part without a movement is only in the Summary', () => {
    const sheets = stockCardSheets([moved, still], all);
    expect(sheets.map((sheet) => sheet.name)).toEqual(['Summary', 'A']);
    expect(sheets[0]).toEqual({
      name: 'Summary',
      header: ['SKU', 'Part', 'Category', 'Unit', 'Opening', 'In', 'Out', 'Closing'],
      rows: [
        ['A', 'Name A', 'Oil', 'pcs', 10, 0, 2, 8],
        ['B', 'Name B', 'Oil', 'pcs', 7.5, 0, 0, 7.5],
      ],
    });
  });

  it('REQ-INV-008 DEC-180 a part exported by itself always has its sheet', () => {
    const sheets = stockCardSheets([still], one);
    expect(sheets.map((sheet) => sheet.name)).toEqual(['B']);
    expect(sheets[0]?.rows).toHaveLength(2);
    expect(stockCardCsv([still], one).split('\r\n')).toHaveLength(4);
  });

  it('REQ-INV-008 the CSV is one table with plain numbers and no formula', () => {
    const text = stockCardCsv(
      [
        part('A', [issue], {
          part: { id: 1, sku: 'A', name: '=1+1', category: null, unit: 'L' },
          totals: {
            opening: '2.50',
            qtyIn: '0',
            qtyOut: '2.00',
            closing: '85000.00',
            movements: 1,
          },
        }),
        still,
      ],
      { ...all, format: 'csv', columns: ['out', 'unitCost'] },
    );
    expect(text).toBe(
      [
        '﻿SKU,Part,Unit,Date,Type,Out,Balance,Unit cost',
        "A,'=1+1,L,,Opening balance of the period,,2.5,",
        "A,'=1+1,L,2026-12-01,GI,2,8,48500.5555",
        "A,'=1+1,L,,Closing balance of the period,,85000,",
        '',
      ].join('\r\n'),
    );
  });

  it('REQ-INV-008 sheet names fit Excel and are never the same', () => {
    const long = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ-12345';
    expect(sheetNames(['SUMMARY', 'HISTORY', `${long}678`, `${long}999`])).toEqual([
      'SUMMARY-2',
      'HISTORY-2',
      'ABCDEFGHIJKLMNOPQRSTUVWXYZ-1234',
      'ABCDEFGHIJKLMNOPQRSTUVWXYZ-12-2',
    ]);
    const many = sheetNames(Array.from({ length: 12 }, (_, n) => `${long}${n}`));
    expect(new Set(many.map((name) => name.toLowerCase())).size).toBe(12);
    expect(many.every((name) => name.length <= 31)).toBe(true);
    expect(sheetNames(['SUMMARY-2', 'SUMMARY'])).toEqual(['SUMMARY-2', 'SUMMARY-3']);
  });
});
