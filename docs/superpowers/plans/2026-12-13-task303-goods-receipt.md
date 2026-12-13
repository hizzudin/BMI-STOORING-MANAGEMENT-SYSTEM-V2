# TASK-303 Goods Receipt and GR correction: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Warehouse Manager saves, posts, deletes and corrects Goods Receipts, and stock and average cost follow at once through the ledger.

**Architecture:** One `ReceiptService` behind a `ReceiptGateway` port, next to the gateways for parts, vendors, files, numbers and the ledger in one unit of work. The two transactions of §5.40 are followed step by step. Schemas, limits and totals live in `@bmi/shared`. The web pages follow the Parts pages, the pager of the SPK list and the draft flow of Create SPK.

**Tech Stack:** NestJS, Drizzle, PostgreSQL, Zod, Next.js, Vitest, Playwright.

**Spec:** `specs/design.md` §5.40 (approved by the owner on 2026-12-13 after the independent review); DEC-177 to DEC-179 in `PRD.md`; REQ-INV-004 and REQ-INV-005 in `docs/prd/areas/4.13-inv.md`; §9.8; the artboards `Design Artifact/inventory/{GoodsReceipts,GoodsReceiptForm,GoodsReceiptDetail,GRCorrection}.html`.

## Global constraints

- Lock order: document → files → parts in SKU order → nothing else. The clock is read after `lockPositions`.
- Only `StockLedger.post` writes stock. A quantity or a price is never a JavaScript number in a calculation.
- `core/**` imports only `ports/` and `@bmi/shared`. Buttons come from `allowedActions`, never from a role name.
- Every write needs an `Idempotency-Key`. Check order: 403 capability, 400, 404, 403 state, 409 version, 409 stock or other document.
- Quantity above 0, at most 1.000.000; unit price 0 to 1.000.000.000 with at most 4 decimals; at most 200 lines; PO 40, invoice 60, rack 30, reason 1 to 500.
- Still hidden (DEC-178): Parts or Tyres switch, Stock card and Stock opname tabs, Open stock card, part item type. Part picker panel: TASK-306.
- Screen text is English, numbers Indonesian. Files are staged by name; commits name TASK-303 and the rule IDs.

## Success criteria

- `int "AC-INV-001|AC-INV-002"` and `e2e FLW-WHM-03` are green, and each new test was seen failing first.
- The seventeen examples of §5.40 are tests, with status and sentence; the lock tests show the wait with `pg_blocking_pids`.
- The four screens and the changed Inventory page match their artboards at 1440 × 900, apart from the hidden controls.

## Review focus

Inputs the spec implies but does not name; the task that owns the test is in brackets.

1. A price typed as `85.000`: an Indonesian user means 85000, but it is also a valid decimal 85. The form refuses every point in a price with a sentence (Task 1, 6).
2. Post receipt of a new form is refused and pressed again: one draft, not two (Task 6).
3. A refused save, post or correction keeps everything that was typed (Task 6, 7).
4. Another line is picked on GR correction after typing: the figures become those of the new line, not a mix (Task 7).
5. `/inventory/receipts/abc`, a deleted draft or a receipt that no longer exists: one sentence, no crash (Task 5).

## File structure

| File | Responsibility |
| --- | --- |
| `packages/shared/src/schemas/goods-receipts.ts` (new) | requests and answers |
| `packages/shared/src/receipts/index.ts` (new) | limits, `lineTotal`, `receiptTotal`, `typedPrice` |
| `apps/api/migrations/0024_goods_receipts.sql` (new), `infra/db/schema/index.ts` | §9.8 as DEC-179 changed it |
| `apps/api/src/ports/goods-receipts.ts` (new) | `ReceiptGateway`, rows, errors, sentences |
| `apps/api/src/core/inventory/receipt-figures.ts` (new) | corrected figures of a line, pure |
| `apps/api/src/core/inventory/receipt-service.ts` (new) | list, detail, draft, post, delete |
| `apps/api/src/core/inventory/correction-service.ts` (new) | the correction |
| `apps/api/src/infra/db/receipt-gateways.ts` (new) | the Drizzle adapter |
| `apps/api/src/http/goods-receipts/goods-receipts.controller.ts` (new), `http/stock-error.filter.ts` (new) | routes; the filter that TASK-306 to 311 reuse |
| `ports/{numbering,parts,files}.ts`, `infra/db/{spk-gateways,part-gateways,file-gateways}.ts` | GR and GRC numbers, `bySkus`, `moveRack`, `attach` |
| `core/audit/audit-format.ts`, `infra/db/audit-log-gateways.ts` | entity `goods_receipt`, area Inventory |
| `apps/web/lib/receipts-api.ts` (new) | the generated client |
| `apps/web/components/inventory/{InventoryHead,ReceiptList,ReceiptForm,ReceiptDetail,ReceiptCorrection}.tsx` (new) | the screens |
| `apps/web/app/(app)/inventory/receipts/…/page.tsx` (new, five) | the routes |

---

### Task 1: The journey test and the shared rules

**Files:** create `apps/web/e2e/inventory-flw-whm-03.spec.ts`, `packages/shared/src/receipts/{index.ts,receipts.test.ts}`, `packages/shared/src/schemas/{goods-receipts.ts,goods-receipts.test.ts}`; modify `apps/api/src/infra/db/e2e-database-cli.ts`, `packages/shared/src/schemas/parts.ts` (`PARTS_PAGE_ACTIONS` gains `receive`), `packages/shared/src/index.ts`.

**Interfaces, produces:**

```ts
// receipts/index.ts
export const MAX_RECEIPT_QUANTITY = 1_000_000; export const MAX_UNIT_PRICE = 1_000_000_000; export const MAX_RECEIPT_LINES = 200;
type Amounts = { quantity: string | null; unitPrice: string | null };
export function lineTotal(line: Amounts): string;                  // 2 decimals half up; '0.00' when one is empty
export function receiptTotal(lines: readonly Amounts[]): string;   // sum of the line totals
/** '85000,5' → '85000.5'; '' → null; text with a point stays with the point and `priceProblem` refuses it. */
export function typedPrice(text: string): string | null;
export function priceProblem(text: string): string | null;         // a sentence for the form, or null
// schemas/goods-receipts.ts
GoodsReceiptLineSchema        // { sku, quantity: string|null, unitPrice: string|null, expiryDate: string|null, rack: string|null }
GoodsReceiptDraftRequestSchema    // strict { receivedDate, vendorId: number|null, poNumber, invoiceNumber: string|null, lines }
GoodsReceiptUpdateRequestSchema   // draft + { version }
GoodsReceiptPostRequestSchema     // the same fields, all required except poNumber, expiryDate and rack; at least one line; + { version }
GoodsReceiptVersionRequestSchema  // { version }
GrCorrectionRequestSchema     // strict { lineId, quantity, unitPrice, reason, invoiceFileId: number|null, version }
GoodsReceiptListQuerySchema   // { q?: string (max 100), page: 1.., pageSize: as the SPK list }
GoodsReceiptListResponseSchema    // { receipts: { id, number, status, vendorName, poNumber, lineCount, total, postedDate }[], total, page, pageSize, totalPages, allowedActions: ('create')[] }
GoodsReceiptSchema            // { id, number, status, version, receivedDate, vendor: { id, name, isActive }|null, poNumber, invoiceNumber, total, posted: { at, byName }|null, lines, corrections, allowedActions }
//   line: { id, sku, partName, unit, quantity, unitPrice, total, expiryDate, rack, partRack }  quantity and price as corrected
//   correction: { id, number, postedAt, sku, partName, unit, quantityBefore, quantityAfter, priceBefore, priceAfter, reason, byName, file: StoredFile|null }
GoodsReceiptResponseSchema    // { receipt }
GOODS_RECEIPT_ACTIONS = ['edit', 'post', 'delete', 'correct']
```

- [ ] **Step 1: Write the E2E** `FLW-WHM-03 Goods Receipt`, as the `warehouse` account. First test: Inventory shows the button Goods Receipt and the tab; New Goods Receipt; the part search finds `E2E-STK-01` and no tyre (AC-TYR-007); Post receipt with an empty invoice number shows its sentence and sends nothing; Save draft → a GR number and `Saved at`; leave, find the draft in the list, open it, fill in 3 at 85000 → Post receipt → detail Posted, total `Rp 255.000`; Inventory shows the stock raised by 3 (AC-INV-001 in the browser). Second test: `/inventory/receipts/:id/edit` of that receipt shows `is posted and cannot be edited. Correct it with a GR correction.` and its button (AC-INV-002); GR correction → quantity 2 with a reason → the detail shows 2, `Rp 170.000` and the card Corrections with `3 → 2`. Third test: Delete draft asks, then the draft is gone from the list. Fourth test: the planner gets a refusal on `/inventory/receipts`.
- [ ] **Step 2: Seed** a Supplier vendor and the part `E2E-GR-01` without stock in `e2e-database-cli.ts`, used by this journey alone.
- [ ] **Step 3: Write the failing shared tests**, `describe('REQ-INV-004 goods receipt …')`:
  - `lineTotal`: (0.33, 48500.5555) → `16005.18`; (10, 85000) → `850000.00`; (null, 85000) and (10, null) → `0.00`; (1000000, 1000000000) → `1000000000000000.00`. `receiptTotal` of two lines of 0.005 → `0.02` (each line rounds first).
  - `typedPrice('85000,5')` → `85000.5`, `' '` → null; `priceProblem('85.000')`, `'85.5'`, `'-1'`, `'1,23456'`, `'1000000001'`, `'abc'` give a sentence; `'0'` and `'1000000000'` give null.
  - draft schema: accepts no lines, null vendor, invoice number, quantity and price; refuses quantity `0`, `-1`, `1000000.01`, `1.234`; price `-1`, `1000000000.0001`, 5 decimals; 201 lines; an impossible date `2026-02-30`; an unknown key; a blank invoice number becomes null.
  - posting schema: refuses null vendor, invoice number, quantity, price and zero lines, each under its own path; accepts price `0` and a null PO number.
  - correction schema: accepts quantity `0`; refuses a blank reason.
- [ ] **Step 4: Run** `pnpm --filter @bmi/shared test -t "REQ-INV-004"`. Expected: FAIL, the modules do not exist.
- [ ] **Step 5: Implement.** `lineTotal` uses `invoiceLineAmount`. The whole-number rule of pcs and set is not in the schema, because the unit is not in the request.
- [ ] **Step 6: Run again** and build the package. Expected: PASS. Run the E2E once for the record of RED; it stays red until Task 8.
- [ ] **Step 7: Commit and push:** `test(e2e): goods receipt journey [TASK-303, FLW-WHM-03]` and `feat(shared): goods receipt rules and schemas [TASK-303, REQ-INV-004, REQ-INV-005, DEC-179]`.

### Task 2: Migration 0024

**Files:** create `apps/api/migrations/0024_goods_receipts.sql`, `apps/api/test/integration/db/goods-receipts-0024.test.ts`; modify `infra/db/schema/index.ts`, `test/integration/harness/parts.ts` (`insertOpnameRow` takes `{ approvedAt?, kind? }` and always gives an Approved sheet a time), and every seed or test that the new checks refuse.

**Interfaces, produces:** columns `goods_receipts.version`, `gr_corrections.invoice_file_url`, `stock_adjustments.approved_at`; constraints `goods_receipts_posted_check` (replaces nothing), `goods_receipts_posted_time_check`, `goods_receipt_items_id_sku_key`, `stock_adjustments_approved_at_check`, `stock_cards_receipt_line_sku_fkey` (ON DELETE RESTRICT).

- [ ] **Step 1: Write the failing tests**, `describe('REQ-INV-004 migration 0024')`: a Draft without vendor, invoice number, quantity and price is stored; a Posted one without vendor, without invoice number or without `posted_at` fails, and with `source_spk_id` the first two pass; an Approved sheet without `approved_at` fails; `describe('BR-06 a card names a line of its own part')`: a GR card of part A with a receipt line of part B fails, also through `StockLedger.post`; run on a database migrated to 0023 that holds a posted receipt, the migration keeps every value.
- [ ] **Step 2: Run** `pnpm --filter @bmi/api test:int -t "0024|names a line"`. Expected: FAIL; the wrong card is stored today.
- [ ] **Step 3: Implement**, with the drift mirror in Drizzle.
- [ ] **Step 4: Run again**, with the drift, conventions, `BR-06` and seed tests. Expected: PASS.
- [ ] **Step 5: Commit and push:** `feat(inventory): migration 0024 for goods receipts [TASK-303, REQ-INV-004, REQ-INV-005, BR-06]`.

### Task 3: Draft, list, detail and delete

**Files:** create `ports/goods-receipts.ts`, `core/inventory/{receipt-figures.ts,receipt-figures.spec.ts,receipt-service.ts}`, `infra/db/receipt-gateways.ts`, `http/goods-receipts/goods-receipts.controller.ts`, `http/stock-error.filter.ts`, `test/integration/inventory/goods-receipts.test.ts`; modify `ports/{numbering,parts}.ts`, `infra/db/{spk-gateways,part-gateways}.ts`, `core/inventory/part-service.ts` (`receive`), `app.module.ts`, the audit files and their tests; regenerate `@bmi/api-client`.

**Interfaces, produces:**

```ts
// ports/goods-receipts.ts
export interface ReceiptRow { id: number; number: string; status: 'Draft' | 'Posted'; version: number; receivedDate: string;
  vendorId: number | null; vendorName: string | null; vendorActive: boolean | null; poNumber: string | null; invoiceNumber: string | null;
  postedAt: Date | null; postedByName: string | null }
export interface ReceiptLineRow { id: number; receiptId: number; partId: number; sku: string; partName: string; unit: PartUnit; partRack: string | null;
  quantity: string | null; unitPrice: string | null; expiryDate: string | null; rack: string | null }   // as stored
export interface CorrectionRow { id: number; number: string; lineId: number; qtyChange: string; newUnitPrice: string | null; reason: string;
  postedAt: Date; byName: string; fileKey: string | null }
export interface ReceiptGateway {
  page(query: { q: string; offset: number; limit: number }): Promise<{ total: number; rows: ReceiptRow[] }>;   // not deleted, newest id first
  findById(id: number, options?: { forUpdate?: boolean }): Promise<ReceiptRow | null>;                         // deleted → null
  linesOf(ids: readonly number[]): Promise<ReceiptLineRow[]>;             // by line id
  correctionsOf(ids: readonly number[]): Promise<CorrectionRow[]>;        // of these receipts, by id
  insert(number: string, head: ReceiptHead, createdBy: number): Promise<number>;
  update(id: number, head: ReceiptHead, version: number): Promise<void>;  // ConcurrentUpdateError
  replaceLines(id: number, lines: readonly NewReceiptLine[]): Promise<void>;
  remove(id: number, version: number): Promise<void>;
}
export interface ReceiptGateways { receipts: ReceiptGateway; parts: PartGateway; vendors: VendorGateway; numbers: DocumentNumberGateway;
  ledger: StockLedgerGateway; files: FileGateway; audit: AuditGateway; idempotency: IdempotencyGateway }
// ports/parts.ts, PartGateway gains
bySkus(skus: readonly string[]): Promise<PartRow[]>;                      // plain read, for unit and rack after holdActive
// core/inventory/receipt-figures.ts
export function correctedFigures(line: { quantity: string; unitPrice: string }, corrections: readonly Pick<CorrectionRow, 'qtyChange' | 'newUnitPrice'>[]):
  { quantity: string; unitPrice: string; steps: { quantityBefore: string; quantityAfter: string; priceBefore: string; priceAfter: string }[] };
// receipt-service.ts
list(actor, query), detail(actor, id), create(actor, request, key), update(actor, id, request, key), remove(actor, id, request, key)
```

`NumberedKind` becomes `'SPK' | 'GR' | 'GRC'`. Operation ids `listGoodsReceipts`, `getGoodsReceipt`, `createGoodsReceipt`, `updateGoodsReceipt`, `deleteGoodsReceipt`, later `postGoodsReceipt`, `correctGoodsReceipt`.

Sentences, exact:

```text
This Goods Receipt does not exist.
GR-A is posted and cannot be edited. Correct it with a GR correction.
GR-A is a draft: edit it instead of correcting it.
The receipt date is today or earlier.
Choose an active vendor of type Supplier or Shop.
FLT-OIL-01 is counted in pcs: enter a whole number.
```

- [ ] **Step 1: Write the failing unit tests** of `correctedFigures`: no correction; 10 → 9, then price 99.000, then 9 → 12: the last figures and the three steps; a correction to 0.
- [ ] **Step 2: Write the failing integration tests** over HTTP, `describe('REQ-INV-004 goods receipt draft')`:
  - an empty draft → 201, `GR-yymmdd` of the WIB day, version 1; 23:30 UTC gives the next WIB day; a draft of another user is edited, 200.
  - tomorrow (WIB) → 409; yesterday → 201. Vendor: Workshop, inactive and unknown → 409; a Shop → 201; a saved vendor that is deactivated afterwards is kept, 200.
  - 2,5 of a pcs part → 409 with the sentence, 2,5 of an L part → 201; an inactive and an unknown SKU → 409 by name, nothing stored.
  - rack: equal to the rack of the part or empty → stored NULL and shown as `partRack`; another → kept.
  - a save replaces the lines; a stale version → 409 and the old lines stay; the same key twice → one receipt.
  - delete: gone from the list, GET, PATCH and delete → 404, the part can be deactivated (example 10), the next draft has a new number, one audit row; a Posted receipt → 403 with the sentence.
  - list: newest first, 20 to a page, `q` finds number, vendor, PO and invoice number and treats `%` as text; a draft counts empty lines as 0.
  - planner → 403 on every route; the allowed-actions contract of the harness on a Draft and a Posted receipt; the audit area Inventory names the record by its number.
- [ ] **Step 3: Run** `pnpm --filter @bmi/api test:int -t "goods receipt draft"`. Expected: FAIL, 404 for the routes.
- [ ] **Step 4: Implement**; then `pnpm gen:client` and build the client.
- [ ] **Step 5: Run again** with the parts, audit and numbering suites and `check:layers`. Expected: PASS.
- [ ] **Step 6: Commit and push:** `feat(inventory): goods receipt drafts [TASK-303, REQ-INV-004, DEC-179]`.

### Task 4: Post and correct

**Files:** create `core/inventory/correction-service.ts`, `test/integration/inventory/{goods-receipt-post,gr-correction}.test.ts`; modify `receipt-service.ts`, `ports/{goods-receipts,parts,files}.ts`, their adapters, the controller; regenerate the client.

**Interfaces, produces:**

```ts
// ReceiptGateway gains
setPosted(id: number, posted: { by: number; at: Date }, version: number): Promise<void>;
fillRacks(id: number): Promise<void>;                              // an empty line rack takes the rack of its part
insertCorrection(correction: NewCorrection): Promise<number>;
touch(id: number, version: number): Promise<void>;                 // raises the version
/** An Opname that is not Approved, or any sheet approved at or after `since`, that names the SKU; the oldest. */
sheetAgainst(sku: string, since: Date): Promise<{ number: string; kind: 'Opname' | 'Opening'; approved: boolean } | null>;
// PartGateway gains
moveRack(id: number, rack: string): Promise<void>;                 // raises the version
// FileGateway gains
attach(id: number, at: Date): Promise<void>;
// ReceiptService.post(actor, id, request, key); CorrectionService.correct(actor, id, request, key)
```

Sentences, exact:

```text
Change the quantity or the unit price.
The quantity cannot be corrected: stock opname SA-A counts this part and is not approved yet. The unit price can still be corrected.
The quantity cannot be corrected: stock opname SA-A counted this part after the receipt was posted. The unit price can still be corrected.
The quantity cannot be corrected: opening balance OB-A set the stock of this part after the receipt was posted. The unit price can still be corrected.
```

The file sentences are those of the step engine.

- [ ] **Step 1: Write the failing tests** `describe('AC-INV-001 …')`: examples 1, 9 and 13 of §5.40, plus: the whole receipt is saved and posted in one call; a kept rack moves to the part, its version rises and `part`/`update` names the GR; two kept racks of one part → the last; empty fields → 400 under each path; a part without stock or cost; a refused second line rolls back lines, racks, status and cards; `posted_at` equals `tx_at` of the cards; price 0; the same key twice → one card; a body that names a deactivated vendor already on the draft → posted.
- [ ] **Step 2: Write the failing tests** `describe('AC-INV-002 …')`: PATCH, post and delete of a Posted receipt → 403 with the sentence, nothing changed (example 11); example 17 → 404.
- [ ] **Step 3: Write the failing tests** `describe('REQ-INV-005 GR correction')`: examples 2 to 8 and 14 to 16; the line of another receipt → 404; unchanged → 409; a draft → 403; 2,5 pcs → 409; an inactive part: quantity refused with the sentence of the ledger, a correction of the price at stock 0 posted; the list, the page and `correctedFigures` agree with the cards of the ledger after four corrections; the file: Ready of the actor is attached and comes back with a signed link; of another person, already attached, Pending, Rejected → refused and nothing is corrected; one audit row with before, after, number and reason.
- [ ] **Step 4: Write the failing lock tests**, `describe('REQ-INV-005 locks')`, each going on only when `untilBlocked` shows the wait: (1) an uncommitted opname row, then the correction waits and refuses with its number; (2) the correction first, then `holdActive` waits and reads the corrected quantity; (3) two posts with the SKUs in opposite line order finish without `40P01`; (4) a post and a deactivate in both orders; (5) a post that waits for an approval of the same part gets a `posted_at` after its `approved_at`; (6) an issue of 15 and a correction in both orders (example 16).
- [ ] **Step 5: Run** `pnpm --filter @bmi/api test:int -t "AC-INV-001|AC-INV-002|REQ-INV-005"`. Expected: FAIL.
- [ ] **Step 6: Implement** in the numbered steps of §5.40. Prove lock test (1) once with `for('no key update')`, record that failure in the evidence, and put it back.
- [ ] **Step 7: Run again** with `-t "REQ-INV-00|BR-06"`. Expected: PASS.
- [ ] **Step 8: Commit and push:** `feat(inventory): post a goods receipt [TASK-303, REQ-INV-004, AC-INV-001, AC-INV-002]` and `feat(inventory): GR correction [TASK-303, REQ-INV-005, DEC-177, DEC-179]`.

### Task 5: The list and the detail

**Files:** create `apps/web/lib/receipts-api.ts`, `components/inventory/{InventoryHead,ReceiptList,ReceiptDetail}.tsx`, `receipts.test.tsx`, `app/(app)/inventory/receipts/{page.tsx,[id]/page.tsx}`; modify `PartList.tsx` (head and tabs), `InventoryPages.tsx`, `app/globals.css` (print: menu, head buttons and bar hidden).

**Interfaces, produces:** `receiptsApi(given?)` with `list, get, create, update, post, remove, correct`; `InventoryHead({ tab: 'stock' | 'receipts', actions, search? })`.

- [ ] **Step 1: Write the failing component tests:** the seven columns of the artboard; a Draft row opens the form and a Posted row the detail; search waits for a pause in typing and starts at page 1, and a slow earlier answer does not replace a later one; pager; `No Goods Receipts yet.` and `No Goods Receipt matches.`; the button only with `create`; on Inventory only with `receive`; none of the hidden controls. Detail: the cards of the artboard, corrected figures, `10 → 9` and one figure when it did not change, Corrections only when there are some, the file opens the viewer, GR correction only with `correct`, Print calls `window.print`, an expiry and a rack of `—`; `abc` and a 404 show one sentence.
- [ ] **Step 2: Run** `pnpm --filter @bmi/web test receipts`. Expected: FAIL.
- [ ] **Step 3: Implement** against the artboards.
- [ ] **Step 4: Run again** with the parts tests. Expected: PASS.
- [ ] **Step 5: Commit and push:** `feat(web): goods receipt list and detail [TASK-303, REQ-INV-004]`.

### Task 6: The form

**Files:** create `components/inventory/{ReceiptForm,PartSearch}.tsx`, `receipt-form.test.tsx`, `app/(app)/inventory/receipts/{new/page.tsx,[id]/edit/page.tsx}`.

**Interfaces, consumes:** `receiptsApi`, `partsApi.list`, the vendor options of Supplier and Shop, `typedQuantity`, `typedPrice`, `priceProblem`, `lineTotal`, `receiptTotal`, `useLeaveGuard`, `ConfirmDialog`. **Produces:** `PartSearch({ parts, onPick })`, a combobox over active parts by SKU and name.

- [ ] **Step 1: Write the failing component tests:**
  - date starts as today in WIB; supplier options of both types by name; an inactive vendor of the draft stays in its list, marked `(inactive)`.
  - Add item finds by SKU and by name, never an inactive part; Remove takes the line away at once; the same part can be added twice; totals follow while typing.
  - `85.000` as a price shows its sentence and sends nothing; `85000,5` sends `85000.5`; `2,5` pcs shows its sentence.
  - rack: shows the rack of the part; untouched it sends null; typed it sends the text; a kept rack of the draft is sent again.
  - Save draft: first creates, then updates the same draft; `Saved at hh:mm`; the address becomes the edit page without losing focus or text.
  - Post receipt: incomplete → a sentence at each field, the first gets the focus, nothing sent; on a new form create then post; when post is refused, a second press posts the same draft and creates none; a double click sends once.
  - every refusal keeps what was typed. Cancel asks when changed. Delete draft only with `delete`, dialog `Delete this draft?` with Keep it and Delete draft, then the list. A posted receipt shows the sentence and GR correction.
- [ ] **Step 2: Run** `pnpm --filter @bmi/web test receipt-form`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run again.** Expected: PASS.
- [ ] **Step 5: Commit and push:** `feat(web): goods receipt form [TASK-303, REQ-INV-004, DEC-179]`.

### Task 7: The correction page

**Files:** create `components/inventory/ReceiptCorrection.tsx`, `receipt-correction.test.tsx`, `app/(app)/inventory/receipts/[id]/correct/page.tsx`; modify `components/files/FileDrop.tsx` only if one slot cannot take a picture and a PDF: an optional function that gives the profile of a file.

- [ ] **Step 1: Write the failing component tests:** the first line is chosen; Was and Now and both totals; picking another line replaces Now and asks nothing; unchanged figures or a blank reason → a sentence, nothing sent; quantity 0 is sent; a 409 with the opname sentence keeps everything; a picture uploads as Document and a PDF as PDF, one file only; while it uploads, Post correction says that it waits and then sends once; a rejected file blocks with its action; without `files.upload` the card is not there; Cancel asks when changed; success opens the detail.
- [ ] **Step 2: Run** `pnpm --filter @bmi/web test receipt-correction`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run again** with the file tests. Expected: PASS.
- [ ] **Step 5: Commit and push:** `feat(web): GR correction [TASK-303, REQ-INV-005, DEC-179]`.

### Task 8: Gates, review, QA and records

- [ ] **Step 1: Trial seed:** a draft and a posted receipt of two lines with one correction in `trial-seed.ts` and its test.
- [ ] **Step 2: Run the journey** `inventory-flw-whm-03.spec.ts` and FLW-WHM-04. Expected: PASS.
- [ ] **Step 3: Run the gates** of WORKFLOW_STANDARDS §4 once: build, typecheck, lint, format, layers, client drift, migration drift, secrets, coverage, unit, full integration, full E2E (`E2E_SERVER_START_MS=300000`, `TZ=UTC`). List the known local-only failures by name.
- [ ] **Step 4: An independent review of the whole branch** in a session of its own (ADR-0002, high tier), with the web accessibility of the four screens. Fix every Critical and Important finding test-first; run the affected gates again.
- [ ] **Step 5: QA:** each screen beside its artboard at 1440 × 900; fix or record every difference.
- [ ] **Step 6: Records:** `specs/evidence/TASK-303.tdd.md`; TASK-303 done in `tasks.source.mjs`; `build-tasks.mjs`; `check-coverage.mjs --tests` prints "Coverage OK"; CONTEXT row 72 and the Resume block; `AGENT_LOG.md`; `FILE_MAP.md`.
- [ ] **Step 7: Screenshots from the running web app** of the four screens and Inventory, sent to the owner.
- [ ] **Step 8: Commit, push and ask the owner** for "Ya, buat PR".

## Execution

Recommended: **Native**. Tasks 3 to 7 share one set of types and run one after another, and the computer has little memory; the independent whole-branch review stays.
