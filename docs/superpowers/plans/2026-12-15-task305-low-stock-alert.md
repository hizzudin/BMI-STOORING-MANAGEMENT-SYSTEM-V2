# TASK-305 Reorder point and low stock alert: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every stock-reducing movement, a reorder point that is raised, an inactive part that is activated, and each Setup → Live Go live raises the Low Stock alert of §5.42 for the Warehouse Manager through the existing NotificationCenter, with the rule, the dedupe keys, the `Live` gate, the locks and the seeds proved by tests.

**Architecture:** One `LowStockAlert` in `core/inventory/low-stock.ts` behind the `LowStockAlerts` port sends the notices with the alert's three gateways (notifications, system mode, low stock). `StockLedger.post` calls it after writing the cards, keyed by each movement's stock card; `PartService` calls it after a raised reorder point or an activation; `SystemModeService` calls it after the `go_live` switch with the Go live audit record id and sweeps the active parts with `isBelowReorder`. The gateway groups carry `lowStockAlerts`; production builders build the real alert, the seeds pass `NoLowStockAlert`. No migration, route, screen or permission changes; the existing NotificationCenter shows the notice and opens `/inventory/<id>`. `lowStockNotice` is pure in `@bmi/shared`.

**Tech Stack:** NestJS, Drizzle, PostgreSQL, Zod, Vitest, Playwright, Next.js (no web source change), big.js helpers from `@bmi/shared`.

**Spec:** `specs/design.md` §5.42 (approved by the owner on 2026-12-15 after the independent ADR-0002 review, DEC-181 and DEC-182); REQ-INV-009 in `docs/prd/areas/4.13-inv.md`; the REQ-NTF-005 matrix in `docs/prd/areas/4.19-ntf.md`; the artboards `Design Artifact/shell/NotificationCenter.html` and `Design Artifact/dashboard/DashboardWarehouse.html` (artboard only; the screen is TASK-615); FLW-WHM-03.

## Global constraints

- `core/**` imports only `ports/` and `@bmi/shared`; no migration, no new table or column, no new route, screen, permission or `allowedActions` change, and no OpenAPI/client change.
- Every notice is written in the event's transaction, as kind `Alert`, to the active `Warehouse_Manager` accounts only (`activeUsersWithRoles`), link `/inventory/<id>`, title/body/link from `lowStockNotice`, nothing in `Setup`, and a retry adds nothing (NFR-01).
- Dedupe keys: `low-stock:card:<stock card id>` for a movement, `low-stock:part:<part id>:<new version>` for a raised reorder point or activation, `low-stock:go-live:<audit record id>:<sku>` for a Go live. One notice per recipient and event, one InApp delivery `Sent`, no Push row.
- Lock order: document → files → parts in SKU order → `app_settings` (`system_mode`, `FOR SHARE`) → notifications (`users` key share). Go live takes `app_settings` `FOR UPDATE` and no part lock; nothing holds `app_settings` while taking a part lock. The switch creates the `system_mode` row as `Setup` when it is absent; the alert treats an absent row as `Setup`.
- The rule is `isBelowReorder` only (`@bmi/shared`), never `partStatus === 'Low'`, never JavaScript numbers. The go-live sweep filters the active, not deleted parts from the gateway with `isBelowReorder` itself. The seeds use `NoLowStockAlert` although both seeds write `Live` directly; no seed writes a notification.
- Do not change `partStatus`, `isBelowReorder`, the ledger's quantity/cost rules, the NotificationCenter code, its look, or existing tests' expectations. Existing direct `StockLedger` callers and harnesses get the new second argument with `NoLowStockAlert` where they are not testing the alert.
- Screen and notice text is English; numbers use NFR-09; dates `YYYY-MM-DD`. Every new test title starts with `REQ-INV-009` (the E2E step stays in the existing FLW-WHM-03 `AC-INV-002` test). Files are staged by name; commits name TASK-305 and the rule/decs. One test command at a time (about 1 GB free memory); no server is left running.

## Success criteria

- `int "REQ-INV-009"` is green, every new test was seen failing first, and the full unit and integration suites pass (known local-only failures listed separately).
- The review's points are tests: seeds write no notice although `Live`; the alert and Go live wait for each other's `system_mode` lock in two connections; the movement key is the stock card id; the sweep matches `isBelowReorder` at its edges; five-part, GIR, OB-in-Setup, Setup movement/edit and the one-InApp-delivery/no-Push assertions.
- FLW-WHM-03's new step and FLW-WHM-04 are green; no NotificationCenter, Inventory, PartDetail or stock card screen changed; the full E2E passes with the UTC database session.
- The trial app shows the alert in the bell and the Alerts tab and opens the part; the screenshots are with the evidence.

## Review focus

Inputs the spec implies but does not name; the task and test that owns it are in brackets.

1. Two reducing movements of one SKU in one document, and a retried request: two cards give two notices with two card keys, and a retry gives none (`REQ-INV-009 two reducing lines of one SKU in one document send two notices keyed by their cards`, `REQ-INV-009 the same correction with the same Idempotency-Key adds no notice`; Tasks 2, 3).
2. Go live and an alert in flight: an alert waits for the Go live exclusive lock and a Go live waits for the alert's shared lock; no notice is lost or duplicated (`REQ-INV-009 the alert waits for the Go live exclusive lock`, `REQ-INV-009 Go live waits for the shared mode lock`; Task 5).
3. Setup stays silent: a reducing movement, an OB, and a part edit raising the reorder point in Setup write nothing, and only a Go live sweeps (`REQ-INV-009 an OB in Setup and a movement in Setup send no notice`, `REQ-INV-009 raising the reorder point in Setup sends no notice`, `REQ-INV-009 a back-to-setup sends no notice`; Tasks 3, 4, 5).
4. Reorder-point and activation edges: a new part sends none; a raised reorder point alerts and a lowered, equal or other-field edit does not; an inactive part activated at 0 with a reorder point above 0 alerts; the stored rounded reorder point is printed (`REQ-INV-009 a new part with a reorder point at 0 sends no notice`, `REQ-INV-009 raising the reorder point to a value at or above the stock sends one notice with the part key`, `REQ-INV-009 activating an inactive part at 0 with a reorder point sends one notice; deactivation sends none`, `REQ-INV-009 lowStockNotice prints the stored reorder point`; Tasks 1, 4).
5. The sweep and its recipients: 0 with a reorder point and exactly at the limit alert; reorder point 0, inactive and deleted do not; one notice per active Warehouse Manager, a System Admin-only account and the Planner get none (BR-14 gives an account one role, so a dual-role account cannot exist), one InApp delivery and no Push (`REQ-INV-009 the go-live sweep uses isBelowReorder at its edges`, `REQ-INV-009 each stored notice has one InApp Sent delivery and no Push row`; Tasks 3, 4, 5).

## File structure

| File | Responsibility |
| --- | --- |
| `packages/shared/src/parts/index.ts`, `parts.test.ts` | `lowStockNotice` (title, body, link) and its tests |
| `apps/api/src/ports/low-stock.ts` (new) | `LowStockPart`, `LowStockMovement`, `LowStockGateway`, `LowStockAlerts`, `LowStockGateways` |
| `apps/api/src/ports/stock-ledger.ts` | `StockPosition` gains `id`, `name`, `reorderPoint`; `insertCards` returns ids |
| `apps/api/src/ports/system-mode.ts` | `read` lock option; `SystemModeGateways` gains `lowStockAlerts` |
| `apps/api/src/ports/goods-receipts.ts`, `ports/parts.ts` | their gateway groups gain `lowStockAlerts` |
| `apps/api/src/core/inventory/low-stock.ts` (new), `low-stock.spec.ts` (new) | `LowStockAlert`, `NoLowStockAlert`, their unit tests |
| `apps/api/src/core/inventory/stock-ledger.ts` | raises the movement notices after the cards, keyed by card id |
| `apps/api/src/core/inventory/part-service.ts` | raises the notice after a raised reorder point or an activation |
| `apps/api/src/core/iam/system-mode-service.ts` | locks `system_mode` for the switch; sweeps after `go_live` with the audit id |
| `apps/api/src/infra/db/low-stock-gateways.ts` (new) | `DrizzleLowStockGateway.activeParts()` |
| `apps/api/src/infra/db/stock-ledger-gateway.ts` | reads `id`, name, reorder point under the part lock; returns card ids in order |
| `apps/api/src/infra/db/receipt-gateways.ts`, `part-gateways.ts`, `system-mode-gateways.ts` | build the real `LowStockAlert` into their group |
| `apps/api/src/infra/db/seed-part.ts`, `trial/trial-seed.ts`, `e2e-database-cli.ts` | `NoLowStockAlert` in the seeds; E2E seed reorder point 2; no-notification guard |
| `apps/api/src/core/inventory/receipt-service.ts`, `correction-service.ts` | pass `gateways.lowStockAlerts` to the ledger |
| `apps/api/test/integration/inventory/low-stock.test.ts` (new) | the `REQ-INV-009` route, ledger, seed and lock tests, including a `seedPart` no-alert fixture with a Goods Issue |
| `apps/api/test/integration/inventory/receipt-harness.ts`, `harness/stock-lines.ts` | part reorder point, notices/deliveries, an issue document with several lines |
| direct ledger callers and their tests | `NoLowStockAlert` (unit and integration fixtures listed in Task 3) |
| `apps/api/test/integration/trial/trial-seed.test.ts` | no notification after the trial seed; the two low parts |
| `apps/web/e2e/inventory-flw-whm-03.spec.ts` | the one new E2E step (found by the notice title and body) |
| `specs/evidence/TASK-305.tdd.md`, `specs/CONTEXT.md`, `AGENT_LOG.md`, `specs/tools/tasks.source.mjs` | records at the end |

---

### Task 1: The shared notice, the E2E step and the seed

**Files:** modify `packages/shared/src/parts/index.ts`, `packages/shared/src/parts/parts.test.ts`, `apps/web/e2e/inventory-flw-whm-03.spec.ts`, `apps/api/src/infra/db/e2e-database-cli.ts`.

**Produces:**

```ts
// packages/shared/src/parts/index.ts
export interface LowStockNoticePart {
  id: number;
  name: string;
  sku: string;
  quantity: string;
  unit: PartUnit;
  reorderPoint: string;
}
/** DEC-181: the title and body of §5.42 and the link /inventory/<id>. */
export function lowStockNotice(part: LowStockNoticePart): { title: string; body: string; link: string };
// title: `Low stock: ${name}`
// body:  `SKU: ${sku} · Quantity: ${formatNumber(quantity)} ${unitLabel(unit)} · Reorder point: ${formatNumber(reorderPoint)} ${unitLabel(unit)}`
// link:  `/inventory/${id}`
```

- [ ] **Step 1:** Add the step to the end of the existing `AC-INV-002` test in `inventory-flw-whm-03.spec.ts` (the correction to 2 is already there): open the bell (`getByRole('button', { name: /^Notifications/ })`), expect the dialog `Notifications`, find the notice by its title `Low stock: Air filter E2E` and its body `SKU: E2E-GR-01 · Quantity: 2 pcs · Reorder point: 2 pcs` inside it (other specs' Go live sweeps can leave older notices with the same title), click it, expect `/inventory/\d+$` and the heading `Air filter E2E`. Set the E2E seed part `E2E-GR-01` reorder point from `'0'` to `'2'`.
- [ ] **Step 2:** Write the failing shared unit tests: title and body with `pcs` (the unit is printed), `L` with `2,50` and `1250`, `m2` as `m²` and `cm2` as `cm²`; a 150-character name; the stored reorder point `'5.00'` prints `5`; the link `/inventory/<id>`. Run `pnpm --filter @bmi/shared test -t "lowStockNotice"` → missing export.
- [ ] **Step 3:** Implement `lowStockNotice`; the same command passes. Commit the RED tests and the GREEN implementation separately.
- [ ] **Step 4:** Build shared, API and web with the seed change but no alert code (`pnpm --filter @bmi/shared build && pnpm --filter @bmi/api build && pnpm --filter @bmi/web build`); start Redis; run `e2e/inventory-flw-whm-03.spec.ts` with `E2E_SERVER_START_MS=300000`, `workers: 1`, `TZ=UTC` and the UTC database session; it fails at the missing notice (the RED of the E2E). Record the failure. Stop the servers.

### Task 2: `LowStockAlert`, `NoLowStockAlert` and the ports

**Files:** create `apps/api/src/ports/low-stock.ts`, `apps/api/src/core/inventory/low-stock.ts`, `apps/api/src/core/inventory/low-stock.spec.ts`; modify `apps/api/src/ports/system-mode.ts`.

**Produces:**

```ts
// ports/low-stock.ts
export interface LowStockPart {
  id: number; sku: string; name: string; unit: PartUnit;
  quantity: string; reorderPoint: string; isActive: boolean;
}
/** One card-writing movement: the part after the movement and the quantity before it. */
export interface LowStockMovement { cardId: number; before: string; part: LowStockPart }
export interface LowStockGateway { activeParts(): Promise<LowStockPart[]>; }  // active, not deleted, SKU order
export interface LowStockAlerts {
  movements(events: readonly LowStockMovement[]): Promise<void>;
  part(part: LowStockPart, version: number): Promise<void>;
  goLive(auditId: number): Promise<void>;
}
export interface LowStockGateways {
  notifications: NotificationGateway;
  systemMode: Pick<SystemModeGateway, 'read'>;
  lowStock: LowStockGateway;
}
// core/inventory/low-stock.ts
export class LowStockAlert implements LowStockAlerts { constructor(gateways: LowStockGateways); }
export class NoLowStockAlert implements LowStockAlerts { /* all three resolve without sending */ }
// ports/system-mode.ts
read(options?: { lock?: 'share' | 'update' }): Promise<{ mode: SystemMode; wentLiveAt: Date | null }>;
```

- [ ] **Step 1:** Write the failing unit tests with fake gateways (they record `send`, `activeUsersWithRoles` and the `lock` passed to `read`): a reducing movement that leaves the part low sends the `Alert` notice from `lowStockNotice` with recipients from `activeUsersWithRoles(['Warehouse_Manager'])` and key `low-stock:card:<cardId>`; a rise, a price-only movement, reorder point 0, inactive, above the limit send none; a movement to 0 sends; the notice prints the quantity after the movement; two events of one SKU send two keys; five events send five; the recipients are read once per operation; the mode is read with `{ lock: 'share' }` and in Setup nothing is sent and no recipient is read; `part(part, version)` sends `low-stock:part:<id>:<version>` only when low and Live; `goLive(auditId)` filters `activeParts()` with `isBelowReorder` (0 with a reorder point and exactly at the limit included; reorder point 0 and inactive excluded), reads the recipients once and sends `low-stock:go-live:<auditId>:<sku>`; `NoLowStockAlert` never sends. Titles start `REQ-INV-009`.
- [ ] **Step 2:** `pnpm --filter @bmi/api test low-stock` fails (missing ports/class); implement and the same command passes. Commit.

### Task 3: The stock ledger raises the alert; the seeds stay silent

**Files:** modify `apps/api/src/ports/stock-ledger.ts` (`StockPosition`, `StockLedgerGateway.insertCards`), `apps/api/src/infra/db/stock-ledger-gateway.ts`, `apps/api/src/core/inventory/stock-ledger.ts`, `apps/api/src/ports/goods-receipts.ts`, `apps/api/src/infra/db/receipt-gateways.ts`, `apps/api/src/core/inventory/{receipt-service,correction-service}.ts`, `apps/api/src/infra/db/seed-part.ts`, `apps/api/src/infra/db/trial/trial-seed.ts`, `apps/api/src/infra/db/e2e-database-cli.ts` (the no-notification guard), and the direct ledger callers and their tests (`core/inventory/stock-ledger.spec.ts`, `test/integration/inventory/{stock-ledger,gr-correction,goods-receipt-post,part-gateway,parts}.test.ts`, `test/integration/inventory/stock-card-harness.ts`, `test/integration/db/goods-receipts-0024.test.ts`); create `apps/api/src/infra/db/low-stock-gateways.ts`, `apps/api/test/integration/inventory/low-stock.test.ts`; modify `test/integration/inventory/receipt-harness.ts`, `test/integration/harness/stock-lines.ts`, `test/integration/trial/trial-seed.test.ts`.

**Produces:**

```ts
// ports/stock-ledger.ts
export interface StockPosition {
  id: number; name: string; unit: PartUnit; isActive: boolean;
  qty: string; reorderPoint: string; averageCost: string;
}
export interface StockLedgerGateway {
  lockPositions(skus: readonly string[]): Promise<Map<string, StockPosition>>;  // reads the new fields under FOR NO KEY UPDATE
  cardsOf(...): Promise<Map<string, StockCardEntry[]>>;
  insertCards(cards: readonly StockCardEntry[]): Promise<number[]>;              // ids in the order given
  savePosition(...): Promise<void>;
}
// core/inventory/stock-ledger.ts
export class StockLedger {
  constructor(gateway: StockLedgerGateway, private readonly alerts: LowStockAlerts);
  post(document: StockDocument, movements: readonly StockMovement[]): Promise<PostedMovement[]>;
}
// ports/goods-receipts.ts (and ports/parts.ts in Task 4)
export interface ReceiptGateways { /* ... */ lowStockAlerts: LowStockAlerts; }
// infra/db/low-stock-gateways.ts
export class DrizzleLowStockGateway implements LowStockGateway {
  constructor(tx: DbTransaction);
  activeParts(): Promise<LowStockPart[]>;   // is_active and deleted_at IS NULL, by sku
}
```

- [ ] **Step 1:** Extend `receipt-harness.ts` with `part({ reorderPoint })` and helpers to read `notifications` and `notification_deliveries`; add an issue-document helper in `harness/stock-lines.ts` that makes one goods issue with several lines and returns their item ids. Write the failing integration tests in `low-stock.test.ts` (each test clears `notification_deliveries` and `notifications` first and uses its own SKUs): a GR correction to the limit sends one notice per active Warehouse Manager (`warehouse`, `second`), none to the System Admin or the Planner, with the title/body/link of §5.42, kind `Alert`, key `low-stock:card:<GRC card id>` and exactly one InApp `Sent` delivery and no Push row; the same request with the same `Idempotency-Key` adds none; a correction refused by an open stock opname leaves none; a second fall sends a second notice with its own card key; a price-only correction and a Goods Receipt that raises the stock send none; a Goods Issue document with five parts at their limit sends five; two reducing lines of one SKU in one document send two notices keyed by their two card ids; a negative stock opname variance through the ledger sends one; a GIR (issue reversal) sends none; an OB that counts stock down to a low level in Setup sends none; a reducing movement in Setup through the ledger harness sends none (set `app_settings.system_mode` to `Setup` and restore `Live`); a `seedPart` fixture in Live mode with a receipt of 2 and an issue of 1 at reorder point 2 (an SPK fixture for the issue) leaves no notice through the seed helper; the trial seed test asserts no notification row and `TRL-BRK-07` (2, reorder point 3) and `TRL-CLT-02` (0, reorder point 1) below their reorder points. Add the guard at the end of `e2e-database-cli.ts`: the E2E seed fails if a notification row exists after it.
- [ ] **Step 2:** `TZ=UTC TEST_DATABASE_URL=…/bmi_dev pnpm --filter @bmi/api test:int -t "REQ-INV-009"` fails (no notices).
- [ ] **Step 3:** Implement the gateway fields and the ordered `insertCards` ids; `StockLedger.post` builds one event per card-writing movement with the before quantity and the after part, and calls `alerts.movements` after the cards and positions are written; build the real `LowStockAlert` into `receiptGateways` from the transaction gateways (`DrizzleNotificationGateway`, `DrizzleSystemModeGateway`, `DrizzleLowStockGateway`); pass `gateways.lowStockAlerts` from `receipt-service` and `correction-service`; put `NoLowStockAlert` in `seedPart`, in the trial seed's `inSeed` gateways (override the real builder), and in every direct test caller of `StockLedger`; add the `DrizzleLowStockGateway` active-parts query.
- [ ] **Step 4:** The `REQ-INV-009` run and `test/integration/inventory`, `test/integration/db`, `test/integration/trial`, and `pnpm --filter @bmi/api test` pass; commit.

### Task 4: A raised reorder point and an activated part

**Files:** modify `apps/api/src/ports/parts.ts`, `apps/api/src/infra/db/part-gateways.ts`, `apps/api/src/core/inventory/part-service.ts`; extend `apps/api/test/integration/inventory/low-stock.test.ts`.

**Produces:** `PartGateways.lowStockAlerts: LowStockAlerts` and its real builder in `partGateways`; `PartService` calls `lowStockAlerts.part(part, version)` after an `update` whose stored reorder point is higher than the stored one before it, and after an `activate`, with the after row's new version; create, deactivate, a lowered or equal reorder point and other-field edits do not call it. The `part` passed is `{ id, sku, name, unit, quantity, reorderPoint, isActive }` from the after row.

- [ ] **Step 1:** Write the failing integration tests: a new part with reorder point 5 at 0 sends no notice; `PATCH` raising the stored reorder point from 2 to 5 at 0 sends one notice per Warehouse Manager with key `low-stock:part:<id>:<new version>`, title/body/link and the stored rounded reorder point printed (for a request written as `2`, the body prints `2`); lowering it, keeping it, or editing only the rack sends none; deactivating a part at 0 sends none; activating an inactive part at 0 with a reorder point above 0 sends one with the activation's new version; a raise in Setup sends none (use the System Admin token, set the mode directly, restore Live); a System Admin-only account and the Planner get none (BR-14 gives an account one role, so a dual-role account cannot exist).
- [ ] **Step 2:** `TZ=UTC TEST_DATABASE_URL=…/bmi_dev pnpm --filter @bmi/api test:int -t "REQ-INV-009"` fails; implement; it passes with `test/integration/inventory`, `pnpm --filter @bmi/api test`; commit.

### Task 5: The Go live sweep and the system-mode lock

**Files:** modify `apps/api/src/ports/system-mode.ts`, `apps/api/src/infra/db/system-mode-gateways.ts`, `apps/api/src/core/iam/system-mode-service.ts`; extend `apps/api/test/integration/inventory/low-stock.test.ts`.

**Produces:**

```ts
// ports/system-mode.ts
export interface SystemModeGateways {
  systemMode: SystemModeGateway; audit: AuditGateway; idempotency: IdempotencyGateway;
  lowStockAlerts: LowStockAlerts;
}
// infra/db/system-mode-gateways.ts
// read({ lock }): FOR UPDATE (create the row as Setup first when absent) or FOR SHARE on the system_mode row;
//   no lock reads as before; an absent row is Setup. The builder puts the real LowStockAlert in lowStockAlerts.
// core/iam/system-mode-service.ts
// switch(): read({ lock: 'update' }); const auditId = await gateways.audit.write(...);
// if (rule.to === 'Live') await gateways.lowStockAlerts.goLive(auditId);
```

- [ ] **Step 1:** Write the failing integration tests: from Setup, a Go live sends one notice per active, not deleted part that is low to each active Warehouse Manager: stock 0 with a reorder point above 0 and exactly at the limit alert; above, reorder point 0, inactive and a soft-deleted part do not; title/body/link, key `low-stock:go-live:<the go_live audit record id>:<sku>`; each has one InApp `Sent` delivery and no Push row; the System Admin and Planner get none; no notice in Setup before the Go live. Back to Setup sends nothing; a second Go live sends again for the parts still low with the new audit key; a Go live retried with the same `Idempotency-Key` adds none; a Go live on a database with no `system_mode` row creates it as Setup first and still sweeps (end of the signed-in tests, restore Live). Finally, two connections with `pg_blocking_pids`: one holds `read({ lock: 'update' })` (what Go live holds) and a real `LowStockAlert.movements` in the other waits until it commits, then sends; one holds `read({ lock: 'share' })` and `read({ lock: 'update' })` in the other waits until it commits. Also, with the `system_mode` row deleted, two connections prove both orders: Go live holds the row and the alert waits then sends; a movement holds the row and Go live waits then sweeps it. Set the mode directly for the tests that need Setup; the one `back-to-setup` test comes after the signed-in tests.
- [ ] **Step 2:** `TZ=UTC TEST_DATABASE_URL=…/bmi_dev pnpm --filter @bmi/api test:int -t "REQ-INV-009"` fails; implement the switch, the audit id, the sweep call, the lock read and the builder, with the shared read creating the `system_mode` row as Setup using `INSERT ... ON CONFLICT DO NOTHING` before `FOR SHARE` too; run `REQ-INV-009`, `test/integration/inventory`, `pnpm --filter @bmi/api test`; commit.

### Task 6: Gates, and stop before the final whole-branch review

- [ ] **Step 1:** Run `pnpm --filter @bmi/shared test`, `pnpm --filter @bmi/api test`, `pnpm --filter @bmi/web test`; fix anything outside the known local-only list.
- [ ] **Step 2:** Format the touched files (`pnpm exec prettier --write <files>`), then `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm check:layers`, `pnpm check:client`, `pnpm check:secrets`; the API contract did not change, so no `gen:client` is expected; `node specs/tools/check-coverage.mjs --tests` prints Coverage OK.
- [ ] **Step 3:** `TZ=UTC TEST_DATABASE_URL=…/bmi_dev pnpm --filter @bmi/api test:int -t "REQ-INV-009"` (the `_Verify_`) and the full integration run once, in UTC; list the known local-only failures (BR-10 `identity-schema`, NFR-14 `real-transactions`, the 8 queue tests without Redis, the skipped S3 contract) separately, never as passed.
- [ ] **Step 4:** Build, start the local E2E stack (Redis in WSL, no dev API on 3001, `E2E_SERVER_START_MS=300000`, `workers: 1`), and run `e2e/inventory-flw-whm-03.spec.ts`, `e2e/inventory-flw-whm-04.spec.ts`, then the full `pnpm e2e`, with `TZ=UTC` and the UTC database session. Stop the servers afterward.
- [ ] **Step 5:** Record the gate results and stop. Stop before the final whole-branch review: the lead arranges it (the owner is asked first). Do not open a PR.

### Task 7: After the independent branch review — QA, evidence, records, PR gate

- [ ] **Step 1:** Take the review findings from the lead; fix every Critical and Important finding test-first (see it fail first), list deferred Minor findings and your rulings in the evidence.
- [ ] **Step 2:** QA against the running web app on `bmi_trial` at 1440 × 900 as the Warehouse Manager (accounts from `.data/trial-accounts.md`, never print a password): make a Goods Receipt correction that brings a part to or below its reorder point (for example `GR-TRIAL-0003` on `TRL-BRK-07` from 2 to 1), then capture the bell with its badge, the NotificationCenter All and Alerts tabs with the notice unread and after the click (read), and the PartDetail it opens; check Inventory, PartDetail and the Stock card are unchanged; compare NotificationCenter with its artboard and record the table in the evidence. Send the screenshots to the lead before the PR question; stop the servers.
- [ ] **Step 3:** Write `specs/evidence/TASK-305.tdd.md` in the TASK-304 evidence structure: owner decisions (DEC-181, DEC-182), ADR-0002 review (verdict, 0/7/7, changes, owner answer), plan and commit ledger, RED then GREEN per suite with counts, gates and the known local-only failures, QA table, the final whole-branch review, rulings and skills.
- [ ] **Step 4:** In `specs/tools/tasks.source.mjs` set TASK-305 `done: true` and extend its scope with anything learned; `node specs/tools/build-tasks.mjs`; `node specs/tools/check-coverage.mjs --tests`. Add a `specs/CONTEXT.md` session row numbered by `next-numbers.mjs` (75 on 2026-12-15; recheck) and the Resume update, and a newest-first `AGENT_LOG.md` row with the workflow audit; update `FILE_MAP.md` if the three new files need listing.
- [ ] **Step 5:** Report to the lead with the screenshots, test counts, QA result and workflow audit; the PR only on **"Ya, buat PR"**, the merge only on **"Ya, merge setelah hijau"** after a green CI whose log shows `REQ-INV-009` ran; then record the merge on `main` per handoff Part F and report the PR link, the merge commit and that TASK-306 is next (do not start it).
