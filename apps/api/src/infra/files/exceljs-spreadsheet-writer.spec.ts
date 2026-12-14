import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { ExcelJsSpreadsheetWriter } from './exceljs-spreadsheet-writer.js';

// TASK-304 (specs/design.md 5.41, REQ-INV-008, DEC-74): the xlsx file of every export.
describe('REQ-INV-008 spreadsheet writer', () => {
  it('writes each sheet with numbers as numbers, text as text and null as an empty cell', async () => {
    const file = await new ExcelJsSpreadsheetWriter().xlsx([
      { name: 'Summary', header: ['SKU', 'Closing'], rows: [['A-1', 2.5]] },
      { name: 'A-1', header: ['Part', 'In'], rows: [['=1+1', null]] },
    ]);

    const book = new ExcelJS.Workbook();
    await book.xlsx.load(file as unknown as ExcelJS.Buffer);
    expect(book.worksheets.map((sheet) => sheet.name)).toEqual(['Summary', 'A-1']);
    const [summary, card] = book.worksheets;
    expect(summary?.getRow(1).getCell(1).font.bold).toBe(true);
    expect(summary?.getRow(2).getCell(2).value).toBe(2.5);
    expect(card?.getRow(2).getCell(1).type).toBe(ExcelJS.ValueType.String);
    expect(card?.getRow(2).getCell(1).value).toBe('=1+1');
    expect(card?.getRow(2).getCell(2).value).toBeNull();
  });
});
