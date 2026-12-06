# TASK-207 Step composer in Create SPK

REQ-SPK-004, REQ-SPK-017, REQ-REG-001, REQ-REG-004; AC-SPK-003, AC-REG-001, AC-REG-002, AC-REG-004; DEC-65, DEC-85, DEC-149, DEC-159, DEC-160, DEC-161; FLW-PLN-01.

Branch `feat/phase2-task207-step-composer`. Design note `specs/design.md` §5.31. Plan `docs/superpowers/plans/2026-12-06-task207-step-composer.md`.

## Owner questions (WORKFLOW_STANDARDS §1 step 10)

DEC-159 (v2.71). The owner chose the recommendation each time:
- **Creation section:** built from the step's registry row: its free fields (text, number, yes/no, select) and its `required` flag.
- **Module lists:** the lists of the 4.3 module contract and the two module-named checks of REQ-REG-004 are built by the module tasks that own them. Until then AC-SPK-003 and AC-REG-002 are proven with a test module.
- **Save and Submit:** both send the fields and the whole step list in one transaction at the SPK's version, under an Idempotency-Key. The steps of a Draft or Rejected SPK are replaced.
- **Icon column:** `assignment_modules.icon` (migration 0018).
- **Step card:** the step card keeps the artboard's summary row; under it the card shows the executor roles, Verified by, Optional and the module's fields. The artboard was corrected (f1e4ad7).

DEC-160 (v2.72): the owner accepted every finding of the ADR-0002 review (below).

DEC-161 (v2.73) came at the PR gate. Instead of "Ya, buat PR" the owner asked that the step card drag from the moment a module is added and to reorder, with animated feedback while dragging:
- the whole summary row of a card drags, not only the handle;
- the drop zones show as soon as a palette row or a card starts to drag;
- the dragged card lifts and fades, the zone under the pointer opens and is highlighted, a landed step settles in;
- `prefers-reduced-motion` removes the motion and keeps the states.

The decision was committed (2db9b12) before its code (5adee1d).

## ADR-0002 review (critical tier, §8.4)

- **Design note:** reviewed by an independent agent in a separate session (read only). Verdict: approve with changes; 2 blocking, 9 should-fix and 9 nits, every one folded into §5.31 "Review changes" and DEC-160.
- **Main changes:**
  - Submit saves, checks and submits in one transaction under one key, so a refused check saves nothing;
  - the REQ-REG-004 step checks run again at approval (TX-02), refused with 409;
  - an inactive or unimplemented module is refused (409) only for a new step, an unknown module with 400;
  - replacing the steps is refused as a defect when a step carries data outside the composer;
  - Save draft accepts a step without an executor role, Submit refuses it;
  - `step_config` is `{ options, details }`;
  - keyboard focus and screen-reader announcements (S8);
  - the local trial holds the dummy module row until TASK-306.
- **Owner approval:** the owner approved the note ("Ya, setujui") and the plan ("Ya, setujui (Native)").

## Plan and execution

The plan was executed inline (superpowers:executing-plans), with a ledger line for each task.

| Commit | Change |
| --- | --- |
| 4055c20, dd69b4c, 23c8621, 1d4a3d9 | DEC-159, design note §5.31, DEC-160, plan |
| 496e27e | Shared: composer schemas, `stepValuesProblem`, `composerChecks`, `sameSteps` |
| c0a72d5 | Migration 0018 module icon, the dummy row in the trial, the module contract accepts every composer config |
| 7c83a68 | Step and module-use gateways (`SpkStepGateway`, `ModuleUseGateway`) |
| 3ec149f | Save, check and submit the step list in one transaction; generated client |
| 32bbe41 | The REQ-REG-004 step checks at approval (409) |
| f1e4ad7 | Artboard: step details under each card |
| 62c5621 | E2E FLW-PLN-01 step composer, RED |
| 1a17be4 | Web: StepComposer, StepCard, ModulePalette, ChecksPanel in Create SPK; Idempotency-Keys |
| 690e11d | Final review fixes |
| c6b3df9 | QA fix: role pills on the step row, a plain roles row |
| 2db9b12, 5adee1d | DEC-161: drag by the whole card, animated drag feedback |

## TDD (RED, then GREEN)

| Suite | RED | GREEN |
| --- | --- | --- |
| Shared `registry/composer.test.ts`, `schemas/spks.test.ts` | module and schemas missing | 406 passed (package) |
| Integration `db/assignment-modules-0018.test.ts`, trial seed, module contract | column and row missing | passed |
| Integration `spk/spk-gateway.test.ts` (replace, defect guard) | gateway missing | passed |
| Integration `spk/step-composer.test.ts` (AC-SPK-003, AC-REG-001/002/004, keys, version, new use, fields-only save keeps ids) | service refused the steps | 14 passed |
| Unit `core/spk/spk-service.spec.ts` | written after the service (ruling; the integration test was the RED) | 174 passed (API unit) |
| Integration `approvals/approvals.test.ts` TX-02 | approval passed a step with an empty required section | passed |
| Web `step-composer.test.tsx`, `create-spk.test.tsx` | composer missing; Submit enabled without a step | 79 passed (components/spk), 355 (web, before the review fixes) |
| E2E `create-spk.spec.ts` FLW-PLN-01 | failed at Save draft (no Idempotency-Key) | 2 passed |
| Final review fixes and QA fix | 6 and 1 tests failed first | passed |
| DEC-161 `step-composer.test.tsx` (whole row drags, `is-dragging`, `is-over`, `is-new`, palette drag shows the zones) | 3 failed | components/spk 82, web 361 |

## Gates (WORKFLOW_STANDARDS §4)

- **E2E:** create-spk, FLW-PLN-03, spk-list and FLW-APR-01: 8 passed. After the review fixes, and again after DEC-161, create-spk and FLW-PLN-03: 4 passed.
- **Integration, full local run (TZ=UTC):** 494 passed, 7 failed and 1 skipped. The 7 failures are the known local-only list:
  - BR-10;
  - NFR-14;
  - the BullMQ and planner-approval-end queue tests (Redis is not reachable from Windows on 6379).
- **Drift and conventions:** `db/drift.test.ts` and `db/conventions.test.ts` passed in that run.
- **API unit:** 174. **Shared:** 406. **Web:** 355, then the SPK components 79 after the fixes.
- **Build, typecheck and lint:** turbo build, typecheck and lint pass; web typecheck and lint pass again after the fixes.
- **dependency-cruiser:** no violations (568 modules).
- **Client:** `pnpm gen:client` regenerated and committed; `check:client` passes.
- **Spec coverage:** `pnpm check:coverage` prints Coverage OK.
- **Secrets:** `pnpm check:secrets` passes.
- **Format:** Prettier flagged two branch test files, formatted in 690e11d. The untracked local files it flags are not part of the branch.
- **Left to CI:** the queue tests with Redis, and the coverage gates.

## QA against the artboard (ecc:browser-qa, bmi_trial, 1440 × 900)

`pnpm trial` without reset migrated bmi_trial to 0018 and kept its data. The Planner (Sari) opened Create SPK and added two Dummy steps without saving; no data was added.

| Screen | What was compared | Result |
| --- | --- | --- |
| CreateSPK | Form and Steps on the left, Modules and Checks on the right; no Start from preset (TASK-208) | Match |
| CreateSPK step cards | Handle, number, icon, name, Move up, Move down, Remove; details card with Executor roles, Verified by, Optional | Drift: no role pill on the summary row, and the roles fieldset showed the browser box. Fixed test first (c6b3df9) and rechecked |
| Checks | Vehicle, at least one step, executor role, details; unticking the only role shows "Step 1 has no executor role." in red and Submit stays off | Match |
| Regression | The header fields, Save draft, Submit, Cancel SPK and the rejected flow | Covered by the E2E specs above |
| DEC-161 drag | A drag of step 1 dispatched from the page (inspection only): the card faded and lifted, three zones showed, the zone after step 2 opened (22 px) and tinted; the drop moved the step, it settled in and the zones closed; "Dummy step moved to step 2 of 2." | Match |

The icon buttons use the kit's round `.icon-btn` (ruling).

## Final whole-branch review

A fresh reviewer (general-purpose agent on the most capable model, read only) read 47bdf0d..1a17be4.
- **Verdict:** with fixes. No critical findings. All five Review Focus items hold.
- **Fixed, test first (690e11d):**
  - I-1: Submit on a never-saved SPK left the page before the submit was answered, so a refusal was lost. The page now stays until the answer and then follows the SPK.
  - I-2: the S8 rules: executor roles as a fieldset of checkboxes, "moved to step n of m", "Step n removed", focus to the palette after the last Remove, drop zones `aria-hidden`.
  - M-1, re-graded to Important: a cancelled drag left the drop zones on screen.
- **Deferred minors:**
  - a required yes/no field is satisfied only by "yes" (no module has one yet);
  - a saved value for a field that a later module migration removes blocks every save of that draft;
  - the number field accepts "1e3" and "0x10", and reads "1.000" as 1;
  - a stored verifier other than Planner or System Admin cannot be saved back (fixtures only).
- **Set aside by the reviewer, ruled in the ledger:** Checks not live-announced; "12.5" shown after a reload; approval accepts steps of a module deactivated after submit (DEC-151); Reject as the Approver's way out of a 409.

## Rulings made while building

- The trial seed writes the dummy row as SQL; the e2e seed is unchanged (icon defaults to NULL).
- `SavedStep` keeps `verifierRole: Role`; the list and detail use `SpkHeaderSchema`.
- An unknown module answers 400 from `SpkInvalidError`.
- Blank values are dropped and roles kept in the module's order.
- The web typecheck stayed red from Task 4 until Task 7 (branch only).
- The composer web test was written before the components but not run before them; the E2E RED covers the journey.
- Icon buttons use `.icon-btn`; the Checks list uses `.check-list` (`.checks` is taken).
- Submit on a saved SPK sends fields, steps and version in one request; each request keeps its Idempotency-Key until it succeeds or the body changes.
- Checks show only while the SPK is editable.
- `CancelSpkDialog` takes `SpkHeader`.
- The FLW-PLN-01 E2E found the row by plate and current step, after waiting for Pending approval on the page (the list row shows no title).

## Skills

- **Loaded as skills:**
  - superpowers:writing-plans;
  - superpowers:executing-plans;
  - superpowers:test-driven-development.
- **Not invoked one by one:** the ECC skills of the _Skill_ line. Their rules were followed through the project's own patterns (TASK-204 to TASK-206). The workflow audit reports this.
