# TASK-211 Step banner on every step screen; step cards with times on the SPK detail

REQ-ENG-008, REQ-SPK-011; NFR-14; DEC-87, DEC-93, DEC-96, DEC-169, DEC-170.

Branch `feat/phase2-task211-step-banner`. Design note `specs/design.md` §5.35 (DEC-169 + DEC-170). Plan `docs/superpowers/plans/2026-12-09-task211-step-banner.md`. Artboards `Design Artifact/spk/SPKDetail.html` (corrected), `StepLocked.html` (corrected), `StepReturned.html` (corrected), `SPKDetailVerify.html`, `steps/{Stock,Mechanic,Placement,DocStep}.html` (the banner reference; DocStep corrected to `documents`).

## Owner questions (WORKFLOW_STANDARDS §1 step 10)

DEC-169 (v2.81), the owner answered "Ya, setujui semua rekomendasi A":

- **Banner:** the crumb "SPK-… · plate · Step n of N", the module name, the status pill, the module icon and the hint; Back to SPK on Locked; the Returned and Paused notes above the banner.
- **Cards:** module + executor/assignee + status + module icon + one phase line, no durations; WIB `HH:MM:SS`, a date `YYYY-MM-DD` only when the WIB day differs.
- **SPKDetail vs SPKDetailVerify:** the current difference stays (the Verify variant names the module only with "Submitted by …"/"Verified by …", no tracker/context); `.mine` only on the card the user can open; the Verify cards keep View step.
- **Later modules:** StepBanner and StepCard are shared components; the module tasks fill their form and their own hint.
- **Scope:** web plus one read field (`icon`); no API/migration/§3/§9/route/permission; durations, Skip, phone screens and the module forms stay with their tasks.
- The artboards were corrected (SPKDetail: the Verified line, the module names in the Locked lines, In Progress/Paused/Returned examples; StepLocked: the banner module icon; StepReturned: the Returned pill; DocStep: `documents`); the owner approved them as-is ("Ya, setujui apa adanya"), including the module icon in both the StepLocked banner and its locked card, and approved the read-only `icon` field.

DEC-170 (v2.82): the owner accepted every ADR-0002 finding and approved the note ("Ya, setujui"); the plan was approved as **"Ya, setujui (Native)"**.

## ADR-0002 review (high tier, REQ-ENG-008 critical)

An independent, read-only reviewer (`task211-note-review`) read the committed note (`6b127c7`) before code. Verdict: **approve with changes**, 3 blocking, 10 should-fix, 8 nits; all folded into §5.35 and DEC-170. The blocking findings: Returned only on an Open step after a Return; one display-status rule (and the StepReturned artboard corrected); no `started_at` fallback or second API field. The owner approved the note before code.

## Plan and execution

The owner approved the plan as Native; it was executed inline with a ledger.

| Commit | Change |
| --- | --- |
| `7dfdb23` | DEC-169, the area/UI/action-map/tasks.source updates, the SPKDetail/StepLocked/StepReturned/DocStep artboards |
| `6b127c7` | Design note §5.35 (before code) |
| `89b2afa` | DEC-170 and the "Review changes" after the ADR-0002 review |
| `83cfb4b` | Plan |
| `bb535f2` | Shared/API: `icon` on `SpkDetailStep` and `StepWorkspace.step`, the gateway selects and builders, the generated client, the integration test |
| `636dc61` | Web: `step-card-times.ts` (display status, log, phase line, WIB date) + 8 unit tests |
| `4de891e` | Web: `StepBanner`, `kit/ModuleIcon`, the StepPage banner and locked-card icon |
| `347c615` | Web: the StepCard phase line/icon/`.mine`, the SpkDetail log wiring, the `.stepcard.mine` CSS + pulse, the detail tests, 2 E2E expectations, the `SpkPresets` import fix |
| `1ecdacd` | Trial/e2e seed module icons |
| `0d81091` | Prettier |
| `38f94b7` | Final-review tests: the `.mine` negatives, the note order, the returned restart, the tracker label, the correction/WIB cases, the API `icon: null`, the stale approvals line, the scoped returned pill |
| `97bdb2f` | Final-review fixes: the tracker display status, one `EMPTY_STEP_CARD_LOG`, `color-mix` |
| `734de76` | Final-review docs: the DEC-169 "(corrected by DEC-170)" notes, §5.35, the plan, the DocStep `documents` |

## TDD (RED, then GREEN)

| Suite | RED | GREEN |
| --- | --- | --- |
| Shared `spks.test.ts` (icon) | 2 failed: `icon` absent from both schemas | 437 passed (33 files) |
| API integration `step-time.test.ts` (icon) | 1 failed: `steps[].icon`/`workspace.step.icon` undefined | 1 passed (the wrench row and the null Dummy row) |
| Web `step-card-times.test.tsx` | the module did not exist (8 tests) | 8 passed |
| Web `step-banner.test.tsx`, `step-page.test.tsx` | `StepBanner` missing and the locked card had no icon | 24 passed |
| Web `spk-detail.test.tsx` | the old card lines and the missing `.mine`/tracker label | 443 passed (55 files) |
| Final review | the tracker "Returned" test failed on the old tracker; the full E2E hit the returned strict-mode matcher | all fixed |
| E2E full | first full run 39 passed / 4 failed / 5 did not run (three order/timeout failures + the scoped matcher); the four failed specs then passed 9/9 (3.3 min) | **48 passed (6.0 min)** |

**Honest note:** the two changed E2E expectations were updated in the web task with the component RED (a ruling); a full E2E RED on the slow HDD was not run for them. The E2E run is the regression, and the full suite was green before the PR.

## Gates (WORKFLOW_STANDARDS §4)

- **Build, typecheck, lint:** `pnpm build` 5/5, `typecheck` 9/9, `lint` 9/9; `format:check` clean.
- **Unit:** shared **437**, API **225**, web **443**, chassis-map **129** (separate runs). The `pnpm test` turbo run hit the known Vitest fork-start limit on the HDD for the untouched `@bmi/chassis-map`; every suite passed separately. CI runs the full `test:coverage`.
- **Integration, full local run (TZ=UTC):** **572 passed, 7 failed, 1 skipped** — exactly the known local-only set: BR-10 `db/identity-schema.test.ts`, NFR-14 `harness/real-transactions.test.ts`, the 5 Redis/BullMQ tests (`queue/bullmq-queue.test.ts` 2, `queue/planner-approval-end-queue.test.ts` 3), and the S3 storage contract skipped. The focused `REQ-ENG-008` test passed after the review fix.
- **E2E:** the full suite **48 passed (6.0 min)**, including `approvals-flw-apr-01`, `spk-list`, `steps-flw-pln-05`, `steps-flw-mec-04`, `steps-flw-mec-07`, `steps-flw-pln-09`.
- **Other checks:** `check:layers` no violations (636 modules); `check:client` passes; `check:secrets` passes; `node specs/tools/check-coverage.mjs --tests` → **Coverage OK** (208 test files; 262 REQ, 146 AC, 94 tables).
- **Left to CI:** the queue tests with Redis, the S3 storage contract, and the API coverage gates.

## QA against the artboards (bmi_trial, 1440 × 900)

`bmi_trial` was rebuilt with `pnpm trial:reset` (the module icons are seeded). The trial's own SPKs cover Active, In Progress, Pending verification and Pending amendment; a local QA SPK `SPK-2612099001` (one Dummy step, the only implemented module) was added by an untracked scratch SQL script to reach Start/Pause/Submit/Return. The Planner, Mechanic and Warehouse Manager signed in from `.data/trial-accounts.md` (never pasted). Screenshots in `.data/qa/` (untracked).

| Screen | What was compared | Result |
| --- | --- | --- |
| SPKDetail, QA SPK (In Progress, paused, submitted, returned) | The card module icon, the phase line ("Paused … · Break or shift ended", "Submitted by Joko …", "Returned · waiting to start since …"), the pill, the `.mine` brand-red outline for the Mechanic, the tracker label ("In progress", "Returned"), the Verify variant (no tracker/context/outline, three View step) | Match |
| SPKDetail, trial Stock/Mechanic steps (Active/In Progress) | Open + Locked cards, the Stock/Mechanic executor lines, the module icons from the seed (`box`/`wrench`) | Match |
| Step page, Dummy step | The banner crumb, module, status, the generic grid icon, the hint; the Returned note and the Paused note above the banner; the In progress / Returned pills; Start work/I started earlier/Resume/Release step | Match |
| StepLocked (Mechanic Action) | The banner with the red wrench icon and Back to SPK, the locked card with the petrol wrench, the lock note, Executor and verifier | Match (the corrected artboard) |
| StepReturned (Dummy) | The Returned pill and the "Returned by … · date time: note" above the banner; Submit step again | Match (the corrected artboard) |
| StepVerify | The verify head, the submitted line and times, the Decision card; unchanged | Match |
| Stock / Mechanic banner against `Stock.html` / `Mechanic.html` | The banner area (crumb, module, pill, red module icon, hint); the form areas are empty/read-only because TASK-306/TASK-402 build them | Match for the banner; the forms are later tasks |
| Placement / DocStep | The screens are not built (TASK-508/TASK-603); the artboards are the banner reference; DocStep now uses `documents` | N/A (later tasks) |

The QA data's approval stamp and some trial-seed times show the local DB session's offset (the known NFR-14 local condition); the card/banner format their values in WIB `HH:MM:SS` and the QA SPK's step times were set in UTC for the actions.

## Final whole-branch review

A fresh, read-only reviewer read the whole branch diff: **approve with fixes, 1 CRITICAL, 2 IMPORTANT, 7 MINOR**; every finding fixed (test first where it was a test):
- **C1:** the stale `approvals-flw-apr-01` locked-card line now expects "Opens when step 1 Stock is submitted"; the spec joins the regression list and the whole E2E suite was run (48 passed).
- **I2:** the `.mine` absence is asserted on the verifier, assign-only and Verify cards; the Verify test asserts the three View step links.
- **I3:** the component tests cover a returned step that restarted ("Working since", never Returned) and the Returned/Paused notes' order above the banner (`compareDocumentPosition`).
- **M4–M10:** the `now` test seam and the S10 browser-clock reconciliation in §5.35/plan; `pauseNote` removed and one `EMPTY_STEP_CARD_LOG`; the pulse uses `--brand-red` through `color-mix`; DEC-169 carries "(corrected by DEC-170)"; the DocStep artboard uses `documents`; the tracker uses the display status (tested); the component correction-order and WIB midnight cases and the API `icon: null` are added; the no-work-time card case is the no-Start test (ruling).
No Critical/Important product-code bug; no deferred minor.

## Rulings made while building

- The Locked line names the **previous** step (n−1), as the artboard and the old card did.
- `.mine` is decided by the presence of an execute action in `allowedActions`; no role check (DEC-93).
- The cards live only on SPKDetail, whose response has no server clock: the browser clock is the reference and the `now` prop is the test seam; the workspace `serverNow` is not read by the cards.
- The no-work-time card case is the no-Start test (the `StepCard` has no `tracksWorkTime` input); the step page keeps its REQ-ENG-017 test.
- The E2E card-line expectations were updated with the component RED; no new FLW.
- The QA SPK and the screenshots are untracked; `pnpm trial:reset` removes the QA SPK.
- `apps/web/next-env.d.ts` was regenerated by the dev server and restored, never staged.

## Skills

The DSH `skill` tool was not invoked; the task followed the repository patterns, §5.35 and the plan. The `_Skill_` line's ECC/superpowers skills were not loaded as skills (their bare-name equivalents exist under `.dsh/skills`); the work applied their practices: React/Next component patterns, TDD, React Testing Library, Playwright/E2E, browser QA, accessibility and the design system.

## Workflow audit (WORKFLOW_STANDARDS §1 step 20)

- The full `pnpm test` turbo run hit the Vitest fork-start limit on the untouched chassis-map; the suites were run separately and all passed (CI runs the full `test:coverage`).
- The first full E2E run had three order/timeout failures in the unrelated access specs and the returned strict-mode; the four specs then passed individually and the full suite passed 48/48.
- A true full E2E RED for the two changed card lines was not run; the component tests were the RED (recorded above).
- QA used a temporary Playwright script at 1440×900 against `bmi_trial`, not the browser pane; the screenshots are untracked.
- No hooks were skipped, no force-push, no files staged by `git add -A`, and no untracked local file was committed.
