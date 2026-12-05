# TASK-206 Assign, reassign, claim and release a step: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Planner or the System Admin assigns and reassigns a step from SPKDetail, the first executor's first action claims an unassigned step, and the holder releases it from the step page (REQ-ENG-011, AC-ENG-006, FLW-PLN-09).

**Architecture:** A new engine service `StepAssignService` beside `StepTimeService` and `StepVerifyService`, on the same `EngineGateways` unit of work, lock order (SPK, then steps) and policy table (`core/steps/step-policies.ts`). Two step actions (`assign`, `release`) join the table, so SPKDetail's and the step page's `allowedActions` come from it. The cancel notice reaches step people through a new `SpkGateway.stepPeople` port in `core/spk`. Web adds two dialogs and the buttons.

**Tech Stack:** NestJS, Drizzle on PostgreSQL, Zod in `@bmi/shared`, Next.js, Vitest, Playwright.

**Spec:** `specs/design.md` §5.30 (approved, DEC-156, DEC-157); `PRD.md` DEC-156, DEC-157; `docs/prd/areas/4.2-eng.md` REQ-ENG-011, AC-ENG-006.

## Global Constraints

- The entity is SPK everywhere; never "WO".
- Hexagonal: `core/**` and `engine/**` never import `infra/`, `drizzle-orm`, `pg`, `@nestjs/*`; `engine/` imports from `core/` only `iam`, `idempotency`, `steps`; `core/` never imports `engine/`.
- Buttons and permissions from capabilities and `allowedActions`, never a role name (DEC-93).
- Every write action: one transaction under an Idempotency-Key (`runIdempotent`), `lockStep` first, the conflict as 409 before `assertAllowed`, an audit record.
- No migration; no §3 or §9 change.
- After any API contract change: `pnpm gen:client && pnpm --filter @bmi/api-client build`; `pnpm check:client` passes.
- Test titles start with their ID (AC-ENG-006, REQ-ENG-011, DEC-156, DEC-157, FLW-PLN-09).
- Integration tests run with `TZ=UTC`.
- Sentences (exact): "The steps of this SPK cannot be assigned now.", "This step can no longer be assigned.", "The steps of this SPK cannot be released now.", "This step can no longer be released.", "This step is not assigned.", "Pause the step before you release it.", "Only the assignee of this step may release it.", "This step was assigned to someone else meanwhile. Reload the SPK.", "Pick an active user who can execute this step.", "This step is already assigned to <name>.", "Write a reason to reassign the step.", "Write a reason to release the step.".

## Review Focus

1. A reassign of a running step: the clock keeps running for the new assignee; the old assignee's Pause is 403 (Task 4, test "DEC-157 [9]").
2. A Planner opens the dialog, another Planner reassigns first: the stale submit is 409 and the dialog reloads (Task 4 stale test; Task 6 dialog 409 test).
3. A release of a paused step, then another executor resumes: the Resume claims it and the audit shows the claim (Task 3 claim test, Task 4 release-then-resume test).
4. A user whose role lost the module's execute capability is not offered and cannot be assigned (Task 4 "DEC-157 [3]").
5. The same user reassigned A→B→A→B: B is notified each time (Task 4 dedupe test).

---

### Task 1: Shared contract

**Files:**
- Modify: `packages/shared/src/schemas/spks.ts` (STEP_ACTIONS, new schemas), `packages/shared/src/permissions/index.ts` (`passesHolderCheck`)
- Test: `packages/shared/src/schemas/spks.test.ts`, the test file of `passesAssigneeCheck`

**Interfaces — Produces:**
- `STEP_ACTIONS` gains `'assign'`, `'release'`.
- `ASSIGNABLE_STEP: readonly AsgStatus[] = ['Locked', 'Open', 'In_Progress']`.
- `StepAssignRequestSchema` strict `{ userId: int > 0, reason?: string (trimmed, blank → undefined, max 500), expectedAssigneeId: int > 0 | null }`; type `StepAssignRequest`.
- `StepReleaseRequestSchema` strict `{ reason: string trimmed 1..500, "Write a reason to release the step." }`; type `StepReleaseRequest`.
- `StepAssigneesSchema = { users: { id: number, name: string, role: Role }[] }`; type `StepAssignees`.
- `passesHolderCheck(role: Role | null, userId: number, assignedTo: number | null): boolean` = `assignedTo !== null && (assignedTo === userId || role === 'System_Admin')`.

- [ ] Step 1: tests: `STEP_ACTIONS` contains assign and release; the assign request refuses extra keys, a missing `expectedAssigneeId`, a 501-character reason; a blank reason parses to undefined; the release request without a reason fails with the sentence; `passesHolderCheck` false for an unassigned step (the System Admin included), true for the holder and for the System Admin on a held step.
- [ ] Step 2: `pnpm --filter @bmi/shared test -t "DEC-156"` → FAIL.
- [ ] Step 3: implement.
- [ ] Step 4: PASS; `pnpm --filter @bmi/shared build`.
- [ ] Step 5: commit `feat(shared): assign and release step contract [TASK-206, REQ-ENG-011, DEC-156]`.

### Task 2: Policies

**Files:** Modify `apps/api/src/core/steps/step-policies.ts`; Test `apps/api/src/core/steps/step-policies.spec.ts`.

**Interfaces — Produces:**
- `STEP_MESSAGES` gains `notAssignable`, `assignClosed`, `notReleasable`, `releaseClosed`, `notAssigned`, `pauseBeforeRelease`, `notHolder` (the sentences above).
- `assignConflict(item: StepItem): string | null`: SPK not Active or In_Progress → `notAssignable`; status not in `ASSIGNABLE_STEP` → `assignClosed`.
- `releaseConflict(item: StepItem): string | null`: SPK not Active or In_Progress → `notReleasable`; status not Open or In_Progress → `releaseClosed`; `assignedTo === null` → `notAssigned`; `In_Progress && tracksWorkTime && !paused` → `pauseBeforeRelease`.
- `stepPolicies(...)` gains `assign: { anyOf: ['step.assign'], rules: [asRule(assignConflict)] }` and `release: { anyOf: executeCodes, rules: [asRule(releaseConflict), holdsModuleCapability, isHolder] }`; `STEP_CONFLICTS` gains both.

- [ ] Step 1: tests (titles `DEC-156 …` / `DEC-157 …`): assign 409 sentence in every SPK status but Active and In_Progress, and for Submitted, Verified, Skipped; assign allowed for Locked, Open, In_Progress with `step.assign`, refused without it (403); release: a running tracked step → `pauseBeforeRelease`; paused → allowed for the holder; an untracked In_Progress step not paused → allowed (DEC-157 [1]); unassigned → `notAssigned`; another executor → `notHolder`; the System Admin on another user's step → allowed; Pending_Amendment → `notReleasable`.
- [ ] Step 2: `pnpm --filter @bmi/api test -t "step-policies"` → FAIL.
- [ ] Step 3: implement.
- [ ] Step 4: PASS.
- [ ] Step 5: commit `feat(steps): assign and release policies [TASK-206, REQ-ENG-011, DEC-156, DEC-157]`.

### Task 3: Ports, gateways, audit id, claim trace

**Files:**
- Modify: `apps/api/src/ports/engine.ts`, `apps/api/src/infra/db/engine-gateways.ts`, `apps/api/src/ports/accounts.ts`, `apps/api/src/infra/db/account-gateways.ts` (`DrizzleAuditGateway.write` with `.returning({ id })`), every audit fake `tsc` points to, `apps/api/src/engine/step-time-service.ts`, `apps/api/src/engine/step-service.ts`, `apps/api/src/engine/step-context.ts`, `apps/api/src/engine/step-verify-service.ts`
- Test: `apps/api/test/integration/engine/step-time.test.ts`

**Interfaces — Produces:**
- `AuditGateway.write(entry: AuditEntry): Promise<number>`.
- `StepGateway.claim(stepId: number, claim: { userId: number; at: Date }): Promise<void>`.
- `StepGateway.setAssignee(stepId: number, holder: { userId: number; at: Date } | null): Promise<void>` (both columns and `updated_at`).
- `StepGateway.assignee(userId: number, capability: PermissionCode | null): Promise<AssigneeRow | null>`, read `FOR SHARE`; `AssigneeRow = { id: number; name: string; role: Role; active: boolean; holdsCapability: boolean }` (`active` = `is_active` and not soft-deleted).
- `StepGateway.assignees(roles: readonly Role[], capability: PermissionCode | null): Promise<{ id: number; name: string; role: Role }[]>`: active, role in `roles`, and capability null or a `role_permissions` row for it.
- `claimAudit(step: EngineStepRow, actor: Actor)` in `step-context.ts`: `{ assignedTo: { before: null, after: { id, name } } }` when the step was unassigned, else `{}`; spread into the `after` of the audit of every claiming action (start, start earlier, first action, pause, resume, submit).
- `spkDetailStepOf(policies, catalog, actor, spkStatus, step, stamps): SpkDetailStep` in `step-context.ts`, moved from `StepVerifyService.decisionStep` (DEC-157 [14]).
- `pauseOrResumeIn` claims an unassigned step with `{ userId: actor.user.id, at: time.at }`.

- [ ] Step 1: integration tests `DEC-157 [6] a Resume of an unassigned paused step claims it at the Resume time and records assignedTo in step_resume` (the step unassigned by SQL until Task 4 exists) and `DEC-157 [6] a Start of an unassigned step records the claim in step_start`.
- [ ] Step 2: `pnpm --filter @bmi/api test:int -t "DEC-157"` → FAIL.
- [ ] Step 3: implement.
- [ ] Step 4: PASS; `pnpm --filter @bmi/api typecheck`; the `step-submit`, `step-time` and `step-verify` suites still pass.
- [ ] Step 5: commit `feat(engine): claim on pause and resume, claim trace, audit id [TASK-206, REQ-ENG-011, DEC-157]`.

### Task 4: StepAssignService, routes, cancel notice (AC-ENG-006)

**Files:**
- Create: `apps/api/src/engine/step-assign-service.ts`, `apps/api/test/integration/engine/step-assign.test.ts`
- Modify: `apps/api/src/http/spks/steps.controller.ts`, the engine providers in `apps/api/src/app.module.ts`, `apps/api/src/ports/spks.ts` and `apps/api/src/infra/db/spk-gateways.ts` (`stepPeople`), `apps/api/src/core/spk/spk-service.ts` (`approverCancel`), `apps/api/test/integration/harness/modules.ts` (a second Mechanic), `apps/api/test/integration/spk/spk-approver-cancel.test.ts`, `packages/api-client` (generated)

**Interfaces:**
- Consumes: Task 1 schemas, Task 2 policies, Task 3 gateway methods and `spkDetailStepOf`.
- Produces: `StepAssignService.assignees(actor, spkId, stepId): Promise<StepAssignees>`; `assign(actor, spkId, stepId, body: StepAssignRequest, key): Promise<IdempotentResponse>` (body `StepDecisionResponse`); `release(actor, spkId, stepId, body: StepReleaseRequest, key): Promise<IdempotentResponse>` (body `StepWorkspaceResponse`, from the workspace builder of `StepTimeService`, exported for reuse). Routes `GET /spks/:id/steps/:stepId/assignees` (`step.assign`), `POST …/assign` (`step.assign`, Idempotency-Key), `POST …/release` (`ModuleExecuteGuard`, Idempotency-Key). `SpkGateway.stepPeople(spkId): Promise<number[]>` (distinct active `assigned_to` and `executed_by`).
- `assign` order: `lockStep` → `assignConflict` (409) → `assertAllowed` → `expectedAssigneeId` (409) → target (400) → reason (400) → `setAssignee` → audit `step_assign` or `step_reassign` → notices (`spk:<id>:step:<stepId>:assign:<auditId>`; the previous assignee only when active and not the actor).
- `release` order: `lockStep` → `assertModuleAvailable` → `releaseConflict` (409) → `assertAllowed` → `setAssignee(null)` → audit `step_release` (the holder in `before`) → notice to the active Planners but the actor (`…:release:<auditId>`).
- `assignees`: 404 unknown; 403 without `step.assign`; 409 `assignConflict`; ordered by `executor_roles` order, the System Admin last, then name; the current assignee left out.

- [ ] Step 1: `step-assign.test.ts`, every title prefixed with its ID:
  - `AC-ENG-006` Agus starts the unassigned step and holds it; Dedi's workspace lists no execute action and names Agus; Dedi's Start is 403 "This step is assigned to Agus …"; the Planner reassigns to Dedi with a reason (200), Agus and Dedi each get one notice; Agus's Pause 403, Dedi's Pause 200 (DEC-157 [9]).
  - `REQ-ENG-011` reading the workspace claims nothing; the assignee list is the active Mechanics and the System Admin without the current assignee; `DEC-157 [3]` with the module capability removed from the Mechanic's `role_permissions`, Dedi is not listed and assigning him is 400.
  - a Locked step assigned without a reason (200); the previous submit opens it and its open notice goes to Dedi.
  - a reassign without a reason 400; a Planner as target 400; an inactive target 400; the same assignee 400; a stale `expectedAssigneeId` 409; Pending_Amendment 409; Submitted 409; without `step.assign` 403; `GET …/assignees` 409 for a Submitted step (DEC-157 [7]).
  - `DEC-59` a reassign changes only `assigned_to`, `claimed_at`, `updated_at` (row snapshot); the `step_time_events` count is unchanged.
  - release of an Open step: unassigned, the active Planners notified, not the releaser; a running step 409 "Pause the step before you release it."; a paused step 200, then Agus's Resume claims it; an untracked In_Progress step 200 (DEC-157 [1]); another executor 403; the System Admin 200 with the holder in the audit `before`; an unassigned step 409.
  - `DEC-157 [2]` A→B→A→B notifies B twice.
  - a replay with the same key returns the same body and writes one audit record.
  - `DEC-157 [4]` in parallel on real transactions: two assigns (one 200, one 409); assign with a Start on an unassigned step (never both 200); release with Resume (at most one Resume event, one consistent holder); assign with release; approver cancel with assign.
  - the audit records `step_assign`, `step_reassign`, `step_release` with before, after and reason.
  - the allowedActions contract (statuses `[403, 409]`) for `assign` and `release`.
  - in `spk-approver-cancel.test.ts`: `DEC-156` the cancel notice reaches the assignee and the last submitter once each, never the actor, and not an inactive assignee (DEC-157 [8]).
- [ ] Step 2: `pnpm --filter @bmi/api test:int -t "AC-ENG-006|REQ-ENG-011|DEC-156|DEC-157|DEC-59"` → FAIL.
- [ ] Step 3: implement the service, the routes with `@ApiContract`, the providers, `stepPeople` and the cancel notice.
- [ ] Step 4: PASS; `pnpm gen:client && pnpm --filter @bmi/api-client build && pnpm check:client`; `pnpm check:layers`.
- [ ] Step 5: commit `feat(engine): assign, reassign and release a step, cancel notice to step people [TASK-206, REQ-ENG-011, AC-ENG-006, DEC-156, DEC-157]`.

### Task 5: E2E seed and FLW-PLN-09 (RED)

**Files:** Modify `apps/web/e2e/global-setup.ts` (account `dedi`: "Dedi E2E", `dedi@e2e.test`, Mechanic) and `apps/api/src/infra/db/e2e-database-cli.ts` (an Active SPK "Assign me" with one Open unassigned Dummy step and its Open event); Create `apps/web/e2e/steps-flw-pln-09.spec.ts`.

- [ ] Step 1: spec `FLW-PLN-09 assign a step`: Agus opens step 1 of "Assign me" and presses Start work; Dedi opens it and sees it read only with Agus and no Start work; the Planner presses Reassign on the step card, picks Dedi, writes a reason, Assign, and the card names Dedi; Dedi pauses (Break or shift ended) and releases it with a reason, landing on SPKDetail; the Planner sees Assign on the card again and the release notice in the bell.
- [ ] Step 2: build and run it (`E2E_SERVER_START_MS=300000`): FAIL (no Reassign button).
- [ ] Step 3: commit `test(e2e): FLW-PLN-09 assign a step, RED [TASK-206, FLW-PLN-09]`.

### Task 6: Web

**Files:**
- Create: `apps/web/components/spk/AssignStepDialog.tsx`, `apps/web/components/spk/assign-step-dialog.test.tsx`, `apps/web/components/steps/ReleaseStepDialog.tsx`, `apps/web/components/steps/release-step-dialog.test.tsx`
- Modify: `apps/web/lib/steps-api.ts` (`assignees`, `assign`, `release`), `apps/web/components/spk/StepTracker.tsx` (StepCard), `apps/web/components/spk/SpkDetail.tsx`, `apps/web/components/steps/StepPage.tsx`, `spk-detail.test.tsx`, `step-page.test.tsx`, `lib/steps-api.test.ts`

**Interfaces:** Consumes the Task 4 routes through `@bmi/api-client`. `AssignStepDialog({ spkId, step: SpkDetailStep, onDone, onClose })`; `ReleaseStepDialog({ spkId, stepId, onDone, onClose })`.

- [ ] Step 1: web tests: the StepCard shows Assign when `allowedActions` has `assign` and no assignee, Reassign with one, nothing without; the dialog title "Assign step 3 Mechanic Action" or "Reassign …", options role then name, Assign disabled until a user is picked, a reassign without a reason shows "Write a reason to reassign the step." and sends nothing, the request carries `expectedAssigneeId`, a 409 shows its sentence and reloads; the step page shows Release step only when `release` is listed (time bar end; the action row for an untracked step); the release dialog needs a reason, sends it and goes to `/spk/:id`.
- [ ] Step 2: `pnpm --filter @bmi/web test -t "assign|release|spk-detail|step-page"` → FAIL.
- [ ] Step 3: implement to the AssignStep and ReleaseStep artboards (DESIGN.md tokens; no artboard HTML copied).
- [ ] Step 4: PASS; build the web; `e2e/steps-flw-pln-09.spec.ts` → PASS.
- [ ] Step 5: commit `feat(web): AssignStep and ReleaseStep dialogs, Assign and Reassign on step cards [TASK-206, REQ-ENG-011, FLW-PLN-09]`.

### Task 7: Gates, evidence, docs, QA

- [ ] build, typecheck, lint, unit, int, the E2E of FLW-PLN-09 and the SPKDetail regressions (`spk-list`, `steps-flw-mec-07`, `steps-flw-pln-05`, `steps-flw-mec-04`, `approvals-flw-apr-05`), `pnpm check:layers`, the Drizzle drift (D-12) and §9.0 conventions tests, `pnpm check:client`, `node specs/tools/check-coverage.mjs --tests`.
- [ ] `specs/evidence/TASK-206.tdd.md`: the ADR-0002 review, test counts, artboard QA, local-only failures apart, skills loaded.
- [ ] `tasks.source.mjs` TASK-206 `done: true` → `build-tasks.mjs` → `check-coverage.mjs`; `specs/CONTEXT.md` row 58 and the resume block (spec v2.69, next task); `AGENT_LOG.md` with the workflow audit.
- [ ] QA in the browser pane at 1440 x 900: AssignStep and ReleaseStep against their artboards; SPKDetail regression.
- [ ] commit `docs(spec): TASK-206 evidence, CONTEXT and AGENT_LOG [TASK-206, REQ-ENG-011, AC-ENG-006]`; push.
