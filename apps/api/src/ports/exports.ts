/** The exports of Release 1 (DEC-74): the Audit log and the stock card. */
export type ExportFormat = 'csv' | 'xlsx';

/** §9.12 export_logs: append only. */
export interface ExportLogEntry {
  userId: number;
  exportType: 'audit_log' | 'stock_card';
  parameters: Record<string, unknown>;
  fileFormat: ExportFormat;
}

export interface ExportLogGateway {
  write(entry: ExportLogEntry): Promise<void>;
}

/** Text stays text, also when it starts like a formula; a number can be added in the spreadsheet. */
export type Cell = string | number | null;

export interface Sheet {
  name: string;
  header: readonly string[];
  rows: readonly (readonly Cell[])[];
}

/** DEC-131: the xlsx file of an export; the core never imports the spreadsheet library. */
export interface SpreadsheetWriter {
  xlsx(sheets: readonly Sheet[]): Promise<Uint8Array>;
}

export interface ExportFile {
  fileName: string;
  contentType: string;
  body: Uint8Array;
}

export const EXPORT_CONTENT_TYPES: Readonly<Record<ExportFormat, string>> = {
  csv: 'text/csv; charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};
