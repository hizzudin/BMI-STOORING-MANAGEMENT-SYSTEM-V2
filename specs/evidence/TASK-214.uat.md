# TASK-214 Step 2 UAT and sign-off

Step 2 (R1 step 2: assignment engine, module registry, step composer and SPK presets, SPK
document with approval block) UAT on the local trial database `bmi_trial`. No production code,
seed, migration, permission or route change. DEC-77. Depends TASK-213 (`b916cd3`, merged in
`a93e078`). Branch `feat/phase2-task214-uat-signoff`, base `main@a93e078`.

## Owner sign-off

| Item | Value |
| --- | --- |
| Sign-off phrase | **"Ya, setujui UAT Step 2"** |
| Date | 2026-12-11 |
| Given by | Product owner (relayed by the lead agent) |
| Scope | UAT Step 2 on the **local** trial (`bmi_trial`), with the checklist and screenshots below |
| Corrections | None reported; the owner approved as delivered |

**Staging caveat.** DEC-77 asks for the UAT and sign-off on **staging**. Staging does not exist
yet: TASK-128 waits for Q-03 (cloud accounts and domains), and TASK-129 (Step 1 staging UAT) is
still open. This sign-off is therefore a **local trial sign-off only**; it does **not** replace the
staging UAT, which stays due after Q-03/TASK-128.

## Environment

- Web `http://localhost:3100` (production build), API `http://localhost:3001` on `bmi_trial`,
  `PDF_RENDER_INLINE=1` (the local trial has no Redis).
- Ten trial accounts signed in OK (System Admin, Planner, Supervisor, GM, Access Manager,
  Mechanic, Warehouse Manager, Field Coordinator, Driver, Accounting). Passwords were only ever
  read from `.data/trial-accounts.md`; none is printed here.
- `bmi_trial` rebuilt with `pnpm trial:reset` (all migrations incl. 0021 and the seed).
- Seed data: 11 SPKs (one per SM-SPK status, `SPK-2612080001` … `SPK-2612100011`), 4 vehicles,
  4 PM packages (3 active, 1 inactive), 4 modules (Stock, Part Purchase, Mechanic Action, Dummy)
  and 1 Completed SPK with its frozen `spk_documents` row.
- **Prepared demo SPK `SPK-2612110012` "UAT Step 2 demo — Dummy steps"** (In progress; step 1
  Verified, step 2 Open, step 3 Locked). It was made through the real flows (Planner create and
  submit, Supervisor approve, Mechanic start/Pause/Submit, Planner Verify/Return, Mechanic
  resubmit, Planner Verify) on the trial database by an untracked helper; it is local data, not a
  seed change. The owner can continue it or make a new SPK.
- The servers were stopped after the sign-off; ports 3001 and 3100 are free and no UAT process is
  left running.

## Gate results (WORKFLOW_STANDARDS §4)

| Gate | Result |
| --- | --- |
| `pnpm build` | **PASS** — turbo 5/5, 3 m 32.8 s |
| `pnpm typecheck` | **PASS** — 9/9, 24.8 s |
| `pnpm lint` | **PASS** — 9/9, 1 m 27.8 s |
| `pnpm format:check` | **Local FAIL on 5 untracked local files only** (`.impeccable/config.json`, `.impeccable/hook.cache.json`, `check_brackets.js`, `check_brackets2.js`, `check_lines.js`). **CI-equivalent PASS**: all 660 tracked, non-ignored files are Prettier-clean. These local files are never staged |
| `pnpm check:layers` | **PASS** — no violations (677 modules, 2,355 dependencies) |
| `pnpm check:client` | **PASS** — client regenerated, no diff |
| `pnpm check:secrets` | **PASS** |
| `node specs/tools/check-coverage.mjs --tests` | **Coverage OK** — 223 test files scanned, 67 finished tasks; 262 REQ, 146 AC, 95 tables |
| `pnpm test` | shared **464**, API **247**, web **455** (415 in the full run + the 40 tests of three files rerun alone after the known fork-start timeout), mobile **7**, api-client **2**; chassis-map **129/129** alone. The parallel turbo run hit the known local Vitest fork-start timeout on the untouched chassis-map and aborted the web task; every suite passes separately |
| Full `TZ=UTC pnpm --filter @bmi/api test:int` | **626 passed, 10 failed, 1 skipped (637)**; 69 files, 64 passed, 5 failed — all failures are the known local-only list below and are **not** counted as passed |
| Full E2E (`TZ=UTC` + UTC DB session, `E2E_SERVER_START_MS=300000`) | **56/56 passed, 10.2 min**; the §6.9 golden path passed in 28.3 s |

## Known local-only failures (not counted as passed; CI is authoritative)

| Test | Cause |
| --- | --- |
| **BR-10** `test/integration/db/identity-schema.test.ts` (1) | local schema identity behaviour (`23001` vs `23503`) |
| **NFR-14** `test/integration/harness/real-transactions.test.ts` (1) | the local DB session is not UTC |
| **8 Redis queue tests** — `queue/bullmq-queue` 2, `queue/planner-approval-end-queue` 3, `queue/spk-document-queue` 3 | Redis 6379 is unreachable from Windows locally |
| **S3 contract** `test/integration/storage/storage-contract.test.ts` (1 skipped) | runs against MinIO in CI only |
| `pnpm test` chassis-map fork-start | known HDD Vitest fork-start flake; 129/129 pass alone |
| `pnpm format:check` | the five untracked local files above; tracked files are clean |

## UAT checklist (delivered to the owner)

Full owner-facing copy: `.data/task214-uat/UAT-CHECKLIST.md` (untracked). Groups A–N:

- **A. Sign-in and orientation** — Planner sign-in; SPK list tabs/counts/columns/search; All tab
  shows the seed SPKs. Ref `DashboardPlanner`, `SPKList`, TASK-125.
- **B. Create, draft, submit, creation approval** — Create SPK; add three Dummy steps (palette,
  role pills, Move up/down, drag with the moved notice); empty executor role shows
  "Step 1 has no executor role." and Submit stays off; Save draft ("Saved."); Submit for approval
  (Pending approval); Supervisor Approvals → Creation → Open review → Approve; Active with step 1
  Open and steps 2–3 Locked, creation cap. Ref `CreateSPK`, `ApprovalReview`, `SPKDetail`,
  FLW-PLN-01, AC-SPK-002/003.
- **C. Rejected, resubmit, cancel** — Rejected SPK screen with reason; Cancel SPK asks a reason and
  lands on Cancelled; approver cancel with reason. Ref `SPKRejected`, `CancelSPK`, FLW-PLN-03,
  DEC-101/140.
- **D. Steps: Locked/Open/Returned, time, release** — Step cards with WIB phase times, module icon
  and the `.mine` red outline; View step on Locked → StepLocked; Mechanic Start work / I started
  earlier / In progress / Pause dialog ("Why are you pausing?") / Submit opens the next step;
  System Admin Correct time. Ref `StepLocked`, `PauseStep`, `StepPaused`, `StartEarlier`,
  `CorrectStepTime`, FLW-MEC-07, AC-ENG-007..010.
- **E. Verify and Return** — StepVerify with submitter and times, files per slot, note; Return
  needs a note and leaves the Returned note and pill; empty note refused; SPKDetailVerify when all
  steps are Verified. Ref `StepVerify`, `StepReturned`, `SPKDetailVerify`, FLW-PLN-05, FLW-MEC-04,
  T12.
- **F. Assign, reassign, claim, release** — Assign dialog with "The user is notified."; Reassign
  needs a reason; Release with a reason; the first action claims. Ref `AssignStep`, `ReleaseStep`,
  FLW-PLN-09, AC-ENG-006.
- **G. Step composer and presets** — Save as preset (v1), Start from preset with the replace
  warning, Settings → SPK presets (Rename/Deactivate/Edit steps), DocumentTypes SPK preset field.
  Ref `SavePreset`, `StartFromPreset`, `SettingsSPKPresets`, `RenamePreset`, `DocumentTypes`,
  AC-ENG-003/AC-REG-005.
- **H. PM packages and registry** — Settings → PM packages list/panel/tasks, New package (a Towed
  class uses days only), Settings → Modules (three statuses, drag order, Deactivate/Activate with
  a reason). Ref `SettingsPMPackages`, `PMPackageForm`, `SettingsModules`, REQ-REG-007/008.
- **I. Completion request and approval** — Request completion approval, Supervisor Completion
  inbox and CompletionReview (steps, parts/services, evidence, cost, decision, rules, history),
  Approve → Completed with cap, Reject → Pending verification with reason and a new request.
  Ref `CompletionReview`, `Approvals`, FLW-PLN-07/FLW-APR-03, T13/T14, DEC-166/167.
- **J. Step banner and step cards** — StepBanner on every step screen (SPK number, plate,
  "Step n of N", module, status pill, module icon, executor hint), Returned/Paused notes above
  the banner, one WIB phase line per card, `.mine` pulse. Ref DEC-169/170, REQ-ENG-008/REQ-SPK-011.
- **K. SPK document** — Fixed A4 sheet, real BMI logo (grayscale), FINAL — COMPLETED ON bar,
  creation/executor/verified/completion caps with name, role, NIP and time, cost table, execution
  time with total working and lead time separate, placement, 8-hex checksum footer, Print,
  Download PDF; NIP field on Users/New account; the NOT FINAL variant. Ref `SPKDocument`,
  `UsersRoles`, `AMAccountForm`, REQ-SPKD-001..008, REQ-IAM-002, AC-IAM-004.
- **L. Master journey §6.9** — Planner creates three Dummy steps and submits → Supervisor approves
  the creation → Mechanic starts/submits the three steps → Planner verifies each and requests
  completion → Supervisor approves → Completed and the final document. Ref `docs/prd/flows.md`
  §6.9, DEC-144, TASK-213.
- **M. Other Step 2 screens** — Approvals History, PhotoViewer (read-only, one slot per file),
  Users and roles + New account NIP, Roles and permissions matrix, Document types.
- **N. Out of scope and known local-only** — recorded in the sections above.

## QA and screenshots

33 screenshots at **1440×900** in `.data/task214-uat/` (untracked):

- Orientation and list: `10-planner-home`, `11-spk-list`
- Create and approval: `15-create-spk-composer`, `60-demo-pending-approval`,
  `61-demo-creation-review-approved`
- Detail, steps, assign: `12-spk-detail-active`, `12b-spk-detail-dummy`, `13-assign-step-dialog`,
  `14-step-locked`, `16-step-open`, `16c-step-readonly-stock`, `17-start-earlier-dialog`,
  `62-step-in-progress`, `63-pause-step-dialog`, `64-step-returned`
- Verify and completion: `18-step-verify`, `19-spk-detail-verify`, `30-approvals-inbox`,
  `31-completion-review`, `65-demo-ready-for-owner`
- Rejected and cancel: `20-spk-rejected`, `21-cancel-spk-dialog`
- Settings and registry: `22-settings-home`, `23-settings-modules`, `24-spk-presets`,
  `25-pm-packages`, `26-pm-package-form`, `43-settings-modules-sa`, `42-document-types`
- Access: `40-users-accounts-nip`, `41-account-form-nip`, `42-users-roles`
- Document: `50-spk-document-completed`

The screens were compared with their artboards on the running trial: `CreateSPK`, `SPKList`,
`SPKDetail`, `SPKDetailVerify`, `SPKRejected`, `StepLocked`, `StepReturned`, `StepVerify`,
`StepPaused`, `PauseStep`, `StartEarlier`, `AssignStep`, `Approvals`, `CompletionReview`,
`Settings`, `SettingsModules`, `SettingsSPKPresets`, `SettingsPMPackages`, `PMPackageForm`,
`DocumentTypes`, `UsersRoles`, `AMAccountForm`, `SPKDocument`. Every earlier TASK-201..213 task
already recorded its own QA against these artboards; TASK-214 re-checked the combined result.

Local data differences are data, not drift: the trial's own vehicles, plates, packages and times;
the seed's Stock/Mechanic Action steps are read-only because those modules are built in
TASK-306/402 (`16c-step-readonly-stock` shows it), and only the Dummy module is executable.

## Out of scope / not built in Step 2

- **Staging UAT** — due after Q-03/TASK-128; not replaced by this local sign-off.
- **PM alert and schedule** (REQ-PM, REQ-SCH) — TASK-607+, TASK-612/613. The Planner dashboard is
  empty until the Step 6 dashboard tasks.
- **Real Stock, Part Purchase, Mechanic Action and Placement modules** — TASK-306/309/402/508.
  Only the Dummy module (DEC-144) is executable in Step 2.
- **Review/ADR-0002** — not required for TASK-214: no architecture, code, §3 or §9 change.
- **Completion effects and derived vehicle status** — TASK-513/604/702, out of scope here.
- **Known local-only failures** — listed above; CI is the authority.

## Defect carried forward (proposed separate task)

TASK-213 found a pre-existing, local-only audit-log timezone defect; TASK-214 does not fix it (as
instructed). Root cause: `audit_logs.at`/`export_logs.at` are `timestamp without time zone`; the
app writes `now()` in the DB session timezone, while the audit range compares a WIB midnight
instant as `timestamp`. Records after 17:00 WIB fall outside the range under a non-UTC session;
the e2e seed writes `now() AT TIME ZONE 'UTC'` instead. The `audit-log-flw-sa-06` E2E also lacks an
`afterAll`/`finally` that restores **Live**, so a failure there cascades into 28 sign-in refusals.
CI (UTC) does not reproduce. Proposed separate task: make the column/range timezone-safe
(`timestamptz` or a UTC wall comparison), align the e2e seed writes with the app session, and
restore Live in `finally`.

## Workflow audit (WORKFLOW_STANDARDS §1)

- Session start, task claim, reading order and the gate followed. One worktree/branch
  (`D:/project/bmi-task214`, `feat/phase2-task214-uat-signoff`) from `main`.
- **Not applicable, by the task's nature:** owner questions and a new DEC (no open product rule;
  no PRD/§9/§3 change), a design note (§5.x), the ADR-0002 review (no architecture or critical-tier
  design change), a plan document (no code), TDD RED/GREEN (no product change) and the final
  whole-branch code review (no code diff). The UAT does not add a migration, seed, route,
  permission or production file.
- No PR yet, as instructed; the merge gate waits for "Ya, merge setelah hijau".

## Skills

The `_Skill_` line names the ECC deployment/QA skills. They were followed through the repository's
own gate, the Playwright-driven UAT and evidence-before-assertions discipline; no skill was invoked
by name.
