# Agent Guide — BMI Stooring System v2

> **READ THIS FIRST** — This is the single entry point for every agent, every session.
> It tells you what to read, in what order, and how to work on this project.

---

## 1. Quick Start (30 seconds)

| Step | Action | File |
|------|--------|------|
| 1 | Read this file completely | `AGENT_GUIDE.md` |
| 2 | Read the session journal | `specs/CONTEXT.md` |
| 3 | Read requirements index | `specs/requirements.md` |
| 4 | Read architecture + file structure | `specs/design.md` |
| 5 | Pick next task from plan | `specs/tasks.md` |
| 6 | Read the task's `_Read_` files + PRD IDs | (varies per task) |
| 7 | **PLAN FIRST** — create plan, human review, approval | `docs/superpowers/plans/...` |
| 8 | **WRITE E2E TESTS FIRST** — Playwright specs for every FLW | `specs/tdd-user-journeys.md` |
| 9 | **QA UI COMPARISON (Mandatory)** — compare with Design Artifact | `ecc:browser-qa` skill |

**Do not write code until you have done all 9 steps.** See WORKFLOW_STANDARDS.md §1 for complete protocol.

---

## 2. The Three Source-of-Truth Files

| File | Purpose | When to Read |
|------|---------|--------------|
| `PRD.md` | Core spec (SDD Spec v2) — **always wins** on behaviour, rules, data, IDs | Always; every task |
| `Design Artifact/index.html` | Visual target — 192 artboards, one per screen/dialog/panel | Building/changing any screen |
| `specs/design.md` | Architecture, file structure, skill map, ADR index | Every session start |

**Supporting specs (load only what your task needs):**
- `docs/prd/areas/<n>-<code>.md` — Requirements + ACs for one functional area
- `docs/prd/data-model.md` — Complete PostgreSQL schema (§9)
- `docs/prd/ui.md` + `docs/prd/ui-action-map.md` — Screen inventory + every control
- `docs/prd/flows.md` — User flows (FLW-*) for E2E tests
- `docs/prd/traceability.md` — Per area: where specified, tested, shown, stored, guarded

---

## 3. How to Work a Task (Non-Negotiable)

### Before Writing ANY Code
Follow **WORKFLOW_STANDARDS.md §1 (Session Start Protocol)** and **§2A (Plan-Driven Implementation)**:

```
☐ 1. Open specs/tasks.md, find the next [ ] task
☐ 2. Read EVERY file listed on the task's _Read_ line
☐ 3. Read the FULL PRD text of EVERY ID on the checkbox line, _Acceptance_, _Rules_
☐ 4. Open the artboard(s) on _Screens built here_ in Design Artifact/
☐ 5. Load the always-on skills + the area skills of each part of the code the task touches (WORKFLOW_STANDARDS §7)
☐ 5a. Ask the product owner what the spec leaves open; write each answer as a DEC and commit the spec before code
☐ 6. PLAN FIRST (WORKFLOW_STANDARDS §2A):
     a) Load superpowers:writing-plans if installed; otherwise write the plan by hand in the same format
     b) Create plan: Goal, Architecture, File Structure, Task Decomposition, Interfaces, Review Focus
     c) Plan MUST define: clear goal, success criteria (goal-driven execution), exact interfaces, test assertions
     d) Save to `docs/superpowers/plans/YYYY-MM-DD-<feature-name>.md`
     e) **Human review**: Present plan, confirm goal captured, select execution method (Native/Subagent)
     f) ONLY after plan approval → proceed
☐ 7. Write tests FIRST from three sources:
     a) Every AC on _Acceptance_ (specs/acceptance-tests.md)
     b) Every FLW on _Journey_ (specs/tdd-user-journeys.md)
     c) Every rule/transition on _Rules_
```

A branch whose code already exists follows WORKFLOW_STANDARDS §2B. Before asking for the PR, run the
workflow audit (§1 step 20) and tell the owner every step skipped or done differently.

### While Implementing
- **Build all of it** — no feature/field/control/rule reduced without PO approval
- **Match the artboard exactly** — layout, colours, type, spacing, shapes, icons, states, motion (DEC-96)
- **Permissions from capabilities** — menus/buttons from `GET /me` + `allowedActions`, never role name
- **Hexagonal architecture** — business logic imports gateway interfaces, never concrete DB drivers
- **One entity, one name** — SPK everywhere, never "Work Order" or "WO" (DEC-106)

### Before Marking Task Done
```
☐ Run every _Verify_ command on the task line
☐ Run `node specs/tools/check-coverage.mjs --tests` (must print "Coverage OK")
☐ Compare screen with artboard side-by-side (ecc:browser-qa)
☐ **QA UI COMPARISON (Mandatory)** — compare EVERY screen with Design Artifact side-by-side (ecc:browser-qa) as FINAL step
☐ Write specs/evidence/TASK-nnn.tdd.md
☐ Update specs/tools/tasks.source.mjs → regenerate tasks.md → check-coverage.mjs
```

---

## 4. Git Discipline (Every Task)

| Rule | Example |
|------|---------|
| Branch: `type/phaseN-taskNNN-slug` | `feat/phase1-task125-spk-list-detail` |
| Conventional Commits with TASK + REQ IDs | `feat(spk): list tabs + detail with step cards [TASK-125, REQ-SPK-010, REQ-SPK-011]` |
| Stage specific files (never `git add -A`) | `git add apps/web/components/spk/SpkList.tsx apps/web/components/spk/SpkDetail.tsx` |
| Never force-push, reset --hard, or skip hooks | — |

---

## 5. Key Project Conventions

| Convention | Rule |
|------------|------|
| **Entity name** | Surat Perintah Kerja (SPK) everywhere — screens, docs, IDs, tables, permissions, artboards, code |
| **Number format** | Indonesian: 48.210 km, Rp 1.240.000, 2,4 mm (NFR-09) |
| **Dates/times** | Stored UTC, shown Asia/Jakarta (WIB), format `YYYY-MM-DD` / `HH:MM:SS` (NFR-14) |
| **Document numbers** | `CODE-yymmddNNNN` (SPK, RB, CR, GR, GI, SA, OB, TR, RD, TC, TY) — never reset, never reused (NFR-15) |
| **Money** | 2 decimals; average cost 4 decimals; markup rounded half-up per unit before multiply (NFR-16) |
| **Soft delete** | Core records never physically deleted (BR-10) |
| **Audit** | Every state change writes append-only audit_logs with before/after (NFR-02) |
| **Optimistic lock** | `version` column on mutable tables; second save refused with clear message (NFR-03) |

---

## 6. Permission Model (Three Layers — DEC-93)

| Layer | Question | Decided By |
|-------|----------|------------|
| **L1 Capability** | May this role take this kind of action? | Effective capability set (role_permissions + Planner switch - Setup mode) |
| **L2 Record Rule** | May this user take this action on this record now? | One policy function per action (scope lock, BR-03, state machine) |
| **L3 Interface** | Which menu items, tabs, buttons does this user see? | Effective capability set (menu) + record's `allowedActions` (buttons) |

**Never decide from role name.** The `permission_code` catalogue is in PRD §2.4: 47 catalogue rows including `files.upload`, which are 46 role/action codes (including the target-master pair `targets.manage` / `targets.read`; no other new permission is added by DEC-185).

---

## 7. State Machines (PRD §3 — Memorise These)

| Machine | Key States | Critical Rules |
|---------|------------|----------------|
| **SM-SPK** | Draft → Pending_Approval → Active → In_Progress → Pending_Verification → Completed/Cancelled | T3: approver ≠ creator (unless SA), every start step opens; T13: every active step Verified/Skipped, every active gateway `Done`, every step-node XOR/OR split decided |
| **SM-STEP** | Locked → Open → In_Progress → Submitted → Verified/Returned | Next step opens per step: `On_Submit` (default) or `After_Verified`, with per-node AND/XOR/OR Split/Join modes; verification parallel, never blocks. A shared-step slice uses the same statuses with one run clock on its `shared_steps` header (`Draft`/`In_Progress`/`Submitted`/`Closed`/`Cancelled`), is never Optional, and its successors open per its own gate only (DEC-188) |
| **SM-VEH** | Inactive > OFF > Blocked > Repair > Active (precedence) | OFF = Repair SPK overruns scheduled day (DEC-92). Vehicle targets only: a Warehouse, Pool or Workshop SPK shows no vehicle status and changes no vehicle (DEC-185, REQ-SPK-027) |
| **SM-XT** | Draft → Sent → In_Transit → Received → Closed; Draft/Sent → Cancelled | Stock Transfer document only (DEC-187, REQ-INV-022..026): the source Warehouse Manager dispatches (Transfer_Out) and the destination receives every line in full (Transfer_In); full receipt submits the step, Planner verifies and closes, Approver completes the SPK (T13); no separate transfer approval; In Transit cannot be cancelled; a received transfer is never reversed. Final-review rulings R49–R53: R53 requires an active Warehouse target to be chosen for an unowned Part Purchase-created tyre demounted to ANY in-warehouse status (Back to stock, Needs_Retread or Worn_Out), set as `warehouse_id` in the same action, and the same chooser applies to the release of a still-Issued unowned tyre on SPK cancel/completion; it never ends Needs_Retread, Worn_Out or In_Stock with NULL. R49–R52: the Draft `assignment_id` is nullable (ON DELETE SET NULL) and rebound in the same transaction as Plan A's step replace (NULL only when Cancelled by removal from a Draft SPK); a tyre appears on at most one line of one transfer and the first dispatch wins among several Sent claims; Part Purchase-created tyres start with `warehouse_id` NULL and Back to stock requires choosing an active Warehouse target; TASK-322 is the phase-3 part-line core and TASK-507 the phase-5 tyre-line half |
| **SM-DOC** | Missing → Valid → Warning → Expired → Valid (on renewal) | Daily job at 00:30 WIB |
| **SM-TYRE** | In_Stock → Issued → Mounted → (Needs_Retread/Worn_Out/Scrapped) → On_Retread → In_Stock | Every transition writes tyre_events |
| **SM-SCH** | Not_planned → Planned → Missed → Planned (rolled over, no limit) | Daily job moves card forward each day until Completed/Cancelled |

---

## 8. Release Plan (PRD §10)

| Stage | Scope | Key Tasks |
|-------|-------|-----------|
| **R1 Step 1** | Setup/Go live, auth, roles, vendors, audit, files, vehicles, chassis, documents, SPK core | TASK-101 to TASK-131 |
| **R1 Step 2** | Assignment engine, registry, SPK presets, SPK document | TASK-201 to TASK-212 |
| **R1 Step 3** | Stock step, Part Purchase, parts inventory, multi-warehouse ledger and Stock Transfer, SPK targets and target master, shared-step framework, shared Part Purchase and shared Stock | TASK-301 to TASK-313, TASK-320 to TASK-324 |
| **R1 Step 4** | Mechanic Action, Part Check, Mobilisasi (web) | TASK-401 to TASK-406, TASK-708 |
| **R1 Step 5** | Tyres, Part Replacement + map, baseline, part age | TASK-501 to TASK-516 |
| **R1 Step 6** | Documents, PM, odometer, CR, schedule, dashboards, notifications, import, target-aware module acceptance, shared Mechanic Action and shared DocStep | TASK-601 to TASK-616, TASK-325, TASK-329 |
| **R1 Step 7** | Invoices, mobile app (Driver, FC, Mechanic, SA), push | TASK-701 to TASK-713 |
| **Release 2** | iOS, Supervisor/GM mobile, reports, AI, Protrack | P1 items |

---

## 9. Always-On Skills (Every Implementation Task)

```
ecc:search-first            # Reuse before writing new code
ecc:coding-standards        # One style across monorepo
ecc:git-workflow            # Git discipline above
ecc:verification-loop       # Build, types, lint, tests, _Verify_ before [x]
ecc:architecture-decision-records  # Before any divergence
```

**Area-specific skills** are listed on each task's `_Skill_` line in tasks.md.

---

## 10. Where to Find Things (Quick Index)

| Need | Location |
|------|----------|
| Current task + blockers | `specs/CONTEXT.md` → Resume block |
| All requirements by area | `specs/requirements.md` |
| Architecture, file structure, skill map | `specs/design.md` |
| Task plan with REQ/AC/Verify | `specs/tasks.md` |
| PRD text for REQ-SPK-003 | `docs/prd/areas/4.1-spk.md` |
| PostgreSQL schema for `spks` | `docs/prd/data-model.md` §9.6 |
| Artboard for SPKDetail | `Design Artifact/spk/SPKDetail.html#SPKDetail` |
| Acceptance criteria for SPK | `specs/acceptance-tests.md` (search AC-SPK-*) |
| E2E spec for FLW-PLN-01 | `specs/tdd-user-journeys.md` |
| UI controls for SPKList | `docs/prd/ui-action-map.md` (search SPKList) |
| Decision DEC-96 | `PRD.md` §11.1 or `specs/decision-index.md` |
| Workflow graph, gateways and Next step opens (DEC-183) | `specs/design.md` §5.43; `docs/prd/areas/4.2-eng.md` (REQ-ENG-018..025); `docs/adr/0004-workflow-graph-gateways-composer.md` |
| Composer Flow/List and gateway editor (DEC-184) | `specs/design.md` §5.44; `docs/prd/areas/4.1-spk.md` (REQ-SPK-018..023); `CreateSPK`, `WorkflowComposerList`, `GatewayCondition` |
| SPK targets and target master (DEC-185) | `specs/design.md` §5.45; `docs/prd/areas/4.1-spk.md` (REQ-SPK-024..029, AC-SPK-020..030), `4.3-reg.md` (REQ-REG-009); `docs/adr/0005-spk-targets-and-master.md`; `docs/prd/data-model.md` §9.13; artboards `SettingsTargets`, `CreateSPK`, `SPKList`, `SPKDetail`, `SPKDocument`; permissions `targets.manage` / `targets.read`; backlog TASK-320, TASK-329 |
| Shared steps across SPKs (DEC-188, DEC-189) | `specs/design.md` §5.48 and §5.49; `docs/prd/areas/4.2-eng.md` (REQ-ENG-026..030, AC-ENG-032..041), `4.4a-pur.md` (REQ-PUR-010..014), `4.4-stk.md` (REQ-STK-013..016), `4.5-mec.md` (REQ-MEC-011..013), `4.7-doc.md` (REQ-DOC-014..016); `docs/prd/data-model.md` §9.6/§9.13.2 (`shared_steps`, `shared_step_requirements`, `shared_step_entries`, `shared_step_allocations`, `shared_step_files`, `shared_step_events`, `spk_assignments.shared_step_id`, `assignment_modules.shareable`, `goods_issues.shared_step_id`, `goods_receipts.shared_step_id`, `goods_receipt_items.shared_step_allocation_id`, `tyres.shared_step_id`); `docs/adr/0007-shared-steps-and-slices.md`; artboards `SharedStepComposer`, `SharedStepDetail` and the shared-slice states of `PartPurchase`, `Stock`, `Mechanic`/`MechanicExternal`, `DocStep`; backlog TASK-323, TASK-324, TASK-325. A shared step is one `shared_steps` header + one ordinary slice per connected SPK, never Optional; R1 shareable modules are exactly Part Purchase, Stock, Mechanic Action and DocStep (`assignment_modules.shareable`), never Placement or any other module; no Purchase Run, Purchase Document or Stock Request exists |
| Driver Call to the workshop (DEC-190) | `specs/design.md` §5.50; `docs/prd/areas/4.24-dcl.md` (REQ-DCL-001..010, AC-DCL-001..012), `4.17-sch.md` (REQ-SCH-008..010, AC-SCH-006..008), `4.20-mob.md` (REQ-MOB-011..014, AC-MOB-006..008), `4.19-ntf.md` matrix rows; `docs/adr/0008-driver-call-schedule-geofence.md`; `docs/prd/data-model.md` §9.6/§9.11/§9.13.3 (`driver_call_details`, `spk_targets.geofence_radius_m`, `mobilisation_location_trail` reused); `PRD.md` BR-21 and capability `drivercall.execute` (Driver; System Admin on behalf under RL-3, no new role); artboards `DriverCall` (`steps/DriverCall.html`), `DriverCallMobile` (`mobile/DriverCall.html`), `SPKDetail`, `MaintenanceSchedule`, `SettingsTargets`; flows FLW-PLN-19, FLW-DRV-05, FLW-DRV-06; backlog TASK-326 (phase 6), TASK-327 (phase 7). The planned day is the Schedule card's `planned_date` in WIB; acceptance is not Start; geofence arrival is server-validated; no stooring fee |
| Stock Opname via an SPK step (DEC-191) | `specs/design.md` §5.51; `docs/prd/areas/4.13-inv.md` (REQ-INV-027..031, AC-INV-028..039, AC-INV-004), `4.15-apr.md` (AC-APR-006); `docs/adr/0009-stock-opname-via-spk.md`; `docs/prd/data-model.md` §9.8/§9.13.4 (`approval_route_t`, `stock_adjustments.approval_route`/`spk_id`/`assignment_id`/`counted_at`, `stock_adjustment_items.is_counted` and nullable `physical_qty`, `uq_stock_adjustments_spk_assignment`, guards `stock_adjustment_spk_guard()`/`stock_adjustment_item_spk_guard()`); `PRD.md` BR-03/BR-06/BR-12 as amended; module `Stock_Opname` — Warehouse target only, never shared, executor Warehouse Manager through the existing `inventory.manage` and `warehouse_users` (System Admin on behalf, audited), verifier Planner, no new capability or role; standalone stock opname (REQ-INV-010/011, TASK-310) unchanged and the SPK route never enters the Warehouse-tab queue; artboards `steps/StockOpnameSPK.html` (`StockOpnameSPK`, `StockOpnameSPKConfig`, `StockOpnameSPKStopped`, `StockOpnameSPKRevealed`, `StockOpnameSPKSubmitted`, `StockOpnameSPKVerify`), `SPKDetail#SPKDetailStockOpname(Blind)`, `StepVerify#StepVerifyStockOpname`, `CompletionReview#CompletionReviewStockOpname(Counter)`; backlog TASK-328; tests AC-INV-028..039, AC-INV-004, AC-APR-006, FLW-WHM-13, FLW-PLN-20 |
| Multi-warehouse stock ledger and Stock Transfer (DEC-186, DEC-187) | `specs/design.md` §5.46 and §5.47; `docs/prd/areas/4.13-inv.md` (REQ-INV-015..026, AC-INV-007..027); `docs/prd/data-model.md` §9.8/§9.9/§9.13.1 (`warehouse_parts`, `warehouse_users`, `warehouse_id`, `stock_transfers`, `stock_transfer_items`, `stock_transfer_item_lots`, `inventory_main_warehouse_id`); `docs/adr/0006-multi-warehouse-and-stock-transfer.md`; artboards `Inventory`, `StockCard`, `PartDetail`, `PartEdit`, `PartDeactivate`, `GoodsReceiptForm`, `StockOpname`, `OpeningBalance`, `ReceiveTyres`, `Tyres`, `SettingsTargets`, `ReportsInventory`, `StockTransfers` and the `StockTransfer` step screen; backlog `TASK-321`, `TASK-322`, `TASK-507` (phase-5 tyre lines and AC-INV-024) and `TASK-501` (tyre schema, nullable `tyres.warehouse_id`, tyre-document `warehouse_id`, deferred transfer-line FK); final-review rulings R49–R52 fixed in `853af92` on top of `36a9750`, then the R53 follow-up (all in-warehouse demount statuses of an unowned tyre require a chosen active Warehouse target; AC-PUR-007 extended, AC-PUR-008 home TASK-513; TASK-507 carries REQ-INV-024) — 47 evidence PNGs; report `.superpowers/sdd/2026-12-19-warehouse-transfer/final-fix-plan-c-report.md` |
| SPK and Report Breakdown group discussion (DEC-192, Plan G) | `specs/design.md` §5.52; `docs/prd/areas/4.25-dsc.md` (REQ-DSC-001..010, AC-DSC-001..021), `4.11a-brk.md` (thread on report and same-thread conversion), `4.1-spk.md` (SPK discussion entry, T13/T15 hooks), `8.1-fup.md` (discussion-only Video/Voice profiles); `docs/adr/0010-spk-group-discussion.md`; `docs/prd/data-model.md` §9.6/§9.12/§9.13.5 (`spk_discussions`, `spk_discussion_messages`, `spk_discussion_attachments`, extended `stored_files` with Video/Voice/PurgePending/Purged, guards `spk_discussion_guard()`/`spk_discussion_close_guard()`/`spk_discussion_message_guard()`/`spk_discussion_message_content_guard()`/`spk_discussion_attachment_guard()`/`stored_files_purge_guard()`, TX-27..32); `PRD.md` BR-22, DEC-192, DEC-31/NFR-06 discussion-only exception, NFR-13/17; screens `SPKDiscussion` (web) and `MobileSPKDiscussion` (phone) with entries on SPKDetail, SPKList, MechanicMobileStep, BreakdownReports, CreateSPKFromReport, MobileReports; flows FLW-PLN-21, FLW-FC-07, FLW-MEC-14; backlog TASK-330 (phase 6 server/web/API/media/purge/report continuity), TASK-331 (phase 7 mobile UI/capture, direct route), TASK-707 (`MobileReports` entry, AC-DSC-020) and TASK-712 (`MechanicMobileStep` entry, AC-DSC-021; depends TASK-331). One thread per report and per SPK, the report thread is the same thread continued into its SPK (no copy); report phase = the reporter (`breakdown_reports.entered_by`, the submitter/enterer of the report; never the subject driver's user id) + active `breakdown.view` holders (Field Coordinator may send); SPK phase = effective `spk.create`/`spk.approve` holders (Approver may send), current `assigned_to` any step/slice, executed facts (`executed_by`, Start/Submit `step_time_events` actor, `shared_steps.claimed_by`) and shared-step header assignee/claimant with a slice in this SPK; removed-before-executing loses, executed keeps, report-only non-qualified participants do not carry, their messages remain. **No new role and no new `role_permissions` code**: `discussion.read`/`discussion.post` are thread-level `allowedActions`. Messages immutable; text ≤4,000 chars and/or one Photo/Video/Voice attachment; no edit/delete; Photo uses Photo profile; Video MP4/WebM ≤50 MB ≤60 s and Voice WebM/Opus, OGG/Opus or MP4/AAC ≤10 MB ≤5 min are the explicit discussion-only exception; every other upload slot still refuses video/audio; private storage, magic-byte/content validation, no public links, no live calls; discussion media (photos, videos, voice notes, thumbnails/posters) is served/streamed only through the API (authenticated proxy or range stream) after a per-request participant + thread Open + attachment Active/stored file Ready check, never via a pre-signed object-store URL or redirect, and closure returns HTTP 410 immediately even before the worker deletes the object (R70). Terminal SPK Completed / Report Rejected (incl. linked Draft SPK cancelled) / non-report SPK Cancelled close the thread in the same transaction, immediately refuse media (HTTP 410 `DISCUSSION_MEDIA_UNAVAILABLE`) and queue a retrying purge deleting original/thumbnail/poster/derivatives while text and attachment metadata stay; existing `stored_files` rows elsewhere are never purged; SPK Cancelled returning the report to New is not terminal (thread Open, `spk_id` cleared, media kept, next conversion reuses the same thread). Archive read-only: all effective `spk.view` holders for SPK closures; reporter + `breakdown.view` holders for rejected reports. Checks: `node specs/tools/build-tasks.mjs` → 155 tasks/182 decisions/307 ACs; `node specs/tools/check-coverage.mjs --tests` → Coverage OK (347 REQ, 307 AC, 116 tables; 262 test files, 76 finished tasks) |
| Agent action log | `AGENT_LOG.md` |

---

## 11. Common Pitfalls to Avoid

| Pitfall | Correct Approach |
|---------|------------------|
| "Let me just start coding" | Read all `_Read_` files + PRD IDs first |
| "I'll simplify this requirement" | Build exactly as written; ask PO if ambiguous |
| "The artboard shows X but PRD doesn't" | Don't build it — ask (PRD §0.1 row 3) |
| "PRD says X but artboard shows Y" | Artboard wins for visual; PRD wins for behaviour (PRD §0.1) |
| "I'll decide permission from role name" | Use effective capability set + allowedActions |
| "I'll import the DB driver in my service" | Define a gateway interface in `ports/`, implement in `infra/db/` |
| "Mark task done without verify" | Run `_Verify_` + `check-coverage.mjs --tests` + artboard comparison |
| "Use 'Work Order' or 'WO' in code" | Use SPK everywhere (DEC-106) |

---

## 12. Session Start Checklist

```
☐ Read AGENT_GUIDE.md (this file)
☐ Read specs/CONTEXT.md — note active task, blockers, last session
☐ Read specs/requirements.md — refresh requirement index
☐ Read specs/design.md — refresh architecture
☐ Read specs/tasks.md — find next [ ] task
☐ Open the task's artboard(s) in Design Artifact/
☐ Read every _Read_ file + PRD IDs for that task
☐ Load all skills on _Skill_ line
☐ PLAN FIRST (superpowers:writing-plans) — create plan, human review, approval
☐ WRITE E2E TESTS FIRST (Playwright) — specs/tdd-user-journeys.md for every FLW
☐ Write unit/integration tests FIRST (RED) from 3 sources
☐ Implement (GREEN)
☐ Verify + artboard compare + evidence
☐ QA UI COMPARISON (Mandatory) — compare with Design Artifact side-by-side
☐ Update CONTEXT.md session log at end
☐ Append to AGENT_LOG.md
```

---

## 13. Escalation Protocol

| Situation | Action |
|-----------|--------|
| PRD unclear or contradicts itself | **Stop** → Document in CONTEXT.md Open Questions → Ask product owner |
| Artboard has control/field not in PRD | **Stop** → Ask product owner (don't build, don't ignore) |
| Implementation must diverge from design.md | **Stop** → Describe conflict → Wait for approval → Update spec FIRST |
| Q-03 (cloud accounts) blocks task | Mark task BLOCKED in CONTEXT.md, work on unblocked tasks |
| Two agents on same task | **Never** — one task, one agent (CLAUDE.md §TWO AGENTS) |

---

*Last updated: 2026-12-20 | Spec version: PRD v2.97 | This file is the single entry point — keep it current.*
