# TASK-206 Assign, reassign, claim and release a step

REQ-ENG-011; AC-ENG-006; DEC-58, DEC-59, DEC-140, DEC-156, DEC-157, DEC-158; FLW-PLN-09.

Branch `feat/phase2-task206-assign-step`. Design note `specs/design.md` §5.30. Plan `docs/superpowers/plans/2026-12-05-task206-assign-step.md`.

## Owner questions (WORKFLOW_STANDARDS §1 step 10)

DEC-156 (v2.68). The owner answered three rounds, every one with the recommendation:
- **Claim:** the first action claims the step (Start, I started earlier, the first action of a module without work time, Pause, Resume, Submit). Opening a step never claims it.
- **Assign and Reassign:**
  - The buttons are on each step card, for a Locked, Open or In_Progress step, while the SPK is Active or In_Progress.
  - The dialog lists the executor roles and the System Admin.
  - A reason is needed only to reassign. There is no unassign.
- **Notifications:** go to the new assignee, and on a reassign to the previous one. A release notifies the Planners.
- **Release:**
  - Only while the step is Open or paused, with a reason, by the holder or the System Admin.
  - A release without any work time is allowed.
  - When the System Admin releases, notices follow the matrix as written.
- **The draft** belongs to the step and stays when the step changes hands.
- **The cancel notice** reaches the step assignees and the last submitters.

DEC-157 (v2.69): the owner accepted every finding of the ADR-0002 review (below).

DEC-158 (v2.70) came up during the build:
- The AssignStep list also names the current assignee (`{ users, assignee }`).
- The dialog sends that id back as `expectedAssigneeId`.
- The owner chose "Tambah ke daftar".

## ADR-0002 review (critical tier, §8.4)

- **Design note:** reviewed by an independent agent in a separate session (`ecc:architect` role, read only). Verdict: approve with changes; 0 blocking, 6 should-fix and 8 nits, every one folded into §5.30 and DEC-157.
- **Main changes:**
  - an In_Progress step of a module without work time may be released;
  - the notice dedupe keys carry the audit id (`AuditGateway.write` returns it), so A→B→A→B notifies B twice;
  - the assignee list and the target check require the module's execute capability;
  - four concurrency pairs are tested;
  - the release sentence and its check order (module, then state, then policy);
  - a claim leaves its trace in the action's audit record;
  - the target row is read FOR SHARE;
  - inactive people get no notice;
  - one builder for the step in the decision response.
- **Owner approval:** the owner approved the note with every finding (DEC-157).

## Plan and execution

The owner approved the plan ("Ya, setujui (Native)"). It was executed inline (superpowers:executing-plans), with a ledger line for each task.

| Commit | Change |
| --- | --- |
| 4718102, df42af6, d24263e, 23122b1 | DEC-156, design note §5.30, DEC-157, plan |
| e7c52a6 | Shared: `assign` and `release` actions, request and assignee schemas |
| 95dee1c | Policies `assign` and `release` (409 before 403, holder or System Admin) |
| 1dcac2f | Claim on Pause and Resume at the effective time, claim trace in the audit record, `AuditGateway.write` returns the id |
| 1f6c05a | `StepAssignService` (assignees, assign, release), routes, cancel notice to the step people, generated client |
| e9700fe, c4d4844 | DEC-158: the assignee list names the current assignee |
| 2c783ce | E2E FLW-PLN-09; e2e seed "Assign me" and a second Mechanic |
| 71d01cb | Web: AssignStep, ReleaseStep, Assign or Reassign on the step card, Release step on the step page |
| 45ca880, ab0f08f | Gate fixes: expectations for the System Admin's `assign`, the cancel unit fake; Prettier |
| bde30e0 | QA fix: Release step ends the time bar |
| ce32246 | Final review fix: the read-only line for a user who may assign |

## TDD (RED, then GREEN)

| Suite | RED | GREEN |
| --- | --- | --- |
| Shared `spks.test.ts`, `step-time.test.ts` | actions and schemas missing; DEC-158 `assignee` missing | 378 passed (package) |
| Unit `core/steps/step-policies.spec.ts` | the assign and release rows missing | 169 passed (API unit) |
| Integration `engine/step-time.test.ts` (claim on Pause and Resume, the claim trace) | no claim | passed |
| Integration `engine/step-assign.test.ts` (AC-ENG-006, the module capability, stale 409, A→B→A→B, concurrency pairs, release, DEC-158) | module missing | 20 passed |
| Integration `spk/spk-approver-cancel.test.ts` (the step people) | not notified | passed |
| Web `assign-step-dialog`, `release-step-dialog`, `spk-detail`, `step-page`, `steps-api` tests | modules and buttons missing (5 + 3 failed, 2 files missing) | 340 passed (web) |
| QA fix: `step-page.test.tsx` "Release step is a ghost button at the end of the time bar" | 1 failed | 17 passed |
| E2E `steps-flw-pln-09.spec.ts` | failed at the missing Reassign button (an earlier run); the last RED run timed out at sign-in on a cold server (ruling) | 4 passed |

## Gates (WORKFLOW_STANDARDS §4)

- **E2E:** FLW-PLN-09 4 passed, together with the regression specs spk-list, FLW-MEC-07, FLW-PLN-05, FLW-MEC-04 and FLW-APR-05: 13 passed (1.9 min).
- **Integration, full local run:** 468 passed, 9 failed and 1 skipped (S3).
  - 7 failures are on the known local-only list:
    - BR-10;
    - NFR-14;
    - the BullMQ and planner-approval-end queue tests: Redis is not reachable from Windows on 6379.
  - 2 failures were real, in `registry/engine-hooks.test.ts`: the System Admin now sees `assign` (DEC-156, DEC-157 [5]). Their expectations were updated and the file passes (7 of 7).
- **Drift and conventions:** `db/drift.test.ts` (D-12) and `db/conventions.test.ts` (§9.0) passed in that run.
- **API unit:** 169 passed, after the `approver-cancel.spec.ts` fake gained `stepPeople`. **Shared:** 378. **Web:** 341 (after the final review fix). **Mobile:** 7. **API client:** 2.
- **Typecheck and lint:** turbo typecheck and lint 9 of 9. After the QA fix, web typecheck and lint are clean.
- **dependency-cruiser:** no violations (557 modules).
- **Client:** `pnpm gen:client` regenerated and committed; `check:client` passes.
- **Spec coverage:** `pnpm check:coverage` prints Coverage OK.
- **Secrets:** `pnpm check:secrets` passes.
- **Format:** Prettier is clean on the branch's files. The untracked local files flagged by Prettier are not part of the branch.
- **Left to CI:** the queue tests with Redis, and the API coverage gates.

## QA against the artboards (ecc:browser-qa, bmi_trial, 1440 × 900)

The checks used the existing trial SPK SPK-QA-205; no data was added or changed. The Planner (Sari) checked SPKDetail and AssignStep, and the Mechanic (Joko), who holds step 1, checked the step page and ReleaseStep.

| Screen | What was compared | Result |
| --- | --- | --- |
| SPKDetail | Reassign on the held step, Assign on the open and the locked step; the other cards and tabs unchanged | Match |
| AssignStep | title "Reassign step 1 Dummy step", Assign to, Reason (needed to reassign), "The user is notified.", Cancel and Assign | Match. The list leaves out the current assignee. The artboard shows a user already picked; the dialog starts empty with Assign disabled until a pick (plan) |
| Step page | Release step | Drift: in its own row as a danger button, where the artboard ends the time bar with a ghost button. Fixed test first (bde30e0) and rechecked in the browser |
| ReleaseStep | title, the draft sentence, Reason, Cancel and Release step (danger); an empty reason shows "Write a reason to release the step." | Match |

## Final whole-branch review

A fresh reviewer (`ecc:code-reviewer` on the most capable model, read only) read the whole diff.
- **Verdict:** ready to merge. No critical and no important findings. All five Review Focus items were checked and are covered by real-transaction tests:
  - a reassign of a running step;
  - a stale dialog;
  - a release, then a resume by another executor;
  - a role without the module capability;
  - A→B→A→B.
- **Re-graded and fixed, test first:** the reviewer's Minor 1. A user who may assign (a Planner) lost the "Assigned to … Read only." line on a step held by someone else, because the workspace now lists `assign`. This is a visible TASK-204 regression, so it was re-graded to Important. The step-page test failed first, then passed; the web suite then passed 341 of 341.
- **Deferred minors:**
  - AssignStepDialog refetches the list after a 409 only because SpkDetail passes a new `api` object on each render. Its pick is not reset when the list changes; a pick who has since become the holder gets a clear 400.
  - Assign uses `Button` with `disabled` rather than BusyButton, and the card's Assign button has no user icon (the artboard has one).
  - The assign response's step leaves out the stamps of earlier attempts. There is no effect today, because the web reloads the detail.
- **Set aside by the reviewer, each as DEC-157 and DEC-158 state:**
  - who claims when the System Admin acts on behalf of someone;
  - A→B→A between reading the list and sending;
  - the unlocked `role_permissions` read;
  - the release recipients.

## Rulings made while building

- The `allowedActions` expectations of step-submit, step-time and step-verify gained `assign` and `release` (DEC-156).
- The shared contract test stayed red until Task 4 filled the service (branch only).
- The four core audit helpers return the audit id.
- AC-ENG-006 is asserted through Dedi's Pause (403), because his Start on a running step is a state conflict (409) first.
- A blank release reason is asserted by the validation issue's message.
- `StepTimeService.respond` became the public `respondIn`, so that release answers the step workspace.
- The notice bodies: the reason, or "plate · title" when there is none.
- The last E2E RED run timed out at sign-in on a cold server. The RED of record is the earlier run that failed at the missing Reassign button.
- `AssignStepDialog` takes an injected `api` and `onReload`; `ReleaseStepDialog` uses the `send`/`onClose` pattern.
- Release step was first placed in the action bar as a danger button. QA moved it to the end of the time bar as a ghost button (in the action bar when there is no time bar); danger stays only inside the dialog.
- On SpkDetail, the `steps` prop gains `assignees` and `assign` as optional.
- The dialog title reads Reassign from the list's assignee once the list has loaded.
- `engine-hooks` expected no `assign` for the System Admin. DEC-156 and DEC-157 [5] list it, so the expectations were updated.
- The queue tests are left to CI (Redis not reachable locally).

## Skills

- **Loaded as skills:**
  - superpowers:writing-plans;
  - superpowers:executing-plans;
  - superpowers:test-driven-development.
- **Not invoked one by one:** the ECC skills of the _Skill_ line. Their rules were followed through the project's own patterns (TASK-204, TASK-205). The workflow audit reports this.
