# TASK-216 SPK document layout revision after owner UAT

REQ-SPKD-001, REQ-SPKD-002, REQ-SPKD-003, REQ-SPKD-004, REQ-SPKD-005, REQ-SPKD-007, REQ-SPKD-008, REQ-REG-006, REQ-IAM-002; AC-REG-003, AC-IAM-004; BR-10; DEC-33, DEC-87, DEC-93, DEC-171, DEC-172, DEC-173, DEC-174, DEC-175.

Branch `feat/phase2-task216-spk-document-revision`, base `main@a93e078`. Design note `specs/design.md` §5.36. Artboard `Design Artifact/spk/SPKDocument.html`. The spec/note/plan gates are closed; this evidence records the implementation, the TDD runs, the gates, the final whole-branch review, the QA on `bmi_trial` and the TASK-214 addendum.

## Owner questions and decisions

- **DEC-173 (PRD v2.85, 2026-12-11).** After the Step 2 UAT the owner rejected the first layout and approved the revised artboard ("Ya, setujui artboard"). The step assignment is the record (work, spare parts without money, results, notes, attachments, times, two caps per step); the execution-time table is removed for one total line; the cost table is the only place for money and hides empty rows/columns; placement prints only inside a Part Replacement step with a snapshot; the creation and completion caps sit side by side in one APPROVAL block at the bottom; instructional text is removed; new documents freeze template version 2 and existing snapshots keep version 1; no migration, no §3/§9 or permission change.
- **DEC-174 (PRD v2.86, 2026-12-11).** The owner accepted every ADR-0002 finding of the layout revision (6 blocking, 11 should-fix, 7 nits): versioned v1/v2 schema/parser/renderer/checksum with a stable v1 checksum; TASK-216 carries REQ-REG-006 and AC-REG-003; work rows from `assignment_modules.creation_schema` labels with only `step_config.details`; two waiting times per step and `firstActionAt` for a no-work-time step; TASK-216 depends TASK-214; the non-monetary v2 fixture and the separate v1/v2 goldens (the v2 maximal has 30 cost-bearing lines); the stooring area; the per-step placement contract; the cap states; the forbidden strings; Page x of y; break-inside; the footer `Template v2`; the screens regression; the 4.3 wording; the CONTEXT; the `Total only` category; the h2/logo/signature/alt/dependency nits.
- **DEC-175 (PRD v2.87, 2026-12-11).** The owner accepted the final whole-branch review fixes (approve with fixes, 0 critical, 8 important, 8 minor): the pause lines, the `(entered)` mark, the printed page numbers through the PDF footer template, the stooring area `—` until TASK-405, the requested-but-not-approved completion state and elapsed wait, the exactly-four-page maximal golden with every value, the real-source coverage of the creation labels/details/options, notes/pauses and first action, the removed array limits, and the minor findings (named page logo, no dead approval rule, placement label/alternative, `—` for the no-work cells, tall-step test, web v2 case, v2 Completed route, not-final PDF template version 2).

## Artboard approval

- The revised artboard was approved as-is for: the complete step assignment + two caps per step; money only in the cost table with empty rows/columns hidden; placement only in the Part Replacement step with a snapshot; the creation and completion caps side by side in the bottom APPROVAL block; the one total-time line under the steps (REQ-SPKD-008); the A4/logo/checksum/Not final/Page x of y rules.
- Screenshots (1440×900 viewport; A4 sheet 980×1386) at `.data/task216-design/`: `task216-notfinal-1440x900.png`, `task216-completed-1440x900.png`, `task216-notfinal-page-1440x900.png`, `task216-completed-page-1440x900.png`, `task216-page-1440x900.png` (untracked).
- The artboard also shows the DEC-174 changes (two waiting times per step, `Started —`/`First action` for the no-work-time Part Replacement step, the stooring area, `—` in an empty cap's bar, `Template v2` in the footer) and the DEC-175 changes (pause lines, `(entered)`, the placement label and the no-work `—` cells).

## ADR-0002 review (TASK-216 revision)

- Independent read-only review of the DEC-173 spec commit `b0ad6fd` against §5.36, DEC-173, the artboard and the existing v1 implementation.
- Verdict: **approve with changes — 6 blocking, 11 should-fix, 7 nits**; the owner accepted every finding (DEC-174) and the changes are folded into §5.36's "Review changes (DEC-174)".
- Main changes: versioned v1/v2 model/parser/renderer/checksum; the work source and the no-money rule; the two waiting times and `firstActionAt`; the TASK-214 dependency; the v1/v2 fixtures/goldens; the stooring area; the placement contract; the cap states and forbidden strings; Page x of y, break-inside and the footer v2; the screens regression; the 4.3 wording; the CONTEXT; the `Total only` category; the accessibility nits.

## TASK-214 evidence addendum

TASK-214 (Step 2 UAT and sign-off) is **not signed off**: the owner rejected the first SPK document layout during that UAT and approved the revised artboard here. The TASK-214 evidence needs an addendum recording (1) the post-UAT layout rejection and the DEC-173/DEC-174 revision, (2) that the Step 2 sign-off is conditional on TASK-216, (3) that the UAT is repeated after TASK-216 is implemented and QA'd, and (4) the DEC-175 final-review fixes. The TASK-214 PR is held by the lead and is not opened, touched or merged by TASK-216.

## Plan and execution

| Commit | Change |
| --- | --- |
| `b0ad6fd` | Artboard revision + DEC-173 (PRD §11.1, history v2.85, areas 4.9/4.3, ui/action-map, §5.36, TASK-216 row and regenerated tasks) |
| `3e3c300` | DEC-174 review changes folded (PRD §11.1 + history v2.86, areas/ui/action-map, §5.36, task row, decision index, artboard, this evidence) |
| `298bb4e` | The implementation plan `docs/superpowers/plans/2026-12-11-task216-spk-document-revision.md` |
| `79634fb` | Shared v1/v2 schemas, parser, renderer, CSS, canonical JSON, fixtures |
| `d03b61a` | The document source/read, the v2 model (work, parts, notes, first action, placement, cost filter) and times |
| `a366640` | The versioned snapshot/freeze/Completed read, routes and the harness |
| `ca978a1` | The v1/v2 PDF goldens and print rules |
| `54a972b` | The v2 E2E assertions |
| `cd08e28` | The gate fix: Prettier on the 12 branch files, the two unused imports and the `SpkDocumentV2` type cast |
| `3ea9004` | The gate fix: the generic per-step placement read (REQ-REG-006; no module code in business code) and the v2 trial snapshot parse |
| `eeabdf8` | The E2E master journey updated to the v2 document |
| `fd3e591` | The DEC-175 final-review fixes, the fixtures/goldens and the spec updates |
| the evidence commit | This evidence, the task list, CONTEXT row 68 and the AGENT_LOG row |

## TDD (RED, then GREEN)

| Suite | RED | GREEN |
| --- | --- | --- |
| Shared `schemas/documents-v2.test.ts` | the v2 schema/parser/renderer/canonical were missing; the DEC-175 assertions (pause lines, `(entered)`, stooring `—`, the pending cap, >50 parts) failed before the fix | **482 passed** (35 files) |
| API unit `core/spk/spk-document-model.spec.ts`, `spk-document-times.spec.ts`, `spk-document-checksum.spec.ts` | the v2 model/times/checksum were missing; the per-step placement test crashed on the global placement; the pending-completion test failed first | **250 passed** (30 files) |
| Integration `spk/spk-document.test.ts` | the source fields, the work/notes/first-action cases, the pending completion and the stooring `—` failed first | 10 passed |
| Integration `spk/spk-document-snapshot.test.ts` | the v1 stored-snapshot path failed first | 7 passed |
| Integration `spk/spk-document-routes.test.ts` | the v2 Completed route case failed first | 12 passed |
| Integration `spk/spk-document-pdf.test.ts` | the v2 goldens were missing and the first tall-step case rendered one page (220 result rows join into one field); the 400-pause step made a single step taller than a page and it continues without a cut | 10 passed |
| Integration `registry/static-checks.test.ts` | REQ-REG-006 failed on `spk-document-model.ts: Part_Replacement` in the full run; fixed by the per-step placement (the check is green now) | 3 passed |
| Integration `trial/trial-seed.test.ts` | the v2 frozen snapshot failed the v1 `SpkDocumentSchema.parse` (ZodError); fixed by `parseStoredDocument(snapshot, template_version)` and the version 2 assertion | 5 passed |
| Web `components/spk/spk-document.test.tsx` | the version 2 pill/HTML case failed first | **456 passed** (56 files, web suite alone) |
| E2E `spk-document.spec.ts` | the v2 document assertions failed first | 7 passed |
| E2E `flows/golden-path-pm.spec.ts` | the v1 summary/cap strings failed first; updated to the bottom APPROVAL caps | passed |
| Full E2E | — | **56 passed** |

## Gates (WORKFLOW_STANDARDS §4)

- **Build:** `pnpm build` passes (turbo, 5/5 tasks; the first slow-disk run took 8m7s, later runs are cached).
- **Typecheck and lint:** `pnpm typecheck` and `pnpm lint` pass (9/9 tasks each).
- **Format:** `pnpm format:check` passes.
- **Layers:** `pnpm check:layers` — no violations (678 modules, 2359 dependencies).
- **Client:** `pnpm check:client` exit 0 (no route change, no drift).
- **Secrets:** `pnpm check:secrets` passes.
- **Spec coverage:** `node specs/tools/check-coverage.mjs --tests` — **Coverage OK** (262 REQ, 146 AC, 95 tables; 68 finished tasks after TASK-216 is marked done).
- **Unit:** shared **482**, API **250**, web **456**, mobile **7**, api-client **2**. The parallel `pnpm test` turbo run hit the known local Vitest fork-start timeout on the untouched chassis-map; the suite passes **129/129** alone.
- **Integration, full local run (TZ=UTC):** **644 tests — 633 passed, 10 failed, 1 skipped**. The 10 failures are exactly the known local-only list:
  - **BR-10** `db/identity-schema.test.ts` (a referenced account cannot be physically deleted; local schema identity behavior);
  - **NFR-14** `harness/real-transactions.test.ts` (the database session time zone is `Asia/Bangkok` locally, not UTC);
  - **8 Redis/BullMQ queue tests** (`queue/bullmq-queue.test.ts`, `queue/planner-approval-end-queue.test.ts`, `queue/spk-document-queue.test.ts`; Redis is not reachable from Windows on 6379).
  The S3 storage contract test is skipped locally (MinIO in CI).
- **E2E:** full `pnpm e2e` — **56 passed** (workers 1, `E2E_SERVER_START_MS=300000`, `TZ=UTC` and the UTC DB session `?options=-c timezone=UTC`), including `spk-document` 7 passed and the regression specs of SPKDetail, SPKDetailVerify, SPKRejected, CompletionReview, CancelSPK, UsersRoles and AMAccountForm.
- **Golden:** the v1 `normal.json`/`normal.pdf`/`golden.json`/`maximal.json` are unchanged and the v1 text/page test passes; the v2 normal is **one A4 page** (`v2-golden.json`, `v2-normal.pdf`); the v2 maximal is **exactly 4 A4 pages** with `v2-maximal-golden.json` (page count + normalized text hash + text) and every work/result/part/note/cost value present; a synthetic single step taller than a page continues with no value cut.
- **Left to CI:** the coverage gates, the S3/MinIO contract test and the 10 known local-only failures; none counts as passed.

## QA against the artboards (bmi_trial, 1440 × 900)

`pnpm trial:reset` rebuilt `bmi_trial` with migration 0021 and the seed (10 accounts; the Completed SPK has its frozen v2 `spk_documents` row). The trial ran the built API on 3001 and the web app on 3000 (`next dev`), and an automated Playwright pass checked the screens at **1440 × 900**; screenshots in `.data/task216-qa/` (untracked): `completed-1440x900.png`, `requested-1440x900.png`, `notfinal-1440x900.png`, `v1-snapshot-1440x900.png`.

| Screen | What was compared | Result |
| --- | --- | --- |
| SPKDocument Completed (v2) | the black FINAL — COMPLETED ON bar, STEP ASSIGNMENT, no EXECUTION TIME, two caps per step, the bottom APPROVAL block with the creation and completion caps side by side, `Template v2`, the checksum, the named page logo | Match |
| Step assignment money | the step-assignment region prints no `Rp`; the COST table is the only money place | Match |
| Placement | no placement block and no empty section (the trial has no Part Replacement snapshot; TASK-508/509) | Match |
| SPKDocument Not final (v2) | the dashed NOT FINAL banner, STEP ASSIGNMENT, `Template v2` | Match |
| Requested-but-not-approved | the seeded SPK 8 (a `Completion`/`Request_Completion` row, no approval) prints the pending cap `Completion requested · waiting for approval` and the wait `Waiting for approval`, never "not requested yet" | Match |
| A stored v1 snapshot | a second Completed SPK with the v1 fixture frozen at `template_version = 1` renders the v1 layout (EXECUTION TIME, `Template v1`, the creation-approval summary) and not the v2 heading | Match |
| Print | the Print button calls the iframe `contentWindow.print()` (asserted in the browser) | Match |
| PDF | Download PDF renders inline (`PDF_RENDER_INLINE=1`), returns a private signed link and a real `application/pdf` (`%PDF-`) | Match |
| Regression | SPKDetail, SPKDetailVerify, SPKRejected, CompletionReview, CancelSPK, UsersRoles, AMAccountForm | Match via the E2E specs above |

The automated QA pass checked **22/22** behaviours at 1440 × 900 (the four screenshots above). The trial account passwords stay in `.data/trial-accounts.md`; none appears here.

## Final whole-branch review

A fresh read-only reviewer read the whole branch diff against the plan's Review Focus, the design note, DEC-173/174 and the PRD.

- **Verdict:** approve with fixes — **0 CRITICAL, 8 IMPORTANT, 8 MINOR**. Every finding is fixed test-first (DEC-175).
- **Important, fixed:**
  - **I1** the v2 step block now prints its pauses (time, reason label, note);
  - **I2** an entered start prints `(entered)` after Started;
  - **I3** the version 2 PDF prints `Page x of y` through the Chromium footer template on every page (the screen print keeps the shared margin box; no hardcoded page count in the HTML);
  - **I4** the stooring area prints `· —` beside its fee until TASK-405;
  - **I5** a requested-but-not-approved completion carries `completionRequestedAt` and prints the pending cap and the elapsed `Waiting for approval` wait;
  - **I6** the v2 maximal is exactly 4 pages and has a page-count/text-hash golden with every value;
  - **I7** the real source is covered for `creation_schema` + `step_config.details` (never `options`), the pause/return notes, the attachment/part-derived `firstActionAt` and the v2 freeze;
  - **I8** the work/parts/notes array caps are removed, so a large Completed document renders and parses (a >50-parts case is tested).
- **Minor, fixed:** named page logo (the cap logo stays decorative); the dead approval-block pin removed; the placement label + descriptive drawing alternative; `—` for the no-work-time Working/Paused/Waiting-for-verification/Lead cells; a tall-step PDF test; the web version 2 case; the version 2 Completed route case; the not-final PDF job always renders the current template version 2.
- **Deferred minors:** none.

## Rulings made while building

- v1 snapshots are never rewritten: the stored `template_version` selects the parser/renderer and the v1 checksum stays stable; a new completion freezes version 2.
- A no-work-time step prints `Started —` with `firstActionAt` (the earliest real signal: a non-Open event, an attachment or a part line) and its waiting-to-start time; no start is fabricated. A no-work-time step's Working/Paused/Waiting-for-verification/Lead cells print `—` as the artboard shows.
- A cost category with an SPK total but no per-step line prints one `Total only` row, so no money is hidden and no step allocation is invented.
- The step assignment and its results never print a currency; the cost table is the only place where money prints.
- The placement is a generic per-step read from the source; the model never names a module code (REQ-REG-006), and with no snapshot the block is absent.
- A requested-but-not-approved completion is a real state: the pending cap and the elapsed wait print, and the completed snapshot freezes the request time.
- The version 2 page numbers are the Chromium footer template for the PDF and the `@bottom-center` margin box for the screen print; the v1 renderer and its golden stay byte-identical.
- The v2 maximal fixture is the 30-step fixture (30 cost-bearing lines) and prints exactly 4 A4 pages; the older "2 pages" claim in the plan/handoff is corrected here.
- The `work`/`parts`/`notes` arrays have no schema cap; pagination keeps a large document readable and the Completed read cannot throw on a validly frozen snapshot.

## Skills

The ECC/Claude skills on the generated `_Skill_` line were not invoked one by one; the project's own workflow (artboard-first, DEC before code, the ADR-0002 review, the evidence-before-assertions discipline) guided the revision, as in TASK-212.
