# Plan C — Multi-warehouse stock ledger and Stock Transfer: spec/PRD update

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the single-stock inventory wording with a per-warehouse ledger (quantities, moving-average cost, cards, receipts, issues, adjustments, opening, lots, tyres, reorder/low stock, reports) and add the two-party Stock Transfer module with In Transit, per-warehouse cost, and SPK-cycle approval — as decided in R-42..R-44.

**Architecture:** Documentation-only. Warehouses are `spk_targets` rows of kind Warehouse (Plan B). Parts stay a global master; `warehouse_parts` holds per-warehouse `stock_qty`, `average_cost`, `reorder_point`, `rack_location`; every stock document/ledger row carries `warehouse_id`. Stock Transfer is a new assignment module/step and a document with two-party dispatch/receive and In Transit. No application code, SQL migration or test is written.

**Tech Stack:** Markdown PRD/spec; static Design Artifact HTML; `next-numbers.mjs`, `build-tasks.mjs`, `check-coverage.mjs --tests`; Node content checks; Playwright screenshots.

**Spec:** `docs/superpowers/plans/2026-12-19-workflow-redesign-index.md` R-42, R-43, R-44, R-75, R-76 and Global constraints; current `PRD.md`, `docs/prd/areas/4.13-inv.md`, `4.4-stk.md`, `4.4a-pur.md`, `4.12a-ptr.md`, `4.14-tyr.md`, `4.15-apr.md`, `4.21-rpt.md`, `specs/design.md` §5.42 (existing low-stock rule), §5.46/§5.47 (new).

**Depends on:** Plan B merged. **Expected numbers:** DEC-186, DEC-187; PRD v2.98, v2.99.

## Global constraints

- Documentation only; no application code, SQL migration, seed or application test.
- Binding R-42..R-44; plan defaults: every stock movement is per warehouse; opening stock migrates to one main Warehouse target configured by an `app_settings.inventory_main_warehouse_id` setting; source/destination operations require the actor's Warehouse Manager role and an assignment to that warehouse (`warehouse_users`), System Admin override; the destination receive in R1 must receive the full dispatched quantity per line (no partial receipt; a physical discrepancy is handled by existing adjustment/opname routes, not in the transfer).
- New requirement IDs in `docs/prd/areas/4.13-inv.md`: `REQ-INV-015`..`REQ-INV-026` (baseline max 14). Add ACs/trace rows; link DEC-186 (multi-warehouse) and DEC-187 (transfer), ADR-0006. Update every existing `REQ-INV-*`, `REQ-STK-*`, `REQ-PUR-*`, `REQ-PTR-*`, `REQ-TYR-*` occurrence that assumes one stock/rack-only location; keep a written audit list in the task commit body.
- Do not create a second stock entity for transfer: the transfer document/ledger is part of inventory; no Purchase Run or separate Stock Request module (index R-31).
- Stage by name; commit per task; stop before PR/merge; records in the final task.

## Review Focus

1. **Stock exists once but is read as global** — quantity, average cost, reorder point and rack must never be read from `parts_catalog` for a warehouse operation after this plan; R-43 / Task 2/3 audit and grep.
2. **Transfer stock disappearing or double-counting in transit** — dispatch reduces the source (stock card `Transfer_Out`), In Transit holds the dispatched quantity outside both on-hand balances, receipt adds it at destination with the source cost carried; source low-stock alert fires on dispatch; R-44 / Task 2/3/5.
3. **Two-party authorization** — a Warehouse Manager can act only for an assigned warehouse (System Admin excepted); dispatch and receipt are distinct audited actions; the same person may do both only if assigned to both; R-44 / Task 2 and Task 4 acceptance.
4. **Moving average/cost at destination** — destination average = (old qty × old avg + received qty × source avg) / (old qty + received qty); no negative quantity at dispatch; R-44 / Task 3 with exact example.
5. **Standalone stock opname and opening balance drift** — both stay per warehouse; standalone approval route remains per warehouse; Plan F's SPK opname route is a separate route; R-43 / Task 2 and Task 5 check against Plan F.

## File structure and interfaces

| File | Responsibility / change |
| --- | --- |
| `docs/adr/0006-multi-warehouse-and-stock-transfer.md` (create) | ADR for per-warehouse stock and the two-party transfer; alternatives (rack-only moves, direct-on-dispatch) and consequences. |
| `PRD.md` | §4 index, §5 stock rules (BR-06/BR-07/BAR-01/02 etc. as instances), §7 UI, §9 pointer, §11 DEC-186/187, version bump; target-aware wording. |
| `docs/prd/areas/4.13-inv.md` | Add REQ-INV-015..026, ACs; amend existing stock requirements to per-warehouse; standalone opname wording; audit table. |
| `docs/prd/areas/4.4-stk.md`, `4.4a-pur.md`, `4.12a-ptr.md`, `4.14-tyr.md`, `4.15-apr.md`, `4.21-rpt.md` | Stock step source warehouse; Goods Receipt/issue/opname/opening/lots/tyres per warehouse; approvals for transfer; warehouse reports. |
| `docs/prd/data-model.md` | New/changed tables and ledger invariants (see Interfaces). |
| `specs/design.md` | New §5.46 Multi-warehouse stock ledger; §5.47 Stock Transfer; amend §5.42 low-stock wording for per-warehouse keys. |
| `docs/prd/ui.md`, `ui-action-map.md`, `flows.md`, `tdd-user-journeys.md`, `traceability.md` | Warehouse filter/selectors, transfer actions, flow/journey additions, traceability rows. |
| `Design Artifact/**` | Update every inventory artboard that shows stock/rack/cost/reorder/receipt/issue/opname/opening/reports/low stock; add `Design Artifact/inventory/StockTransfer.html` and `Design Artifact/steps/StockTransfer.html`; `Design Artifact/index.html` links. Use `Design Artifact/index.html` and `docs/prd/ui.md` to find the exact existing paths, list them in the task note before editing. |
| `specs/tools/tasks.source.mjs`, `specs/tasks.md` | Add TASK-321/322; update TASK-306..315 affected; regenerate. |
| `specs/CONTEXT.md`, `AGENT_LOG.md`, `AGENT_GUIDE.md`, `FILE_MAP.md`, `DESIGN.md` | Records; relevant sections only. |

**Interfaces produced (the names Plan D/F and the backlog reuse):**
- `warehouse_users(user_id, warehouse_id REFERENCES spk_targets(id), primary key(user_id, warehouse_id))`; a Warehouse Manager may act only on assigned warehouses; System Admin may act on all; this is a data-scope rule, not a new capability.
- `warehouse_parts(warehouse_id REFERENCES spk_targets(id), sku REFERENCES parts_catalog(sku), stock_qty numeric(18,3) NOT NULL DEFAULT 0 CHECK >= 0, average_cost numeric(18,4) NOT NULL DEFAULT 0, reorder_point numeric(18,3) NULL, rack_location text NULL, updated_at, primary key(warehouse_id, sku))`; `parts_catalog` keeps SKU master attributes and loses the stock/cost/reorder/rack columns (or marks them deprecated in the data model and removes them from all reads; no global fallback).
- `stock_cards.warehouse_id`, `goods_receipts.warehouse_id`, `goods_issues.warehouse_id`, `stock_adjustments.warehouse_id`, `stock_lots.warehouse_id`, tracked tyres' warehouse column (the existing tyre inventory column per data-model; audit and name it), opening-balance lines carry `warehouse_id`; all NOT NULL after the backfill to the main warehouse; indexes on `(warehouse_id, sku)` and date.
- `stock_transfers(id, transfer_no varchar unique, spk_id, assignment_id unique, source_warehouse_id, destination_warehouse_id, status 'Draft'|'Sent'|'In_Transit'|'Received'|'Closed'|'Cancelled', dispatched_by, dispatched_at, received_by, received_at, note, created_at, updated_at)`; `stock_transfer_items(id, transfer_id, sku, qty numeric(18,3) CHECK >0, source_cost numeric(18,4), lot_id nullable, tyre_id nullable, received_qty numeric(18,3) NULL, line_note)`; quantities in transit are derived from dispatched lines not yet received, not added to either warehouse's on-hand; no line may receive a different quantity in R1 (reject close if any line not fully received).
- Transfer ledger: on dispatch, source `Transfer_Out` stock card (cost = source average cost at dispatch, quantity decreases, low-stock rule per warehouse runs); on receive, destination `Transfer_In` stock card with the carried source cost and destination average recalculation; lots/tyres move warehouse/lot references on receipt; source/destination reorder/low stock per warehouse; audit and notifications.
- Stock Transfer step: module `Stock_Transfer`, executor role Warehouse_Manager (source for Dispatch, destination for Receive; System Admin override), verifier Planner, approver flow through SPK completion; step lifecycle: open → dispatch → In Transit (`In Progress`) → receive → `Submitted` → Planner `Verified` → SPK completion approval; no separate transfer approval; `Next step opens` follows Plan A; the step has one assignment row; `Next step opens` default `On_Submit`; dispatch/receive events are separate audit rows; the SPK target is the **source warehouse**; the destination is step config; both must be Warehouse targets and differ.

## Tasks

### Task 1: ADR-0006, DEC-186/187 and numbering

**Files:** Create `docs/adr/0006-multi-warehouse-and-stock-transfer.md`; Modify `PRD.md` §11 + version/title; `specs/CONTEXT.md` Resume.

- [ ] **Step 1:** `Select-String -Path PRD.md -Pattern 'DEC-186|DEC-187'` → none; run `node specs/tools/next-numbers.mjs`; record free values.
- [ ] **Step 2:** Write ADR-0006: context (single `parts_catalog` stock; no warehouse master/transfer), decision R-42/R-43/R-44, rejected alternatives (rack-only transfer, direct receive on dispatch, global average cost, one-party transfer), consequences (per-warehouse ledger, new tables, migration docs, two-party authorization, permissions, reports, tests). Add DEC-186/187 to §11 and bump versions as reported (expected v2.98/v2.99).
- [ ] **Step 3:** Verify both DECs in PRD; commit `docs(adr): multi-warehouse stock and stock transfer [DEC-186, DEC-187]`.

### Task 2: Multi-warehouse requirements (REQ-INV-015..021) and amendments

**Files:** Modify `docs/prd/areas/4.13-inv.md`, `4.4-stk.md`, `4.4a-pur.md`, `4.12a-ptr.md`, `4.14-tyr.md`, `4.15-apr.md`, `4.21-rpt.md`, `PRD.md` §4/§5/§7, `docs/prd/ui.md`, `ui-action-map.md`, `flows.md`, `tdd-user-journeys.md`, `traceability.md`, `specs/design.md` §5.46 (+ §5.42 amendment).

- [ ] **Step 1:** Failing check: `Select-String -Path docs/prd/areas/4.13-inv.md -Pattern 'REQ-INV-015'` → none. Run a written audit: grep every `stock_qty|rack_location|average_cost|reorder_point|warehouse|stock_cards` occurrence in the areas and list those that assume one warehouse; put the list in the task note.
- [ ] **Step 2:** Add REQ-INV-015..021 with ACs: 015 warehouses as target master (one main setting, active/deactivate rules), 016 per-warehouse balance/cost/reorder/rack, 017 per-warehouse stock cards + all documents carry warehouse, 018 per-warehouse receipts/issues/adjustments/opening/lots/tyres, 019 per-warehouse low stock/alert/reorder and dedupe, 020 reports/part deactivation across warehouses, 021 migration/default main warehouse and refusal of global writes. Amend every old requirement (REQ-INV-003/005/006/007/008/009/010/011/013, REQ-STK, REQ-PUR, REQ-PTR, REQ-TYR) so the warehouse is explicit; keep the standalone opname route; the default warehouse of a Stock step/GR is the plan config not a global; no global stock fallback. Exact ACs: source quantity never below zero; transfer in transit not in either on-hand; part deactivation allowed only when all warehouses zero and no pending opname (REQ-INV-003); reorder triggered per warehouse; low-stock dedupe per warehouse/SKU/card.
- [ ] **Step 3:** §5.46 design: per-warehouse ledger, locks (lock warehouse_stock rows in SKU order, document → files → parts → settings), moving average formula, per-warehouse alert gate, migration/backfill to main warehouse, data scope `warehouse_users`, ports/queries; update §5.42 low-stock rule for per-warehouse keys. Add traces and UI/flows for warehouse filter/selector.
- [ ] **Step 4:** Verify the seven REQ IDs and grep that no active requirement still uses global stock qty for a warehouse operation; commit `docs(spec): per-warehouse stock ledger and documents [TASK-321, DEC-186, REQ-INV-015..021]`.

### Task 3: Stock Transfer requirements (REQ-INV-022..026) and the module contract

**Files:** Modify `docs/prd/areas/4.13-inv.md`, `4.4-stk.md` (source warehouse link), `4.15-apr.md` (completion approval covers transfer), `PRD.md` §4/§5/§7, `specs/design.md` §5.47, `docs/prd/ui.md`, `ui-action-map.md`, `flows.md`, `tdd-user-journeys.md`, `traceability.md`.

- [ ] **Step 1:** Check `REQ-INV-022` is absent; run `node specs/tools/next-numbers.mjs` is not needed again (same plan numbering).
- [ ] **Step 2:** Add REQ-INV-022..026 and ACs: 022 transfer document/lines/status & Planner selection (source/destination Warehouse targets must differ, qty >0, stock available), 023 two-party dispatch/receive with In Transit and source/destination Warehouse Manager scoping + System Admin override, 024 ledger/cost/lots/tyres/stock cards + destination moving average + low stock at source, 025 SPK-cycle approval (Planner verify, Approver completion; no separate transfer approval; step submitted only on receive; Next step opens per step), 026 audit/notifications/invariants (no partial receipt in R1; full receive; no negative stock; idempotent dispatch/receive). Amend affected rules and flows; update `ui-action-map`, flows/journeys and traceability.
- [ ] **Step 3:** §5.47 design: module contract (executor role, verifier, step config source/destination Warehouses, fields/validation), step state diagram (Draft/Open → In Transit → Submitted → Verified), ledger transitions and formulas, notification recipients, locking/idempotency, no separate approval; audit events. Add traceability.
- [ ] **Step 4:** Verify `REQ-INV-022..026` in 4.13; `Select-String` for "separate approval" text to confirm removed/never added; commit `docs(spec): stock transfer module and approval route [TASK-322, DEC-187, REQ-INV-022..026]`.

### Task 4: Data model and invariants

**Files:** Modify `docs/prd/data-model.md`, `docs/prd/areas/4.13-inv.md` table lists, `specs/design.md` §5.46/§5.47.

- [ ] **Step 1:** Check `warehouse_parts` and `stock_transfers` absent in `docs/prd/data-model.md`.
- [ ] **Step 2:** Document the tables/columns/indexes/constraints from Interfaces: `warehouse_users`, `warehouse_parts`, warehouse columns on `stock_cards`/`goods_receipts`/`goods_issues`/`stock_adjustments`/`stock_lots`/tyre/opening lines, `stock_transfers`, `stock_transfer_items`; `app_settings.inventory_main_warehouse_id`; remove the global stock/cost/reorder/rack columns from active warehouse reads in `parts_catalog`. Add ledger invariants: quantity conservation (source - dispatched + received = balances; in-transit excluded), one active transfer per assignment, unique transfer_no, check the destination/source are active Warehouse targets, no negative on-hand, no partial receipt, received-only change of price average; migration/backfill to main warehouse; indexes. Document that no code/migration is written by this plan; the future TASK-321 migration implements these docs.
- [ ] **Step 3:** Update §5.46/§5.47 with the same table names and invariants; cross-reference goods issue `target_type/target_id` from Plan B and Stock step source warehouse; check that Plan D shared Stock names (`shared_steps`, slices) will attach to the per-warehouse issue; no contradictory global stock fields.
- [ ] **Step 4:** Verify via Node check that `warehouse_parts`, `stock_transfers`, `stock_transfer_items`, `warehouse_users` are present; commit `docs(data-model): per-warehouse stock and transfer tables [DEC-186, DEC-187]`.

### Task 5: Artboards and visual checks

**Files:** Modify the existing inventory/stock/receipt/issue/opname/opening/low-stock/report artboards that show stock data (find the exact list from `Design Artifact/index.html` and `docs/prd/ui.md`, record it in the task note); Create `Design Artifact/inventory/StockTransfer.html` (transfer list/status) and `Design Artifact/steps/StockTransfer.html` (step: source dispatch, In Transit tracker, destination receive, verify view); Modify `Design Artifact/index.html`, `docs/prd/ui.md`, `ui-action-map.md`.

- [ ] **Step 1:** List the existing artboard paths matching `Stock|Inventory|Opname|Receipt|Opening|Low|Warehouse` in the Design Artifact tree; note those needing a warehouse filter/selector or per-warehouse values.
- [ ] **Step 2:** Update those pages: warehouse selector/filter; stock list/cards show warehouse; receipt/issue/opening require a warehouse; reorder and low stock per warehouse; part detail shows per-warehouse balances; reports filter; transfer screens as specified (two-party actions, In Transit, received; no separate approval button). Use existing tokens/components; no code or copy from the HTML into the app.
- [ ] **Step 3:** Render the changed/new pages at 1440×900 with Playwright; no console errors; save screenshots; update index. Commit `docs(design): per-warehouse inventory and stock transfer artboards [TASK-321, TASK-322, DEC-186, DEC-187]`.

### Task 6: Backlog entries and affected unfinished tasks

**Files:** Modify `specs/tools/tasks.source.mjs`; regenerate `specs/tasks.md`; Modify `docs/prd/areas/4.13-inv.md` references.

- [ ] **Step 1:** Confirm TASK-321/TASK-322 free; run `next-numbers.mjs`.
- [ ] **Step 2:** Add **TASK-321** (`phase: 3`, title `Multi-warehouse stock ledger and per-warehouse documents`, req `REQ-INV-015..021`, ids `DEC-186`, `ADR-0006` and the existing BR/TX ids that already apply; tables `warehouse_parts`, warehouse columns, `warehouse_users`; screens stock/inventory/stock card/receipt/issue/opname/opening/low stock/reports; depends `TASK-320`, existing `TASK-303/304/305` as supersession references, `TASK-316`; scope: migration/backfill to main warehouse, ledger/services, per-warehouse low stock, documents, UI, tests; verify: gate + coverage + per-warehouse AC tests) and **TASK-322** (`phase: 3`, title `Stock Transfer module and document`, req `REQ-INV-022..026`, ids `DEC-187`, `ADR-0006`, tables `stock_transfers`, `stock_transfer_items`, screens `StockTransfer`; depends `TASK-321`, `TASK-318/319`; scope: step/ledger/document/two-party authorization/UI/notifications/tests; verify: gate + coverage + transfer AC tests).
- [ ] **Step 3:** Update unfinished tasks: TASK-306, TASK-307, TASK-308, TASK-309, TASK-310, TASK-311, TASK-312, TASK-313, TASK-315 — add DEC-186 (and DEC-187 where transfer touches Part Purchase/shortfall flow) and dependency TASK-321; replace single-stock/warehouse-agnostic wording with the per-warehouse rule; keep their original REQ; TASK-314 `depends` gains TASK-321/322. Do not rewrite done TASK-303/304/305 entries; their rework is in TASK-321's scope/supersession note. Rebuild tasks.md; run `node specs/tools/build-tasks.mjs`, `node specs/tools/check-coverage.mjs --tests`; expected `Coverage OK`.
- [ ] **Step 4:** Commit `docs(spec): multi-warehouse and transfer backlog; update affected tasks [TASK-321, TASK-322, DEC-186, DEC-187]`.

### Task 7: Records, steering and final verification

**Files:** Modify `specs/CONTEXT.md`, `AGENT_LOG.md`, `AGENT_GUIDE.md`, `FILE_MAP.md`, `WORKFLOW_STANDARDS.md`, `DESIGN.md` (relevant sections).

- [ ] **Step 1:** Audit all new IDs (REQ-INV-015..026, DEC-186/187, ADR-0006, TASK-321/322) in PRD/areas/traceability/tasks; grep for remaining single-warehouse wording in active rules and artboards and record acceptable historical mentions only; verify no `TBD` in new text.
- [ ] **Step 2:** CONTEXT Resume: plan C complete, DEC-186/187, next plan `2026-12-19-shared-steps.md`; append AGENT_LOG; update AGENT_GUIDE/FILE_MAP/DESIGN.md for per-warehouse stock places and transfer module.
- [ ] **Step 3:** Run `node specs/tools/next-numbers.mjs`, `node specs/tools/build-tasks.mjs`, `node specs/tools/check-coverage.mjs --tests`; re-run the content checks from Tasks 2–4; confirm `git status --short` only intended files; commit `docs(spec): multi-warehouse and transfer records and checks [DEC-186, DEC-187]`.
- [ ] **Step 4:** Stop before PR; ask the owner to confirm Plan C and proceed to Plan D.
