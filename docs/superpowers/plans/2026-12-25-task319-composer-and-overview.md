# TASK-319 Workflow composer and after-run DAG overview: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the TASK-319 Flow/List DAG composer for Create SPK and the held-split decision surface, and render the read-only DAG workflow overview on SPKDetail/SPKDetailVerify (DEC-199), without changing the workflow engine's graph semantics or adding a migration.

**Architecture:** A pure client composer model owns one `ComposerPlan` (`steps`, `gateways`, `edges`), Undo/Redo and layout/overlay state; Flow and List are two renderings of that same model. The existing TASK-318 plan API remains the persistence boundary (`SpkRequest.gateways`/`edges` and step plan fields), and the existing decision endpoint remains the only runtime mutation. TASK-319 adds one read-only API exposure of the typed condition catalogue and a generated-client wrapper for decisions; after-run detail reads `SpkDetail.workflow` without a new route or migration.

**Tech Stack:** TypeScript, Next.js React client components, `@bmi/shared` graph/condition functions (`validateDag`, `validateCondition`, `readinessLevels`, `evaluateCondition`, `stepLabels`), existing CSS design tokens, Vitest + Testing Library, Playwright. No new role, permission, enum, status, table or migration.

**Spec:** `specs/design.md` §5.44 (DEC-184, ADR-0004, R-10..R-17, R-72, R-74, R-21/R-22/R-25/R-29/R-30/M5) and the DEC-199 paragraph in §5.44; §5.43 read model; `PRD.md` DEC-184, DEC-199 (v2.111) and DEC-200..DEC-204 (v2.112..v2.116); REQ-SPK-018..023, REQ-ENG-018..025, AC-SPK-007..019, AC-REG-006; REQ-CHK/Part Check are not changed. Artboards: `Design Artifact/spk/CreateSPK.html`, `WorkflowComposerList.html`, `GatewayCondition.html`, `SPKDetail.html`, `SPKDetailVerify.html`.

## Owner decisions (asked one at a time; recorded before code)

- **DEC-200:** TASK-319 builds the structured condition builder against the already registered typed field catalogue only; no real Part Check, battery-age or later-module provider/field is added here. Provider adapters remain with their owning module/task (DEC-196), separate design decision.
- **DEC-201:** shared steps are only a composer hook and conditional shared badge/row when shared data already exists; creation, selection and editing stay with the Plan D shared-step tasks; Optional is not offered on a shared step.
- **DEC-202:** the DAG Flow/List composer applies to both New SPK and Edit Draft rendered by CreateSPK (`/spk/new`, `/spk/[id]/edit`); CreateSPKFromAlert, CreateSPKFromReport and CreateSPKRevision keep the ordered composer until their owning tasks; TASK-611 still owns revision adoption.
- **DEC-203:** the typed condition catalogue is exposed read-only as `conditionFields` on the existing `GET /spks/options` (core fields plus module declarations), with no dedicated route; client regenerated.
- **DEC-204:** the DEC-199 overview is a Flow/List read-only rendering in the Steps panel using the composer vocabulary and existing `SpkDetail.workflow`; for a non-linear graph it replaces only the linear StepTracker, keeps step cards and verification cards below, and has no edit controls; `Decide…` remains only on a held split allowed to the actor.

## Global constraints

- The DAG Flow/List composer is built for **CreateSPK only** in R1. `CreateSPKFromAlert`, `CreateSPKFromReport` and `CreateSPKFromRevision` keep the ordered-step composer; TASK-611 owns revision adoption. Do not change TASK-320/321 target/warehouse work.
- TASK-319 adds no migration and no workflow-engine write path. The composer never writes `spk_junction_decisions`, `spk_workflow_events`, `active`, `condition_result`, gateway `status`, decisions, `superseded_at`, or any runtime/audit row. The decision form calls the existing TASK-318 decision endpoint.
- One plan, one source of truth: Flow and List render the same unsaved `ComposerPlan`; toggling never refetches, loses edits or clears Undo/Redo. Layout, drag, overlay and row order are client state only.
- Defaults: step `joinMode='AND'`, `splitMode='AND'`, `nextUnlock='On_Submit'`, verifier `Planner`, title blank (display falls back to module name); a new gateway is unconnected after a valid `Save gateway`; split decider defaults to `Planner` and is shown as **`Planner or System Admin`**; a default branch is only pre-selected on the manual decision form and is never auto-active.
- Mode cleanup (M5): removing to fewer than two outgoing edges sets `splitMode='AND'`, clears split decider/default and clears the remaining edge's `branchKey`, `condition`, `isDefault`; removing to fewer than two incoming edges sets `joinMode='AND'`. Switching a multi-edge split explicitly to `AND` confirms only when a branch has a condition/default, clears all conditions/default/decider/default, and keeps each `branch_key`. A gateway changing away from XOR/OR split or to join applies the same cleanup. Removing a node removes its incident edges.
- Conditions use only the structured builder: `{ field, op, value }`, `all`/`any`/`not`, no textarea/script/free-form expression. Operators and typed values come from the registered field catalogue; limits are depth 8, leaves 50, list values 100. A branch with no condition is always true.
- `AND` split has no condition/default/decider. `AND` join refuses a possibly-inactive conditional input (`AND_JOIN_CONDITIONAL_INPUT`). A missing/unknown value is not true. A plan with any graph violation is never persisted; a new unconnected gateway is a draft and makes Save/Submit fail with `GATEWAY_ARITY` until connected.
- A held XOR/OR split shows `Decide…` only when `allowedActions` includes `decide` and the split is held. XOR chooses exactly one; OR one or more; Confirm calls `decideSplit` through the server; a second/superseded attempt shows exactly **`already decided or superseded — reload`**. Default/decided/superseded branches are read-only and superseded rows never appear in live decisions.
- DEC-199 overview: non-linear saved graphs (gateway, branch or multiple starts) replace the linear `StepTracker` on the Steps panel of `SPKDetail` and `SPKDetailVerify` with a read-only Flow/List overview from `SpkDetail.workflow`; legacy linear chains keep `StepTracker`. No editing controls and no new API/migration; not-taken/inactive branches are never required work. `SPKDetail`/`SPKDetailVerify` artboards are refreshed for this overview and the `Decide…` entry.
- Tests: every new test title begins with its AC/REQ/DEC id and is run RED before implementation. Keep old tests green. Use real shared validation and generated-client contracts, never a second fake graph validator. After an API contract change run `pnpm gen:client`, build `@bmi/api-client`, then run web typecheck. Stage explicit files only. Do not edit `.data/`, old evidence, other worktrees or primary checkout scratch.
- No new DESIGN token; reuse `globals.css` motion/reduced-motion rules, 44 × 44 px touch targets, visible focus ring, text badges (never colour alone), reduced-motion plain fades, and polite live-region announcements.

## Review Focus

1. **A mode cleanup or node removal leaves hidden branch metadata** — Save must refuse no leftover `CONDITION_NOT_ALLOWED`/`DEFAULT_NOT_ALLOWED`/single-edge `branch_key`; verify removing to one edge, explicit AND switch with Cancel, and gateway kind changes. [Tasks 2/5/6]
2. **A new gateway is saved unconnected** — node-local Save succeeds but plan Save/Submit reports `GATEWAY_ARITY` at the diamond and nothing persists; the draft is never evaluated. [Tasks 2/6/8]
3. **Flow/List are switched after unsaved edits and Undo/Redo** — both views show the same plan and layout edits never alter edges; row drag across readiness groups is refused while within-group display order moves. [Tasks 2/3/7]
4. **A held split is shown to the wrong user or confirmed twice** — `Decide…` is absent without `decide`; default is pre-selected only; wrong arity is blocked client/server; a second/stale confirm shows the exact 409 sentence and changes nothing. [Tasks 8/9]
5. **A legacy linear SPK vs a non-linear DAG SPK is opened on the detail screens** — linear keeps the existing tracker; non-linear shows nodes, branches, gateway statuses, active/not-taken and only allowed held-split decisions, including unknown/missing condition context. [Task 9]

## File structure

| Area | Files | Responsibility |
| --- | --- | --- |
| Shared/API catalogue | `packages/shared/src/schemas/{workflow,spks}.ts`, `apps/api/src/core/spk/spk-service.ts`, `apps/api/src/infra/db/condition-providers.ts`, `apps/api/test/integration/spk/create-spk.test.ts` | Expose the typed condition catalogue read-only in `/spks/options` (core + module declarations) and its test. No new route. |
| Web API | `apps/web/lib/spks-api.ts`, `apps/web/lib/spks-api.test.ts`, regenerated `packages/api-client/openapi.json`/`src/schema.gen.ts` | `decideSplit(id, decisionId, body, key)` and `conditionFields` option typing from generated client. |
| Pure composer | `apps/web/components/spk/composer/{model,actions,validation,layout,catalogue}.ts` (+ `*.test.ts`) | Types, draft create/prefill, node/edge/workflow operations, cleanup, undo/redo, validation message mapping, readiness/list partitions, typed condition helpers. |
| Composer UI | `apps/web/components/spk/composer/{Composer,FlowCanvas,FlowNode,FlowEdge,ComposerToolbar,NodeDetailOverlay,GatewayEditor,ConditionBuilder,ListCanvas,NextStepChips,DecisionDialog}.tsx`, `composer.css` | One plan renderer for Flow/List, drag/keyboard/touch controls, overlay, gateway/condition/decision surfaces. |
| CreateSPK wiring | `apps/web/components/spk/CreateSpk.tsx`, new `composer/create-spk-plan.ts`, `create-spk.test.tsx`, `create-spk-presets.test.tsx`, `save-preset` | Replace ordered composer for CreateSPK routes only; serialize plan and general settings; linear presets; Save-as-preset linear-only. |
| Runtime/overview | `apps/web/components/spk/{SpkDetail,StepTracker}.tsx`, new `workflow-overview/WorkflowOverview.tsx`, `workflow-overview/overview-model.ts` (+ tests), `spk-detail.test.tsx` | TASK-319 read-only after-run runtime labels in composer/SPKDetail/Verify; legacy tracker fallback; allowed `Decide…`. |
| E2E/artboards/records | `apps/web/e2e/{workflow-composer,workflow-decision,spk-detail-dag}.spec.ts` or equivalent, `Design Artifact/spk/{CreateSPK,WorkflowComposerList,GatewayCondition,SPKDetail,SPKDetailVerify}.html`, `specs/evidence/TASK-319.tdd.md`, `specs/CONTEXT.md`, `AGENT_LOG.md`, `specs/tools/tasks.source.mjs` | Flow/AC E2E, artboard recapture, QA evidence and task closure. |

---

### Task 1: Typed condition catalogue and decision client contract

**Files:** `packages/shared/src/schemas/workflow.ts` (or `spks.ts` for the options response), `apps/api/src/core/spk/spk-service.ts`, `apps/api/test/integration/spk/create-spk.test.ts`, `apps/web/lib/spks-api.ts` + test, regenerate `packages/api-client/openapi.json` and `src/schema.gen.ts`.

**Interfaces — produces:**

```ts
// shared wire type
interface ConditionFieldOption { key: string; label: string; type: ConditionFieldType; unit?: string; enumValues?: string[]; provider: 'spk'|'vehicle'|'history'|'stock'|'cost'|'step' }
SpkFormOptionsResponse.conditionFields: ConditionFieldOption[]
// web wrapper
spksApi().decideSplit(id: number, decisionId: number, body: { branchKeys: string[] }, key: string): Promise<ApiResult<SplitDecisionResponse>>
```

- [ ] Step 1: Add failing contract test `REQ-SPK-022/REQ-ENG-025 options lists typed core and module condition fields` in `create-spk.test.ts`: a planner reads `GET /spks/options`, sees `spk.priority`, `vehicle.odometer`, `cost.total` and a module-declared `step.<Code>.*` entry from the registry with type/enum metadata; no write/query/provider code leaks.
- [ ] Step 2: Add `ConditionFieldOption` wire schema and `conditionFields` to options. Build the list in `SpkService.options` from `gateways.conditionsRegistry.list()` plus every requested/current module's `catalog.conditionFieldsOf(code)` mapped to `provider:'step'`; keep list deterministic and deduplicated. No new endpoint.
- [ ] Step 3: Add `spks-api.test` for `decideSplit` using the generated POST `/spks/{id}/junction-decisions/{decisionId}/decide`, `Idempotency-Key` and `{branchKeys}` body; run `pnpm gen:client`, API/client build and typecheck.
- [ ] Step 4: Run the focused API test and `apps/web` API test; commit `feat(workflow): expose condition catalogue and decision client [TASK-319, REQ-SPK-022, REQ-ENG-025]`.

### Task 2: Pure composer plan, actions, cleanup, undo and validation model

**Files:** create `apps/web/components/spk/composer/{model,actions,validation,layout,catalogue}.ts` and co-located tests; use `@bmi/shared` `validateDag`, `validateCondition`, `readinessLevels`, `stepLabels`, `workflowBlockers`/`evaluateSplit` types only.

**Interfaces — produces:** `ComposerPlan`, `ComposerStepDraft`, `GatewayDraft`, `EdgeDraft`, `ComposerState`, `emptyPlan()`, `fromSpk(spk)`, `toPlanPayload(plan)`, `canonicalPlan(plan)`; pure edits `addStep`, `insertOnEdge`, `addGateway`, `saveGateway`, `connect`, `rewire`, `removeNode`, `removeEdge`, `setStepField`, `setSplitMode`, `setGatewayKind`, `applyStepSettings`, `undo`, `redo`, `autoLayout`, `validatePlan(plan, catalogue)` returning `{ok, violations, messagesByNode, messagesByEdge}`; `listGroups(plan)` and `conditionCatalogueFor(modules, coreFields)`; `conditionLabel(expr, catalogue)`.

- [ ] Step 1: Write RED tests for `AC-SPK-014/AC-SPK-015` gateway arity, cycle/self/duplicate edges, branch-key/default rules, `AND_JOIN_CONDITIONAL_INPUT`, and exact message mapping from §5.44. Test `M5` cleanup: removing edges/nodes to one edge resets mode and branch metadata; explicit AND switch confirms only when needed, clears conditions/default/decider but preserves AND branch keys; gateway kind change cleanup.
- [ ] Step 2: Write RED tests for one plan across views: insert-on-arrow keeps conditional attributes on the split→new edge and plain new→old edge; insert on AND/single creates plain edges; add gateway unconnected; remove node removes incident edges; layout-only move and undo never change edges; undo/redo covers plan edits and layout moves; refused edit is not recorded.
- [ ] Step 3: Implement model/actions/validation/catalogue using shared validators. Store keys as stable client strings; map read plans from `spk.workflow` + `spk.steps` and serialize `SpkPlanStep`/`GatewayInput`/`EdgeInput` with `key`, all general settings, gateways, edges. No runtime fields in the payload.
- [ ] Step 4: Write `AC-SPK-012/AC-SPK-013` tests for readiness groups (longest path including gateways, parallel same-level), start step label and dependency chips; condition catalogue typed operator/limits/preview. Run tests, typecheck and lint; commit `feat(workflow): add pure composer plan and validation model [TASK-319, REQ-SPK-018, REQ-SPK-019, AC-SPK-014]`.

### Task 3: CreateSPK skeleton wiring, save/submit plan and linear presets

**Files:** `apps/web/components/spk/CreateSpk.tsx`, new `composer/create-spk-plan.ts`, `create-spk.test.tsx`, `create-spk-presets.test.tsx`, `SavePresetPanel.tsx` / preset helpers.

- [ ] Step 1: Write failing tests for `AC-SPK-018/REQ-SPK-023`: CreateSPK loads a saved DAG plan (gateways/edges/step settings) without loss; save draft and submit send the whole plan; fields-only save preserves server step IDs/graph; read-only/frozen plan renders read-only; CreateSPKFromAlert/Report/Revision adapters still use ordered composer (no DAG controls).
- [ ] Step 2: Add pure `create-spk-plan.ts`: `toComposerPlan(apiSpk)`, `toSaveBody(plan)`, `applyLinearPreset(preset, modules, coreFields)` (stored order, AND, On_Submit, default settings; no gateway), `isLinearPlan(plan)` and `canSavePreset(plan)` (linear only, no gateways/branches). Keep edit/draft create keys/Idempotency-Key behavior.
- [ ] Step 3: Wire `CreateSpk` state to `ComposerPlan` (keeping old ordered fallback for other create modes/pages) and replace module/step save payload with plan payload. Show server `GATEWAY_ARITY`/`validateDag`/`validateCondition` messages beside Save/Submit and keep typed input on refusal.
- [ ] Step 4: Preserve preset tests; Save as preset disabled with explanation for gateway/branch plan; run `create-spk`, `create-spk-presets`, step-composer existing tests; commit `feat(workflow): wire DAG composer into CreateSPK saves [TASK-319, REQ-SPK-019, AC-REG-006]`.

### Task 4: Flow canvas, palette drag/morph, drop targets, selection and keyboard/touch editing

**Files:** `composer/{Composer,ComposerToolbar,FlowCanvas,FlowNode,FlowEdge}.tsx`, `composer.css`, CreateSPK integration, component tests `flow-canvas.test.tsx`.

- [ ] Step 1: Write RED tests `AC-SPK-007/AC-SPK-008` for Flow canvas: rendered steps/gateways/edges; palette card drag start/data transfer, empty-canvas add as start, arrow-drop insert between A→B, Esc/outside cancels without change; hover/pressed/drag states; `Add after`, `Connect to…`, `Move…`, `Remove` keyboard/touch alternatives; focus retention and polite live region; reduced-motion classes.
- [ ] Step 2: Implement Flow canvas with layout columns from `readinessLevels`, cards (label/title/module/executor/badges), diamond gateway nodes, SVG edges with labels/target arrows, hit targets ≥44px, port drag connect and arrow-end rewire, drag suppression of overlay, auto-layout button, Undo/Redo toolbar and Flow/List pressed toggle.
- [ ] Step 3: Implement invalid target feedback using shared validation messages; an invalid connect/rewire creates nothing and focuses the offending control; an unconnected gateway stays a labelled draft node; no editing when readOnly.
- [ ] Step 4: Run focused component tests and existing CreateSPK tests; commit `feat(web): add Flow canvas and keyboard/touch graph editing [TASK-319, REQ-SPK-018, AC-SPK-007]`.

### Task 5: Step detail overlay, general settings, Join/Split selectors and cleanup UX

**Files:** `composer/{NodeDetailOverlay}.tsx`, `StepCard`/new card fields, CreateSPK, `overlay-and-settings.test.tsx`.

- [ ] Step 1: RED tests `AC-SPK-009/AC-SPK-010/AC-SPK-011`: overlay opens hover/focus/tap and Enter/Space, closes on pointer+focus leave/Esc/outside; stays open while a field is focused; positioned after card in DOM; no node/edge movement or size change; higher z-index, horizontal/vertical flip at canvas edges; suppressed while dragging; reduced-motion.
- [ ] Step 2: Implement overlay form fields: Title (blank fallback), executor roles (non-empty subset, all module roles default), Assignee empty/clearable active eligible, Verified by Planner/System Admin, Optional (not on shared), Instructions, Next step opens sink hidden/stored default ignored, Join mode visible ≥2 incoming, Split mode visible ≥2 outgoing, module-specific registry sections and shared variant hook. Use existing module fields; no hard-coded module branch.
- [ ] Step 3: Implement mode selectors and cleanup confirmation (M5): AND→XOR/OR reveals condition/decider/default controls; XOR/OR→AND confirmation only if branches carry condition/default; Cancel keeps; add/remove edge updates visibility/default AND. All edits apply to draft immediately, close only hides.
- [ ] Step 4: Run overlay/settings tests and existing `create-spk` tests; commit `feat(web): add composer detail overlay and junction settings [TASK-319, REQ-SPK-020, AC-SPK-009]`.

### Task 6: Gateway editor and structured condition builder

**Files:** `composer/{GatewayEditor,ConditionBuilder}.tsx` (+ tests), `composer/catalogue.ts` integration, `gateway-editor.test.tsx` and static no-code test.

- [ ] Step 1: RED tests `AC-SPK-014/AC-SPK-015` for gateway kind/direction six kinds; AND split no condition/default/decider; XOR/OR split default decider shown `Planner or System Admin`, one optional default, condition builder field/operator/value typed by catalogue, `Always true` empty branch, preview in words, limits; local `Save gateway` validates node-local fields and keeps dialog open/focus first invalid; valid new gateway is unconnected draft; existing gateway edit.
- [ ] Step 2: Implement `ConditionBuilder` rows with `all`/`any`/`not`, typed controls and errors; no textarea/script/free-form; all/any/not nested limits. Build fields/operators from `conditionFields`; unknown field message exact; wrong type/op exact.
- [ ] Step 3: Implement GatewayEditor as dialog over scrim with kind/direction selectors, split config, default branch control, node-local `Save gateway`, Cancel/Esc; apply to draft only. Run `ac-spk-014`/`015`, static no-code and label tests.
- [ ] Step 4: Run web unit/typecheck/lint; commit `feat(web): add gateway and condition editor [TASK-319, REQ-SPK-022, AC-SPK-015]`.

### Task 7: Readiness List view with dependency-chip editing

**Files:** `composer/{ListCanvas,NextStepChips}.tsx` (+ tests), CreateSPK.

- [ ] Step 1: RED tests `AC-SPK-012/AC-SPK-013`: rows grouped by `readinessLevels`, START STEPS/level headers; columns `Opens when (all)`, `Feeds into`, `Next step opens`; gateway rows and shared-row hook; dependency chips predecessor/gate/gateway, `+` opens editor; add/remove edge, set predecessor gate, invalid edits refused at chip; after regroup edited row retains focus.
- [ ] Step 2: Implement display-only row drag within own group, refused across group; palette drop on START STEPS adds start step; `Move…` alternative; filter All / My steps / Verify first / module and Group by readiness; row order never sent.
- [ ] Step 3: Reuse `NodeDetailOverlay`/gateway draft dialog in rows; Flow/List toggle keeps exact plan and undo; tests for unsaved sync, pressed state and accessible row names.
- [ ] Step 4: Run list/composer tests; commit `feat(web): add readiness List view and dependency editor [TASK-319, REQ-SPK-021, AC-SPK-012]`.

### Task 8: After-run runtime display and held-split decision form in the composer

**Files:** `composer/{FlowNode,FlowEdge,ListCanvas,DecisionDialog}.tsx`, `apps/web/lib/spks-api.ts`, `decision-dialog.test.tsx`, E2E helper fixture.

- [ ] Step 1: RED tests `AC-SPK-016/AC-SPK-018/AC-SPK-019`: after-run read model overlays statuses (`Locked/Pending/Needs_Decision/Done`), branch `Active/Not taken` with condition result, source `Auto/Manual/Default`, decider/time; reached split never Pending; superseded never live; no editor controls on decided field; held split `Decide…` only with `allowedActions:['decide']`.
- [ ] Step 2: Implement `DecisionDialog`: shows split kind/node, branches with condition results and snapshot context, default pre-selected only; XOR radio exactly one; OR checkbox one or more; exact arity messages; Confirm sends `decideSplit` with Idempotency-Key; Cancel/Esc/outside no change; 409 shows exact `already decided or superseded — reload`; focus first branch then returns to `Decide…`; keyboard/touch 44px.
- [ ] Step 3: Implement runtime projection from `SpkDetail.workflow` for composer after-run stage (same model used by Task 9); confirm replay/idempotency and no runtime write from composer controls. Run focused tests and client tests; commit `feat(web): add held-split decision and after-run composer state [TASK-319, REQ-SPK-022, AC-SPK-018]`.

### Task 9: DEC-199 read-only DAG overview on SPKDetail and SPKDetailVerify

**Files:** new `apps/web/components/spk/workflow-overview/{overview-model.ts,WorkflowOverview.tsx,WorkflowOverviewStep.tsx}` (+ tests), `apps/web/components/spk/{SpkDetail,StepTracker}.tsx`, `apps/web/components/spk/spk-detail.test.tsx`.

- [ ] Step 1: RED tests `DEC-199/REQ-ENG-024/REQ-SPK-022`: a non-linear saved graph (gateway/branch/multiple starts) renders read-only Flow/List overview nodes, directed branches, statuses, active/not-taken, gateway kind/status, held split context; no drag/palette/connect/rewire/mode/gateway edit controls; legacy linear graph keeps `StepTracker`; `SPKDetailVerify` variant too.
- [ ] Step 2: Build pure projection from `SpkDetail.workflow` + steps (canonical keys, labels/titles, status, decisions, events) and render in existing Steps panel. Use existing read model only; no new API/migration; hide inactive branches from required work labels and show them as not taken when an evaluation exists.
- [ ] Step 3: Put `Decide…` on held gateway or step-node split only when the decision's `allowedActions` contains `decide`, open TASK-319 `DecisionDialog`; after confirm refresh detail/workflow; conflict shows exact 409; decided/superseded read-only. Keep History tab unchanged.
- [ ] Step 4: Run `spk-detail` tests, `spk-list` regression, typecheck/lint; commit `feat(spk): show read-only DAG overview and decide entry [TASK-319, DEC-199, REQ-ENG-024]`.

### Task 10: E2E, artboards, QA evidence, task closure and gates

**Files:** `apps/web/e2e/...`, `Design Artifact/spk/{CreateSPK,WorkflowComposerList,GatewayCondition,SPKDetail,SPKDetailVerify}.html`, `specs/evidence/TASK-319.tdd.md`, `specs/CONTEXT.md`, `AGENT_LOG.md`, `specs/tools/tasks.source.mjs`, plan ledger.

- [ ] Step 1: Add/refresh Playwright specs for `FLW-PLN-12` (author graph with keyboard/touch and save), `FLW-PLN-14` (held split Decide on after-run detail, Default/Manual, conflict) and `FLW-MEC-12` (mechanic path view); add DEC-199 overview E2E on approved DAG SPK and regression for legacy linear detail.
- [ ] Step 2: Update the five artboards (CreateSPK Flow/List, GatewayCondition decision/pending variants, SPKDetail/Verify overview) and capture 1440×900 evidence with real seeded data; no browser console/page errors.
- [ ] Step 3: Run task `_Verify_`: web unit/touched E2E, API/client/shared regression, `pnpm build`, `typecheck`, `lint`, `format:check`, `check:layers`, `check:client`, `check:secrets`, coverage; record known local-only failures separately.
- [ ] Step 4: Write evidence, update plan ledger/CONTEXT/AGENT_LOG/task source (`done: true` only after verification), regenerate specs, run final whole-branch review/fix loop, commit and push. Report to owner in Indonesian with screenshots/gates; PR only on literal **`Ya, buat PR`**; merge only on **`Ya, merge setelah hijau`**. Do not start TASK-320 or later.

## Self-check

- **Spec coverage:** REQ-SPK-018..023 and AC-SPK-007..019 mapped to Tasks 1–8; DEC-184/R-10..R-17/R-72/R-74 mapped to Tasks 2–8; R-21/R-22/R-25/R-29/R-30/M5 mapped to Tasks 2/3/5/6/8; AC-REG-006 preset linear into Task 3; DEC-199 read-only overview and Decide entry into Task 9; artboards/E2E/records into Task 10. No target/warehouse work.
- **Type consistency:** `ComposerPlan` is the only plan type; `SpkFormOptionsResponse.conditionFields` feeds the same catalogue; `SpkDetail.workflow` types are reused by Task 8 and 9; decision endpoint uses generated client `SplitDecisionRequest/Response`.
- **Review Focus:** all five risky inputs named above have RED tests in Tasks 2/6/7/8/9.
- **No hidden backend work:** only Task 1 exposes the existing read-only condition catalogue; no migration and no workflow write path. If a real Part Check condition field/provider is desired, it is a separate owner-approved design extension, not quietly included here.
