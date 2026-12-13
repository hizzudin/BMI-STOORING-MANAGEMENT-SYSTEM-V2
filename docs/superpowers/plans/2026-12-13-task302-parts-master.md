# TASK-302 Parts master: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Warehouse Manager adds, finds, edits, deactivates and activates parts on the five Inventory screens, and nothing can leave an inactive part with stock.

**Architecture:** One `PartService` behind a `PartGateway` port; every write is idempotent and locks its part `FOR UPDATE` before it reads what names the part. The rules a form needs (schema, status, category, money text) live in `@bmi/shared`. The stock ledger gains one refusal. The web pages follow the Vehicles pages and the kit.

**Tech Stack:** NestJS, Drizzle, PostgreSQL, Zod, Next.js, Vitest, Playwright.

**Spec:** `specs/design.md` §5.39 (waits for the approval of the owner after the independent review of 2026-12-13; no code before it); DEC-178 in `PRD.md`; REQ-INV-001 to REQ-INV-003 in `docs/prd/areas/4.13-inv.md`; the artboards `Design Artifact/inventory/{Inventory,PartDetail,AddPart,PartEdit,PartDeactivate}.html`.

## Global constraints

- No migration, no new table or column. Parts mode only.
- Hidden, not disabled (DEC-178 (1)): Parts or Tyres switch, Goods Receipt button and tab, Stock card tab, Open stock card, Stock opname tab, part item type.
- `core/**` imports only `ports/` and `@bmi/shared`. A quantity or a cost is never a JavaScript number in a calculation.
- Only `StockLedger.post` writes stock; quantity and average cost are in no request of this task.
- Buttons come from `allowedActions`, never from a role name. Every write needs an `Idempotency-Key`.
- Text on screen is English; numbers in Indonesian format. Entity name SPK. Files are staged by name; commits name TASK-302 and the rule IDs.

## Success criteria

- `int "AC-INV-005"` and `e2e FLW-WHM-04` are green, and each new test was seen failing first.
- The five screens match their artboards at 1440 × 900, apart from the hidden controls.
- The tests of §5.39 on locks run in CI on its PostgreSQL version too.

## Review focus

Inputs the spec implies but does not name; the task that owns the test is in brackets.

1. Reorder point typed as `2,5`, `1.000`, `-1` or a space: the first is 2,5 for L, the next two are refused with a sentence, the last means 0 (Task 1, 6).
2. A refused save (stale version, taken SKU) keeps everything the user typed (Task 6).
3. Clicking two parts quickly: the stock card shows the last one clicked, not the slowest answer (Task 5).
4. A part name of 150 characters or with `<b>`: shown as text, the table does not break (Task 5).
5. A part that no longer exists or `/inventory/abc`: one sentence, no crash (Task 5).

## File structure

| File | Responsibility |
| --- | --- |
| `packages/shared/src/schemas/parts.ts` (new) | requests and answers of the parts routes |
| `packages/shared/src/parts/index.ts` (new) | `partStatus`, `isBelowReorder`, `categoryFrom`, `categoryList`, `typedQuantity` |
| `packages/shared/src/format/index.ts` | `formatShortRupiah` |
| `apps/api/src/ports/parts.ts` (new) | `PartGateway`, rows, errors and sentences |
| `apps/api/src/core/inventory/part-service.ts` (new) | policies, locks, blockers, audit |
| `apps/api/src/infra/db/part-gateways.ts` (new) | the Drizzle adapter |
| `apps/api/src/http/parts/parts.controller.ts` (new) | routes and error filter |
| `apps/api/src/core/inventory/stock-ledger.ts`, `stock-movement.ts`, its port and gateway | `isActive` and the refusal `InactivePart` |
| `apps/api/src/core/audit/audit-format.ts`, `infra/db/audit-log-gateways.ts`, `shared/schemas/audit.ts` | entity `part`, area Inventory |
| `apps/web/lib/parts-api.ts` (new) | the generated client |
| `apps/web/components/inventory/{PartList,PartDetail,PartForm,InventoryPages}.tsx`, `part-format.ts` (new) | the screens |
| `apps/web/app/(app)/inventory/…/page.tsx` (new, four) | the routes |
| `apps/web/components/kit/DataTable.tsx` | a selectable row works with the keyboard |

---

### Task 1: The journey test and the shared rules

**Files:** create `apps/web/e2e/inventory-flw-whm-04.spec.ts`, `packages/shared/src/parts/{index.ts,parts.test.ts}`, `packages/shared/src/schemas/{parts.ts,parts.test.ts}`; modify `apps/web/e2e/{accounts,global-setup}.ts` (account `warehouse`, role `Warehouse_Manager`), `apps/api/src/infra/db/e2e-database-cli.ts`, `packages/shared/src/format/{index.ts,format.test.ts}`, `packages/shared/src/index.ts`.

**Interfaces, produces:**

```ts
// parts/index.ts
export const DEFAULT_CATEGORIES = ['Filter', 'Oil', 'Brake', 'Clutch', 'Other'] as const;
export const PART_STATUSES = ['OK', 'Low', 'Out of stock', 'Inactive'] as const;
export type PartStatus = (typeof PART_STATUSES)[number];
type Stock = { isActive: boolean; quantity: string; reorderPoint: string };
export function partStatus(part: Stock): PartStatus;
/** Active, the reorder point is above 0 and the quantity is at or below it (DEC-178 (8)). */
export function isBelowReorder(part: Stock): boolean;
export function categoryFrom(typed: string, known: readonly string[]): string;
/** DEFAULT_CATEGORIES, then those in use, without doubles that differ only in capitals. */
export function categoryList(inUse: readonly string[]): string[];
/** What a person types: '2,5' → '2.5', ' ' → '0'; anything else unchanged, for the schema to judge. */
export function typedQuantity(text: string): string;
// format/index.ts
export function formatShortRupiah(value: DecimalInput): string;
// schemas/parts.ts
PartRequestSchema          // { sku, name, category, unit, brand: string|null, reorderPoint: string, rack: string|null }
PartUpdateRequestSchema    // PartRequest + { version, reason }
PartStatusRequestSchema    // { version }
PartSchema                 // PartRequest fields + { id, quantity, averageCost, status, isActive, version, allowedActions }
PartListResponseSchema     // { parts, summary: { active, belowReorder, outOfStock, stockValue }, categories, allowedActions }
PartResponseSchema         // { part }
PartDetailResponseSchema   // { part, lock: string|null, deactivateBlock: string|null, categories, usedOn: { total, rows: { spkId, spkNumber, vehicleId, licensePlate, quantity, date }[] } }
PartStockCardsResponseSchema // { total, cards: { id, date, type, documentNumber, qtyIn, qtyOut, balanceAfter }[] }
PART_LATEST_ROWS = 10
```

- [ ] **Step 1: Write the E2E**, `FLW-WHM-04 Parts master`, as the new `warehouse` account, with a SKU unique to the run: open Inventory from the menu; Add part (SKU typed in small letters, unit L, reorder point `2,5`, New category… `Ban dalam`); land on PartDetail with the SKU in capitals, `0 L`, `2,5 L`, "Not used yet"; back to the list, search it, Out of stock; click its row and see "No stock movements yet"; Edit without a reason is refused, with a reason the new rack shows; Deactivate part → dialog `Deactivate <name>?` → Inactive in the list; Edit part → Activate part → Deactivate part is there again. Second test: the seeded part `E2E-STK-01` with 3 pcs shows `3 pcs are still in stock.` and no Deactivate part; a direct POST from the page to its deactivate route answers 409 (AC-INV-005). Third test: the planner has no Inventory menu item and `/inventory` shows a refusal.
- [ ] **Step 2: Seed** `E2E-STK-01` (Oil filter E2E, pcs) in `e2e-database-cli.ts`: the part, a vendor, a posted receipt with one line of 3 at 85000, then `StockLedger.post` in one transaction, so the BR-06 trigger accepts it.
- [ ] **Step 3: Write the failing shared tests**, `describe('REQ-INV-001 parts …')`:
  - `partStatus`: (14, 5) OK; (4, 4) Low; (3, 0) OK; (0, 0) and (0, 5) Out of stock; (2.50, 2.50) Low; inactive (0, 5) Inactive. `isBelowReorder`: (0, 5) and (4, 4) true; (0, 0), (5, 4) and an inactive (0, 5) false.
  - `categoryFrom` with `['Filter','Oil','Ban dalam']`: `' oil '` → `Oil`; `'BAN  DALAM'` → `Ban dalam`; `'Radiator'` → `Radiator`; with `['Rem','REM']`, `'REM'` → `REM`. `categoryList(['oil','Rem'])` → the five defaults, then `Rem`.
  - `typedQuantity`: `'2,5'` → `2.5`; `''` and `' '` → `0`; `'1.000'` → `1.000`; `'1.000,5'` stays and is refused by the schema.
  - `formatShortRupiah`: `0` → `Rp 0`; `850000` → `Rp 850.000`; `999999.4` → `Rp 999.999`; `999999.99` → `Rp 1 jt`; `9840000` → `Rp 9,8 jt`; `9960000` → `Rp 10 jt`; `412000000` → `Rp 412 jt`; `999950000` → `Rp 1.000 jt`; `1250000000` → `Rp 1.250 jt`.
  - `PartRequestSchema`: `' flt-oil-01 '` → `FLT-OIL-01`; refused with a sentence: `''`, `'-X'`, `'flt oil'`, `'flt-oıl'`, 41 characters; a blank brand → `null`; pcs with `2.5`, L with `2.505`, `1.000`, `-1` refused under `reorderPoint`; L with `2.5` → `2.50`; a blank category and a name of 151 refused; an extra `quantity` or `averageCost` is refused (strict). `PartUpdateRequestSchema`: a blank reason refused.
- [ ] **Step 4: Run** `pnpm --filter @bmi/shared test -t "REQ-INV-001"`. Expected: FAIL, the modules do not exist.
- [ ] **Step 5: Implement.** The reorder point is checked in a transform of the whole object, because it needs the unit.
- [ ] **Step 6: Run again** and `pnpm --filter @bmi/shared build`. Expected: PASS. Run the E2E once for the record of RED: it fails at the missing page. It stays red until Task 7.
- [ ] **Step 7: Commit and push:** `test(e2e): parts master journey [TASK-302, FLW-WHM-04]` and `feat(shared): part rules and schemas [TASK-302, REQ-INV-001, DEC-178]`.

### Task 2: An inactive part gets no stock

**Files:** modify `apps/api/src/ports/stock-ledger.ts`, `core/inventory/{stock-ledger,stock-movement}.ts`, `infra/db/stock-ledger-gateway.ts`, their specs and `test/integration/inventory/stock-ledger.test.ts`.

**Interfaces, produces:** `StockPosition` gains `isActive: boolean`; `StockRefusal` gains `'InactivePart'` with the sentence `${sku} is inactive: activate the part first.`

- [ ] **Step 1: Write the failing tests**, `describe('BR-06 … inactive part (DEC-178)')`, unit and integration: on an inactive part at 0, a GR of 5, a GRC of +2, a GIR of 4 and an SA of +1 → `InactivePart`; a price-only GRC is posted and changes the average; a document of +2 and −2 on it is posted (the result is 0); one refused SKU rolls back the other SKU of the document.
- [ ] **Step 2: Run** `pnpm --filter @bmi/api test -t "stock ledger"` and `test:int -t "BR-06"`. Expected: FAIL, the GR is posted.
- [ ] **Step 3: Implement:** read `is_active` in `lockPositions`; check each position once after the movements are applied and before `insertCards`.
- [ ] **Step 4: Run again.** Expected: PASS.
- [ ] **Step 5: Commit and push:** `feat(inventory): an inactive part gets no stock [TASK-302, BR-06, DEC-178]`.

### Task 3: The gateway and its locks

**Files:** create `apps/api/src/ports/parts.ts`, `infra/db/part-gateways.ts`, `test/integration/inventory/part-gateway.test.ts`; extend `test/integration/harness/parts.ts` with `insertPlannedLine(sku, spkId, qty)` and `insertOpnameRow(sku, userId, status)`, and `harness/stock-lines.ts` so that `insertReceiptLine` takes an optional client (an uncommitted line); add `harness/locks.ts` with `untilBlocked(pid)`, which polls `pg_blocking_pids`.

**Interfaces, produces:**

```ts
export interface PartRow { id: number; sku: string; name: string; category: string | null; unit: PartUnit; brand: string | null;
  quantity: string; reorderPoint: string; averageCost: string; rack: string | null; isActive: boolean; version: number }
export type PartFields = Pick<PartRow, 'sku' | 'name' | 'category' | 'unit' | 'brand' | 'reorderPoint' | 'rack'>;
export interface PartCardRow { id: number; at: Date; type: StockTxType; documentNumber: string; qtyIn: string; qtyOut: string; balanceAfter: string }
export interface UsedOnRow { spkId: number; spkNumber: string; vehicleId: number; licensePlate: string; quantity: string; lastIssuedAt: Date }
/** The open documents that name a part, by number, oldest first (REQ-INV-003). */
export interface PartBlockers { openSpks: string[]; draftReceipts: string[]; openOpnames: string[] }
export interface PartGateway {
  list(): Promise<PartRow[]>;                                   // by SKU; inactive ones too
  summary(): Promise<{ active: number; belowReorder: number; outOfStock: number; stockValue: string }>;
  categoriesInUse(exceptId?: number): Promise<string[]>;        // oldest first; an edit leaves its own part out
  findById(id: number, options?: { forUpdate?: boolean }): Promise<PartRow | null>;
  skuTaken(sku: string, exceptId?: number): Promise<boolean>;   // deleted rows count
  isNamed(sku: string): Promise<boolean>;                       // any row of the seven tables
  blockers(sku: string): Promise<PartBlockers>;
  latestCards(sku: string, limit: number): Promise<{ total: number; cards: PartCardRow[] }>;
  usedOn(sku: string, limit: number): Promise<{ total: number; rows: UsedOnRow[] }>;
  insert(fields: PartFields): Promise<number>;                  // PartSkuTakenError on the unique index of sku
  update(id: number, fields: PartFields, version: number): Promise<void>;   // same, and ConcurrentUpdateError
  setActive(id: number, active: boolean, version: number): Promise<void>;
  /** For a document before it writes a new line: FOR KEY SHARE in SKU order; PartNotOfferedError names the SKU. */
  holdActive(skus: readonly string[]): Promise<void>;
}
export interface PartGateways { parts: PartGateway; audit: AuditGateway; idempotency: IdempotencyGateway }
```

- [ ] **Step 1: Write the failing integration tests**, `describe('REQ-INV-003 part gateway')`:
  - `isNamed`: false for a new part; true after one row in each of the seven tables (`it.each`), each on its own part; the foreign keys to `parts_catalog.sku` in `pg_constraint` are exactly those seven.
  - `blockers`: `it.each` over the six open SPK statuses → named; Rejected, Completed, Cancelled and a soft-deleted SPK → not; a Draft receipt → named, a Posted one and a deleted Draft → not; an opname in Draft and Pending_Approval → named, Approved → not; a `spk_check_items` row → nothing.
  - `usedOn`: GI 4 on two steps of one SPK and GIR 1 → one row with `7.00` and the last issue date; GI 4 with GIR 4 → no row; 11 SPKs → 10 rows, total 11. `latestCards`: 12 cards → the 10 newest by id, total 12.
  - `summary`: the figures of Task 1 on five parts, with the value exact to the cent.
  - `holdActive`: refuses an unknown SKU and an inactive one by name; takes `['B','A']`.
  - **Locks**, each with two or three connections of `testPool()` and real transactions, going on only when `untilBlocked` shows that the waiting one waits: (1) an uncommitted receipt line, then `findById(forUpdate)` waits and `blockers` then names the receipt; (2) after its rollback it names nothing; (3) `findById(forUpdate)` first, then `holdActive` waits and refuses after the commit; (4) the same when `setActive` has already run; (5) two transactions that each wrote a line, then a `findById(forUpdate)` that is seen waiting, then both call `StockLedger.post`: all three finish without `40P01`.
- [ ] **Step 2: Run** `pnpm --filter @bmi/api test:int -t "part gateway"`. Expected: FAIL, the module does not exist.
- [ ] **Step 3: Implement.** Prove test (4) once with `for('no key update')` in place of `for('update')`, record that failure in the evidence, and put it back.
- [ ] **Step 4: Run again.** Expected: PASS.
- [ ] **Step 5: Commit and push:** `feat(inventory): parts gateway with its locks [TASK-302, REQ-INV-001, REQ-INV-003]`.

### Task 4: The service and the routes

**Files:** create `core/inventory/{part-service.ts,part-service.spec.ts}`, `http/parts/parts.controller.ts`, `test/integration/inventory/parts.test.ts`; modify `app.module.ts`, `core/audit/audit-format.ts`, `infra/db/audit-log-gateways.ts`, `shared/schemas/audit.ts` and their tests; regenerate `@bmi/api-client`.

**Interfaces, consumes:** Task 1 schemas, Task 3 port. **Produces:** `PartService` with `list(actor)`, `detail(actor, id)`, `stockCards(actor, id)`, `create(actor, request, key)`, `update(actor, id, request, key)`, `deactivate(actor, id, request, key)`, `activate(actor, id, request, key)`; `PART_MESSAGES`; `deactivateBlockOf(part, blockers): string | null`. Operation ids `listParts`, `getPart`, `getPartStockCards`, `createPart`, `updatePart`, `deactivatePart`, `activatePart`.

Sentences, exact:

```text
This part does not exist.
Another part already uses this SKU.
SKU and unit are locked: an SPK or a document names this part.
This part is already inactive.   /   This part is already active.
3 pcs are still in stock.
SPK-A and SPK-B are open.   /   SPK-A is open.
Goods Receipt GR-A is a draft.   /   Goods Receipts GR-A and GR-B are drafts.
Stock opname SA-A is not approved yet.   /   Stock opnames SA-A and SA-B are not approved yet.
```

`deactivateBlockOf` joins the ones that apply with a space; more than five of a kind reads `SPK-1, SPK-2, SPK-3, SPK-4, SPK-5 and 2 more are open.`

- [ ] **Step 1: Write the failing unit tests** of `deactivateBlockOf`: none → null; each alone; all four together; seven SPKs; `2.50` L → `2,5 L are still in stock.`
- [ ] **Step 2: Write the failing integration tests** over HTTP, `describe('AC-INV-005 …')` and `describe('REQ-INV-001 …')` to `REQ-INV-003`:
  - quantity 3 → 409 with the sentence, the part stays active, no audit row; quantity 0 → 200, Inactive, one audit row `deactivate`; each blocker alone → 409; activate → 200; deactivate an inactive part and activate an active one → 403.
  - create: 201 with quantity `0.00` and average `0.0000`; a body with a quantity → 400; a taken SKU and the SKU of a soft-deleted row → 409; two creates of one SKU at once → one 201 and one 409, one row; category `oil` → `Oil`.
  - update: without a reason 400; with it 200, version + 1, audit with before, after and the reason; a stale version 409; an issue posted in between does not raise the version and the save passes; SKU or unit of a named part 409, its name and rack still 200; an unnamed part takes a new SKU and unit; two renames to one SKU at once → one 200 and one 409; the only part with `ban dalam` becomes `Ban Dalam`; pcs with the stored reorder point 2,5 → 400.
  - the same key again → the same answer and one audit row; the same key with another body → 409.
  - list: parts in SKU order, the inactive one included, summary, categories, `allowedActions`; detail: `lock`, `deactivateBlock`, Used on; 404; cards newest first.
  - planner → 403 on all seven routes; Warehouse Manager and System Admin → 200; the allowed-actions contract of the harness with the refusals `[403, 409]`, on an active, a blocked and an inactive part.
  - audit log: the area Inventory filters the record, and it is named by its SKU.
- [ ] **Step 3: Run** `pnpm --filter @bmi/api test:int -t "AC-INV-005"`. Expected: FAIL, 404 for the routes.
- [ ] **Step 4: Implement** in the order of checks of §5.39; then `pnpm gen:client && pnpm --filter @bmi/api-client build`.
- [ ] **Step 5: Run again** with `-t "REQ-INV-00"`, the audit suites, `check:layers`. Expected: PASS.
- [ ] **Step 6: Commit and push:** `feat(inventory): parts master routes [TASK-302, REQ-INV-001, REQ-INV-002, REQ-INV-003, AC-INV-005]`.

### Task 5: Inventory and PartDetail

**Files:** create `apps/web/lib/parts-api.ts`, `components/inventory/{PartList,PartDetail,InventoryPages}.tsx`, `part-format.ts`, `parts.test.tsx`, `app/(app)/inventory/page.tsx`, `app/(app)/inventory/[id]/page.tsx`; modify `components/kit/{DataTable.tsx,kit.test.tsx}`, `app/globals.css` (`.metric`, re-created with the tokens of DESIGN.md).

**Interfaces, produces:** `partsApi(given?)` with `list, get, stockCards, create, update, deactivate, activate` (the writes take a key); `quantityText(value, unit, { always?: boolean })`, with `formatNumber` → `14`, `120 L`, `12.500 mL`, and with `always` `14 pcs`; the `DataTable` column gains `filterText?: (row: Row) => string`, used by search and filter in place of `value`; `unitText(unit)` → `m²` for `m2`; `PART_TONES` (OK success, Low warning, Out of stock danger, Inactive neutral).

- [ ] **Step 1: Write the failing component tests** with a fake api:
  - list: the four figures, the six columns of the artboard (SKU, Part, Stock, Reorder, Avg cost, Status); the first row is selected and its card is loaded; a click on another row changes the card; with the first answer arriving last, the card still belongs to the last click; `No stock movements yet.`; `Latest 10 of 12`; Add part only with `create`; none of the hidden controls; an empty catalog says `No parts yet.`; a name with `<b>` is text.
  - detail: the rows of the Part card, average `Rp 85.000,0000`, `—` for no rack, brand or category; `Not used yet.`; links to the SPK and the vehicle only with `spk.view` and `vehicle.view`; Edit part only with `edit`; a 404 and the id `abc` show one sentence.
  - kit: with `selectedKey` given, a row has `tabIndex` 0 and Enter and Space select it; without it nothing changes; a key pressed on the link inside the row does not select; with `filterText`, `85.000` finds the row with value 85000 and the sort stays by number.
- [ ] **Step 2: Run** `pnpm --filter @bmi/web test inventory kit`. Expected: FAIL.
- [ ] **Step 3: Implement** against the artboards; the numeric columns sort by number.
- [ ] **Step 4: Run again.** Expected: PASS.
- [ ] **Step 5: Commit and push:** `feat(web): inventory list and part detail [TASK-302, REQ-INV-001]`.

### Task 6: AddPart, PartEdit and PartDeactivate

**Files:** create `components/inventory/PartForm.tsx`, `part-form.test.tsx`, `app/(app)/inventory/new/page.tsx`, `app/(app)/inventory/[id]/edit/page.tsx`.

**Interfaces, consumes:** `partsApi`, `PartRequestSchema`, `PartUpdateRequestSchema`, `typedQuantity`, `useLeaveGuard`, `ConfirmDialog`.

- [ ] **Step 1: Write the failing component tests:**
  - add: the fields of the artboard in its order without the part item type; `2,5` with L sends `2.50`; `1.000` and `-1` show a sentence and send nothing; New category… opens a text field that is sent; success opens `/inventory/:id`.
  - edit: filled from the part; with a lock SKU and unit cannot be changed and the note says why; the note always says that quantity and average cost are not edited here; a missing reason is refused in the form; a 409 keeps every typed value; a second click sends the same key, a changed form a new one.
  - deactivate: the button only when allowed, else the note holds the block sentence; dialog `Deactivate Air filter?`, `Stops new use; history stays.`, Keep and Deactivate part; a refusal shows its sentence; success opens PartDetail.
  - an inactive part: the note of the artboard with Activate part, no Deactivate part; activating stays on the page and keeps what was typed, and Save changes after it sends the new version.
  - Cancel with changes asks first (C-12); so does Deactivate part, before its dialog.
  - a reorder point of 12500 mL fills the field as `12500`.
- [ ] **Step 2: Run** `pnpm --filter @bmi/web test part-form`. Expected: FAIL.
- [ ] **Step 3: Implement.** The reason sits in the bottom bar, as on Edit vehicle.
- [ ] **Step 4: Run again.** Expected: PASS.
- [ ] **Step 5: Commit and push:** `feat(web): add, edit and deactivate a part [TASK-302, REQ-INV-002, REQ-INV-003]`.

### Task 7: Gates, review, QA and records

- [ ] **Step 1: Trial seed:** five parts with stock through the ledger (OK, Low, Out of stock, in L, Inactive) in `trial-seed.ts` and its test, so that the owner sees real screens.
- [ ] **Step 2: Run the journey** `inventory-flw-whm-04.spec.ts`. Expected: PASS.
- [ ] **Step 3: Run the gates** of WORKFLOW_STANDARDS §4 once: build, typecheck, lint, format, layers, client drift, migration drift, secrets, coverage, unit, full integration, full E2E (`E2E_SERVER_START_MS=300000`, `TZ=UTC`). List the known local-only failures by name.
- [ ] **Step 4: One fresh read-only agent reviews the whole branch** (ADR-0002, high tier), with a web accessibility look at the five screens. Fix every Critical and Important finding test-first; run the affected gates again.
- [ ] **Step 5: QA:** each screen beside its artboard at 1440 × 900; fix or record every difference.
- [ ] **Step 6: Records:** `specs/evidence/TASK-302.tdd.md`; TASK-302 done in `tasks.source.mjs`; `build-tasks.mjs`; `check-coverage.mjs --tests` prints "Coverage OK"; CONTEXT row 71 and the Resume block; `AGENT_LOG.md` with the workflow audit; `FILE_MAP.md`.
- [ ] **Step 7: Screenshots from the running web app** of the five screens, sent to the owner.
- [ ] **Step 8: Commit, push and ask the owner** for "Ya, buat PR".

## Execution

Recommended: **Native**. Tasks 3 to 6 share one set of types and run one after another, and the computer has little memory; the independent whole-branch review stays.
