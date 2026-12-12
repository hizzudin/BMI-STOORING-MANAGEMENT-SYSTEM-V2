# TASK-301 Inventory tables and the stock ledger: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Approved:** the product owner, 2026-12-12, "Ya, setujui (Native)".

**Goal:** Every change of part stock goes through one function that writes the stock card, the quantity and the moving average together, or changes nothing.

**Architecture:** Migration `0022` adds the §9.7 and §9.8 tables. A pure function computes one movement; a small service locks the parts, applies the movements of one document and writes the cards through a port inside the caller's transaction. A deferred database trigger is the second line of defence.

**Tech Stack:** PostgreSQL, Drizzle, TypeScript, Vitest, `big.js` through `@bmi/shared`.

**Spec:** `specs/design.md` §5.37 (approved 2026-12-12), `PRD.md` BR-06 and DEC-176, `docs/prd/data-model.md` §9.7, §9.8, §9.13.

## Global constraints

- Backend only: no route, screen, permission, number issuing, lots (TASK-315) or reconciliation job (TASK-312).
- `core/**` imports only `ports/` and `@bmi/shared`; decimals only through `@bmi/shared`, never floating point.
- Average cost has 4 decimals, rounded half up after each movement (NFR-16).
- Every foreign key is `ON DELETE RESTRICT`; `stock_cards` is append-only.
- The entity is SPK. Commits name TASK-301 and the rule IDs; files are staged by name.
- Migration number 0022: run `node specs/tools/next-numbers.mjs` again before writing it.

## Success criteria

- `unit @bmi/api "stock ledger"` and `int "BR-06"` are green, and each was seen failing first.
- The D-12 drift test and the §9.0 convention test are green with the new tables.
- All gates are green except the known local-only failures, which are listed by name.

## Review focus

Inputs the spec implies but does not name; each has its test in the task in brackets.

1. The same SKU on two lines of one document: both cards are right and in order (Task 3).
2. Two documents with the same SKUs in opposite order, both with their lines written before the ledger is called: both finish (Task 3).
3. A quantity that is zero, negative or not whole, or a negative price: refused, nothing written (Task 2).
4. A price correction when the stock is already zero, or when the value would go below zero: the average stays (Task 2).
5. A blank document number, an issue with no SPK, or a SKU with no live catalog row: refused, nothing written (Task 3).

## File structure

| File | Responsibility |
| --- | --- |
| `apps/api/migrations/0022_inventory.sql` (new) | the sequences, 11 tables, the open references, the triggers |
| `apps/api/src/infra/db/schema/index.ts` | the Drizzle definitions and `allTables` |
| `apps/api/src/infra/db/conventions.ts` | the TX-18 exception |
| `apps/api/src/ports/stock-ledger.ts` (new) | the types and the gateway interface |
| `apps/api/src/core/inventory/stock-movement.ts` (new) | the pure `applyMovement` and `StockLedgerError` |
| `apps/api/src/core/inventory/stock-ledger.ts` (new) | `StockLedger.post` |
| `apps/api/src/infra/db/stock-ledger-gateway.ts` (new) | the Drizzle adapter |
| `apps/api/test/integration/harness/parts.ts` (new) | `insertPart`, used by every suite that needs a SKU |
| `apps/api/test/integration/db/inventory-0022.test.ts` (new) | the migration |
| `apps/api/test/integration/inventory/stock-ledger.test.ts` (new) | the ledger on real transactions |

The design note names one file for the pure function and the service; they are two small files in the same folder, so the unit test needs no port.

---

### Task 1: The inventory tables

**Files:** create the migration, `harness/parts.ts` and `inventory-0022.test.ts`; modify `schema/index.ts`, `conventions.ts`, `conventions.test.ts`, `engine/completion-gateways.test.ts`, `engine/completion.test.ts`, `spk/spk-document.test.ts` (two places).

**Interfaces, produces:** the tables of §9.7 and §9.8 exactly as `data-model.md` has them; Drizzle exports `partsCatalog`, `goodsReceipts`, `goodsReceiptItems`, `grCorrections`, `goodsIssues`, `goodsIssueItems`, `stockAdjustments`, `stockAdjustmentItems`, `stockCards`, `spkPurchases`, `spkPurchaseLines`; `insertPart(sku: string, name?: string): Promise<string>` (does nothing when the SKU exists, returns the SKU).

- [ ] **Step 1: Write the failing migration tests**, `describe('BR-06 migration 0022 inventory')`:
  - the 11 tables exist with `id`, `created_at`, `updated_at`; `parts_catalog`, `goods_receipts` also have `deleted_at`;
  - `it.each`: `spk_parts.sku` → `parts_catalog`, `spk_parts.goods_issue_item_id` → `goods_issue_items`, `spk_check_items.sku` → `parts_catalog`, `gr_corrections.goods_receipt_item_id` → `goods_receipt_items`, all `confdeltype = 'r'`;
  - the five sequences count up by 1;
  - `stock_cards` refuses an UPDATE and a DELETE (`/append-only/`);
  - checks: a blank correction reason, a correction that changes nothing, a card with both in and out, an Opname variance without a reason are refused; an Opening line with a unit cost and no reason is accepted;
  - a soft-deleted part keeps its SKU (`duplicate key`), a soft-deleted receipt frees its number;
  - `UPDATE parts_catalog SET stock_qty = 5` fails at commit (`/stock card/`), and so does a card that differs from the part; a new part with 0 and no card commits;
  - on a separate database migrated up to 0021 with one `spk_parts` row naming an unknown SKU, `runMigrations` rejects with `0022_inventory.sql` and `parts_catalog` does not exist.
- [ ] **Step 2: Write the failing convention tests** in `conventions.test.ts`: a full unique column that a foreign key refers to is accepted; another full unique column on the same table is still reported.
- [ ] **Step 3: Run both files.** Expected: FAIL, `relation "parts_catalog" does not exist`, and the probe index reported.
- [ ] **Step 4: Write the migration, the Drizzle definitions and the exception.**
  - Order: sequences, tables in dependency order, indexes, the append-only trigger, `refuse_stock_without_card()` with two `CREATE CONSTRAINT TRIGGER … DEFERRABLE INITIALLY DEFERRED` (on `parts_catalog` after INSERT or UPDATE, on `stock_cards` after INSERT), then the three `ALTER TABLE … ADD CONSTRAINT`.
  - The trigger compares the part's `stock_qty` and `average_cost` at commit with `balance_after` and `average_after` of its card with the highest id, or 0 and 0.
  - Plain columns with a comment: `parts_catalog.part_item_type_id`, `spk_purchase_lines.tyre_id` (TASK-501).
  - `conventions.ts`: skip an index that is the `conindid` of a foreign key.
- [ ] **Step 5: Add `insertPart` to the four existing inserts with a SKU.** Run the two new files, `drift`, and the three changed suites. Expected: PASS.
- [ ] **Step 6: Commit and push:** `feat(db): inventory tables and the stock card guard [TASK-301, BR-06, DEC-124, DEC-176, TX-18]`.

### Task 2: One movement, pure

**Files:** create `ports/stock-ledger.ts`, `core/inventory/stock-movement.ts`, `core/inventory/stock-movement.spec.ts`.

**Interfaces, produces:**

```ts
// ports/stock-ledger.ts
export interface StockPosition { qty: number; averageCost: string }
export type StockMovement =
  | { type: 'GR'; sku: string; qty: number; unitPrice: string }
  | { type: 'GRC'; sku: string; lineQty: number; linePrice: string; qtyChange: number; newUnitPrice: string | null }
  | { type: 'GI'; sku: string; qty: number }
  | { type: 'GIR'; sku: string; qty: number; unitCost: string }
  | { type: 'SA'; sku: string; countedQty: number }
  | { type: 'OB'; sku: string; countedQty: number; unitCost: string };
// core/inventory/stock-movement.ts
export type StockRefusal = 'UnknownPart' | 'NotEnoughStock' | 'LineBelowZero' | 'InvalidMovement';
export class StockLedgerError extends Error { readonly code: StockRefusal; readonly sku: string; readonly available?: number }
export interface AppliedMovement { position: StockPosition; qtyIn: number; qtyOut: number; unitCost: string; writesCard: boolean }
export function applyMovement(position: StockPosition, movement: StockMovement): AppliedMovement;
```

- [ ] **Step 1: Write the failing tests**, `describe('stock ledger: one movement')`, with these figures (position → movement → position):

  | Case | Start | Movement | Expected |
  | --- | --- | --- | --- |
  | AC-INV-001 | 10 @ 80000 | GR 10 @ 100000 | 20 @ 90000.0000 |
  | rounding | 1 @ 10 | GR 2 @ 10.0001 | 3 @ 10.0001 (10.00006…) |
  | GI | 20 @ 90000 | GI 5 | 15 @ 90000, card cost 90000.0000 |
  | GI to zero | 5 @ 90000 | GI 5 | 0 @ 90000 |
  | AC-STK-001 | 5 @ 1 | GI 8 | `NotEnoughStock`, `available` 5 |
  | GIR | 10 @ 100 | GIR 10 @ 80 | 20 @ 90 |
  | DEC-176 price | 6 @ 100000 | GRC line 10 @ 100000, price 120000 | 6 @ 120000, 0 in, 0 out, card cost 120000 |
  | price, small line | 20 @ 60 | GRC line 5 @ 100, price 60 | 20 @ 50 |
  | quantity down | 6 @ 100 | GRC line 10 @ 100, change −2 | 4 @ 100 |
  | both | 10 @ 100 | GRC line 10 @ 100, change 2, price 120 | 12 @ 120 |
  | value below zero, quantity | 10 @ 10 | GRC line 10 @ 100, change −5 | 5 @ 10 |
  | value below zero, price | 10 @ 60000 | GRC line 10 @ 100000, price 10000 | 10 @ 60000 |
  | corrected to zero | 2 @ 100 | GRC line 2 @ 100, change −2 | 0 @ 100 |
  | price at zero stock | 0 @ 100 | GRC line 5 @ 100, price 120 | 0 @ 100, writes a card |
  | line below zero | 10 @ 1 | GRC line 3 @ 1, change −4 | `LineBelowZero` |
  | stock below zero | 1 @ 1 | GRC line 5 @ 1, change −2 | `NotEnoughStock` |
  | SA down, up | 10 @ 50 | SA 7; SA 12 | 7 @ 50, out 3; 12 @ 50, in 2 |
  | SA equal | 10 @ 50 | SA 10 | `writesCard` false |
  | AC-INV-006 | 0 @ 0 | OB 420 @ 76500 | 420 @ 76500, in 420 |
  | OB cost only | 5 @ 10 | OB 5 @ 12 | 5 @ 12, writes a card |
  | OB equal | 5 @ 10 | OB 5 @ 10 | `writesCard` false |

  `it.each` for `InvalidMovement`: GR, GI and GIR with 0, −1 and 1.5; a counted quantity of −1 and 1.5; a correction of 0.5; a negative price on GR, GRC, GIR and OB. One test that 0.1 and 0.2 stay exact: 1 @ 0.1, GR 1 @ 0.2 → 2 @ 0.1500.
- [ ] **Step 2: Run** `pnpm --filter @bmi/api test -t "stock ledger"`. Expected: FAIL, the module does not exist.
- [ ] **Step 3: Implement `applyMovement`** with the table of §5.37; the GRC value is `qty × avg + min(lineQty, qty) × (newPrice − linePrice) + qtyChange × newPrice`.
- [ ] **Step 4: Run again.** Expected: PASS.
- [ ] **Step 5: Commit and push:** `feat(inventory): stock movement and moving average [TASK-301, BR-06, DEC-176, NFR-16]`.

### Task 3: Posting a document

**Files:** modify `ports/stock-ledger.ts`; create `core/inventory/stock-ledger.ts`, `infra/db/stock-ledger-gateway.ts`, `test/integration/inventory/stock-ledger.test.ts`.

**Interfaces:** consumes Task 2. Produces:

```ts
// ports/stock-ledger.ts
export interface StockDocument {
  number: string; userId: number; at: Date;
  issuedTo: { spkId: number; vehicleId: number } | null; // required for GI and GIR
}
export interface StockCardEntry {
  sku: string; type: StockTxType; documentNumber: string; spkId: number | null; vehicleId: number | null;
  qtyIn: number; qtyOut: number; balanceAfter: number; unitCost: string; averageAfter: string; userId: number; at: Date;
}
export interface StockLedgerGateway {
  /** The live parts among `skus`, locked in SKU order until the transaction ends. */
  lockPositions(skus: readonly string[]): Promise<Map<string, StockPosition>>;
  insertCards(cards: readonly StockCardEntry[]): Promise<void>;
  /** `movedAt` null: only the cost changed, `last_movement_at` stays. */
  savePosition(sku: string, position: StockPosition, movedAt: Date | null): Promise<void>;
}
// core/inventory/stock-ledger.ts
export interface PostedMovement { sku: string; qtyIn: number; qtyOut: number; unitCost: string; balanceAfter: number; averageAfter: string }
export class StockLedger { constructor(gateway: StockLedgerGateway); post(document: StockDocument, movements: readonly StockMovement[]): Promise<PostedMovement[]> }
```

- [ ] **Step 1: Write the failing integration tests**, `describe('BR-06 stock ledger')`, through `DrizzleUnitOfWork`:
  - a GR of two lines writes one card per line with document, user, time, in, balance, unit cost and average, and `last_movement_at` equals the passed time;
  - the same SKU twice in one document: balances 10 then 15, ids in that order, one final position;
  - GI writes `spk_id` and `vehicle_id` and returns the average as unit cost; GR leaves both NULL;
  - a price-only correction writes a 0/0 card and leaves `last_movement_at`;
  - SA with no difference writes nothing and returns the position;
  - two lines, the second refused: no card, no change of either part (NFR-01);
  - the work of the caller throws after `post`: nothing stays;
  - blank document number, GI without `issuedTo` → `InvalidMovement`; unknown and soft-deleted SKU → `UnknownPart`;
  - concurrency, 5 in stock: two GI of 5 in parallel → one fulfilled, one `NotEnoughStock`, stock 0, one card;
  - two transactions insert `goods_receipt_items` for A and B, meet at a barrier, then post A, B and B, A: both fulfil and the stock is the sum;
  - `version` of the part is unchanged after a post.
- [ ] **Step 2: Run** `pnpm --filter @bmi/api test:int -t "BR-06"`. Expected: FAIL, the module does not exist.
- [ ] **Step 3: Implement the service and the adapter.** The adapter locks with `ORDER BY sku FOR NO KEY UPDATE`. To prove the barrier test, run it once with `FOR UPDATE`, record the deadlock, and put the lock back.
- [ ] **Step 4: Run again, then `check:layers`.** Expected: PASS.
- [ ] **Step 5: Commit and push:** `feat(inventory): post a document to the stock ledger [TASK-301, BR-06, NFR-01, NFR-03, TX-03, TX-05, TX-06, TX-07]`.

### Task 4: Gates, review and records

- [ ] **Step 1: Run the gates:** build, typecheck, lint, format, layers, client, secrets, coverage check, unit, full integration, full E2E (`E2E_SERVER_START_MS=300000`, `TZ=UTC`, UTC session). List the known local-only failures by name.
- [ ] **Step 2: One independent read-only agent reviews the whole branch** (ADR-0002, high tier). Fix every accepted finding test-first and run the affected gates again.
- [ ] **Step 3: Records:** `specs/evidence/TASK-301.tdd.md`; TASK-301 done in `tasks.source.mjs`; `build-tasks.mjs`; `check-coverage.mjs --tests` prints "Coverage OK"; the CONTEXT row and Resume block; `AGENT_LOG.md`; the workflow audit.
- [ ] **Step 4: Commit, push and ask the owner** for "Ya, buat PR".

## Execution

Recommended: **Native**. Three small tasks share the same types and tables, so a new context per task costs more than it protects; the independent whole-branch review stays.
