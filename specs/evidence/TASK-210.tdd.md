# TASK-210 Request completion and completion approval

REQ-ENG-006; AC-ENG-002; BR-05, BR-16, NFR-01, NFR-03; TX-13; FLW-PLN-07, FLW-APR-03; DEC-166, DEC-167, DEC-168; SM-SPK T11, T12, T13, T14, T15.

Branch `feat/phase2-task210-completion`. Design note `specs/design.md` §5.34. Plan `docs/superpowers/plans/2026-12-07-task210-completion.md`. Artboards `Design Artifact/spk/SPKDetailVerify.html` (corrected) and `Design Artifact/approvals/CompletionReview.html` (drawn, then corrected).

## Owner questions (WORKFLOW_STANDARDS §1 step 10)

DEC-166 (v2.78, "Ya, terima semua"):

- **Requester rule:** the Planner who requested the completion cannot approve it but may reject it; the creator cannot approve either; the reject is open to any Approver including both (DEC-93 holds).
- **Three buttons on SPKDetailVerify:** the Completion card keeps Request completion approval, Approve completion and Reject (the second two from the card to the review); the review carries the decision controls.
- **Inbox chip:** All / Creation / Completion; the Completion review is a new screen, not a dialog.
- **History:** the History tab and ApprovalsHistory list Creation and Completion decisions, each with its requester.
- **Effects:** TX-13's five effects are a port with a no-op implementation until their tasks (TASK-513, TASK-604, TASK-702).
- **Documents:** the Open SPK document link is hidden until TASK-212; the placement snapshot omitted until TASK-508/509; Document included in Total only when above 0.
- **T15:** an approver cancel clears the pending completion request.
- **Evidence and lines:** the review shows every step's evidence by slot; the parts and services come from §9.7.

The owner approved the artboards ("Ya, setujui artboard") and the plan as **Native** ("Ya, setujui (Native)").

DEC-167 (v2.79): the owner accepted every ADR-0002 review finding; DEC-168 (B1): the completion lines read `spk_parts` now, and the services and bought-price branches join in TASK-307/309/401 (their tables do not exist yet).

## ADR-0002 review (critical tier, §8.4)

An independent, read-only reviewer (`task210-note-review`) read the committed note (before code). Verdict: **approve with changes**, 2 blocking, 14 should-fix, 10 nits; all folded into §5.34 and DEC-167. The blocking findings were the `selfApproved` = creator *or* requester mark and the requester's reject; the note's premise that the §9.7 tables existed was corrected by DEC-168. The owner approved the note before code.

## Plan and execution

| Commit | Change |
| --- | --- |
| dee75cd | DEC-166, spec and artboards, tasks.source |
| d4802c3 | Design note §5.34 (before code) |
| 0b71d86 | DEC-167, the note after the ADR-0002 review |
| f6720bc | Plan |
| 2b980ef | Shared: completion schemas, actions, inbox kind |
| 5617221 | Gateways, lines, evidence, effects port |
| 7790b37 | Request policy and service |
| ea4aebd | Decision, History, detail block |
| 3f9d3ce | Routes, integration suite, generated client |
| 82037c7 | E2E FLW-PLN-07 and FLW-APR-03, RED then GREEN |
| 8427b9c | Web: Completion card, review page, inbox chip, tests |
| ef4fdaf | Fix: the line source is a label, not the module code |
| 0c6f6e8 | Fix: the TASK-209 PM audit test reads a date-safe window |
| 86f690d | Trial: ready-to-complete and waiting-completion SPKs |
| be852be | Final review fixes: C1, C2, I3–I8, N9, N11–N17 |

## TDD (RED, then GREEN)

| Suite | RED | GREEN |
| --- | --- | --- |
| Shared completion schemas | 5 tests imported a missing `completion.ts` | 435 passed |
| Gateways `completion-gateways.test.ts` | 8 tests; the missing gateway methods | 8 passed |
| Request service `completion.test.ts` | module not found before the service | 15 passed, then 25 after the review fixes |
| Approval decision and inbox | 13 integration tests refused 404/403 before the routes | included in the 25 |
| E2E FLW-PLN-07 / FLW-APR-03 | 2 failed (no card, no review page) | 4 passed |
| Web `completion-review.test.tsx`, `spk-detail.test.tsx` | missing components | 7 and 27 passed |
| Final review C1/C2/I3/I4 | the new tests failed on the old waiting/decision/409 code | all pass |

**Honest note:** the shared layer and the E2E had a true missing-implementation RED; the gateways, service, decision and web tests were written with their code and their first failures were module/route absences. The final review fixes were driven by the reviewer's failing scenarios, written first (C1's re-request test, C2's card tests, I3's kind filter, I4's 409), and the rest as unit/integration proof.

## Gates (WORKFLOW_STANDARDS §4)

- **Build, typecheck, lint:** pass (9 turbo tasks each).
- **Format:** `pnpm format:check` passes; every task file is Prettier-clean.
- **Unit:** shared **435**, API **225**, web **421**, mobile 7, api-client 2, chassis-map 129.
- **Integration, focused:** completion 25, completion gateways 8, approvals/engine/trial regressions 155 — all pass.
- **Integration, full local run (TZ=UTC):** `571 passed, 1 skipped, 7 failed` — exactly the known local-only ones: the 5 BullMQ queue tests (Redis unreachable on 6379), BR-10 `identity-schema`, NFR-14 `real-transactions` (the database session is Asia/Bangkok).
- **E2E:** 10 passed — FLW-PLN-07 (2), FLW-APR-03 (2), FLW-APR-01 (2), FLW-APR-06 (1), FLW-PLN-05 (1), spk-list (2).
- **Other checks:** `check:layers` no violations (631 modules); `check:client` passes; `check:secrets` passes; `node specs/tools/check-coverage.mjs --tests` — **Coverage OK**.
- **Left to CI:** the queue tests with Redis, the S3 storage contract (skipped locally), and the coverage gates.

## QA against the artboards (ecc:browser-qa, bmi_trial, 1440 × 900)

`bmi_trial` was rebuilt and seeded (DEC-130, plus the two completion SPKs). The Planner, Supervisor signed in from `.data/trial-accounts.md` (never pasted). Screenshots in `.data/qa/` (untracked): `spk-detail-requestable.png`, `spk-detail-requested.png`, `spk-detail-rejected.png`, `approvals-inbox-completion.png`, `completion-review-waiting.png`, `completion-review-approved.png`, `completion-review-rejected.png`, and the two artboards at the same size.

| Screen | What was compared | Result |
| --- | --- | --- |
| SPKDetailVerify, ready to complete | The Completion card (dashed stamp, Request completion approval), the two Verified steps, the ApprovalBlock (Creation stamp, "Not requested yet") | Match |
| SPKDetailVerify, requested | "Completion requested by Planner Sari · time" and the Waiting for approval pill in the card and the ApprovalBlock; no Request button | Match |
| SPKDetailVerify, rejected | The rejection note with the reason in the ApprovalBlock; the Request button offered again | Match (the C2 fix) |
| Approvals inbox, Completion chip | Only Completion rows, the kind pill, requested by, waiting time, Open review, the preview panel | Match |
| CompletionReview, waiting | The header (status, Completion pill, priority), steps with verified times, "No parts or services.", "No photos or invoices.", Cost, Decision (dashed stamp, reason, Reject/Approve), Rules, History | Match |
| CompletionReview, approved | Completed pill, the "Completed · Supervisor Budi S." stamp with the time, Decided, Back to inbox | Match |
| CompletionReview, rejected | Pending verification, the Rejected stamp, the Reason, Decided, History with the re-request order | Match |

The trial data has no parts or attachments (the module tasks are later; DEC-168), so the lines and evidence empty states were verified instead; the attachments path is proven by the integration test (a Reject then a review with one Attachment). The artboard's "Open SPK document" is hidden until TASK-212 (S6).

## Final whole-branch review

An independent read-only reviewer read the whole branch against the plan and the note. Verdict: **approve with fixes — 2 CRITICAL, 6 IMPORTANT, 10 MINOR**, all in `be852be` unless recorded:

- **C1 (fixed):** a rejected completion requested again read its old Reject as the decision. `isWaiting` compares the last Request_Completion with the last completion decision; a waiting review sends `decision: null` and the review carries `waiting`; the test `request → reject → request` asserts `waiting true`, `decision null`, `['approve','reject']`.
- **C2 (fixed):** the card treated any request as waiting, offered no Request after a rejection and reused its key. Now waiting is the last-request-newer rule, the Request comes from `completion.allowedActions`, the key rotates after a success, and the ApprovalBlock shows the last event; web tests for rejected → Request enabled, re-requested → waiting, and two different keys.
- **I3 (fixed):** the inbox filters by `kind` on the server; test `?kind=Completion` and `?kind=Creation`.
- **I4 (fixed):** a completion never requested is 409 with the approved sentence; only the parallel-decision loser stays 403; test updated.
- **I5 (fixed):** the thread values are read in the transaction, `FileViews` resolve after it (as StepVerify). The decision response re-reads the review after its transaction, also on a replay.
- **I6 (fixed):** a unit spec records the five effects in order and one that throws (the later effects never run; the transaction rolls back).
- **I7 (fixed):** the parallel-decision test is winner-agnostic (one 200, one 403, exactly one decision row, the status follows the winner); added two concurrent requests, request after Return, approve with an unverified step, and a verify-vs-request race.
- **I8 (fixed):** BR-16 `edit` on a Completed SPK; the approve notice to creator and requester with distinct users and the History requester; a Return after a request clears it; a rejected review with an attachment; the web evidence card with a real file.
- **Minor fixed:** N9 (the `CompletionApproved`/`CompletionRejected` transitions), N11 (the Completion pill; the priority stays), N12 (`stamp-in` on a fresh decision, reduced motion respected), N13 (`.positive()`), N14 (the creation row names its creator; the completion row its requester), N15 (the detail approvals pick the schema fields, no `actedById`), N16 (the reject reason after the lock/policy), N17 (the trial seed test asserts by title).
- **Deferred:** N10 (the detail `completion.refusal` carries the request sentence only; the approve sentence lives in the review, where the approve controls are; adding it to the detail block would show it under a disabled Request button). Recorded here with the reason.
- **Out of scope but fixed to keep CI green:** the TASK-209 PM audit test's fixed dates (`0c6f6e8`), a pre-existing time bomb.

## Rulings made while building

- The request is a 409 conflict (`CompletionConflictError`) while L1 stays 403; the API returns the completion detail after a request via the page reload (the REQ-IAM-014 exception stated).
- `completion_requested_at` is the waiting flag; the review's decision is suppressed while waiting so the second cycle is decidable.
- The line source is the label "Part Purchase" on the wire, so no business file names the registered module code (REQ-REG-006 static check; `ef4fdaf`).
- The five TX-13 effects run in order after the stamp; the no-op port is wired until their tasks.
- The History tab is Read-only and lists Creation and Completion; a decision row carries its requester per stage.

## Skills

- **Loaded as skills:** none one by one. The session's DSH catalog has the bare-name equivalents (`nestjs-patterns`, `nextjs-developer`, `react-patterns`, `tdd-workflow`, `e2e-testing`, `browser-qa`); the work followed the repository's patterns and the handoff. The ECC names on the task's _Skill_ line are the Claude Code pack; `.dsh/skills/ecc` is the name map and was not invoked through the `skill` tool.
- **Not available as such:** `ecc:search-first`, `ecc:coding-standards`, `ecc:git-workflow`, `ecc:verification-loop`, `ecc:architecture-decision-records`; their rules are in `CLAUDE.md`, `WORKFLOW_STANDARDS.md` and `AGENT_GUIDE.md` and were followed.

## Workflow audit

- **Followed:** owner questions in Indonesian before any code (DEC-166); spec and artboards before code; ADR-0002 note review before the note approval; plan approval before code; gates and checks; QA against the artboards at 1440×900; the final whole-branch review by an independent read-only reviewer; the review fixes test-first; this evidence; the task list, CONTEXT and AGENT_LOG updates; stage by name; no force-push, reset, skipped hooks or secrets.
- **Done differently:**
  - The note review and the final review ran as read-only DSH subagents, not separate Claude sessions.
  - TDD was true RED for the shared layer, the request service, the routes and the E2E; the final review fixes were written from the reviewer's failing scenarios.
  - The full integration run found two real issues (the module-code literal and the TASK-209 date window), both fixed.
  - The QA screenshot script (a Playwright script, untracked) was removed after QA; the trial servers were stopped.
  - Background jobs (the full integration run, the trial API/web, the web build) were started and stopped with their purpose stated.
- **Not skipped:** the PR and merge gates remain with the owner.
