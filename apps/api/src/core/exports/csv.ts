const FORMULA_START = /^[=+\-@\t\r]/;

/** DEC-74: one CSV cell; a cell that a spreadsheet would read as a formula is written as text. */
function csvCell(value: string): string {
  const text = FORMULA_START.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** DEC-74: RFC 4180 with CRLF, UTF-8 with a BOM so a spreadsheet reads the accents. */
export function toCsv(header: readonly string[], rows: readonly (readonly string[])[]): string {
  const lines = [header, ...rows].map((cells) => cells.map(csvCell).join(','));
  return `﻿${lines.join('\r\n')}\r\n`;
}
