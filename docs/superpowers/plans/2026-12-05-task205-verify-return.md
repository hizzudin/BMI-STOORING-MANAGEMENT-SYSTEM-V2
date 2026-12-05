# TASK-205 Verify and Return with attempts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Planner or the System Admin verifies a submitted step, or returns it with a note so its executor starts a new attempt; the screens SPKDetailVerify, StepVerify, StepReturned and StepLocked show it (REQ-ENG-005, 007, 010, 015; AC-ENG-004, AC-ENG-005).

**Architecture:** A new engine service `StepVerifyService` (verify, returnStep, verification) on the TASK-202/204 lock order (SPK, then steps) under an Idempotency-Key, policies `verify` and `return` in the one step policy table, an optional module `onVerify` hook, a narrow `FileViews` port for attached files. The web adds a StepVerify page, the StepLocked and StepReturned states of the shared step page, and Verify, Return and View step on the step cards.

**Tech Stack:** NestJS, Drizzle and plain SQL on PostgreSQL 16, Zod in `@bmi/shared`, Next.js App Router, Vitest, Playwright.

**Spec:** `specs/design.md` §5.29 (approved, DEC-154, DEC-155; "Review changes" win over the lines above them); PRD v2.67.

## Global Constraints

- No migration; §3 machines and §9 data model unchanged (SM-STEP Verify and Return and T12 already exist in `packages/shared/src/machines/index.ts`).
- Hexagonal: `engine/` imports from `core/` only `iam`, `idempotency`, `steps` (new dependency-cruiser rule, review 13); never `modules/` or `infra/`.
- Buttons from `allowedActions` only (DEC-93); 409 for state conflicts, 403 for capability and BR-03 (DEC-153 review 5).
- Every mutating route under an Idempotency-Key (NFR-01) and one audit record (NFR-02).
- Sentences exactly: "Write a note to return the step.", "You submitted this step, so you cannot verify it.", "The steps of this SPK cannot be verified now.", "This step is already verified.", "This step is not submitted.", "A step cannot start before it opened or was returned.", "No photos or invoices.".
- Notes trimmed, 1 to 500 characters; a blank Verify note is absent.
- The entity is SPK; English in code, commits and specs.
- Test titles start with their ID (REQ-ENG-005, REQ-ENG-007, REQ-ENG-010, REQ-ENG-015, AC-ENG-004, AC-ENG-005, FLW-PLN-05, FLW-MEC-04).
- After the API change: `pnpm gen:client`, `check:client` passes.

## Review Focus

1. Two verifiers on one step (a stale StepVerify): the second gets 409 "This step is already verified." and the page shows it and reloads → Task 5 (parallel test) and Task 6 (web test of the 409).
2. A Return note of only spaces: refused on the client and with 400 on the server → Task 1 (schema) and Task 6 (web).
3. Start earlier on a returned step before the Return time: refused with "A step cannot start before it opened or was returned." → Task 5.
4. An attachment whose file is not Ready (Pending, Rejected): its thumbnail shows the file state without a broken image, and the viewer opens no link → Task 6 (`step-verify.test.tsx`).
5. The System Admin verifying its own step in Setup mode: accepted, card and History read "self-verified" → Task 5 (int) and Task 6 (web).

---

### Task 1: Shared schemas and actions

**Files:**
- Modify: `packages/shared/src/schemas/spks.ts`, `packages/shared/src/schemas/step-time.ts` (the start earlier sentence, if it lives in `core/steps/step-time.ts` change it there in Task 2)
- Test: `packages/shared/src/schemas/spks.test.ts`

**Interfaces:**
- Produces: `STEP_ACTIONS` + `'verify' | 'return'`; `StepVerifyRequestSchema` `{ note?: string }` (blank → absent); `StepReturnRequestSchema` `{ note: string }`; `SpkDetailStepSchema` + `selfVerified: boolean`, `returnCount: number`, `returned: boolean`; `StepWorkspaceSchema.step` + `verifierRole: Role`, `previous: { sequenceNo, name } | null`, `returned: { by: Person, at: string, note: string } | null`; `StepVerificationSchema` + `StepVerificationResponseSchema { verification }` (fields as §5.29 with review 7 `times`); `StepDecisionResponseSchema { spk: { id, status, version }, step: SpkDetailStep }`.

- [ ] Step 1: Tests `REQ-ENG-005 return needs a note` (`''`, `'   '` refused with "Write a note to return the step."; 501 characters refused), `REQ-ENG-005 a blank verify note is absent` (`{ note: '  ' }` parses to `{}`), strict bodies refuse an unknown key, `StepVerificationSchema` accepts a sample with two slots and `times: null`.
- [ ] Step 2: `pnpm --filter @bmi/shared test -t "REQ-ENG-005"` → FAIL.
- [ ] Step 3: Implement the schemas.
- [ ] Step 4: Same command → PASS; `pnpm --filter @bmi/shared build`.
- [ ] Step 5: Commit `feat(shared): verify and return schemas [TASK-205, REQ-ENG-005]`.

### Task 2: Step policies and the SPK detail step item

**Files:**
- Modify: `apps/api/src/core/steps/step-policies.ts`, `apps/api/src/core/steps/step-time.ts` (sentence, review 15), `apps/api/src/core/spk/spk-list-service.ts` (`stepOf`), `apps/api/src/ports/spks.ts` (`SpkStepRow.executedBy`), `apps/api/src/infra/db/spk-gateways.ts` (select `executed_by`, `self_verified`, `attempt_no`, returned flag)
- Test: `apps/api/src/core/steps/step-policies.spec.ts`, `apps/api/src/core/steps/step-time.spec.ts`

**Interfaces:**
- Produces: `StepItem.executedBy: number | null`; `verifyConflict(item: StepItem): string | null`; `STEP_MESSAGES.notVerifiable | alreadyVerified | notSubmitted | ownSubmit`; policies `verify` (`anyOf ['step.verify']`, rules `verifyConflict`, `notOwnWork(executedBy, ownSubmit)`) and `return` (`anyOf ['step.verify']`, rule `verifyConflict`).

- [ ] Step 1: Tests: `REQ-ENG-005 verify and return refuse with 409 in Draft, Active, Pending_Amendment, Completed` (verifyConflict sentence), `… a Locked, Open, In_Progress, Skipped step is not submitted`, `… a Verified step is already verified`; `REQ-ENG-007 the last submitter is refused while Live` (403 sentence), `… allowed in Setup`; `REQ-ENG-005 the executor may return its own step`; `without step.verify both refused`; `REQ-ENG-015 waiting to start counts from the Return` and `worked and paused sum two attempts` in `step-time.spec.ts`.
- [ ] Step 2: `pnpm --filter @bmi/api test -t "REQ-ENG-00|REQ-ENG-015"` → FAIL.
- [ ] Step 3: Implement; `stepOf` passes `executedBy`, `selfVerified`, `returnCount = attemptNo - 1`, `returned` (status Open or In_Progress and attemptNo > 1 and not yet submitted in this attempt).
- [ ] Step 4: Same command → PASS.
- [ ] Step 5: Commit `feat(engine): verify and return policies [TASK-205, REQ-ENG-005, REQ-ENG-007]`.

### Task 3: Module verify hook

**Files:**
- Modify: `apps/api/src/engine/module-contract.ts`, `apps/api/src/ports/registry.ts` (`VerifyContext`, `BoundHooks.verify`), `apps/api/src/engine/module-test-dummy` equivalents: `apps/api/src/modules/dummy/*` and `apps/api/test/integration/harness/modules.ts` (recording dummy), `apps/api/test/integration/registry/module-contract.suite.ts`
- Test: the contract suite and `apps/api/test/integration/engine/step-verify.test.ts` (Task 5)

**Interfaces:**
- Produces: `ModuleContract.onVerify?(ctx: VerifyContext, gateways: G): Promise<void>`; `VerifyContext = SubmitContext & { verifiedBy: number; selfVerified: boolean; note: string | null }`; bound hooks `verify(ctx): Promise<void>` (no-op when absent).

- [ ] Step 1: Suite test `REQ-REG-006 onVerify is a function or absent`; harness exposes `verifyCalls` of the recording dummy.
- [ ] Step 2: Run the suite → FAIL.
- [ ] Step 3: Implement in `defineModule`.
- [ ] Step 4: Suite → PASS; `pnpm --filter @bmi/api typecheck`.
- [ ] Step 5: Commit `feat(registry): module verify hook [TASK-205, DEC-155]`.

### Task 4: Ports and gateways

**Files:**
- Modify: `apps/api/src/ports/engine.ts`, `apps/api/src/infra/db/engine-gateways.ts`, `apps/api/src/ports/files.ts`, `apps/api/src/infra/db/file-gateways.ts`, `apps/api/src/core/files/file-service.ts`, `.dependency-cruiser.cjs`
- Test: through Task 5; `apps/api/test/integration/files/*` for `views`

**Interfaces:**
- Produces: `EngineStepRow.returnNote: string | null`, `verifierRole: Role`; `StepGateway.markVerified(stepId, { by: number; at: Date; selfVerified: boolean }): Promise<void>`; `markReturned(stepId, { note: string }): Promise<number>` (returns the new attempt; status Open, attempt +1, `return_note`, `started_at` NULL, `start_entered` false, `submitted_at` NULL); `attachments(spkId, stepId): Promise<{ slot: AttachmentType; fileId: number }[]>` (inner join on `storage_key = file_url`, warning on a missing file, `attachment_t` order then id); `FileViews.views(fileIds: readonly number[]): Promise<StoredFile[]>` (only `attached_at` set, no uploader check); `FileGateway.findByIds`. Dependency-cruiser rule `engine-imports-only-iam-idempotency-steps-from-core`.

- [ ] Step 1: Int test `REQ-ENG-010 views returns an attached file to a reader who did not upload it` and `… not an unattached one`.
- [ ] Step 2: Run → FAIL.
- [ ] Step 3: Implement.
- [ ] Step 4: Run → PASS; `pnpm check:layers`.
- [ ] Step 5: Commit `feat(engine): verify and return gateways, FileViews [TASK-205, REQ-ENG-010]`.

### Task 5: StepVerifyService, routes, workspace and detail fields

**Files:**
- Create: `apps/api/src/engine/step-verify-service.ts`, `apps/api/test/integration/engine/step-verify.test.ts`
- Modify: `apps/api/src/http/spks/steps.controller.ts`, the engine module wiring in `apps/api/src/app.module.ts`, `apps/api/src/engine/step-time-service.ts` (workspace `returned`, `previous`, `verifierRole`), `apps/api/src/core/steps/step-time-view.ts` (Verify and Return texts data), `apps/api/src/infra/db/e2e-database-cli.ts` (seed, Task 7 uses it), `packages/api-client` (generated)

**Interfaces:**
- Consumes: Tasks 1 to 4.
- Produces: routes `GET /spks/:id/steps/:stepId/verification` (`spk.view`, `StepVerificationResponse`), `POST …/verify` (`StepVerifyRequest`), `POST …/return` (`StepReturnRequest`), both `step.verify`, Idempotency-Key, `StepDecisionResponse`. Client methods `getStepVerification`, `verifyStep`, `returnStep`.

- [ ] Step 1: Write the int tests RED (fake clock at the AC times, real transactions):
  - `AC-ENG-004 the Mechanic who submitted is refused with BR-03` (step.verify granted to Mechanic in the test → 403 "You submitted this step, so you cannot verify it."), `… without the capability 403`, `REQ-ENG-007 the System Admin who submitted is refused while Live and Self-verified in Setup`, `… an earlier attempt's submitter may verify a later attempt`;
  - `AC-ENG-005 return without a note is 400`, `… with a note the workspace shows it, attempt 2, Start needed` (submit 409 "Press Start before you submit this step.");
  - `REQ-ENG-005 verify stamps verified_by, verified_at and the Verify event with its note`, `… return keeps later steps as they are`, `… T12 from Pending_Verification`, `… resubmit after a return runs T11 again`, `… last step submitted while an earlier one is returned: no T11`, `… Pending_Amendment refuses both 409`, `… verify of Skipped, Locked, Open 409`, `… verify and return in parallel: one 200, one 409`, `… replay with the same key`, `… the return notice reaches the assignee and the submitter`, `… resubmit notices Step submitted with a2`, `… audit records step_verify, step_return, step_returned`, `… onVerify runs once inside the transaction, never on return or a refused verify, and a throw rolls the verify back`, `… verify of a step whose module has no code is 403`;
  - `REQ-ENG-015 start earlier before the Return refused`, `… corrections around the Return refused both ways`, `… returnCount 1 and returned true, false after resubmit`;
  - `REQ-ENG-010 verification lists attachments by slot with views and the attempt and total times`;
  - the allowedActions contract for `verify` and `return` through SPKDetail and the workspace, submitter and another verifier, Live and Setup.
- [ ] Step 2: `pnpm --filter @bmi/api test:int -t "AC-ENG-004|AC-ENG-005|REQ-ENG-005|REQ-ENG-007|REQ-ENG-010|REQ-ENG-015"` → FAIL.
- [ ] Step 3: Implement `StepVerifyService.verify(actor, spkId, stepId, body, key)`, `returnStep(...)`, `verification(actor, spkId, stepId)` exactly as §5.29 and its review changes; the controller and error filter mapping (400, 403, 404, 409); `pnpm gen:client`.
- [ ] Step 4: Same command → PASS; the TASK-202 and TASK-204 int suites still pass; `pnpm check:client`.
- [ ] Step 5: Commit `feat(engine): verify and return with attempts [TASK-205, REQ-ENG-005, REQ-ENG-007, REQ-ENG-010, REQ-ENG-015, AC-ENG-004, AC-ENG-005]`.

### Task 6: Web screens

**Files:**
- Create: `apps/web/components/steps/StepVerify.tsx`, `apps/web/app/(app)/spk/[id]/steps/[stepId]/verify/page.tsx`, `apps/web/components/steps/step-verify.test.tsx`
- Modify: `apps/web/lib/steps-api.ts`, `apps/web/components/spk/StepTracker.tsx` (StepCard), `apps/web/components/spk/SpkDetail.tsx`, `apps/web/components/spk/spk-format.ts`, `apps/web/components/steps/StepPage.tsx`, `apps/web/components/files/PhotoViewer.tsx` (`slotOf?`), tests `spk-detail.test.tsx`, `step-page.test.tsx`, `PhotoViewer.test.tsx`

**Interfaces:**
- Consumes: Task 5 client methods.
- Produces: `StepVerify({ api, spkId, stepId, focusNote, navigate })`; `StepCard` props + `variant: 'detail' | 'verify'`, `spkId`; `PhotoViewerProps.slotOf?: (file: StoredFile) => string`.

- [ ] Step 1: Tests RED: StepVerify shows "Submitted by X · HH:MM:SS", Working time and Paused with reasons (and totals when attempt > 1), thumbnails by slot, "No photos or invoices.", Verify disabled with the BR-03 sentence, Decision card hidden without step.verify, Return with a blank note shows "Write a note to return the step." and sends nothing, a 409 shows its sentence and reloads, a Pending file shows its state; the viewer labels each file's own slot and has no Remove; StepPage StepLocked (Back to SPK, "Waits for step 2 Part Purchase to be submitted", lock note, Executor and verifier) and StepReturned (note "Returned by Sari · YYYY-MM-DD HH:MM:SS: note", "Submit step again"); SPKDetail cards Verify, Return (`?focus=note`), View step, pill Returned, "self-verified by", the SPKDetailVerify variant while Pending_Verification (no tracker, no Context card), History texts "Verified step n …: note", "Self-verified step n …", "Returned step n …: note".
- [ ] Step 2: `pnpm --filter @bmi/web test` → FAIL.
- [ ] Step 3: Implement to the artboards (re-create the look, never copy HTML or sample data); later tasks' controls hidden (DEC-154).
- [ ] Step 4: Same command → PASS; `pnpm --filter @bmi/web typecheck lint`.
- [ ] Step 5: Commit `feat(web): verification screens [TASK-205, REQ-ENG-005, REQ-ENG-010]`.

### Task 7: E2E journeys

**Files:**
- Modify: `apps/api/src/infra/db/e2e-database-cli.ts` (seed: In_Progress SPK "Verify me" with dummy step 1 Submitted by a Mechanic and a Ready photo in storage attached as Repair_Photo, step 2 Open)
- Create: `apps/web/e2e/steps-flw-pln-05.spec.ts`, `apps/web/e2e/steps-flw-mec-04.spec.ts`

- [ ] Step 1: `FLW-PLN-05` Planner: SPKDetail → Verify → StepVerify shows the photo, opens PhotoViewer, Verify → card Verified, History row; `FLW-MEC-04` Planner returns without a note (refused), with a note; the Mechanic opens the notice → StepReturned with the note → Start work → Submit step again → Submitted.
- [ ] Step 2: `pnpm --filter @bmi/web build`; in `apps/web` with `E2E_SERVER_START_MS=300000`: `npx playwright test e2e/steps-flw-pln-05.spec.ts e2e/steps-flw-mec-04.spec.ts` → FAIL before Tasks 5–6 are in, PASS after.
- [ ] Step 3: Commit `test(e2e): FLW-PLN-05 and FLW-MEC-04 [TASK-205]`.

### Task 8: Gates, evidence, QA

- [ ] Build, typecheck, lint, unit, int, the two e2e and FLW-MEC-07 regression, dependency-cruiser, Drizzle drift (D-12), §9.0 conventions test, `node specs/tools/check-coverage.mjs --tests`.
- [ ] `specs/evidence/TASK-205.tdd.md` (results per suite, the ADR-0002 review, skills loaded, deviations); `tasks.source.mjs` done → build-tasks; CONTEXT row 57; AGENT_LOG with the workflow audit.
- [ ] QA at 1440 × 900 in the browser pane: SPKDetailVerify, StepVerify, StepReturned, StepLocked against their artboards; PhotoViewer regression.
- [ ] Commit by name; push; PR only on "Ya, buat PR"; squash-merge only on "Ya, merge setelah hijau".
