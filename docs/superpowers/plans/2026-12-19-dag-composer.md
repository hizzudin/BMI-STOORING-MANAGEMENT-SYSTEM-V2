# Plan A — DAG workflow with per-node AND/XOR/OR junctions, Next step opens, and the Flow/List composer: spec/PRD update

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the PRD, data model, `specs/design.md`, artboards and task backlog specify the full DAG workflow with **per-node Join/Split modes AND/XOR/OR** (default AND; gateway nodes with AND/XOR/OR split/join; XOR/OR automatic conditions and manual decider), multiple start steps, per-step Next step opens, and the Flow/List composer with hover/focus detail and general settings — as decided in the index register R-01..R-17.

**Architecture:** Documentation-only change. The graph is assignment steps + dedicated gateway nodes with typed dependencies. Every node with more than one incoming edge has a join mode (AND default/XOR/OR) and every node with more than one outgoing edge has a split mode (AND default/XOR/OR); gateway nodes are no-work junctions with AND/XOR/OR split or join kinds. New `spk_workflow_edges`, `spk_gateways`, `spk_junction_decisions`, `spk_workflow_events` and new assignment-step columns describe it; XOR/OR branch conditions use a read-only registered field catalogue with structured expressions on the outgoing edges. The composer (Flow and List) edits the same graph. No application code, migration or test is changed.

**Tech Stack:** Markdown PRD/spec/steering; static Design Artifact HTML/CSS; `node specs/tools/next-numbers.mjs`, `next-numbers`-based DEC/PRD version/CONTEXT row, `node specs/tools/build-tasks.mjs`, `node specs/tools/check-coverage.mjs --tests`; Node one-liner checks; Playwright screenshots.

**Spec:** `docs/superpowers/plans/2026-12-19-workflow-redesign-index.md` — Decision register R-01..R-17, R-70..R-72, and Global constraints. Baseline to change: `PRD.md`, `docs/prd/areas/4.2-eng.md`, `4.1-spk.md`, `4.3-reg.md`, `4.8-cr.md`, `data-model.md`, `ui.md`, `ui-action-map.md`, `flows.md`, `tdd-user-journeys.md`, `specs/design.md`, and the existing engine/composer tasks.

**Depends on:** none. **Expected numbers:** DEC-183 and DEC-184; PRD v2.95 and v2.96. Run `next-numbers.mjs` first and use the free values it reports.

## Global constraints

- Documentation only (index Global constraints). No `apps/**`, `packages/**`, SQL, seeds, OpenAPI or application tests.
- Binding decisions: R-01..R-17 (owner) and R-70..R-72 (plan defaults). Do not weaken or re-open them.
- New requirement IDs use the next free numbers: `REQ-ENG-018`…`REQ-ENG-025` in `docs/prd/areas/4.2-eng.md` and `REQ-SPK-018`…`REQ-SPK-023` in `docs/prd/areas/4.1-spk.md` (verified maxima on 2026-12-19: ENG 17, SPK 17). Add matching `AC-ENG-…`/`AC-SPK-…` rows; one traceability row per area; link DEC-183/184 and ADR-0004.
- No new role, capability or permission is invented: the XOR/OR split decider uses the Planner/System Admin capabilities of the existing `spk.*` set as R-04 says; the verifier/executor rules stay as they are. Document the allowed decider role in the junction config (default Planner, System Admin by the role rules).
- The composer must never rely on hover only (R-13); no layout shift; keyboard alternative for every drag action (R-12); no free-form code in conditions (R-05).
- Stage specific files only, commit after each task, stop before PR/merge (owner gates). Update `specs/CONTEXT.md` Resume and `AGENT_LOG.md` in Task 7 only.

> **Approval-label correction (Plan A Task 7 audit, session 2026-12-20).** Where this plan and the decision register first wrote that approval is **T5**, the SM-SPK transition is **T3** (Pending_Approval → Active, PRD §3.2); **T5** is Rejected → Edit and resubmit. The rule is unchanged — at approval every start step opens and is notified — and Task 2 wrote the PRD, REQ-SPK-005, REQ-ENG-023, AC-ENG-028 and ADR-0004 with T3. The two Task 2 lines below are corrected to T3; no other decision changes.

## Review Focus

1. **AND join fed by a conditional branch** — a node with Join `AND` must not receive a branch that can be inactive from an upstream XOR/OR split; the composer/validator must reject or require a different join mode before save; R-06/R-07 / Task 2 acceptance and Task 4 invariant.
2. **Inactive branch in joins/completion** — an XOR/OR split marks non-chosen branches not taken; OR/XOR joins ignore inactive branches and completion excludes them; any other active incoming branch at an XOR join must still resolve for completion; R-06/R-07 / Task 2 acceptance.
3. **Auto conditions ambiguous or missing data** — XOR with two true conditions, OR with zero true conditions, a branch with no condition (always true), and a missing/unavailable field: ambiguous/none is held for the decider and never silently chooses a branch; R-03/R-05 / Task 2 acceptance.
4. **Mode defaults and Next step opens interaction** — a step with several predecessors defaults to Join AND; switching it to XOR/OR changes readiness per R-06; outgoing branches activate per the step's Split mode only when its Next step opens gate is met; mode controls are visible when a node has more than one edge; R-01/R-09/R-14 / Task 2/3/5.
5. **Default branch auto-running or conditional AND split** — a Planner-marked default is only pre-selected for the decider, never an automatic activation; AND splits carry no conditions and activate all branches; R-03/R-04 / Task 2 and Task 4 checks.

---

## File structure and interfaces

| File | Responsibility / change |
| --- | --- |
| `docs/adr/0004-workflow-graph-gateways-composer.md` (create) | Accepted ADR: full DAG + per-node Join/Split AND/XOR/OR + gateway nodes + condition registry + gates + composer; alternatives and consequences. |
| `PRD.md` | §2 roles/capabilities notes (no new role; decider capability), §3 SM-SPK/SM-STEP transitions, §5 business rules (amend BR-05; add gateway rules), §7 UI pointer, §11 DEC-183/184 rows, version bump. |
| `docs/prd/areas/4.2-eng.md` | Add REQ-ENG-018..025, ACs, rules: graph, gateways, conditions, decisions, gates, starts, completion. |
| `docs/prd/areas/4.1-spk.md` | Add REQ-SPK-018..023 for Flow/List, palette/morph, general settings incl. join/split modes, detail overlay, gateway/condition editor; update "(a) Step composer" wording away from sequence-only. |
| `docs/prd/areas/4.3-reg.md`, `4.8-cr.md` | Module contract declares condition fields; CR/amendment rules for gateways/edges/multiple starts; no new route or permission. |
| `docs/prd/data-model.md` | New tables/columns (below) including node modes, gateway kinds, edge branch attributes and junction decisions, constraints, transaction/lock and audit notes. |
| `docs/prd/ui.md`, `ui-action-map.md`, `flows.md`, `tdd-user-journeys.md`, `traceability.md` | UI contract and new controls; flows/journeys for DAG composition and gateways; traceability rows. |
| `specs/design.md` | New §5.43 Workflow graph, gateways and conditions; §5.44 Composer Flow/List, general settings and condition editor; interface contracts, pure decision functions, state changes. |
| `Design Artifact/spk/CreateSPK.html` | Update Flow canvas: palette top-right, drag-to-morph, multi-start, general settings incl. Join/Split mode selectors and badges, AND/XOR/OR gateway diamonds/edges, hover/focus/tap overlay, List toggle. |
| `Design Artifact/spk/WorkflowComposerList.html` (create), `Design Artifact/spk/GatewayCondition.html` (create) | List view (with junction mode badges); gateway/condition editor dialog for AND/XOR/OR and step-node modes. |
| `Design Artifact/index.html` | Link the two new artboards and the updated composer. |
| `specs/tools/tasks.source.mjs`, `specs/tasks.md` | Add TASK-318/TASK-319; update affected unfinished tasks; regenerate tasks.md. |
| `specs/CONTEXT.md`, `AGENT_LOG.md`, `AGENT_GUIDE.md`, `FILE_MAP.md`, `DESIGN.md`, `WORKFLOW_STANDARDS.md` | Records, next plan and the new subsystem's places/tokens; relevant sections only. |

**Interfaces produced (used by later plans):**
- Workflow graph: `spk_assignments` gains `title VARCHAR(150)`, `assignee_id BIGINT NULL REFERENCES users(id)`, `instructions TEXT NULL`, `next_unlock next_unlock_t NOT NULL DEFAULT 'On_Submit'` (`On_Submit|After_Verified`), `join_mode junction_mode_t NOT NULL DEFAULT 'AND'` and `split_mode junction_mode_t NOT NULL DEFAULT 'AND'` (`AND|XOR|OR`); `spk_gateways(id, spk_id, kind junction_kind_t 'And_Split'|'Xor_Split'|'Or_Split'|'And_Join'|'Xor_Join'|'Or_Join', status 'Locked'|'Pending'|'Needs_Decision'|'Done', timestamps)`; `spk_workflow_edges(id, spk_id, from_kind 'Step'|'Gateway', from_id, to_kind, to_id, branch_key, condition JSONB NULL, is_default BOOL NOT NULL DEFAULT false, active BOOL NULL, condition_result BOOL NULL)` — one row per edge, acyclic-unique, branch attributes only for XOR/OR splits; AND splits have no condition; `spk_junction_decisions(id, spk_id, owner_kind 'Step'|'Gateway', owner_id, decider_role, default_branch_key, decided_by, decided_at, decision_source 'Auto'|'Manual'|'Default', condition_snapshot JSONB, active_branch_keys text[], created_at)` — one row per evaluated XOR/OR split (gateway or step node); `spk_workflow_events`/audit rows for every evaluation, decision, join readiness and node event (append-only).
- Decision functions (names to use in `specs/design.md` and later code tasks): `evaluateSplit(ownerKind, ownerId, branches, fieldValues, now)` → `{outcome: 'Active'|'Needs_Decision'|'Ambiguous', activeBranchKeys, reasons}`; `decideSplit(decisionId, branchKeys[], deciderId, source, now)` → active branches; `evaluateJoin(joinMode, incomingStates)` → `'Waiting'|'Ready'`; `nextStepUnlock(step, successor)` → readiness; `readinessLevels(graph)` → integer levels; `validateDag(nodes, edges)` → `{ok, violations}` (cycle, split arity/modes, AND split has no conditions, AND join with conditional input, XOR/OR join inactive handling). The docs define semantics; no code is written here.
- Condition expression shape: `{field: '<namespace>.<key>', op: 'eq'|'ne'|'in'|'not_in'|'gt'|'gte'|'lt'|'lte', value: Json}` or `{all:[expr]}` / `{any:[expr]}` / `{not: expr}`; field registry keys include `spk.*`, `vehicle.*`, `history.*`, `stock.*`, `cost.*`, `step.<module>.<fieldKey>`; missing → predicate false; snapshot only. Document in §5.43 and the module contract.

## Tasks

### Task 1: ADR-0004, DEC-183/184 records, and the baseline gate

**Files:** Create `docs/adr/0004-workflow-graph-gateways-composer.md`; Modify `PRD.md` §11 + version; `specs/CONTEXT.md` (Resume placeholder for this plan).

**Interfaces:** Consumes: index R-01..R-17. Produces: ADR-0004, DEC-183 (graph/gateways/gates) and DEC-184 (composer), and the committed numbering baseline for the plan.

- [ ] **Step 1: Check the baseline is missing.**
  Run: `node -e "const fs=require('fs');const s=fs.readFileSync('PRD.md','utf8');if(s.includes('DEC-183')||s.includes('DEC-184'))process.exit(1);console.log('free')"`.
  Expected: `free`. Then run `node specs/tools/next-numbers.mjs`; record the free DECs/PRD versions/CONTEXT row in the first commit body.
- [ ] **Step 2: Write ADR-0004.** Status "Accepted (2026-12-19, product owner) decisions"; context (sequence-only engine prevents uncertain work, shared steps and new modules); decision = R-01..R-17 summary including per-node AND/XOR/OR join/split modes and AND gateway nodes; rejected alternatives (series–parallel only, edge-only conditions, hover-only, gateway as work step, AND-only implicit junction control); consequences (new tables/columns incl. node modes/edge branches/junction decisions, state changes, composer, shared-step compatibility, verification). Link DEC-183/184, R-01..R-17, §5.43/§5.44.
- [ ] **Step 3: Add DEC-183 and DEC-184 rows** to `PRD.md` §11 with one-sentence decisions and a link to ADR-0004, and bump the PRD version to the two versions reported by `next-numbers.mjs` (expected v2.95/v2.96).
- [ ] **Step 4: Verify and commit.**
  Run: `node -e "const fs=require('fs');const s=fs.readFileSync('PRD.md','utf8');for(const d of ['DEC-183','DEC-184'])if(!s.includes(d))process.exit(1);console.log('present')"`; Expected `present`. Stage ADR, PRD, CONTEXT; commit `docs(adr): DAG workflow, gateways and composer [DEC-183, DEC-184]`.

### Task 2: Engine, junction-mode, gateway and gate requirements (REQ-ENG-018..025)

**Files:** Modify `docs/prd/areas/4.2-eng.md`, `docs/prd/areas/4.8-cr.md`, `PRD.md` §3/§5/§7; Modify `docs/prd/traceability.md`, `specs/design.md` §5.43.

**Interfaces:** Consumes R-01..R-09, R-70; produces the normative REQ-ENG/AC-ENG IDs, SM-SPK/T5/T11/T13 updates, the validation matrix for per-node join/split modes, and the shared-step use (Plan D references REQ-ENG-022/024).

- [ ] **Step 1: Write the failing content check.**
  Run: `node -e "const fs=require('fs');const s=fs.readFileSync('docs/prd/areas/4.2-eng.md','utf8');if(s.includes('REQ-ENG-018')){console.log('present');process.exit(0)}console.error('absent');process.exit(1)"`. Expected: `absent`, exit 1.
- [ ] **Step 2: Add the requirement rows.** Each row has P0/P1, exact EARS SHALL text, artboard link and tables/rules column:
  - `REQ-ENG-018` Workflow graph: nodes (assignment steps + gateways), typed edges, acyclic validation, multiple starts, per-node Join/Split modes `AND` (default)/`XOR`/`OR` (R-01, R-08).
  - `REQ-ENG-019` Junctions and gateways: gateway kinds `AND/XOR/OR split` and `AND/XOR/OR join`; assignment-step join/split modes equivalent to a junction on that node; split/join arity; AND split activates all branches with no conditions; XOR/OR split semantics; inactive branches not taken/final; AND join refuses a potentially inactive incoming branch; OR join waits all active incoming; XOR join waits one active incoming (other active branches still resolve); no work time on gateways (R-01/R-02/R-06).
  - `REQ-ENG-020` Automatic conditions: registry, typed structured expression on outgoing branches of XOR/OR splits only, read-only snapshot when the split node becomes ready, operators, branch with no condition = true, missing field → false, no code/side effects, results logged (R-03, R-05, R-70).
  - `REQ-ENG-021` Manual decisions: decider role default Planner/System Admin for each XOR/OR split (gateway or step node), default branch is only pre-selected, held until decided, one XOR/more OR branches, AND has no decider, final, audit source/decider/time/snapshot (R-04, R-06).
  - `REQ-ENG-022` Next step opens: per-step `On_Submit` default / `After_Verified` optional, applies to all outgoing edges; when its outgoing gate is met, Split mode `AND` activates all branches and `XOR`/`OR` activate chosen branches only; successor Join mode (AND default/XOR/OR) applies; skip satisfies; Return does not re-lock opened successors; sink-hidden; node with one outgoing edge has no split selector (R-09).
  - `REQ-ENG-023` Multiple starts: no-incoming-edge = start; all open at T3 (the approval label; written T5 in the first draft — see the correction note above); runtime start amendment opens immediately and notifies; automatic labels `1a/1b`; replaces "step 1" wording (R-08).
  - `REQ-ENG-024` Graph-aware states/completion: T11 and T13 require every active step in state, every gateway `Done`, and every XOR/OR split decision at a step node resolved; inactive branches excluded; AND-join conditional-input validation blocks save; completion/document/timeline include junction decisions; shared-step slices use the same rules (R-06/R-07; cross-ref Plan D).
  - `REQ-025` Condition-data catalogue contract: registered fields from step forms, SPK attributes, vehicle/history, stock and cost; typed read-only providers; validation at save; no arbitrary query/code (R-05).
  Add AC rows with the exact cases in Review Focus 1–5 (AND join with conditional input rejected; AND split all branches; XOR exactly one; OR all true; XOR two-true held; OR no-true held; branch with no condition true; missing field; XOR/OR join with inactive branch; other active incoming at XOR join still resolves; default branch not auto; After verified holds; Return no re-lock; mode default AND). Add BR row "junction mode controls branch activation/join; default not automatic" and amend BR-05 at every occurrence (grep `BR-05`) to point to REQ-ENG-022.
- [ ] **Step 3: Update `PRD.md` §3** SM-SPK/SM-STEP text: T3 opens all start steps (written T5 in the first draft — see the correction note above); T11 all active steps submitted + all gateways Done; T13 verification + gateways Done + step-node XOR/OR split decisions resolved; inactive branches excluded; a gateway or a step-node split may hold the SPK awaiting `Needs_Decision`; the existing statuses are not replaced. §7/ui and `4.8-cr.md`: plan edits/amendments may add/remove/rewire edges, node modes and gateways only under the existing plan-edit rules; decisions final after split; no new role/permission. §5: add the junction-mode rule and link DEC-183.
- [ ] **Step 4: Add §5.43 to `specs/design.md`**: graph model, node kinds, per-node join/split mode matrix, validations (incl. AND-join conditional input, AND split no conditions, branch default, no condition=true), the pure decision functions listed in Interfaces, readiness algorithm, state matrices, transaction/locking for split decisions, field registry port and expression grammar, audit, examples for the acceptance cases. Add the 4.2 area traceability row update (REQ-ENG-018..025, ACs, tables, rules/machines, flows).
- [ ] **Step 5: Verify and commit.**
  Run: `node -e "const fs=require('fs');const s=fs.readFileSync('docs/prd/areas/4.2-eng.md','utf8');for(let i=18;i<=25;i++)if(!s.includes('REQ-ENG-0'+i))process.exit(1);console.log('eng ok')"`; Expected `eng ok`; grep `BR-05` and confirm every occurrence points to REQ-ENG-022 or is explicitly the old superseded text. Commit `docs(spec): DAG graph, per-node junctions and Next step opens [TASK-318, DEC-183, REQ-ENG-018..025]`.

### Task 3: Composer requirements (REQ-SPK-018..023) and UI/flows

**Files:** Modify `docs/prd/areas/4.1-spk.md`, `docs/prd/areas/4.3-reg.md` (condition fields in module contract), `docs/prd/ui.md`, `ui-action-map.md`, `flows.md`, `tdd-user-journeys.md`, `docs/prd/traceability.md`, `PRD.md` §7; `specs/design.md` §5.44.

**Interfaces:** Consumes R-10..R-17, R-72, R-74; produces REQ-SPK-018..023 + ACs, UI controls/flow IDs, and the composer contract the artboards in Task 5 will depict.

- [ ] **Step 1: Failing content check.** Run `node -e "const fs=require('fs');const s=fs.readFileSync('docs/prd/areas/4.1-spk.md','utf8');if(s.includes('REQ-SPK-018')){console.log('present');process.exit(0)}console.error('absent');process.exit(1)"`; Expected: `absent`, exit 1.
- [ ] **Step 2: Add requirements + ACs.** `REQ-SPK-018` Flow DAG canvas (free acyclic, palette top-right, drag-morph, drop empty = start, drop on arrow = insert, drag header = layout-only move, port = connect/rewire, undo/redo/auto-layout, Esc cancel, keyboard alternatives). `REQ-SPK-019` General settings (Title, executor role(s), optional assignee/unassigned claim, Verified by, Optional, Instructions, Next step opens, and **Join/Split mode selectors** when the node has >1 incoming/outgoing, default AND; module-specific settings; shared/gateway variants per index). `REQ-SPK-020` Simple cards + hover/focus/tap overlay with no layout shift; drag suppresses hover; reduced-motion. `REQ-SPK-021` List view (readiness-level grouping, columns, chips, junction mode badges, Start group, row drag display-only, filters display-only, shared rows). `REQ-SPK-022` Gateway node/editor (kinds AND/XOR/OR split or join; step-node join/split mode; decider role for XOR/OR; branches; condition builder only for XOR/OR splits; default branch; validation incl. AND split no conditions and AND join conditional-input guard; post-run active branch/source display). `REQ-SPK-023` View toggle/sync and keyboard/screen-reader labels; acceptance rows for R-12/R-13/R-15/R-16 incl. touch, focus retention, Esc, overlay at canvas edge, no layout shift, row-drag no dependency change, mode selector default AND and validation messages.
- [ ] **Step 3: UI/flows/journeys.** Update `ui.md`/`ui-action-map.md` with the new controls and the exact artboards (CreateSPK, WorkflowComposerList, GatewayCondition); add planner flow(s) for DAG compose/edit with gateways and executor/verifier journeys in `flows.md`/`tdd-user-journeys.md` (next free FLW/JRN IDs); reference `REQ-SPK-018..023` and `REQ-ENG-018..025`.
- [ ] **Step 4: §5.44 design**: composer state (same plan, dual view), drag/morph interaction states, overlay focus/keyboard rules, list grouping algorithm = `readinessLevels(graph)`, dependency-chip editing, per-node Join/Split selectors (visible >1 edge, default AND), gateway editor validation for AND/XOR/OR split/join, reduced-motion tokens, module contract's condition-field declarations; add traceability rows.
- [ ] **Step 5: Verify and commit.** `node -e "const fs=require('fs');const s=fs.readFileSync('docs/prd/areas/4.1-spk.md','utf8');for(let i=18;i<=23;i++)if(!s.includes('REQ-SPK-0'+i))process.exit(1);console.log('composer ok')"`; Expected `composer ok`. Commit `docs(spec): DAG composer Flow/List and general settings [TASK-319, DEC-184, REQ-SPK-018..023]`.

### Task 4: Data model and design integrity

**Files:** Modify `docs/prd/data-model.md`, `specs/design.md` §5.43/§5.44, `docs/prd/areas/4.2-eng.md` (constraints), `docs/prd/areas/4.3-reg.md` (condition-field columns).

**Interfaces:** Produces exact tables/columns in Interfaces (spk_workflow_edges, spk_gateways, spk_junction_decisions, spk_workflow_events, assignment mode columns), indexes/FKs, the condition-field registry contract and the data invariants Plan D/E/F reference.

- [ ] **Step 1: Write the failing check** for new table names in `docs/prd/data-model.md` (`Select-String ... 'spk_gateways'` empty).
- [ ] **Step 2: Document the tables/columns and constraints** exactly as in Interfaces: one target per assignment step; `next_unlock` default `On_Submit`; `join_mode`/`split_mode` default `AND`; unique edge; no self-edge; cycle validation; gateway kinds AND/XOR/OR split/join arity; `spk_junction_decisions` one per evaluated XOR/OR split (gateway or step node); edge `branch_key`; `condition` JSON Schema only for XOR/OR splits; `condition_snapshot`; `default_branch_key`; `decision_source`; edge `active`/`condition_result`; event append-only; referential rules; concurrent decision idempotency (only one active decision per split node); validation that an AND split has no conditions and an AND join has no potentially inactive incoming edge; deletes only via plan amendments; indexes on `(spk_id)`, `(owner_kind, owner_id)` and edge endpoints; migration/backfill note: existing `spk_assignments` get `next_unlock='On_Submit'`, `join_mode='AND'`, `split_mode='AND'`, no edges → existing plans are converted to a linear chain preserving sequence order (document only; no data code is written). Record that in data-model and design.
- [ ] **Step 3: Update `specs/design.md`** invariants and transaction/lock rules; add the condition field registry contract to 4.3-reg (`declaresConditionFields` etc., with names used by docs), and the module contract table for `next_unlock`/condition fields.
- [ ] **Step 4: Verify** `node -e` reading data-model for all new table names (`spk_workflow_edges`, `spk_gateways`, `spk_junction_decisions`, `spk_workflow_events`) and the mode columns (`join_mode`, `split_mode`); commit `docs(data-model): workflow graph, junction-mode and condition tables [DEC-183, DEC-184]`.

### Task 5: Design Artifact artboards and visual verification

**Files:** Modify `Design Artifact/spk/CreateSPK.html`; Create `Design Artifact/spk/WorkflowComposerList.html`, `Design Artifact/spk/GatewayCondition.html`; Modify `Design Artifact/index.html`; optionally small `DESIGN.md` note for new tokens only if a new token is introduced (reuse existing tokens otherwise).

**Interfaces:** Depicts exactly R-12..R-17 and REQ-SPK-018..023; no new behavior outside the requirements.

- [ ] **Step 1: Check artboard state.** List `Design Artifact/spk/` and confirm the three target paths; record existing rail/card/pill tokens from DESIGN.md (no new tokens unless required).
- [ ] **Step 2: Update `CreateSPK.html`** to show: top-right Steps palette; a dragged card morphing into the full card with general settings; two start steps; a step with Join/Split selectors and an `AND` split example; AND/XOR/OR gateway diamonds with branches (one active/one inactive); a verified-first dotted gate badge; simple-at-rest cards; hover/focus overlay with all general fields incl. Join/Split mode; List toggle. Add the new pages: `WorkflowComposerList.html` (readiness groups START STEPS / NEXT, columns Opens when (all), Feeds into, Next step opens; junction mode badges and gateway rows AND/XOR/OR; SHARED row shown; chip editors), `GatewayCondition.html` (junction kind AND/XOR/OR + split/join, decider role, branches, condition builder for field/operator/value only for XOR/OR, default branch, AND-split no-condition display, validation incl. AND join conditional input). Link them from `Design Artifact/index.html`.
- [ ] **Step 3: Verify rendering.** Serve the Design Artifact using the repo's existing static server; with Playwright at 1440×900 open each of the three pages, assert no console errors, take screenshots into `docs/superpowers/plans/evidence/2026-12-19-a-*.png` (or the plan's evidence path), and check the screenshot shows the key states. Record the paths in the commit body. Do not copy artboard markup into the app.
- [ ] **Step 4: Verify + commit.** `Select-String -Path 'Design Artifact/spk/WorkflowComposerList.html','Design Artifact/spk/GatewayCondition.html' -Pattern 'WorkflowComposerList|GatewayCondition'` and index links; commit `docs(design): DAG composer Flow/List and gateway artboards [TASK-319, DEC-184]`.

### Task 6: Backlog entries and affected unfinished tasks

**Files:** Modify `specs/tools/tasks.source.mjs`, `specs/tasks.md` (generated), `specs/design.md` task map if present, `docs/prd/areas/4.2-eng.md`/`4.1-spk.md` coverage references.

**Interfaces:** Consumes Tasks 2–5; produces TASK-318 and TASK-319 entries and updates existing task scopes/IDs to the new requirements.

- [ ] **Step 1: Confirm IDs are free.** `Select-String -Path specs/tasks.md -Pattern 'TASK-318|TASK-319'` → no output; run `node specs/tools/next-numbers.mjs` and check claims.
- [ ] **Step 2: Add TASK-318** (`phase: 3`, title `Workflow graph, per-node AND/XOR/OR join/split, gateways, conditions, multiple starts, Next step opens`, req `REQ-ENG-018..025`, ids `DEC-183`, `ADR-0004`, `BR-05`, tables `spk_workflow_edges`, `spk_gateways`, `spk_junction_decisions`, `spk_workflow_events`, `spk_assignments`; depends existing engine tasks `TASK-201/202/205/206/210/211`; scope: engine, node modes, junction decisions, conditions, gates, states, tests; verify: repo gate + coverage + tests for AC-ENG cases) and **TASK-319** (`phase: 3`, title `Composer Flow/List, drag-morph, hover detail, general settings, per-node join/split mode and gateway editor`, req `REQ-SPK-018..023`, ids `DEC-184`, `ADR-0004`, depends `TASK-318`, `TASK-207/208/121/125/211`; screens all three artboards; scope UI + keyboard/touch + overlay + list + mode selectors; verify: browser/e2e + artboard comparison). Both `done` absent/false. Fill every field the existing `tasks.source.mjs` entries use.
- [ ] **Step 3: Update affected unfinished tasks.** For each of TASK-306, TASK-307, TASK-308, TASK-309, TASK-310, TASK-311, TASK-315: add `DEC-183` to `ids`, add a dependency on `TASK-318` (and TASK-319 where the task uses the composer) and replace any text that assumes "the next step opens when the previous is submitted" with `REQ-ENG-022`; keep existing REQ ids. Add a note in each done composer task (TASK-207/208/211) only in the plan document's history, not by rewriting history; the supersession is recorded in TASK-319's scope.
- [ ] **Step 4: Regenerate/verify.** Run `node specs/tools/build-tasks.mjs`; run `node specs/tools/check-coverage.mjs --tests`; expected `Coverage OK`. Check `tasks.md` contains both new tasks unchecked. Commit `docs(spec): add DAG/composer backlog and update affected tasks [TASK-318, TASK-319, DEC-183, DEC-184]`.

### Task 7: Records, steering and final verification

**Files:** Modify `specs/CONTEXT.md` (Resume + session row), `AGENT_LOG.md`, `AGENT_GUIDE.md`, `FILE_MAP.md`, `WORKFLOW_STANDARDS.md`, `DESIGN.md` (only where this plan adds a rule/place/token), `docs/prd/history.md` (only retired wording, e.g. "step 1" sequence wording if retired; never delete active history silently).

- [ ] **Step 1: Cross-document audit.** Grep for stale sequence-only assumptions ("only one start", "step 1 opens", "next step after submitted" etc.) and for missing DEC-183/184, REQ-ENG-018..025, REQ-SPK-018..023, ADR-0004, TASK-318/319; record matches and fix only the ones caused by this plan.
- [ ] **Step 2: Records.** CONTEXT Resume: date 2026-12-19, plan A complete, DECs 183/184, next plan `2026-12-19-spk-targets.md`; append session row. AGENT_LOG: files, decisions, checks. Update AGENT_GUIDE/FILE_MAP only for new doc places/tables and WORKFLOW_STANDARDS/DESIGN.md only if the plan adds a process/token.
- [ ] **Step 3: Full verification.** Run `node specs/tools/next-numbers.mjs`, `node specs/tools/build-tasks.mjs`, `node specs/tools/check-coverage.mjs --tests`; run the Node content checks from Tasks 1–4 and artboard render check; grep `TBD` only in the plan's new text (must be none). Confirm `git status --short` lists only intended doc/artboard/task files. Commit `docs(spec): workflow graph and composer records and checks [DEC-183, DEC-184]`.
- [ ] **Step 4: Stop.** Do not open a PR or merge. Report the commit and ask the owner: "Plan A selesai; lanjut Plan B?".

**Backlog entries and task interfaces for Plan D/E/F:** Plan D consumes `REQ-ENG-022/024` (slice unlock/completion), Plan E/F consume the junction/node and Next-step-opens model. Plan D/E/F treat each slice/step as a normal node with the default `AND` join/split unless the Planner selects otherwise. The `spk_assignments` columns and table names above are the stable names these plans must reuse; do not rename them without updating the index.
