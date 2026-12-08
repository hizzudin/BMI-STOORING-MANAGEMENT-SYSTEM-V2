# TASK-210 Completion request and completion approval — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Planner or the System Admin requests completion of an SPK whose steps are all Verified or Skipped; the Approvals inbox gains a Completion chip; one Approver approves (T13: Completed, the completion stamp) or rejects with a reason (T14: still Pending_Verification, the request withdrawn, the Planner notified); a Completed SPK refuses every write; the completion effects wait for their own tasks behind a no-op port.

**Architecture:** New Zod schemas and `COMPLETION_ACTIONS` in `@bmi/shared`; the request in a new `core/spk/completion-service.ts` over the existing `SpkGateways`; the decision in `core/approvals/approval-service.ts` beside creation, because `canApprove` is one table (§8.3); a `CompletionEffects` port that does nothing and that TASK-513, TASK-604, TASK-702 and TASK-212 fill; the SPK detail carries an actor-dependent `completion` block; the web reads buttons and refusal sentences from the server only.

**Tech Stack:** NestJS, Drizzle + plain SQL (no migration), Zod, Next.js App Router, Vitest, Playwright.

**Spec:** `specs/design.md` §5.34 (approved as DEC-166 + DEC-167), DEC-166 and DEC-167 in `PRD.md` §11.1, ui-action-map rows SPKDetailVerify, CompletionReview and Approvals; artboards `CompletionReview` and `SPKDetailVerify`; §9.6 `spks` and `spk_approvals`, §9.7 `spk_parts`/`spk_services`, TX-13.

## Global Constraints

- No migration and no §3/§9 change: `spks.completion_requested_at`, `completion_approved_by`, `completed_at`, the `Completion` and `Request_Completion` enums and T13/T14 all exist; `version` moves through `updateWithVersion`.
- `core/*` and `engine/*` import only `@bmi/shared` and `ports/`; `core/approvals` reaches files through `FileViews`, never `core/files`; `pnpm check:layers` green.
- Permissions (DEC-93): L1 `step.request_completion` (request) and `spk.approve` (decision); L2 `COMPLETION_REQUEST_POLICY` and `APPROVAL_POLICIES`; L3 `SpkDetail.completion.allowedActions` and `CompletionReview.allowedActions`. Never a role name.
- Every write runs `runIdempotent` with an `Idempotency-Key` (NFR-01); the request and both decisions carry the version (NFR-03); a stale version is 409.
- One lock order: SPK row → steps → completion-effects tables; the effects port never locks the SPK again.
- The completion effects stay no-ops in `NoCompletionEffectsYet`; each later task replaces one method and adds its test there.
- Sentences exactly: "Every step must be verified or skipped before you can request completion approval.", "Completion can be requested only while the SPK is pending verification.", "This SPK is already waiting for completion approval.", "This SPK is not waiting for completion approval.", "Every step must be verified or skipped before completion can be approved.", "You requested this completion, so you cannot approve it.", "Give a reason to reject.", "This SPK is already Completed or Cancelled.", "You do not have permission to do this." Notices: "<number> waits for completion approval", "<number> is completed", "Completion of <number> was rejected" with "Reason: …".
- The completion stamp reads "Completed · <role> <name> · <time>"; the shared `DecisionStamp`'s "Approved by" is not used for completion.
- Test titles start with their ID (AC-ENG-002, REQ-ENG-006, BR-05, BR-16, T13, T14, TX-13, FLW-PLN-07, FLW-APR-03, DEC-166, DEC-167, NFR-01, NFR-03).
- Stage files by name; never stage `HANDOFF_PROMPT.md`, `.impeccable/`, `check_*.js`, `apps/web/AGENTS.md`, `apps/web/next-env.d.ts`, `PRD-MANUSIA.md`, `docs/handoff/` or `.data/`.

## Review Focus

1. A request while a step is unverified is refused 409 with the AC-ENG-002 sentence, writes no row and sends no notice, and `request` is absent from `completion.allowedActions` — Task 5 (integration) and Task 7 (web).
2. The SPK creator and the requester never approve while Live (403), while Setup allows both and marks Self-approved; the requester may still Reject — Task 3 and Task 4 (unit) and Task 5 (integration).
3. Two decisions in parallel and a request racing a verify: one 200, the loser 403, exactly one Completed write, and neither a lost nor a double request — Task 5 (two-connection integration).
4. A decided completion still opens, approved and rejected, with the step submitted/verified times, the Parts and services lines and the evidence; a Completed SPK refuses every write (BR-16) — Task 5 (integration) and Task 7 (web).
5. The inbox and History list the Completion kind with the requester of the last Request_Completion and the right Open review link, and the count includes both kinds — Task 5 (integration) and Task 7 (web).

---

### Task 1: Shared completion layer

**Files:** create `packages/shared/src/schemas/completion.ts`, `completion.test.ts`; modify `packages/shared/src/schemas/approvals.ts` (+ test), `spks.ts` (+ test), `src/index.ts`.

**Interfaces (Produces):** `COMPLETION_ACTIONS = ['request', 'approve', 'reject']` and `CompletionAction`; `SpkDetailSchema.completion: { refusal: string | null, allowedActions: CompletionAction[] }`; `INBOX_KINDS` gains `Completion`; `CompletionRequestSchema` (strict) `{ version: positive int }`; `CompletionRequestResponseSchema = { spk: { id, status, version, completionRequestedAt: string | null } }`; `CompletionReviewSchema` (`spkId`, `spkNumber`, `priority`, `title`, `category`, `description`, `vehicle { id, licensePlate, className, currentOdometer }`, `createdBy`, `status`, `version`, `requestedBy`, `requestedAt`, `waitingSeconds`, `steps { sequenceNo, name, status, submittedAt, verifiedAt, executedBy, verifiedBy }[]`, `lines { item, source, quantity, unit, price, total, step }[]`, `costs { parts, services, document, stooring, total }`, `evidence { sequenceNo, name, slots { slot, files: StoredFile[] }[] }[]`, `decision`, `refusal`, `allowedActions`); `CompletionReviewResponseSchema = { review }`.

- [ ] Step 1: tests — `REQ-ENG-006 CompletionRequestSchema refuses no version and a non-integer`; `DEC-166 INBOX_KINDS lists Creation and Completion`; `SpkDetailSchema.completion defaults to no action and a sentence`; `DEC-167 CompletionReviewSchema carries the lines, the step times and the four costs`; `AC-ENG-002 the completion block refuses a request when a step is not Verified`.
- [ ] Step 2: `pnpm --filter @bmi/shared test` → FAIL. Step 3: implement. Step 4: PASS, package coverage kept.
- [ ] Step 5: commit `feat(shared): completion schemas, actions and inbox kind [TASK-210, REQ-ENG-006, DEC-166, DEC-167]`.

### Task 2: Ports, Drizzle adapters and the no-op effects port (no migration)

**Files:** create `apps/api/src/ports/completion-effects.ts`, `apps/api/src/infra/db/completion-effects.ts`, `apps/api/test/integration/engine/completion-gateways.test.ts`; modify `apps/api/src/ports/spks.ts`, `ports/approvals.ts`, `infra/db/spk-gateways.ts`, `infra/db/approval-gateways.ts`, `app.module.ts` wiring.

**Interfaces (Produces):** `SpkRow.completionRequestedAt`; `SpkApprovalRow.actedById`; `SpkGateway.requestCompletion(id, version, at)`, `complete(id, version, { by, at })` and `rejectCompletion(id, version, { by, at })` (both also `WHERE status = 'Pending_Verification'`), `clearCompletionRequest(spkId)`; the existing `cancel` also clears `completion_requested_at`; `SpkStepGateway.statuses(spkId)`; `ApprovalGateway.waitingCompletion(filter)`, `completionReview(spkId)` (any status), `completionLines(spkId)`, `completionEvidence(spkId)`; `CompletionEffects` and `NoCompletionEffectsYet`.

- [ ] Step 1: integration tests — `DEC-167 completionLines reads one used Stock part and one Part_Purchase line with their step names` (DEC-168: `spk_services` joins when TASK-401 creates it); `DEC-167 completionEvidence groups the attachments by step and slot`; `DEC-167 completionReview reads a Completed SPK and a rejected one`; `NFR-03 complete and rejectCompletion refuse a changed version (ConcurrentUpdateError)`; `DEC-167 complete and rejectCompletion require Pending_Verification`; `spks.cancel clears completion_requested_at`; `T13 the gateway reads completion_requested_at`.
- [ ] Step 2: `TZ=UTC TEST_DATABASE_URL=... pnpm --filter @bmi/api test:int -t "DEC-167|NFR-03|T13"` → FAIL. Step 3: implement the reads and writes (fixtures inserted Draft-then-status for the freeze trigger). Step 4: GREEN; drift and conventions green; `pnpm check:layers` → 0.
- [ ] Step 5: commit `feat(engine): completion gateways, lines, evidence and effects port [TASK-210, REQ-ENG-006, TX-13, DEC-166, DEC-167]`.

### Task 3: Completion request policy and service (unit)

**Files:** create `apps/api/src/core/spk/completion-policies.ts`, `completion-service.ts`, `completion-policies.spec.ts`, `completion-service.spec.ts`; modify `app.module.ts`.

**Interfaces (Produces):** `CompletionRecord = { status, completionRequestedAt, steps: { status }[] }`; `COMPLETION_REQUEST_POLICY.request` with `completionConflict`; `CompletionConflictError` (409); `CompletionService.request(actor, spkId, { version }, key): Promise<IdempotentResponse>`.

- [ ] Step 1: unit tests with fakes — the request in every SPK status (only Pending_Verification passes), a Submitted/Open step (the AC-ENG-002 sentence), already requested, no `step.request_completion` (403), a roleless account (403), the role, the idempotent replay, the row written with the requester, the audit `completion_request` and its before/after, the notice to the approver roles and the Planners only while the switch covers `spk_completion`, the lock order SPK then statuses, a stale version 409.
- [ ] Step 2–4: RED, implement, GREEN; `core/spk` coverage ≥ 90 % (D-09).
- [ ] Step 5: commit `feat(engine): completion request policy and service [TASK-210, REQ-ENG-006, NFR-01, NFR-03, DEC-166, DEC-167]`.

### Task 4: Decision, History, detail block and the two clears (unit)

**Files:** modify `apps/api/src/core/approvals/can-approve.ts` (+ spec), `core/approvals/approval-service.ts` (+ spec), `core/spk/spk-service.ts` (+ spec, cancel clears the request), `core/spk/spk-list-service.ts` (+ spec, the `completion` block), `engine/step-verify-service.ts` (+ spec, Return clears the request).

**Interfaces (Produces):** `ApprovalItem.requestedById`; `APPROVAL_MESSAGES.completionNotWaiting`, `completionNotAllVerified`, `ownRequest`; `notRequester` on the approve policy only; `selfApproved = creator or requester`; `ApprovalService.completionReview`, `approveCompletion`, `rejectCompletion`; `SpkDetail.completion` built from `APPROVAL_POLICIES` + `plannerApproval` + `actedById`; `count` and `inbox` include completion; `history` lists Creation and Completion with the last Request_Completion as `requestedBy`.

- [ ] Step 1: unit tests — the creator (403), the requester approving (403) and rejecting (200), Setup (both Self-approved), a non-waiting item (409 with the exact sentence), an unverified step at approve (409 with the exact sentence), the approve writes Completed with the marks and the two notices, the reject clears the request and writes the reason, the effects called once each in order, the transitions T13/T14, the detail block for requester/creator/approver/Setup, `count` both kinds, History with the completion kind and its requester, T15 clears, T12 clears.
- [ ] Step 2–4: RED, implement, GREEN; coverage ≥ 90 % for `core/approvals` and `core/spk`.
- [ ] Step 5: commit `feat(engine): completion decision, history and detail block [TASK-210, REQ-ENG-006, BR-05, BR-16, T13, T14, DEC-166, DEC-167]`.

### Task 5: Routes and the integration suite (RED first)

**Files:** create `apps/api/test/integration/engine/completion.test.ts`; modify `apps/api/src/http/spks/spks.controller.ts` (the request route + `CompletionErrorFilter`), `apps/api/src/http/approvals/approvals.controller.ts` (the review and the two decisions + the filter), `app.module.ts`.

**Interfaces (Produces):** `POST /spks/:id/request-completion`; `GET /approvals/spk/:id/completion`; `POST /approvals/spk/:id/completion/approve`; `POST /approvals/spk/:id/completion/reject`.

- [ ] Step 1: the integration suite of §5.34 "Tests": AC-ENG-002 (409 and the action absent); reject without a reason (400); approve of an unverified or non-waiting SPK (409, exact sentences); stale version (409); the request writes the row, the audit and the notice; approve → Completed, `completion_approved_by`, `completed_at`, the row, the two notices and one call of each effect; reject → Pending_Verification, the request cleared, the row with the reason, the notices; the creator and the requester refused while Live and allowed in Setup (Self-approved); a roleless account (403); BR-16; two requests, a request and a verify, a request after a Return, an approve and a reject in parallel (one 200, the loser 403); a replay with the same key; the inbox with both kinds and the History with a completion row; the review with lines, evidence by step and slot, the step times, an empty evidence card and a decided review (approved and rejected); the allowedActions contract for the completion block and the review.
- [ ] Step 2: `TZ=UTC TEST_DATABASE_URL=... pnpm --filter @bmi/api test:int -t "AC-ENG-002|REQ-ENG-006|BR-05|BR-16|T13|T14|DEC-167"` → FAIL.
- [ ] Step 3: implement the routes, filters and wiring. Step 4: GREEN; `pnpm gen:client && pnpm --filter @bmi/api-client build`; `pnpm check:client` → 0.
- [ ] Step 5: commit `feat(engine): completion routes and integration suite [TASK-210, REQ-ENG-006, AC-ENG-002, DEC-166, DEC-167]`.

### Task 6: E2E seed and FLW-PLN-07 / FLW-APR-03 (RED)

**Files:** modify `apps/api/src/infra/db/e2e-database-cli.ts`; create `apps/web/e2e/completion-flw-pln-07.spec.ts`, `apps/web/e2e/completion-flw-apr-03.spec.ts`.

- [ ] Step 1: the seed — "Complete me" (Pending_Verification, every step Verified, a Completion request **not** sent) and "Waiting completion" (Pending_Verification, the Planner has requested), with their approval rows and steps written Draft-then-status; `pnpm --filter @bmi/api e2e:db` green.
- [ ] Step 2: the specs — `FLW-PLN-07` (the Planner requests, the card names the requester, the SPK opens in the Approvals inbox under Completion, the request is refused on an unverified SPK) and `FLW-APR-03` (the Approver approves → Completed with the stamp; a second SPK is rejected with a reason, stays Pending Verification and the Planner sees the reason). Run with `E2E_SERVER_START_MS=300000` → FAIL at the request. Commit `test(e2e): FLW-PLN-07 and FLW-APR-03 completion, RED [TASK-210, FLW-PLN-07, FLW-APR-03]`.

### Task 7: Web

**Files:** create `apps/web/components/approvals/CompletionReview.tsx`, `completion-review.test.tsx`, `apps/web/app/(app)/approvals/spk/[id]/completion/page.tsx`; modify `apps/web/lib/approvals-api.ts` (the review and the two decisions), `apps/web/lib/spks-api.ts` (`requestCompletion`), `components/approvals/ApprovalPages.tsx`, `components/approvals/ApprovalsInbox.tsx` (chips and links), `components/spk/SpkDetail.tsx` (the Completion card), `components/spk/ApprovalBlock.tsx` (the Completion line), `components/spk/spk-format.ts` (the helpers), `spk-detail.test.tsx`, `approvals-inbox.test.tsx`.

- [ ] Step 1: tests — the card states (Request enabled, disabled with the sentence, requested by, approver buttons, no decided-state card), the ApprovalBlock states (not requested, waiting, completed stamp, rejection), CompletionReview (the decision, the reason, the evidence, the lines, the Document row only above 0, the stamp "Completed · …", Open SPK document absent), the inbox Completion chip and the kind-based link.
- [ ] Step 2: RED (`pnpm --filter @bmi/web test`). Step 3: implement (kit components only; no artboard CSS copied). Step 4: GREEN; e2e FLW-PLN-07 and FLW-APR-03 plus the Approvals, SPKDetail and step-verify regression specs → PASS.
- [ ] Step 5: commit `feat(web): completion card, review page and inbox chip [TASK-210, REQ-ENG-006, FLW-PLN-07, FLW-APR-03, DEC-166, DEC-167]`.

### Task 8: Trial seed, gates, final review, QA and evidence

**Files:** modify `apps/api/src/infra/db/trial/trial-seed.ts`; create `specs/evidence/TASK-210.tdd.md`; modify `specs/tools/tasks.source.mjs` (`done: true`, the DECs in `ids`, the scope), `specs/CONTEXT.md`, `AGENT_LOG.md`.

- [ ] Step 1: the trial seed gains one "Ready to complete" SPK with every step Verified and one whose completion waits (Draft-then-status), so the QA can request and decide.
- [ ] Step 2: gates — `pnpm build`, `typecheck`, `lint`, `format:check` on the touched files, unit, the full integration run (`TZ=UTC`, once), the E2E of the task and the regressions, `pnpm check:layers`, `check:client`, `check:secrets`, `node specs/tools/check-coverage.mjs --tests` → Coverage OK; the known local-only failures listed by name, never counted as passed.
- [ ] Step 3: the final whole-branch review by a fresh reviewer in a separate session (the lead arranges it); every Critical and Important finding fixed test first; the deferred minors listed.
- [ ] Step 4: QA in the browser at 1440 × 900 on `bmi_trial` — SPKDetailVerify (both card states), CompletionReview (waiting, approved, rejected) against the artboards, plus the Approvals inbox; the table recorded in the evidence.
- [ ] Step 5: `specs/evidence/TASK-210.tdd.md` (owner questions incl. the artboard approval, the ADR-0002 record, the plan table, RED/GREEN per suite, gates with the local-only failures, QA table, final review, rulings, skills); `tasks.source.mjs` → `build-tasks.mjs` → `check-coverage.mjs`; CONTEXT row 62 and the Resume block; AGENT_LOG with the workflow audit; commit `docs(spec): TASK-210 evidence, session log and task done [TASK-210]`; push; stop before the PR.
