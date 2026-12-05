# TASK-204 Step time: Start, Start earlier, Pause/Resume, external hand-over start, tracks_work_time, System Admin time correction

REQ-ENG-012 to REQ-ENG-017; AC-ENG-007 to AC-ENG-010; C-19 to C-22; DEC-87, DEC-95, DEC-140, DEC-152, DEC-153; FLW-MEC-07.

Branch `feat/phase2-task204-step-time`. Design note `specs/design.md` §5.28. Plan `docs/superpowers/plans/2026-11-29-task204-step-time.md`.

## Owner questions (WORKFLOW_STANDARDS §1 step 10)

DEC-152 (v2.64), seven answers, every one the recommendation:
- one shared step page with the time bar and the PauseStep and StartEarlier dialogs;
- ReleaseStep to TASK-206, SwitchTeam and CatalogPicker to TASK-402, NothingBought to TASK-309, MobilePauseSheet to TASK-708;
- the new code `step.correct_time` (System Admin only, locked), an event picked by step, attempt and time;
- the workshop name and the offline phone time on the server now;
- change request pause and resume as engine functions;
- the first action of a module without work time as an engine function, tested with a test-only module;
- the times on the History tab.

DEC-153 (v2.65), after the ADR-0002 review:
- visibility, not refusal, is the control for a back-dated offline time;
- a corrected Start never changes `spks.started_at`;
- the assignee rule for every step action now.

## ADR-0002 review (critical tier, §8.4)

- **Design note:** an independent agent review in a separate session (`ecc:architect` role, read only). Verdict: approve with changes, 1 blocking, 12 should-fix, 7 nits, every one folded into §5.28. Its notes are in the session notes folder (`task204-note-review.md`).
- **Blocking finding:** the offline `at` let an online executor back-date a time. Resolved by DEC-153: `at` is accepted only with `deviceNow`; a future time is stored as now and flagged; `clock_flag` compares the phone clock with the server's; late recorded events are shown.
- **CorrectStepTime artboard:** corrected to list recorded events (review 11).
- **Owner approval:** the owner approved the note and the corrected artboard ("Ya, setujui").

## Plan and execution

Plan approved by the owner ("Ya, setujui (Native)"); executed inline (superpowers:executing-plans) with a ledger per task.

| Commit | Change |
| --- | --- |
| 256c00a, e50742b, dbf87a6, cf81d89 | DEC-152, design note, DEC-153 with the corrected artboard, plan |
| f3bf146 | Shared: `step.correct_time` (45 codes), `passesAssigneeCheck`, `schemas/step-time.ts`, `schemas/person.ts`, `STEP_ACTIONS`, `StepWorkspace`, `timeEvents` |
| 5fe707d | FLW-MEC-07 E2E (RED checkpoint), e2e Mechanic account |
| c2fcc33 | Migration 0017: `step.correct_time` rows and the Open backfill |
| 1e48169 | `core/steps/step-time.ts`: durations, start earlier, corrections, clock flag |
| ee97afd | Step policies: every action, 409 conflicts, the assignee rule |
| 00fe0ea | Step time integration tests (RED) |
| ce41835 | Port, gateways, `StepTimeService`, submit after Start, routes, SPK detail time events; adapted TASK-202 and TASK-203 tests |
| 23b024e | Web: step page, PauseStep, StartEarlier, CorrectStepTime, SPKDetail Open step, Correct time, History; generated client |
| 92f6d38 | E2E seed "Step time journey"; trial seed Open events |
| 1e0d2e2 | Fix found by the E2E: an entered start is not "recorded later" |
| 9fd1677 | QA fixes: start bar on the left, panel heading, gap under the paused note |
| 5012ce8 | Final review fixes: start earlier from the current server time; no running figure in the cache |

## TDD (RED, then GREEN)

| Suite | RED | GREEN |
| --- | --- | --- |
| Shared `permissions.test.ts`, `schemas/step-time.test.ts` | permission test failed, schema module missing | 365 passed (package) |
| Migration `step-time-0017.test.ts` | 3 failed (migration missing) | 3 passed |
| Unit `core/steps/step-time.spec.ts` | module missing | 19 passed |
| Unit `core/steps/step-policies.spec.ts` | 9 failed | 9 passed |
| Unit `core/steps/step-time-view.spec.ts` (E2E finding) | 1 failed | 3 passed |
| Integration `engine/step-time.test.ts` | module missing, then 25 failed (fake clock tokens), then 21 failed (time zone) | 28 passed |
| Web `step-page.test.tsx`, `correct-step-time.test.tsx`, `lib/steps-api.test.ts`, `spk-detail.test.tsx` | modules missing | 10, 4 and 8 passed; spk-detail passed in the full web run (296) |
| E2E `steps-flw-mec-07.spec.ts` | RED run not executed (ruling) | 1 failed on a real bug, fixed, then 2 passed |

## Gates (WORKFLOW_STANDARDS §4)

- **E2E:** FLW-MEC-07 2 passed. The full suite passed 34 of 34.
- **Integration, engine, registry, SPK and approvals:** 160 passed. The TASK-202 and TASK-203 tests were adapted to Start before Submit; no assertion was dropped.
- **Integration, full run with coverage (local):** 564 passed, 1 skipped (S3), 7 failed, all on the known local-only list that also fails on main:
  - NFR-14 real-transactions;
  - BR-10 identity-schema;
  - 5 BullMQ tests, Redis not answering.
- **API unit:** 148 passed.
- **Web:** 296 passed, coverage gate met (`--maxWorkers=1`; the forks time out starting on this disk).
- **Typecheck and lint:** API and web typecheck and eslint clean.
- **dependency-cruiser:** no violations (543 modules).
- **Client:** `pnpm gen:client` regenerated and committed.
- **API coverage:** the 80 % and `engine/` 90 % gates are measured over unit plus integration. The local run reports no table when a test fails, so they are left to CI.
- **Spec coverage:** `node specs/tools/check-coverage.mjs --tests` prints Coverage OK.

## QA against the artboards (ecc:browser-qa, bmi_trial, QA SPKs SPK-QA-204 and SPK-QA-204B)

The viewport stayed at 1024 × 768: the pane refused the resize to 1440 × 900.

| Screen | What was compared | Result |
| --- | --- | --- |
| Step page (head of PauseStep and StartEarlier) | crumb, name, pill, executor line, Waiting to start since, Start work and I started earlier | Bar moved to the left after QA (fixed) |
| StartEarlier | right side panel, Started with options, hint, Why, Cancel, Start from that time | Match (heading style fixed) |
| PauseStep | dialog, Reason, Note with hint, Cancel, Pause | Match |
| StepPaused | warning note "Paused HH:MM:SS · reason. The form is read only.", In progress, Resume only | 12 px gap added (fixed) |
| CorrectStepTime (corrected artboard) | Event listing recorded events, New time in WIB with hint, Reason, Cancel, Save | Match |
| SPKDetail (regression) | Submit returns to SPKDetail; the SPK moved T7 at Start and T11 at Submit; History rows for every event and the correction; Correct time for the System Admin only | Match |

## Final whole-branch review

A fresh reviewer (an agent on the most capable model) read the whole diff. Verdict: ready to merge with fixes; 0 critical, 2 important, 9 minor.
- **Both important findings fixed** test-first:
  - "I started earlier" counted from the page load;
  - a correction while a later attempt runs cached a running figure.
- **Deferred minors:**
  - the paused banner ignores corrections;
  - `openFirstStep` (from before this branch) writes `opened_at` in the session time zone;
  - the step contract accepts 409 for every action and covers one state;
  - "no recorded time to correct" answers 403, not 409;
  - `firstActionIn` does not check the module first (no caller until TASK-508);
  - the step page keeps a key after a refusal and does not reload after a 409;
  - History rows at the same instant keep ascending id order;
  - the correction text has no dates;
  - the 0017 backfill writes attempt 1.

## Rulings made while building

- `PersonSchema` moved to `schemas/person.ts`, and the step request schemas to `schemas/step-time.ts`. This avoids a circular import.
- The integration project runs with `TZ=UTC`, as CI does. Raw `pg` fixtures wrote local WIB time while Drizzle writes UTC.
- The harness signs accounts in again when a test moves the fake clock (`engine.at`).
- **TASK-202 and TASK-203 test changes:**
  - the submit fixture starts its first step;
  - the hook test modules do not track work time;
  - the allowedActions contract accepts 409 as a refusal for the step record type.
- A step whose module has no code is refused (403) before any state check.
- The step page reads without row locks (`readSpk`, `readSteps`).
- Corrections are allowed on an SPK in any status (design §5.28), always audited.
- The E2E RED run was not executed: the spec was committed first, and its first run, after the code, failed on a real bug and then passed.
- PostgreSQL on this machine is a native Windows server on `localhost:5432`, not the WSL one the notes describe; every test ran against it.

## Skills

- **Loaded as skills:**
  - superpowers:writing-plans;
  - superpowers:executing-plans;
  - superpowers:test-driven-development.
- **Not invoked one by one:** the ECC skills of the _Skill_ line. Their rules were followed through the project's own patterns (TASK-202, TASK-203, TASK-215). This is reported in the workflow audit.
