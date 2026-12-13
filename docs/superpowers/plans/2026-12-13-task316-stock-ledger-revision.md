# TASK-316 Stock ledger revision: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Approved:** the product owner, 2026-12-13, "Ya, setujui (Native)", with the rule for units without a cost.

**Goal:** A receipt correction, a reversal and a stock opname give the stock and the average cost that DEC-177 describes, with part quantities of two decimals.

**Architecture:** Each stock card names its receipt or issue line, so a pure function can apply the history of a SKU again with the corrected lines. The ledger reads that history only when a movement needs it. Quantities travel as text and are read by one parser in `@bmi/shared`.

**Tech Stack:** PostgreSQL, Drizzle, TypeScript, Vitest, `big.js` through `@bmi/shared`.

**Spec:** `specs/design.md` §5.38 (approved 2026-12-13) and the parts of §5.37 that it keeps; DEC-177 in `PRD.md`; `docs/prd/data-model.md` §9.7 and §9.8.

## Global constraints

- Backend only: no route, screen, lot, reversal state or opname status (TASK-302 to TASK-315).
- Migration `0023` touches only what §5.38 lists. `goods_receipts` (supplier, invoice, `vendor_other`) belongs to TASK-303 and TASK-313.
- `core/**` imports only `ports/` and `@bmi/shared`. A quantity or a price is never a JavaScript number in a calculation.
- Average cost: 4 decimals, rounded half up after each card (NFR-16). Quantity: `NUMERIC(10,2)`.
- A cost saved on an SPK line never changes (BR-07). The SPK document of an existing SPK does not change.
- `stock_cards` stays append-only; every foreign key is `ON DELETE RESTRICT`.
- The entity is SPK. Commits name TASK-316 and the rule IDs; files are staged by name. Run `next-numbers.mjs` again before writing the migration.

## Success criteria

- `unit @bmi/api "stock ledger"` and `int "BR-06"` are green, and each new test was seen failing first.
- Both examples of DEC-177 (1) give Rp 103.333,3333 and Rp 87.500, in the unit test and through the database.
- The SPK document golden files are unchanged; drift and the §9.0 conventions are green.

## Review focus

Inputs the spec implies but does not name; the task with the test is in brackets.

1. Units without a cost (a surplus was posted, then the only receipt was corrected to 0) must not pull down the next receipt price (Task 3, 4).
2. One document that corrects the same line twice, or corrects a line and another line of the same SKU: the second sees the first (Task 4).
3. A quantity typed as `2,5`, `1e3`, `2.505`, an empty text, or above 99.999.999,99: refused with `InvalidMovement`, not a database error (Task 1, 2).
4. A correction or reversal that names the line of another SKU, or a line that was never posted: refused (Task 4).
5. A quantity of 1000 or more still prints as `1000` in the SPK document, as it does today (Task 1, 2).

## File structure

| File | Responsibility |
| --- | --- |
| `packages/shared/src/quantity/index.ts` (new) | the units, the parser and the printer of a part quantity |
| `apps/api/migrations/0023_stock_ledger_revision.sql` (new) | decimal quantities, the line columns and checks of `stock_cards`, the unit check |
| `apps/api/src/infra/db/schema/index.ts` | the mirror |
| `apps/api/src/ports/stock-ledger.ts` | the movement and card types, `cardsOf` |
| `apps/api/src/core/inventory/stock-replay.ts` (new) | the pure `replay` and the shared average formula |
| `apps/api/src/core/inventory/stock-movement.ts` | one movement |
| `apps/api/src/core/inventory/stock-ledger.ts` | posts a document; reads the history when needed |
| `apps/api/src/infra/db/stock-ledger-gateway.ts` | the Drizzle adapter |
| `apps/api/src/infra/db/{spk-document-source,approval-gateways}.ts` | print a part quantity |
| `apps/api/test/integration/harness/stock-lines.ts` (new) | `insertReceiptLine(sku)` and `insertIssueLine(sku, spk)`: a card now needs a real line |

---

### Task 1: Part quantities in `@bmi/shared`

**Files:** create `packages/shared/src/quantity/{index.ts,quantity.test.ts}`; export it from `packages/shared/src/index.ts`.

**Interfaces, produces:**

```ts
export const PART_UNITS = ['pcs', 'set', 'L', 'mL', 'kg', 'g', 'm', 'cm', 'mm', 'm2', 'cm2'] as const;
export type PartUnit = (typeof PART_UNITS)[number];
export function isWholeUnit(unit: PartUnit): boolean; // pcs and set
/** 2 decimals as stored; may be negative. Throws RangeError. */
export function parseQuantity(value: string, unit: PartUnit): string;
/** For a reader: '4', '2,5', '1000'. No thousands separator: the SPK document already prints 1000. */
export function formatQuantity(value: string): string;
```

- [ ] **Step 1: Write the failing tests**, `describe('DEC-177 part quantity')`:
  - `parseQuantity`: `'2.5','L'` → `'2.50'`; `'4','pcs'` → `'4.00'`; `'4.00','pcs'` → `'4.00'`; `'-1.25','kg'` → `'-1.25'`; `'-0','L'` → `'0.00'`; `'99999999.99','L'` is accepted.
  - refused: `'2.5','pcs'`; `'2.5','set'`; `'2.505','L'`; `'2,5','L'`; `'1e3','L'`; `''`; `'ten'`; `'100000000','L'`.
  - `formatQuantity`: `'4.00'` → `'4'`; `'2.50'` → `'2,5'`; `'0.05'` → `'0,05'`; `'1000.00'` → `'1000'`; `'10.00'` → `'10'`.
- [ ] **Step 2: Run** `pnpm --filter @bmi/shared test -t "DEC-177"`. Expected: FAIL, the module does not exist.
- [ ] **Step 3: Implement** with `parseDecimal` and `roundHalfUp`; the plain-text form is checked with one regular expression before parsing.
- [ ] **Step 4: Run again.** Expected: PASS.
- [ ] **Step 5: Commit and push:** `feat(shared): part units and quantities with two decimals [TASK-316, DEC-177]`.

### Task 2: Migration 0023 and decimal quantities everywhere

The rules of §5.37 stay in this task; only the types and the line columns change.

**Files:** create the migration, `test/integration/db/stock-ledger-0023.test.ts`, `harness/stock-lines.ts`; modify the schema mirror, the port, the three ledger files, the two readers, and the tests `inventory-0022.test.ts`, `stock-ledger.test.ts`, `stock-movement.spec.ts`, `spk/spk-document.test.ts`, `engine/completion-gateways.test.ts`.

**Interfaces, consumes:** Task 1. **Produces:** `StockPosition { unit: PartUnit; qty: string; averageCost: string }`; every quantity in `StockMovement`, `StockCardEntry`, `AppliedMovement`, `PostedMovement` and `StockLedgerError.available` is `string`; `GR` and `GRC` gain `receiptItemId: number`, `GI` and `GIR` gain `issueItemId: number`; `StockCardEntry` gains `receiptItemId: number | null` and `issueItemId: number | null`.

- [ ] **Step 1: Write the failing migration tests**, `describe('BR-06 migration 0023 stock ledger revision')`:
  - `it.each` over the 13 quantity columns of `parts_catalog`, `goods_receipt_items`, `gr_corrections`, `goods_issue_items`, `stock_adjustment_items`, `stock_cards`, `spk_parts`: numeric, precision 10, scale 2;
  - `variance` is still generated: system 4.00, counted 2.50 gives `'-1.50'`;
  - a part with unit `box` is refused, each of the 11 units is accepted;
  - a GR card without a receipt line, an SA card with one, a GI card without an issue line: refused; a second GR card for one line and a second GI card for one line: `duplicate key`; two GRC cards for one line: accepted;
  - stock still cannot change without a card (`/stock card/`);
  - in a schema migrated to 0022 and rolled back afterwards (the pattern of `inventory-0022.test.ts`): an `spk_parts` row with 4 keeps its value as `4.00`; a part with the unit `box`, or a GR card, makes 0023 fail.
- [ ] **Step 2: Write the failing reader tests:** an SPK part line of 2.50 prints `2,5` in the SPK document and in the completion request, and 2 still prints `2`.
- [ ] **Step 3: Change the ledger tests** to text quantities and line ids, and add: 2.50 L at 40000 plus 1.25 L at 46000 is 3.75 at `42000.0000`; 1.5 pcs is refused with `InvalidMovement`.
- [ ] **Step 4: Run** `pnpm --filter @bmi/api test -t "stock ledger"` and `test:int -t "BR-06"`. Expected: FAIL on the column types and the missing ids.
- [ ] **Step 5: Write the migration and the mirror.** Order: drop trigger `parts_catalog_stock_has_card` and column `variance`; `ALTER COLUMN … TYPE NUMERIC(10,2)`; add `variance` and the trigger again, both as in 0022; the unit check; the two columns on `stock_cards` with their two checks, partial indexes and partial unique indexes (`WHERE transaction_type = 'GR'` and `= 'GI'`).
  - The check of `stock_adjustment_items` that uses `physical_qty = system_qty` must still be there afterwards; a test of 0022 proves it.
- [ ] **Step 6: Change the port, the ledger, the gateway and the two readers.** The readers print with `formatQuantity`; `completionLines` selects the raw quantity and formats it in the mapping.
- [ ] **Step 7: Run** both commands, `drift`, `conventions`, the SPK document and completion suites. Expected: PASS, no golden file changed.
- [ ] **Step 8: Commit and push:** `feat(db): decimal part quantities and the line of a stock card [TASK-316, BR-06, DEC-177]`.

### Task 3: Apply a history again

**Files:** create `apps/api/src/core/inventory/{stock-replay.ts,stock-replay.spec.ts}`.

**Interfaces, consumes:** `StockCardEntry` of Task 2. **Produces:**

```ts
export type ReplayCard = Pick<StockCardEntry,
  'type' | 'receiptItemId' | 'issueItemId' | 'qtyIn' | 'qtyOut' | 'unitCost'>;
export interface Replayed {
  averageCost: string;
  /** False when no receipt, return or opening balance is left to give a cost. */
  hasCost: boolean;
  /** By issue line: the cost it has with the corrected receipt lines. */
  issueCosts: ReadonlyMap<number, string>;
}
export function replay(cards: readonly ReplayCard[]): Replayed;
/** The receipt line as corrected so far, or null when no GR card names it. */
export function correctedLine(cards: readonly ReplayCard[], receiptItemId: number): { qty: string; unitPrice: string } | null;
/** (max(qty,0) × average + added × cost) / (max(qty,0) + added); the cost alone while `hasCost` is false. */
export function averageWith(stock: { qty: string; averageCost: string; hasCost: boolean }, added: string, cost: string): string;
```

- [ ] **Step 1: Write the failing tests**, `describe('stock ledger: replay')`. GR A means receipt line A; an arrow is a correction.

  | Case | History | Expected average |
  | --- | --- | --- |
  | DEC-177 first example | A 10 @ 100000, GI 8, B 10 @ 100000, A → 120000 | 103333.3333 |
  | DEC-177 second example | A 10 @ 80000, B 10 @ 100000, GI 15, B −4 | 87500.0000 |
  | DEC-176 example | A 10 @ 100000, GI 4, A → 120000 | 120000.0000 |
  | issued units are not priced again | A 10 @ 200, GI 9, B 10 @ 100, A → 100 | 100.0000 |
  | one line twice | A 10 @ 100, GI 4, A → 120, A → 110 | 110.0000 |
  | quantity and price | A 10 @ 100, A +2 → 120 | 120.0000 |
  | two lines, two receipts | A 10 @ 100, A2 10 @ 200, B 20 @ 300, A2 → 400 | 275.0000 |
  | below zero in between | A 10 @ 100, GI 8, B 10 @ 120, A −5 | 120.0000 |
  | opname, then correction | A 10 @ 100, SA −2, B 8 @ 200, A → 120 | 160.0000 |
  | opening balance after a receipt | A 10 @ 100, OB 10 @ 100 (0 in, 0 out), A → 120 | 100.0000 |
  | reversal | A 10 @ 1000000, GI 10, A → 100000, GIR 10 | 100000.0000; issue cost 100000.0000 |
  | reversal in two parts | A 10 @ 100, GI 10, A → 120, GIR 4, GIR 6 | 120.0000 |
  | only receipt to 0 | A 10 @ 100, A −10 | 0.0000, `hasCost` false |
  | receipt to 0 after an issue | A 10 @ 100000, GI 8, B 10 @ 120000, A −10, GIR 8 at its own card cost 100000 | 104000.0000; issue cost 100000.0000 |
  | units without a cost | A 10 @ 100, SA +3, A −10, B 10 @ 120 | 120.0000 |
  | empty history | none | 0.0000, `hasCost` false |

  `correctedLine`: no card → null; A 10 @ 100, −3, → 120, +1 → `{ qty: '8.00', unitPrice: '120.0000' }`.
- [ ] **Step 2: Run** `pnpm --filter @bmi/api test -t "stock ledger"`. Expected: FAIL, the module does not exist.
- [ ] **Step 3: Implement.** One pass collects the corrected lines, a second applies the cards; GRC is skipped in the second pass.
- [ ] **Step 4: Run again.** Expected: PASS.
- [ ] **Step 5: Commit and push:** `feat(inventory): recompute the average cost from the stock cards [TASK-316, BR-06, DEC-177, NFR-16]`.

### Task 4: The new rules in the ledger

**Files:** modify the port, `stock-movement.ts`, `stock-ledger.ts`, `stock-ledger-gateway.ts` and their tests.

**Interfaces, consumes:** Task 3. **Produces:**

```ts
// ports/stock-ledger.ts
| { type: 'GRC'; sku: string; receiptItemId: number; qtyChange: string; newUnitPrice: string | null }
| { type: 'GIR'; sku: string; issueItemId: number; qty: string }     // the cost comes from the history
| { type: 'SA'; sku: string; variance: string }                      // signed
// StockLedgerGateway
/** Every card of the locked `skus`, oldest first. */
cardsOf(skus: readonly string[]): Promise<Map<string, StockCardEntry[]>>;
// core/inventory/stock-movement.ts
export type StockRefusal = 'UnknownPart' | 'UnknownLine' | 'NotEnoughStock' | 'LineBelowZero' | 'NoCost' | 'InvalidMovement';
export function applyMovement(position: StockPosition, movement: StockMovement, history: readonly ReplayCard[]): AppliedMovement;
```

`post` reads the history of a SKU when it has a GRC or GIR in the document, or when its average cost is 0; for the others it passes an empty history. The history it passes includes the cards of this post so far.

- [ ] **Step 1: Write the failing unit tests**, replacing the GRC, GIR and SA rows of §5.37:
  - every correction and reversal row of the Task 3 table, posted through `applyMovement` one by one: the position equals the expected average and the real quantity (first example 12, second 1, below zero 7);
  - a GRC card carries the corrected price; a price-only correction has 0 in and 0 out; a correction at zero stock still changes the average;
  - `LineBelowZero` with the quantity left on the line; `NotEnoughStock` with the stock;
  - GRC or GIR for a line with no card of that SKU → `UnknownLine`;
  - SA −3 on 5 → 2, average unchanged; SA −6 on 5 → `NotEnoughStock`; SA +3 with no cost → `NoCost`, also after the only receipt was corrected to 0; SA 0 writes no card;
  - OB equal to the stock and cost writes a card;
  - GR 10 @ 120 on 3 units without a cost → 13 @ 120; on 3 units received at a price of 0 → 13 @ `92.3077`;
  - 300 movements from a fixed seed without corrections: after every step the average and the quantity equal `replay`; then one random correction, and the next live movements still equal `replay`.
- [ ] **Step 2: Write the failing integration tests**, `describe('BR-06 stock ledger revision')`:
  - both DEC-177 examples as posted documents; the cards are in order and the trigger accepts the commit;
  - issue lines written after `lockPositions` with its average, then `post`: `goods_issue_items.unit_cost` equals the card;
  - a reversal after a price correction returns at the corrected cost; the `unit_cost` of the original issue line is unchanged (BR-07);
  - the same line corrected twice in one document;
  - a correction and an issue of one SKU at the same time, in both orders: the final average equals `replay` of the stored cards;
  - an opname with one refused line posts nothing and names the SKU (NFR-01).
- [ ] **Step 3: Run** `pnpm --filter @bmi/api test -t "stock ledger"` and `test:int -t "BR-06"`. Expected: FAIL; the first example still gives the old average.
- [ ] **Step 4: Implement**, and remove the old GRC formula with its `lineQty` and `linePrice`. To prove the concurrency test, read the cards before the lock once, record the failure, and put the order back.
- [ ] **Step 5: Run both again, then `check:layers`.** Expected: PASS.
- [ ] **Step 6: Commit and push:** `feat(inventory): corrections, reversals and opnames by DEC-177 [TASK-316, BR-06, BR-07, DEC-177, TX-05, TX-06, TX-07]`.

### Task 5: Gates, review and records

- [ ] **Step 1: Run the gates:** build, typecheck, lint, format, layers, client, secrets, coverage check, unit, full integration, full E2E (`E2E_SERVER_START_MS=300000`, `TZ=UTC`). List the known local-only failures by name.
- [ ] **Step 2: One independent read-only agent reviews the whole branch** (ADR-0002, high tier). Fix every accepted finding test-first and run the affected gates again.
- [ ] **Step 3: Records:** `specs/evidence/TASK-316.tdd.md`; TASK-316 done in `tasks.source.mjs`; `build-tasks.mjs`; `check-coverage.mjs --tests` prints "Coverage OK"; the CONTEXT row and Resume block; `AGENT_LOG.md`; the workflow audit.
- [ ] **Step 4: Web screenshots from the running app** of the two screens that print a part quantity: the SPK document and the completion request. Send them to the owner.
- [ ] **Step 5: Commit, push and ask the owner** for "Ya, buat PR".

## Execution

Recommended: **Native**. Tasks 2 to 4 change the same types in the same four files, so a new context per task costs more than it protects; the independent whole-branch review stays.
