# Plan B — SPK targets beyond vehicles: spec/PRD update

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Update PRD, data model, design, artboards and task backlog so an SPK can target a Vehicle, Warehouse, Pool or Workshop with the target master, vehicle-only rules, module eligibility and target-aware documents specified — as decided in R-40..R-41.

**Architecture:** Documentation-only. `spk_targets` is one master for Warehouse/Pool/Workshop with Name, Code, Address, Geopoint, PIC, Active; `vehicles` stays the Vehicle master. `spks` gains `target_type` and nullable `vehicle_id`/`target_id` with a check that exactly one target is present. Module registry rows declare allowed target types; vehicle-only rules/modules are explicitly listed and all other rules say "target" instead of "vehicle". No application code is written.

**Tech Stack:** Markdown PRD/spec; static Design Artifact HTML; `next-numbers.mjs`, `build-tasks.mjs`, `check-coverage.mjs --tests`; Node checks; Playwright screenshots.

**Spec:** `docs/superpowers/plans/2026-12-19-workflow-redesign-index.md` R-40, R-41, R-76 and Global constraints; current `PRD.md`, `docs/prd/areas/4.1-spk.md`, `4.3-reg.md`, `4.13-inv.md`, `4.15-apr.md`, `data-model.md`.

**Depends on:** Plan A merged (graph/gateway concepts present). **Expected numbers:** DEC-185, PRD v2.97.

## Global constraints

- Documentation only; no `apps/**`, `packages/**`, SQL, seeds, tests or OpenAPI changes.
- Binding: R-40, R-41, R-76. No `Other` target type; one target per SPK; supported kinds exactly Vehicle, Warehouse, Pool, Workshop.
- New requirement IDs: `REQ-SPK-024`…`REQ-SPK-029` (next after SPK-023 from Plan A; baseline max 17), `REQ-REG-009` for the module `allowed_target_types` contract. Add ACs and traceability rows; link DEC-185 and ADR-0005.
- Plan default for master administration: a new capability `targets.manage` (Planner, System Admin) for `spk_targets` create/edit/deactivate and `targets.read` for anyone who can view/create an SPK; add both to the §2.4 capability catalogue and every role matrix (Planner/System Admin for manage, all SPK-reading roles for read; do not infer from role name elsewhere). This is the only new permission pair; no other new route/permission.
- Stage by name; commit each task; stop before PR/merge. Update CONTEXT/AGENT_LOG in the final task.

## Review Focus

1. **A vehicle-only rule surviving in a target-neutral requirement** — odometer, downtime, vehicle status, part-item life, per-vehicle cost/report, goods-issue vehicle guard (BR-01/BR-02) must be scoped to Vehicle only or rewritten to the SPK target; R-41 / Task 2 checks.
2. **Two targets on one SPK or none** — DB check and service/validation text must reject both vehicle_id+target_id, neither, and target_type/kind mismatch; R-40 / Task 2/3 acceptance.
3. **Target master deactivation with open SPK** — the requirement must say active targets only for new SPKs, existing SPKs keep resolving; deactivate confirmation lists open SPKs; R-40 / Task 2.
4. **Module palette shows a vehicle-only module for a warehouse SPK** — allowed target types filter the composer and reject server-side on save; R-41 / Task 2 and Task 4.
5. **Document/invoice still prints a vehicle identity for a non-vehicle SPK** — the SPK document/board header shows target title/code; vehicle-only fields omitted; R-76 / Task 3/4.

## File structure and interfaces

| File | Responsibility / change |
| --- | --- |
| `docs/adr/0005-spk-targets-and-master.md` (create) | ADR: polymorphic SPK target with a separate target master; reasons, rejected alternatives (free-text label only, separate Work Order entity). |
| `PRD.md` | §0.7 one-entity wording (SPK still one entity; targets are its subject), §2.4 `targets.manage`/`targets.read`, §3 SM-SPK target notes, §4 index of area new REQs, §5 BR-01/BR-02 target scope, §7 UI, §9 pointer, §11 DEC-185, version bump. |
| `docs/prd/areas/4.1-spk.md` | Add REQ-SPK-024..029, ACs, target-aware creation/validation/documents/migration. |
| `docs/prd/areas/4.3-reg.md` | Add REQ-REG-009 `allowed_target_types` in the module contract; palette eligibility by target; vehicle-only module list. |
| `docs/prd/areas/4.13-inv.md`, `4.14-tyr.md`, `4.6-plc.md`, `4.5-mec.md`, `4.4-stk.md` etc. | Replace vehicle subject with target where the rule is not vehicle-specific; list vehicle-only modules explicitly. |
| `docs/prd/data-model.md` | `spk_targets`, `spks.target_type/target_id`/nullable `vehicle_id`, constraint, other `vehicle_id` occurrences audited and changed where target-neutral; module registry allowed target types. |
| `specs/design.md` | New §5.45 SPK targets and target master: types, checks, module eligibility, permissions, migration, target-aware reads. |
| `docs/prd/ui.md`, `ui-action-map.md`, `flows.md`, `tdd-user-journeys.md`, `traceability.md` | Target selector/master screens, target-aware actions, flows/journeys, traceability row. |
| `Design Artifact/spk/CreateSPK.html`, `SPKDetail.html`, `SPKDocument.html`, `SPKList.html`; New `Design Artifact/settings/SettingsTargets.html`; `Design Artifact/index.html` | Target type/picker; master list/edit; target header and omitted vehicle fields; SPK list target column/filter. |
| `specs/tools/tasks.source.mjs`, `specs/tasks.md` | Add TASK-320; update affected unfinished tasks; regenerate. |
| `specs/CONTEXT.md`, `AGENT_LOG.md`, `AGENT_GUIDE.md`, `FILE_MAP.md`, `DESIGN.md` | Records and relevant pointers only. |

**Interfaces produced:**
- `spk_targets(id, kind target_kind_t 'Warehouse'|'Pool'|'Workshop', code varchar unique not null, name not null, address text, lat numeric(9,6) null, lng numeric(9,6) null, pic_user_id bigint null references users(id), is_active boolean not null default true, vendor_id bigint null references vendors(id) only for kind Workshop when external, created_at, updated_at)`; workshop `vendor_id` is the plan default for internal/vendor distinction; `address`/geopoint required for Workshop; `code`/`name` required for all; `pic_user_id` optional; inactive targets cannot be selected for new SPKs.
- `spks` adds `target_type target_kind_t NOT NULL DEFAULT 'Vehicle'`, `target_id BIGINT NULL REFERENCES spk_targets(id)`, changes `vehicle_id` to nullable; CHECK `(target_type='Vehicle' AND vehicle_id IS NOT NULL AND target_id IS NULL) OR (target_type IN ('Warehouse','Pool','Workshop') AND target_id IS NOT NULL AND vehicle_id IS NULL)`; FK/trigger kind = target_type; index `(target_type, target_id)`.
- Module contract field `allowed_target_types target_kind_t[] NOT NULL` (module registry/`assignment_modules`); composer palette filters; server validates step module/target. Required explicit classification in docs: Vehicle-only modules = Mobilisasi, Driver Call, tyre placement, part replacement (and any other module whose action is physically on a vehicle — audit all module areas and record each in a table in 4.3-reg). All other modules are allowed for targets as their own contract permits (Stock Opname/Transfer require Warehouse per Plan C/F; Stock source warehouse noted there).
- Other `vehicle_id` occurrences are audited with a grep list in the docs. Tables that identify the subject of the SPK work use `target_type`/`target_id` (or the SPK link); `goods_issues` adds `target_type` and nullable `vehicle_id` becomes a generated/derived guard only for Vehicle SPKs; vehicles' technical data stays in `vehicles`. Document every changed column in data-model (exact names may be chosen there as long as the docs and later plans share them; Plan C/D reference `goods_issues.target_type/target_id`).

## Tasks

### Task 1: ADR-0005 and DEC-185

**Files:** Create `docs/adr/0005-spk-targets-and-master.md`; Modify `PRD.md` §11 + version; `specs/CONTEXT.md`.

- [ ] **Step 1:** Prove absence: `Select-String -Path PRD.md -Pattern 'DEC-185'` → no output; run `node specs/tools/next-numbers.mjs`; record free DEC/PRD version/CONTEXT row.
- [ ] **Step 2:** Write ADR-0005 (context: SPK is vehicle-bound in `spks.vehicle_id`, BR-01/02, Goods Issue, vehicle reports; decision R-40/R-41; rejected: free-text target only, separate non-vehicle Work Order entity, nullable vehicle without a target master; consequences: target master, check constraint, module eligibility, permission pair, migrated Vehicle SPK, document/report changes). Add DEC-185 row and bump version to expected v2.97.
- [ ] **Step 3:** Verify `DEC-185` in `PRD.md`; commit `docs(adr): SPK targets and target master [DEC-185]`.

### Task 2: PRD requirements (REQ-SPK-024..029, REQ-REG-009), rules, states and UI text

**Files:** Modify `docs/prd/areas/4.1-spk.md`, `4.3-reg.md`, `4.13-inv.md`, `4.14-tyr.md`, `4.6-plc.md`, `4.4-stk.md`, `4.5-mec.md`, `4.15-apr.md` (as their rules reference vehicle); `PRD.md` §0.7/§2/§3/§4/§5/§7; `docs/prd/ui.md`, `ui-action-map.md`, `flows.md`, `tdd-user-journeys.md`, `traceability.md`; `specs/design.md` §5.45.

**Interfaces:** Consumes R-40/R-41/R-76; produces all target requirement IDs and the module eligibility table used by Plan D/E/F.

- [ ] **Step 1:** Failing check: `Select-String -Path docs/prd/areas/4.1-spk.md -Pattern 'REQ-SPK-024'` → none.
- [ ] **Step 2:** Write rows/ACs:
  - `REQ-SPK-024` SPK target types & selection: exactly one target; Vehicle/Warehouse/Pool/Workshop; one target per SPK; target selection in Create SPK; target label in banner/list/detail; changing target allowed only by the existing draft/edit rules; no vehicle_id for non-vehicle.
  - `REQ-SPK-025` Target master: fields Name, Code, Address, Geopoint, PIC, Active; unique code; active-only selection; deactivation lists open SPKs and keeps historical resolution; Vendor link optional for external Workshop; CRUD permission pair from Global constraints; audit.
  - `REQ-SPK-026` Target-aware requirements: scope lock BR-02, goods issue/Stock/Part Purchase/Mechanic/DocStep/completion/invoice/SPK document use target not vehicle; target-neutral rules; validation of target kind vs module.
  - `REQ-SPK-027` Vehicle-only rules/fields: odometer, downtime/status, part-item life, per-vehicle cost/reports, vehicle guard; omitted for non-vehicle targets; vehicle-specific modules listed; no vehicle status on other targets.
  - `REQ-SPK-028` Module eligibility: module registry `allowed_target_types`; palette filtering and server rejection; target-type-specific module availability table.
  - `REQ-SPK-029` Migration & compatibility: existing SPKs are `target_type='Vehicle'`; old client/API contract keeps vehicle SPK behavior; reports that filter by vehicle ignore non-vehicle SPKs unless target filter.
  - `REQ-REG-009` module contract declares `allowed_target_types` and composer eligibility. ACs for the Review Focus cases (two targets rejected; mismatch rejected; inactive target; vehicle-only module on Pool rejected; warehouse SPK document shows code/name and no plate/odometer).
  Amend BR-01/BR-02 every occurrence so the subject is "the SPK's target" (vehicle technical scope unchanged for Vehicle); add target rule in §5; update §2.4 capability catalogue/role matrix (`targets.manage` Planner+System Admin; `targets.read` all roles with SPK read) and §3 state notes (target does not change SM-SPK).
- [ ] **Step 3:** §5.45 `specs/design.md`: target types, selection validation, exact check constraint, module eligibility, target-aware ports/snapshots, migration, permissions, target master lifecycle. Add traces.
- [ ] **Step 4:** Verify IDs: `node -e "const fs=require('fs');const s=fs.readFileSync('docs/prd/areas/4.1-spk.md','utf8');for(let i=24;i<=29;i++)if(!s.includes('REQ-SPK-0'+i))process.exit(1);console.log('targets ok')"`; expected `targets ok`. Commit `docs(spec): SPK target types, master and eligibility [TASK-320, DEC-185, REQ-SPK-024..029]`.

### Task 3: Data model and the vehicle-id audit

**Files:** Modify `docs/prd/data-model.md`, `specs/design.md` §5.45, `docs/prd/areas/4.1-spk.md`/`4.3-reg.md` table lists.

- [ ] **Step 1:** Run and record a grep list of `vehicle_id` across `docs/prd/data-model.md` and areas, and of "vehicle" in vehicle-neutral requirements; expected: a written audit table in the task note with each occurrence classified Vehicle-only / target-neutral / stock subject.
- [ ] **Step 2:** Add `spk_targets` and `spks` columns/check/index exactly as Interfaces; add `allowed_target_types` to the module registry; audit and update every table whose vehicle column describes the SPK subject (including `goods_issues.target_type/target_id`; `spk_parts`, `spk_services`, `stock_cards` consumer link as the grep shows). Do not add warehouse quantities here (Plan C). Document the target master permission rows and audit table.
- [ ] **Step 3:** §5.45 invariants and migration notes: default Vehicle; invalid combinations refused at DB/service; kind mismatch refused; deactivation; no target change after approval except existing amendment rules.
- [ ] **Step 4:** Verify `spk_targets` and `allowed_target_types` present in data-model; commit `docs(data-model): SPK target master and target-aware references [DEC-185]`.

### Task 4: Artboards and target master UI

**Files:** Modify `Design Artifact/spk/CreateSPK.html`, `SPKDetail.html`, `SPKDocument.html`, `SPKList.html`; Create `Design Artifact/settings/SettingsTargets.html`; Modify `Design Artifact/index.html`, `docs/prd/ui.md`, `ui-action-map.md`.

- [ ] **Step 1:** Inspect the four SPK artboards and record where the vehicle plate/odometer/brand appears; select the target picker placement in CreateSPK; use existing tokens/components.
- [ ] **Step 2:** Update artboards: target type selector + target picker + links to SettingsTargets on CreateSPK; target header/code on list/detail; SPKDocument target header and omitted vehicle fields for a Warehouse example; create SettingsTargets (table of targets with kind, code, name, address, geopoint, PIC, active, add/edit dialog, deactivate dialog listing open SPKs); show vehicle-only fields only for Vehicle. No new logic beyond requirements.
- [ ] **Step 3:** Render via existing static server + Playwright at 1440×900; assert no console errors; screenshot paths recorded; update index. Commit `docs(design): SPK target picker, master and target-aware documents [TASK-320, DEC-185]`.

### Task 5: Backlog TASK-320 and affected unfinished tasks

**Files:** Modify `specs/tools/tasks.source.mjs`; regenerate `specs/tasks.md`.

- [ ] **Step 1:** Confirm `TASK-320` free; run `next-numbers.mjs`.
- [ ] **Step 2:** Add **TASK-320** (`phase: 3`, title `SPK targets and target master (Warehouse/Pool/Workshop/Vehicle)`, req `REQ-SPK-024..029`, `REQ-REG-009`, ids `DEC-185`, `ADR-0005`, permissions `targets.manage`, `targets.read`, tables `spk_targets`, `spks`, module registry, screens SettingsTargets/CreateSPK/SPKDetail/SPKDocument/SPKList; depends `TASK-318`, `TASK-319`; scope: target master CRUD, target picker, validation, module eligibility, target-aware docs/reads, migration tests; verify: `gate` + coverage + tests incl. two-target/mismatch/inactive/deactivation/Vehicle-only module cases).
- [ ] **Step 3:** Update unfinished tasks: TASK-306, TASK-309, TASK-310, TASK-311, TASK-315 (add DEC-185 and `TASK-320` dependency where the task creates/uses an SPK/vehicle link; replace vehicle-only wording where target-neutral). Check all unfinished TASK-306..315 still reference their original REQ; do not alter historical done tasks (TASK-121/125 etc.); record supersession in TASK-320 scope. Regenerate `tasks.md`; run `node specs/tools/build-tasks.mjs` and `node specs/tools/check-coverage.mjs --tests`; expected `Coverage OK`.
- [ ] **Step 4:** Commit `docs(spec): add SPK target backlog and update affected tasks [TASK-320, DEC-185]`.

### Task 6: Records, steering, verification

**Files:** Modify `specs/CONTEXT.md`, `AGENT_LOG.md`, `AGENT_GUIDE.md`, `FILE_MAP.md`, `DESIGN.md` (relevant sections).

- [ ] **Step 1:** Audit `REQ-SPK-024..029`, `REQ-REG-009`, DEC-185, ADR-0005, TASK-320 across PRD/areas/traceability/tasks; grep remaining `vehicle_id` occurrences and confirm each is classified; grep `TBD` in new text (none).
- [ ] **Step 2:** Append CONTEXT/AGENT_LOG: plan B complete, DEC-185, next plan `2026-12-19-warehouse-transfer.md`; update AGENT_GUIDE/FILE_MAP/DESIGN.md only for the new target master and permission pair.
- [ ] **Step 3:** Run `node specs/tools/next-numbers.mjs`, `node specs/tools/build-tasks.mjs`, `node specs/tools/check-coverage.mjs --tests`; re-run the Task 2 and Task 3 content checks; `git status --short` shows only intended docs/artboards/tasks; commit `docs(spec): SPK target records and checks [DEC-185]`.
- [ ] **Step 4:** Stop; ask the owner to confirm Plan B and proceed to Plan C.
