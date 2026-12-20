# Plan F — Ad-hoc Stock Opname through an SPK step; final cross-document check: spec/PRD update

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the Stock Opname assignment module for ad-hoc counts inside a Warehouse-target SPK — Planner-selected parts, Warehouse Manager blind count, partial stop, no separate stock-opname approval, variance posted only at SPK completion approval with the existing anti-self-approval rule — and run the program's final cross-document/steering check — as decided in R-60.

**Architecture:** Documentation-only. The existing standalone stock-opname route (REQ-INV-010/011, TASK-310) stays unchanged. The new SPK route creates a `stock_adjustments` opname row linked to the SPK step (`approval_route='SPK'`, `Pending_SPK_Completion`); it never enters the standalone approval queue; posting happens in the SPK completion approval transaction at the step's warehouse (Plan C per-warehouse ledger). The step uses the Plan A step/verification/gate model. No application code, SQL or test is written.

**Tech Stack:** Markdown PRD/spec; static Design Artifact HTML; `next-numbers.mjs`, `build-tasks.mjs`, `check-coverage.mjs --tests`; Node content checks; Playwright screenshots.

**Spec:** `docs/superpowers/plans/2026-12-19-workflow-redesign-index.md` R-60, R-70, R-76, Global constraints; existing `docs/prd/areas/4.13-inv.md` REQ-INV-010/011 and REQ-INV-003/005/006/009, `4.15-apr.md`, `4.1-spk.md`, `4.2-eng.md`.

**Depends on:** Plans A, B, C, D, E merged (engine/gates, targets, per-warehouse ledger, shared steps, Driver Call). **Expected numbers:** DEC-191; PRD v3.03.

## Global constraints

- Documentation only; no application code, SQL, seed or test written here.
- Binding R-60: executor Warehouse Manager (System Admin proxy); Planner selects parts and instructions; **blind count** (system quantity hidden until submit); may stop early with uncounted parts recorded as not counted and not adjusted; non-zero variance requires existing reason code + note; no separate stock-opname approval; Planner verifies the step; Approver approves SPK completion; **adjustment posts at completion approval**; anti-self-approval (the counter cannot approve in Live; System Admin included); no posting on cancelled/rejected/returned SPK; part deactivation blocked while count pending; existing standalone route unchanged; SPK route not in the standalone approval queue; low-stock rule applies to negative adjustments per warehouse.
- New requirement IDs in `docs/prd/areas/4.13-inv.md`: `REQ-INV-027`..`REQ-INV-031` (after Plan C's 015..026); add ACs and traceability; amend existing REQ-INV-010/011 to state "standalone route only" and add the SPK-route cross-reference to AC-INV-004; add any approval-area rule in `4.15-apr.md` and approval tests references without renumbering existing REQ-APR. Link DEC-191, ADR-0009.
- No change to standalone stock-opname approval flow, self-approval mode rules, Setup-mode opening balance (REQ-INV-013), or existing `stock_adjustments` posting logic except the new route/link/statuses described here.
- Stage by name; commit per task; stop before PR/merge. Plan F is the program's final cross-document check (Task 6); run the checks and record any cross-plan contradiction before final commit.

## Review Focus

1. **Blind count leak** — before the step is submitted, the executor's screen and any API response must not expose system quantity; after submit system qty/variance are revealed; a non-zero variance without reason code/note is refused; R-60 / Task 2/3 acceptance.
2. **Stop early / uncounted rows** — uncounted parts are "not counted", never zero-physical and never adjusted; zero-variance counted parts need no reason; a partially counted selection must not be reported as a full count; R-60 / Task 2/3.
3. **Posting at the wrong time or twice** — no stock change at step verify; posting happens exactly once in completion approval, per warehouse, writing the normal adjustment/stock card/low-stock consequences; cancelled/rejected/returned SPK never posts; Planner verify is not approval; R-60 / Task 2/3.
4. **Self-approval / role escape** — the user who counted (including System Admin) cannot approve the SPK completion in Live under AC-INV-004; Setup-mode exception, if any, follows the existing rule exactly; R-60 / Task 2 acceptance.
5. **Route collision / deactivation** — an SPK-route opname never appears in the standalone approval queue and cannot be approved there; a part with that count pending cannot be deactivated (REQ-INV-003); the standalone route keeps working; R-60 / Task 2/3 and Task 6 cross-check.

## File structure and interfaces

| File | Responsibility / change |
| --- | --- |
| `docs/adr/0009-stock-opname-via-spk.md` (create) | ADR: ad-hoc SPK opname route, blind count, partial stop, approval at SPK completion, posting at completion, standalone route retained; rejected alternatives (separate approval, posting at verify/submit, automatic full count). |
| `PRD.md` | §2 role/capability notes (Warehouse Manager executor; Approver completion; no new role unless the catalogue requires a module action row following the existing pattern), §3 SM-SPK/T14/approval notes, §4/§5/§7/§11 DEC-191 and version bump (v3.03). |
| `docs/prd/areas/4.13-inv.md` | Add REQ-INV-027..031, ACs; amend REQ-INV-010/011 scope (standalone only); add SPK-route rules; update REQ-INV-003/009 links; audit stock-adjustment/opname table columns. |
| `docs/prd/areas/4.15-apr.md` | SPK completion approval covers linked SPK-route opname variances; self-approval and review details; no separate opname approval; update approval matrix/flows. |
| `docs/prd/areas/4.2-eng.md`, `4.1-spk.md`, `4.3-reg.md`, `4.8-cr.md` | Stock Opname module row (allowed target Warehouse, shareable: no, executor Warehouse_Manager, verifier Planner), step config/selection, edit/return/cancel rules, no new approval route; Plan A gates apply. |
| `docs/prd/data-model.md` | `stock_adjustments` new columns (`approval_route`, `spk_id`, `assignment_id`, `warehouse_id` already per Plan C, route statuses), count rows/`uncounted` flag if the existing table has line rows; uniques/indexes; audit; posting records; link to `spk_assignments`; no schema code. |
| `specs/design.md` | New §5.51 Stock Opname via SPK; §5.42/§5.46 cross-links for low stock/per-warehouse posting; state machine, transaction/lock/idempotency, blind-count query rule, approval posting flow. |
| `docs/prd/ui.md`, `ui-action-map.md`, `flows.md`, `tdd-user-journeys.md`, `traceability.md` | SPK opname count/verify/completion UI, flows/journeys, traceability rows. |
| `Design Artifact/**` | Add `Design Artifact/steps/StockOpnameSPK.html` (Planner selection, executor blind count/stop, revealed after submit) and update existing Stock Opname/standalone, SPKDetail, StepVerify, CompletionReview artboards; find exact paths via `Design Artifact/index.html`; link new page in `Design Artifact/index.html`, ui docs. |
| `specs/tools/tasks.source.mjs`, `specs/tasks.md` | Add TASK-328; update TASK-310 and related tasks; regenerate. |
| `specs/CONTEXT.md`, `AGENT_LOG.md`, `AGENT_GUIDE.md`, `FILE_MAP.md`, `WORKFLOW_STANDARDS.md`, `DESIGN.md` | Records and program-level final cross-check; relevant sections only. |

**Interfaces produced (names later code tasks/tests reuse):**
- `stock_adjustments`: existing columns retained; add `approval_route approval_route_t NOT NULL DEFAULT 'Standalone'` (`Standalone|SPK`), `spk_id BIGINT NULL REFERENCES spks(id)`, `assignment_id BIGINT NULL REFERENCES spk_assignments(id)` (unique when route=SPK), `warehouse_id` (Plan C), `status` route states: Standalone keeps its existing states; SPK route uses `Pending_SPK_Completion` (count submitted/recorded, no stock posting yet), `Approved` (posted at completion approval), `Cancelled` (SPK cancelled/rejected/returned or step removed; no posting). `counted_by` = executor; `approved_by` = completion approver; `approved_at`; `self_approved` preserved; `returned_reason` for SPK return/returned-for-rework; every status transition audited. One SPK-route opname per assignment; warehouse = SPK target Warehouse (module only allowed for Warehouse target); no standalone queue visibility while `approval_route='SPK'`.
- Opname rows (using the existing opname line table, named in data-model; do not invent a duplicate): per selected SKU — `system_qty` hidden from executor until submit; `physical_qty` nullable until counted; `is_counted boolean` (or equivalent status `Counted`/`Not_Counted`); `variance` computed at submit; `reason_code` (existing Damaged/Entry_Error/Lost/Found list) + `note` required only when variance ≠ 0; uncounted rows are Not_Counted and never adjusted; no reason for zero variance.
- Blind-count rule: any query/API/DTO exposed to the executor before submit must omit system qty, variance and any value that would reveal system qty; the executor may submit a count with partial selection; after submit the step returns the system qty/variance and validates reasons; the verifier/approver see the full result.
- Posting flow: at Step Submit → adjustment row `Pending_SPK_Completion` (no stock change); Planner Step Verify (normal, no posting); Approver SPK completion approval → in one transaction set `Approved`, post each counted non-zero variance as an Opname stock adjustment in the warehouse (stock card, weight/cost rules, low-stock per Plan C), link SPK/assignment; reject/return/cancel → `Cancelled`/no posting; approval retry is idempotent one posting; no separate approval queue/action; anti-self-approval same as AC-INV-004; completion review shows the count/variance and approver confirmation.
- Module row: `assignment_modules.code='Stock_Opname'`, executor roles `Warehouse_Manager` (System Admin override), verifier `Planner` (System Admin), allowed target types `['Warehouse']`, shareable false, no new approval permission; Planner config selects parts and instructions; `Count`/`Stop` actions; the step is not a shared step.

## Tasks

### Task 1: ADR-0009, DEC-191 and numbering

**Files:** Create `docs/adr/0009-stock-opname-via-spk.md`; Modify `PRD.md` §11 + version; `specs/CONTEXT.md` Resume.

- [ ] **Step 1:** `Select-String -Path PRD.md -Pattern 'DEC-191'` → none; run `node specs/tools/next-numbers.mjs`; record free DEC/PRD version/CONTEXT row.
- [ ] **Step 2:** ADR context: standalone opname has its own approval; Planner wants ad-hoc counts via SPK with approval through SPK cycle; decision R-60; rejected alternatives (separate approval, posting at verify or submit, forced all-parts count, showing system qty); consequences (new module, link fields/statuses, completion approval, blind count, tests, standalone route kept). Add DEC-191 row; bump to expected v3.03.
- [ ] **Step 3:** Verify; commit `docs(adr): Stock Opname via SPK step [DEC-191]`.

### Task 2: PRD requirements (REQ-INV-027..031), amendments, approval and design §5.51

**Files:** Modify `docs/prd/areas/4.13-inv.md`, `4.15-apr.md`, `4.2-eng.md`, `4.1-spk.md`, `4.3-reg.md`, `4.8-cr.md`, `PRD.md` §2/§3/§4/§5/§7, `docs/prd/ui.md`, `ui-action-map.md`, `flows.md`, `tdd-user-journeys.md`, `traceability.md`, `specs/design.md` §5.51.

- [ ] **Step 1:** Check `REQ-INV-027` absent; record existing REQ-INV-010/011/AC-INV-004 text and existing `stock_adjustments` columns for the edit.
- [ ] **Step 2:** Add REQ-INV-027..031 + ACs: 027 Stock Opname SPK module/route (Planner selects parts/instructions, executor Warehouse Manager/System Admin proxy, target Warehouse, separate from standalone; module registry row); 028 blind count & partial stop (system qty hidden until submit; physical entries; uncounted parts Not_Counted/no adjustment; variance reason code+note for non-zero; zero variance no reason; no separate approval); 029 SPK-cycle approval and posting (Planner verify, Approver completion, post at completion approval per warehouse in one transaction; anti-self-approval per AC-INV-004; cancelled/rejected/returned no posting; idempotent; low-stock rule; deactivation lock); 030 standalone route unchanged and queue separation (REQ-INV-010/011 remain standalone; SPK route never in separate queue; no double approval/posting); 031 data/audit/UX/notifications (statuses, counted_by/approved_by, SPK links, completion review shows variances, step verify not approval). Amend REQ-INV-010/011 wording to standalone-only and add cross-ref to SPK route; amend REQ-INV-003 pending count lock and REQ-INV-009 low-stock on negative adjustment; add approval rule in 4.15; add ACs for Review Focus 1–5. Update §2 role/capability notes only as the existing module executor pattern requires (no new role); §3 T14/completion approval notes; §5 rule rows; add traceability/flows/journeys/UI actions.
- [ ] **Step 3:** §5.51 design: module contract, blind-count query rule, count/stop/submit/verify/completion flow, adjustment statuses, posting transaction/locks/idempotency, anti-self-approval, cancellation/return paths, low-stock/deactivation, audit; cross-link Plan C per-warehouse ledger and Plan A gates. 
- [ ] **Step 4:** Verify all five REQ IDs; commit `docs(spec): Stock Opname via SPK with blind count and completion posting [TASK-328, DEC-191, REQ-INV-027..031]`.

### Task 3: Data model and invariants

**Files:** Modify `docs/prd/data-model.md`, `specs/design.md` §5.51, area table lists.

- [ ] **Step 1:** Confirm `approval_route`, `Pending_SPK_Completion` absent; record existing `stock_adjustments` and line table names.
- [ ] **Step 2:** Document the Interfaces: `approval_route`, `spk_id`, `assignment_id` (unique when SPK), `warehouse_id` (Plan C), route statuses, `counted_by`/`approved_by`/`self_approved`, line `is_counted`/uncounted handling, blind-count exposure rule, unique/indexes, audit, posting record links; preserve standalone defaults (`approval_route='Standalone'`); one SPK-route opname per assignment; migration note existing rows Standalone; no SQL written.
- [ ] **Step 3:** Update §5.51 with exact invariants and the transaction/lock order for completion posting (SPK completion approval lock + stock/warehouse order from Plan C); cross-check no duplicate stock-opname line/table names and no standalone queue leakage; verify names via Node; commit `docs(data-model): SPK-route stock opname and posting links [DEC-191]`.

### Task 4: Artboards and visual verification

**Files:** Create `Design Artifact/steps/StockOpnameSPK.html`; modify existing Stock Opname/standalone, SPKDetail, StepVerify, CompletionReview artboards (find exact paths from `Design Artifact/index.html`; record); modify `Design Artifact/index.html`, `docs/prd/ui.md`, `ui-action-map.md`.

- [ ] **Step 1:** Find existing Stock Opname, approvals, SPKDetail, StepVerify and CompletionReview paths; record tokens.
- [ ] **Step 2:** New page: Planner selects parts/instructions; Warehouse Manager count screen with system qty hidden before submit (blind), physical entry, stop early/uncounted marking; after submit view with system/variance/reason/notes; verify view; completion review with variance details and approval confirmation; show no separate opname approval action. Update SPK detail/verify/opname pages for the route; ensure standalone page stays as-is except clear coexistence labels.
- [ ] **Step 3:** Render at 1440×900 via Playwright; no console errors; screenshots paths; commit `docs(design): SPK stock opname count, verify and completion artboards [TASK-328, DEC-191]`.

### Task 5: Backlog and affected tasks

**Files:** Modify `specs/tools/tasks.source.mjs`; regenerate `specs/tasks.md`.

- [ ] **Step 1:** Confirm TASK-328 free; run `next-numbers.mjs`.
- [ ] **Step 2:** Add **TASK-328** (`phase: 3`, `Stock Opname via SPK step (blind count, partial stop, completion approval posting)`, req `REQ-INV-027..031`, ids `DEC-191`, `ADR-0009`, tables `stock_adjustments`, opname lines, `spk_assignments`, screens StockOpnameSPK/StockOpname/StepVerify/CompletionReview, depends `TASK-320`, `TASK-321`, `TASK-310`, `TASK-318`, `TASK-319`; scope module/Planner part selection/blind count/stop/submit/verify/completion posting/anti-self-approval/queue separation/audit/tests; verify gate + coverage + all ACs).
- [ ] **Step 3:** Update affected tasks: TASK-310 (standalone route unchanged; add DEC-191 and cross-reference the SPK route; add dependency TASK-328? Keep TASK-310 standalone independent; add DEC-191 to ids only if it changes wording), TASK-205/206/210 (done; no rewrite; TASK-328 scope covers completion review), TASK-314 UAT depends TASK-328; preserve original REQs; add DEC-191 to completion approval-related unfinished tasks as applicable. Regenerate; run `build-tasks.mjs` + `check-coverage.mjs --tests`; expected `Coverage OK`.
- [ ] **Step 4:** Commit `docs(spec): Stock Opname SPK backlog and affected task updates [TASK-328, DEC-191]`.

### Task 6: Program final cross-document check and handoff records

**Files:** Modify `specs/design.md` (consistency fixes only), `specs/CONTEXT.md`, `AGENT_LOG.md`, `AGENT_GUIDE.md`, `FILE_MAP.md`, `WORKFLOW_STANDARDS.md`, `DESIGN.md`, and any doc file for a proven contradiction in the program.

- [ ] **Step 1: Cross-plan audit.** Read the index Decision register R-01..R-77 and grep each of: DEC-183..DEC-191, ADR-0004..0009, REQ-ENG-018..030, REQ-SPK-018..029, REQ-INV-015..031, REQ-PUR-010..014, REQ-STK-013..016, REQ-MEC-011..013, REQ-DOC-014..016, REQ-DCL-001..010, REQ-SCH-008..010, TASK-318..328, `spk_targets`, `spk_gateways`, `shared_steps`, `warehouse_parts`, `stock_transfers`, `driver_call_details`, `approval_route`. Confirm every ID is present in the owning PRD/area/traceability/task rows and no stale single-vehicle/single-warehouse/sequence-only rule contradicts the register. Write the audit result (counts + remaining acceptable history notes) in the task note; fix only contradictions with the register.
- [ ] **Step 2: Architecture/steering coherence.** Ensure `specs/design.md` new §5.43–§5.51 don't contradict each other, AGENT_GUIDE/FILE_MAP/WORKFLOW_STANDARDS/DESIGN.md point to the new areas/tables/modules and `specs/CONTEXT.md` Resume lists all six plans (A–F) complete with DECs; append final AGENT_LOG row; update `PRD.md` history if retired wording (sequence-only etc.) was moved; version should be at the tool's next reported number (expected v3.03) with DEC-183..191 present.
- [ ] **Step 3: Full checks.** Run `node specs/tools/next-numbers.mjs`, `node specs/tools/build-tasks.mjs`, `node specs/tools/check-coverage.mjs --tests`; re-run every prior plan's content checks where cheap; confirm `git status --short` shows only intended doc/artboards/task files and no `apps/**`, `packages/**`, SQL, seeds or test files changed. Confirm all TASK-318..328 are unchecked (not done).
- [ ] **Step 4:** Commit `docs(spec): workflow redesign program final records and checks [DEC-183..DEC-191]`. Stop; report to the owner that the whole plan set (documentation/spec changes) is ready to execute — do not open a PR or merge until the owner's literal gates.
