# TASK-209 PM packages per vehicle class

REQ-REG-007; REQ-REG-005 through DEC-162/165; DEC-70, DEC-86, DEC-162, DEC-164, DEC-165; BR-10, NFR-01, NFR-03; FLW-PLN-08.

Branch `feat/phase2-task209-pm-packages`. Design note `specs/design.md` §5.33. Plan `docs/superpowers/plans/2026-12-06-task209-pm-packages.md`. Artboards `Design Artifact/settings/SettingsPMPackages.html` (corrected) and `PMPackageForm.html` (drawn).

## Owner questions (WORKFLOW_STANDARDS §1 step 10)

DEC-164 (v2.76). The owner chose every recommended option:

- **Screen:** master–detail `SettingsPMPackages` (search, class filter, status column, detail panel) plus the `PMPackageForm` dialog for New package and Edit package; both artboards corrected or drawn first.
- **Suggested parts:** stay with the part item types of TASK-510 (`part_item_types.pm_package_id`); TASK-209 adds no table for them.
- **Preset:** optional; `pm_packages.preset_id` becomes nullable, so a package may have None and Alert rules refuses Save for a drafting package without one (REQ-PM-010, TASK-607/608).
- **Tasks:** ordered by drag or Move up / Move down, saved whole; 1 to 50, 1 to 200 characters each.
- **Deactivate / Activate:** no delete (BR-10); Deactivate with the C-32 confirmation and no reason; Activate returns the package.
- **Intervals:** a Towed class takes days only, every other class needs both; an interval change affects future calculations only and never rewrites `vehicle_pm_schedule`.
- **Fields and list:** the code is freer (1 to 20 letters, digits, spaces, hyphens or underscores; unique per class regardless of case; editable); a flat table sorted by class with a class filter; the status pill is shown.
- **Audit and seed:** one audit record per create, update, deactivate and activate with the fields and tasks before and after; the REQ-PM-002 seed stays with TASK-607; only local trial and e2e data here.

DEC-165 (v2.77): the owner accepted every finding of the ADR-0002 review (below). In that round the owner chose: an absent `presetId` on PATCH keeps the stored value and null clears it; the state policy is checked before the version; the Package cell keeps name and code under it, as the artboard and the Modules precedent win over the one-fact rule.

The owner approved the two artboards ("Ya, setujui") and the plan as **Native** ("Ya, setujui (Native)").

## ADR-0002 review (critical tier, §8.4)

- **Design note:** reviewed by an independent agent in a separate context (read only; a DSH subagent, `task209-note-review`). Verdict: **approve with changes**, with **4 blocking, 13 should-fix, 7 nits**, all folded into §5.33 and DEC-165. The review is not a separate Claude session because the harness has no session-start tool; the agent read the committed note (`6981646`) and the repository.
- **Blocking findings:**
  - B1: the update must hold the picked preset `FOR SHARE` first, even in the stored family, then lock the package row and re-read under the lock; a same-family pick never clears the preset and a concurrent preset save is not overwritten.
  - B2: a `23505` on `uq_pm_packages_code` must map to `PmPackageCodeTakenError` (409), not a raw database error.
  - B3: every `NOT NULL` of §9.5 must be kept (the note omitted five).
  - B4: the form must keep a named inactive preset, selected and labelled "(inactive)".
- The should-fix and nit findings (S1 to S13, N1 to N7) are in DEC-165 and the "Review changes" subsection of §5.33.

## Plan and execution

| Commit | Change |
| --- | --- |
| b2ab186 | DEC-164, spec and artboards, tasks.source |
| 6981646 | Design note §5.33 (before code) |
| d837a4b | DEC-165, the note after the ADR-0002 review, the plan |
| f5d4ff6 | Shared: PM package schemas, interval rule, `usedBy` kind |
| 7b4d8ae | Migration 0020, Drizzle tables, PM package gateway, class lookup, preset references |
| aa9fddb | `PmPackageService`, policies, audit area |
| 8b5972f | Routes, app wiring, generated client, integration tests |
| 0666455 | E2E FLW-PLN-08, RED |
| d87645f | Web: PM packages page, dialog, Settings card, web tests |
| 5120e96 | Checkpoint: format, trial seed, typecheck fix |
| 8b56172 | Final review fixes: focus containment, field errors, stale reload, audit assertions, E2E preset deactivation |
| 127c607 | QA: panel facts 2×2 and frost task rows |

## TDD (RED, then GREEN)

| Suite | RED | GREEN |
| --- | --- | --- |
| Shared PM package schemas and interval rule | the test file imported a missing module; 1 file failed, no tests | 12 passed; the whole shared package 430 passed |
| Migration 0020 and gateway | the first migration run failed on the index-definition text (the migration was applied; the assertion was too strict), and the gateway test followed | migration 5, gateway 5 |
| Integration `registry/pm-packages.test.ts` | the routes existed by then; the first run failed on the Zod `Validation failed` envelope (the test read `message` instead of `issues[0].message`) | 7 passed: create/list/edit/deactivate/activate, Towed/Powered, code race, preset newest/inactive, both-order preset race, audit name, schedule untouched |
| API unit service and policies | the service and policies were implemented with their tests; the first run failed on the missing shared build | 15 passed (12 service, 3 policies); the whole API 203 passed |
| Web `pm-packages.test.tsx` | the component was written first; the first run failed on Chai matchers the web setup does not install and a class-filter fixture | 16 passed (table, panel, dialog, Towed, inactive preset, code/preset 409, key reuse, modal focus trap, task focus/drag, C-13, empty) |
| E2E `pm-packages.spec.ts` FLW-PLN-08 | **404 on `/settings/pm-packages`** before the page; after the page, a task-order text assertion was fixed to `toContainText` | 1 passed (create, edit, filter, preset Used by, preset deactivation kept, Deactivate/Activate, Towed) |
| Regression E2E | — | `spk-presets.spec.ts` 1 passed; `settings-modules.spec.ts` 2 passed |

**Honest note:** only the shared layer and the E2E had a true missing-implementation RED. The migration, gateway, integration and web tests were written after their code in part; their first failures were assertion or fixture issues, not a missing implementation, and the review/QA fixes were implemented before the tests that prove them were added. This is recorded in the workflow audit.

## Gates (WORKFLOW_STANDARDS §4)

- **Build, typecheck, lint:** `pnpm build`, `pnpm typecheck` and `pnpm lint` pass (9 turbo tasks each).
- **Format:** Prettier passes on every task file. The repository-wide `pnpm format:check` fails only on the untracked local `check_brackets.js`, `check_brackets2.js` and `check_lines.js`, which are never staged.
- **Unit:** API 203, shared 430, web **408**, mobile 7, api-client 2. Chassis-map passes **129/129** alone; the parallel `pnpm test` runs hit a Vitest worker-start timeout on this HDD twice (the 7 other packages passed each time), a local-only flake. The task's own web suite is 16 of the 408, the API unit 15 of the 203.
- **Integration, full local run (TZ=UTC):** **538 passed, 7 failed**, all the known local-only ones:
  - BR-10 `identity-schema`;
  - NFR-14 `real-transactions` (the database session is Asia/Bangkok, not UTC);
  - the five BullMQ/planner-approval queue tests (Redis is unreachable from Windows on 6379).
  The task's own suites all pass: pm-packages 7, pm-package-gateway 5, pm-packages-0020 5, spk-presets 22.
- **E2E:** `pm-packages.spec.ts` (FLW-PLN-08) 1, `spk-presets.spec.ts` 1 and `settings-modules.spec.ts` 2 pass.
- **Other checks:** `pnpm check:layers` — no violations (612 modules); `pnpm check:client` passes; `pnpm check:secrets` passes; `node specs/tools/check-coverage.mjs --tests` — **Coverage OK** (196 test files, 62 finished tasks).
- **Left to CI:** the queue tests with Redis, the coverage gates, and the S3 storage contract test (skipped locally).

## QA against the artboard (ecc:browser-qa, bmi_trial, 1440 × 900)

`bmi_trial` was rebuilt with migration 0020 and the four hand-typed trial packages (`TRL-PM1`, `TRL-PM2`, `TRL-TOW`, `TRL-OLD` inactive) for `Trial_Head` and `Trial_Tail`. The Planner signed in from `.data/trial-accounts.md` (never pasted). Screenshots are in `.data/qa/` (untracked).

| Screen | What was compared | Result |
| --- | --- | --- |
| Settings home | The PM packages card, its icon and its `registry.manage` visibility | Match |
| SettingsPMPackages, list and active panel | Header (Back to Settings, New package), search, class filter, columns Package (name + code), Class, Interval, SPK preset, Status; panel name/code/status, the 2×2 facts, the preset hint, the tasks, Deactivate/Edit package | Match after the QA fix (facts 2×2, frost task rows; 127c607) |
| SettingsPMPackages, inactive | The Inactive pill and the C-32 note, the Activate and Edit package buttons | Match |
| SettingsPMPackages, empty | The empty table sentence (unit test; no empty database screenshot) | Covered by `pm-packages.test.tsx` |
| PMPackageForm, Powered | Labels and order (Package code, Vehicle class, Name, Interval in km, Interval in days, SPK preset, Tasks), the code/preset hints, Add task, Cancel, Save package | Match; the class is preselected only when the class filter has a class (All classes shows "Choose a class"), as DEC-165 S12 |
| PMPackageForm, Towed | No Interval in km field, "A Towed class uses days only.", days still required | Match |
| SettingsSPKPresets Used by | The trial has no preset (the owner makes them), so the PM package kind was not on screen; the E2E creates a preset and reads "PM package <name>" in the panel | Covered by the E2E |

The artboards jump from `h1` to `h3`; the built pages use `h1` then `h2`, as §7.7 asks. Data differences (the trial's own packages and no presets) are data, not drift.

## Final whole-branch review

A fresh, read-only reviewer (`task209-final-review`) read the whole branch diff against the plan's Review Focus and the design note. Verdict: **approve with fixes**.

- **CRITICAL 1 (the committed tree was not the tested tree):** fixed by committing the working tree (`5120e96`, `8b56172`, `127c607`) and re-running typecheck, lint, format, the PM suites and the E2E.
- **IMPORTANT, all fixed:**
  - focus containment in the dialog (Tab/Shift+Tab, `aria-modal`; test);
  - Move keeps focus on its button, Remove on the next Remove, Add on the new input (test);
  - every validation message sits under its field with `aria-invalid`/`aria-describedby` and takes the focus (tests);
  - a stale 409 reloads the record and resets the dialog, so the retry succeeds (test);
  - the web tests for the modal, key reuse, preset 409, validation focus, Move down, drag and keyboard selection;
  - the integration assertions for `movedPmPackages`, one row after the code race, the audit record name and the untouched `vehicle_pm_schedule`;
  - the E2E preset deactivation and the spec-created preset (retry-safe);
  - the trial seed committed (`5120e96`).
- **MINOR fixed:** the preset is resolved before the interval/code checks (#10); the interval sentences are the approved ones (#11); "10.000" parses as ten thousand (#12); focus returns to New/Edit after a save (#13); the dead export is removed (#14); the policy test titles start with their ID (#15); the grip icon and the described-by hints (#16).
- **Deferred:**
  - #17: the both-order preset race is timing-based; it passes and the invariant is asserted, but a forced barrier is left to a later hardening.
  - #18: `aria-selected` on a plain table row follows the SpkPresets and Modules precedent; changing the table to a grid is a design-system decision for a later task.

## Rulings made while building

- The code is editable after saving (DEC-164), with the case-insensitive uniqueness check; the class is fixed once saved.
- The task list is replaced whole on save; the audit record keeps the descriptions before and after.
- "A package has at most 50 tasks." is the sentence for the 50-task limit (the design lists 1 to 50 without a sentence).
- The dialog's km field carries the artboard hint "Empty for a Towed class: it takes days only." next to the required interval.
- The panel facts use two columns, as the artboard; the task rows use the frost background of the artboard (127c607).
- The E2E creates its own preset in each attempt, so a retry never depends on a preset an earlier attempt deactivated.
- The audit integration test passes an explicit `from`/`to` window, because the local database session (Asia/Bangkok) shifts the record past the fake clock's default window; CI runs UTC.
- Correction after the owner's question: `vehicle_pm_schedule` is written only by TASK-607 (the PM alerts and draft task); TASK-609 is inspections and Report Breakdowns. DEC-164 and §5.33 named TASK-609 too, and were corrected.

## Skills

- **Loaded as skills:** none one by one. The session's DSH catalog contains bare-name equivalents (`nestjs-patterns`, `nextjs-developer`, `react-patterns`, `tdd-workflow`, `e2e-testing`, `browser-qa`, `frontend-a11y`, …); the work followed the repository's own patterns (TASK-203 to TASK-208) and the handoff. The ECC names on the task's _Skill_ line are a Claude Code pack; `.dsh/skills/ecc` is the project's name map and was not invoked through the `skill` tool.
- **Not available as such:** `ecc:search-first`, `ecc:coding-standards`, `ecc:git-workflow`, `ecc:verification-loop`, `ecc:architecture-decision-records` as Claude Code skills; their rules are in `CLAUDE.md`, `WORKFLOW_STANDARDS.md` and `AGENT_GUIDE.md` and were followed.

## Workflow audit

- **Followed:** owner questions in one Indonesian message before any code (DEC-164); spec and artboards committed before code (`b2ab186`); ADR-0002 note review before the owner's note approval (DEC-165); plan approval before code; gates and checks; QA against the artboards; this evidence; the task list, CONTEXT and AGENT_LOG updates; stage by name; no force-push, reset, skipped hooks, secrets or untracked local files.
- **Done differently:**
  - The ADR-0002 review and the final review ran as DSH subagents with fresh context, not as separate Claude sessions (the harness has no session-start tool for an agent). Both were read-only.
  - TDD was true RED for the shared layer and the E2E (the 404); the other suites were test-after in part and their first failures were assertion/fixture issues, as the TDD section says.
  - The full `pnpm test` hit the chassis-map worker-start timeout under parallel load twice; the package passes 129/129 alone.
  - The repository-wide `pnpm format:check` fails on the untracked local `check_*.js` files, which are never staged; every task file passes Prettier.
  - The session's approval policy was changed to full access; no sandbox escalation was requested.
  - Background jobs (the trial API, the web build, the artboard server and the full integration run) were started and stopped with their purpose stated; the QA servers were stopped.
- **Not skipped:** the owner gates (questions, note, plan) and the merge/PR gates remain with the owner.
