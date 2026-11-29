# TASK-204 Step time Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every step that tracks work time is started, paused, resumed and submitted through an append-only time log per attempt, a System Admin can correct a recorded time, and a module without work time is claimed by its first action, on the server, a shared step page and SPKDetail.

**Architecture:** The pure time rules live in `core/steps/step-time.ts`, and the step policy table in `core/steps/step-policies.ts` decides every action (409 for state, 403 for permission). `engine/step-time-service.ts` runs each action in one idempotent transaction, with SPK then steps locked. Drizzle adapters stay in `infra/db/engine-gateways.ts`. The web gets one step page and three dialogs over the generated client.

**Tech Stack:** NestJS, Drizzle and plain SQL migrations on PostgreSQL 16, Zod in `@bmi/shared`, Next.js App Router, Vitest, Playwright.

**Spec:** `specs/design.md` §5.28 (approved, DEC-152, DEC-153); PRD `docs/prd/areas/4.2-eng.md` REQ-ENG-012 to 017, AC-ENG-007 to 010; `docs/prd/flows.md` FLW-MEC-07.

## Global Constraints

- Hexagonal: `core/**` and `engine/**` import only `ports/`, `@bmi/shared`, `core/iam`, `core/idempotency`, `core/steps`; never `infra/`, `modules/`, Drizzle or Nest HTTP types (dependency-cruiser).
- Permissions from capabilities and `allowedActions` only, never a role name in a button decision (DEC-93); `passesExecutorCheck` remains the one role predicate (DEC-146).
- Every mutating route needs an `Idempotency-Key` and runs in `runIdempotent` (NFR-01); `spks` updates use `updateWithVersion` (NFR-03).
- `step_time_events` and `step_time_corrections` are append-only; corrections never change an event.
- Times are stored UTC and shown WIB as `YYYY-MM-DD HH:MM:SS` / `HH:MM:SS` (NFR-14); request times are ISO 8601 with an offset.
- Sentences (exact): "Press Start before you submit this step.", "Resume the step before you submit it.", "This step is already started.", "This step is already paused.", "This step is not paused.", "This step is assigned to <name>.", "You can start at most 2 hours back.", "A step cannot start before it opened.", "This time is before the step's last event.", "Enter a different time.".
- Pause reasons (C-21): Waiting_Parts "Waiting for parts", Waiting_Vehicle "Waiting for the vehicle", Waiting_Vendor_Agency "Waiting for vendor or agency", Break_Shift_End "Break or shift ended", Other "Other" (note required); Change_Request is system only.
- Start earlier reasons (C-20): Forgot_Start "Forgot to press Start", No_Signal "No signal", Phone_Off "Phone was off"; options 15, 30, 60, 120 minutes ago.
- Limits: start earlier 2 h + 60 s; `clock_flag` and "recorded later" at more than 10 minutes; `onBehalfOf` 1 to 150 characters; correction reason 1 to 500 characters.
- Test titles start with their ID (AC-ENG-0xx, REQ-ENG-0xx, DEC-153). Engine and `core/steps` coverage at least 90 % (D-09).
- Never stage the untracked `HANDOFF_PROMPT.md`, `check_*.js`, `apps/web/AGENTS.md`, `apps/web/next-env.d.ts`.

## Review Focus

1. A tracked step submitted from Open by an old client: expect 409 "Press Start before you submit this step." and nothing written (Task 6, `REQ-ENG-012 submit from Open is refused`).
2. A Resume sent twice (double tap, different keys): the second is 409 "This step is not paused." and only one Resume event exists (Task 6, `REQ-ENG-013 a second Resume is 409`).
3. The StartEarlier panel when the step opened 20 minutes ago: only "15 min ago" is enabled (Task 9, `C-20 options before the step opened are disabled`).
4. A correction entered in WIB: "2026-11-04 09:05:00" WIB is stored as 02:05:00 UTC and shown back as 09:05:00 (Task 9, `REQ-ENG-014 the dialog sends the WIB time with its offset`).
5. A System Admin correcting an event while its step is being submitted: both finish, and the cached times include the correction (Task 6, `REQ-ENG-014 a correction in parallel with a submit`).

---

### Task 1: Shared contract (permission, reasons, actions, schemas)

**Files:**
- Modify: `packages/shared/src/permissions/index.ts` (code, 2.2 row, lock rule), `packages/shared/src/schemas/spks.ts` (`STEP_ACTIONS`, schemas), `packages/shared/src/enums/index.ts` (`PAUSE_REASONS`, `START_EARLIER_REASONS` with labels), `packages/shared/src/machines/index.ts` (comment of Open → Submit)
- Test: `packages/shared/src/permissions/permissions.test.ts`, `packages/shared/src/schemas/step-time.test.ts`

**Interfaces:**
- Produces: `'step.correct_time'` in `PERMISSION_CODES` (45 codes); matrix row `{ capability: 'Correct a step time', actions: ['step.correct_time'], cells: ['-','-','-','-','-','XL','-','-','-','-'] }`; `STEP_ACTIONS = ['submit','start','startEarlier','pause','resume','correctTime']`; `PAUSE_REASONS`, `USER_PAUSE_REASONS` (without Change_Request), `PAUSE_REASON_LABELS`, `START_EARLIER_REASONS`, `START_EARLIER_LABELS`, `START_EARLIER_MINUTES = [15,30,60,120]`.
- Schemas (all `.strict()`, times `z.string().datetime({ offset: true })`): `OfflineTimeSchema` `{ at, deviceNow }` (both or neither, refined); `StepStartRequestSchema` `{ at?, deviceNow?, onBehalfOf? }`; `StepStartEarlierRequestSchema` `{ startedAt, reason: START_EARLIER_REASONS, onBehalfOf? }`; `StepPauseRequestSchema` `{ reason: USER_PAUSE_REASONS, note?, at?, deviceNow?, onBehalfOf? }` (note required for Other); `StepResumeRequestSchema` `{ at?, deviceNow?, onBehalfOf? }`; `StepSubmitRequestSchema` gains `at?, deviceNow?, onBehalfOf?`; `StepTimeCorrectionRequestSchema` `{ eventId, newAt, reason (1..500) }`; `StepWorkspaceSchema` / `StepWorkspaceResponseSchema` as §5.28 Routes; `StepTimeEventViewSchema` as §5.28 SPK detail; `SpkDetailSchema` gains `timeEvents`.

- [ ] **Step 1: Write failing tests**: `DEC-152 step.correct_time is granted to the System Admin only and locked for every role` (`defaultRolePermissions()` rows for the code: SA `allowed true, isLocked true`, the 9 others `allowed false, isLocked true`; total rows 450); `C-21 Change_Request is refused as a user pause reason`; `C-21 Other needs a note`; `REQ-ENG-016 at without deviceNow is refused`; `DEC-153 a time without offset is refused`; `REQ-ENG-014 a correction needs a reason`.
- [ ] **Step 2: Run** `pnpm --filter @bmi/shared test -t "DEC-152|C-21|REQ-ENG-016|DEC-153|REQ-ENG-014"`, expect FAIL.
- [ ] **Step 3: Implement** the code, row, lock (`if (code === 'step.correct_time' && role !== 'System_Admin') return true;`), enums and schemas.
- [ ] **Step 4: Run** the same command plus `pnpm --filter @bmi/shared test`, expect PASS, with coverage at least 90 %.
- [ ] **Step 5: Commit** `feat(shared): step time contract and step.correct_time [TASK-204, REQ-ENG-012, REQ-ENG-013, REQ-ENG-014, DEC-152]`

### Task 2: Migration 0017 (permission rows and Open backfill)

**Files:**
- Create: `apps/api/migrations/0017_step_time.sql`
- Modify: `apps/api/test/integration/iam/capability-matrix.test.ts` (title 10 x 45)
- Test: `apps/api/test/integration/db/step-time-migration.test.ts`

**Interfaces:** Consumes Task 1's `defaultRolePermissions()`.

- [ ] **Step 1: Write failing tests**: `DEC-153 migration 0017 writes the Open event of a step opened before it` (one step with `opened_at` and no event gets exactly one Open, attempt 1, `at = recorded_at = opened_at`, `actor_id` NULL; a step with an Open event gets none; a Locked step none); the existing `role-permissions.test.ts` comparison now fails until the 10 rows exist.
- [ ] **Step 2: Run** `pnpm --filter @bmi/api test:int -t "DEC-153 migration|role_permissions"`, expect FAIL.
- [ ] **Step 3: Implement** `INSERT INTO role_permissions … VALUES` (10 rows) and `INSERT INTO step_time_events (assignment_id, attempt_no, event, at, recorded_at) SELECT id, 1, 'Open', opened_at, opened_at FROM spk_assignments a WHERE opened_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM step_time_events e WHERE e.assignment_id = a.id AND e.event = 'Open')`.
- [ ] **Step 4: Run** the same tests and `-t "capability matrix|drift|conventions"`, expect PASS.
- [ ] **Step 5: Commit** `feat(db): migration 0017 step.correct_time and Open backfill [TASK-204, DEC-152, DEC-153]`

### Task 3: Pure time rules

**Files:**
- Create: `apps/api/src/core/steps/step-time.ts`
- Test: `apps/api/src/core/steps/step-time.spec.ts`

**Interfaces:**
- Produces: `interface TimeEvent { id: number; attemptNo: number; event: 'Open'|'Start'|'Pause'|'Resume'|'Submit'|'Return'|'Verify'|'Skip'; at: Date }` (effective `at`); `stepDurations(events: readonly TimeEvent[], now: Date): { attempts: { attemptNo: number; waitedSeconds: number | null; workedSeconds: number; pausedSeconds: number }[]; workedSeconds: number; pausedSeconds: number }`; `startEarlierRefusal(startedAt: Date, attemptStart: Date, now: Date): string | null`; `correctionRefusal(event: TimeEvent, newAt: Date, sequence: readonly TimeEvent[], now: Date): string | null`; `clockFlag(deviceNow: Date, recordedAt: Date): boolean`; `recordedLate(at: Date, recordedAt: Date): boolean`; `effectiveAt(at: Date, corrections: readonly { newAt: Date; correctedAt: Date; id: number }[]): Date`; `attemptStartOf(events, attemptNo): Date | null`.

- [ ] **Step 1: Write failing tests** (WIB times as UTC Dates):
  - `AC-ENG-007 waited to start is 45 min` (Open 10:40, Start 11:25 → `waitedSeconds 2700`);
  - `AC-ENG-008 worked 1 h 55 min and paused 1 h 00 min` (Start 11:25, Pause 12:00, Resume 13:00, Submit 14:20 → 6900 and 3600);
  - two attempts summed; an open pause runs to now; `effectiveAt` takes the newest of several corrections;
  - `AC-ENG-009 start earlier` (open 14:20, now 14:40: 14:22 → null; 14:19 → "A step cannot start before it opened."; now − 3 h with the open earlier → "You can start at most 2 hours back."; now − 2 h → null; now − 2 h 61 s → refused);
  - `REQ-ENG-014 correction neighbours` (a Submit of attempt 1 past the Return of attempt 2 refused; equal to a neighbour allowed; the future refused; an unchanged time → "Enter a different time."; an Open → refused);
  - `REQ-ENG-016 clock flag` (`deviceNow` 15 min off → true; correct clock with `at` two hours old → `clockFlag` false and `recordedLate` true).
- [ ] **Step 2: Run** `pnpm --filter @bmi/api test -t "AC-ENG-007|AC-ENG-008|AC-ENG-009|REQ-ENG-014|REQ-ENG-016"`, expect FAIL.
- [ ] **Step 3: Implement** the functions (ordering by attempt then id; durations in whole seconds).
- [ ] **Step 4: Run**, expect PASS.
- [ ] **Step 5: Commit** `feat(steps): pure step time rules [TASK-204, REQ-ENG-012, REQ-ENG-013, REQ-ENG-014, REQ-ENG-016]`

### Task 4: Step policies

**Files:**
- Modify: `apps/api/src/core/steps/step-policies.ts`, `apps/api/src/core/spk/spk-list-service.ts` (the new `StepItem` fields)
- Test: `apps/api/src/core/steps/step-policies.spec.ts`

**Interfaces:**
- Produces: `StepItem` gains `tracksWorkTime: boolean; paused: boolean; hasTimeEvents: boolean; assignedTo: number | null; assigneeName: string | null`; `startConflict`, `pauseConflict`, `resumeConflict(item): string | null`; `submitConflict` extended; `STEP_MESSAGES` gains the sentences of Global Constraints; `stepPolicies(codes)` returns policies for every `STEP_ACTIONS` entry; `correctTime` needs `step.correct_time`.

- [ ] **Step 1: Write failing tests**: per action, accepted and refused cases with the exact sentence; `DEC-153 another executor is refused on an assigned step` (403 sentence "This step is assigned to Agus."), System Admin passes; `REQ-ENG-017 a module without work time offers no start or pause and submits from Open`; `REQ-ENG-012 a tracked Open step is not submittable`; `T8 Pending_Amendment refuses start, pause and resume`.
- [ ] **Step 2: Run** `pnpm --filter @bmi/api test -t "step policies|DEC-153|REQ-ENG-017|T8"`, expect FAIL.
- [ ] **Step 3: Implement** the rules and conflicts.
- [ ] **Step 4: Run**, expect PASS.
- [ ] **Step 5: Commit** `feat(steps): step time policies and the assignee rule [TASK-204, REQ-ENG-012, REQ-ENG-013, REQ-ENG-017, DEC-153]`

### Task 5: Port and Drizzle gateways

**Files:**
- Modify: `apps/api/src/ports/engine.ts`, `apps/api/src/infra/db/engine-gateways.ts`, `apps/api/src/infra/db/spk-gateways.ts` (`openFirstStep` calls `insertOpenEvents`), `apps/api/src/ports/spks.ts`
- Create: `apps/api/src/infra/db/step-time-events.ts` (`insertOpenEvents(db, stepIds: readonly number[], at: Date): Promise<void>`, `readStepEvents(db, stepIds)`)

**Interfaces:**
- Produces: the `EngineStepRow` fields and `StepGateway` methods of §5.28 Port, exactly: `stepEvents(stepId: number): Promise<StoredTimeEvent[]>`; `appendTimeEvent(row: NewTimeEvent): Promise<number>`; `markStarted(stepId, { at: Date; entered: boolean; claim: { userId: number; at: Date } | null })`; `markInProgress(stepId, claim)`; `appendCorrection({ eventId, oldAt, newAt, reason, correctedBy, correctedAt })`; `setStartedAt(stepId, at)`; `setSubmittedAt(stepId, at)`; `cacheTimes(stepId, worked: number, paused: number)`; `markSubmitted(stepId, { at, by, worked, paused, claim })`; `open(stepId, at)` also writes the Open event. `StoredTimeEvent` = `TimeEvent` plus `originalAt, recordedAt, pauseReason, note, enteredLate, clockFlag, actorId, onBehalfOf, corrections[]`; `NewTimeEvent` = the insertable columns.

- [ ] **Step 1:** No separate test: these are covered by Task 6's integration tests (RED there first). Write the port types, then `pnpm --filter @bmi/api typecheck`; expect errors only in `step-service.ts` until Task 6.
- [ ] **Step 2: Implement** the adapters: paused and the pause details come from a lateral subquery (the last Pause or Resume of the current attempt by id); the effective time is the latest correction by `corrected_at`, then id.
- [ ] **Step 3: Commit** together with Task 6.

### Task 6: StepTimeService and submit changes (integration RED first)

**Files:**
- Create: `apps/api/src/engine/step-time-service.ts`, `apps/api/src/engine/step-context.ts` (`loadLockedStep(gateways, spkId, stepId)` and `startSpkIfActive(gateways, spk, actor, at)`), `apps/api/test/integration/engine/step-time.test.ts`
- Modify: `apps/api/src/engine/step-service.ts`, `apps/api/src/engine/step-lifecycle.ts` (comment), `apps/api/test/integration/harness/modules.ts` (`startStep`, `insertSpkWithSteps` writes the Open event), `apps/api/test/integration/engine/step-submit.test.ts`, `apps/api/test/integration/registry/module-contract.suite.ts` (start before submit)

**Interfaces:**
- Consumes: Tasks 3 to 5.
- Produces: `class StepTimeService { start(actor, spkId, stepId, body: StepStartRequest, key); startEarlier(actor, spkId, stepId, body: StepStartEarlierRequest, key); pause(actor, spkId, stepId, body: StepPauseRequest, key); resume(actor, spkId, stepId, body: StepResumeRequest, key); correct(actor, spkId, stepId, body: StepTimeCorrectionRequest, key); workspace(actor, spkId, stepId): Promise<StepWorkspace> }`, each mutation returning `IdempotentResponse`; exported `pauseForChangeRequestIn(gateways, spk, steps, at)`, `resumeAfterDecisionIn(gateways, spk, steps, at)`, `firstActionIn(gateways, actor, spk, steps, stepId, at)`; errors `StepNotFoundError` (404), `StepConflictError` (409), `StepInvalidError` (400) reused.

- [ ] **Step 1: Write failing integration tests** (fake clock, SPK-2611040142 data pattern):
  - `AC-ENG-007`: step 1 submitted 10:40; Agus opens the workspace at 11:00 → `allowedActions` holds `start`, not `submit`, `startedAt` null; Start at 11:25 → Start event, `started_at` 11:25, `assigned_to` Agus, `claimed_at` 11:25, waited 2700 s;
  - `AC-ENG-008`: Pause 12:00 Break_Shift_End, Submit at 12:30 → 409 "Resume the step before you submit it."; Resume 13:00, Submit 14:20 → `worked_seconds 6900`, `paused_seconds 3600`;
  - `AC-ENG-009`: step 3 opened 14:20, at 14:40 start earlier from 14:22 Forgot_Start → 200, `start_entered` true, event `entered_late` true with note "Forgot to press Start"; from 11:40 → 400; from 14:19 → 400;
  - `AC-ENG-010`: test-only module `tracksWorkTime: false`, step 4 opens 13:00, `firstActionIn` by Joko at 13:20 → In_Progress, `assigned_to` Joko, `started_at` null, no Start event, `allowedActions` without start or pause; submit at 13:45 → events Open 13:00 and Submit 13:45 by Joko, `worked_seconds` null;
  - `REQ-ENG-015 a returned step needs Start again` (fixture: attempt 2 with a Return event at 15:00, Open status; Start at 15:30 → waited 1800 s for attempt 2, attempt 1 times kept);
  - `DEC-152 T7 runs on the first Start` (Active → In_Progress, `spks.started_at`, audit `start`); `REQ-ENG-012 submit from Open is refused` (409, no write);
  - `REQ-ENG-013 a second Resume is 409`; `REQ-ENG-013 change request pause and resume` (Change_Request pause with NULL actor; an executor's own pause is not resumed by the decision; a step without work time gets no event); the same in parallel with a Resume ends with one consistent last event;
  - `REQ-ENG-014` correction: audit `step_time_correct` with before and after and reason; a submitted and a Verified step recounted; across attempts refused; `spks.started_at` unchanged; in parallel with a submit, both finish and the recount includes it;
  - `REQ-ENG-016`: `at` 2 h old with a correct `deviceNow` → `clock_flag` false and recorded late; `deviceNow` 15 min off → flag; future `at` stored as now and flagged; an offline submit opens the next step at its `at`; `onBehalfOf` stored; replay with the same key writes one event;
  - `DEC-153` another executor on an assigned step → 403; two Starts in parallel → 200 and 409 with one Start event; Start in parallel with submit; `firstActionIn` twice → no-op; Change_Request from a user → 400; every action's audit record.
- [ ] **Step 2: Run** `pnpm --filter @bmi/api test:int -t "AC-ENG-007|AC-ENG-008|AC-ENG-009|AC-ENG-010|REQ-ENG-01|DEC-152|DEC-153"`, expect FAIL.
- [ ] **Step 3: Implement** the service, the submit changes (assignee rule, Submit event, cache, claim, Open event of the next step at the effective time) and the harness `startStep(engine, who, spkId, stepId, key)`; update the existing submit tests and the contract suite to start first.
- [ ] **Step 4: Run** the same command, then `pnpm --filter @bmi/api test:int -t "REQ-ENG|REQ-REG|AC-ENG"` and `pnpm --filter @bmi/api test`, expect PASS; engine coverage at least 90 %.
- [ ] **Step 5: Commit** `feat(engine): step time service, submit after Start [TASK-204, REQ-ENG-012, REQ-ENG-013, REQ-ENG-014, REQ-ENG-016, REQ-ENG-017, AC-ENG-007, AC-ENG-008, AC-ENG-009, AC-ENG-010]`

### Task 7: Routes and the generated client

**Files:**
- Modify: `apps/api/src/http/spks/steps.controller.ts`, `apps/api/src/app.module.ts` (provide `StepTimeService`), `packages/api-client/*` (generated)
- Test: `apps/api/test/integration/engine/step-time-routes.test.ts`

**Interfaces:** `GET /spks/:id/steps/:stepId` (`spk.view`, `getStepWorkspace`); `POST …/start` (`startStep`), `…/start-earlier` (`startStepEarlier`), `…/pause` (`pauseStep`), `…/resume` (`resumeStep`) with `ModuleExecuteGuard`; `POST …/time-corrections` (`correctStepTime`, `@RequireCapability('step.correct_time')`).

- [ ] **Step 1: Write failing tests**: every route's 200 shape; 400 strict body; 403 for Accounting at the guard and for a Mechanic on `time-corrections`; 404 unknown step and event; the allowedActions contract (`findContractBreaks`) over the step policy table for every action.
- [ ] **Step 2: Run** `pnpm --filter @bmi/api test:int -t "step time routes"`, expect FAIL.
- [ ] **Step 3: Implement** the controller methods with `@ApiContract`; then `pnpm gen:client && pnpm --filter @bmi/api-client build`.
- [ ] **Step 4: Run** the tests and `pnpm check:client`, expect PASS.
- [ ] **Step 5: Commit** `feat(engine): step time routes and client [TASK-204, REQ-ENG-012, REQ-ENG-013, REQ-ENG-014]`

### Task 8: SPK detail time events

**Files:**
- Modify: `apps/api/src/core/spk/spk-list-service.ts`, `apps/api/src/infra/db/spk-gateways.ts` (`detail` reads the events with `readStepEvents`), `apps/api/src/ports/spks.ts`
- Test: `apps/api/test/integration/spk/spk-detail-time.test.ts`

- [ ] **Step 1: Write failing test** `REQ-ENG-014 SPK detail lists the time events`: an SPK with an Open, an entered Start, a Pause with reason, a corrected Resume and a Submit returns them in order with `originalAt` only on the corrected one, `recordedLate` and `clockFlag`, actor NULL for Open, and `correctable` true for the System Admin and false for a Planner.
- [ ] **Step 2: Run** `pnpm --filter @bmi/api test:int -t "SPK detail lists the time events"`, expect FAIL.
- [ ] **Step 3: Implement.** **Step 4: Run**, expect PASS; `pnpm gen:client`.
- [ ] **Step 5: Commit** `feat(spk): time events on the SPK detail [TASK-204, REQ-ENG-014, REQ-SPK-011]`

### Task 9: Web step page, dialogs, SPKDetail

**Files:**
- Create: `apps/web/lib/steps-api.ts`, `apps/web/components/steps/StepPage.tsx`, `StepTimeBar.tsx`, `PauseStepDialog.tsx`, `StartEarlierPanel.tsx`, `apps/web/components/spk/CorrectStepTimeDialog.tsx`, `apps/web/app/(app)/spk/[id]/steps/[stepId]/page.tsx`; tests `apps/web/components/steps/step-page.test.tsx`, `pause-step.test.tsx`, `start-earlier.test.tsx`, `apps/web/components/spk/correct-step-time.test.tsx`
- Modify: `apps/web/components/spk/SpkDetail.tsx` (Open step, Correct time, History), `StepTracker.tsx`, `spk-format.ts` (history texts), `apps/web/components/spk/spk-detail.test.tsx`

**Interfaces:** `stepsApi(client)` → `getWorkspace(spkId, stepId)`, `start`, `startEarlier`, `pause`, `resume`, `correctTime`, each `Promise<Outcome<…>>` like `spksApi`; history line builder `timeEventText(event): string` in `spk-format.ts`.

- [ ] **Step 1: Write failing tests**:
  - `REQ-ENG-012 the step page while Open shows Waiting to start since and Start work, no Submit step`;
  - `C-21 Pause asks for a reason and needs a note for Other`;
  - `C-22 a paused step shows the Paused note and Resume, no Submit step`;
  - `C-20 options before the step opened are disabled` (opened 20 minutes ago → only "15 min ago" enabled);
  - `REQ-ENG-017 a module without work time shows no time control`;
  - `DEC-153 a step assigned to someone else is read only with the assignee`;
  - `REQ-ENG-014 the dialog sends the WIB time with its offset` ("2026-11-04 09:05:00" → `newAt` "2026-11-04T09:05:00+07:00");
  - `REQ-ENG-014 Correct time shows only when a step lists correctTime`;
  - `REQ-SPK-011 History merges approvals and time events newest first` (texts of §5.28 Web, "recorded later (offline)", "for Bengkel Maju");
  - `REQ-ENG-012 Open step shows when the step lists an execute action`.
- [ ] **Step 2: Run** `pnpm --filter @bmi/web test -t "REQ-ENG|C-20|C-21|C-22|DEC-153|REQ-SPK-011"`, expect FAIL.
- [ ] **Step 3: Implement** with the kit (Button, BusyButton, StatusPill, ConfirmDialog patterns, SidePanel), re-creating the artboards' look (never importing them).
- [ ] **Step 4: Run** `pnpm --filter @bmi/web test`, `pnpm --filter @bmi/web typecheck`, `pnpm --filter @bmi/web lint`, expect PASS.
- [ ] **Step 5: Commit** `feat(web): step page, pause and start earlier, correct step time [TASK-204, REQ-ENG-012, REQ-ENG-013, REQ-ENG-014, REQ-ENG-017, C-19, C-20, C-21, C-22]`

### Task 10: Seeds and the FLW-MEC-07 journey

**Files:**
- Modify: `apps/api/src/infra/db/e2e-database-cli.ts` (an Active SPK "Step time journey" with a dummy step opened 1 h before, executor Mechanic, unassigned), `apps/api/src/infra/db/trial/trial-seed.ts` (Open events of its Open steps)
- Create: `apps/web/e2e/steps-flw-mec-07.spec.ts`

- [ ] **Step 1: Write the failing E2E** `FLW-MEC-07 start, pause and resume a step`: Mechanic opens the SPK → Open step → "Waiting to start since" and no Submit step → I started earlier, 30 min ago, Forgot to press Start → Pause, Break or shift ended → the Paused note and no Submit step → Resume → Submit step → SPKDetail History shows Started (from …: Forgot to press Start), Paused (Break or shift ended), Resumed, Submitted; then the System Admin uses Correct time on the Start with a reason and History shows the correction.
- [ ] **Step 2: Run** (web build first) `npx playwright test e2e/steps-flw-mec-07.spec.ts` with `TEST_DATABASE_URL` and `E2E_SERVER_START_MS=300000`, expect FAIL before the seed.
- [ ] **Step 3: Implement** the seeds.
- [ ] **Step 4: Run** the spec, then the full `pnpm e2e`, expect PASS (local-only failures listed apart).
- [ ] **Step 5: Commit** `test(e2e): FLW-MEC-07 step time journey [TASK-204, FLW-MEC-07]`

### Task 11: Gates, evidence, QA, docs

- [ ] build, typecheck, lint, unit, int, e2e, `pnpm check:layers`, drift (D-12), the §9.0 conventions test, `pnpm check:client`, `node specs/tools/check-coverage.mjs --tests` → "Coverage OK".
- [ ] `specs/evidence/TASK-204.tdd.md` (counts per suite, RED then GREEN, the review and its folded findings, skills loaded, the QA).
- [ ] QA at 1440 x 900 against CorrectStepTime, PauseStep, StartEarlier, StepPaused; regression of SPKDetail.
- [ ] `tasks.source.mjs` done after _Verify_, `build-tasks.mjs`, CONTEXT row 56, AGENT_LOG with the workflow audit.
- [ ] Commit `docs(spec): TASK-204 evidence and journal [TASK-204]`; push; PR only on "Ya, buat PR".
