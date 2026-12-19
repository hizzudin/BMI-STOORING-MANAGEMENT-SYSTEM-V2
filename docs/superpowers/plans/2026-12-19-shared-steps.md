# Plan D — Shared steps across SPKs (Part Purchase, Stock, Mechanic Action, DocStep): spec/PRD update

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Specify the shared-step framework (one shared run, per-SPK slices, per-SPK fulfilment and verification, per-SPK gates/completion, connection/edit/cancel/unable rules) and the rules for the four shareable modules in R1 — Part Purchase, Stock, Mechanic Action, DocStep — as decided in R-20..R-31, R-71.

**Architecture:** Documentation-only. A shared step is a `shared_steps` header (module, title, executor/verifier roles, optional assignee, instructions, one run and its time, status) plus one slice per connected SPK; each slice is a normal `spk_assignments` row with `shared_step_id` (so the existing DAG edges and Next step opens rules apply unchanged per SPK). Requirements/entries/allocations live on the shared header and link to slices; per-slice state, verification and completion stay per SPK. No application code, SQL migration or test is written.

**Tech Stack:** Markdown PRD/spec; static Design Artifact HTML; `next-numbers.mjs`, `build-tasks.mjs`, `check-coverage.mjs --tests`; Node checks; Playwright screenshots.

**Spec:** `docs/superpowers/plans/2026-12-19-workflow-redesign-index.md` R-20..R-31, R-71, R-75/R-76, Global constraints; `PRD.md`, areas `4.2-eng.md`, `4.4a-pur.md`, `4.4-stk.md`, `4.5-mec.md`, `4.7-doc.md`, `4.8-cr.md`, `specs/design.md` §5.48/§5.49 (new).

**Depends on:** Plans A, B, C merged (DAG/gates, targets, per-warehouse stock). **Expected numbers:** DEC-188, DEC-189; PRD v3.00, v3.01.

## Global constraints

- Documentation only; no application code, SQL migration, seed or application test.
- Binding R-20..R-31. R1 shared modules exactly Part Purchase, Stock, Mechanic Action, DocStep; **Placement and every other module are not shared**. Shared steps are not Optional; no separate Purchase Run/Purchase Document/Stock Request module; no vendor return/credit note in R1.
- New requirement IDs (verify maxima at execution): `REQ-ENG-026`..`REQ-ENG-030` shared framework; `REQ-PUR-010`..`REQ-PUR-014`; `REQ-STK-013`..`REQ-STK-016` (do not reuse retired STK-012); `REQ-MEC-011`..`REQ-MEC-013`; `REQ-DOC-014`..`REQ-DOC-016`. Add ACs and traceability rows; link DEC-188 (framework) and DEC-189 (module rules), ADR-0007.
- The shared header's one run is recorded once; no SPK's slice may double-count the shared work time, stock issue or purchase cost; one shared Stock step has exactly one source warehouse; invoice attachments live on the shared header; tyres are chosen per SPK and remain per-SPK records; stock issues and purchase receipts remain normal per-document/per-warehouse records.
- A connected SPK's slice is a normal step for its DAG; its `Next step opens`, Return, Skip, verify and completion rules are those of Plan A. Fulfilled slice = locked; the whole shared step after Submit = fixed; connected SPK cannot be cancelled while the shared step is In Progress/Submitted (R-24/R-25).
- Stage by name; commit per task; stop before PR/merge; records in the final task.

## Review Focus

1. **Slice completed but shared run still active** — SPK A's slice is fulfilled/verified and its successor opens/completes; the shared header stays In Progress for B; no global completion wait, no cross-SPK gate edge; R-22 / Task 2/3.
2. **One run, many documents** — shared Stock creates one Goods Issue per SPK, each with its own stock card/warehouse/average cost/tyres; the shared header holds one invoice attachment and one active time; shortfall for one SPK adds a Part Purchase for that shortage without blocking other slices; R-28 / Task 3.
3. **Overbuy/allocation** — buyer may allocate actual quantities freely among connected SPKs and the Warehouse stock up to each SPK's need and the Planner's stock target; anything beyond is flagged unallocated for the Planner, never silently absorbed; R-27 / Task 3.
4. **Late edits/cancel after partial fulfilment** — edits allowed only while the shared step is not Submitted and the affected slice not Fulfilled; Fulfilled slices locked; after Submit fixed; connected SPK cannot be cancelled while the shared step is In Progress/Submitted; R-24/R-25 / Task 2.
5. **Shared Mechanic Action / DocStep uneven completion** — each slice carries its own evidence/document and is submitted/verified per SPK; the shared header remains until all slices close; no optional shared step; R-29 / Task 3/4.

## File structure and interfaces

| File | Responsibility / change |
| --- | --- |
| `docs/adr/0007-shared-steps-and-slices.md` (create) | ADR: shared step header + per-SPK slice; one run; per-SPK gates/completion; rejected alternative (Purchase Run/Document, global single state); consequences. |
| `PRD.md` | §4/§5/§7/§9/§11 DEC-188/189, version bump; role notes for shared verification; pointer to new area rows. |
| `docs/prd/areas/4.2-eng.md` | REQ-ENG-026..030: framework, slice, one run/time, per-SPK gates/completion, planning/edit/cancel/unable rules; ACs. |
| `docs/prd/areas/4.4a-pur.md` | REQ-PUR-010..014: shared Part Purchase requirements/destinations, buyer actuals/allocation within need/stock target, price binding, partial/unable/residual step, Goods Receipt to stock, no vendor return, no Purchase Document/Run. |
| `docs/prd/areas/4.4-stk.md` | REQ-STK-013..016: shared Stock one source warehouse; per-SPK goods issue/tyres; invoice at shared header; per-slice issuing; shortfall per SPK → Part Purchase; no shared Stock Request. |
| `docs/prd/areas/4.5-mec.md`, `4.7-doc.md` | REQ-MEC-011..013, REQ-DOC-014..016: shared Mechanic Action and shared DocStep per-SPK slices/evidence/documents, one run, verification. |
| `docs/prd/areas/4.1-spk.md`, `4.3-reg.md`, `4.8-cr.md` | shared step in composer/module contract/CR rules: shareable flag, connected SPK, slice, edits; no new role/capability except existing Planner/System Admin rights. |
| `docs/prd/data-model.md` | `shared_steps`, `spk_assignments.shared_step_id`, `shared_step_requirements`, `shared_step_entries`, `shared_step_allocations`; links from Goods Issue/tyres/files to shared step/slice; invariants. |
| `specs/design.md` | §5.48 Shared-step framework; §5.49 Shared module contracts (Part Purchase, Stock, Mechanic Action, DocStep); invariants and interfaces. |
| `docs/prd/ui.md`, `ui-action-map.md`, `flows.md`, `tdd-user-journeys.md`, `traceability.md` | shared composer/detail/actions, per-SPK slice panels, flows/journeys, traceability. |
| `Design Artifact/**` | Add `Design Artifact/spk/SharedStepComposer.html`, `Design Artifact/spk/SharedStepDetail.html`; update existing Part Purchase, Stock, Mechanic and DocStep step artboards for shared state/slice panels (find exact paths via `Design Artifact/index.html`); update `Design Artifact/index.html`, ui docs. |
| `specs/tools/tasks.source.mjs`, `specs/tasks.md` | Add TASK-323/324/325; update TASK-306/307/308/309/402/603; regenerate. |
| `specs/CONTEXT.md`, `AGENT_LOG.md`, `AGENT_GUIDE.md`, `FILE_MAP.md`, `DESIGN.md` | Records; relevant sections only. |

**Interfaces produced (names later plans and tests use):**
- `shared_steps(id, module 'Part_Purchase'|'Stock'|'Mechanic_Action'|'DocStep', title, executor_roles, assignee_id nullable, verifier_role, instructions, status 'Draft'|'In_Progress'|'Submitted'|'Closed'|'Cancelled', source_warehouse_id nullable for Stock, started_at, submitted_at, closed_at, created_by, created_at, updated_at, config JSONB)`; one header per shared step. `spk_assignments.shared_step_id BIGINT NULL REFERENCES shared_steps(id)`; every connected SPK has one slice assignment row per shared step (unique `(shared_step_id, spk_id)`); slice keeps its own title from the shared header, status, executor, Next step opens, times; the shared header's module/title/roles/instructions are inherited by slices.
- `shared_step_requirements(id, shared_step_id, spk_id nullable REFERENCES spks(id), kind 'SPK_Slice'|'Stock', sku, target_qty numeric(18,3), status 'Pending'|'Fulfilled'|'Unable'|'Replaced', note, replaced_by_step_id nullable, created_at, updated_at)` for Part Purchase; Stock per-SPK part requirements are the normal `spk_parts`/step config rows (or linked requirement rows where the area needs them; document one consistent choice in data-model). `shared_step_entries(id, shared_step_id, kind 'Purchase'|'Invoice'|'Other', vendor_id nullable, invoice_no, invoice_date, price numeric(18,4), qty numeric(18,3), note, created_by, created_at)`; `shared_step_allocations(id, entry_id, requirement_id nullable, spk_id nullable, warehouse_id nullable, qty numeric(18,3))`; Goods Issue headers carry `shared_step_id`; invoice attachments on the shared header reference the existing files table (`shared_step_files` or a `shared_step_id` column; document one); tyres stay per SPK (`spk_id`, `shared_step_id` nullable link); mechanic evidence/document files remain per SPK slice via existing attachments with the slice link; `shared_step_events`/audit for every entry, allocation, unfulfil, edit, close. A stock allocation to the Warehouse destination produces a Goods Receipt line/warehouse as per Plan C/R-75.
- Pure rules/functions named in `specs/design.md`: `sliceFulfilled(slice, requirements)` → boolean; `sharedHeaderStatus(slices)` → status; `sharedTimeRecordedOnce(sharedStep)` → duration; `allocateActual(entry, requirements, targets)` → allocations + `unallocated`; `addResidualStep(sharedStep, requirement)` → new step id. Document semantics; no code written here.
- Edit/authorization matrix: Planner (access to all connected SPKs) or System Admin may connect/edit while shared step not Submitted and affected slice not Fulfilled; a Fulfilled slice is locked; after Submit all fixed; only the shared-step assignee (if set) or an eligible executor claims/executes; verifier = Planner/System Admin per SPK; System Admin override; connected SPK cancel is refused while shared In Progress/Submitted. Record all in the 4.2-eng rules and §5.48.

## Tasks

### Task 1: ADR-0007 and DEC-188/189

**Files:** Create `docs/adr/0007-shared-steps-and-slices.md`; Modify `PRD.md` §11 + version; `specs/CONTEXT.md` Resume.

- [ ] **Step 1:** `Select-String -Path PRD.md -Pattern 'DEC-188|DEC-189'` → none; run `node specs/tools/next-numbers.mjs`; record free DEC/PRD versions.
- [ ] **Step 2:** ADR context: current one-step-per-SPK model and the separate Purchase Run/Document direction rejected as too complex; decision R-20..R-29; rejected alternatives (Purchase Run allocations, global single-step completion, one shared document replacing per-SPK Goods Issues); consequences (shared header/slices, per-SPK gates, data model, UI, tests). Add DEC-188/189 rows, bump versions (expected v3.00/v3.01).
- [ ] **Step 3:** Verify; commit `docs(adr): shared steps and per-SPK slices [DEC-188, DEC-189]`.

### Task 2: Shared-step framework in the PRD (REQ-ENG-026..030) and design §5.48

**Files:** Modify `docs/prd/areas/4.2-eng.md`, `4.1-spk.md`, `4.3-reg.md`, `4.8-cr.md`, `PRD.md` §4/§5/§7, `docs/prd/ui.md`, `ui-action-map.md`, `flows.md`, `tdd-user-journeys.md`, `traceability.md`, `specs/design.md` §5.48.

- [ ] **Step 1:** Failing check: `Select-String -Path docs/prd/areas/4.2-eng.md -Pattern 'REQ-ENG-026'` → none.
- [ ] **Step 2:** Add REQ-ENG-026..030 + ACs: 026 shared header + slices (≥2 active SPKs; one slice per SPK; slice is a normal assignment node); 027 one run/time/per-slice fulfilment & verification, per-SPK next step opens and completion, shared header status; 028 connect/edit/cancel rules (R-24/R-25), Planner/System Admin authorization, audit; 029 unable per line/part/destination + residual new step (single or shared), other slices continue; 030 shared-step visibility/doc/invoice scope (SPK's slice only on its document/invoice, R-76) and no Optional shared step. Add ACs for Review Focus 1, 4 and the time/non-double-count case. Update 4.1/4.3/4.8 (composer/mode contract `shareable`, CR rules for shared connections) and §5 rules; add traces.
- [ ] **Step 3:** §5.48 design: slice graph semantics (per-SPK edges; no cross-SPK edges), per-SPK gates, shared header aggregation rules, one run time, editing/authorization matrix, unable/residual flow, notifications, audit; pure functions named in Interfaces. Add flows/journeys/UI entries for connected SPKs and slices (next free FLW/JRN ids); update traceability.
- [ ] **Step 4:** Verify IDs; commit `docs(spec): shared-step framework and per-SPK slices [TASK-323, DEC-188, REQ-ENG-026..030]`.

### Task 3: Shared module rules (Part Purchase, Stock, Mechanic Action, DocStep)

**Files:** Modify `docs/prd/areas/4.4a-pur.md`, `4.4-stk.md`, `4.5-mec.md`, `4.7-doc.md`, `4.1-spk.md`, `4.8-cr.md`, `PRD.md` §4/§5/§7, `docs/prd/ui.md`, `ui-action-map.md`, `flows.md`, `tdd-user-journeys.md`, `traceability.md`, `specs/design.md` §5.49.

- [ ] **Step 1:** Failing checks for first new IDs in each area (`REQ-PUR-010`, `REQ-STK-013`, `REQ-MEC-011`, `REQ-DOC-014` → absent).
- [ ] **Step 2: Part Purchase (REQ-PUR-010..014).** 010 Planner requirements (parts, target quantities, SPK and Warehouse-stock destinations with stock target; shared step visible on all connected SPKs); 011 buyer entries (vendor, invoice, unit price binding, quantity bought, actual allocation free among connected SPKs and Warehouse stock **within each SPK's need and stock target**; beyond targets flagged unallocated for Planner); 012 partial fulfil/unable per line/part/destination, residual new step, no vendor return R1; 013 receipt/stock allocation via normal Goods Receipt and cost/ledger; 014 no separate Purchase Document/Purchase Run and one shared header/time; price binding & Planner verify. ACs for Review Focus 3 and full allocation/overbuy.
- [ ] **Step 3: Stock (REQ-STK-013..016).** 013 Planner per-SPK parts and one source warehouse; 014 Warehouse Manager/System Admin one run, per-SPK actual quantities, tyres selected per SPK (mandatory), each SPK's own Goods Issue (number, target, warehouse, stock card, average cost, alerts, `spk_parts`) linked to shared step; 015 invoice attachments on the shared header; 016 per-slice issuing in time, shortfall per SPK follows REQ-STK-004 adding a Part Purchase for the shortage (single/shared) while other slices continue; no separate Stock Request; ACs for Review Focus 2/5.
- [ ] **Step 4: Mechanic Action & DocStep (REQ-MEC-011..013, REQ-DOC-014..016).** Shared run for ≥2 SPKs; each slice has its own work/evidence/photos or document/evidence; per-SPK submit/verify; per-SPK part-item/cost/evidence effects; shared header remains In Progress until all slices close; time recorded once; no optional; tests for uneven slice completion. Amend module contracts in 4.3-reg (`shareable`, shared settings, shared fields).
- [ ] **Step 5:** §5.49 design: module contracts (config, per-slice inputs/outputs, gates, per-SPK documents, side-effect links), purchase allocation algorithm/pseudocode (free within needs/target, over-target flagged), shared stock issue/per-slice GI and shortfall path, Mechanic/DocStep slice evidence; traceability. Verify all new IDs via Node; commit `docs(spec): shared Part Purchase, Stock, Mechanic Action and DocStep [TASK-324, TASK-325, DEC-189]`.

### Task 4: Data model and invariants

**Files:** Modify `docs/prd/data-model.md`, `specs/design.md` §5.48/§5.49, area table lists.

- [ ] **Step 1:** Confirm `shared_steps` absent; grep existing `spk_assignments` and files/tyres tables for the links.
- [ ] **Step 2:** Document tables/columns from Interfaces: `shared_steps`; `spk_assignments.shared_step_id` unique per `(shared_step_id, spk_id)`; `shared_step_requirements`, `shared_step_entries`, `shared_step_allocations`; goods issue headers `shared_step_id`; tyre/attachment links; `shared_step_events`; indexes; invariants: ≥2 connected SPKs before start; each slice is an assignment row; slice states never overwrite another slice; one header time; one stock source warehouse; all requirements sum/allocations not exceeding targets (over-target flagged, not allocated); stock issues per warehouse; no cross-SPK edges; edit rules guard; audit. Document migration note for existing ordinary steps (no shared_step_id). No code/SQL written.
- [ ] **Step 3:** Update §5.48/§5.49 with exact names and invariants; cross-check Plan C warehouse and Plan A assignment columns; verify names via Node; commit `docs(data-model): shared step, slice, requirement and allocation tables [DEC-188, DEC-189]`.

### Task 5: Artboards

**Files:** Create `Design Artifact/spk/SharedStepComposer.html`, `Design Artifact/spk/SharedStepDetail.html`; update the existing Part Purchase, Stock, Mechanic and DocStep artboards for shared state/slice panels and invoice/tyre rules (find exact paths from `Design Artifact/index.html` and record); update `Design Artifact/index.html`, `docs/prd/ui.md`, `ui-action-map.md`.

- [ ] **Step 1:** List existing step artboard paths for the four modules; record.
- [ ] **Step 2:** Shared composer: connect active SPKs, per-SPK slice requirement panel, shared executor/verifier/assignee/instructions, `SHARED` step, per-slice progress; shared detail: connected SPKs with per-slice status, shared entries/allocations (buyer free within targets, unallocated flagged), invoice per shared header, tyres per SPK, shortfall action, unfulfil action, no Optional on shared. Update the four step pages to show the shared header/slice view, per-SPK Goods Issue/tyres, invoice on shared header, per-slice submit/verify, Mechanic/DocStep per-SPK evidence. Use existing tokens; no app code.
- [ ] **Step 3:** Render new/changed pages at 1440×900 via Playwright; no console errors; screenshots paths; commit `docs(design): shared step composer, detail and module panels [TASK-323/324/325, DEC-188, DEC-189]`.

### Task 6: Backlog and affected tasks

**Files:** Modify `specs/tools/tasks.source.mjs`; regenerate `specs/tasks.md`.

- [ ] **Step 1:** Confirm TASK-323/324/325 free; run `next-numbers.mjs`.
- [ ] **Step 2:** Add **TASK-323** (`phase: 3`, `Shared-step framework and slices`, req `REQ-ENG-026..030`, ids `DEC-188`, `ADR-0007`, tables `shared_steps`, `spk_assignments.shared_step_id`, `shared_step_requirements`, `shared_step_events`, depends `TASK-318/319/321`; scope engine/slice state/authorization/audit/tests; verify gate/coverage/ACs); **TASK-324** (`phase: 3`, `Shared Part Purchase and shared Stock`, req `REQ-PUR-010..014`, `REQ-STK-013..016`, ids `DEC-189`, screens SharedStepComposer/SharedStepDetail/PartPurchase/Stock, depends `TASK-323/309/306/307`; scope entries/allocations/GR/per-SPK GI/tyres/invoice/shortfall/UI/tests; verify gate/coverage/ACs); **TASK-325** (`phase: 6`, `Shared Mechanic Action and shared DocStep`, req `REQ-MEC-011..013`, `REQ-DOC-014..016`, ids `DEC-189`, depends `TASK-323/402/603`; scope per-slice Mechanic/DocStep flow/evidence/verify/tests). Keep `done` absent/false.
- [ ] **Step 3:** Update TASK-306, TASK-307, TASK-308 (Stock per-SPK issue/shared link), TASK-309 (Part Purchase shared), TASK-402, TASK-603, TASK-314 (UAT depends) — add DEC-189/DEC-188 and dependencies on TASK-323/324/325 as appropriate; preserve original REQs; update wording that assumes a single-SPK purchase/issue. Do not rewrite done tasks; record supersession in the new tasks. Regenerate and run `build-tasks.mjs` + `check-coverage.mjs --tests`; expected `Coverage OK`.
- [ ] **Step 4:** Commit `docs(spec): shared-step backlog and affected task updates [TASK-323/324/325, DEC-188, DEC-189]`.

### Task 7: Records, steering, verification

**Files:** Modify `specs/CONTEXT.md`, `AGENT_LOG.md`, `AGENT_GUIDE.md`, `FILE_MAP.md`, `WORKFLOW_STANDARDS.md`, `DESIGN.md` (relevant sections).

- [ ] **Step 1:** Audit all new IDs/ADR/tasks; grep for old "Purchase Run/Purchase Document/Stock Request" active requirements to confirm none reintroduced; check shared step not Optional; grep `TBD` in new text (none).
- [ ] **Step 2:** CONTEXT Resume: plan D complete, DEC-188/189, next plan `2026-12-19-driver-call.md`; append AGENT_LOG; update AGENT_GUIDE/FILE_MAP/DESIGN.md for shared-step places/module flags.
- [ ] **Step 3:** Run `next-numbers.mjs`, `build-tasks.mjs`, `check-coverage.mjs --tests`; re-run content checks from Tasks 2–4; `git status --short` only intended files; commit `docs(spec): shared-step records and checks [DEC-188, DEC-189]`.
- [ ] **Step 4:** Stop before PR; ask owner to confirm Plan D and proceed to Plan E.
