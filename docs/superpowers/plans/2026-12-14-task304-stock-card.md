# TASK-304 Stock card and its export: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Warehouse Manager reads the stock card of any part and exports it as xlsx or CSV, and tests prove that stock changes only through a document.

**Architecture:** One `StockCardService` behind a `StockCardGateway` port reads the ledger; it writes only `export_logs`. The export runs in its own unit of work with REPEATABLE READ. Building the table and the sheets is pure code in `core/`. The export ports and the CSV code of the Audit log move to a shared place; on the web only the behaviour of an export is shared.

**Tech Stack:** NestJS, Drizzle, PostgreSQL, Zod, ExcelJS, Next.js, Vitest, Playwright.

**Spec:** `specs/design.md` §5.41 (approved by the owner on 2026-12-14 after the independent review, with points (a) to (f)); DEC-180 in `PRD.md`; REQ-INV-006 to REQ-INV-008 in `docs/prd/areas/4.13-inv.md`; the artboards `Design Artifact/inventory/{StockCard,StockCardExport}.html`.

## Global constraints

- Every route needs `inventory.manage`. Buttons come from `allowedActions`, links from `spk.view` and `vehicle.view`, never from a role name.
- Order is the card `id`. A period bound is built with `gte` or `lt` on the Drizzle column, never a `Date` in a raw `sql` template.
- Quantities and costs are added in PostgreSQL or with big.js; a JavaScript number appears only as the value of an xlsx cell.
- `core/**` imports only `ports/` and `@bmi/shared`. No migration, no new dependency.
- The files of the Audit log and the monthly archive, and the look of the Audit log, do not change: their tests pass without an edit of an expectation.
- Screen text is English, numbers Indonesian, dates `YYYY-MM-DD`. Files are staged by name; commits name TASK-304 and the rule IDs.
- One test command at a time (about 1 GB free memory); no server is left running.

## Success criteria

- `int "REQ-INV-006|REQ-INV-007|REQ-INV-008"` and `e2e FLW-WHM-04` are green, and each new test was seen failing first.
- The thirteen examples of §5.41 are tests; the files are read back with ExcelJS.
- StockCard and StockCardExport match their artboards at 1440 × 900, apart from the Tyres switch and the Stock opname tab; the Audit log dialog looks as before.

## Review focus

Inputs the spec implies but does not name; the task that owns the test is in brackets.

1. Another part is chosen before the first answer arrives: the late answer is not shown under the new name (Task 5).
2. Export is pressed twice: one request, one log row (Task 6).
3. A date is cleared again: every movement comes back; `from` after `to` shows the sentence and keeps what was typed (Task 5, 6).
4. `/inventory/stock-card?part=abc`, or an id that is gone: one sentence, and the select still works (Task 5).
5. No part in the catalog yet: a sentence, no Export (Task 5).

## File structure

| File | Responsibility |
| --- | --- |
| `packages/shared/src/time/wib.ts` | gains `wibDayStart`, `addWibDays` |
| `packages/shared/src/schemas/stock-cards.ts` (new) | query, answer, codes, labels and sentences |
| `apps/api/src/ports/exports.ts` (new), `core/exports/csv.ts` (new) | export log, spreadsheet writer, CSV; used by audit and stock card |
| `apps/api/src/infra/files/exceljs-spreadsheet-writer.ts` | several sheets, number cells |
| `apps/api/src/ports/stock-cards.ts` (new), `infra/db/stock-card-gateways.ts` (new) | reads of the ledger |
| `apps/api/src/core/inventory/stock-card-file.ts` (new) | table, Summary, sheet names; pure |
| `apps/api/src/core/inventory/stock-card-service.ts` (new) | page and export |
| `apps/api/src/http/stock-cards/stock-cards.controller.ts` (new) | `GET /stock-cards/export`, error filter |
| `apps/web/lib/{export-file,stock-cards-api}.ts` (new) | the file of an answer; the client |
| `apps/web/components/kit/use-export.ts` (new) | waiting, refusal, download, closing |
| `apps/web/components/inventory/{StockCardPage,StockCardExport}.tsx` (new) | page and panel |
| `apps/web/app/(app)/inventory/stock-card/page.tsx` (new) | the route |

---

### Task 1: The journey test and the shared rules

**Files:** create `packages/shared/src/schemas/{stock-cards.ts,stock-cards.test.ts}`; modify `packages/shared/src/time/wib.ts` and its test, `packages/shared/src/schemas/parts.ts` (`PARTS_PAGE_ACTIONS` gains `export`), `packages/shared/src/index.ts`, `apps/web/e2e/inventory-flw-whm-04.spec.ts`.

**Produces:**

```ts
// time/wib.ts
export function wibDayStart(day: string): Date;              // '2026-12-01' → 2026-11-30T17:00:00.000Z
export function addWibDays(day: string, days: number): string;
// schemas/stock-cards.ts
export const STOCK_TX_LABELS: Record<StockTxType, string>;   // OB 'Opening balance', GR 'Goods Receipt', GRC 'GR correction', GI 'Goods issue', GIR 'Issue reversal', SA 'Stock opname'
export const STOCK_CARD_COLUMNS = ['document','spk','vehicle','in','out','unitCost','averageCost','user'] as const;
export const STOCK_CARD_COLUMN_LABELS: Record<StockCardColumn, string>;  // Document, SPK, Vehicle, In, Out, Unit cost, Average cost, User
export const STOCK_CARD_FIRST_COLUMNS: readonly StockCardColumn[];       // all but the two costs
export const STOCK_CARD_EXPORT_MAX = 10_000;
export const STOCK_CARD_MESSAGES = { date: 'Enter a date from 2000 to 2100.', dateOrder: AUDIT_MESSAGES.dateOrder,
  tooLarge: 'Choose a shorter period, fewer types or one part: an export holds at most 10.000 movements.',
  noType: 'Choose at least one transaction type.', noCategory: 'No part has this category.' };
StockCardQuerySchema        // { from?, to?, page = 1, pageSize = 20 }; pageSize one of SPK_PAGE_SIZES, which has the 10 of the small card
StockCardExportQuerySchema  // { scope: 'part'|'category'|'all', partId?, category?, from?, to?, types, columns, format: 'xlsx'|'csv' }
//   types and columns arrive as 'GI,GIR' and leave as arrays in the order of their constants; partId only and always with part, category the same
StockCardSchema             // { id, date, type, documentNumber, spk: {id, number}|null, vehicle: {id, plate}|null, qtyIn, qtyOut, balanceAfter, userName }
StockCardsResponseSchema    // { cards, pagination }; replaces PartCardSchema and PartStockCardsResponseSchema
```

- [ ] **Step 1:** Write the E2E test `REQ-INV-007 REQ-INV-008 the stock card and its export`: sign in as `warehouse`, select `E2E-STK-01` on Inventory, "Open stock card", see `3` on hand and the movement; set From to a day in 2100: "No stock movements in this period."; clear it; Export: the panel has the part and no period; export xlsx and then csv, and the downloads are named `stock-card-E2E-STK-01-<day>.xlsx` and `.csv`. It is run in Task 7.
- [ ] **Step 2:** Write the failing unit tests: the two bounds above; `addWibDays('2026-12-31', 1)` is `2027-01-01`; `2026-13-01`, `1999-12-31` and `2101-01-01` refused; `from` after `to` refused with the sentence; `types: ''` refused with `noType`; `types: 'GIR,GI'` gives `['GI','GIR']`; `types: 'GI,XX'` refused; `columns: ''` gives `[]`; scope `part` without `partId`, and scope `all` with one, refused.
- [ ] **Step 3:** `pnpm --filter @bmi/shared test` → the new tests fail (missing exports).
- [ ] **Step 4:** Implement; dates with `z.iso.date`, then the year. The old card schemas leave in Task 3, with their last user.
- [ ] **Step 5:** The same command passes; commit RED and GREEN separately.

### Task 2: Shared export code

**Files:** create `apps/api/src/ports/exports.ts`, `apps/api/src/core/exports/csv.ts`, `apps/api/src/infra/files/exceljs-spreadsheet-writer.spec.ts`; modify `ports/audit-log.ts`, `core/audit/{audit-format,audit-archive,audit-log-service}.ts`, `infra/files/exceljs-spreadsheet-writer.ts`, `infra/db/audit-log-gateways.ts`, `infra/db/unit-of-work.ts`, and the imports of their tests.

**Produces:**

```ts
// ports/exports.ts
export type Cell = string | number | null;
export interface Sheet { name: string; header: readonly string[]; rows: readonly (readonly Cell[])[] }
export interface SpreadsheetWriter { xlsx(sheets: readonly Sheet[]): Promise<Uint8Array> }
export interface ExportLogEntry { userId: number; exportType: 'audit_log' | 'stock_card'; parameters: Record<string, unknown>; fileFormat: 'csv' | 'xlsx' }
export interface ExportLogGateway { write(entry: ExportLogEntry): Promise<void> }
export interface ExportFile { fileName: string; contentType: string; body: Uint8Array }
export const EXPORT_CONTENT_TYPES: Readonly<Record<'csv' | 'xlsx', string>>;
// core/exports/csv.ts
export function toCsv(header: readonly string[], rows: readonly (readonly string[])[]): string;   // moved, unchanged
// unit-of-work.ts
constructor(pool, buildGateways, isolationLevel?: 'repeatable read')
```

- [ ] **Step 1:** Write the failing test of the writer: two sheets read back with ExcelJS have their names in order, a bold header, `2.5` as a number cell, `null` as an empty cell, and `=1+1` as text (no formula).
- [ ] **Step 2:** `pnpm --filter @bmi/api test -t "spreadsheet"` fails.
- [ ] **Step 3:** Move the code and extend the writer; `AuditLogService` uses `wibDayStart`, `addWibDays` and one sheet.
- [ ] **Step 4:** The new test passes, and `audit-format.spec.ts`, `audit-archive.test.ts` and `audit-log.test.ts` pass with only their imports changed. Commit.

### Task 3: The stock card of a part, and REQ-INV-006

**Files:** create `ports/stock-cards.ts`, `infra/db/stock-card-gateways.ts`, `core/inventory/stock-card-service.ts`, `test/integration/inventory/{stock-card-harness.ts,stock-cards.test.ts,documents-only.test.ts}`; modify `http/parts/parts.controller.ts`, `core/inventory/part-service.ts` (loses `stockCards`; `export` policy), `ports/parts.ts` and `infra/db/part-gateways.ts` (lose `latestCards`), the module, `packages/shared/src/schemas/parts.ts`, `receipt-harness.ts`, `part-gateway.test.ts`, `apps/web` users of the old answer, the generated client.

**Produces:**

```ts
// ports/stock-cards.ts
export interface Period { from?: Date; until?: Date }   // from 00:00 WIB, until exclusive
export interface StockCardRow { id: number; sku: string; at: Date; type: StockTxType; documentNumber: string;
  spk: { id: number; number: string } | null; vehicle: { id: number; plate: string } | null;
  qtyIn: string; qtyOut: string; balanceAfter: string; unitCost: string; averageAfter: string; userName: string }
export interface ExportPart { id: number; sku: string; name: string; category: string; unit: PartUnit }
export interface PartTotals { opening: string; qtyIn: string; qtyOut: string; closing: string; movements: number }  // movements: chosen types only
export interface StockCardGateway {
  page(sku: string, period: Period, window: { offset: number; limit: number }): Promise<{ total: number; rows: StockCardRow[] }>;  // newest first
  parts(scope: { partId: number } | { category: string } | 'all'): Promise<ExportPart[]>;   // by SKU, inactive too, deleted never
  totals(skus: readonly string[], period: Period, types: readonly StockTxType[]): Promise<Map<string, PartTotals>>;
  rows(skus: readonly string[], period: Period, types: readonly StockTxType[]): Promise<StockCardRow[]>;   // by sku, then id
}
// stock-card-service.ts
list(actor: Actor, partId: number, query: StockCardQuery): Promise<StockCardsResponse>;
```

The harness gives `cardsOfExample()`: the five cards of §5.41 for a new part, posted through `StockLedger` with the times of the table; Task 4 uses it too.

- [ ] **Step 1:** Write `documents-only.test.ts`: `REQ-INV-006 only the ledger gateway writes stock` (scan of `src/**/*.ts` for `insert(stockCards)`, `stockQty:` or `averageCost:` inside a `.set(` or `.values(`, and the SQL `INSERT INTO stock_cards`, `stock_qty =`, `average_cost =`; the scan function is also run on a planted text and finds it); `REQ-INV-006 a part request with a quantity is a 400`; `… a direct UPDATE of the stock fails at commit`; `… a card without a document number fails`. They prove finished code, so they pass at once; the evidence says so and shows each one fail on a planted fault.
- [ ] **Step 2:** Write the failing `REQ-INV-007` tests: examples 1 to 4 as pages (newest first, `date` as the WIB day); SPK, plate and user on a GI card and null on a GR card; pages of 20 with 21 cards; a page size of 10; an unknown part 404 with "This part does not exist."; `from=2026-13-01` 400; 403 for `planner`; 2,5 L; the parameters reach `pg` as `2026-11-30T17:00:00.000Z`; examples 1 to 4 again with `process.env.TZ = 'Asia/Jakarta'`, where the test first asserts `new Date().getTimezoneOffset() === -420`.
- [ ] **Step 3:** `pnpm --filter @bmi/api test:int -t "REQ-INV-007"` fails.
- [ ] **Step 4:** Implement the page. Run the WIB test once with a raw `sql` bound and record that it fails.
- [ ] **Step 5:** `REQ-INV-006|REQ-INV-007` pass, then `test/integration/inventory`; `pnpm gen:client`; commit.

### Task 4: The export

**Files:** create `core/inventory/{stock-card-file.ts,stock-card-file.spec.ts}`, `http/stock-cards/stock-cards.controller.ts`, `test/integration/inventory/stock-card-export.test.ts`; modify `stock-card-service.ts`, the module, the generated client.

**Produces:**

```ts
// stock-card-file.ts, pure
export interface ExportedPart { part: ExportPart; totals: PartTotals; rows: readonly StockCardRow[] }
export function plainNumber(stored: string): string;                       // '10.00' → '10', '2.50' → '2.5'
export function sheetNames(skus: readonly string[]): string[];             // 31 characters, unique without capitals, not Summary or History
export function stockCardTable(parts: readonly ExportedPart[], query: StockCardExportQuery): { header: string[]; rows: Cell[][] };
export function stockCardSheets(parts: readonly ExportedPart[], query: StockCardExportQuery): Sheet[];
// stock-card-service.ts
export(actor: Actor, query: StockCardExportQuery): Promise<ExportFile>;
```

Header order: SKU, Part, Unit, Date, Type, Document, SPK, Vehicle, In, Out, Balance, Unit cost, Average cost, User. Balance rows: "Opening balance of the period", "Closing balance of the period"; with fewer types the first one ends with " (only GI, GIR below)". Summary: SKU, Part, Category, Unit, Opening, In, Out, Closing. In a category or all-parts export a part without a row of the chosen types is in Summary only.

- [ ] **Step 1:** Write the failing unit tests: `plainNumber` on the four examples of §5.41 and `0.00`; `sheetNames` on example 11, on `HISTORY`, and on ten SKUs that share 31 characters; the table of example 2 cell by cell; the two costs on; every column off; example 6 with its label; example 5 and 7 as sheets.
- [ ] **Step 2:** `pnpm --filter @bmi/api test -t "REQ-INV-008"` fails; implement the pure file; it passes; commit.
- [ ] **Step 3:** Write the failing integration tests `REQ-INV-008`: examples 1 to 13 over HTTP (8 and 9 with 10.001 cards inserted in one statement, through `generate_series`); with all types the closing balance equals the balance of the last row; the name and type of the file; the `export_logs` row with its parameters, and none after a refusal; an inactive part in `all`; example 10: a gateway wrapper posts a receipt on a second connection between `totals` and `rows`; in the same place an UPDATE of the sign-in state of the user, and the export still succeeds; 403 for `planner`.
- [ ] **Step 4:** Implement service and route; the order of the steps is that of §5.41 (parts, totals, limit, rows, file, log). 404 for an unknown part or category, 400 for the limit.
- [ ] **Step 5:** Tests pass; run example 10 once in READ COMMITTED and record that it fails; `pnpm gen:client`; commit.

### Task 5: The page

**Files:** create `apps/web/lib/stock-cards-api.ts`, `components/inventory/{StockCardPage.tsx,stock-card.test.tsx}`, `app/(app)/inventory/stock-card/page.tsx`; modify `InventoryHead.tsx` (tab `card`, "Stock card"), `InventoryPages.tsx`, `PartList.tsx`, `PartDetail.tsx`, `lib/parts-api.ts`, `globals.css` only if the five cards need it.

**Produces:** `StockCardPage({ api, parts, partId, navigate })`; `stockCardsApi()` with `list(partId, query)` and `exportFile(query)`.

- [ ] **Step 1:** Write the failing component tests: the first part without `?part`; the five cards and the table as the artboard; In and Out empty when 0; links only with `spk.view` and `vehicle.view`; "No stock movements yet." and, with a period, "No stock movements in this period."; the pager; "(inactive)" in the select; another part puts `?part=` in the address and starts at page 1 with the same period; the "Open stock card" links of Inventory and PartDetail; Export only with `export` in `allowedActions`; review focus 1, 3, 4 and 5.
- [ ] **Step 2:** `pnpm --filter @bmi/web test stock-card` fails; implement; it passes with `parts.test.tsx`; commit.

### Task 6: The panel, and the shared behaviour of an export

**Files:** create `apps/web/lib/export-file.ts`, `components/kit/{use-export.ts,use-export.test.tsx}`, `components/inventory/{StockCardExport.tsx,stock-card-export.test.tsx}`; modify `lib/audit-api.ts`, `components/access/AuditLog.tsx`.

**Produces:**

```ts
// lib/export-file.ts
export interface DownloadFile { blob: Blob; fileName: string }
export function exportedFile(answer: Promise<…>, fallbackName: string): Promise<Outcome<DownloadFile>>;  // the name from Content-Disposition
// kit/use-export.ts
export function useExport(onDone: () => void): { busy: boolean; refusal: string | null; run(load: () => Promise<Outcome<DownloadFile>>): Promise<void> };
//   one run at a time; after the component is gone an answer starts no download
```

- [ ] **Step 1:** Write the failing tests. Hook: a download and `onDone`; a refusal stays; two calls, one request; unmounted while it waits, no download. Panel: it starts with the part and period of the page, xlsx, every type, all columns but the costs; Category shows the categories of the parts; Export is off without a type; the note while a type is off ("The opening and closing balance still count every type."); the query of each scope; a refusal keeps what was chosen.
- [ ] **Step 2:** They fail; implement, the Audit log on the hook; they pass, and `audit-log.test.tsx` passes unchanged; commit.

### Task 7: Journey, screens, gates and records

- [ ] **Step 1:** `pnpm build`; in `apps/web`: `npx playwright test e2e/inventory-flw-whm-04.spec.ts` → green; commit.
- [ ] **Step 2:** `qa`: pictures of StockCard, StockCardExport and the Audit log dialog from the running app at 1440 × 900 beside their artboards; fix what differs or list it for the owner. Open one xlsx and one CSV and read them.
- [ ] **Step 3:** Gates one after another: `pnpm typecheck`, `lint`, `format:check`, `check:layers`, `check:client`, `check:secrets`, unit and web tests, the integration suite, `pnpm e2e`. Known local failures (BR-10 `identity-schema`, NFR-14 `real-transactions`) must pass in CI.
- [ ] **Step 4:** `specs/evidence/TASK-304.tdd.md`, `FILE_MAP.md`, `specs/CONTEXT.md`, `AGENT_LOG.md`; `done: true` in `tasks.source.mjs` and rebuild; `node specs/tools/check-coverage.mjs --tests`.
- [ ] **Step 5:** Ask the owner before the independent branch review; fix its important findings; screenshots to the owner; the pull request only on "Ya, buat PR".
