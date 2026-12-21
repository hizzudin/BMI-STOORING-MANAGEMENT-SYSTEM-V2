# TASK-318 Workflow graph engine: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Run an SPK along its saved acyclic workflow graph — multiple starts, per-node AND/XOR/OR joins and splits, six gateway kinds, structured condition snapshots, held manual decisions, graph-aware T7/T11/T13 guards, workflow history and the v3 SPK document — and leave the composer UI to TASK-319.

**Architecture:** Pure graph rules live in `@bmi/shared`. A tx-scoped `WorkflowEngine` in `apps/api/src/engine/workflow/` is the only writer of gateway status, edge runtime state, decisions and workflow events; it runs a topological fixed point inside the same transaction as each step action, T3 approval, completion guard and manual decision. `core/spk`, `core/approvals` and `http` reach the engine through ports or its composition-root adapter, never by a reverse import. TASK-318 also owns the DAG plan save/read contract, the v3 SPK document, the read-only timeline exposure and the refreshed artboards. It does not build the Flow/List composer, the decision form, the revision route, targets, warehouses or Stock Opname posting.

**Tech Stack:** pnpm + Turborepo TypeScript monorepo, NestJS, Drizzle ORM over PostgreSQL 16, Zod, `@bmi/shared` (`big.js` for exact decimals), Vitest, Next.js 16, Playwright, generated `@bmi/api-client`.

**Spec:** `specs/design.md` §5.43 including “TASK-318 implementation design — pre-code” and “Review changes (DEC-198)”; DEC-183, DEC-191, DEC-193..DEC-198 in `PRD.md`; REQ-ENG-018..025 and AC-ENG-011..031 in `docs/prd/areas/4.2-eng.md`; REQ-NTF-005 and the Split-decision notice in `docs/prd/areas/4.19-ntf.md`; REQ-SPKD-001 in `docs/prd/areas/4.9-spkd.md`; `docs/prd/data-model.md` §9.0, §9.1, §9.6 and §9.13; ADR-0004. Current templates: v3 with Workflow decisions, TASK-320 raises v4.

## Global Constraints

- Only TASK-318 scope: no Flow/List composer or `Decide…` form (TASK-319), no target/warehouse schema (TASK-320/321), no change-request route or plan-version column (TASK-611), no Stock Opname posting logic (TASK-328), no new role, capability, notification kind, enum or state.
- Migration is `0026_workflow_graph.sql`: never edit `0025_redesign_enums.sql`, never recreate an enum. Order: tables/columns → linear edge backfill → final freeze triggers. Mirror Drizzle for D-12. Every FK is `ON DELETE RESTRICT`.
- Fixed writer order: SPK → steps → files (only when files are used) → gateways → edges → decisions → module rows. Acquire graph locks before module hooks; evaluate only after the triggering step write. All graph writes happen in the caller’s transaction under its Idempotency-Key; a refusal rolls back status, decision, edges, events, audit and notices together. The SPK row is the concurrency serializer; stale writes stay 409.
- `WorkflowEngine` is the only runtime writer. `core` never imports `engine/` or `infra/`; `engine/` reaches core only through `iam`/`idempotency`/`steps` and ports. The decision policy may stay in `core/steps`; closing a decision and advancing belongs to `engine/workflow/`.
- Only evaluated step-node XOR/OR splits (a live decision row) oblige T11/T13; an unevaluated `After_Verified` split never blocks. An open live row always blocks. Decisions are final; a second or stale decision is 409 `already decided or superseded — reload`; unauthorized actors always get 403 before state is considered.
- XOR/OR split rules: default decider role `Planner`; `split_default_branch_key` is derived from the single `is_default` edge; every action evaluates on the saved snapshot once, never from live values again; `isDefault` never auto-activates; missing/unknown evaluates not true. `evaluateSplit` returns per-branch `true`/`false`/`unknown` results.
- Every new test title starts with its AC/REQ/DEC ID and is run RED before its implementation. Keep the old tests green. Build the real contract, not a second fake path.
- Document: v3 is current for new completions (step Title + Workflow decisions); v1/v2 stored snapshots keep their bytes and checksums. TASK-320 later adds the v4 target header. `Template v3` prints now.
- Screens text is English; numbers/times Indonesian/WIB. No extra PII: history names only the already-visible decider/actor and role. Do not add a decision-made, gateway-done, or duplicate Step opened notice. DEC-195 adds exactly the one notice stated there.
- After API contract changes run `pnpm gen:client` and build the client; never edit `packages/api-client` by hand. Stage files by name, never `.data/`, `docs/handoff/`, `HANDOFF_PROMPT.md`, `.impeccable/`, `docs/superpowers/plans/evidence/` from old tasks or other local scratch. Push after each meaningful commit; no force-push, hard reset or skipped hooks.

## Review Focus

1. **An `After_Verified` step with an XOR/OR split** — T11 must fire when it is only Submitted; Verify evaluates the split, and a held live row then blocks both T11 and T13. [Task 3/4]
2. **A second actor or a repeated `advance`** — two deciders, Verify/Return/resubmit, or repeated readiness must never create a second live decision, overwrite a snapshot, or re-open a decided split. [Task 3/6]
3. **Legacy ordered payload versus explicit DAG** — omitted `gateways`+`edges` stays linear; both present (even empty) is an explicit graph; exactly one is 400. New direct fixture inserts must create their linear edges, never rely on an implicit fallback. [Task 4/5]
4. **An in-flight SPK during migration** — 0026 backfills its edges before freeze triggers, preserves opened state, and refuses later plan/runtime mutations except the allowed runtime fields and revision exception. [Task 2]
5. **A stored v1/v2 document and a new v3 document** — old HTML/checksum bytes do not move; a new completion freezes Title + workflow decisions, including unreached/held/auto/manual/default cases and no inactive branch as required work. [Task 7/8]

## File structure

| Area | Files | Responsibility |
| --- | --- | --- |
| Shared rules | `packages/shared/src/workflow/{conditions,graph,decisions,requirements,labels}.ts` (+ tests), `packages/shared/src/index.ts`, `packages/shared/src/schemas/workflow.ts` (new) | Pure types, condition registry contract, validation/evaluation, junctions, blockers, labels; wire schemas. |
| Persistence | `apps/api/migrations/0026_workflow_graph.sql`, `apps/api/src/infra/db/schema/index.ts`, `infra/db/workflow-gateways.ts`, `infra/db/condition-providers.ts`, `infra/db/workflow-runtime.ts` | Schema, constraints/triggers, backfill, graph reads/writes, read-only providers, engine factory. |
| Engine | `apps/api/src/ports/{engine,workflow,conditions,registry}.ts`, `apps/api/src/engine/workflow/*.ts`, `apps/api/src/engine/{step-service,step-verify-service,step-context,module-contract}.ts`, `apps/api/src/core/steps/split-policies.ts` | One runtime writer, fixed point, T3 opening, R12 engine action, decision command, notification, tests. |
| SPK API/core | `packages/shared/src/schemas/{spks,documents}.ts`, `apps/api/src/core/spk/{spk-service,spk-list-service,completion-service,completion-policies,spk-document-model,spk-document-service}.ts`, `apps/api/src/core/approvals/{approval-service,can-approve}.ts`, `ports/{spks,approvals,completion-effects}.ts`, `http/spks/*.ts`, `http/approvals/approvals.controller.ts` | DAG save/read, completion guards/refusal, decision route, timeline read, document freeze. |
| Document | `packages/shared/src/documents/spk-document.ts`, `apps/api/src/infra/db/spk-document-source.ts`, `apps/api/src/core/spk/spk-document-*.ts`, `apps/api/test/fixtures/spk-document/v3-*`, `apps/web/components/spk/spk-document*` | v3 model/renderer, source/freeze, goldens, regression. |
| Web | `apps/web/components/spk/{SpkDetail.tsx,spk-format.ts,spk-detail.test.tsx}` (or a new `workflow-format.ts` if smaller), `components/spk/spk-document.test.tsx` | Read-only history rows; no `Decide…` button until TASK-319. |
| Artboards/records | `Design Artifact/spk/{SPKDocument,SPKDetail,SPKDetailVerify}.html`, QA screenshots, `specs/evidence/TASK-318.tdd.md`, `specs/CONTEXT.md`, `AGENT_LOG.md`, `specs/tools/tasks.source.mjs` | Refresh visual target, QA, evidence and records. |

---

### Task 1: Shared workflow rules and typed conditions

**Files:**
- Create `packages/shared/src/workflow/{conditions,graph,decisions,requirements,labels}.ts` and co-located tests; create `packages/shared/src/schemas/workflow.ts`.
- Modify `packages/shared/src/index.ts` and `packages/shared/src/registry/index.ts` as needed for the condition-field declaration shape.

**Interfaces — produces:**

```ts
// conditions.ts
type ConditionFieldType = 'text'|'integer'|'number'|'boolean'|'date'|'datetime'|'enum'|'money'|'quantity';
type ConditionLiteral = string | number | boolean;
type FieldValue = ConditionLiteral;
type FieldValues = ReadonlyMap<string, FieldValue>;
type ConditionFieldRegistry = { list(): ConditionField[]; resolve(key: string): ConditionField | undefined };
const ConditionExprSchema: ZodType<ConditionExpr>;
function validateCondition(expr: ConditionExpr, fields: ConditionFieldRegistry): Violation[];
function evaluateCondition(expr: ConditionExpr, values: FieldValues): 'true'|'false'|'unknown';

// graph.ts
interface GraphNode { key: string; kind: 'Step'|'Gateway'; joinMode?: JunctionMode; splitMode?: JunctionMode; nextUnlock?: NextUnlock; gatewayKind?: JunctionKind }
interface DagEdge { key?: string; fromKey: string; toKey: string; branchKey: string|null; condition: ConditionExpr|null; isDefault: boolean; active?: boolean|null; conditionResult?: boolean|null }
type ViolationCode = /* every §5.43 code plus INVALID_SPLIT_CONFIG, DEFAULT_BRANCH_MISMATCH, BRANCH_KEY_NOT_ALLOWED */;
function readinessLevels(graph: { nodes: GraphNode[]; edges: DagEdge[] }): Map<string, number>;
function validateDag(nodes: GraphNode[], edges: DagEdge[]): { ok: boolean; violations: Violation[] };

// decisions.ts (same signatures as §5.43, with branchResults added)
function evaluateSplit(ownerKind: OwnerKind, ownerId: number, branches: SplitInput, values: FieldValues, now: Date):
  { outcome: 'Active'|'Needs_Decision'|'Ambiguous'; activeBranchKeys: string[]; branchResults: Record<string,'true'|'false'|'unknown'>; reasons: SplitReason[] };
function decideSplit(split: DecideSplitInput, branchKeys: readonly string[], deciderId: number, now: Date): { activeBranchKeys: string[]; source: 'Manual'|'Default' };
function evaluateJoin(joinMode: JunctionMode, incomingStates: IncomingState[]): 'Waiting'|'Ready';
function nextStepUnlock(step: { nextUnlock: NextUnlock; status: AsgStatus }, successor: { opened: boolean }): 'Ready'|'Waiting';

// requirements.ts / labels.ts
function workflowBlockers(state: WorkflowRuntimeState, phase: 'T11'|'T13'): WorkflowBlocker[];
function stepLabels(graph: { steps: readonly { id:number; sequenceNo:number }[]; edges: readonly Pick<DagEdge,'fromKey'>[] }): Map<number,string>;
```

- [x] **Step 1:** Write shared tests titled `AC-ENG-011`..`AC-ENG-031` for every pure case: all violation codes and the guaranteed-active analysis (AC-011..013), all modes and conditions (AC-014..020), arity/distinctness/normalisation/default source and finality inputs for `decideSplit` (AC-023/026/027), `nextStepUnlock` matrix and Return not re-locking (AC-024/025), blockers with unevaluated vs held step splits (AC-021/022/029/030), condition limits/operators/wrong types/Kleene missing (AC-020/031), expression limit depth 8 / leaves 50 / `in` 100, and labels 1 / 1a,1b,1c. Include `isDefault` ignored by `evaluateSplit` and `now` never read.
- [x] **Step 2:** Run `pnpm --filter @bmi/shared test -- workflow` and see the new tests fail for missing exports. Implement the four modules and export them from the package index; keep `big.js` exact comparison for money/quantity, canonical string comparison for dates.
- [x] **Step 3:** Run the same command until green; run `pnpm --filter @bmi/shared test`, then `pnpm --filter @bmi/shared typecheck`. Commit the RED evidence note and GREEN code together with message `feat(shared): workflow graph rules and conditions [TASK-318, REQ-ENG-018..025]`.

### Task 2: Migration 0026, Drizzle schema and DB invariants

**Files:**
- Create `apps/api/migrations/0026_workflow_graph.sql`.
- Modify `apps/api/src/infra/db/schema/index.ts` (four new tables, new assignment columns, `assignment_modules.condition_fields`; export new tables).
- Create `apps/api/test/integration/db/workflow-graph-0026.test.ts`; extend an existing migration-test helper only as its pattern requires.

**Interfaces — produces:** the exact columns/tables/types in `docs/prd/data-model.md` §9.6 and §9.13, with migration order tables/columns → backfill → final triggers. `spk_gateways`, `spk_workflow_edges`, `spk_junction_decisions`, `spk_workflow_events`; all standard id/timestamps, FKs RESTRICT, check/unique/partial indexes; AO trigger on events; final freeze triggers on gateways/edges and the replaced step freeze including all new plan columns; decision-finality trigger per DEC-198; no new enum.

- [x] **Step 1:** Write DB tests expecting 0026: fresh apply; pre-0026 fixture with Draft and Active/In-flight SPKs backfills consecutive `Step→Step` edges in `sequence_no` order, NULL branch attrs, `active=true` only when target opened; no gateway/decision/event invented. Assert direct SQL rejects a self-edge, duplicate pair, duplicate branch key, multiple defaults where constrained, deletion/update of an event, plan-column mutation of frozen steps/gateways/edges, mutation of a decided decision/snapshot and deletion of a decided row; runtime gateway status/edge results remain writable. Run and record RED.
- [x] **Step 2:** Write the migration in the approved order without touching 0025 or any enum. Backfill before installing final freeze triggers; use `bmi.step_revision` only as the existing revision exception, never as a backfill shortcut. Mirror Drizzle definitions and export them.
- [x] **Step 3:** Run the new DB test then `pnpm --filter @bmi/api test:int -t "0026|workflow"`; see GREEN. Fix conventions/drift if reported by their tests. Commit `feat(db): workflow graph schema 0026 [TASK-318, DEC-183, DEC-198]`.

### Task 3: Workflow runtime engine, conditions and notice

**Files:**
- Create `apps/api/src/ports/workflow.ts`, `ports/conditions.ts`; modify `ports/engine.ts`, `ports/registry.ts`, `engine/module-contract.ts`, `engine/registry/module-catalog.ts`, `infra/db/registry-gateways.ts` for condition fields.
- Create `apps/api/src/infra/db/{workflow-gateways,condition-providers,workflow-runtime}.ts`; modify `infra/db/engine-gateways.ts`.
- Create `apps/api/src/engine/workflow/{workflow-engine,workflow-events,workflow-labels}.ts` (focused helpers are fine) and `core/steps/split-policies.ts` (policy only).
- Create integration tests `apps/api/test/integration/engine/workflow-advance.test.ts` and `workflow-conditions.test.ts`; unit tests under `apps/api/src/engine/workflow/`.

**Interfaces — produces:**

```ts
// WorkflowEngine (constructed on EngineGateways for one transaction)
lockState(spkId: number): Promise<WorkflowState>;             // assumes SPK row already locked; locks steps, gateways, edges, live decisions in order
openStartSteps(spkId: number, at: Date): Promise<WorkflowResult>;
advance(spkId: number, at: Date, actor: Actor | null): Promise<WorkflowResult>;
supersedeForRevision(spkId: number, changedOwners: readonly {kind:'Step'|'Gateway'; id:number}[], at: Date, actor: Actor | null): Promise<WorkflowResult>;
// WorkflowRuntime = the three methods core approves/completion may call on the same tx; no runtime writes in core.
```

`EngineGateways.workflow` is the data gateway; `SpkGateways.workflow` (and `ApprovalGateways` through it) is the tx-scoped runtime built by `workflowRuntime(tx)`. `advance` implements the §5.43 algorithm and DEC-198: required set, opening starts and join-ready steps, split/join gateways, condition snapshot via read-only providers, per-branch results, decision row, edge active/result, `step_opened`/`split_evaluated`/`decision_recorded`/join/gateway events, audit and the only new notice DEC-195. `supersedeForRevision` marks the named open live rows `Superseded`, clears their held edge results, writes `split_superseded` and re-evaluates once (new live row); it never changes a decided row. `ModuleContract.declaresConditionFields?()` and the registry checks own-prefix/duplicate/label/type/enum; persisted `condition_fields` reads as `[]` when absent. Core condition registry includes typed patterns for the four warehouse-scoped keys; real provider reads SPK/vehicle/SPK totals, while history/warehouse/step providers report missing per DEC-196.

- [x] **Step 1:** Write failing unit/integration tests for: AND split / And_Split all branches; XOR exactly one / none / ambiguous; OR all true / none; no-condition and missing field `unknown`; snapshot immutability and unknown never true; manual decision normalisation/default source and arity; held split notification DEC-195 (correct active role-with-capability + System Admin recipients, title/body/link/dedupe, once per held decision, none for Auto/manual/gateway-done); join OR/XOR/AND with inactive branches and XOR-join extra active work; `After_Verified` gate at Submit/Verify/Skip; Return not re-locking opened successors; repeated `advance` no duplicate row; R12 `supersedeForRevision`; and `decision.id`/branchResults outputs. Run and see RED.
- [x] **Step 2:** Implement ports/adapters, engine and providers; ensure all state/edge/event/audit/notice writes stay inside the caller transaction and no lock is acquired before the SPK/steps/files order. Add the R12 fixture integration: old open row Superseded with snapshot retained, old edge results cleared, new live row with fresh snapshot, event/audit; decide on old id fails.
- [x] **Step 3:** Run unit then new integration tests. Commit `feat(engine): workflow graph execution and decisions [TASK-318, REQ-ENG-018..025]`.

### Task 4: T3/T11/T13 runtime integration, completion hook and fixture sweep

**Files:**
- Modify `apps/api/src/core/approvals/approval-service.ts`, `core/approvals/can-approve.ts`, `core/spk/completion-service.ts`, `core/spk/completion-policies.ts`, `core/spk/spk-list-service.ts`; `ports/completion-effects.ts`; `infra/db/completion-effects.ts`, `infra/db/spk-gateways.ts`.
- Modify `apps/api/src/engine/{step-service,step-verify-service,step-context,step-lifecycle}.ts` and their specs; retire old opening/notice helpers.
- Modify all direct step-insert fixtures and seeds to add linear edges: `apps/api/test/integration/harness/modules.ts`, `infra/db/e2e-database-cli.ts`, `infra/db/trial/trial-seed.ts`, and direct-insert helpers in `test/integration/{approvals,db,engine,registry,spk}/` found by searching `INSERT INTO spk_assignments`; add a small shared SQL helper for linear edges where possible.
- Extend `test/integration/engine/{step-submit,step-verify,completion,completion-gateways}.test.ts`, `approvals/approvals.test.ts` or add `workflow-runtime.test.ts`; add `workflow-start-labels.test.ts`.

**Interfaces — consumes:** `WorkflowEngine.lockState/openStartSteps/advance`, `workflowBlockers`, `StepVerifyService` and completion record changes. `CompletionEffects` gains `postStockOpnameOnCompletion(spkId:number, actor: Actor, at: Date): Promise<void>` as the first effect after `spks.complete`/approval row/audit, before the other effects and freeze; its default is no-op. `CompletionRecord` carries the graph state and both refusal fields use the single DEC-194 sentence when graph obligations are unmet; existing status/wait/own-work precedence remains.

- [x] **Step 1:** Write failing route tests: T3 opens every start step, not only sequence 1, notifies assignee-or-roles exactly once per step and uses `1a`/`1b` when two starts; an `After_Verified` XOR split fires T11 on Submit, evaluates on Verify and holds T11/T13 while open; submit opens join-ready successors only after its outgoing gate and split selection; Verify opens after-verified successors; Return/resubmit does not relock; completion request and approval use the exact DEC-194 sentence and never complete while a required gateway/split is unfinished; a non-taken step stays Locked and is excluded; hook runs first effect after stamp and a throw rolls back. Run RED.
- [x] **Step 2:** Wire the engine into `StepService`/`StepVerifyService`: acquire graph locks after files and before module hooks, call `advance` after the step write; remove `nextToOpen`, inline `notifyOpened`, `spkMovesAfterSubmit` and the old first-step notice. `ApprovalService.approve` replaces `openFirstStep`/`notifyFirstStep` with `openStartSteps`; add the no-op hook at the specified point. Update fixtures/seeds so every inserted SPK with steps has its linear edges (no implicit fallback). Preserve a T3 no-step refusal and existing response shapes used by the UI/client.
- [x] **Step 3:** Run targeted integration suites and the related pre-existing engine tests. Fix any fixture that only passed because no edges existed. Commit `feat(engine): graph-aware starts, joins and completion guards [TASK-318, REQ-ENG-022, REQ-ENG-023, REQ-024, DEC-191, DEC-194, DEC-198]`.

### Task 5: DAG plan save/read API and generated client

**Files:**
- Modify `packages/shared/src/schemas/{spks,workflow}.ts`; `apps/api/src/core/spk/spk-service.ts`, `ports/spks.ts`, `infra/db/spk-gateways.ts` (or new plan gateway), `http/spks/spks.controller.ts`; error filter/registration.
- Create `apps/api/test/integration/spk/workflow-plan.test.ts`; extend `create-spk.test.ts`, `step-composer.test.ts`, `spk-list.test.ts` as response shape changes.
- Run `pnpm gen:client`, build `@bmi/api-client`; commit generated `packages/api-client/openapi.json` and `src/schema.gen.ts`.

**Interfaces — produces:** `SpkPlanStepInput` with optional client `key` + general settings; optional top-level `gateways`/`edges`; both absent = legacy linear derived, both present (including `[]`) = explicit DAG, exactly one = 400. `SpkPlanStepSchema`, `GatewayInputSchema`, `EdgeInputSchema`, `WorkflowViolationSchema`, `SpkWorkflowSchema`. Server normalization per DEC-198: missing XOR/OR decider → `Planner`; default branch key derived from single `is_default`; conflicting/invalid config or `branch_key` on single-successor → 400. Save transaction validates before write; response `Spk.workflow` with canonical keys `Step:<id>`/`Gateway:<id>`; `SpkHeaderSchema` excludes workflow.

- [x] **Step 1:** Write failing route tests for AC-011/012/013/031: valid linear legacy payload unchanged; explicit DAG round-trips; both empty arrays; one array absent 400; cycle/self/duplicate/unknown-kind/gateway arity/mode/next-unlock/branch-key/default/conditional-AND-join/condition invalid refusals with 400 `{message, violations}` and zero row changes, including missing decider, conflicting default, single-successor branch key; invalid conditions never run code; SPK version/stale 409; fields-only save keeps step ids. Run RED.
- [x] **Step 2:** Implement schemas, validation orchestration, transactional replacePlan and read projection; keep preset and ordered composer paths linear and existing UI tests green. Generate the client and run contract tests.
- [x] **Step 3:** Run `pnpm --filter @bmi/api test:int -t "workflow plan|AC-ENG-011|AC-ENG-012|AC-ENG-013|AC-ENG-031"` plus SPK regression tests; commit `feat(spk): DAG plan save, validation and read contract [TASK-318, REQ-ENG-018, REQ-ENG-020, REQ-ENG-024, DEC-198]`.

### Task 6: Decision endpoint, detail read model and read-only timeline

**Files:**
- Create `apps/api/src/engine/workflow/split-decision-service.ts` and `http/spks/junction-decisions.controller.ts` (or a focused controller beside `steps.controller.ts`).
- Modify `apps/api/src/core/spk/spk-list-service.ts`, `ports/spks.ts`, `infra/db/spk-gateways.ts`, `core/steps/split-policies.ts`, `http` module registration; shared `SpkDetailSchema`/new `SplitDecisionRequestSchema`/response schemas.
- Create `apps/api/test/integration/engine/split-decision.test.ts`, `spk/workflow-read.test.ts`; modify `apps/web/components/spk/{SpkDetail.tsx,spk-format.ts,spk-detail.test.tsx}` (or new workflow-format helper).
- Regenerate client and commit it.

**Interfaces — produces:** `SpkDetail.workflow = { gateways, edges, decisions, events }` with every field listed in design §5.43 Review changes item 9 (ids, owner kind/id, nodeTitle, mode/direction, status, branch keys/target names/conditionResult/active/isDefault, deciderRole, defaultBranchKey, snapshot, decider name/role, time, source, `allowedActions:['decide']` only on a held allowed row; events with id and frozen outcome). `POST /spks/:id/junction-decisions/:decisionId/decide`, Idempotency-Key, body `{branchKeys:string[]}`, response `{spk:{id,status,version}, decision}`; 403 for capability/role, then 409 exact conflict for allowed decider on non-live/decided row, 404 unknown id. Only live decisions in `decisions`; superseded history only in events. Web History renders read-only workflow rows newest first with WIB time, actor/System, source and branch outcome; no `Decide…` control in this task.

- [x] **Step 1:** Write failing tests for exact read fields, hidden superseded rows, `allowedActions`, decision outcomes Auto/Manual/Default, AC-026 role/capability and System Admin, AC-027 finality/snapshot unchanged after source change and second decision 409, concurrent two deciders (one 200, one 409, one live row), idempotent replay, invalid membership/duplicate/arity, unknown id 404, notification only from the hold and not from decision commands. Add web component tests for the read-only timeline and absent `Decide…`. Run RED.
- [x] **Step 2:** Implement the engine decision command, policy check order, route, read projection and web history rows. Ensure `core` never imports engine and only the engine method writes decision/edges/events. Update client generation.
- [x] **Step 3:** Run targeted integration and `pnpm --filter @bmi/web test -- spk-detail workflow`; commit `feat(spk): workflow decisions API and timeline exposure [TASK-318, REQ-ENG-021, REQ-ENG-024, DEC-198]`.

### Task 7: SPK document template v3 and freeze

**Files:**
- Modify `packages/shared/src/schemas/documents.ts`, `packages/shared/src/documents/spk-document.ts` (and its fixture/tests), `apps/api/src/ports/spk-documents.ts`, `infra/db/spk-document-source.ts`, `core/spk/{spk-document-model,spk-document-service,spk-document-pdf*}.ts`, `infra/db/completion-effects.ts`, `apps/api/test/integration/spk/spk-document*.test.ts`, `apps/api/src/core/spk/spk-document-*.spec.ts`, `apps/web/components/spk/spk-document.test.tsx`.
- Add `apps/api/test/fixtures/spk-document/v3-{normal,maximal}.json`, `v3-normal.pdf`, `v3-maximal.pdf` and v3 goldens generated from the approved renderer; keep all v1/v2 files unchanged.

**Interfaces — produces:** `SPK_DOCUMENT_TEMPLATE_VERSION = 3`; `SpkDocumentV3` (v2 shape plus each step’s display `title` and `workflowDecisions[]`). New renderer branch for 3 uses the v2 layout with display titles and `Workflow decisions` after the total step line before Cost; v1/v2 branches byte-identical. `DocumentSource` adds title/display name and workflow decisions; live and frozen reads include the new fields; `freezeSpkDocument` stores template 3 for new completions. Stored v1/v2 parse/render and keep checksums.

- [x] **Step 1:** Write failing shared/API tests titled `REQ-SPKD-001`, `AC-ENG-027`, `AC-ENG-029`, `AC-ENG-030` and `DEC-193`: v1/v2 golden checksum/HTML unchanged; v3 normal/maximal deterministic; step Title fallback/override; Workflow decisions section for unreached gateway (status only), Auto/Manual/Default, active/not-taken branch labels, held gateway/step split, no inactive branch in required work; no new section on v1/v2; freeze version 3 and stored snapshot read. Run RED.
- [x] **Step 2:** Implement model/schema/renderer/source/freeze and fixtures; keep v1/v2 render byte-identical. Run shared/API tests and PDF golden tests (Chromium expected). Commit `feat(document): SPK template v3 with workflow decisions [TASK-318, REQ-ENG-024, REQ-SPKD-001, DEC-193]`.

### Task 8: Refresh the three SPK artboards

**Files:** modify `Design Artifact/spk/{SPKDocument,SPKDetail,SPKDetailVerify}.html`; static artboard render checks only. Do not alter old plan evidence.

**Interfaces:** artboards show the new read-only workflow history and v3 Workflow decisions section in the existing BMI visual language. Sample states include automatic decision, held decision, manual/default decision and a not-taken branch; `SPKDetail`/`SPKDetailVerify` show `Decide…` only where the approved end-state screen says, but the TASK-318 working-app QA records that the button/form is deliberately TASK-319. Gateway labels are human-readable. No role-based visibility is copied.

- [x] **Step 1:** Update the three artboards; render/screenshot each at 1440×900 with the existing artifact server and verify no console errors, text labels and colour-independent state. This is the visual target for Task 10's app QA, not the app QA itself.
- [x] **Step 2:** Commit the artboards `docs(design): refresh TASK-318 SPK exposure artboards [TASK-318, DEC-183, DEC-193]`.

### Task 9: Independent whole-branch review and fix wave

**Files:** all branch files; review report is recorded later in `specs/evidence/TASK-318.tdd.md`.

- [x] **Step 1:** Before starting the final reviewer, ask the owner as WORKFLOW_STANDARDS D2 requires. A fresh read-only reviewer reads the whole branch diff against this plan’s Review Focus, design §5.43 including Review changes and the PRD; report Critical/Important/Minor. Fix every Critical/Important test-first and list deferred Minor findings in evidence. Record verdict, counts and fixes.
- [x] **Step 2:** Re-run the suites affected by each fix and `git diff --check`; commit each finding’s tests and fix. Do not start QA until every Critical/Important is resolved or explicitly ruled by the owner.

### Task 10: QA after review, full gates, evidence, PR and merge gates

**Files:** QA screenshots under `specs/evidence/TASK-318/` (or an equivalent committed evidence folder) and `specs/evidence/TASK-318.tdd.md`; modify `specs/tools/tasks.source.mjs` (`done: true`, scope/ids), regenerate `specs/tasks.md`, `specs/decision-index.md`, `specs/acceptance-tests.md`; modify `specs/CONTEXT.md` (Resume + session row 87) and `AGENT_LOG.md` (newest row incl. workflow audit). Do not edit accepted old plans or `.data/` secrets.

- [x] **Step 1 (QA, after the final review):** Start the minimum services for `bmi_trial` on the current code, exercise realistic seeded and hand-entered DAG data (multiple starts, XOR/OR, held default, auto and manual decisions), and capture screenshots of `SPKDetail`, `SPKDetailVerify` and `SPKDocument` in each relevant state at 1440×900 as the allowed roles. Compare layout, labels, states and keyboard/contrast with the Task 8 artboards; fix any drift test-first and recheck. Stop every server you started.
- [x] **Step 2 (full gates):** Run the task `_Verify_`: shared pure unit tests, API integration tests for all AC-ENG-011..031 through real routes/fixtures, migration/backfill/trigger tests, document golden tests, then `gate` (`pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm check:layers`, `pnpm check:client`, `pnpm check:secrets`, `node specs/tools/check-coverage.mjs --tests`). Run unit and full integration; list local-only failures by name, never as passed. Run web unit tests and the touched-screen E2E regression (`create-spk.spec.ts`, `create-spk-flw-pln-03.spec.ts`, `spk-list.spec.ts`, `spk-presets.spec.ts`, `steps-flw-pln-05.spec.ts`, `steps-flw-mec-07.spec.ts`, `completion-flw-pln-07.spec.ts`, `completion-flw-apr-03.spec.ts`, `spk-document.spec.ts`) plus new timeline tests. Keep a commit table (task, commit, test run), and leave no process running.
- [x] **Step 3 (evidence and records):** Write `specs/evidence/TASK-318.tdd.md` using the TASK-304 model: owner questions/DECs DEC-193..198, ADR-0002 review verdict/blocks/should-fix/nits/rulings, plan ledger, RED/GREEN table per suite, gates and known local-only failures, migration result, QA table/screenshots, final review and deferred Minors, rulings, skills actually loaded/not available. Include the CI result only after it exists. Mark TASK-318 done and regenerate/check coverage; update `CONTEXT.md` and `AGENT_LOG.md` with commits, gates, migration 0026 and workflow audit. Commit `docs(spec): complete TASK-318 records and evidence [TASK-318]`; push.
- [ ] **Step 4 (PR and merge gates):** Report to the owner in Indonesian with screenshots from the running app, built scope, test counts, known local-only failures and workflow audit; ask for the literal PR gate. Only on `Ya, buat PR`, create the PR with IDs, design/plan/evidence links, changes, RED→GREEN, gates, reviews, QA; check exact-head CI green and that AC-ENG tests ran. Only on `Ya, merge setelah hijau`, squash-merge, record the merge on main per Part F, stop all processes, and report PR link, merge commit, CI result and next runnable task (expected TASK-319; verify dependencies). Do not start the next task.

## Self-check

- **Spec coverage:** Every REQ-ENG-018..025 and AC-ENG-011..031 maps to Task 1 (pure), Task 2 (storage), Task 3 (runtime/decision/R12/notice), Task 4 (T3/T11/T13 integration), Task 5 (plan validation/save), Task 6 (read/decision route/timeline), Task 7 (document v3), Task 8 (artboards), Task 9 (review), Task 10 (QA/gates/evidence). REQ-SPKD-001 and DEC-193..198 are explicitly covered in Tasks 3, 4, 6, 7, 8, 9 and 10. No requirement is assigned to TASK-319 or later.
- **Step scan:** Every task has one deliverable, exact files/interfaces, a RED command/behavior and a GREEN commit; no “handle appropriate cases” or TBD. A few shared helpers may be named consistently (`WorkflowEngine`, `workflowBlockers`, `stepLabels`, `evaluateSplit.branchResults`).
- **Type consistency:** The same names and return fields flow from Task 1 into Tasks 3–7; `SpkDetail.workflow` fields are fixed in Task 6; `split_default_branch_key` is derived consistently; `0026` is the only new migration file.
- **Review Focus:** All five risk classes name the owning task and a test; the five earlier ADR-0002 review findings are folded into DEC-198 and this plan’s Global Constraints.
- **Proportion:** The plan names interfaces, exact values and test intent; bodies are left to implementation. It is longer than an ordinary UI plan because TASK-318 spans shared rules, a migration, a stateful engine and a versioned document, but it is not a transcript.

## Execution ledger

- **Task 1 ruling:** `FieldValue` is `{ type: ConditionFieldType; value: ConditionLiteral }` rather than a bare scalar in the interface sketch above. `evaluateSplit` receives no registry parameter, and exact money/quantity vs whole-string text comparison needs the declared type carried by the snapshot. This changes no product behaviour and keeps the snapshot self-describing; cost if wrong is a small type-shape adjustment in Tasks 3–7.
- **Task 1:** commit `85f0bcb`; shared workflow tests 18/18 (initial RED 18 failed), full shared 631/631, typecheck and lint green.
- **Task 2:** migration `0026_workflow_graph.sql`, Drizzle mirror and DB tests committed together; RED observed with 0026 withheld (6 failed), GREEN 6/6; DB conventions/drift/step-freeze 23/23; API typecheck/lint green. The SQL order is tables/columns → backfill → final triggers.
- **Task 2:** commit `df85e4a`.
- **Task 3:** WorkflowEngine, graph/condition ports and Drizzle adapters, notice and R12 action. First engine integration run had two real failures: a join gateway correctly stays `Locked` until an active predecessor arrives (the test was corrected; `Pending` starts only then), and the held-split notice named the step number instead of its display name (fixed to `Dummy` from the module name); 6/6 engine integration and 7/7 module-catalog unit tests green. Shared 18/18 and API typecheck/lint green.
- **Task 3 commit:** `6586445`.
- **Task 3 ruling:** the completion-obligation required set uses an edge only when `active === true`. This follows DEC-198: an unevaluated `After_Verified` successor and a held split's unselected successors are not active work yet; an evaluated open split itself (and a non-Done required gateway) remains the blocker. This supersedes the earlier "active NULL counts as required" sentence for obligation accounting only; the fixed point still holds such nodes unreached until their gate.
- **Task 4:** wired `WorkflowEngine` into Submit/Verify (graph locks after files, before module hooks), T3 start opening, T11 and the completion request/approval guards plus the first Stock Opname completion hook. Removed the legacy sequence-only opening/notice code and step-lifecycle tests; direct fixtures and both seed scripts now write explicit linear edges, and the legacy composer `replace` also writes its chain. DEC-194 sentence covers both request and approval; new audit entity `spk_workflow_edge` (and gateway/decision) mapped to SPK.
- **Task 4 verification:** API 406/406 unit tests, typecheck and lint green; targeted real-transaction suites `step-submit` 21/21, `approvals` 16/16, `step-verify` 28/28, `completion` 25/25, `completion-gateways` 9/9. Full integration run reached only the known local-only failures `identity-schema` BR-10 and `real-transactions` NFR-14 plus missing local Redis queue timeouts; the one old sentence assertion was updated and `completion.test.ts` reran 25/25. CI remains the authority for local-only failures.
- **Task 5:** added DAG plan input/read schemas and generated client; `buildWorkflowPlan` validates explicit DAGs and derives the legacy linear chain, defaults XOR/OR decider to Planner, derives `split_default_branch_key` from the single `is_default` edge, refuses half a graph, cycles, self-edges, duplicate nodes, invalid branch keys, bad conditions and default conflicts before writes. `replacePlan` writes steps/gateways/edges in one transaction and `Spk.workflow` reads canonical `Step:<id>`/`Gateway:<id>` keys. The existing empty Create Draft remains valid; explicit empty graph is refused.
- **Task 5 ruling:** the generated OpenAPI cannot carry the recursive `ConditionExprSchema` (Zod emitted an invalid `__shared#/$defs` ref). The edge `condition` is open in the wire schema and is validated by shared `validateCondition` in the plan service before write; domain `ConditionExpr` remains unchanged.
- **Task 5 verification:** API typecheck/lint and 406/406 unit tests green; shared workflow 18/18; `create-spk.test` 11/11 (four new TASK-318 tests including validation, canonical read, gateway round-trip, T3 1a/1b opening); `step-composer.test` 14/14; `spk-presets` 22/22; `workflow-graph-0026` 6/6; shared build, client build/typecheck and web typecheck green.
- **Task 6:** added the manual decision command (`POST /spks/:id/junction-decisions/:decisionId/decide`), shared `split-policies` auth table (`spk.create` plus configured role / System Admin), `WorkflowEngine.decide` (lock order, auth before conflict, snapshot finality, edges, `decision_recorded` event/audit, fixed point), and the explicit `SpkDetail.workflow` read model (gateways, edges, live decisions only, frozen events, branch targets/results, actor names/roles, `allowedActions:['decide']` only for an allowed decider). Web History merges all workflow events newest first with WIB time, actor/System, source and taken/not-taken branch outcome; no `Decide…` control was added (TASK-319 owns the form).
- **Task 6 verification:** API typecheck/lint and 406/406 unit tests green; `create-spk.test` 14/14 (new held-split read/auth, 403/400/404, Manual decision, unchanged snapshot, 409 conflict, idempotent replay, edge outcomes, default source, concurrent decisions, DEC-195 recipients); web `spk-detail` 35/35; regressions `step-submit` 21/21, `completion` 25/25, `approvals` 16/16, `workflow-advance` 6/6; client regenerated and built, web typecheck green.
- **Task 7:** added template 3 (`SPK_DOCUMENT_TEMPLATE_VERSION = 3`), `SpkDocumentV3` with frozen step Titles and `workflowDecisions`, the v3 renderer using the v2 layout plus the Workflow decisions section after the total line and before Cost, and v3-only spacing so the normal fixture stays one A4 page. The document source now reads `spk_assignments.title` and the live graph/decisions; the builder sets version 3 and the freeze path stores it; v1/v2 renderer branches and CSS remain unchanged. Added v3 normal/maximal shared fixtures, approved JSON fixtures, Chromium PDFs and text goldens.
- **Task 7 verification:** shared `documents*` tests 46/46 (new v3 suite covers Titles, Titles fallback, Workflow decisions order/content/escaping, v1/v2 unchanged); API typecheck/lint and 406/406 unit tests green; v3 Chromium goldens pass (normal 1 A4 page, maximal 4 pages with 30 cost rows); document read 10/10, routes 12/12, snapshot 7/7 and `create-spk` 14/14 (includes live v3 document read with held and Manual decision states) passed.
- **Task 8:** refreshed `Design Artifact/spk/SPKDocument.html` with frozen-title step headings and the v3 Workflow decisions table (Auto, Manual, Default, held/Needs_Decision, unreached Locked gateway, taken/not-taken branches) in the Not final and Completed variants; refreshed `SPKDetail.html` and `SPKDetailVerify.html` History with the same read-only states (WIB, actor or System, source, branch outcome) and deliberately added no working-app `Decide…` control (TASK-319 owns the form). Static Chromium renders at 1440×900 of SPKDocument, SPKDocumentCompleted, SPKDetail and SPKDetailVerify (plus the History tab) had zero console/page errors; screenshots stayed in the temp folder, only artboards are committed.
- **Task 9 — independent final whole-branch review:** fresh read-only reviewer inspected HEAD `23818ee` (`origin/main...HEAD`, 108 files) and returned **CHANGES REQUESTED — no Critical, six Important**. I1 cancelled SPK could still be decided/open work; I2 legacy save dropped changed general settings; I3 derived labels and display Titles were missing from read models/timeline/notices/document cost rows; I4 held evaluations recorded all branches as not-taken and superseded/automatic gateway events lost mode/source; I5 a superseded gateway could remain `Needs_Decision` without a live row; I6 engine imported `core/spk` (layering). Fixes with tests: `decide` refuses non-running SPKs and the fixed point gates opening/gateway work on running states; legacy save compares/preserves full step settings and only skips a true no-op; labels/Titles now in `SpkDetailStep`, list `currentStep`, workflow events, submitted-step notices and v3 document headings/cost rows; held events carry `notTaken=[]`, superseded events carry the real mode, automatic `gateway_done` carries `source:Auto`, superseded gateways reset to `Locked`; `workflow-view` moved to `core/steps` and workflow data ports split out of the engine cycle; minor `validateDag` join split-config check tightened; stale E2E template/sentence expectations updated. Deferred Minor: DB trigger id/created_at pinning, AND-split branch workflow events, future-provider registry typing (no live failure).
- **Task 9 verification:** layering `pnpm check:layers` green; shared documents+workflow 64/64; API unit 406/406; API/client/web typecheck and lint green; workflow-advance 9/9 (new cancelled-SPK, held notTaken/auto-source, OR-step-supersede/gateway-reset tests); create-spk 15/15 (new legacy general-settings test and labels/Titles in detail/list/timeline/v3 document); web spk-detail 35/35 and spk-list 8/8; v3 Chromium goldens regenerated (normal 1 page, maximal 4 pages) and passed; client regenerated/built.
- **Task 9 QA follow-up:** live-app History showed the step time events still printed numeric sequence/module name while workflow events used the derived label/title, so the same label/title was propagated through `StepTimeEventView` and `spk-format` as well; the client was regenerated and the live screenshots were recaptured. No Decide control exists in the working app (TASK-319 owns the form).
- **Task 10 PR CI follow-up:** the first exact-head CI run (PR #45) failed the shared coverage gate only: branches 82.63% < 90% because the new workflow pure code had not been exercised for every literal/operator and invalid-plan branch. Added `packages/shared/src/workflow/workflow-branches.test.ts` (8 tests; 27 workflow tests total); local `pnpm --filter @bmi/shared test:coverage` is green with branches 92.00% (1139/1238), statements 98.86%, functions 98.41%, lines 99.13%. Re-running CI on the new head.
- **Task 10 PR CI follow-up 2:** the second exact-head CI run passed shared coverage (including web coverage in the same job) and found two stale API integration expectations caused by TASK-318's intended output changes: `trial-seed.test.ts` asserted the Completed trial document was template v2 (now v3, DEC-193), and `spk-gateway.test.ts` expected old `steps.list` rows without the new plan fields/key. Updated both tests to the TASK-318 contract (`trial-seed` + `spk-gateway` 21/21 locally) and rerunning CI.
- **Task 10 PR CI follow-up 3:** the fourth exact-head CI run passed all 121 API test files but failed the critical `src/engine/**` branch threshold: 84.86% < 90% (all other coverage gates passed). Added two real-transaction `workflow-advance` scenarios: manual decision of a held OR gateway (Manual source, Done, left Open/right Locked, gateway_done Manual) plus automatic AND-split gateway (both branches Open, source Auto), invalid-branch refusal, missing-SPK 404 and supersede with no open evaluation; local `workflow-advance` 11/11, API typecheck/lint green. Rerunning CI.
- **Task 10 PR CI follow-up 4:** the fifth exact-head CI run passed every test and all coverage gates except `src/engine/**` branches at 86.7% (needed 90%; +13 branches from the prior additions). Added six more real-transaction scenarios: linear single-incoming successor, manual ambiguous XOR gateway with a gateway target (true branch results), missing/forbidden/superseded/now-AND decision refusals, partial AND-split reconciliation, decided step-split edge restoration, held-gateway status reset/re-supersede, required OR join waiting with an inactive branch, nonexistent advance/supersede, and cyclic/unknown-endpoint graph defenses. Local `workflow-advance` **16/16**; local single-file workflow-engine branches 274/305 (up from 250/305) and lint/typecheck green; rerunning CI where the complete engine coverage threshold is evaluated.
- **Task 10 PR CI follow-up 5:** the sixth exact-head CI run passed all tests/gates except `src/engine/**` branches at 89.25% (needed 90%). Added final defensive scenarios in `workflow-advance`: held branch with unknown condition result before manual decision, pre-activated join outgoing edge, a malformed split branch with no branch key (clear refusal), an orphan decision owner (404), and an AND gateway with one partially active outgoing edge; local `workflow-advance` **18/18**, lint green, local single-file workflow-engine branches 280/305 (+6 globally). Rerunning CI on the final test head.
- **Task 10 PR CI follow-up 6:** the seventh exact-head CI run passed all tests/gates except `src/engine/**` branches at **89.95%** (636/707; one branch short of 90%). The pre-activated join scenario had replaced the original join's not-yet-active outgoing branch, so the two join scenarios now cover both outcomes: the original join test is restored and a separate ready AND join with an already-active outgoing edge is added. Local `workflow-advance` **19/19**, lint green. Rerunning CI on this final test head.
