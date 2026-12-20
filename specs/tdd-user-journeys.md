# TDD User Journeys — BMI Stooring System v2

> The journey side of the TDD reference, derived from the user flows of PRD §6 ([docs/prd/flows.md](../docs/prd/flows.md)).
> One journey = one `FLW-*` flow; every test case points at a PRD ID (AC-, REQ-, BR-, T-, NFR-).
> Journeys are **one of three test sources** (§0.0). The acceptance criteria are the other main source and have their own generated catalogue, [acceptance-tests.md](acceptance-tests.md), which lists every AC whether or not a flow contains it.
> This file is an **index**, not a restatement: the full requirement text lives in the area files.
> Where this file and PRD.md / docs/prd/ differ, **the PRD wins**.

Status: TDD step 1 (user journeys) and step 2 (test cases) are written; nothing has run yet.
The RED gate (step 3) starts once the monorepo and its test runners exist (phase 0 scaffold, TASK-005 onward).

---

## 0. How to use this file

### 0.0 Three sources of tests, all required

| Source | Where it is listed | What it proves | Test form |
| --- | --- | --- | --- |
| **Acceptance criteria** (AC-*, PRD §4: "the acceptance criteria are the test cases") | [acceptance-tests.md](acceptance-tests.md): every AC with its task, area file and journeys; the task's `_Acceptance_` line | each concrete behaviour, edge case and refusal exactly as the PRD states it | at least one integration test per AC, named `AC-…` (unit test when the AC is a pure rule); written RED at the start of its task |
| **User flows** (FLW-*, PRD §6) | this file; the task's `_Journey_` line | the user can complete the journey across screens and roles, and only the allowed buttons show | one E2E spec per flow, named `FLW-…`; journey steps that restate an AC assert it again end to end |
| **Rules and machines** (BR-*, SM-*/T*, TX-*, NFR-*, §2.2 matrix) | the task's `_Rules_` line; §10 and §11 below | every allowed and refused transition, every invariant, every capability cell, atomic and idempotent writes | table-driven unit tests and generated integration matrices, named by the rule ID |

An AC that no flow covers is still tested: it is in the catalogue and on its task's `_Acceptance_` line. A flow step with no AC is still tested in its E2E spec. `node specs/tools/check-coverage.mjs` proves every AC is placed; `--tests` proves every AC of a finished task has a named test.

### 0.1 Three test layers (PRD §8.2 "Tests", §8.3)

| Layer | Runner | Location | Holds | Source in the PRD |
| --- | --- | --- | --- | --- |
| U — Unit | Vitest | `packages/shared/**/*.test.ts`, `apps/api/src/**/*.spec.ts` | State machine transition tables, pure functions (totals, life used, effective capabilities, numbering, rounding) | §3 (every allowed **and** every refused transition), BR-*, NFR-15/16 |
| I — Integration | Vitest + real PostgreSQL | `apps/api/test/integration/**` | Endpoints, L1/L2 policies, TX-* transactions, `allowedActions` | AC-* (§4: "the acceptance criteria are the test cases") |
| E — E2E | Playwright | `apps/web/e2e/flows/<FLW-ID>.spec.ts` | One spec per flow, screens in flows.md order | FLW-* |

Rules:
- **One FLW = one E2E file.** `describe` carries the ID and title, e.g. `describe('FLW-PLN-01 Create a planned Surat Perintah Kerja')`.
- **One AC = at least one integration test.** Each `it` starts with the AC ID, e.g. `it('AC-SPK-001 refuses approval by the creator; accepts a Supervisor')`. The task `_Verify_` lines filter on these IDs (`-t "AC-SPK-001|AC-SPK-002"`).
- E2E proves the **journey** (screens, buttons from `allowedActions`, end state); rule detail is proven in the I/U layers so E2E stays small and fast.
- Buttons and menus are tested through capabilities and `allowedActions`, **never** the role name (DEC-93). Every E2E also asserts that buttons that must not show are absent.
- E2E selectors use role and accessible name (`getByRole('button', { name: 'Submit for approval' })`), never CSS classes.
- Every test builds its own data through factories (no test depends on another's order). Artboard files are never imported or parsed (CLAUDE.md); names and figures from the ACs (SPK-2611040142, Agus, Rp 336.000) are used as fixture values because they come from the PRD.
- Time is controlled (fake clock in WIB, NFR-14) for every AC that names a time or day, and for every daily job.

### 0.2 The TDD cycle per task (`ecc:tdd-workflow`)

1. Take the task's `_Acceptance_`, `_Journey_` and `_Rules_` lines in `specs/tasks.md`; read each AC's full text in its area file.
2. Write the tests from all three sources: a test per AC (named by the AC ID), the E2E spec of each journey, and the rule and transition tests. Run them; confirm **RED because the feature is missing** (not because setup is broken). Commit `test: ... [TASK-nnn]`.
3. Write the minimal code → GREEN on the same test target. Commit `feat: ... [TASK-nnn]`.
4. Refactor with the tests green. Coverage: 80 % global, 90 % for `packages/shared`, ENG and REG.
5. Write the RED/GREEN evidence to `specs/evidence/TASK-nnn.tdd.md` and copy its summary into the squash PR body.

---

## 1. Findings resolved before this file was written

Reading flows.md against PRD.md and the area files showed flow steps and ACs that lagged behind later decisions. All were fixed as editorial spec changes (history.md v2.9 and v2.10); the tests below follow the corrected spec.

| # | Was | Now (spec) |
| --- | --- | --- |
| F-1 | FLW-PLN-04: a Missed card is dragged by hand | The daily job marks it Missed and rolls it to the next day (DEC-92, REQ-SCH-003) |
| F-2 | FLW-WHM-01: Part Purchase with free-text lines | Lines are the SPK's listed parts; only quantity and price are typed (DEC-62/63) |
| F-3 | FLW-SA-07: stooring area picked on Mechanic Action | Stooring is produced by the Mobilisasi step (DEC-90) |
| F-4 | Step flows edit right after Open | Start first; Part Replacement has no Start (DEC-87/95) |
| F-5 | An Urgent report "drafts an SPK" | The draft holds one Mobilisasi step and a finding note; any other report drafts nothing (REQ-BRK-002, REQ-BRK-003, DEC-109) |
| F-6 | AC-STK-002 verified retired REQ-STK-005 | Retired to history.md; AC-STK-006 now verifies REQ-STK-004 and REQ-PUR-008 |
| F-7 | AC-REG-002 named a "SPK type" | Reworded for SPKs and presets (DEC-85) |
| F-8 | Traceability AC ranges incomplete | Completed; Part Check row added |
| F-9 | No flow for step time, Part Check, Mobilisasi, OFF | FLW-MEC-07, FLW-MEC-08, FLW-PLN-10, FLW-MEC-09, FLW-APR-09 added |

Answered in spec v2.11: the Mechanic and the Field Coordinator send a report on one screen (DEC-109, FLW-MEC-10); the Mechanic mobile menu, with Part Check and Mobilisasi on the phone, is in Release 1 (DEC-98, DEC-99).

---

## 2. Master journey: a PM service from alert to SPK document (§6.9)

> As the fleet operator, I want one PM to run from its alert to an SPK document with every stamp, so that no maintenance happens without authorization (G-1, G-4).

File: `apps/web/e2e/flows/golden-path-pm.spec.ts`, one long multi-account test (one `browserContext` per role).

| # | Step | Role | Assert | Transition / ID |
| --- | --- | --- | --- | --- |
| 1 | Odometer passes the PM interval | System (job) | PM alert and Draft SPK on DashboardPlanner | AC-PM-001, T1 |
| 2 | Create the SPK from the alert, Submit | Planner | Pending_Approval; Approvers notified | T2, REQ-SPK-004 |
| 3 | Approve creation | Supervisor | Creation stamp, Active, the start step Open, steps 2–3 Locked (this plan has one start step) | T3, AC-SPK-002, REQ-ENG-023 |
| 4 | Place it on the schedule | Planner | Card on that day; exactly one alert to the Field Coordinator | AC-SCH-001 |
| 5 | Stock step: Start, quantities, tyre, Submit | Warehouse Manager | SPK In_Progress, stock down, tyre Issued, step 2 Open | T7, AC-ENG-001, AC-STK-004 |
| 6 | Verify step 1 | Planner | Verifier stamp | SM-STEP Submitted→Verified |
| 7 | Mechanic Action and Part Replacement, Submit | Mechanic | SPK Pending_Verification | T11 |
| 8 | Verify steps 2–3, Request completion | Planner | Enabled only once every active step is Verified or Skipped, every active gateway is Done and every step-node XOR/OR split is decided (`REQ-ENG-024`) | AC-ENG-002, AC-ENG-029, BR-05, REQ-ENG-024 |
| 9 | Approve completion | GM | Completed, vehicle Active, part items reset | T13 |
| 10 | Open SPKDocument | all | Creation, executor, verifier and completion stamps | REQ-SPKD-*, G-4 |

Side paths are tested in their own flow files: FLW-MEC-05 → FLW-PLN-06 → FLW-APR-02 (change request), FLW-PLN-05 → FLW-MEC-04 (return), FLW-APR-01 reject → FLW-PLN-03, FLW-APR-05 (cancel), FLW-WHM-02 (reversal).

---

## 3. Planner (web)

### FLW-PLN-01 Create a planned Surat Perintah Kerja
> As a Planner, I want to compose an SPK and its steps on one screen and submit it, so that work starts only after approval.

| Test | Layer | Ref |
| --- | --- | --- |
| creates an SPK with title, vehicle, category and steps and submits it → Pending approval tab | E | REQ-SPK-001, T2 |
| CreateSPK offers target types `Vehicle`, `Warehouse`, `Pool`, `Workshop` only (no `Other`, no free text) and exactly one active target of the chosen kind; a Warehouse SPK saves `target_type='Warehouse'` with its `target_id` and `vehicle_id` NULL, and its list, detail and banner show the target type, code and name; a Vehicle SPK keeps the plate label | E+I | REQ-SPK-024, AC-SPK-020, BR-18 |
| a Draft SPK may change its target; a CreateSPKRevision request that changes the target is refused (cancel and recreate instead) | I+E | REQ-SPK-024, REQ-CR-003 |
| starts from a preset; changing the steps leaves the preset unchanged | I | AC-REG-005 |
| refuses submit with no step | I | AC-REG-001 |
| refuses submit when a Stock step has no part line, with a message | I | AC-SPK-003 |
| saves the Stock module in two steps of one SPK or preset | I | AC-REG-002 |
| a Stock step requires its source warehouse — one active Warehouse target stored in `step_config.source_warehouse_id` — in its module details, for every target kind; Save draft or Submit is refused while it is empty; at execution the issue uses that stored warehouse and never a global setting | E+I | REQ-STK-003, REQ-INV-015, DEC-186 |
| renumbers steps after drag / Move up / Move down and keeps each step's details | U+E | AC-REG-004 |
| refuses an SPK for an Inactive vehicle; allows one for an OFF vehicle | I | T1 guard, REQ-SPK-013, DEC-92 |
| refuses every `spk.*` action in Setup mode | I | REQ-IAM-010, AC-IAM-006 |
| assigns SPK-yymmddNNNN: four digits that widen when needed, never reset across days, never reused, also after cancel | U+I | NFR-15, DEC-104 |
| the date part is the WIB day: 23:59 WIB on 3 Nov gives SPK-261103…, 00:01 WIB on 4 Nov gives SPK-261104… although both are the same UTC day | U | NFR-14, DEC-104 |
| screens, notifications and PDFs say Surat Perintah Kerja or SPK | E | DEC-104 |
| notifies every Approver on submit | I | T2 effect, REQ-NTF-* |

### FLW-PLN-02 Create an SPK from an alert or a vehicle
> As a Planner, I want to start an SPK from an alert or a vehicle page, so that the vehicle and preset steps are filled in.

| Test | Layer | Ref |
| --- | --- | --- |
| "Create SPK" on a PM alert opens CreateSPKFromAlert with vehicle, source and preset steps | E | REQ-SPK-012, REQ-PM-003 |
| "Create SPK" on VehicleOverview opens CreateSPK with the vehicle | E | REQ-SPK-012 |
| an alert-drafted SPK is Draft, never Active | I | REQ-SPK-003 |
| a second low tyre reading makes no second draft while the first is open | I | AC-PM-005 |
| PM alerts follow only the packages of the vehicle's class (Hilux by km, trailer by days) | I | AC-PM-003 |

### FLW-PLN-03 Rejected SPK
> As a Planner, I want to see why an SPK was rejected and resubmit it, so that the work can still go ahead.

| Test | Layer | Ref |
| --- | --- | --- |
| a rejected SPK is in the creator's Rejected tab with the reason | E+I | AC-SPK-005 |
| Edit and resubmit returns it to Pending_Approval | E | T5 |
| the creator can cancel a Draft or Rejected SPK with a reason | I | T6 |

### FLW-PLN-04 Plan the SPK on the maintenance schedule
> As a Planner, I want to place SPK cards on the calendar, so that the Field Coordinator knows which vehicles go to the workshop.

| Test | Layer | Ref |
| --- | --- | --- |
| dragging SPK-2611040154 onto Tuesday shows it there; exactly one alert reaches the Field Coordinator | E+I | AC-SCH-001 |
| two SPKs can share a day | I | AC-SCH-002 |
| the daily job marks a passed card Missed, flags it rolled-over and moves it to the next day; the SPK stays In_Progress; the card is still movable | I | AC-SCH-003, REQ-SCH-003, BR-13 |
| the daily job is idempotent: two runs move the card once | I | NFR-12, §8.3 |
| a Field Coordinator drag is refused | I+E | AC-SCH-004 |

### FLW-PLN-05 Verify a submitted step
> As a Planner, I want to check a step's evidence and verify or return it, so that every piece of work is proven.

| Test | Layer | Ref |
| --- | --- | --- |
| "To verify" opens SPKDetailVerify → StepVerify with evidence, lines and executor stamp | E | REQ-ENG-005 |
| verify adds the verifier stamp; verifying one's own step is refused while Live and Self-verified in Setup mode | I | SM-STEP, BR-03, DEC-133 |
| return without a note is refused; with a note the executor sees it on StepReturned | I+E | AC-ENG-005 |
| the executor of a step cannot verify it | I | AC-ENG-004 |
| a stock reversal waits for verification, then stock and cost return | I | AC-STK-005, REQ-STK-008 |
| the next step opened without waiting for verification (`On_Submit`, `REQ-ENG-022`) | I | BR-05, REQ-ENG-022, DEC-04 |

### FLW-PLN-06 Revise an SPK after a change request
> As a Planner, I want to revise SPK content as a change request asks, so that an Approver can decide the revision.

| Test | Layer | Ref |
| --- | --- | --- |
| in Pending_Amendment later steps are Locked and edit/submit of the open step is refused | I+E | AC-CR-001, §3.3 |
| Revise opens CreateSPKRevision; Send revision → Pending_Approval (SM-CR) | E | REQ-CR-003 |
| a revision switching the vehicle is refused | I | AC-CR-004 |
| a revision of a submitted step is refused; of the open step accepted | I | AC-CR-005, DEC-72 |

### FLW-PLN-07 Request completion
> As a Planner, I want to request completion once every active step is verified or skipped, every active gateway is done and every step-node split is decided, so that the SPK can close.

| Test | Layer | Ref |
| --- | --- | --- |
| Request completion is not in `allowedActions` until every active step is Verified or Skipped, every active gateway is Done and every step-node XOR/OR split is decided (`REQ-ENG-024`) | I+E | AC-ENG-002, AC-ENG-029, BR-05, REQ-ENG-024 |
| the API refuses the request with a clear message while a step is unverified | I | AC-ENG-002 |

### FLW-PLN-08 Maintain SPK presets and PM packages
> As a Planner, I want to save step sequences as versioned presets, so that later SPKs start fast without changing earlier ones.

| Test | Layer | Ref |
| --- | --- | --- |
| Save as preset adds a version; an SPK on version 3 keeps its steps after version 4 | I | AC-ENG-003, AC-REG-005 |
| PM packages are grouped by class; a Towed class takes days only | I | REQ-REG-007, DEC-70 |
| Alert rules refuses Save when a drafting PM package has no preset, naming it | I | AC-PM-004 |
| a newly registered and activated module row appears in the composer palette and the SPK document with no engine change | I | AC-REG-003, REQ-REG-006 |

### FLW-PLN-09 Assign a step
> As a Planner, I want to assign a step to a named person, so that responsibility is clear.

| Test | Layer | Ref |
| --- | --- | --- |
| the first opener claims an unassigned step; others see it read only with the assignee | I+E | AC-ENG-006 |
| reassign with a reason notifies both; the draft moves with the step | I | AC-ENG-006, DEC-59 |
| only users of the step's executor role can be picked | I | REQ-ENG-011 |

### FLW-PLN-10 Turn a Part Check into a repair SPK
> As a Planner, I want troubleshooting findings to become a repair draft, so that repairs still pass approval.

| Test | Layer | Ref |
| --- | --- | --- |
| verify with Replace+Unsafe, Repair, Repair → Draft SPK Urgent with Stock, Part Purchase and Mechanic Action steps; all Good → no draft | I | AC-CHK-002 |
| Activate → Pending approval, not Active; the activating user counts as creator for BR-03 | I+E | AC-CHK-003, REQ-CHK-004 |
| Discard with a reason → verifying the check again makes no new draft | I | AC-CHK-003 |
| SPKDocumentCheck prints the Part Check section with the follow-up SPK number | I | REQ-CHK-006 |

### FLW-PLN-12 Compose a DAG workflow in the Flow and List views
> As a Planner, I want to build the workflow as a graph with gateways in one composer, so that parallel, conditional and joined work is defined without code.

| Test | Layer | Ref |
| --- | --- | --- |
| dragging a module card from the palette into empty canvas morphs it into a full step card with defaults filled and adds a start step; dropping on an arrow inserts between its two nodes; dropping outside or Esc adds nothing | E | AC-SPK-007, REQ-SPK-018 |
| header/grip drag moves layout only; port drag connects; arrow-end drag rewires; self-edge, duplicate edge and cycle are refused; Undo/Redo and Auto-layout behave as specified | E+I | AC-SPK-008, AC-ENG-011 |
| `Add after`, `Connect to…`, `Move…` and `Remove` perform every drag action by keyboard and touch; focus stays on the edited node/control | E | AC-SPK-008, REQ-SPK-023 |
| a new card shows Title = module name, all executor roles on, Assignee empty with `Unassigned — the first executor who acts claims`, Verified by Planner, Optional off, Instructions empty, Next step opens `On_Submit` | E | AC-SPK-009 |
| general settings save Title, executor roles, assignee, verifier, Optional, plain-text Instructions and Next step opens; the module-specific section comes from the registry row | I+E | AC-SPK-009, REQ-REG-006 |
| Join/Split mode selectors are hidden with one incoming/outgoing edge and appear set to `AND` on the second edge; an `AND`/`XOR`/`OR` choice is persisted; a sink hides `Next step opens` and ignores the stored default; a gateway has no `Next step opens` | E+I | AC-SPK-010, AC-ENG-012 |
| hover, keyboard focus and tap open the detail overlay; pointer/focus leave, Esc or an outside tap closes it; a focused field keeps it open; no node or edge moves and no layout shift; it flips inside the canvas at an edge; hover is suppressed during a drag; reduced motion keeps states visible | E | AC-SPK-011, REQ-SPK-020 |
| `Add gateway` offers `AND`/`XOR`/`OR` split or join; `Save gateway` validates only the gateway's node-local fields and creates it as an unconnected draft node (diamond/row with no edge yet, never evaluated); the missing-connection error is shown and plan Save/Submit is refused until its connections and arity are valid; an `XOR`/`OR` split shows the decider role default `Planner or System Admin`, branches, the default branch (pre-selected only) and the condition builder over registered typed fields (including module-declared `step.<module>.<fieldKey>` fields); an `AND` split shows no condition fields, decider or default; no script editor or free-form code | E+I | AC-SPK-014, AC-SPK-015, REQ-SPK-022, REQ-ENG-025 |
| Save refuses an `AND` split with a condition, an `AND` join with a possibly inactive branch (message naming the node and edge), an unknown field and a disallowed operator; changing the join to `OR`/`XOR` is accepted; the preview shows the branch condition | E+I | AC-SPK-015, AC-ENG-013, AC-ENG-031 |
| the Flow/List toggle keeps the same unsaved plan and undo history; edits in either view appear in the other without saving | E | AC-SPK-017, REQ-SPK-023 |
| List rows are grouped by readiness level (`START STEPS` first; longest path, gateways counted; same-level steps can run in parallel); the columns `Opens when (all)`, `Feeds into` and `Next step opens` show chips, gates, badges and `Verified by`; start rows, gateway rows and shared rows show their content | E | AC-SPK-012, REQ-SPK-021 |
| a row dragged within one readiness group reorders the display only and never creates or changes a dependency; dragging across groups is refused; dropping a palette card on `START STEPS` adds a start step; Filter and Group by are display only; after a dependency chip edit the rows regroup and focus stays on the edited row; `Move…` moves a row by keyboard and touch | E+I | AC-SPK-013, REQ-SPK-021, REQ-SPK-023 |
| Tab/Shift+Tab reaches every control; Esc closes the overlay/dialog or cancels a drag; accessible names carry card/edge/gateway/badge text; a polite live region announces edits and validation; touch targets are at least 44 × 44 px | E | AC-SPK-017, AC-SPK-008 |
| applying a preset builds the stored-order linear chain (`AND` modes, `On_Submit` unless the preset data says otherwise, default general settings); Save as preset is refused for a plan that has a gateway node or a branch | E+I | AC-REG-006, REQ-REG-003 |
| the Steps palette offers only active modules whose `allowed_target_types` includes the selected target type; changing the target type on a draft re-filters the palette and flags a now-disallowed step so plan save is refused until it is removed; applying a preset containing a module not allowed for the target type is refused, names the module and changes nothing | E+I | AC-SPK-027, AC-SPK-028, AC-REG-008, REQ-SPK-028, REQ-REG-009 |
| applying a preset whose stored workshop flag is true to a Warehouse, Pool or Workshop SPK ignores the flag: `spks.requires_downtime` stays false, is never stored as true, never displayed and used for no downtime/SM-VEH/OFF; the same preset on a Vehicle-target SPK sets the workshop flag from the preset; preset steps are still filtered by `allowed_target_types` | I+E | AC-REG-010, REQ-REG-003, REQ-SPK-017, REQ-SPK-027 |
| removing edges/nodes down to one outgoing edge clears `branch_key`, `condition`, `is_default` and the split config and saves `AND`; an explicit `AND` switch clears conditions/defaults and the split config but keeps each `AND` branch's `branch_key` | E | REQ-SPK-022, REQ-REG-006 |
| a Stock step's module section in the detail overlay requires its source warehouse (one active Warehouse target) and stores it on the step; the plan cannot be saved or submitted while it is empty, and the source is not copied from the main-warehouse setting | E+I | REQ-STK-003, REQ-INV-015, DEC-186 |

### FLW-PLN-13 Revise the workflow graph in a change request (owner: TASK-611; controller ruling R29)
> As a Planner, once `CreateSPKRevision` adopts the DAG composer (TASK-611), I want to change the graph of an SPK only where the plan is still editable, so that recorded decisions and verified work are never disturbed.

**Owner: TASK-611 (flow moved from TASK-319 by controller ruling R29).** In R1 the DAG composer applies to `CreateSPK` only; `CreateSPKRevision` keeps the existing ordered-step composer until TASK-611 adopts the DAG composer, and TASK-611 depends directly on TASK-319. These tests run in TASK-611.

| Test | Layer | Ref |
| --- | --- | --- |
| a revision may add, remove or rewire edges, change Join/Split modes and add or remove gateways only for steps that have not started; changing a submitted step is refused | I | AC-CR-006, REQ-CR-003, REQ-CR-008 |
| a recorded junction decision is final: changing its mode or condition is refused | I | REQ-ENG-021, REQ-CR-008 |
| a condition can be changed only while its split is undecided and the plan is editable | I | AC-ENG-027, REQ-ENG-020 |
| an `AND` split takes no condition, decider or default, and an `AND` join still refuses a possibly inactive input in a revision | I | AC-ENG-013, AC-ENG-014 |
| an approved revision applies the graph change, raises the amendment number and records the plan version; a start step added while In Progress opens immediately and notifies its executor | I | AC-ENG-028, REQ-ENG-023 |
| saving an invalid revision graph is refused with the validation message at the field or branch and nothing is saved | E+I | AC-SPK-015, REQ-SPK-022 |

### FLW-PLN-14 Verify a step and decide a held XOR/OR split
> As a Planner, I want to verify steps and settle a held branch decision, so that conditional work proceeds on a recorded, final decision.

| Test | Layer | Ref |
| --- | --- | --- |
| while a required gateway is Pending or a step-node `XOR`/`OR` split is undecided, the SPK stays In Progress and completion is refused | I | AC-ENG-029, REQ-ENG-024 |
| an `XOR` split held with two true conditions, or with none true, activates no branch and shows `Needs_Decision`; the default branch is only pre-selected; the decider chooses exactly one branch and source `Manual` or `Default`, decider and time are recorded | I+E | AC-ENG-017, AC-ENG-023, AC-ENG-026, AC-ENG-027 |
| an `OR` split held with none true: the decider chooses one or more branches; two choices for `XOR` and none for `OR` are refused | I | AC-ENG-018, AC-ENG-026 |
| a user outside the configured decider role, or holding `spk.view` only, is refused; the System Admin passes the role check | I | AC-ENG-026 |
| inactive branches of an `OR`/`XOR` join are ignored, while the other active incoming branch of an `XOR` join stays required work until T11 and T13 | I | AC-ENG-021, AC-ENG-022, AC-ENG-030 |
| after the run, Flow cards/edges and List rows show the active and not-taken branches, source `Auto`/`Manual`/`Default`, the decider and time for a manual decision; each gateway shows its status, read-only | E | AC-SPK-016, REQ-SPK-022 |
| Request completion approval is enabled only when every active step is Verified or Skipped, every gateway is Done and every step-node split is decided; otherwise it is disabled with the reason | E | AC-ENG-029, REQ-ENG-024, BR-05 |
| on a held split (`Needs_Decision` or an open step-node decision) `Decide…` is offered on the read-only after-run detail in Flow/List and on `SPKDetail`/`SPKDetailVerify` only to the configured decider role holding the existing `spk.create` capability; a user outside that role or with `spk.view` only is not offered it and is refused | E+I | AC-SPK-018, REQ-SPK-022, REQ-ENG-021 |
| the decision form shows the split kind, branches with their condition results and snapshot context, the marked default pre-selected only (radio `XOR`, checkboxes `OR`), the exact arity, Confirm and Cancel; Confirm calls `decideSplit` and records `Manual` or `Default` with decider and time; Cancel changes nothing; a pre-selected default is never auto-activated | E+I | AC-SPK-018, AC-ENG-026, REQ-ENG-021 |
| Confirm on an already decided or superseded split shows the 409 message “already decided or superseded — reload” and changes nothing; a recorded decision is final | E+I | AC-SPK-019, REQ-SPK-022 |
| the decision form is keyboard and touch operable: labelled branch group (arrow keys/Space), Tab/Shift+Tab, Esc cancels and returns focus to `Decide…`, targets at least 44 × 44 px | E | AC-SPK-018, REQ-SPK-023 |

### FLW-PLN-15 Create and run an SPK for a Warehouse, Pool or Workshop target
> As a Planner, I want an SPK whose target is a warehouse, pool or workshop, with only the rules and modules that target allows, so that non-vehicle work is authorized and recorded without a fake vehicle.

| Test | Layer | Ref |
| --- | --- | --- |
| CreateSPK offers target types `Vehicle`, `Warehouse`, `Pool`, `Workshop` only; the target picker requires exactly one active target of the chosen kind (vehicle not Inactive; `spk_targets` row active) and never offers an inactive target for a new SPK | E | AC-SPK-020, AC-SPK-023, REQ-SPK-024, REQ-SPK-025 |
| a Warehouse SPK is saved with `target_type='Warehouse'`, its `target_id` and `vehicle_id` NULL; its list row, detail header and StepBanner show target type, code and name, never a plate or odometer | E+I | AC-SPK-020, REQ-SPK-024, REQ-SPK-026 |
| a request with both `vehicle_id` and `target_id`, or with neither, is refused with `TARGET_COMBINATION_INVALID` and writes nothing; the database CHECK refuses the same rows when the service is bypassed | I | AC-SPK-021, BR-18 |
| a Warehouse SPK naming a Pool or Workshop `target_id`, a Vehicle SPK with a `target_id`, or a non-vehicle SPK with a `vehicle_id` is refused with `TARGET_KIND_MISMATCH` and writes nothing; the database kind guard agrees | I | AC-SPK-022, BR-18 |
| an existing SPK naming a target that is then deactivated keeps opening with its label and keeps resolving it; a new SPK naming it is refused with `TARGET_INACTIVE`; deactivating lists every open SPK (not Completed or Cancelled) naming it | I+E | AC-SPK-023, REQ-SPK-025 |
| a Warehouse, Pool or Workshop SPK shows and asks for no odometer, workshop flag, vehicle status, part-age card, vehicle class, tyre/axle count or per-vehicle cost; completing or cancelling it changes no vehicle status, part item or tyre; a per-vehicle report excludes it | I+E | AC-SPK-026, REQ-SPK-027 |
| the Steps palette on a Pool or Warehouse target omits Mobilisasi, Driver Call, Part Replacement and Part Check; a Save draft, Submit, revision, preset apply, step submit or direct API assignment naming Part Replacement on a Pool SPK is refused with `MODULE_TARGET_NOT_ALLOWED` naming module and kind, with nothing written; Stock, Part Purchase, Mechanic Action and DocStep are accepted; a Stock step of a Pool SPK carries parts only (no tyre line) | E+I | AC-SPK-027, AC-REG-008, REQ-SPK-028, REQ-REG-009 |
| module registry rows declare non-empty `allowed_target_types` from exactly the four kinds (no `Other`); after migration Stock, Part_Purchase, Mechanic_Action and Document allow all four, Part_Replacement, Mobilisasi and Part_Check allow `{Vehicle}`; a condition builder on a non-vehicle target offers no `vehicle.*` or vehicle-history field | I+U | AC-SPK-028, AC-REG-007, AC-REG-009, REQ-REG-009 |
| a Stock step of a Warehouse SPK submits one Goods Issue carrying `target_type='Warehouse'` and the SPK's target with `vehicle_id` NULL; a Vehicle SPK's Goods Issue keeps `vehicle_id` equal to its vehicle | I | AC-SPK-025, REQ-SPK-026, BR-02 |
| a completed Warehouse SPK prints its document with the target type, code and name and no plate, vehicle class, odometer, VIN or brand/model, showing only that SPK's slice/allocation, and generates no invoice in R1 (invoicing remains Vehicle-only, ruling R36) | E | AC-SPK-025, REQ-SPK-026, REQ-SPK-027, R-76, R36 |
| existing SPKs migrate as `target_type='Vehicle'` with `vehicle_id` kept and `target_id` NULL; an old API client sending only `vehicle_id` still creates and reads a Vehicle SPK as before | I | AC-SPK-029, REQ-SPK-029 |
| a report filtered by vehicle returns only Vehicle SPKs and excludes Warehouse, Pool and Workshop SPKs under that filter; a target filter or an unfiltered report includes them | I | AC-SPK-029, REQ-SPK-029 |
| applying a preset whose stored workshop flag is true to a Warehouse, Pool or Workshop SPK ignores the flag: `spks.requires_downtime` stays false, is never stored as true, never displayed and used for no downtime/SM-VEH/OFF; the same preset on a Vehicle-target SPK sets the workshop flag; module filtering still follows `allowed_target_types` | I+E | AC-REG-010, REQ-REG-003, REQ-SPK-017, REQ-SPK-027 |
| DocStep on a Warehouse, Pool or Workshop SPK: the Planner or System Admin sets one or more required document names (or one required item) and instructions in the step config; the executor uploads one file per required item through the existing SPK attachment/file store and may add a note; Submit is refused with the message at the item while any required item has no file; an Optional DocStep may be skipped with a reason under REQ-ENG-009; the Planner or System Admin verifies the uploaded files; no vehicle_documents or document_types row, expiry, renewal, warning day, alert, SM-DOC transition or vehicle Blocked status is required or changed; a Vehicle-target DocStep keeps REQ-DOC-007 | E+I | AC-SPK-030, REQ-SPK-026, REQ-SPK-028, REQ-REG-009, REQ-ENG-009 |
| a preset containing a Document step with the `required_documents` evidence config applies normally to a matching Warehouse, Pool or Workshop SPK; a preset Document step whose stored config does not match the target kind (evidence config for a Vehicle target, or vehicle-renewal config for a Warehouse, Pool or Workshop target) is refused with `PRESET_TARGET_CONFIG_MISMATCH`, nothing applied and no step created | E+I | AC-REG-010, AC-SPK-030, REQ-REG-003, REQ-SPK-026 |

---

### FLW-PLN-16 Plan and verify a Stock Transfer
> As a Planner, I want to plan a Stock Transfer inside a Warehouse-target SPK and verify the received step, so that stock moves between warehouses only through an approved SPK and is closed by the SPK cycle, with no separate transfer approval (DEC-187, REQ-INV-022, REQ-INV-025, REQ-INV-026).

| Test | Layer | Ref |
| --- | --- | --- |
| the Steps palette offers `Stock_Transfer` only on a Warehouse-target SPK; the Stock Transfer step on WH-A takes an active Warehouse destination other than WH-A; choosing WH-A is refused `TRANSFER_SAME_WAREHOUSE`; a Pool, Workshop, Vehicle or inactive Warehouse is refused; the SPK target is the source and `step_config.destination_warehouse_id` is the destination | E+I | REQ-INV-022, REQ-REG-009, AC-INV-021 |
| the Planner selects destination, part lines with quantities and optional source lots, or tyres In Stock in WH-A at quantity 1 that are not In Transit on an `In_Transit` Stock Transfer; a quantity of 0, more than two decimals or above WH-A's on-hand for the SKU is refused at the line, a lot of another warehouse or without enough remaining quantity is refused, a tyre not In Stock in WH-A or In Transit is refused; a second line for the same tyre in one transfer is refused, while the same tyre may be claimed on a line of each of two `Sent` transfers (a Sent claim is not a lock, R50); saving moves no stock and writes no card; the Draft is edited only with the SPK draft | I+E | REQ-INV-022, AC-INV-021 |
| SPK approval (T3) freezes the source, destination, `assignment_id` and lines and sets the transfer `Sent`, and the step is Open; the Warehouse Managers assigned to WH-A receive exactly one `Stock transfer <transfer_no> is ready to dispatch` notice keyed `stock-transfer:ready:<transfer id>:<user id>`, and no other manager does — the engine's generic step-opened notice is suppressed for a Stock Transfer, so a manager assigned only to WH-B (the destination) or to another warehouse receives no Sent notice (I6); no Submit for approval exists, dispatch does not move the SPK to Pending_Verification, and the destination's full receipt is what submits the step | I+E | REQ-INV-025, REQ-INV-026, AC-INV-025, AC-INV-026 |
| a second Draft SPK save that replaces the steps (changed destination, changed lines, new assignment id) updates the same transfer (`transfer_no` and `spk_id` unchanged) and rebinds `assignment_id` to the new assignment id of the surviving Stock Transfer step in the same transaction, status still `Draft` with no card; the old assignment id is gone; removing the Stock Transfer step from the Draft SPK sets `Cancelled` with `assignment_id` NULL and writes `stock_transfer.cancel` reason `step_removed`, keeping the transfer row, number and SPK; a committed Draft always has an assignment (the deferred trigger refuses a committed Draft with NULL); from `Sent` onward a change of `assignment_id`, destination or lines is refused by the guard (R49) | I+E | AC-INV-021, REQ-INV-022 |
| the Planner or System Admin sees Verify and Return on the submitted `StockTransfer` step and on `StepVerify`, with no Approve transfer button, transfer approval row or transfer approval screen anywhere; Verify sets the step Verified and the transfer `Closed` and writes `stock_transfer.close`; Return needs a note, reopens the step as Returned with the transfer still `Received`, and the destination manager's resubmission writes no second stock card | E+I | REQ-INV-025, AC-INV-025 |
| an `On_Submit` successor opens when the receipt submits the transfer; an `After_Verified` successor opens only when the Planner verifies; `Next step opens` is ignored for a sink step as for any step | I | BR-05, REQ-ENG-022, REQ-INV-025, AC-INV-025 |
| `CompletionReview` shows the received transfer as step evidence (transfer number, source and destination warehouses, lines with quantities, dispatch and receipt stamps, verified step); Approve completion (T13) completes the SPK without any transfer-specific `spk_approvals` row; the Approvals Warehouse tab lists no transfer | E+I | REQ-INV-025, REQ-APR-009, AC-INV-025 |
| cancelling the SPK while the transfer is Draft or Sent sets it `Cancelled` with `stock_transfer.cancel` and no stock card; a transfer cancelled by SPK cancellation keeps its non-null `assignment_id`; removing the Stock Transfer step from a Draft SPK instead cancels it with `assignment_id` NULL and reason `step_removed` (R49); while In Transit the cancel is refused `TRANSFER_IN_TRANSIT` with nothing written; while Received it closes the transfer without reversing the receipt; an optional transfer step skipped while Open cancels a Sent transfer; Closed and Cancelled are final | I+E | REQ-INV-026, AC-INV-027 |

---

## 4. Mechanic (web/tablet in R1, mobile in P1)

### FLW-MEC-01 Mechanic Action, internal team
> As a Mechanic, I want to record catalog services and repair photos, so that my work is recorded and can be verified.

| Test | Layer | Ref |
| --- | --- | --- |
| a step not yet open shows StepLocked | E | SM-STEP Locked |
| Open → Start → catalog services → photo → Submit; the next step opens | E | REQ-MEC-001, AC-ENG-001 |
| Internal price is read only and equals the catalog price | I+E | AC-MEC-001 |
| a later catalog price change leaves the saved line unchanged | I | AC-MEC-003, BR-07 |
| submit records no device position and adds Rp 0 stooring | I | AC-MEC-004, AC-MEC-005 |
| submit without a repair photo is refused on the server | I | REQ-MEC-001, §8.3 |

### FLW-MEC-02 Repair at an outside workshop
| Test | Layer | Ref |
| --- | --- | --- |
| switching to External shows vendor, services, price and invoice image | E | REQ-MEC-003 |
| an External service without an invoice image does not save | I | AC-MEC-002 |

### FLW-MEC-03 Part Replacement step
> As a Mechanic, I want to replace and rotate tyres on the chassis map, so that every tyre's position is traced.

| Test | Layer | Ref |
| --- | --- | --- |
| editable while Open; the first action claims it and sets In_Progress; no Start or Pause offered | I+E | AC-ENG-010, DEC-95 |
| only tyres Issued to this SPK are selectable | I | AC-PLC-001, BR-11 |
| a seventh tyre on a six-tyre vehicle is refused | I | AC-PLC-002 |
| demount as Needs_Retread empties the position | I | AC-TYR-001 |
| Demount condition and ownership (R53): an owned tyre keeps its owning warehouse for every condition — Back to stock returns it to In_Stock there, Needs\_Retread and Worn\_Out keep it in that warehouse with that status — and no other warehouse is offered or accepted. A Part Purchase-created tyre with `tyres.warehouse_id` NULL that is demounted to ANY in-warehouse status (Needs\_Retread, Worn\_Out or Back to stock = In\_Stock) requires choosing an active Warehouse target: no choice is refused `WAREHOUSE_REQUIRED`, a non-Warehouse or inactive choice `WAREHOUSE_INVALID`/`WAREHOUSE_INACTIVE`, nothing written; with a chosen active Warehouse target WH-B the same action sets `tyres.warehouse_id` = WH-B with the chosen status (Needs\_Retread, Worn\_Out or In\_Stock) and it never ends those statuses with NULL; WH-B's Tyres tab, status cards, tyre counts and pickers then resolve it, and an owned tyre keeps its owner. A tyre In Transit on an `In_Transit` Stock Transfer cannot be selected. | I+E | AC-PUR-007, REQ-PLC-004, REQ-TYR-005, REQ-TYR-007 |
| rotate swaps two positions and both stay Mounted; spare swap works | I | AC-PLC-003, AC-PLC-009 |
| tread 2,5 mm shows Act now and drafts a tyre SPK | I | AC-PLC-004 |
| the mounted tyre shows at the same position in Vehicles › Chassis and parts | E | AC-PLC-006 |
| the map renders every launch and generated layout (image snapshot) | U | AC-PLC-007, AC-PLC-010, DEC-73 |

### FLW-MEC-04 Returned step
| Test | Layer | Ref |
| --- | --- | --- |
| the notification opens StepReturned with the note; Start again is needed before editing | E | AC-ENG-005, SM-STEP Return |
| resubmit after fixing → Submitted | E | SM-STEP |

### FLW-MEC-05 The SPK content is wrong
> As the executor of the open step, I want to raise a change request, so that wrong SPK content is fixed through approval.

| Test | Layer | Ref |
| --- | --- | --- |
| Raise change request is only in the `allowedActions` of the open step's executor | I | REQ-CR-001, §2.4 |
| submit → SPK Pending_Amendment, step paused by the system, later steps Locked | I+E | AC-CR-001, T8 |

### FLW-MEC-06 Mobile app (R1 step 7, DEC-98)
> As a Mechanic, I want my day's steps, inspections and Report Breakdowns on the phone, so that I can work at the vehicle.

| Test | Layer | Ref |
| --- | --- | --- |
| My steps shows only SPKs scheduled today and assigned to me, Urgent above High, rolled-over first within a level | I | AC-MOB-005, REQ-MOB-010 |
| a Normal report on the phone keeps a report, drafts no SPK and opens no step; an empty note is refused | I | AC-BRK-001, AC-BRK-002 |
| a Mechanic's inspection Fail raises one report and no SPK (FLW-MEC-11) | I+E | AC-BRK-008, AC-BRK-009 |
| Mechanic Action, Part Replacement, Part Check and Mobilisasi on the phone apply the web rules | I | REQ-MOB-002 |
| a phone submit gives the same stamps and photos in the SPK document | I | AC-MOB-001 |
| a Mechanic sees only the Mechanic menu | E (mobile) | REQ-MOB-001 |

### FLW-MEC-07 Start, pause and resume a step
> As the GM, I want waiting, working and paused time recorded per step, so that bottlenecks show.

| Test | Layer | Ref |
| --- | --- | --- |
| step 1 submitted 10:40, Start on step 2 at 11:25 → waited 45 min; opening at 11:00 leaves the form read only with no start | U+I | AC-ENG-007 |
| Start 11:25, Pause 12:00, Resume 13:00, Submit 14:20 → worked 1 h 55 min, paused 1 h; Submit refused while paused | U+I | AC-ENG-008 |
| at 14:40 Start from 14:22 with a reason → accepted and marked; 3 h back or before the step opened → refused | I | AC-ENG-009 |
| Part Replacement is left out of the step time report | I | AC-ENG-010 |
| a change request pauses the step and resumes it when decided | I | SM-STEP, REQ-CR-002 |
| the SPK document Execution time marks the longest phase; the invoice shows no step time | I | AC-SPKD-008 |

### FLW-MEC-08 Do a Part Check step
> As a Mechanic, I want to report each checked part with its condition, decision and photos, so that the Planner can plan the repair.

| Test | Layer | Ref |
| --- | --- | --- |
| Open → Start → condition, decision and photo per part → service → Submit | E | REQ-CHK-002 |
| a Repair part without a photo blocks Submit and names the part | I | AC-CHK-001 |
| SVC-095 at Rp 175.000 → one service line on the invoice, no stooring; no service line → refused | I | AC-CHK-004 |
| Unsafe to drive notifies and warns but does not block the vehicle | I | REQ-CHK-005 |

### FLW-MEC-09 Mobilisasi to a broken-down vehicle
> As a Mechanic, I want a route to the driver and a step that finishes itself on arrival, so that stooring is recorded without manual input.

| Test | Layer | Ref |
| --- | --- | --- |
| Mobilisasi is in the module palette and adds a Mechanic step with no engine change | I | AC-MBL-001 |
| arrival submits the step; Finish stooring before arrival also submits | I | AC-MBL-002 |
| the trail is recorded only while In_Progress and stops at submit; only Planner and System Admin see it; every view is access-logged | I | AC-MBL-003, RSK-09 |
| Bekasi Rp 250.000 is added once per SPK per area per day; workshop Rp 0 | U+I | AC-MBL-004 |

### FLW-MEC-12 Work through a DAG with gateways
> As an executor, I want to see which of my steps is open and what my submit unlocks, so that parallel and conditional work never waits on a branch that was not taken.

| Test | Layer | Ref |
| --- | --- | --- |
| on approval every start step `1a`, `1b`, … opens and its executor is notified; the other steps and gateways stay Locked | I | AC-ENG-028, REQ-ENG-023 |
| with `On_Submit` the successor may open while verification runs; with `After_Verified` it stays Locked and is not notified until the step is Verified or Skipped | I+E | AC-ENG-024, REQ-ENG-022 |
| an `AND` split opens all outgoing branches; an `XOR`/`OR` split opens only the selected branches and marks the rest not taken, never required work | I | AC-ENG-014, AC-ENG-015, AC-ENG-016, AC-ENG-030 |
| a Return does not re-lock successors that already opened, and the recorded split decision is not re-evaluated | I | AC-ENG-025, REQ-ENG-022 |
| a Skipped optional step satisfies either unlock mode and any join | I | REQ-ENG-022, REQ-ENG-024 |
| an `OR`/`XOR` join ignores an inactive branch; an `XOR` join proceeds on the first satisfied active branch while another active incoming branch stays required work for T11 and T13 | I | AC-ENG-021, AC-ENG-022 |
| a held split keeps the SPK's existing status, shows `Needs_Decision` and opens nothing until the configured decider chooses | I+E | AC-ENG-017, AC-ENG-018, REQ-ENG-024 |
| the timeline and each gateway's diamond/row show the gateway's status and the selected branch(es) — a reached split gateway is `Done` or `Needs_Decision`, never `Pending`, and a join gateway waiting for another active incoming branch shows `Pending`; the timeline/audit show each gateway/split event with actor, time (WIB), source and branch outcome; the SPK document's Workflow decisions section after the steps and the audit include the junction decisions, and an inactive branch is never shown as required work | I | AC-ENG-027, REQ-ENG-024, REQ-ENG-021 |

---

## 5. Warehouse Manager (web)

### FLW-WHM-01 Issue parts and tyres for an SPK
> As the Warehouse Manager, I want to issue the parts and tyres the SPK lists, so that stock and SPK cost always match.

| Test | Layer | Ref |
| --- | --- | --- |
| Start shows the step's source warehouse from `step_config.source_warehouse_id`; `In stock` per line and the tyre picker are that warehouse's only, and the tyre picker excludes every tyre In Transit on an `In_Transit` Stock Transfer (I2); a Warehouse Manager not assigned to it gets no Execute action and the submit is refused with `WAREHOUSE_NOT_ASSIGNED`, the System Admin may execute | E+I | AC-INV-018, REQ-STK-003, REQ-INV-015 |
| Start → quantity per line → In Stock tyre by code/serial of the source warehouse that is not In Transit on an `In_Transit` Stock Transfer → Submit; that warehouse's stock down at its moving average cost, tyre Issued, cost on the SPK | E | REQ-STK-001 to 006, AC-INV-011 |
| issuing from WH-A writes `goods_issues.warehouse_id` = WH-A and the Goods Issue still carries the SPK's target (`target_type`, `target_id`, `vehicle_id` exactly as REQ-SPK-026 requires); only WH-A's `warehouse_parts` row and stock card rows change; WH-B is unchanged | I | AC-INV-007, AC-INV-011, REQ-STK-003, REQ-SPK-026 |
| a part not on the SPK list is not selectable | I | AC-STK-003, BR-02 |
| 8 needed, WH-A (the source) holds 5 and WH-B holds 10 → submit refused (short 3), WH-A stays 5, WH-B stays 10, no Goods Issue and no stock card written | I+E | AC-INV-008, AC-STK-001, REQ-STK-004 |
| issue 5 L from the source warehouse and confirm a 3 L shortfall → one GI of 5 L from that warehouse, the other warehouse unchanged, a Part Purchase step after it with the 3 L hint | I+E | AC-STK-006, REQ-PUR-008 |
| TY-2611030110 In Stock in the source warehouse and not In Transit is chosen → Issued with `issued_spk_id` = this SPK and keeps `warehouse_id`; a tyre In Stock in another warehouse or In Transit on an `In_Transit` Stock Transfer is not offered or accepted | I+E | AC-STK-004, AC-INV-012, REQ-STK-006 |
| issue, stock card and SPK line commit or roll back together; a retry is idempotent | I | NFR-01, TX-* |
| two concurrent issues of the last 5 pcs of one SKU from WH-A leave WH-A at 0, never below 0, and WH-B unchanged; a lock on one warehouse's `warehouse_parts` row does not block a document of another warehouse | I | AC-INV-008, §5.46, BR-06 |
| a goods issue for another vehicle is refused | I | BR-02 trigger |

### FLW-WHM-02 Reverse an issue after submit
| Test | Layer | Ref |
| --- | --- | --- |
| reversal with lines, quantities and reason → stock unchanged until verified → then returned to the source warehouse of the original issue (`goods_issues.warehouse_id`) at the issue's unit cost, that warehouse's stock card written; WH-B unchanged; an Issued tyre returns to In Stock in that warehouse | I+E | AC-STK-005, REQ-STK-008, REQ-INV-018 |
| a Warehouse Manager not assigned to the original source warehouse cannot submit the reversal (`WAREHOUSE_NOT_ASSIGNED`); the System Admin may | I | AC-INV-018, REQ-INV-015 |

### FLW-WHM-03 Goods Receipt, no approval
| Test | Layer | Ref |
| --- | --- | --- |
| GoodsReceiptForm requires a warehouse (active, assigned to the actor): missing → `WAREHOUSE_REQUIRED`, inactive → `WAREHOUSE_INACTIVE`, unassigned → `WAREHOUSE_NOT_ASSIGNED`, nothing written; the main warehouse is only pre-selected when the actor is assigned to it | I+E | AC-INV-018, AC-INV-020, REQ-INV-004, REQ-INV-015 |
| posting into WH-A updates WH-A's stock and moving average at once (10 @ 80.000 + 10 @ 100.000 → 20 @ 90.000) and writes WH-A's stock card rows; WH-B's stock and average are unchanged; a changed rack becomes WH-A's rack | U+I+E | AC-INV-001, AC-INV-007, AC-INV-011, REQ-INV-016 |
| editing a posted receipt is refused and GR correction offered | I+E | AC-INV-002 |
| a GR correction posts directly, links to the original, and changes only the receipt's warehouse's stock, average cost and card | I | REQ-INV-005, REQ-INV-018, SM-GR |
| a GR correction of a WH-A receipt is refused for a quantity change while a WH-A opname or WH-A opening balance naming the part is undecided or later than the receipt, naming the document; a WH-B opname or opening balance does not block it; a price correction still posts | I | REQ-INV-005, AC-INV-011 |
| a GR correction that brings WH-A/SKU below WH-A's reorder point raises one Low Stock alert to the Warehouse Managers assigned to WH-A: the bell shows `Low stock: <part name>`, the body names WH-A, the SKU, the quantity and WH-A's reorder point, the click opens the part page with WH-A selected; WH-B is not evaluated | E+I | REQ-INV-009, REQ-INV-019, AC-INV-013, AC-INV-014, DEC-181, DEC-182 |
| the GR form offers no tyre | E | AC-TYR-007, DEC-12 |

### FLW-WHM-04 Parts master and stock card
| Test | Layer | Ref |
| --- | --- | --- |
| Inventory, PartDetail and PartEdit show one selected warehouse at a time; the warehouse selector lists the active warehouses assigned to the Warehouse Manager (all active ones for the System Admin) and starts on the main warehouse when it is listed; it is remembered per user | E | REQ-INV-015, REQ-INV-020, NAV-7 |
| Inventory stock table, summary cards and PartDetail show the selected warehouse's quantity, average cost, reorder point, rack and status from its `warehouse_parts` row; no screen shows a summed on-hand or averaged cost; a missing row reads as 0 on hand and average cost 0 | E+I | AC-INV-007, AC-INV-016, REQ-INV-016 |
| PartEdit edits the reorder point and rack of the chosen warehouse only; a raise that leaves that warehouse/SKU low raises one notice for that warehouse's assigned managers with key `low-stock:reorder:<warehouse id>:<sku>:<audit id>`; other warehouses are not evaluated | I+U | AC-INV-013, AC-INV-014, REQ-INV-002, REQ-INV-019 |
| activating an inactive part sends one notice for each warehouse in which it is low, keyed per warehouse and SKU, only to that warehouse's assigned managers; a new part at 0 sends none | I | AC-INV-014, REQ-INV-019, DEC-181 |
| deactivating a part with quantity 3 in any warehouse (WH-A 0, WH-B 3) is refused and the message names WH-B; 0 in every warehouse with no other blocker is allowed | I+E | AC-INV-005, AC-INV-015, REQ-INV-003, REQ-INV-020 |
| a part at 0 in every warehouse is still refused deactivation while a stock opname naming it is not approved, a Draft Goods Receipt, an open SPK list or a waiting return exists, or a dispatched Stock Transfer line of it is in transit | I | AC-INV-015, REQ-INV-020 |
| the stock card and its export for WH-A contain only WH-A's movements with WH-A's running balance, average cost and opening/closing balance; WH-B movements are absent | I+E | AC-INV-010, REQ-INV-007, REQ-INV-008, REQ-INV-017 |
| stock card export produces xlsx and CSV | I+E | REQ-INV-008, DEC-74, DEC-180 |

### FLW-WHM-05 Stock opname (standalone route)
| Test | Layer | Ref |
| --- | --- | --- |
| a stock opname names one active warehouse (required, assigned to the counter); its rows show that warehouse's system quantity only; a Warehouse Manager not assigned to that warehouse is refused with `WAREHOUSE_NOT_ASSIGNED` and nothing is written | I+E | REQ-INV-010, REQ-INV-015, AC-INV-018 |
| approving a WH-B opname adds its variance to WH-B's `warehouse_parts` rows and writes WH-B's cards only; WH-A's stock and cards are unchanged; the lots of WH-B follow oldest-first and a surplus lot belongs to WH-B | I | AC-INV-011, REQ-INV-011, REQ-PTR-001 |
| a variance row without a reason code blocks submit with an error under the sheet | I+E | AC-INV-003 |
| the counter cannot approve while Live, the System Admin included; in Setup mode it can, Self-approved | I | AC-INV-004, BR-03, DEC-133 |
| reject → Draft marked Returned with the reason → fix → submit again | E | SM-SA |
| the standalone route is unchanged and separate from the SPK route: its Warehouse-tab approval posts its variance once and no SPK completion ever posts a standalone row; an SPK-route opname never appears in the Warehouse tab, its badge or the dashboard count and is refused on the standalone decision endpoint (coexistence label on the screen) | I+E | REQ-INV-030, AC-INV-038 |

### FLW-WHM-06 Receive tyres
| Test | Layer | Ref |
| --- | --- | --- |
| New / Supplier needs an invoice; the receipt requires a warehouse (active, assigned) and names it in `tyre_receipts.warehouse_id`; each tyre becomes In_Stock in that warehouse with a generated TY code and `tyres.warehouse_id` = that warehouse | I+E | REQ-TYR-006, AC-INV-012, NFR-15 |
| source Existing is accepted, placed In_Stock in the warehouse chosen on the receipt | I | REQ-TYR-006 |
| tyres received into WH-B are In_Stock in WH-B and SHALL NOT be offered by a Stock step whose source warehouse is WH-A; a WH-A user not assigned to WH-B cannot receive into WH-B (`WAREHOUSE_NOT_ASSIGNED`) | I+E | AC-INV-012, AC-INV-018, REQ-STK-006 |

### FLW-WHM-07 Retread
| Test | Layer | Ref |
| --- | --- | --- |
| dispatch of WH-B tyres confirmed (`retread_orders.warehouse_id` = WH-B) → tyres On_Retread, keep `warehouse_id` WH-B and are not selectable in a Stock step; a tyre In Transit on an `In_Transit` Stock Transfer is not offered | I | AC-TYR-002, REQ-TYR-008 |
| Accepted → In_Stock in WH-B (the return's `tyre_receipts.warehouse_id` is WH-B), retread count +1 | I | AC-TYR-003 |
| Rejected without a reason is refused | I | AC-TYR-004 |
| one tyre Not returned yet → dispatch Partial | I | AC-TYR-005 |
| WH-A's tyres In_Stock and its counts are unchanged by a WH-B retread dispatch and return | I | AC-INV-012, REQ-INV-018 |

### FLW-WHM-08 Tyre condition and list
| Test | Layer | Ref |
| --- | --- | --- |
| the Tyres tab lists and counts only the selected warehouse's tyres; its eight status cards and open-dispatch strip are that warehouse's and the cards exclude every tyre In Transit on an `In_Transit` Stock Transfer; the list shows such a tyre as In Transit and shows no tyre with `warehouse_id` NULL; once a Part Purchase-created tyre is demounted to Needs\_Retread, Worn\_Out or Back to stock with a chosen active Warehouse target, that warehouse's list, cards, tyre counts and pickers resolve it by `warehouse_id` and status (R53); the warehouse column is offered in the column chooser | E | AC-INV-012, REQ-TYR-004, REQ-TYR-005 |
| Worn out and Scrap follow SM-TYRE; Scrap is final and needs a reason; the tyre's owning warehouse stays recorded | U+I | SM-TYRE, REQ-TYR-010 |

### FLW-WHM-09 Tyre count
| Test | Layer | Ref |
| --- | --- | --- |
| a WH-B count names WH-B in `tyre_counts.warehouse_id` and lists only tyres whose owning warehouse is WH-B and that are not In Transit on an `In_Transit` Stock Transfer; an approved count with one Missing tyre sets it Lost and out of In Stock in WH-B only; WH-A's tyres, any In-Transit tyre and the count are unchanged | I | AC-TYR-006, AC-INV-012, REQ-TYR-011, REQ-TYR-012 |
| the counter cannot approve | I | REQ-TYR-012, BR-03 |
| a WH-A Warehouse Manager not assigned to WH-B cannot count WH-B (`WAREHOUSE_NOT_ASSIGNED`) | I | AC-INV-018, REQ-INV-015 |

### FLW-WHM-10 Receive parts of a cancelled SPK
| Test | Layer | Ref |
| --- | --- | --- |
| GR type From cancelled SPK is prefilled from the Part Purchase items; each line maps to a SKU or is not kept | I+E | REQ-SPK-008 |

---

### FLW-WHM-11 Dispatch and receive a Stock Transfer
> As a source Warehouse Manager I dispatch an approved transfer and as the destination Warehouse Manager I receive every line in full, so that stock leaves the source into In Transit and enters the destination at the carried source cost, each side only by a manager assigned to that warehouse (DEC-187, REQ-INV-022 to REQ-INV-026).

| Test | Layer | Ref |
| --- | --- | --- |
| Inventory → Stock transfers lists only transfers whose source or destination is a warehouse assigned to the signed-in Warehouse Manager; the System Admin lists all; columns include transfer no, SPK, both warehouses, lines, status, In Transit and dispatch/receipt stamps; a row opens the Stock Transfer step; a Planner reaches the transfer through the SPK step | E | REQ-INV-022, REQ-INV-023 |
| the source Warehouse Manager opens `StockTransfer` on a `Sent` transfer: source (WH-A, the SPK target) and destination are read-only, the lines are frozen, and only `Dispatch transfer` is offered (no edit, delete or Submit for approval); a manager assigned only to WH-B sees no Dispatch and is refused `WAREHOUSE_NOT_ASSIGNED` (403) with nothing written; a System Admin may dispatch | E+I | REQ-INV-023, AC-INV-022 |
| `Dispatch transfer` on WH-A 10 pcs at Rp 80.000 sending 4 pcs to WH-B writes one `Transfer_Out` card at Rp 80.000 with balance 6 and WH-A's moving average unchanged; WH-B still holds its own quantity and average with no `Transfer_In` card; the 4 pcs are only In Transit and are in neither warehouse's `stock_qty`; the transfer is `In Transit` with dispatched by/at, the step In Progress and the SPK In Progress | E+I | REQ-INV-023, REQ-INV-024, AC-INV-009, AC-INV-023 |
| a dispatch whose line exceeds WH-A's on-hand is refused `TRANSFER_STOCK_SHORT` naming WH-A and the available quantity, with no card, no stock change and the transfer still `Sent`; repeating a dispatch with the same Idempotency-Key returns the stored answer and writes no second card, audit or notification; a second dispatch with another key is refused 409 | I | REQ-INV-026, AC-INV-026 |
| the destination Warehouse Manager (assigned to WH-B) or the System Admin opens the In Transit tracker: dispatched by/at, per line dispatched quantity, received 0 and derived In Transit quantity and the total; only they see the receive panel and `Receive transfer`; a manager assigned only to WH-A sees no Receive and is refused `WAREHOUSE_NOT_ASSIGNED`; a manager assigned to both, and the System Admin, may dispatch and receive | E+I | REQ-INV-023, AC-INV-022 |
| the receive panel shows every line's received quantity equal to its dispatched quantity and not editable; a request that omits a line or sends any other quantity is refused `TRANSFER_PARTIAL_RECEIPT` with no card, lot, tyre change or status change; a receipt before dispatch is refused `TRANSFER_NOT_IN_TRANSIT`; there is no Cancel transfer, recall or Submit for approval on the screen | E+I | REQ-INV-023, REQ-INV-026, AC-INV-026 |
| `Receive transfer` on 4 pcs into WH-B holding 10 pcs at Rp 100.000 writes one `Transfer_In` card at the carried Rp 80.000 with balance 14 and average Rp 94.285,7143; WH-A stays at 6 pcs and Rp 80.000; In Transit becomes 0; the status is `Received` with received by/at and the step is Submitted as the receiver; an empty destination takes the carried source cost as its average | E+I | REQ-INV-024, AC-INV-023 |
| a lot-tracked line reduces the named source lot at dispatch and creates one destination lot per `stock_transfer_item_lots` row at receipt with the carried cost, the source lot's vendor and received date; the destination's lots add up to its `warehouse_parts.stock_qty`. Tyre lines are delivered by phase-5 TASK-507: a tyre line records `Transferred_Out` at dispatch and `Transferred_In` at receipt, counts as In Stock in no warehouse, in no status card, tyre count or picker while In Transit, and after receipt carries `tyres.warehouse_id` = destination and is In Stock there only; its `source_cost` is `tyres.purchase_cost` (NULL allowed when no cost was recorded) and it writes no stock card; the same tyre named on two `Sent` transfers of two SPKs is accepted at save, the first dispatch wins and moves it In Transit, the other dispatch is refused `TRANSFER_TYRE_INVALID` with nothing written and stays `Sent` and cancellable with no stock change; a second line for the same tyre in one transfer is refused (R50) | I | REQ-INV-024, REQ-PTR-001, AC-INV-024 |
| while Live with WH-A reorder point 5, a dispatch leaving WH-A at 6 raises no notice; a later dispatch leaving it at 3 raises one Low Stock notice for WH-A with key `low-stock:card:<WH-A id>:<SKU-1029>:<Transfer_Out card id>` to WH-A's managers only; the WH-B receipt raises no low-stock notice | I | REQ-INV-024, REQ-INV-009, AC-INV-024 |
| when the transfer becomes `Sent`, exactly one `Stock transfer <transfer_no> is ready to dispatch` notice goes to each active Warehouse Manager assigned to WH-A with dedupe key `stock-transfer:ready:<transfer id>:<user id>`; the engine's generic step-opened notice is suppressed, so a manager assigned only to WH-B or another warehouse receives NO Sent notice (I6); at dispatch the destination warehouse's Warehouse Managers receive `Stock transfer <transfer_no> is on the way` keyed `stock-transfer:on-the-way:<transfer id>:<user id>`; the receipt submits the step and the verifier receives the engine's submitted-step notice; a retry or resubmission sends no second transfer notice; dispatch and receipt each write one audit row (`stock_transfer.dispatch`, `stock_transfer.receive`) naming actor, warehouse, transfer number, lines and card ids | I | REQ-INV-026, AC-INV-026 |
| a Warehouse target named by a Draft, Sent, In Transit or Received transfer refuses deactivation `WAREHOUSE_DEACTIVATE_BLOCKED`; after the transfer is Closed or Cancelled it no longer blocks deactivation | I+E | REQ-INV-015, REQ-INV-026, AC-INV-027 |

---

## 6. Supervisor and GM (web; mobile in P1)

### FLW-APR-01 Approve SPK creation
> As an Approver, I want to review and approve or reject an SPK, so that only authorized work runs.

| Test | Layer | Ref |
| --- | --- | --- |
| Approvals › Surat Perintah Kerja › Creation → ApprovalReview → Approve: stamp, Active, its start step Open | E | T3, AC-SPK-002 |
| the creator's approval is refused; a Supervisor's is accepted | I | AC-SPK-001, BR-03 |
| an SPK created by the viewer is not in their list, unless System Admin | I | AC-APR-003 |
| the System Admin approving its own SPK in Setup mode → Self-approved stamp and audit flag; refused while Live | I | AC-SPK-006, DEC-133 |
| reject without a reason is refused; with one → Rejected, creator notified | I | AC-APR-004, T4 |
| once a Supervisor approves, the item leaves the GM's list | I | AC-APR-002, BR-04 |
| a Mechanic, and a Planner while the switch is off, do not see Approvals; the System Admin does | I+E | AC-APR-001 |
| approve is idempotent on retry | I | NFR-01 |

### FLW-APR-02 Approve an amendment
| Test | Layer | Ref |
| --- | --- | --- |
| approve → amendment number +1, old list kept in history, step resumes | I | AC-CR-003, T9 |
| reject → original content stays, step resumes | I | AC-CR-002, T10 |

### FLW-APR-03 Approve completion
| Test | Layer | Ref |
| --- | --- | --- |
| approve → Completed, vehicle status recalculated, part items reset, unmounted Issued tyres released | I | T13, AC-PUR-004 |
| releasing a still-Issued Part Purchase-created tyre whose `tyres.warehouse_id` is NULL on completion: without a chosen active Warehouse target Approve completion is refused `WAREHOUSE_REQUIRED` (a non-Warehouse or inactive choice `WAREHOUSE_INVALID`/`WAREHOUSE_INACTIVE`), nothing written and the tyre stays Issued; with WH-B chosen the same transaction sets it In_Stock (event Released), `warehouse_id` = WH-B, and WH-B's Tyres tab, status cards, tyre counts and pickers resolve it; an owned still-Issued tyre returns to its owning warehouse with no chooser and never another warehouse (R53) | I+E | AC-PUR-008, REQ-TYR-007, TX-13 |
| reject with a reason → stays Pending_Verification, Planner notified | I | T14 |
| an SPK with a verified `Stock_Opname` step shows the `Stock Opname — <sa_number>` card (counted/uncounted summary; every counted line's system, physical, variance, reason code and note; uncounted rows not adjusted; the posting sentence); `Approve completion` sets the opname `Approved` (`approved_by`, `approved_at`), posts each counted non-zero variance once to the SPK's target warehouse as an `SA` card and raises the per-warehouse Low Stock alert on a negative adjustment; the counter cannot approve while Live (System Admin included) — in Setup the counter approves marked Self-approved; `Reject` leaves the opname `Pending_SPK_Completion` and posts nothing; a cancelled SPK posts nothing | I+E | REQ-INV-029, AC-INV-033, AC-INV-034, AC-INV-035, AC-INV-036, AC-APR-006 |
| a Completed SPK refuses every write | I | BR-16 |

### FLW-APR-04 Approve warehouse documents
| Test | Layer | Ref |
| --- | --- | --- |
| the Warehouse tab lists standalone stock opname sheets and tyre counts, each row naming its warehouse (code and name); the preview and review show that warehouse; Goods Receipts never appear | E+I | REQ-APR-003, REQ-APR-004, REQ-INV-011 |
| an approved stock opname adjusts the stock of the warehouse it names and no other; an approved tyre count sets Lost only for tyres of the warehouse it names | I | SM-SA, SM-TC, AC-TYR-006, AC-INV-011, REQ-TYR-012 |
| reject → Draft marked Returned | I | SM-SA |
| an Approver decides a warehouse's sheet without a `warehouse_users` row for it; the data scope binds Warehouse Manager actions and views, not the Approver inbox | I | REQ-INV-015 |
| the Warehouse tab, its badge and the dashboard count list only standalone stock opname sheets and tyre counts; an SPK-route opname (`approval_route = 'SPK'`) never appears there and the standalone decision refuses it `STOCK_OPNAME_NOT_STANDALONE` | I+E | REQ-INV-030, REQ-APR-003, AC-INV-038 |

### FLW-APR-05 Cancel an SPK
| Test | Layer | Ref |
| --- | --- | --- |
| cancel needs a reason; reverses the posted issue, sets the Issued tyre In_Stock, then the SPK Cancelled, in that order | I | AC-SPK-004, T15 |
| cancelling with a still-Issued Part Purchase-created tyre whose `tyres.warehouse_id` is NULL: the cancel request without a chosen active Warehouse target is refused `WAREHOUSE_REQUIRED` (a non-Warehouse or inactive choice `WAREHOUSE_INVALID`/`WAREHOUSE_INACTIVE`), nothing written and the tyre still Issued; with WH-B chosen the same transaction sets it In_Stock (event Released), `warehouse_id` = WH-B, and WH-B's Tyres tab, counts and pickers resolve it; an owned still-Issued tyre returns to its owning warehouse with no chooser (R53) | I+E | AC-PUR-008, REQ-TYR-007, TX-14 |
| the cancelled SPK's schedule card leaves the open lists | I | T15 effect |
| the cancelled number is never reused | U | NFR-15 |

### FLW-APR-06 Look back and follow up
| Test | Layer | Ref |
| --- | --- | --- |
| ApprovalsHistory lists past decisions with reasons and stamps | E | REQ-APR-007 |
| the schedule is view only for Supervisor and GM | I | REQ-SCH-005 |
| Reports (P1): deferred | — | REQ-RPT-* |

### FLW-APR-07 Mobile app (P1): deferred.

### FLW-APR-08 Early failure on a review
| Test | Layer | Ref |
| --- | --- | --- |
| battery 200 of 730 days → 27 % life used and the Early failure flag | U+I | AC-APR-005 |
| brake pads at 45 % with tolerance 80 % → flag, notify Planner, Supervisor and GM; the SPK is still approvable | I | AC-BSL-005 |
| one life-used function (km or days; days only for Towed) serves tyres, part items and PM | U | §8.3, AC-PLC-008 |

### FLW-APR-09 Follow an SPK that overruns its planned day
> As a Supervisor, I want a unit that overruns its plan marked OFF and its cost billed, so that delays are visible and charged.

| Test | Layer | Ref |
| --- | --- | --- |
| status precedence Inactive > OFF > Blocked > Repair > Active | U | SM-VEH |
| a scheduled SPK in Repair that misses its day makes the vehicle OFF until Completed or Cancelled | I | DEC-92 |
| `off_days` rises once per WIB day even when the job runs twice | I | DEC-92, NFR-12 |
| creator, open-step executor, Planners, FCs and GM get one late alert on each overrun morning | I | AC-SCH-005 |
| the invoice has an `Off_Unit` line = off_days × rate, without markup | U+I | REQ-BIL-003 |
| OFF does not block SPK creation or amendment | I | REQ-SPK-013 |

---

## 7. System Admin (web and the mobile field menu)

### FLW-SA-01 Add a vehicle with its first data
| Test | Layer | Ref |
| --- | --- | --- |
| AddVehicle → Save and add parts → PartsBaseline → Save; vehicle Active | E | REQ-VEH-002, REQ-BSL-001 |
| saved without insurance → insurance Missing, vehicle Blocked | I | AC-DOC-004 |
| a document with a past expiry shows Expired | I | AC-DOC-005 |
| baseline tyres show on the Part Replacement map and the Vehicles map | I+E | AC-BSL-002 |
| a trailer (Towed) has no odometer field | E | AC-PLC-008 |

### FLW-SA-02 Documents
| Test | Layer | Ref |
| --- | --- | --- |
| KIR 30 days from expiry → Warning and exactly one Draft Document SPK | I | AC-DOC-001 |
| on the expiry date → Expired and refused for trips | I | AC-DOC-002, BR-08 |
| renewal Document step verified → Valid, assignable to trips again | I+E | AC-DOC-003 |
| Correct entry after a renewal SPK exists is refused | I | AC-DOC-006 |

### FLW-SA-03 Keep a vehicle up to date
| Test | Layer | Ref |
| --- | --- | --- |
| a class change with a mounted tyre is refused | I | AC-VEH-003 |
| 48.000 km after 48.210 km is refused; a jump above 1.500 km/day warns | U+I | AC-VEH-001, BR-09 |
| voiding 418.200 km returns the odometer to the last valid reading, logged | I | AC-VEH-002 |
| Correct baseline on a part reset by a completed SPK is refused | I | AC-BSL-004 |
| deactivation is refused while an SPK is open | I | REQ-VEH-004 |
| oil filter at 10.100 km with a 10.000 km life → next due 20.100 km; no baseline → no alert | U | AC-BSL-001, AC-BSL-003 |

### FLW-SA-04 Enter driver data in release 1
| Test | Layer | Ref |
| --- | --- | --- |
| an inspection Fail without a photo is refused | I | AC-PM-002 |
| an inspection Fail raises a Report Breakdown and drafts no SPK | I | REQ-PM-004, REQ-BRK-009 |
| an Urgent report for a driver drafts an SPK with one Mobilisasi step and shows the pop-up; a Normal report does neither | I | REQ-BRK-003, REQ-BRK-004 |

### FLW-SA-05 Master data
| Test | Layer | Ref |
| --- | --- | --- |
| each master data save writes its own audit record | I | NFR-02 |
| Towed layout of 3 axles × 2 per side + 1 spare → 13 positions with a kingpin | U | AC-PLC-007 |
| a new class (8x4, 0 spares) → 12 positions, drawn everywhere without code change | U+E | AC-PLC-010 |

### FLW-SA-06 Oversight
| Test | Layer | Ref |
| --- | --- | --- |
| AuditLog flags self-approvals and self-verifications | I | NFR-02, BR-03 |
| the System Admin never sees or opens Users and roles | I+E | AC-IAM-003, RL-4 |

### FLW-SA-07 Field work on the phone (R1 step 7)
| Test | Layer | Ref |
| --- | --- | --- |
| SAMobileHome lists reports, purchases and open steps | E (mobile) | REQ-MOB-008 |
| a Mobilisasi step on the phone follows FLW-MEC-09; a Mechanic Action step has no stooring area | I | AC-MBL-002, AC-MEC-005 |
| a phone submit gives the same stamps and photos in the SPK document | I | AC-MOB-001 |

### FLW-SA-08 Set up and go live
| Test | Layer | Ref |
| --- | --- | --- |
| in Setup mode only the System Admin and Access Managers sign in; a Planner gets "The system is being set up" | I+E | AC-IAM-006, DEC-56 |
| an opening balance names one warehouse; 420 L @ Rp 76.500 for WH-A → one OB row for WH-A, no approval, WH-A 420 L at that cost, WH-B unchanged; refused after Go live | I | AC-INV-006, AC-INV-011, REQ-INV-013 |
| a bulk import with 2 invalid rows imports nothing and lists them; fixed → 100 created; refused when Live | I | AC-IAM-007 |
| a reason and GO LIVE switch to Live; a reason and BACK TO SETUP switch back and end the other roles' sessions; each switch is audited | I+E | REQ-IAM-010, DEC-132 |
| Go live raises one Low Stock notice per low active warehouse/SKU to the Warehouse Managers assigned to that warehouse, keyed `low-stock:go-live:<audit id>:<warehouse id>:<sku>`; a SKU low in two warehouses gives two notices; a warehouse with no assigned Warehouse Manager gets none; a back to Setup and second Go live raises them again | I | AC-INV-014, REQ-INV-009, REQ-INV-019 |

### FLW-SA-09 Maintain vendors
| Test | Layer | Ref |
| --- | --- | --- |
| a vendor is created, edited, deactivated and activated again, with one audit record each; only active vendors are offered for picking, by kind | I+E | REQ-INV-014, DEC-134 |
| a saved vendor is pickable in GR, Part Purchase, external services and retread dispatch (tested by the task that builds each screen) | I | REQ-INV-014 |

### FLW-SA-10 Set a vehicle's driver
| Test | Layer | Ref |
| --- | --- | --- |
| setting Joko on B 1234 ABC clears D 4410 KL; both notified; the app shows only B 1234 ABC | I | AC-VEH-004 |

### FLW-SA-11 Maintain the target master (Warehouse, Pool, Workshop)
> As a Planner or the System Admin, I want to maintain the warehouse, pool and workshop targets in one master, so that SPKs pick real active targets and past SPKs keep resolving them.

| Test | Layer | Ref |
| --- | --- | --- |
| a holder of `targets.manage` (Planner, System Admin by default) creates a Warehouse, Pool and Workshop target with Code, Name, Address, Geopoint, optional PIC and Active; each create writes one audit record with before and after | E+I | AC-SPK-024, REQ-SPK-025, NFR-02 |
| Code and Name are required; a duplicate Code is refused with 409 `TARGET_CODE_TAKEN`; a Workshop without Address and valid Geopoint is refused; lat and lng are both set or both empty; a Vendor link is accepted only for a Workshop and is optional; editing writes before and after | I+E | AC-SPK-024, REQ-SPK-025 |
| the target kind form offers Warehouse, Pool, Workshop only — never Vehicle, which stays in Vehicles under `vehicle.manage` | E | AC-SPK-024, REQ-SPK-025 |
| deactivating a target shows every open SPK (Draft, Pending_Approval, Rejected, Active, In_Progress, Pending_Verification, Pending_Amendment) naming it by number and omits Completed and Cancelled ones; on confirm the target is Inactive, still shown and resolved by those SPKs, not offered for new SPKs, with one audit record; Activate returns it | E+I | AC-SPK-023, REQ-SPK-025 |
| only `targets.manage` writes (Planner, System Admin); every role that can view or create an SPK has `targets.read` (Planner, Mechanic, Warehouse Manager, Supervisor, GM, System Admin, Field Coordinator) and sees the master read-only and gets picker options (a target label carried by an SPK is read with `spk.view`); Access Manager, Driver and Accounting have neither and are refused | I | AC-SPK-024, REQ-SPK-025, DEC-93 |
| the Warehouse row whose id is `app_settings.inventory_main_warehouse_id` shows the `Main warehouse` badge; only the System Admin sees `Set as main warehouse` on another active Warehouse row (the Planner holding only `targets.manage` and every other role do not), and setting it writes one audit record without moving stock; a missing warehouseId write is refused | E+I | AC-INV-017, AC-INV-018, REQ-INV-015 |
| only the System Admin sees and saves the `Warehouse Managers` checklist of a Warehouse row; it accepts only active Warehouse Manager accounts and active Warehouse targets, adds or removes `warehouse_users` rows and writes one audit record per change; a Warehouse Manager sees and acts only on assigned warehouses; the System Admin acts on all; assigning both warehouses lets one person act on both; removing an assignment removes access | E+I | AC-INV-018, REQ-INV-015, DEC-93 |
| a Warehouse target that is the main warehouse, holds any non-zero stock, is named by a Stock Transfer not Closed or Cancelled, or is named by a Draft Goods Receipt or an undecided stock opname or tyre count opens the separate blocked dialog `SettingsTargetsDeactivateBlocked` (not the ordinary confirmation), which shows `WAREHOUSE_DEACTIVATE_BLOCKED` naming the blocker and offers no Deactivate button; a Warehouse target's tyre blockers count only tyres whose `warehouse_id` names it (an unowned Issued tyre blocks none, R51); any other active target, including an unblocked Warehouse target, shows the ordinary confirmation `SettingsTargetsDeactivate` (Plan B state) listing its open SPKs, and on confirm deactivates and is then not offered as main, for a new document, Stock step source, transfer or assignment, while existing SPKs and documents keep resolving it; reactivating returns it | E+I | AC-INV-017, REQ-INV-015 |

---

## 8. Access Manager, Driver, Field Coordinator, Accounting

### FLW-AM-01 to 05 Accounts and access
| Test | Layer | Ref |
| --- | --- | --- |
| an account gets exactly one role; a second role is refused | I+E | AC-IAM-004, RL-1 |
| locked matrix cells cannot change; other cells change what the user sees on the next page load | I+E | REQ-IAM-005, AC-IAM-009 |
| removing `vehicle.view` from Accounting hides Vehicles and `GET /vehicles` returns 403 | I | AC-IAM-009 |
| a second System Admin is refused; moving Yusuf → Rina writes exactly one audit record | I | AC-IAM-001, AC-IAM-002 |
| the System Admin account cannot be deactivated while it holds the role | I | BR-14 |
| 5 failed sign-ins lock the account for 15 min; Unlock clears it | I | NFR-05, REQ-IAM-001 |
| the Access Manager does no operational work | I | RL-5 |

### FLW-AM-06 Planner approval switch
| Test | Layer | Ref |
| --- | --- | --- |
| on until 18:00 → a Planner approves a Mechanic's SPK, its own is refused; after 18:00 Approvals disappears | I | AC-IAM-005 |
| on for SPK creation only → `GET /me` holds `spk.approve`, not `count.approve`; stock opname approval refused | I | AC-IAM-008 |
| a Planner's own Pending SPK never carries `approve` in `allowedActions` | I | AC-IAM-010 |
| each switch is audited and notified to Supervisors and GMs | I | RL-7 |

### FLW-DRV-01 to 04 Driver (mobile, R1 step 7)
| Test | Layer | Ref |
| --- | --- | --- |
| a Driver sees only the Driver menu | E (mobile) | AC-MOB-003 |
| an inspection Fail needs a photo, a description and an urgency, and raises a report without a draft | I | AC-PM-002, REQ-BRK-009 |
| a report captures the location once; only Urgent drafts an SPK with one Mobilisasi step and shows the pop-up | I+E | AC-BRK-003, AC-BRK-004, REQ-MOB-003 |
| a reading lower than the last is refused; above 1.500 km/day warns | I | BR-09 |
| a Blocked vehicle shows a do-not-operate reminder | E | REQ-DOC-012 |

### FLW-FC-01 to 05 Field Coordinator
| Test | Layer | Ref |
| --- | --- | --- |
| the dashboard shows Active, Repair and Blocked counts with reasons | E | REQ-DSH-006 |
| the placement map has no edit controls for the FC | E | AC-PLC-005 |
| the schedule is read only; a drag is refused | I | AC-SCH-004 |
| the FC sends a report; the list is read only: Create SPK, Reject, Submit and Approve are absent | I+E | AC-BRK-005, RL-6 |
| an Urgent report from the FC drafts an SPK without the pop-up | I | AC-BRK-003 |
| a report without a note or a photo is refused | I | AC-BRK-002 |
| Part Purchase: 3 L × 82.000 and 2 × 45.000 → 246.000, 90.000, total 336.000 | U+E | AC-PUR-001 |
| price changed to 85.000 → 255.000 and 345.000 at once, without saving | U+E | AC-PUR-002 |
| 5 L bought for a 3 L shortfall is accepted; no way to add an unlisted part | I | AC-PUR-006 |
| submit leaves warehouse stock unchanged and raises the SPK parts cost | I | AC-PUR-003, BR-06 |
| returned with "Receipt total 340.000" → the step reopens with its lines kept | I | AC-PUR-005 |
| line and grand totals use one shared decimal function, never floating point | U | §8.3 |

### FLW-ACC-01 to 03 Accounting
| Test | Layer | Ref |
| --- | --- | --- |
| two SPKs of one vehicle completed on 3 Nov → one Draft invoice; a 4 Nov SPK → a new draft | I | AC-BIL-001 |
| oil filter cost 64.000 → billed 96.000; service 150.000 without markup; the PDF shows no cost, markup or SPK number | U+I | AC-BIL-005, NFR-16 |
| editing a line of an Issued invoice is refused | I | AC-BIL-002 |
| void with a reason → SPKs on a new Draft; the voided number is never reused | I | AC-BIL-003, BR-15 |
| a vehicle without a customer → Not billable; customer set → Draft | I | AC-BIL-004 |
| Supervisor `allowedActions` hold mark_paid and void; the GM's are empty and the API refuses a GM mark_paid | I | AC-IAM-010 |

### FLW-MEC-10 Send a Report Breakdown on the web (DEC-109)
| Test | Layer | Ref |
| --- | --- | --- |
| a Mechanic opens ReportBreakdownForm, picks the vehicle, writes the note, adds a photo and an urgency, and sends: one New report, no SPK | E+I | AC-BRK-001 |
| Planners, the FC and the System Admin are notified; the Mechanic has no Create SPK, Submit or Approve | I | REQ-BRK-002, RL-6 |

### FLW-PLN-11 Create an SPK from a Report Breakdown (DEC-109)
| Test | Layer | Ref |
| --- | --- | --- |
| the pop-up shows on any page, ignores Escape and a click outside, and Create SPK closes it for every Planner and opens the draft in a new tab | E | AC-BRK-004 |
| Create SPK on a New report fills vehicle, source and priority; leaving without saving makes no SPK and uses no number | I+E | AC-BRK-006 |
| the description shows "Report reference: RB-yymmddNNNN" on Create SPK, the detail, the approval review and the document, and editing the description cannot remove it | I+E | REQ-BRK-006, DEC-91 |
| a Mobilisasi step added by hand has its destination filled from the report; a blank destination refuses Submit | I | REQ-MBL-002, REQ-SPK-004 |
| Reject needs a reason, cancels a linked Draft, notifies the reporter; cancelling the SPK otherwise returns the report to New with no pop-up | I | AC-BRK-007, SM-BRK |

### FLW-MEC-11 Inspect a vehicle on the phone (DEC-109)
| Test | Layer | Ref |
| --- | --- | --- |
| the Mechanic picks the vehicle; the reading is saved with source Mechanic | I+E | AC-BRK-009 |
| a Fail raises one Inspection_Fail report at any urgency, with no SPK and no pop-up | I | AC-BRK-008 |

## 9. File upload (8.1, applies to every flow with a photo or PDF)

| Test | Layer | Ref |
| --- | --- | --- |
| a 4,2 MB 4032 × 3024 photo is stored as a 1600 × 1200 JPEG below 1 MB without EXIF GPS, plus a 320 px thumbnail | I | AC-FUP-001 |
| an MP4 renamed .jpg is refused on the device and set Rejected by the server | U+I | AC-FUP-002 |
| an uncompressed 8 MB JPEG is compressed by the worker before Ready | I | AC-FUP-003 |
| Submit while a photo uploads submits once it is Ready, without a second tap | E | AC-FUP-004 |
| a 1,8 MB PDF is stored unchanged with a first-page thumbnail | I | AC-FUP-005 |
| a photo of a cancelled form is gone after 24 hours | I | AC-FUP-006 |
| an upload resumes after the signal returns (phone) | E (mobile) | AC-FUP-007 |
| a 14 MB camera photo is accepted and stored below 1 MB silently | I | AC-FUP-008 |
| thumbnails never show Compressing, Processing or sizes | E | AC-FUP-009 |

---

## 9a. Shared steps across SPKs (DEC-188, DEC-189; ADR-0007; `specs/design.md` §5.48 and §5.49)

One journey per shared-step flow of PRD §6.8h. A shared step is one `shared_steps` header across two or more live SPKs plus one ordinary `spk_assignments` slice per connected SPK; R1 shares only Part Purchase, Stock, Mechanic Action and DocStep and a shared step is never Optional.

### FLW-PLN-17 Plan, run, revise and verify a shared step across SPKs
> As a Planner, I want to connect several SPKs to one shared step and follow each SPK's slice, so that the work is run once while every SPK keeps its own gates, evidence, cost and completion, and I can revise, close an unable requirement with a residual step, or verify a slice without blocking the others (DEC-188, REQ-020..029).

| Test | Layer | Ref |
| --- | --- | --- |
| `Add shared step` is offered only for Part Purchase, Stock, Mechanic Action and DocStep and only with at least two live SPKs; a direct request for Placement or another module is refused `MODULE_NOT_SHAREABLE`; one SPK is refused `SHARED_MIN_SPKS`; a Cancelled/Completed SPK is refused `SHARED_SPK_NOT_ELIGIBLE`; `is_optional = true` is refused `SHARED_NOT_OPTIONAL`; the composer shows the one shared Title, executor roles, optional assignee, verifier role, instructions, shared config, Stock's one source warehouse and no Optional or Skip control | E+I | REQ-ENG-026, REQ-ENG-028, REQ-ENG-030, AC-ENG-032, AC-ENG-039 |
| saving creates one `shared_steps` row and exactly one `spk_assignments` slice per connected SPK (`UNIQUE (shared_step_id, spk_id)`, `SHARED_DUPLICATE_SPK`), a normal node in each SPK's own DAG with edges only inside that SPK; a slice on an already approved SPK is added by the audited R-24 connection edit with no Approver approval; a slice inherits title/roles/assignee/verifier/instructions read-only | I | REQ-ENG-026, REQ-ENG-028, AC-ENG-032, AC-ENG-035 |
| the shared executor starts the one run once (assignee, or first eligible executor claims); `Open` slices become `In Progress` without a per-slice Start/Pause/Resume; `sharedTimeRecordedOnce` equals the sum of the header's Start→Pause/Submit intervals (worked once, paused once); slices keep `started_at`/`worked_seconds`/`paused_seconds` NULL; the SPK document prints the run once; an aggregate report counts the active time once by `shared_steps.id` | I+E | REQ-ENG-027, AC-ENG-034, AC-ENG-038 |
| a fulfilled slice is `Submitted` and locked; its verifier (that SPK's Planner or System Admin, not the submitting executor while Live) verifies or returns it; SPK A's successor opens under its slice's `Next step opens` and SPK A completes (T13) on its own while the header stays `In Progress` for SPK B; no `spk_workflow_edges` row joins the two SPKs; returning A's slice changes nothing in SPK B | E+I | REQ-ENG-027, AC-ENG-033, AC-ENG-035 |
| edits (requirements, connections, allocations, header settings) are allowed only while the header is not `Submitted` and the affected slice is not Fulfilled: revising and adding SPK C succeed while allowed; an edit affecting a Fulfilled slice is refused `SHARED_SLICE_LOCKED`; after `Submitted` any edit is refused `SHARED_STEP_SUBMITTED`; a verifier's Return reopens only that slice (`Open` shown Returned) and resubmission fixes the header again; every edit appends `shared_step_events` with actor and before/after | I | REQ-ENG-028, AC-ENG-035, AC-ENG-040 |
| cancelling a connected SPK while the shared step is `In Progress`/`Submitted` is refused `SHARED_STEP_ACTIVE` and nothing is written; after `Closed` it proceeds; withdrawing a connected SPK with work is refused `SHARED_SLICE_HAS_WORK`, one with a `Locked`/`Open` slice and no work succeeds; all connected SPKs cancelled before the run starts cancels the header; removing the whole shared step after the run started is refused `SHARED_STEP_ALREADY_STARTED` | I | REQ-ENG-028, AC-ENG-036 |
| a Planner without access to every connected SPK is refused `SHARED_NOT_AUTHORIZED`; a non-assignee executor is refused `SHARED_NOT_ASSIGNEE`; every connection, disconnect, revision, edit, unable, close, residual, run action, submit, return, verify and cancel writes one `shared_step_events` row and the affected SPK's audit; no role or capability row is added | I | REQ-ENG-028, AC-ENG-040 |
| declaring a requirement unable partially leaves the affected slice unfulfilled and its successor unopened, notifies the Planner and leaves the other slices continuing; the Planner revises it while editing is allowed or closes it and `addResidualStep` creates the residual new step (single or shared) for the remainder in the affected slice's place; the requirement becomes `Replaced` with `replaced_by_step_id`, the fulfilled part stays on the old step, and the new step is the gate for the affected SPK | E+I | REQ-ENG-029, AC-ENG-037 |
| `sharedHeaderStatus(slices, runStarted, requirementsSettled)` reads `Draft` while `runStarted` (header `started_at`) is false — including a run started while no slice is `Open`, which is `In Progress`, not `Draft` — `In Progress` while any requirement is unsettled or any slice is unsubmitted, `Submitted` only when every requirement is `Fulfilled` or `Replaced` (an `Unable` declaration alone does not settle it) and every slice is `Submitted`/`Verified` with at least one `Submitted`, `Closed` when every requirement is settled and every slice is `Verified` or closed through a residual, never `Cancelled` by derivation; `Cancelled` only by whole-step removal before the run or all connected SPKs cancelled before the start; two concurrent edits of one header yield one winner and a 409 or the new state; two concurrent final slice submissions yield one `Submitted` header, one run submit and one audit row per event | I | REQ-ENG-027, REQ-ENG-028, AC-ENG-041 |

### FLW-PLN-18 Compose a Draft SPK with a shared slice and follow its per-SPK gates
> As a Planner, I want to compose a Draft SPK that contains a shared slice and set that slice's own gates, so that the SPK's plan stays an ordinary DAG node of its own SPK while the run is shared (DEC-188, REQ-ENG-026, REQ-ENG-027, REQ-ENG-030).

| Test | Layer | Ref |
| --- | --- | --- |
| in SPK A's CreateSPK Flow and List the slice appears as an ordinary step with the `SHARED` badge, the inherited title read-only, its own `Next step opens` (`On_Submit` default / `After_Verified`) and Join/Split modes; a drag or connect to a node of SPK B is never offered; no Optional toggle exists; the detail overlay links `SharedStepDetail` | E | REQ-ENG-026, REQ-ENG-027, REQ-ENG-030, AC-ENG-032, AC-ENG-033, AC-ENG-039 |
| saving the Draft SPK keeps the slice's `shared_step_id` (Plan A `steps.replace` contract unchanged); after T3 approval the slice opens only when its own gate is met; SPK A's timeline links the shared run events once beside its slice's stamps; `SPKDetail`'s Shared step panel opens `SharedStepDetail` | I+E | REQ-ENG-027, REQ-ENG-030, AC-ENG-033, AC-ENG-034, AC-ENG-038 |
| a change request or revision on SPK A may change only SPK A's own not-yet-submitted slice content (its edges inside SPK A, `Next step opens`, modes, per-SPK config); an attempt to change the shared header, shared requirements/entries/allocations/files, the connection or SPK B's slice is refused `SHARED_EDIT_REQUIRED` with nothing changed; `CreateSPKRevision` keeps its ordered-step composer until TASK-611 | I | REQ-ENG-028, AC-ENG-035, REQ-CR-003, REQ-CR-008, AC-CR-007, AC-CR-008 |

### FLW-FC-06 Buy once for several SPKs and allocate what was bought
> As a Field Coordinator, I want to record one purchase for several SPKs and the Warehouse stock and allocate what was actually bought within each SPK's need and the stock target, so that each SPK is charged only its own share, the warehouse receives its stock through a normal Goods Receipt, and anything beyond the targets is flagged for the Planner (DEC-189, REQ-PUR-010 to REQ-PUR-014).

| Test | Layer | Ref |
| --- | --- | --- |
| the shared Part Purchase header shows the Planner's requirements per part: each connected SPK's need (`SPK_Slice`) and the Warehouse stock target (`Stock`); a requirement without quantity or a Stock row on a tyre SKU is refused; the buyer cannot add a part outside the connected SPKs' planned buy lines; the shared step is visible on every connected SPK's Shared step panel | E+I | REQ-PUR-010, AC-PUR-009 |
| the buyer records each bought line (part, vendor master or typed Other, receipt number where given, receipt date, quantity bought, actual unit price typed from the receipt) and uploads at least one receipt photo on the shared header; the price is stored as a snapshot and unchanged by a later vendor or catalog price change | I+E | REQ-PUR-011, REQ-PUR-013, REQ-PUR-014, AC-PUR-013 |
| `allocateActual` accepts a free split among the connected SPKs and Warehouse stock within each remaining need and the stock target, not limited to the Planner's split; a chosen quantity over the remaining target is capped and returned unallocated; the excess/bought-but-unallocated quantity is shown `Unallocated — Planner decides`, added to no SPK's cost and to no Goods Receipt line; `Σ allocations ≤ entry.qty`; a Stock allocation names an active Warehouse target; an invalid allocation is refused with nothing written | U+I+E | REQ-PUR-011, AC-PUR-010, AC-PUR-014 |
| a Warehouse-stock allocation creates or attaches that warehouse's Draft Goods Receipt (`goods_receipts.shared_step_id`, vendor and invoice from the entry, one line per allocation with `shared_step_allocation_id` at the entry price); the Warehouse Manager assigned to that warehouse (or System Admin) posts it through the normal receipt and only then does the Stock requirement become `Fulfilled`; the posting writes one `GR` stock card, raises only that warehouse's `warehouse_parts.stock_qty`, recalculates its moving average and creates its lot; a non-assigned manager is refused `WAREHOUSE_NOT_ASSIGNED`; a deleted Draft leaves the allocation awaiting receipt; the Part Purchase submit itself writes no stock card | I+E | REQ-PUR-013, REQ-PUR-012, AC-PUR-012 |
| an SPK allocation writes the SPK's own purchase lines/actual part lines at the entry's binding price and adds only that SPK's allocated quantity × price to `spks.parts_cost` once at its slice submit; no SPK cost includes another SPK's allocation, the Warehouse portion or the unallocated quantity; a non-vehicle SPK generates no billing invoice; a Vehicle-target SPK's invoice and document show only its own slice's purchase lines with the part markup | I | REQ-PUR-013, REQ-PUR-014, AC-PUR-010, AC-PUR-013 |
| the Planner verifies or returns each slice for its SPK, comparing that slice's lines, binding prices and total with the shared receipt photos; Return with a note reopens only that slice and a resubmission writes no duplicate purchase line or cost; the header stays `In Progress` until every requirement is `Fulfilled` or `Replaced` (residual closed; an `Unable` declaration alone does not settle it and keeps the header editable) and every connected slice is `Submitted`/`Verified` or closed through a residual, then `Submitted` and fixed, and `Closed` when every requirement is settled and every slice is `Verified` or closed; the shared run time is recorded once | E+I | REQ-PUR-014, AC-PUR-013, AC-PUR-014 |
| the buyer may declare a requirement unable partially with a note; the affected slice stays unfulfilled and its successor does not open; the Planner is notified and may revise the target while editing is allowed or close the remainder with `addResidualStep` (single-SPK or shared) for the remaining quantity, the requirement becoming `Replaced` with `replaced_by_step_id`; other slices continue; no vendor return or credit-note action exists anywhere | E+I | REQ-PUR-012, AC-PUR-011 |
| no Purchase Document number, Purchase Run list, separate purchase approval, vendor return or credit note exists in the routes, `allowedActions` or screens; the shared header, its entries/allocations and the SPK slices are the record | I+E | REQ-PUR-014, AC-PUR-013 |

### FLW-WHM-12 Run a shared Stock step: one source warehouse, one Goods Issue per SPK
> As a Warehouse Manager, I want to run one shared Stock step for several SPKs from one source warehouse with each SPK's own actual quantities, tyres and Goods Issue, one shared invoice on the header and a shortfall handled for the affected SPK only, so that every SPK keeps its own correct stock and cost record (DEC-189, REQ-STK-013 to REQ-STK-016).

| Test | Layer | Ref |
| --- | --- | --- |
| the shared Stock header requires exactly one active Warehouse source warehouse (`WAREHOUSE_REQUIRED`, `WAREHOUSE_INVALID`, `WAREHOUSE_INACTIVE`); every slice shows the same source warehouse read-only; a slice request naming another warehouse is refused `SHARED_SOURCE_WAREHOUSE_LOCKED`; the Planner selects each SPK's parts on its own planned lines (tyre sizes on a Vehicle target only; a Warehouse/Pool/Workshop slice has no tyre line or picker); a Warehouse Manager not assigned to that warehouse is refused `WAREHOUSE_NOT_ASSIGNED` | I+E | REQ-STK-013, AC-STK-007 |
| one shared run clock (Start/Pause/Resume once on the header); the Warehouse Manager records this SPK's actual quantities on its own lines (part lines; the per-SPK tyre picks are AC-STK-017) | E+I | REQ-STK-014, AC-STK-008 |
| per-SPK tyre picking and Issued-tyre records (R60, phase-5 TASK-507): only a Vehicle-target slice with a tyre line shows the mandatory per-SPK picker over tyres In Stock in the shared source warehouse and not In Transit on an `In_Transit` Stock Transfer; the chosen tyre is set Issued to this SPK with `issued_spk_id` = this SPK, `tyres.shared_step_id` = the shared header and keeps its owning warehouse; a pick is never offered to or accepted for another SPK; a Vehicle-target slice with a tyre line and no own pick is refused with nothing written; a shared Part Purchase tyre requirement creates the Issued tyre for its SPK with `shared_step_id` and `warehouse_id` NULL | E+I | REQ-STK-014, REQ-STK-006, REQ-PUR-005, AC-STK-017 |
| `Submit slice and post Goods Issue` posts this SPK's one Goods Issue with its own `gi_number`, `spk_id`, `assignment_id` = its slice, `warehouse_id` = the one source warehouse, its own target columns, `shared_step_id`, lines at that warehouse's moving average cost; only that warehouse's `warehouse_parts.stock_qty` is reduced for those lines, its stock cards written, the slice's actual `spk_parts` saved, and the source warehouse's low-stock rule run; another SPK's stock, cost and status are untouched; the other slice's submit posts its own second Goods Issue with its own number; at most one live issue per slice | I | REQ-STK-014, AC-STK-008 |
| invoice images are `shared_step_files` rows of the shared header, shown on `SharedStepDetail` and each connected SPK's Shared step panel, never copied into a slice's `spk_attachments`, never deleted by a slice return or resubmission, no per-SPK cost; the SPK document/invoice shows only its own slice lines and no shared-header attachment or other SPK's slice | I+E | REQ-STK-015, AC-STK-009 |
| SPK A's slice issued on day 1 is Submitted and fulfilled, its successors open under its own `Next step opens` (kept Locked under `After_Verified` until verified), SPK A requests completion and completes while the header is still `In Progress` for SPK B; SPK B's slice stays Open/In Progress with its successor Locked; verifying A's slice and returning B's slice affect only their own slices; a Return of A's posted slice reopens it as Returned with its Goods Issue standing and its resubmission writes no second Goods Issue, stock card or cost | E+I | REQ-STK-016, AC-STK-010 |
| shortfall per SPK: SPK A's quantity above the source warehouse's stock is refused for A's slice naming the warehouse with nothing written; the Warehouse Manager issues what is available for A and confirms A's shortfall, adding a Part Purchase step for A's shortage (single-SPK, or shared with another SPK that also confirms a shortage) after A's slice, with no change request; SPK B's issue and slice continue and complete unaffected; stock in another warehouse never counts toward A's availability; no separate Stock Request, top-up or return module | I+E | REQ-STK-016, AC-STK-011 |

### FLW-MEC-13 Run one Mechanic visit for several SPKs, slice by slice
> As a Mechanic, I want to run one visit that serves several SPKs and record each SPK's own team, services and evidence and submit its slice separately, so that each SPK's cost and part items are its own and no SPK waits for another (DEC-189, REQ-MEC-011 to REQ-MEC-013).

| Test | Layer | Ref |
| --- | --- | --- |
| one shared header for SPK A (Vehicle) and SPK B (Warehouse target); the Mechanic (assignee, or first eligible Mechanic who starts) claims and starts the one run once; each slice shows its own team (Internal for A, External for B), its own `spk_services` lines (assignment = its slice; Internal catalog prices read-only, External vendor/description/free price) and its own evidence (`spk_attachments.assignment_id` = its slice: at least one Repair_Photo for Internal, at least one invoice image for External, Before/After labels) | E+I | REQ-MEC-011, AC-MEC-006, AC-MEC-009 |
| `Submit slice` checks only that slice's team, services and evidence; SPK B's External slice without its invoice image is refused naming that slice with nothing written; submitting SPK A's slice stamps only A's slice `Submitted`, opens A's successor under its own `Next step opens` (or keeps it Locked under `After_Verified`), and keeps the header `In Progress`; the header is `Submitted` when every slice is submitted and `Closed` when every slice is Verified | E+I | REQ-MEC-011, REQ-MEC-012, AC-MEC-006 |
| SPK A's labor cost is the sum of A's slice services only and SPK B's its own only; each SPK's total is its own; when SPK A completes (T13) only SPK A's vehicle part item resets (and its own tyre-service effects apply) while SPK B (non-vehicle) changes no vehicle part item, tyre or odometer; an aggregate report counts the shared run time once | I | REQ-MEC-013, AC-MEC-007, AC-MEC-009 |
| SPK A's Planner verifies A's slice; SPK B's Mechanic slice returned with a note reopens only B's slice (`Open` shown Returned, header `In Progress` until resubmission) and does not change A; A completes on its own while B works; the Mechanic who submitted a slice is refused as its verifier while Live (BR-03); no Optional control or Skip action exists on a shared Mechanic step; after the header is `Submitted` no Planner edit is accepted | E+I | REQ-MEC-012, REQ-ENG-028, AC-MEC-008 |
| SPK A's SPK document prints only A's team, services, prices, Repair_Photo file names and the shared run time once, with no SPK B service, price or invoice image; the shared detail shows both slices' evidence; verifying A's slice does not verify or change B's slice | I+E | REQ-MEC-013, AC-MEC-009 |

### FLW-SA-12 Run one documentation visit for several SPKs, slice by slice
> As a System Admin, I want to run one documentation visit for several SPKs where each slice carries that SPK's own vehicle renewal or target evidence and is submitted and verified per SPK, so that each vehicle document, status and cost changes only for its own SPK (DEC-189, REQ-DOC-014 to REQ-DOC-016; R34).

| Test | Layer | Ref |
| --- | --- | --- |
| one shared header for SPK A (Vehicle) and SPK B (Warehouse target); the System Admin (assignee, or first eligible System Admin who starts) claims and starts the one run once; SPK A's slice shows only its own vehicle document renewal form (number, issue date, new expiry later than the old, prefilled and editable, scan, renewal cost, receipt where required) and SPK B's slice only its own `required_documents` items with one file per item and optional note — no vehicle field, expiry, renewal, cost or SM-DOC on the non-vehicle slice | E+I | REQ-DOC-014, AC-DOC-007, AC-DOC-008 |
| `Submit slice` checks only that slice's gate: SPK A without a required renewal field/scan/receipt is refused at that item; SPK B without a required item's file is refused at the missing item; a submitted slice is `Submitted` and the header stays `In Progress` until every slice is submitted; once every slice is submitted the header is `Submitted`, and once all are Verified `Closed`; no Optional toggle or Skip action exists | E+I | REQ-DOC-014, REQ-DOC-015, AC-DOC-007 |
| verifying SPK A's slice writes only that vehicle document's renewal, recalculates that vehicle's SM-DOC status, keeps the old record as history and adds that slice's renewal cost once to SPK A's `spks.document_cost`; verifying SPK B's slice writes `document_renewals`, `vehicle_documents` or `document_types` rows, no SM-DOC transition and no `document_cost`; neither verification changes the other slice | I | REQ-DOC-015, AC-DOC-008 |
| returning SPK A's submitted renewal slice reopens only A as `Open` shown Returned; its renewal is not applied and its cost not added until it is resubmitted and verified; SPK B's slice is unaffected and may be verified; the executor who submitted a slice is refused as its verifier while Live (BR-03); the shared run time is recorded once and counted once in an aggregate report | I+E | REQ-DOC-015, AC-DOC-009 |
| every file of SPK B's non-vehicle slice is an `spk_attachments` row with `assignment_id` = its slice, `spk_id` = SPK B, `requirement_key` = the item key; SPK A's completed SPK document shows only A's renewal, cost and stamps with the shared run time once and no SPK B item/file/evidence; SPK B's SPK document shows only its own evidence and no vehicle document; the shared detail and audit show both slices; no role or capability is added | I+E | REQ-DOC-016, AC-DOC-010 |

## 9b. Driver Call to the workshop (DEC-190; ADR-0008; `specs/design.md` §5.50)

One journey per Driver Call flow of PRD §6.8i. Driver Call (`Driver_Call`, area 4.24) is the opposite direction to Mobilisasi: the Driver takes the vehicle to a Workshop target of the target master on the day the SPK is on the Maintenance Schedule, with no stooring fee. Accepting is confirmation only; Start work is a separate action on the planned day in Asia/Jakarta (WIB); the server validates the geofence arrival and a manual Submit is always the fallback; the trail is visible only to Planner and System Admin on the verify view/SPK detail and every view is access-logged.

### FLW-PLN-19 Plan a Driver Call on the Schedule, handle a rejection or reschedule and verify the step
> As a Planner, I want to put an SPK with a Driver Call step on a day, have the Driver accept or reject it for that day, answer a rejection by moving the day or replacing the Driver, and verify the submitted arrival evidence, so that the driver goes to the right workshop on the announced day with no stooring fee (DEC-190, REQ-DCL-001 to REQ-DCL-010, REQ-SCH-008 to REQ-SCH-010).

| Test | Layer | Ref |
| --- | --- | --- |
| `Driver_Call` is registered with executor role Driver, verifier Planner or System Admin, `allowed_target_types = {Vehicle}`, `shareable = false` and the module executor capability `drivercall.execute` (Driver X, System Admin X through RL-3; no new role); the Steps palette of a Vehicle-target SPK offers Driver Call and a Warehouse, Pool or Workshop target refuses it `MODULE_TARGET_NOT_ALLOWED`; a shared-step request is refused `MODULE_NOT_SHAREABLE`; the step config names an active Workshop `spk_targets` row with a valid geopoint in `workshopTargetId` and `geofenceRadiusM` (50–1000 m, default 100, prefilled from `spk_targets.geofence_radius_m`); a non-Workshop or inactive destination, missing geopoint or radius outside 50–1000 is refused with nothing written | U+I+E | REQ-DCL-001, REQ-DCL-002, AC-DCL-001, AC-DCL-002 |
| a submitted Driver Call step keeps `stooring_fee = 0` and `stooring_rate_id` NULL, adds nothing to `spks.stooring_cost`, shows no stooring line on `SPKDocument` and prints only the Driver Call result rows (driver, workshop, arrival time, method) with no coordinates or trail map; Mobilisasi's fee rule `REQ-MBL-006` is unchanged | I+E | REQ-DCL-001, REQ-DCL-008, AC-DCL-001, AC-DCL-010 |
| with no `spk_schedule` row the step is `Waiting_For_Schedule`: the screen shows `Waiting for schedule`, no driver notice exists and Accept, Reject and Start are refused; dragging the card onto Tuesday 2026-12-22 gives `Awaiting_Acceptance` with the planned day read-only, one notice per Driver executor (`Schedule`, dedupe key) and the card chip `Driver Call · Awaiting acceptance`; the Field Coordinator alert is unchanged | E+I | REQ-DCL-003, REQ-DCL-009, AC-DCL-003, AC-DCL-011 |
| the Driver's Accept sets `accepted_by`, `accepted_at`, `accepted_for_day = 2026-12-22` and the step is `Accepted`; `spk_assignments.started_at` stays NULL, worked time stays 0, no `step_time_events` row, no trail point, no map route; Accept again is refused; a Driver who has not accepted cannot Start (`DRIVER_CALL_NOT_ACCEPTED`) | I+E | REQ-DCL-004, REQ-DCL-005, AC-DCL-004, AC-DCL-006 |
| Reject without a reason is refused at the field; Reject with reason `Vehicle not ready`, preferred day 2026-12-23 and a note records `declined_by`, `declined_at`, `declined_for_day = 2026-12-22`, `decline_reason`, `reschedule_preferred_date` and `reschedule_note`, leaves the step `Awaiting_Acceptance` shown `Declined — waiting for the Planner`, notifies every Planner with the reason and request, creates no schedule move, and the Driver cannot accept while the decline stands | I+E | REQ-DCL-004, REQ-DCL-009, AC-DCL-004, AC-DCL-011 |
| moving the card to 2026-12-23 clears the live acceptance and decline (earlier acceptance and rejection stay in `audit_logs`), writes `driver_call.acceptance_reset` with old and new day, notifies the Driver again (`Schedule`) and puts the step back to `Awaiting_Acceptance`; moving it away and back to 2026-12-22 does not revive the old acceptance; the daily job's Missed flag + roll-forward to the next day does the same and a fresh acceptance for the new day allows Start on that day; reassigning the step to another Driver clears the decline and acceptance and the new Driver must accept, while the previous Driver's Start is refused `DRIVER_CALL_NOT_ASSIGNEE` | I+E | REQ-DCL-004, REQ-DCL-009, REQ-SCH-009, AC-DCL-005, AC-DCL-011 |
| after submit the `Driver Call verify` panel on `DriverCall`/`StepVerify`/`SPKDetail` shows the Driver, Workshop target and address, planned day, arrival time and method (`Auto_Geofence` or `Manual`), geofence result and distance, worked and paused time and the `Location trail` map to a Planner or System Admin only; opening it writes a `driver_call.trail_viewed` row in `audit_logs`; the Driver and every other role see no trail, arrival coordinates or distance; `SPKDocument`, invoice and reports contain no trail point, coordinate or map link | E+I | REQ-DCL-007, REQ-DCL-008, AC-DCL-009, AC-DCL-010 |
| `Verify` stamps the step `Verified` and opens a successor under `On_Submit`/`After_Verified` as configured; `Return with note` needs a note and reopens the step as `Open` shown `Returned`, the next attempt needs Start work again and a fresh Accept when the planned day changed; the SPK can request completion only with the step `Verified` or `Skipped` and completes through the normal T13; the Driver Call adds no approval of its own and no stooring fee | E+I | REQ-DCL-008, AC-DCL-010 |
| every Driver Call action is checked from the effective capability set (`drivercall.execute`, `step.verify`, `step.assign`, `schedule.manage`, `targets.manage`) and `allowedActions`, never from a role name; a user without the capability is refused; the System Admin acting under RL-3 is allowed to Accept, Start and Submit on behalf (audit actor the System Admin, on-behalf flag) and is refused verifying that submission while Live (BR-03); the phone actions need the Driver app | I+E | REQ-DCL-001, REQ-DCL-010, AC-DCL-001, AC-DCL-012 |

### FLW-DRV-05 Accept or reject the announced day and press Start work on the day
> As a Driver, I want to be told the day the Planner planned for my Driver Call, accept or reject it, and press Start work only on that day once I have accepted, so that my commitment and my actual start are separate and nothing runs before I start (DEC-190, REQ-DCL-003 to REQ-DCL-005, REQ-DCL-009, REQ-MOB-011, REQ-MOB-012).

| Test | Layer | Ref |
| --- | --- | --- |
| the Driver receives the Driver Call notification (`Driver Call — take <plate> to <Workshop name>`, planned day `Tue, 22 Dec 2026 · WIB`, workshop address) and opens `DriverCallMobile`; before any schedule the screen shows `Waiting for schedule` with no Accept or Reject and no notice is created; the Driver app and its notification are reached with `driver.menu` and the step actions require `drivercall.execute` | E+I | REQ-DCL-003, REQ-DCL-009, REQ-MOB-011, AC-DCL-003, AC-DCL-011 |
| `Accept` posts the acceptance for the shown planned day and shows `Accepted for Tue, 22 Dec 2026`; the step is `Accepted`, not `In Progress`; no clock runs, no trail point exists and no map route is shown; on 2026-12-21 (WIB) `Start work` is disabled with `Start work opens on the planned day` and a direct Start request is refused `DRIVER_CALL_NOT_PLANNED_DAY` with nothing written | E+I+U | REQ-DCL-004, REQ-DCL-005, REQ-MOB-012, AC-DCL-004, AC-DCL-006 |
| `Reject` opens the bottom sheet with `Reason for rejecting (required)`, `Preferred new day (optional)`, `Note (optional)`; sending with a blank reason is refused at the field; sending with a reason records the decline, shows `Declined — waiting for the Planner` and notifies the Planner with the reason and request; `Cancel` closes without saving | E+I | REQ-DCL-004, REQ-MOB-012, AC-DCL-004 |
| on 2026-12-22 (WIB) the assigned Driver sees `Start work` enabled and taps it: the step becomes `In Progress`, `started_at`/`started_by` are set, the Start clock event is written, the map state opens and the location-permission explainer is shown on first use (`Allow location` / `Not now`); `Not now` leaves the manual Submit available; a non-assigned or non-Driver user is refused `DRIVER_CALL_NOT_ASSIGNEE` | E+I | REQ-DCL-005, REQ-DCL-010, REQ-MOB-012, REQ-MOB-013, AC-DCL-006 |
| after a move to another day or a Missed marking the Driver is notified again and the old acceptance cannot start anything; only after accepting for the new announced day and on that day does Start work enable; after a reassignment the previous Driver is refused and the new Driver accepts and starts | E+I | REQ-DCL-004, REQ-DCL-005, REQ-SCH-009, AC-DCL-005, AC-DCL-006 |

### FLW-DRV-06 Travel to the workshop: map, Pause/Resume, geofence arrival or manual Submit, and privacy
> As a Driver, I want the map and route to the workshop, Pause/Resume that stops and continues my clock and trail, an automatic submit when I arrive inside the workshop geofence and a manual Submit that always works, so that my arrival is recorded from location and time only, and my trail is seen only by the Planner and System Admin (DEC-190, REQ-DCL-005 to REQ-DCL-008, REQ-MOB-013, REQ-MOB-014).

| Test | Layer | Ref |
| --- | --- | --- |
| while `In Progress` and not paused the phone shows the route to the Workshop target's geopoint, the geofence ring and the running clock; the phone reports positions to the server, which appends `mobilisation_location_trail` rows for this assignment and attempt only (`recorded_at` = server receive time); no trail point exists before Start, while Paused or after Submit; positions are sent only online | I+E | REQ-DCL-006, REQ-DCL-007, REQ-MOB-013, REQ-MOB-014, AC-DCL-009 |
| `Pause` asks for the existing pause reason and stops the work clock and the trail; `Submit step` is disabled with `Resume to submit` and a direct submit while paused is refused `DRIVER_CALL_PAUSED` with nothing written; `Resume` continues both; a Start 08:00, Pause 08:20, Resume 08:30, Submit 09:00 attempt gives 50 minutes worked and 10 minutes paused with `driver_call_details.paused_total_seconds = 600`; a new Start after a Return is a new attempt with a fresh clock | I+E+U | REQ-DCL-005, REQ-DCL-010, REQ-MOB-013, AC-DCL-007, AC-DCL-012 |
| with the Workshop target at (-6.200000, 106.800000) and the effective radius 100 m, a position 40 m away reported while `In Progress` and not paused is auto-submitted by the server: `submitted_method = 'Auto_Geofence'`, `auto_submitted = true`, `arrived_at` = server time, `arrival_lat/lng` stored and the `step_time_events` Submit appended; the phone shows `Arrived at the workshop — Submitted automatically at <time> WIB`; the clock and trail stop and the step is `Submitted` | I+E | REQ-DCL-006, REQ-MOB-013, AC-DCL-008 |
| a position 150 m away does not submit (trail point stands, `insideGeofence: false`); a position inside the radius reported before Start or while Paused does not submit and writes no trail point; after the radius was snapshotted at Start, changing the Workshop target's `geofence_radius_m` or `step_config` does not alter that attempt's evaluation; a client-declared arrival is never accepted without the server distance check | I | REQ-DCL-006, AC-DCL-008 |
| outside the geofence, with no GPS fix or with location permission denied, `Submit step` is always available while In Progress: it submits as `Manual` with the arrival server time and the position only when one is available (`No GPS fix — submit manually`; arrival position NULL without GPS); a second tap or retry writes no second Submit event; offline the screen shows `Offline — no submit until connected` and records no arrival | I+E | REQ-DCL-006, REQ-MOB-013, REQ-MOB-014, AC-DCL-008 |
| the arrival evidence is location/geofence + time only: no photo, odometer or workshop-confirmation control exists in the Driver Call screen or submit gate; after auto or manual submit the `Driver Call verify` panel shows arrival time, method, distance, worked/paused time and the trail to a Planner or System Admin only and writes the access-log row on every view; the Driver, other roles, `SPKDocument`, invoice and reports never show the trail or coordinates and the SPK document has no stooring fee line for the step | E+I | REQ-DCL-006, REQ-DCL-007, REQ-DCL-008, REQ-MOB-014, AC-DCL-009, AC-DCL-010 |

## 9c. Stock Opname via an SPK step (DEC-191; ADR-0009; `specs/design.md` §5.51)

Stock Opname via SPK is the ad-hoc count inside a Warehouse-target SPK: the Planner selects the parts and instructions, the Warehouse Manager (System Admin on behalf, audited) counts blind and may stop early; submitting the count reveals the system quantity and variance, a counted non-zero variance needs the existing reason code and note; there is no separate stock-opname approval — the Planner verifies the step, the Approver approves SPK completion and only then does the variance post once to the SPK's target warehouse. The standalone stock opname (`FLW-WHM-05`, `FLW-APR-04`) is unchanged and separate. Flows: `docs/prd/flows.md` §6.8j.

### FLW-WHM-13 Count stock blind in an SPK Stock Opname step
| Test | Layer | Ref |
| --- | --- | --- |
| the `Stock_Opname` registry row has executor `Warehouse_Manager`, verifier `Planner`, `allowed_target_types = {Warehouse}`, `shareable = false`, `tracks_work_time = false`; offered on a Warehouse-target SPK and refused on Vehicle/Pool/Workshop (`MODULE_TARGET_NOT_ALLOWED`) and as a shared step (`MODULE_NOT_SHAREABLE`); a Warehouse Manager not assigned to the SPK's target warehouse is refused `WAREHOUSE_NOT_ASSIGNED`; the System Admin may count on all, audited | I | REQ-INV-027, REQ-REG-009, AC-INV-028 |
| before the count is submitted the executor's step read, save response, count screen and `allowedActions` contain no system quantity, no variance, no average cost and no value that reveals the system quantity (payload and DOM audit) | I+E | REQ-INV-028, AC-INV-029 |
| selecting parts A, B and C, counting A only and pressing `Stop counting` / `Submit count`: the result summary reads `Partially counted — 1 of 3 parts counted`, B and C are `is_counted = false`, `physical_qty` NULL, `variance` NULL, no reason and never adjusted; the reveal shows A's system quantity and variance; an all-uncounted submit is refused `STOCK_OPNAME_EMPTY` | I+E | REQ-INV-028, AC-INV-030 |
| after the reveal a counted non-zero variance requires an existing reason code (Damaged, Entry_Error, Lost, Found) and a non-blank note: `Submit step` without one is refused `STOCK_OPNAME_REASON_REQUIRED` with the error under that row, the step stays `In progress` and the revealed count stays saved; the reveal with a non-zero variance while reasons are still absent succeeds (`Draft`, R58), only the revealer recorded in `counted_by` may save reasons and `Submit step` (another Warehouse Manager is refused `STOCK_OPNAME_NOT_REVEALER`, nothing written), and the finish does not overwrite `counted_by` (R59); a zero-variance row needs and stores no reason; an uncounted row accepts no quantity or reason; the counted quantities are locked after the reveal | I+E | REQ-INV-028, AC-INV-031 |
| after a complete finish the step is `Submitted`, the opname `Pending_SPK_Completion` (with `counted_by` still the revealer), the screen read-only (`Pending SPK completion`; "No stock has been adjusted yet") and no stock, card, lot or alert has changed; Planner `Return with note` reopens the blind count with the note shown, sets the opname `Draft` with `returned_reason`, clears `counted_at`/`counted_by` and recomputes the system quantity on the next reveal; the Warehouse Manager who performs that fresh reveal becomes the new `counted_by` and alone may record the reasons and finish | I+E | REQ-INV-029, REQ-INV-031, AC-INV-032 |
| a part with 0 stock in every warehouse still refuses deactivation while its SPK-route opname is `Draft` or `Pending_SPK_Completion` (the refusal names the opname/SPK), and allows it after `Approved` or `Cancelled`; the standalone lock is unchanged | I | REQ-INV-003, AC-INV-037 |

### FLW-PLN-20 Plan a Stock Opname step on a Warehouse-target SPK, verify it and approve completion
| Test | Layer | Ref |
| --- | --- | --- |
| on a Warehouse-target SPK `CreateSPK` offers `Stock Opname`: the module section requires at least one active part (`Parts to count`, searchable picker, removable chips, no duplicates) and takes the `Instructions for the counter`; no warehouse selector (the SPK target is the warehouse); an empty or duplicate list is refused under the field; the palette never offers it on Vehicle/Pool/Workshop targets or in `Add shared step` | E+I | REQ-INV-027, REQ-SPK-004, AC-INV-028 |
| the `Stock_Opname` step is an ordinary DAG node: it opens by the start/gate rules, `Next step opens` acts on the step Submit (the finish), and the count reveal alone opens no successor and does not satisfy T11; the SPK detail card shows only progress before the reveal and `X of Y parts counted` / `Z variance lines` after it | I+E | REQ-INV-027, REQ-INV-031, REQ-ENG-022, REQ-ENG-024, AC-INV-028, AC-INV-039 |
| `StepVerify` / verify state shows the counted/uncounted summary and every counted line's system, physical, variance, reason code and note (uncounted rows `Not counted — not adjusted`) to the Planner or System Admin only; `Verify` stamps the step and posts nothing (opname stays `Pending_SPK_Completion`, stock unchanged); the executor cannot verify while Live; no approve or adjust control exists on the verify view | I+E | REQ-INV-029, REQ-ENG-005, REQ-ENG-007, AC-INV-032 |
| `CompletionReview` shows the `Stock Opname — <sa_number>` card with the variance lines and the posting sentence; `Approve completion` completes the SPK and posts each counted non-zero variance once to the SPK's target warehouse as an `SA` card (`reference_doc_id = sa_number`, `spk_id`, `warehouse_id`, `vehicle_id` NULL, unit cost), sets the opname `Approved` (`approved_by`, `approved_at`), leaves WH-B untouched, writes no card for zero-variance or `Not_Counted` rows, and refuses below zero or a costless surplus with nothing written; `Approve completion` is not offered to any revealer of the opname (the current `counted_by` or an earlier revealer) while Live and the decision is refused `STOCK_OPNAME_SELF_APPROVAL` (System Admin included); in Setup a revealer approves marked `self_approved` | I+E | REQ-INV-029, BR-03, REQ-INV-009, AC-INV-004, AC-INV-033, AC-INV-034, AC-INV-036 |
| a negative posted variance at or below that warehouse's reorder point raises the per-warehouse Low Stock alert (dedupe `low-stock:card:<card id>`, recipients the Warehouse Managers assigned to that warehouse, naming the warehouse, quantity with unit and reorder point); a positive/zero variance, a `Not_Counted` row or Setup raises none; another warehouse gets none | I | REQ-INV-029, REQ-INV-009, AC-INV-036 |
| cancelling the SPK (T15) before completion sets the opname `Cancelled` and posts nothing; completion rejection (T14) leaves it `Pending_SPK_Completion` and posts nothing (a later T13 posts once); removing the step while `Draft` (`step_removed`) or skipping an Optional step (`step_skipped`) cancels it with no posting; retry/same Idempotency-Key posts once; an Approved or Cancelled opname is never posted again | I | REQ-INV-029, AC-INV-035 |
| the SPK-route opname never appears in the Approvals Warehouse tab, its badge, the dashboard count or `StockOpnameApproval`, and the standalone decision on it is refused `STOCK_OPNAME_NOT_STANDALONE`; `count.approve` alone does not approve the SPK completion; a standalone opname posts once in the Warehouse tab and is never posted at T13 | I+E | REQ-INV-030, REQ-APR-003, AC-INV-038, AC-APR-006 |
| every route transition writes its `stock_opname.spk_*` audit row with actor and time; `counted_by`/`counted_at` record the revealer and the reveal (both NULL before it; `counted_by` is not overwritten at the finish; both cleared on Return), `approved_by`/`approved_at`, `returned_reason`, `self_approved` are recorded; the completion review, verify view and SPK document show the result; no separate stock-opname approval notice or new notification kind exists | I | REQ-INV-031, AC-INV-039 |

## 9d. SPK and Report Breakdown group discussion (DEC-192; ADR-0010; `specs/design.md` §5.52)

Every SPK and every Report Breakdown has one discussion thread; a report's thread is the same thread continued into the SPK created from it, with the same id and history and no copy. Report phase: the reporter (`breakdown_reports.entered_by`, the user who submitted/entered the report — including a System Admin acting for a named driver and the inspecting Mechanic for an inspection-fail report; never the subject driver's user id) plus active `breakdown.view` holders (Planner, System Admin, Field Coordinator; the Field Coordinator may send). SPK phase while Open: holders of `spk.create`/`spk.approve` (an Approver may send), current step/slice assignees, every user ever recorded as executing a step or shared slice (`executed_by`, the actor of a Start or Submit `step_time_events` row, or `shared_steps.claimed_by`), and the shared-step header's assigned/claiming executor. Messages are immutable text (up to 4,000 characters; a non-blank body stored byte-for-byte unchanged, whitespace-only text with an attachment stored as NULL) and/or one attachment: Photo (Photo profile), short Video (MP4/WebM, ≤ 50 MB, ≤ 60 s) or Voice note (WebM/Opus, OGG/Opus, MP4/AAC, ≤ 10 MB, ≤ 5 min) — the discussion-only exception to DEC-31/NFR-06. Terminal closure (SPK Completed, Report Rejected, SPK Cancelled not returning the report to New) closes the thread and stops media serving in the same transaction; a retrying purge worker deletes originals, thumbnails/posters and derivatives and marks them Purged while text and attachment metadata remain. SPK Cancelled returning the report to New keeps the thread Open with its media and re-links on the next conversion. Discussion media is served only through the API (authenticated proxy or range stream) after a per-request participant + thread Open + attachment Active/stored file Ready check, never via a pre-signed object-store URL or redirect; closure returns HTTP 410 immediately (R70). `discussion.read`/`discussion.post` are thread `allowedActions`, not new permissions; TASK-330 owns the web/server tests, TASK-331 owns `MobileSPKDiscussion` direct-route/component tests, TASK-707 owns the `MobileReports` entry and its regression QA without a FLW-MEC-14 flow, and TASK-712 owns the `MechanicMobileStep` entry and the end-to-end FLW-MEC-14 flow/E2E (it is last in the chain: TASK-707 → TASK-708 → TASK-712 and TASK-331 → TASK-712); the AC homes are in specs/tasks.md.

### FLW-PLN-21 Discuss a Report Breakdown, continue the same thread into the SPK, then close and archive it
| Test | Layer | Ref |
| --- | --- | --- |
| one `spk_discussions` row per report and one per SPK (unique indexes); a thread with neither link, a second thread for the same record or a thread linked to an SPK of another report is refused; a direct SPK save creates its Open thread with `spk_id` only | I | REQ-DSC-001, AC-DSC-001 |
| report messages m1, m2 survive `Create SPK from Report Breakdown`: same thread id, `spk_id` set, report Converted, no copied message, m3 posted through the SPK route appears after m2; automatic Urgent report creates report + Draft SPK + one thread with both links in the same transaction; every other conversion route links the same row; a retry writes no second thread | I | REQ-DSC-001, AC-DSC-002 |
| report-phase resolver on a New report: the reporter (the user in `breakdown_reports.entered_by`: a Driver who sent their own report, a System Admin who entered it for a named driver, or the inspecting Mechanic for an inspection-fail report), Planner, System Admin and Field Coordinator read and post; the Field Coordinator's send succeeds; a Supervisor/GM who is neither reporter nor `breakdown.view` holder, a non-reporter Mechanic, Access Manager and Accounting are refused with no `discussion.read`; a Driver named only as the report's subject (`breakdown_reports.driver_id` / vehicle-driver link) is not admitted by the reporter rule — when a System Admin entered the report for a named driver, the System Admin is the reporter; after the SPK link the report-phase rule no longer applies | I | REQ-DSC-002, AC-DSC-003 |
| migration on a pre-existing database fixture in every legacy state (New/Converted/Rejected reports; direct SPK in every status; report-linked Completed/Cancelled/return-to-New; several Cancelled SPKs on one report): the order extend `stored_files`/create the three tables and indexes → backfill the final rows while the final triggers are not enabled → install/enable the final guards succeeds; Completed report-origin is written link-then-close (or the same final Closed row with both links); terminal threads are Closed with the correct `closure_reason` and link; a Cancelled SPK whose report returned New leaves the report thread Open with `spk_id` NULL; a Rejected report with several Cancelled SPKs links only the rejection-cancelled SPK (highest-id match on `cancelled_by`/`cancel_reason`) and lists ambiguous pairs in reconciliation; after commit the final triggers are strict and the backfilled rows satisfy them; no message or attachment is invented | I | REQ-DSC-001, REQ-DSC-007, AC-DSC-001 |
| SPK-phase resolver on an Open thread: Planner (`spk.create`), Supervisor/GM (`spk.approve`) and a Planner with the approval switch on read and post; any user granted `spk.approve` by effective role permissions posts; a Warehouse Manager/Mechanic holding only `spk.view` is refused before closure; `allowedActions` for a participant has `discussion.read` and `discussion.post` | I | REQ-DSC-003, AC-DSC-004 |
| assignment and execution: current `assigned_to` and executed users read/post; shared header `assignee_id` and `claimed_by` read/post while the header has a slice in the SPK; a user removed before executing loses access; an executed user keeps it after reassignment, after step completion and after a later executor's submit overwrites `executed_by` (Start/Submit actor in `step_time_events`); a report-only Field Coordinator/reporter loses access on conversion while earlier messages remain visible to qualifying users; a user on another SPK only is refused | I | REQ-DSC-003, AC-DSC-005 |
| message content: 4,000 characters accepted, 4,001 refused; a non-blank body stored byte-for-byte unchanged and listed by `(created_at, id)` with the author's current name and effective role (resolved at read time from `author_id`) and WIB time; whitespace-only text with an attachment stored as NULL; attachment-only, text-only and text plus one attachment accepted; empty/whitespace-only with no attachment refused; a second attachment refused; UPDATE/DELETE by author, another user or System Admin refused; INSERT into a Closed thread refused | I | REQ-DSC-004, AC-DSC-006 |
| media validation: JPG/PNG/HEIC photo stored as JPEG Photo profile with 320 px thumbnail; MP4/WebM ≤ 50 MB ≤ 60 s as Video with poster and duration; WebM/Opus, OGG/Opus, MP4/AAC ≤ 10 MB ≤ 5 min as Voice; 50 MB+1 or 61 s video and 10 MB+1 or 5 min+1 s voice refused with nothing attached; an MP4 renamed .jpg, a Vorbis voice or an AAC file declared Ogg refused by magic-byte/container/codec probe; no public URL; every discussion media request is served only by the API (authenticated proxy or range stream) after a per-request participant + thread Open + attachment Active/stored file Ready check, never by a pre-signed object-store URL or redirect; closure returns HTTP 410 even before the object is deleted; no live-call API/control | I | REQ-DSC-005, AC-DSC-007 |
| DEC-31/NFR-06 exception scope: every non-discussion upload slot keeps Photo/Document image/PDF only and refuses video/audio on device and server; `stored_files.profile` accepts Video/Voice only for discussion attachments and the kind/MIME/limit pair CHECK refuses mismatch; existing Photo/Document/PDF rows stay valid | I | REQ-DSC-005, REQ-DSC-010, AC-DSC-008 |
| web UI: `SPKDiscussion` shows Report phase, SPK phase, text/photo/video/voice messages and closed archive; composer and Send only when `discussion.post` in `allowedActions` on an Open thread; Field Coordinator and Approver send; non-participant sees no messages; `SPKDetail`, `SPKList`, `BreakdownReports`, `CreateSPKFromReport` link the thread; closed archive has text and metadata with no playable/downloadable media, no edit/delete and no composer | E | REQ-DSC-006, AC-DSC-009 |
| T13 completion: the SPK Completed and the thread Closed with `closure_reason = 'SPK_Completed'` and `closed_at` in the same transaction; a report-origin SPK keeps both links and uses `SPK_Completed`; post/edit/delete refused; retry finds the same Closed row and writes nothing; System Admin cannot reopen | I | REQ-DSC-007, AC-DSC-013 |
| T15 cancellation: an SPK with no report link closes with `SPK_Cancelled`; a report-linked SPK cancelled other than by rejecting its report returns the report to New, keeps the thread Open with `spk_id` NULL, keeps `breakdown_report_id`, messages, attachments Active and stored files Ready, requests no purge, and a later SPK from that report re-links the same thread id | I | REQ-DSC-007, AC-DSC-014 |
| TX-24 rejection of a New report or a Converted report whose SPK is still Draft: report Rejected, linked Draft SPK Cancelled, thread Closed with `Report_Rejected` and `closed_at` in the same transaction, `spk_id` kept for history where linked, retry writes nothing, purge queued | I | REQ-DSC-007, AC-DSC-015 |
| terminal closure purge: attachments/stored rows move to `PurgePending` with `purge_requested_at` in the closure transaction; immediately after commit every media read/stream request (API route only, never a pre-signed URL or redirect) returns 410 `DISCUSSION_MEDIA_UNAVAILABLE` with no media body, URL or token even while objects exist; a worker run deletes original, thumbnail/poster and recorded derivatives and marks attachment and stored row `Purged` with `purged_at`, increments `purge_attempts`; message text and attachment metadata (kind, MIME, bytes, duration, timestamps, status, attempts) stay readable; a failed first attempt stays `PurgePending`, later run succeeds idempotently, missing object counts deleted; `Purged` final | I | REQ-DSC-008, AC-DSC-016 |
| other stored files: a Photo of an SPK Mechanic step and a Report Breakdown photo stay Ready with keys/objects after a discussion closes and the worker runs; direct update to `PurgePending`/`Purged` or purge columns of a non-discussion row is refused; a direct INSERT of a `stored_files` row already in `PurgePending`/`Purged` or with purge columns set is refused, while a normal upload INSERT as `Pending` with null purge fields and 0 attempts succeeds; worker selects only attachments of Closed threads and never a row of an Open thread; pre-migration rows keep profile/MIME/status and default new columns | I | REQ-DSC-008, REQ-DSC-010, AC-DSC-017 |
| archive audiences: after SPK_Completed/SPK_Cancelled any effective `spk.view` holder (including a Warehouse Manager, Mechanic or Field Coordinator who was not a participant) reads text and metadata with `discussion.read` only and no media; a Driver, Access Manager or Accounting user without `spk.view` is refused; Report_Rejected archive admits the reporter (`breakdown_reports.entered_by`) and active `breakdown.view` holders only, a Supervisor with only `spk.view` is refused; a user qualifying only for another SPK is refused; no archive POST/reopen | I | REQ-DSC-009, AC-DSC-018 |
| audit and scope: `discussion.created`, `discussion.message_posted`, `discussion.closed`, `discussion.purge_requested`, `discussion.purged`, `discussion.purge_failed`, `discussion.archive_read` rows carry actor (System for worker), time and reason/kind/attempt with no media bytes, public URL, media URL or stream token; `role_t` and `role_permissions.permission_code` unchanged (no `discussion.read`/`discussion.post` row), names only in thread `allowedActions`; no live audio/video call table/endpoint/control | I | REQ-DSC-010, AC-DSC-019 |

### FLW-FC-07 Send in the Report phase from the field, follow the SPK thread when assigned, and read the archived text
| Test | Layer | Ref |
| --- | --- | --- |
| Field Coordinator on a report thread: `discussion.read` + `discussion.post` from `breakdown.view`; a post (text/photo) succeeds; a non-reporter Mechanic without `breakdown.view`, a Supervisor/GM before an SPK exists, Access Manager and Accounting see the no-access state and no messages | E+I | REQ-DSC-002, REQ-DSC-006, AC-DSC-003 |
| after conversion (manual or automatic Urgent) the report-only Field Coordinator no longer qualifies and gets no messages; after assignment to a Part Purchase step the same thread id opens with the earlier messages then new ones; removing the assignment before execution removes access again; after executing the step access remains | I+E | REQ-DSC-001, REQ-DSC-003, AC-DSC-002, AC-DSC-005 |
| every other upload slot (report breakdown photo, mechanic repair photo, invoice, receipt, document scan, Stock evidence) still refuses video and audio on device and server; only a discussion message attachment may use the Video or Voice profile | I | REQ-DSC-005, AC-DSC-008 |
| after completion the Field Coordinator with `spk.view` reads the archive read-only with metadata; for a rejected report the Field Coordinator with `breakdown.view` reads the archive while media is unavailable; no edit/delete/reopen/restore control or write succeeds | I+E | REQ-DSC-009, AC-DSC-018 |

### FLW-MEC-14 Post text, a photo, a short video or a voice note from the phone on an assigned SPK thread through the assigned Mechanic's `MechanicMobileStep` entry (or by direct route) and read the closed archive
| Test | Layer | Ref |
| --- | --- | --- |
| as an assigned Mechanic, the `SPK discussion` entry on `MechanicMobileStep` is shown only when the thread's `allowedActions` contain `discussion.read` and opens `MobileSPKDiscussion` on the same thread with `discussion.read` + `discussion.post`, showing `SPK discussion`; a Mechanic without `discussion.read` sees no entry; another qualifying participant (e.g. an Approver) opens the screen by direct route and can send; a non-participant sees no messages; composer and Send are absent without `discussion.post` or after closure; no new bottom-bar or main-menu item | E | REQ-DSC-003, REQ-DSC-006, AC-DSC-004, AC-DSC-010, AC-DSC-021 |
| phone composer: text-only, attachment-only and text-plus-attachment messages send; `Take photo` uses the camera and the Photo profile; the message shows the photo thumbnail and opens the viewer; no edit/delete; a second attachment is refused | E | REQ-DSC-004, REQ-DSC-006, AC-DSC-006, AC-DSC-010 |
| phone `Record short video` stops at 60 seconds and refuses over 50 MB; `Record voice note` stops at 5 minutes and refuses over 10 MB; `Use` previews size/duration; an attachment-only video/voice or one with a caption sends and plays in the message with its duration; server refuses a magic-byte/container/codec mismatch or over-limit file with one plain sentence and nothing attached; same API-only media stream path as web (never a pre-signed URL or redirect), no public link and no call control | E+I | REQ-DSC-005, REQ-DSC-006, AC-DSC-007, AC-DSC-011 |
| after terminal closure the phone archive shows text and metadata read-only, no composer/play/download, `Media deleted`/`Purge pending` as status, and a media fetch returns HTTP 410 `DISCUSSION_MEDIA_UNAVAILABLE` (media is served only through the API stream route, never a pre-signed URL or redirect); rejected report archive is readable by the reporter (`breakdown_reports.entered_by`) and `breakdown.view` holders only | E | REQ-DSC-006, REQ-DSC-008, REQ-DSC-009, AC-DSC-012 |
| `MobileReports` (Field Coordinator/System Admin; TASK-707 owns the entry and its regression QA; the FLW-MEC-14 E2E belongs to TASK-712): shows `Report discussion` only when the report thread's `allowedActions` contain `discussion.read`; opens `MobileSPKDiscussion` in the Report phase for that report's thread; after conversion the same thread shows the SPK phase for a qualifying user; the entry is absent without `discussion.read`; no new bottom-bar or main-menu item | E | REQ-DSC-002, REQ-DSC-006, AC-DSC-003, AC-DSC-020 |

## 10. State machine tests (U layer, required by §8.3)

For each machine, a table test (`it.each`) reads the transition table in `packages/shared`: **every listed transition is accepted and every (state, event) pair not listed is refused.**

| Machine | Source | Allowed transitions |
| --- | --- | --- |
| SM-SPK | PRD §3.2 | T1–T15 |
| SM-STEP | §3.3, plus the `tracks_work_time = false` variant | 9 rows |
| SM-VEH (derived) | §3.4 | 5 statuses and precedence |
| SM-DOC | §3.5 | 6 rows |
| SM-TYRE | §3.6 | 16 rows; Scrapped and Lost final |
| SM-GR, SM-SA, SM-TC, SM-TR, SM-RD, SM-CR, SM-SCH, SM-INV | §3.7 | one per row |

At the I layer, each machine's single transition endpoint refuses an illegal transition with a clear message.

---

## 11. Capability matrix (I layer, generated)

A `role × permission_code` matrix is generated from §2.2 / §2.4 (10 roles × about 40 codes). For every cell:
- the guarded endpoint accepts (X/V) or refuses with 403 (blank);
- `GET /me` and the web menu agree with the cell (NAV-9);
- an L cell cannot be changed by the Access Manager;
- Setup mode removes the operational codes (REQ-IAM-010).

Plus one test per record type: `allowedActions` equals what the server accepts (DEC-93, REQ-IAM-014).

Targets (DEC-185, `targets.manage`, `targets.read`): in the generated matrix `targets.manage` is X for Planner and System Admin and blank for every other role; `targets.read` is held (V, or X for the System Admin) by every role that can view or create an SPK — Planner, Mechanic, Warehouse Manager, Supervisor, GM, System Admin and Field Coordinator — and blank for Access Manager, Driver and Accounting. Both are read from the effective capability set; no endpoint infers them from a role name.

---

## 12. TDD order follows the release plan (PRD §10)

| Release step | Journeys tested first |
| --- | --- |
| R1 step 1 | §10 SM-SPK, §11 capability matrix, FLW-SA-08, FLW-AM-01 to 06, FLW-SA-01 (vehicles, layouts), FLW-PLN-01 (SPK core), FLW-APR-01, FLW-PLN-03, FLW-APR-05, BR-01 to 04, §9 uploads |
| R1 step 2 | SM-STEP with a dummy module, FLW-MEC-07, FLW-PLN-05, 07, 08, 09, FLW-APR-03, the master journey on dummy modules |
| R1 step 3 | FLW-WHM-01 to 05, FLW-FC-05 |
| R1 step 4 | FLW-MEC-01, 02, 08, FLW-PLN-10, FLW-MEC-09 (server side) |
| R1 step 5 | FLW-MEC-03, FLW-WHM-06 to 10, FLW-APR-08, baseline parts of FLW-SA-01 and 03 |
| R1 step 6 | FLW-SA-02, 04, 05, FLW-PLN-02, 04, 06, FLW-MEC-04, 05, FLW-APR-02, 04, 06, 09, FLW-FC-01, 02, 04, FLW-MEC-10, FLW-PLN-11, FLW-PLN-21, FLW-FC-07 (SPK/Report Breakdown group discussion, DEC-192), the full master journey |
| R1 step 7 | FLW-ACC-01 to 03, FLW-DRV-01 to 04, FLW-FC-03, FLW-SA-07, FLW-SA-10, FLW-MEC-06, FLW-MEC-09 (phone), FLW-MEC-11, FLW-MEC-14 (phone group discussion capture and archive, DEC-192) |
| Release 2 | FLW-APR-07, Reports |
