# TASK-214 Step 2 UAT and sign-off

Step 2 (R1 step 2: assignment engine, module registry, step composer and SPK presets, SPK
document with approval block) UAT on the local trial database `bmi_trial`. No production code,
seed, migration, permission or route change. DEC-77. Depends TASK-213 (`b916cd3`, merged in
`a93e078`) and, after the layout rejection, TASK-216 (`e10f94f`, merged in `41742b5`). Branch
`feat/phase2-task214-uat-signoff`; this addendum is docs-only on top of `main@41742b5`.

## Owner sign-off (final: SPK document v2)

| Item | Value |
| --- | --- |
| Sign-off phrase | **"Ya, setujui UAT Step 2 (dokumen v2)"** |
| Date | 2026-12-12 |
| Given by | Product owner (relayed by the lead agent) |
| Scope | Step 2 UAT on the **local** trial (`bmi_trial`) with the SPK document **v2** (TASK-216), the checklist and the screenshots below |
| Corrections | None on the v2 document; the earlier layout findings are fixed by TASK-216 |

The **first sign-off (2026-12-11, "Ya, setujui UAT Step 2") was followed by the owner rejecting
the SPK document layout.** The earlier statement "no corrections" in this evidence was therefore
wrong for the final product: it reflected only the first pass. The rejection led to TASK-216, the
revision below, a fresh v2 QA/live pass and this second sign-off, which supersedes the first for
the Step 2 acceptance. The first sign-off remains recorded as history.

**Staging caveat.** DEC-77 asks for UAT and sign-off on **staging**. Staging does not exist yet:
TASK-128 waits for Q-03 (cloud accounts and domains), and TASK-129 (Step 1 staging UAT) is still
open. Both sign-offs are therefore **local trial sign-offs only**; they do **not** replace the
staging UAT, which stays due after Q-03/TASK-128 (now for the v2 document).

## Post-UAT layout rejection and the v2 revision (TASK-216)

- During/after the first Step 2 UAT the owner **rejected the first SPK document layout** and
  approved a revised artboard ("Ya, setujui artboard"). TASK-216 implemented it:
  - the step assignment is the record: work, spare parts without prices, results, notes,
    attachments and times, with **two system caps per step** (executor and verifier);
  - **two separate waiting times** per step and, for a no-work-time step, `Started —` with
    `firstActionAt` and both waits;
  - the **execution-time table is removed** for one total line (REQ-SPKD-008);
  - the **cost table is the only place for money**, hides empty rows/columns, prints the stooring
    area and a `Total only` row;
  - **placement** prints only inside a Part Replacement step with a snapshot;
  - the **creation and completion caps sit side by side** in one `APPROVAL` block at the bottom,
    with the exact empty-cap states, including a requested-but-not-approved completion;
  - instructional text removed; new completions freeze **template version 2**, stored v1
    snapshots stay readable with their stable checksum (versioned schema/parser/renderer);
  - no migration, no §3/§9, permission or route change.
- Decisions: **DEC-173** (PRD v2.85), **DEC-174** (v2.86, ADR-0002 review accepted) and
  **DEC-175** (v2.87, final whole-branch review fixes: pause lines, `(entered)`, PDF page numbers,
  stooring `—`, the pending completion state, the exactly-four-page maximal golden, and minors).
- Merged to `main` as **PR #34**, squash **`e10f94f`** (2026-12-11), CI green (run 48757291259,
  899 passed/1 skipped; E2E 56/56); the bookkeeping commit is **`41742b5`**. TASK-216 evidence:
  `specs/evidence/TASK-216.tdd.md`; plan
  `docs/superpowers/plans/2026-12-11-task216-spk-document-revision.md`; artboard
  `Design Artifact/spk/SPKDocument.html`; design note `specs/design.md` §5.36.

## Environment for the v2 re-UAT

- `pnpm trial` on `bmi_trial` (kept its v2 seed): API `http://localhost:3001`, web
  `http://localhost:3000`; ten trial accounts; passwords only in `.data/trial-accounts.md`.
- The trial's Completed SPK (`SPK-2612100010`, PM 20.000 km) has a frozen **`template_version = 2`**
  `spk_documents` row; seed SPK 8 (`SPK-2612090008`, Waiting completion) carries the
  requested-but-not-approved completion.
- The prepared demo SPK from the first pass (`SPK-2612110012`, Dummy steps) is only local data,
  not a seed change.
- The servers are stopped after this addendum; ports 3001/3000 are free.

## v2 QA/live (Planner, `bmi_trial`, 1440×900, 2026-12-12)

An automated Playwright pass on the running trial checked the document states named by the owner
and the lead. **20/20 passed**; screenshots in `.data/task214-uat/v2/` (untracked):
`v2-completed.png`, `v2-notfinal.png`, `v2-requested.png`.

| Check | What was verified | Result |
| --- | --- | --- |
| Planner sign-in | the trial Planner signs in and opens the document routes | PASS |
| Completed v2 (`/spk/10/document`) | `FINAL — COMPLETED ON`, `STEP ASSIGNMENT`, the bottom `APPROVAL` block, `Template v2` in the footer, the 8-hex checksum, and **no** `EXECUTION TIME` section / **no** `NOT FINAL` banner | PASS |
| Print | the Print button calls the iframe's `contentWindow.print()`, never the shell | PASS |
| Download PDF | a private signed link appears; the fetched object is **200 `application/pdf`** and starts with `%PDF-` | PASS |
| Not final v2 (`/spk/7/document`) | the `NOT FINAL` banner and `Template v2`, no `FINAL — COMPLETED ON` | PASS |
| Requested state (`/spk/8/document`) | the pending cap `Completion requested · waiting for approval` and the `Waiting for approval` wait, `Template v2` | PASS |

Transient during the first UI attempt: the first PDF click through the Next dev proxy dropped with
a socket hang-up while the initial Chromium render was running; the retry (and a direct
authenticated `POST /spks/10/document/pdf`) returned `200 application/pdf`. No product defect was
observed; the PDF route and the UI check are green on the rerun.

## Gate results

### First pass (on `a93e078`, recorded 2026-12-11)

| Gate | Result |
| --- | --- |
| `pnpm build` / `typecheck` / `lint` | PASS — build 5/5 (3 m 32.8 s), typecheck 9/9, lint 9/9 |
| `pnpm format:check` | Local FAIL only on five untracked local files (`.impeccable/`, `check_*.js`); CI-equivalent PASS on all 660 tracked files |
| `pnpm check:layers` / `check:client` / `check:secrets` | PASS — 0 violations (677 modules), no client diff, secrets clean |
| `check-coverage --tests` | Coverage OK — 223 files, 67 finished tasks; 262 REQ, 146 AC, 95 tables |
| Unit | shared 464, API 247, web 455 (415 + 40 rerun alone), mobile 7, api-client 2; chassis-map 129 alone |
| Full integration `TZ=UTC` | 626 passed, 10 failed, 1 skipped (637) — all known local-only |
| Full E2E `TZ=UTC` + UTC session | 56/56 passed (10.2 m) |

### v2 gate (TASK-216 on `e10f94f`/`41742b5`, from `specs/evidence/TASK-216.tdd.md`)

The app code of the v2 sign-off is TASK-216's; this addendum changes **only specs/evidence**
(no production file), so the full gate is not re-run for the docs-only branch. TASK-216's gate:

| Gate | Result |
| --- | --- |
| build / typecheck / lint / format | PASS (build 5/5; typecheck and lint 9/9; Prettier clean) |
| layers / client / secrets | PASS — 0 violations (678 modules, 2,359 deps), no client drift, secrets clean |
| coverage | Coverage OK — 262 REQ, 146 AC, 95 tables; 68 finished tasks |
| Unit | shared **482**, API **250**, web **456**, mobile 7, api-client 2; chassis-map 129 alone |
| Full integration `TZ=UTC` | **644 tests — 633 passed, 10 failed, 1 skipped**; the 10 are the known local-only list |
| Full E2E `TZ=UTC` + UTC session | **56/56 passed**, including `spk-document` 7 |
| Goldens | v1 normal/maximal byte-identical; v2 normal one A4 page; v2 maximal exactly 4 pages with a page-count/text-hash golden; a tall step continues without a cut |
| CI | PR #34 green: run **48757291259**, **899 passed / 1 skipped**, E2E **56/56** |

### Known local-only failures (not counted as passed; CI is authoritative)

| Test | Cause |
| --- | --- |
| BR-10 `db/identity-schema.test.ts` | local schema identity behaviour (`23001` vs `23503`) |
| NFR-14 `harness/real-transactions.test.ts` | the local DB session is not UTC |
| 8 Redis/BullMQ tests (`queue/bullmq-queue`, `queue/planner-approval-end-queue`, `queue/spk-document-queue`) | Redis 6379 unreachable from Windows locally |
| S3 contract `storage/storage-contract.test.ts` | runs against MinIO in CI only; skipped locally |
| `pnpm test` chassis-map fork-start | known HDD Vitest fork-start flake; 129/129 pass alone |
| `pnpm format:check` | the five untracked local files; tracked files are clean |

## UAT checklist (delivered to the owner)

Full owner-facing copy: `.data/task214-uat/UAT-CHECKLIST.md` (untracked). Groups A–N; the document
items (K, L) are now the **v2** document:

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
- **K. SPK document v2** — fixed A4 sheet, real BMI logo (grayscale), FINAL — COMPLETED ON bar,
  **STEP ASSIGNMENT** with the per-step work/parts (no money)/results/notes/attachments/times and
  two caps per step, two waiting times, **no EXECUTION TIME table** (one total-time line), the
  **COST** table as the only money place with empty rows/columns hidden, placement only in a Part
  Replacement step with a snapshot, the bottom **APPROVAL** block with creation and completion caps
  side by side, the requested-but-not-approved pending cap, `Template v2`, Page x of y, the 8-hex
  checksum footer, Print, Download PDF; NIP field on Users/New account; the NOT FINAL variant; a
  stored v1 snapshot still renders v1. Ref `SPKDocument`, `UsersRoles`, `AMAccountForm`,
  REQ-SPKD-001..008, REQ-IAM-002, AC-IAM-004, DEC-173/174/175.
- **L. Master journey §6.9** — Planner creates three Dummy steps and submits → Supervisor approves
  the creation → Mechanic starts/submits the three steps → Planner verifies each and requests
  completion → Supervisor approves → Completed and the **v2** document. Ref `docs/prd/flows.md`
  §6.9, DEC-144, TASK-213/216.
- **M. Other Step 2 screens** — Approvals History, PhotoViewer (read-only, one slot per file),
  Users and roles + New account NIP, Roles and permissions matrix, Document types.
- **N. Out of scope and known local-only** — recorded in the sections above.

## Screenshots

First pass, 33 at **1440×900** in `.data/task214-uat/` (untracked): `10-planner-home`,
`11-spk-list`, `12-spk-detail-active`, `12b-spk-detail-dummy`, `13-assign-step-dialog`,
`14-step-locked`, `15-create-spk-composer`, `16-step-open`, `16c-step-readonly-stock`,
`17-start-earlier-dialog`, `18-step-verify`, `19-spk-detail-verify`, `20-spk-rejected`,
`21-cancel-spk-dialog`, `22-settings-home`, `23-settings-modules`, `24-spk-presets`,
`25-pm-packages`, `26-pm-package-form`, `30-approvals-inbox`, `31-completion-review`,
`40-users-accounts-nip`, `41-account-form-nip`, `42-users-roles`, `42-document-types`,
`43-settings-modules-sa`, `50-spk-document-completed`, `60-demo-pending-approval`,
`61-demo-creation-review-approved`, `62-step-in-progress`, `63-pause-step-dialog`,
`64-step-returned`, `65-demo-ready-for-owner`.

v2 addendum, 3 at **1440×900** in `.data/task214-uat/v2/` (untracked): `v2-completed.png`,
`v2-notfinal.png`, `v2-requested.png`.

The screens were compared with their artboards on the running trial: `CreateSPK`, `SPKList`,
`SPKDetail`, `SPKDetailVerify`, `SPKRejected`, `StepLocked`, `StepReturned`, `StepVerify`,
`StepPaused`, `PauseStep`, `StartEarlier`, `AssignStep`, `Approvals`, `CompletionReview`,
`Settings`, `SettingsModules`, `SettingsSPKPresets`, `SettingsPMPackages`, `PMPackageForm`,
`DocumentTypes`, `UsersRoles`, `AMAccountForm`, `SPKDocument` (v2). The combined screen check is
TASK-216's QA (22/22) plus this addendum's 20/20 document check.

Local data differences are data, not drift: the trial's own vehicles, plates, packages and times;
the seed's Stock/Mechanic Action steps are read-only because those modules are built in
TASK-306/402 (`16c-step-readonly-stock` shows it), and only the Dummy module is executable.

## Out of scope / not built in Step 2

- **Staging UAT** — due after Q-03/TASK-128, now for the v2 document; not replaced by either local
  sign-off.
- **PM alert and schedule** (REQ-PM, REQ-SCH) — TASK-607+, TASK-612/613. The Planner dashboard is
  empty until the Step 6 dashboard tasks.
- **Real Stock, Part Purchase, Mechanic Action and Placement modules** — TASK-306/309/402/508.
  Only the Dummy module (DEC-144) is executable in Step 2.
- **Completion effects and derived vehicle status** — TASK-513/604/702.
- **Known local-only failures** — listed above; CI is the authority.

## Defect carried forward (proposed separate task)

The pre-existing, local-only audit-log timezone defect found by TASK-213 is not fixed here. Root
cause: `audit_logs.at`/`export_logs.at` are `timestamp without time zone`; the app writes `now()`
in the DB session timezone, while the audit range compares a WIB midnight instant as `timestamp`.
Records after 17:00 WIB fall outside the range under a non-UTC session; the e2e seed writes
`now() AT TIME ZONE 'UTC'` instead. The `audit-log-flw-sa-06` E2E also lacks an `afterAll`/`finally`
that restores **Live**, so a failure there cascades into 28 sign-in refusals. CI (UTC) does not
reproduce. Proposed separate task: make the column/range timezone-safe (`timestamptz` or a UTC
wall comparison), align the e2e seed writes with the app session, and restore Live in `finally`.

## Workflow audit (WORKFLOW_STANDARDS §1)

- One worktree/branch (`D:/project/bmi-task214`, `feat/phase2-task214-uat-signoff`); `origin/main`
  was merged (no rebase, no force-push) and the CONTEXT/AGENT_LOG/tasks.source conflicts resolved
  to `main` before this docs-only addendum.
- **Not applicable, by the task's nature:** owner questions and a new DEC (no open product rule;
  the TASK-216 DECs are recorded there), a design note (§5.x), the ADR-0002 review (no
  architecture or critical-tier design change in TASK-214), a plan document (no code), TDD
  RED/GREEN (no product change) and the final whole-branch code review (no code diff in this
  addendum). The v2 app gate and reviews are TASK-216's and are cited above.
- The first evidence's "no corrections" statement was corrected here after the owner's layout
  rejection; the final sign-off is the v2 one dated 2026-12-12.
- No PR was opened before the lead's instruction; the PR is opened now (docs-only) and is not
  merged until the owner says "Ya, merge setelah hijau".

## Skills

The `_Skill_` line names the ECC deployment/QA skills. They were followed through the repository's
own gate, Playwright-driven UAT and evidence-before-assertions discipline; no skill was invoked by
name.
