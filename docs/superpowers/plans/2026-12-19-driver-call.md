# Plan E — Driver Call to the workshop (schedule-linked acceptance, Start work, map/geofence): spec/PRD update

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the Driver Call module specification to the PRD, schedule/notification/mobile areas, data model, design, artboards and task backlog — planned day from Schedule, driver accept/reject with optional reschedule request, Start work on the planned day, map/route to the workshop, pause, auto-submit on geofence arrival with manual fallback, location/privacy — as decided in R-50..R-54.

**Architecture:** Documentation-only. New area `docs/prd/areas/4.24-dcl.md` (code DCL) with the Driver Call step module. The planned day comes from the existing `spk_schedule` card; the destination is a Workshop `spk_targets` row with geopoint; the driver accepts before the planned day and presses Start work on that day; location trail reuses/generalises the Mobilisasi trail pattern. Code stays for later phases; this plan only writes the spec/artboards/backlog.

**Tech Stack:** Markdown PRD/spec; static Design Artifact HTML (web + `mobile/`); `next-numbers.mjs`, `build-tasks.mjs`, `check-coverage.mjs --tests`; Node checks; Playwright screenshots.

**Spec:** `docs/superpowers/plans/2026-12-19-workflow-redesign-index.md` R-50..R-54, R-70, R-76, R-77, Global constraints; existing `docs/prd/areas/4.17-sch.md` (REQ-SCH-001..007), `4.5a-mbl.md` (REQ-MBL location-trail pattern), `4.19-ntf.md`, `4.20-mob.md`, `PRD.md` §2, §4, §7, §10.

**Depends on:** Plan B merged (target master/Workshop) and Plan A merged (step settings/gates); existing Schedule requirements. **Expected numbers:** DEC-190; PRD v3.02.

## Global constraints

- Documentation only; no application/web/mobile code, SQL, seed or test written. The Driver phone code is a later backlog task (R1 step 7, TASK-327).
- Binding R-50..R-54. Plan defaults: geofence radius default **100 m**, editable for a Workshop target in the range **50–1000 m**; the planned day is the Schedule card's day in **Asia/Jakarta (WIB)**; a Driver Call step has no stooring fee; evidence is location/geofence + time only; System Admin may act on behalf by existing role rules but the phone flow still needs the Driver app; no new role (Driver already exists).
- New requirement IDs: `docs/prd/areas/4.24-dcl.md` `REQ-DCL-001`..`REQ-DCL-010` + AC-DCL rows; Schedule area additions `REQ-SCH-008`..`REQ-SCH-010` (baseline max 7); Notification matrix rows in 4.19-ntf; Mobile additions in 4.20-mob (next free REQ-MOB); link DEC-190 and ADR-0008; traceability rows for DCL and SCH/mobile updates.
- Do not reuse or contradict the existing Mobilisasi rules: Driver Call is the opposite direction (driver → workshop). It has no stooring fee; workshop destination/geopoint replaces the mechanic's captured location; privacy rule RSK-09/REQ-MBL-005 pattern applies.
- Stage by name; commit per task; stop before PR/merge; records in the final task.

## Review Focus

1. **Acceptance is not Starting** — an accepted step is `Accepted` (not In Progress, no work time); only the accepted Driver pressing `Start work` on the Scheduled day (WIB) enters In Progress. On schedule move or Missed the acceptance is cancelled and the driver must accept again; R-51/R-52 / Task 2 and 3.
2. **Geofence auto-submit only while In Progress** — server validates location/time; Paused or before Start does not submit; the location trail runs only In Progress (pause stops it), stops at Submit, is visible only to Planner/System Admin and access-logged; manual Submit is always available; R-53 / Task 2/3.
3. **No schedule / schedule card moved** — the driver is not notified and cannot Start until a plan day exists; after accept then a move/Missed, the old acceptance is invalid and a new notification is required; R-51 / Task 2/3.
4. **Workshop geodata missing/radius invalid** — a Workshop target without a valid geopoint cannot be chosen; radius 50–1000 m; absent GPS falls back to manual Submit without inventing an arrival; R-50/R-53 / Task 2/4.
5. **Privacy/capability leak** — trail hidden from the SPK document/invoice and other roles; Driver actions follow role/capability rules (not role-name guessing); System Admin proxy is audited and does not remove the need for the Driver app in the field; R-53/R-54/R-77 / Task 2/3 and Task 5.

## File structure and interfaces

| File | Responsibility / change |
| --- | --- |
| `docs/adr/0008-driver-call-schedule-geofence.md` (create) | ADR: Driver Call module, Schedule-driven planned day, acceptance vs Start, geofence auto-submit/manual fallback, location/privacy, mobile. |
| `PRD.md` | §2.4 capability/role notes (Driver executor; System Admin override; no new role), §4 area index link to `4.24-dcl.md`, §5 shared rules for driver call/schedule, §7 UI, §10 release note (mobile step 7), §11 DEC-190 and version bump. |
| `docs/prd/areas/4.24-dcl.md` (create) | REQ-DCL-001..010, AC-DCL rows, rules, screens, tables, flows. |
| `docs/prd/areas/4.17-sch.md` | REQ-SCH-008..010: driver notification on placement/move, acceptance reset on move/Missed, planned-day exposure to Driver Call; amend REQ-SCH-004 alert recipient wording for the driver step. |
| `docs/prd/areas/4.19-ntf.md`, `4.20-mob.md`, `4.5a-mbl.md` | New notification events/matrix rows; Driver mobile screens/actions/permissions; cross-reference (not copy) the Mobilisasi trail pattern. |
| `docs/prd/data-model.md` | `spk_targets.geofence_radius_m` (Workshop, 50–1000 default 100); Driver Call step state fields/table; `spk_schedule`/day link; acceptance reset fields; trail reuse/generalisation; indexes. |
| `specs/design.md` | New §5.50 Driver Call: module contract, states, schedule integration, notifications, geofence server check, trail/privacy, data scope, mobile API. |
| `docs/prd/ui.md`, `ui-action-map.md`, `flows.md`, `tdd-user-journeys.md`, `traceability.md` | Driver Call web/phone controls, flows (schedule→notify→accept/reject→start→pause→arrive/submit), journeys, traceability. |
| `Design Artifact/**` | Add `Design Artifact/steps/DriverCall.html` (web step/verify view) and `Design Artifact/mobile/DriverCall.html` (phone states); update `Design Artifact/spk/SPKDetail.html` for the step, `Design Artifact/schedule/MaintenanceSchedule.html` for driver state, `Design Artifact/settings/SettingsTargets.html` for Workshop geofence; `Design Artifact/index.html`, ui docs. |
| `specs/tools/tasks.source.mjs`, `specs/tasks.md` | Add TASK-326/327; update TASK-612/613 and relevant mobile tasks; regenerate. |
| `specs/CONTEXT.md`, `AGENT_LOG.md`, `AGENT_GUIDE.md`, `FILE_MAP.md`, `DESIGN.md` | Records; relevant sections only. |

**Interfaces produced (names later code tasks/tests reuse):**
- `spk_targets.geofence_radius_m INTEGER NOT NULL DEFAULT 100 CHECK (geofence_radius_m BETWEEN 50 AND 1000)`; required only for kind Workshop; geopoint (lat/lng) required for active Workshop targets (Plan B fields).
- Driver Call step config: `module='Driver_Call'`, allowed target `Vehicle`, executor role Driver (System Admin override per role rules), verifier Planner/System Admin, `step_config` contains `workshopTargetId` (active Workshop target), `geofenceRadiusM` snapshot from the Workshop target at Start (editable by Planner before accept; default 100), instructions general setting; no stooring fee.
- New `driver_call_details(assignment_id PK REFERENCES spk_assignments(id), workshop_id, accepted_by, accepted_at, accepted_for_day date, declined_by, declined_at, decline_reason, reschedule_note, started_by, started_at, paused_total_seconds, arrived_at, arrival_lat, arrival_lng, auto_submitted boolean, submitted_method 'Auto_Geofence'|'Manual', created_at, updated_at)`; `accepted_for_day` must equal the current `spk_schedule.day` for the SPK/submitted step. Every acceptance/rejection/start/pause/resume/arrival/submit event is appended to the step audit/event timeline; previous acceptances remain in the audit. The location trail reuses/generalises the Mobilisasi trail to a step-scoped trail (`assignment_id`), or documents why the existing trail table is already step-scoped; exact existing table name verified in data-model before editing. No location points outside In Progress; pause/resume semantics match the existing location-tracking rule.
- Schedule link: planned day = `spk_schedule.day` for the SPK (existing REQ-SCH; day, WIB); a Driver Call step is `Waiting_For_Schedule` until such a row exists; placement/move/missed of the SPK card triggers the Driver Call notification/reset rules instead of only the Field Coordinator alert. Accepted becomes invalid when the day changes or the card is Missed (`accepted_for_day <> current day` or reset event); driver must accept again. Start is refused outside the current scheduled day, before acceptance, when not the Driver/assigned executor, or if paused? (pause resumes only). 
- States: step's normal assignment state plus driver sub-state: `Waiting_For_Schedule` → `Awaiting_Acceptance` → `Accepted` → `In_Progress` (Start work; pause/resume) → `Submitted` (auto on geofence inside In Progress or manual) → normal `Verified`/completion; rejection stores reason/reschedule request and Planner notification; Planner's action: move the SPK day (Schedule) or reassign driver; acceptance resets. Start work only on scheduled day; map/route opens on Start; auto-submit is server-validated; manual Submit always available during In Progress. Acceptance/Start/arrival events record actors/time.
- Mobile/capability: Driver app notifications (in-app/push) for schedule/placement/move/reset; screens/actions Accept, Reject (reason, optional reschedule request), Start work, Pause, Resume, Submit manual, map; permission Flow: location permission (Expo) asked once with explanation; access per RSK-09; trail visible only Planner/System Admin on verify view/SPK detail, never SPK document/invoice; access log; retention as existing rule. All actions go through the existing executor capability pattern; no role-name-based UI; System Admin override is audited.

## Tasks

### Task 1: ADR-0008, DEC-190 and numbering

**Files:** Create `docs/adr/0008-driver-call-schedule-geofence.md`; Modify `PRD.md` §11 + version; `specs/CONTEXT.md` Resume.

- [ ] **Step 1:** `Select-String -Path PRD.md -Pattern 'DEC-190'` → none; run `node specs/tools/next-numbers.mjs`; record free DEC/PRD version/CONTEXT row.
- [ ] **Step 2:** ADR context: existing Mobilisasi is mechanic→driver; new step is driver→workshop; no workshop master/geopoint; schedule exists but alerts only Field Coordinator; decision R-50..R-54; rejected alternatives (no Schedule link, accept auto-starts, photo/odometer mandatory, geofence without server check, separate role); consequences (new area, schedule/notifications/mobile changes, data fields, tests, mobile later). Add DEC-190 row; bump to expected v3.02.
- [ ] **Step 3:** Verify; commit `docs(adr): Driver Call with schedule and geofence [DEC-190]`.

### Task 2: New area 4.24-dcl requirements and design §5.50

**Files:** Create `docs/prd/areas/4.24-dcl.md`; Modify `PRD.md` §2/§4/§5/§7/§10, `docs/prd/ui.md`, `ui-action-map.md`, `flows.md`, `tdd-user-journeys.md`, `traceability.md`, `specs/design.md` §5.50; `docs/prd/areas/4.3-reg.md` (module registry row, shareable false, vehicle-only allowed target).

- [ ] **Step 1:** Check the new area file does not exist; run `node specs/tools/next-numbers.mjs` not needed again.
- [ ] **Step 2:** Write REQ-DCL-001..010 and AC-DCL rows: 001 module/executor/target/no fee; 002 Workshop master & geospatial/radius; 003 Schedule link/no-schedule waiting; 004 accept/reject + reason + optional reschedule + Planner action/reset; 005 Start work only on planned day after accept; state/sub-states/start-audit; 006 map/route, pause/resume, auto-submit at geofence server validation, manual Submit; 007 location/privacy/trail/RSK-09/access log; 008 verify + Next step opens + completion; 009 notifications (driver and Planner events); 010 time/audit/reporting and System Admin proxy. Add ACs for Review Focus 1–5. Update §2.4 capability/role notes (Driver existing, System Admin override; no new role) and §10 release note (phone screens R1 step 7; web/server/service in the step where specified).
- [ ] **Step 3:** §5.50 design: module contract, state machine/sub-states, schedule linkage and reset rule, geofence evaluation server-side, pause/trail rules, manual fallback, notifications, access rules, data fields, mobile API; add flows/journeys/UI action rows and traceability.
- [ ] **Step 4:** Verify `REQ-DCL-001..010` present; commit `docs(spec): Driver Call module, schedule link and geofence [TASK-326, TASK-327, DEC-190, REQ-DCL-001..010]`.

### Task 3: Schedule, notification, mobile and data-model updates

**Files:** Modify `docs/prd/areas/4.17-sch.md`, `4.19-ntf.md`, `4.20-mob.md`, `4.5a-mbl.md` (cross-ref only), `docs/prd/data-model.md`, `specs/design.md` §5.50, `docs/prd/areas/4.24-dcl.md` table list.

- [ ] **Step 1:** Record existing Schedule alert rows (`REQ-SCH-004`, `007`) and notification matrix rows; grep `spk_schedule`/trail table names in data-model before choosing the reuse name.
- [ ] **Step 2:** Add REQ-SCH-008..010 and ACs: Driver Call executor notified when an SPK with that step is placed on a day; move or Missed cancels acceptance and notifies again; Schedule exposes the day to the Driver Call gate (Start only that day). Amend REQ-SCH-004/007 alert wording so the driver is included only for Driver Call steps and existing Field Coordinator alerts remain. Add notification matrix rows for driver placement/move/reset and Planner reject/reschedule; add mobile requirement rows for phone screens/location permission/actions and RSK-09; cross-ref REQ-MBL-005 pattern without changing Mobilisasi. 
- [ ] **Step 3:** Data model: add `spk_targets.geofence_radius_m`; add `driver_call_details` per Interfaces (fields, checks, index); acceptance invalid if `accepted_for_day` differs from current schedule day; `spk_schedule` link; trail table reuse/generalization; audit/event rows; migration note: existing SPKs unaffected, new step config; no schema code written. Add to §5.50 the exact tables/fields/invariants.
- [ ] **Step 4:** Verify `REQ-SCH-008..010`, `driver_call_details`, `geofence_radius_m` present; commit `docs(spec): Driver Call schedule, notifications, mobile and data [DEC-190]`.

### Task 4: Artboards and visual verification

**Files:** Create `Design Artifact/steps/DriverCall.html`, `Design Artifact/mobile/DriverCall.html`; Modify `Design Artifact/spk/SPKDetail.html`, `Design Artifact/schedule/MaintenanceSchedule.html`, `Design Artifact/settings/SettingsTargets.html`, `Design Artifact/index.html`, `docs/prd/ui.md`, `ui-action-map.md`.

- [ ] **Step 1:** Find the existing mobile folder naming and `SettingsTargets` page; record tokens/layout; verify no existing DriverCall page.
- [ ] **Step 2:** Web step/verify page: Waiting for schedule, Awaiting acceptance, Accepted, In Progress with map/route, Pause/Resume, manual Submit, submitted; verify view shows arrival location/time/trail to Planner/System Admin only. Mobile page: states notification/accept-reject/reason+optional reschedule, accepted for planned day, Start work enabled only on the day, map to workshop, Pause/Resume, arrival auto-submit, manual Submit, location permission explainer. Schedule page shows driver state; SettingsTargets adds Workshop geopoint/radius; SPK detail step row. No logic beyond R-50..R-54.
- [ ] **Step 3:** Render both new pages and changed pages at 1440×900 (mobile page at a phone viewport within the artboard), no console errors; save screenshots and record paths; commit `docs(design): Driver Call web/mobile, schedule and workshop geofence [TASK-326, TASK-327, DEC-190]`.

### Task 5: Backlog and affected tasks

**Files:** Modify `specs/tools/tasks.source.mjs`; regenerate `specs/tasks.md`.

- [ ] **Step 1:** Confirm TASK-326/327 free; run `next-numbers.mjs`.
- [ ] **Step 2:** Add **TASK-326** (`phase: 6`, `Driver Call server/web + schedule notification and acceptance`, req `REQ-DCL-001..010`, `REQ-SCH-008..010`, ids `DEC-190`, `ADR-0008`, tables `driver_call_details`, `spk_targets.geofence_radius_m`, screens DriverCall/SPKDetail/verify/schedule, depends `TASK-320`, `TASK-612`, `TASK-613`, `TASK-205`, `TASK-206`, `TASK-211`, `TASK-318`; scope server/web states, schedule events, notifications, geofence/manual submit/trail, tests) and **TASK-327** (`phase: 7`, `Driver mobile screens: notification, accept/reject, Start work, map/geofence, permissions`, req `REQ-DCL-001..010` mobile actions + the next free `REQ-MOB` ids, ids `DEC-190`, screens mobile DriverCall, depends `TASK-326`, `TASK-704`, `TASK-708`, mobile step 7; scope Expo screens, notification, Expo location permission/foreground+background rules, offline/manual fallback, tests; verify gate/coverage/mobile e2e). Both `done` absent/false.
- [ ] **Step 3:** Update unfinished/existing affected tasks: TASK-612/613 (schedule board/daily job: driver notification, acceptance reset on move/Missed; don't duplicate existing Field Coordinator alerts); TASK-707 (notifications/menu if driver call entry belongs there — inspect the task scope and add only the relevant dependency/requirement), and any driver mobile tasks named by 4.20-mob; add DEC-190 and dependencies TASK-326/327; do not rewrite done tasks. Regenerate tasks.md; run `build-tasks.mjs` + `check-coverage.mjs --tests`; expected `Coverage OK`.
- [ ] **Step 4:** Commit `docs(spec): Driver Call backlog and affected schedule/mobile tasks [TASK-326, TASK-327, DEC-190]`.

### Task 6: Records, steering and verification

**Files:** Modify `specs/CONTEXT.md`, `AGENT_LOG.md`, `AGENT_GUIDE.md`, `FILE_MAP.md`, `WORKFLOW_STANDARDS.md`, `DESIGN.md` (relevant sections).

- [ ] **Step 1:** Audit REQ-DCL-001..010, REQ-SCH-008..010, DEC-190, ADR-0008, TASK-326/327; grep for no new role/vehicle-only target mistakes; check the Schedule alert rule still includes Field Coordinator; grep `TBD` in new text (none).
- [ ] **Step 2:** CONTEXT Resume: plan E complete, DEC-190, next plan `2026-12-19-stock-opname-step.md`; append AGENT_LOG; update AGENT_GUIDE/FILE_MAP/DESIGN.md relevant sections.
- [ ] **Step 3:** Run `next-numbers.mjs`, `build-tasks.mjs`, `check-coverage.mjs --tests`; re-run the content checks from Tasks 2–3; `git status --short` only intended files; commit `docs(spec): Driver Call records and checks [DEC-190]`.
- [ ] **Step 4:** Stop before PR; ask the owner to confirm Plan E and proceed to Plan F.
