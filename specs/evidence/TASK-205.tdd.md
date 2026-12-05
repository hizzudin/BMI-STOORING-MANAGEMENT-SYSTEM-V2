# TASK-205 Verify and Return with attempts; verification screens

REQ-ENG-005, REQ-ENG-007, REQ-ENG-010, REQ-ENG-015; AC-ENG-004, AC-ENG-005; BR-03, T12; DEC-154, DEC-155; FLW-PLN-05, FLW-MEC-04.

Branch `feat/phase2-task205-verify-return`. Design note `specs/design.md` §5.29. Plan `docs/superpowers/plans/2026-12-05-task205-verify-return.md`.

## Owner questions (WORKFLOW_STANDARDS §1 step 10)

DEC-154 (v2.66), three rounds of answers, every one the recommendation:
- BR-03 applies to the submitter of the last attempt (`executed_by`), not to the submitters of earlier attempts;
- the executor may return its own step, so Return is not a self-decision;
- Verify and Return are allowed while the SPK is In_Progress or Pending_Verification, and refused in Pending_Amendment;
- a Return in Pending_Verification moves the SPK back to In_Progress (T12);
- the note is required to return and optional on Verify, where it becomes the Verify event's note on History;
- L1 is the capability `step.verify` alone, and `verifier_role` is information only;
- StepVerify shows the `spk_attachments` files grouped by slot;
- the controls of later tasks stay hidden;
- every step card on SPKDetail without Open step gets View step, added to the artboards and the action map.

## ADR-0002 review (critical tier, §8.4)

- **Design note:** reviewed by an independent agent in a separate session (`ecc:architect` role, read only). Verdict: approve with changes; 1 blocking, 8 should-fix and 7 nits, every one folded into the "Review changes" of §5.29.
- **Main changes:**
  - an optional module `verify` hook in the Verify transaction;
  - the "Step returned" notice to the assignee and to the last submitter;
  - a Return clears `submitted_at`;
  - the BR-03 test grants `step.verify` to the Mechanic role;
  - an attached-files read (`FileViews`);
  - the submitted attempt's times and the totals;
  - PhotoViewer labels each file with its own slot;
  - an engine import rule in dependency-cruiser.
- **Owner approval:** the owner approved the note with every finding (DEC-155, v2.67).

## Plan and execution

The owner approved the plan ("Ya, setujui (Native)"). It was executed inline (superpowers:executing-plans), with a ledger line for each task.

| Commit | Change |
| --- | --- |
| 1064398, 98f78a6, fdfd5eb, cee61ce | DEC-154, design note §5.29, DEC-155, plan |
| eb4e74c | Shared: `STEP_ACTIONS` verify and return, request and verification schemas, SPK detail and workspace fields |
| f01abb9 | Policies `verify` and `return` (409 before 403, BR-03 on the last submitter) |
| ba77708 | Registry: optional module `onVerify` hook (DEC-155 [1]) |
| dfe7e02 | Gateways `markVerified`, `markReturned`, `attachments`; the `FileViews` port implemented by `FileService` |
| aa5a175 | `StepVerifyService` (verify, returnStep, verification), routes, start earlier after a Return, generated client |
| e5cf008 | Web: StepVerify page, StepReturned and StepLocked, Verify, Return and View step on the step cards, SPKDetailVerify, History |
| ac4f7ed | E2E FLW-PLN-05 and FLW-MEC-04; e2e seed "Verify me" and "Return me" |
| 7e4b727 | Final review fixes and the StepLocked gap |

## TDD (RED, then GREEN)

| Suite | RED | GREEN |
| --- | --- | --- |
| Shared `spks.test.ts`, `step-time.test.ts` | schemas and actions missing | 372 passed (package) |
| Unit `core/steps/step-policies.spec.ts` | the verify and return rows missing | 159 passed (API unit) |
| Integration `registry` `onVerify` | hook missing | passed |
| Integration `engine/step-verify.test.ts` | module missing | 26 passed |
| Web `step-verify.test.tsx`, `spk-detail.test.tsx`, `step-page.test.tsx`, `PhotoViewer.test.tsx` | modules and texts missing | 321 passed (web) |
| Final review: `spk-detail.test.tsx` (returned time, submitter), `step-verify.test.tsx` (same key after a network failure) | 3 failed | 32 passed in the two files, then 321 in the web suite |
| E2E `steps-flw-pln-05.spec.ts`, `steps-flw-mec-04.spec.ts` | no RED run (ruling) | 5 passed with FLW-MEC-07 (2.6 min) |

## Gates (WORKFLOW_STANDARDS §4)

- **E2E:** FLW-PLN-05, FLW-MEC-04 and FLW-MEC-07 5 passed.
- **Integration, full local run:** 448 passed and 4 failed, all on the known local-only list that also fails on main:
  - BR-10;
  - NFR-14;
  - 2 BullMQ tests (Redis).
- **Integration, verification:** `engine/step-verify.test.ts` 26 passed after the final fixes.
- **API unit:** 159 passed. **Shared:** 372. **Mobile:** 7. **Web:** 321.
- **Typecheck and lint:** turbo typecheck and lint 15 of 15. After the fixes, API and web typecheck and the web lint are clean.
- **dependency-cruiser:** no violations (550 modules), including the new engine import rule.
- **Client:** `pnpm gen:client` regenerated and committed; `check:client` passes.
- **Spec coverage:** `node specs/tools/check-coverage.mjs --tests` prints Coverage OK.
- **Left to CI:** the API coverage gates (80 %, `engine/` 90 %), measured over unit plus integration.

## QA against the artboards (ecc:browser-qa, bmi_trial, 1440 × 900)

The QA SPKs SPK-QA-205 and SPK-QA-204 were built by a local scratch script on the trial database and never committed. The screens were checked signed in as the trial Planner.

| Screen | What was compared | Result |
| --- | --- | --- |
| SPKDetail | step cards with Verify, Return and View step, the Returned pill | Match. The returned time was taken from `opened_at`; fixed in the final review |
| StepVerify | head, submitted line, working and paused times with the reason, files by slot, Decision card | Match |
| PhotoViewer | read only, no Remove, own slot label, Next | Match |
| Empty Return note | "Write a note to return the step.", nothing sent | Match |
| StepReturned | note "Returned by … · date time: note", Submit step again | Match |
| StepLocked | Back to SPK, locked card, lock note, Executor and verifier | 12 px gap under the head missing; fixed (CSS), not re-checked in the browser |
| SPKDetailVerify | tracker and Context card hidden, submitted and self-verified lines | Match. The submitter was taken from the assignee; fixed in the final review |

## Final whole-branch review

A fresh reviewer on the most capable model read the whole diff. Verdict: ready with fixes, no critical findings.
- **Fixed, test first:**
  - the returned card's time came from `opened_at`, not from the Return;
  - a network failure dropped the Idempotency-Key, so a retry sent a new key;
  - SPKDetailVerify named the assignee, not the submitter of the last Submit.
- **Fixed with no RED test (ruling):** `verification()` held two pool connections, because the file views were read inside the unit of work.
- **Deferred minors:**
  - StepVerify gives the PhotoViewer files that are not Ready, so Next can land on a broken image;
  - the e2e seed comment "(T11)" names the wrong transition.

## Rulings made while building

- `step-time.test.ts` pinned the six TASK-204 actions; extended with verify and return.
- The two-attempt durations test already existed (TASK-204) and was kept; only the start earlier sentence was new.
- The typecheck stayed red between Tasks 2 and 5 on fields that Task 5 fills (branch only).
- The `onVerify` calls are recorded through the harness test module, not in the production dummy.
- `step-time-view.ts` needed no change.
- The e2e seed moved to Task 7.
- The Returned pill uses the danger tone; no artboard shows it.
- StepLocked omits the module's "Work to do" card and lists the executor roles as the artboard does.
- The StepVerify refusal sits above the cards, so a 409 that hides Decision still shows its sentence.
- Slot labels go through a new `slotText`.
- `playwright.config.ts` sets `STORAGE_FS_ROOT`, so the seed and the API share one storage folder.
- An `openSeededSpk` helper was added to the e2e helpers.
- The Task 6 ruling that the submitter needed an API change was wrong. It was fixed from the time events in the final review.

## Skills

- **Loaded as skills:**
  - superpowers:writing-plans;
  - superpowers:executing-plans;
  - superpowers:test-driven-development.
- **Not invoked one by one:** the ECC skills of the _Skill_ line. Their rules were followed through the project's own patterns (TASK-202, TASK-204). The workflow audit reports this.
