# TASK-319 DAG composer and after-run workflow overview: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the approved DAG workflow composer for `CreateSPK` (Flow/List of one unsaved plan, drag-morph palette, detail overlay and general settings, per-node join/split modes, structured gateway/condition editor, undo/redo/auto-layout, keyboard/touch alternatives, preset linear adaptation) plus the held-split `Decide…` form and the read-only DAG workflow overview on `SPKDetail`/`SPKDetailVerify`.

**Architecture:** TASK-318 already ships the pure rules in `@bmi/shared` (`validateDag`, `readinessLevels`, `validateCondition`, `decideSplit`, `stepLabels`) and the DAG plan save/read contract in `apps/api`. TASK-319 is a client editor over that existing contract. A new `apps/web/components/spk/composer/` owns the plan draft, edits, undo/redo, layout, validation adapter and rendering for both Flow and List. `CreateSpk` sends the whole plan (`steps`, `gateways`, `edges`) through the existing save/submit path; `SpkDetail`/`SPKDetailVerify` render the read-only `SpkDetail.workflow` read model with an after-run overlay. No new route, capability, permission, enum, state, or migration is introduced.

**Tech Stack:** pnpm + Turborepo TypeScript monorepo, Next.js 16 React client components, `@bmi/shared` Zod graph/condition schemas, NestJS API and generated `@bmi/api-client`, Vitest + Testing Library, Playwright, PostgreSQL.

**Spec:** `specs/design.md` §5.44 (DEC-184, ADR-0004, R-10..R-17, R-72, R-74, R-21/R-22/R-25/R-29/R-30/M5, DEC-199 after-run overview), §5.43 runtime semantics, §5.11 timeline; `specs/tasks.md` TASK-319; REQ-SPK-018..023, REQ-ENG-024 and AC-SPK-007..019 plus AC-ENG-013/021/022/027/029/030 and AC-REG-004/006; `docs/prd/areas/4.1-spk.md`, `4.2-eng.md`, `4.3-reg.md`; `docs/prd/data-model.md` §9.6; `docs/prd/ui.md` and `ui-action-map.md` for CreateSPK, WorkflowComposerList, GatewayCondition, SPKDetail, SPKDetailVerify; `docs/prd/flows.md` FLW-PLN-12/14/FLW-MEC-12; `specs/tdd-user-journeys.md`; the three artboards.

## Global Constraints

- Fresh branch `feat/phase3-task319-dag-composer` from `origin/main`; the released old `feat/phase3-task319-workflow-composer` branch/worktree is never read or reused (D4). Design/plan/contracts are approved through DEC-184/DEC-199/DEC-206; do not reopen settled spec decisions.
- Only TASK-319 scope. No revision DAG composer (`CreateSPKRevision`, TASK-611), no targets/warehouses (TASK-320/321), no new role/capability/permission/status/enum, no migration and no new endpoint. `CreateSPKFromAlert`, `CreateSPKFromReport`, `CreateSPKRevision` keep the ordered composer.
- One plan is the source of truth. Flow/List toggle changes only `view`; edits apply once and sync both views and undo/redo. Layout, overlay, drag and view state are never sent as graph data or persisted as plan fields.
- The composer writes plan columns only; it never writes `active`, `condition_result`, gateway `status`, decisions, events or `superseded_at`. Runtime labels come from the existing read model.
- Cleanup (M5) is mandatory on every edge/node removal and mode change: a single-successor edge carries no branch attributes; `split_mode/join_mode` return to `AND` when fewer than two edges remain; explicit `AND` split clears conditions/defaults/decider/default key but keeps `branch_key`; changing a gateway away from XOR/OR split applies the same cleanup.
- The gateway `Save gateway` validates node-local fields only and may add an unconnected draft diamond; full graph validation (`GATEWAY_ARITY`, cycles, duplicates, modes, conditions) runs on Save draft / Submit and blocks persistence with nothing written.
- `Decide…` is shown only on a held split whose `allowedActions` includes `decide`; it opens the decision form with kind, branch results, snapshot context and default preselect only (XOR radio exactly one; OR checkboxes at least one). Confirm calls the existing decide route; finality and the exact 409 message are respected; Cancel/Esc changes nothing.
- After-run overview uses the existing `SpkDetail.workflow` read model only; no new API or migration for DEC-199. A non-linear saved graph replaces `StepTracker`; a legacy linear chain keeps `StepTracker`. The overview has no edit controls.
- UI text is English; times use WIB through `spk-format`; no new PII. Reuse existing tokens/CSS and reduced-motion rules; every state is text-labelled, accessible names include node/edge/state, focus/live-region/Esc rules follow §5.44; touch targets ≥44 px.
- TDD first with titles beginning with the AC/REQ/DEC ID. Keep existing tests green. Stage files by name; never commit `.impeccable/`, `HANDOFF_PROMPT.md`, `PRD-MANUSIA.md`, `docs/handoff/`, `.data/`, screenshots not requested by the plan, or unrelated main-worktree edits.

## Review Focus

1. **One draft, two views** — edit in Flow, switch to List, edit a dependency chip, Undo twice, switch back: same graph, same history, no refetch; layout is not persisted. [Tasks 2, 4, 5]
2. **Cleanup and validation** — remove an edge down to one/branchless; explicit AND switch with conditions; unconnected draft gateway; XOR/OR with decider/default; every violation message and focus target. [Tasks 2, 3, 6]
3. **Save/submit payload** — the whole plan is sent; presets build a linear chain with AND/On_Submit/defaults; Save as preset is refused for gateway/branch plans; read-only never writes; a refused plan persists nothing. [Task 6]
4. **Condition builder safety** — no script, textarea, free-form expression or code editor; only the typed registry, allowed operators, limits and structured rows/groups; node-local Save keeps invalid input open. [Task 3]
5. **Decide and after-run** — held-only Decide for allowed deciders, exact arity/default/manual/409 behavior; runtime status and active/not-taken labels in both views; non-linear overview replaces StepTracker while legacy linear keeps it; no edit controls or runtime writes. [Tasks 7, 8]
6. **Regression** — CreateSPK linear creation and presets, SPKDetail/Verify, CompletionReview, SPKDocument and existing TASK-318/TASK-319 decision paths stay green. [Tasks 6, 9]

## File Structure

| Area | Files | Responsibility |
| --- | --- | --- |
| Shared contract | `packages/shared/src/workflow/conditions.ts` (wire schema if absent), `packages/shared/src/schemas/spks.ts`, tests | Expose the typed condition catalogue (`conditionFields: ConditionField[]`) in `SpkFormOptionsResponse`; validate it; no new endpoint. |
| API options | `apps/api/src/core/spk/spk-service.ts`, `apps/api/src/ports/*` if needed, integration test | Build options.conditionFields from core providers + module declarations (reuse `planFor` registry logic), regenerate client through `pnpm gen:client`. |
| Composer model | `apps/web/components/spk/composer/{types,model,state,validation}.ts` + tests | Draft plan types, defaults, pure edit operations, cleanup, undo/redo history, layout/readiness grouping, adapter to shared validation, serialization. |
| Flow UI | `apps/web/components/spk/composer/{WorkflowComposer,FlowCanvas,NodeCard,EdgeLayer,DetailOverlay,GeneralSettings}.tsx` + tests | Flow canvas, palette drag/morph, insert/rewire/move/connect, auto-layout, keyboard alternatives, overlay, general settings, join/split selectors. |
| List UI | `apps/web/components/spk/composer/{ListView,DependencyChips}.tsx` + tests | Readiness groups, row/card vocabulary, badges/chips, display-only drag/move, filters/grouping, dependency editor. |
| Gateway UI | `apps/web/components/spk/composer/{GatewayDialog,ConditionBuilder,conditionText}.tsx` + tests | Kind/direction, decider/default, structured condition rows/groups, preview, limits, validation messages, node-local Save. |
| Decision UI | `apps/web/components/spk/composer/{DecideDialog,DecisionDetails}.tsx` + tests | Held-split dialog (XOR/OR arity, default preselect, snapshot/branch results, 409 finality), calls existing decide route. |
| CreateSPK | `apps/web/components/spk/CreateSpk.tsx`, `StepComposer.tsx` (kept for other screens), preset/save panels, tests | Swap CreateSPK to the DAG composer; plan payload; linear preset adaptation; Save as preset gate; save/submit validation; read-only. |
| Detail overview | `apps/web/components/spk/{SpkDetail,StepTracker,workflow-format}.tsx/.ts`, tests | Read-only DAG overview from `SpkDetail.workflow`, runtime overlay, Decide entry, StepTracker fallback for legacy linear. |
| Artboards/flow | `Design Artifact/spk/{CreateSPK,WorkflowComposerList,GatewayCondition,SPKDetail,SPKDetailVerify}.html`, `apps/web/e2e/{workflow-composer,workflow-decide,workflow-run}.spec.ts` | Refresh artboards to the approved §5.44/DEC-199 variants; E2E for FLW-PLN-12, FLW-PLN-14, FLW-MEC-12; recapture QA evidence. |
| Records | `specs/evidence/TASK-319.tdd.md`, `specs/CONTEXT.md`, `AGENT_LOG.md`, `specs/tools/tasks.source.mjs` if scope notes change | RED/GREEN evidence, gates, QA screenshots, session rows. |

---

### Task 1: Expose the typed condition catalogue to the composer

**Files:** `packages/shared/src/workflow/conditions.ts`, `packages/shared/src/schemas/spks.ts`, `apps/api/src/core/spk/spk-service.ts`, an API integration test in `apps/api/test/integration/spk/create-spk.test.ts` or a small new options test, generated `packages/api-client` via `pnpm gen:client`.

- Add a Zod wire schema for `ConditionField` if needed and `conditionFields: z.array(ConditionFieldSchema)` to `SpkFormOptionsResponseSchema`.
- In `SpkService.options`, return the union of `gateways.conditionsRegistry.list()` and every module's declared fields from the catalog, using the same merge as `planFor` (dedupe by key, provider `'step'` for declarations). Preserve existing vehicles/modules/allowedActions.
- Red test: options returns core fields + declared module fields with type/operators/enum metadata; an empty module list still returns core fields. Regen client with `pnpm gen:client`; never hand-edit.
- **Verify:** focused API integration test + shared schema test + `pnpm check:client`.

### Task 2: Pure composer model, edits, cleanup, undo/redo and validation adapter

**Files:** new `apps/web/components/spk/composer/{types,model,state,validation}.ts` and co-located tests.

- Define stable node/edge keys and `ComposerPlanDraft` shapes aligned with the existing `SpkRequest` fields (`ComposerStep`, gateways, edges); implement from-a-step/gateway defaults, from-saved-plan hydrate, and serialization to the existing save payload.
- Implement pure operations: add step at start/after node/on edge (insert split preserves branch attributes on split→new edge), add unconnected gateway, remove node/edge, add/connect/rewire edge, change join/split mode with M5 cleanup, change gateway kind with cleanup, edit general settings, undo/redo stacks, layout moves (no dependency changes), auto-layout positions by readiness level.
- Validate with shared `validateDag`/`validateCondition` (plus gateway arity) and map violations to the node/edge/summary; expose `readinessGroups(plan)` using `readinessLevels` and step labels.
- Tests: defaults, insertion/rewire/removal, every M5 cleanup case, undo/redo including layout, validation mapping, parallel same-level grouping. Titles start with AC-SPK/AC-REG IDs.
- **Verify:** `pnpm --filter @bmi/web test` targeting composer model tests.

### Task 3: Gateway editor and structured condition builder

**Files:** new `apps/web/components/spk/composer/{GatewayDialog,ConditionBuilder,conditionText}.tsx` + tests.

- Build the dialog over the approved `GatewayCondition` variants: kind+direction, XOR/OR decider role (`Planner or System Admin` label mapping to stored role), optional single default branch, structured condition rows/groups (`all`/`any`/`not`), typed field/operator/value controls from the options catalogue, branch preview in words, limits.
- Node-local `Save gateway`: validate then apply to draft; a new gateway is an unconnected draft diamond; errors show at the field/branch and summary, focus first invalid, apply nothing. `AND` shows no conditions/decider/default. No script/textarea/code editor/free-form path.
- Tests for AC-SPK-014/015: kinds/direction, default branch preselect only, operators by type, wrong type/operator/unknown field messages, limits, AND cleanup, node-local save vs plan-save arity, focus and keyboard.
- **Verify:** component tests + no code-input static check.

### Task 4: Flow canvas, palette drag/morph, detail overlay and general settings

**Files:** new `apps/web/components/spk/composer/{WorkflowComposer,FlowCanvas,NodeCard,EdgeLayer,DetailOverlay,GeneralSettings}.tsx` + tests/CSS.

- Flow canvas renders diamonds/steps/edges from the draft with readiness-level layout; top-right palette with offered modules and `Add gateway`; pointer/touch drag preview; empty-canvas/arrow drop targets; move via header/grip or `Move…`; port connect and arrow-end rewire; Esc/outside cancel; Undo/Redo/Auto-layout toolbar; keyboard/touch actions (`Add after`, `Connect to…`, `Move…`, `Remove`) and polite live region/focus retention.
- Detail overlay opens on hover/focus/tap and closes on leave/Esc/outside; renders above without layout shift, flips inside canvas; suppressed while dragging. General settings: Title, executor subset, assignee/unassigned, verifier, Optional (not shared), Instructions, next unlock (hidden on sink), Join/Split selectors and XOR/OR branch controls; module-specific fields stay registry-driven.
- Tests: AC-SPK-007..011/017 over real interaction (palette morph both targets, cancel, connect/rewire invalid/valid, overlay open/close/no shift/drag suppression, defaults/title/roles/assignee/verifier/Optional/instructions/next-unlock, visibility of selectors, keyboard/focus/reduced-motion/44px target).
- **Verify:** focused component tests.

### Task 5: List view, readiness groups, dependency chips and display controls

**Files:** new `apps/web/components/spk/composer/{ListView,DependencyChips}.tsx` + tests.

- Render all steps + gateways grouped by `readinessLevels`: `START STEPS` then level headers; step row badges/chips, gateway kind/status/active branches, shared row variant if data reaches it; `Opens when (all)`, `Feeds into`, `Next step opens`, `Verified by`; `— none · start step`, `End/Completion`, `FINAL STEP`.
- Dependency chip `＋` opens the structured dependency editor (same operations as connect/rewire; step predecessor gate applies to all its outgoing edges); regroup after edit and keep focus. Display-only row drag/Move within group only; refuse crossing; palette drop on start group adds start step; Filter/Group by are display-only.
- Tests: AC-SPK-012/013 and regrouping/focus/chip edits/mode visibility/shared/gateway rows.
- **Verify:** focused component tests.

### Task 6: CreateSPK integration, persistence and linear preset adaptation

**Files:** `apps/web/components/spk/CreateSpk.tsx`, `SavePresetPanel.tsx`, `StartFromPresetDialog.tsx`, `create-spk.test.tsx`, `create-spk-presets.test.tsx`, new `workflow-composer.integration.test.tsx`.

- Replace the linear `StepComposer` in `CreateSpk` with the new `WorkflowComposer`; keep existing header fields, checks, save/submit/approval/notification flows. Hydrate from saved SPK graph/read model, send `steps/gateways/edges` (and node/edge plan fields) on create/save/submit; no layout/overlay state in the payload.
- Apply presets through `startFromPreset` → linear chain with AND modes, On_Submit unless stored, default general settings; Save as preset offered only when no gateway and every node at most one in/out; refuse with message and write nothing otherwise. Keep preset test regressions and R25 behavior.
- Wire validate-on-save/submit: any `validateDag`/condition violation blocks persistence, keeps typed input, shows violations at node/edge/summary; read-only path disables writes. Read-only saved plan after approval renders runtime state later from Task 8 read model.
- Tests: AC-SPK-014/015/016 + AC-REG-004/006 + existing CreateSPK suite; API payload shape against TASK-318 save endpoint; preset linear/refusal; refused save leaves DB unchanged.
- **Verify:** focused web tests + existing API `create-spk` integration; `pnpm check:client` if Task 1 changed schema.

### Task 7: Held-split decision form in composer and detail after-run state

**Files:** new `apps/web/components/spk/composer/{DecideDialog,DecisionDetails}.tsx`; `apps/web/lib/spks-api.ts`/`api-client` decide call if needed; tests.

- Runtime overlay in Flow and List from the saved/read detail: gateway status, branch Active/Not taken with condition result, source Auto/Manual/Default, decider/time, held Needs_Decision and snapshot; no runtime writes or decision editing in the composer.
- `Decide…` only on a held split with allowedActions `decide`; opens dialog with kind/node, branches/condition results/snapshot, XOR radio exactly one / OR checkboxes at least one, default pre-selected only, exact arity copy, Confirm calls the existing decide route with Idempotency-Key, Cancel/Esc closes; 409 shows “already decided or superseded — reload” and changes nothing; focus/Esc/keyboard/touch.
- Tests: AC-SPK-016/018/019; Mock API decide success Default/Manual, wrong arity, 403, 409; runtime read-only labels; no Decide on decided/superseded/unauthorized.
- **Verify:** focused component tests + existing TASK-318 decision API tests untouched.

### Task 8: Read-only DAG overview on SPKDetail and SPKDetailVerify

**Files:** `apps/web/components/spk/{SpkDetail.tsx,StepTracker.tsx,workflow-format.ts}` + new `workflow-overview*` component/tests.

- Build overview from `SpkDetail.workflow` only: step/gateway nodes, directed branches, statuses, active/not-taken, gateway kind/status, held decisions with decider/default/source/time/snapshot/live state; reuse composer Flow/List visual vocabulary read-only (no drag, palette, connect/rewire/mode/gateway edits).
- Use overview in place of `StepTracker` when the saved graph is non-linear (gateway, branch or multiple starts); legacy linear keeps `StepTracker`. Render held-split Decide only when `allowedActions` includes `decide`; opens the shared DecideDialog from Task 7; decided/superseded read-only; inactive branches never shown as required work.
- Tests: AC-SPK-016/018 and DEC-199 overview component tests; legacy linear fallback; SPKDetailVerify using same component path; regression `spk-detail.test.tsx`.
- **Verify:** focused web tests + existing detail tests.

### Task 9: Artboards, E2E flows and visual QA

**Files:** `Design Artifact/spk/{CreateSPK,WorkflowComposerList,GatewayCondition,SPKDetail,SPKDetailVerify}.html`; `apps/web/e2e/{workflow-composer,workflow-decide,workflow-run}.spec.ts` (+ helpers); QA screenshots under `docs/superpowers/plans/evidence/task319/` or the project evidence location.

- Refresh the three composer artboards and SPKDetail/Verify for the approved pending/decision variants and read-only overview; keep DESIGN.md tokens.
- E2E one spec per flow: FLW-PLN-12 compose DAG Flow/List, save/submit/approve; FLW-PLN-14 verify/held split/Decide XOR+OR/default/409/finality; FLW-MEC-12 run DAG with gateways and overview; legacy golden path and preset flows regression.
- Run `qa` at 1440×900 on CreateSPK, WorkflowComposerList, GatewayCondition, SPKDetail, SPKDetailVerify; compare to artboards; record console errors/screenshots.
- **Verify:** affected E2E specs green; QA notes and screenshots recorded.

### Task 10: Gates, evidence and records

- Run shared/web/API targeted tests, `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test` (with the known local Vitest threads workaround for flaky forks workers if needed), `pnpm check:layers`, `pnpm check:client`, `pnpm check:secrets`, coverage check `node specs/tools/check-coverage.mjs --tests`, affected integration/E2E, QA.
- Add `specs/evidence/TASK-319.tdd.md` (finding → commit → test evidence; RED/GREEN; QA links; known local-only failures), update `specs/CONTEXT.md` (row 95 start, next row), `AGENT_LOG.md`; mark TASK-319 `[x]` only after `_Verify_`. Do not touch `specs/tasks.md` by hand; regenerate via tools if a task source changes.
- Commit per task, push branch; ask owner literal **“Ya, buat PR”** before opening the PR and **“Ya, merge setelah hijau”** before squash merge. Do not start TASK-320/401 or touch old released TASK-319 branch/worktree.
