import ExcelJS from 'exceljs';
import type { Sheet, SpreadsheetWriter } from '../../ports/exports.js';

/** DEC-131: the one spreadsheet library, behind SpreadsheetWriter. */
export class ExcelJsSpreadsheetWriter implements SpreadsheetWriter {
  async xlsx(sheets: readonly Sheet[]): Promise<Uint8Array> {
    const book = new ExcelJS.Workbook();
    for (const { name, header, rows } of sheets) {
      const page = book.addWorksheet(name);
      page.addRow([...header]).font = { bold: true };
      for (const row of rows) page.addRow([...row]);
      page.columns.forEach((column) => {
        column.width = 20;
      });
    }
    return new Uint8Array(await book.xlsx.writeBuffer());
  }
}
