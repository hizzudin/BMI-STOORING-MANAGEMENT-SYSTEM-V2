# TASK-216 SPK document layout revision — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. **No code is written until the owner approves this plan and chooses Native or Subagent execution.**

**Goal:** The SPK document prints the approved revision of DEC-173/DEC-174: the step assignment is the record (work, spare parts without money, results, notes, attachments and the step's own two waiting times, with the two BMI system caps), the execution-time table is gone (one total line stays), the cost table is the only place for money and hides empty rows/columns (with the stooring area and a `Total only` row), placement prints only inside a Part Replacement step with a snapshot, and the creation and completion caps sit side by side in one bottom APPROVAL block with no instructional text. Template version 2 serves new Completed documents; stored version 1 snapshots stay readable with their stable checksum and golden.

**Architecture:** `@bmi/shared` gains the versioned document schemas, parser, renderer, CSS and canonical JSON (`SpkDocumentSchemaV1`/`V2`, `documentSchemaFor(version)`, `renderSpkDocument(model, version)`, v1/v2 canonical + checksum) while the v1 output stays byte-identical. The API keeps one pure builder (`buildSpkDocument`, now v2) over the same port/gateway: the source adds the module `creation_schema` labels, the actual `spk_parts` lines, the first-action time of a no-work-time step, the notes and the conditional placement; the model filters the costs. The freeze writes v2; a Completed SPK parses/renders by its stored `template_version`. The PDF worker renders the same HTML; only the golden files and print rules change. The web page and routes are unchanged.

**Tech Stack:** Zod, Vitest, PostgreSQL integration tests, Playwright/Chromium PDF golden tests, Playwright E2E.

**Spec:** `specs/design.md` §5.36 (DEC-171, DEC-172, DEC-173; "Review changes (DEC-174)"); DEC-173 and DEC-174 in `PRD.md`; areas 4.9/4.3; ui.md and ui-action-map.md (C-27, SPKDocument, ApprovalBlock, SystemCap); the approved artboard `Design Artifact/spk/SPKDocument.html`; TASK-216 in `specs/tasks.md`.

## Global Constraints

- **No migration and no data change:** no §3/§9 change, no permission code; migration 0022 stays free; `spk_documents.template_version` selects the v1/v2 path; a stored v1 snapshot is never rewritten and its checksum stays stable. The v1 HTML and the v1 golden `normal.pdf`/`normal.json`/`golden.json` stay unchanged; the v2 goldens are new files.
- **Purity and layers:** `@bmi/shared` imports only zod/shared formatting (no DOM, DB, clock, crypto); `core/spk` imports `@bmi/shared` and `ports/` only; the checksum stays in `apps/api/src/core/spk` with `node:crypto`; `pnpm check:layers` green. The web never imports the checksum or the shared fixture.
- **No fabricated data:** a missing value prints `—`, an optional empty line is omitted; the step assignment and its results never print a currency; the cost table is the only place for money. The stooring area prints `—` until `stooring_rates` exists (TASK-405); no query to a missing table.
- **Two waiting times:** waiting to start and waiting for verification are separate per step. A no-work-time module prints `Started —`; `firstActionAt` is the earliest real signal (first non-Open time event, first attachment, or first part line of the step), never a fabricated start; with no signal the waiting-to-start fallback is Open→Submit/now.
- **Conditional placement:** only inside a Part Replacement step and only with a placement snapshot (`{ rows, drawing }`); no step/snapshot means the block is absent, never an empty section.
- **Caps and text:** an empty cap shows `—` in its bar with its exact text and signature area; a filled cap only after its action. The forbidden strings of DEC-174 [S4] are asserted absent.
- **Print:** the document footer/PDF footer print Page x of y; the step rows and the approval block use `break-inside: avoid`; the footer prints `Template v2` (or the stored v1); the one-page target and the maximal fixture (30 cost-bearing lines) retain no-cut behaviour.
- **Process:** tests first (RED), titles start with their ID; one commit per task; stage files by name; never touch the untracked `HANDOFF_PROMPT.md`, `.impeccable/`, `check_*.js`, `apps/web/AGENTS.md`, `apps/web/next-env.d.ts`, `PRD-MANUSIA.md`; never open, touch or merge the TASK-214 PR.

## Review Focus

1. **v1 compatibility:** a stored version 1 snapshot is parsed/rendered by the v1 path, its checksum recomputes to the stored value, and the v1 PDF/text golden is byte-identical — Tasks 1, 3 and 4.
2. **The two waiting times and the no-work-time step:** both waits print separately; `firstActionAt` comes from a real signal and `Started —`/`First action —` never invent a start — Tasks 2 and 3.
3. **No money in the step assignment/results:** work/parts/results/notes carry no `Rp`; the cost table filters empty rows/columns, prints the stooring area, the `Total only` category and the total — Tasks 2 and 4.
4. **Conditional placement, cap states and forbidden strings:** placement only on the Part Replacement step with a snapshot; empty caps show `—` with the exact text and signature area; no instructional string prints — Tasks 1 and 2.
5. **Page fit and print:** the normal v2 is one A4 page, the 30-cost-line maximal fixture continues with Page x of y and no cut, the page numbers print, the step rows/approval block never split, the footer is `Template v2` — Tasks 4 and 5.

---

### Task 1: Shared v1/v2 document model, versioned parser/renderer/checksum, v2 template/CSS and fixtures

**Files:** modify `packages/shared/src/schemas/documents.ts` (+`documents.test.ts`), `packages/shared/src/documents/spk-document.ts`, `packages/shared/src/documents/spk-document.fixture.ts`, `packages/shared/src/index.ts` exports.

**Interfaces (Produces):** `SpkDocumentSchemaV1`/`SpkDocumentV1` (the current shape), `SpkDocumentSchemaV2`/`SpkDocumentV2` (step `work`, `parts`, `notes`, `firstActionAt`, per-step `placement`; no global placement; the two waits; the summary without the creation-approver line), `documentSchemaFor(version)` / `parseStoredDocument(snapshot, version)`, `SPK_DOCUMENT_TEMPLATE_VERSION = 2`, `SPK_DOCUMENT_TEMPLATE_VERSIONS`, `renderSpkDocument(model, version)`, `SPK_DOCUMENT_CSS_V2` (v1 CSS untouched), `canonicalDocumentJson(model, version)`, the v1 fixtures unchanged and `normalDocumentV2Fixture`/`maximalDocumentV2Fixture` (non-monetary; 30 cost-bearing lines).

- [ ] Step 1: tests — `REQ-SPKD-008` the two waiting times and `Started —`/`firstActionAt`; `DEC-173` the step assignment (work from labels/details, parts without money, results, notes, attachments), the cost filter and `Total only` row, the conditional placement, the bottom two-column approval block and the empty-cap states; `DEC-174` the versioned dispatch (v1 render still matches the v1 golden text, v1 canonical/checksum stable), footer `Template v2`, no forbidden string, no `Rp` in the step block, h2/h3 and the signature-area/alt rules; the maximal v2 fixture has 30 cost-bearing lines.
- [ ] Step 2: `pnpm --filter @bmi/shared test` → FAIL. Step 3: implement. Step 4: PASS, coverage kept.
- [ ] Step 5: commit `feat(shared): versioned SPK document v2 template [TASK-216, REQ-SPKD-008, DEC-173, DEC-174]`.

### Task 2: Document source and v2 model (work, parts, notes, first action, placement, cost filter)

**Files:** modify `apps/api/src/ports/spk-documents.ts`, `apps/api/src/infra/db/spk-document-source.ts`, `apps/api/src/core/spk/spk-document-model.ts` (+`spk-document-model.spec.ts`), `apps/api/src/core/spk/spk-document-times.ts` (+`spk-document-times.spec.ts`); add the source/model cases to `apps/api/test/integration/spk/spk-document.test.ts`.

**Interfaces (Produces):** `DocumentStepSource` gains the module `creationSchema` labels, the `partLines` (`part_name`/tyre size, qty; no price) and the step's attachment/part times for `firstActionAt`; `DocumentStep` gains `work`, `parts`, `notes`, `firstActionAt` and `placement`; `buildSpkDocument` builds v2; `documentStepTimes` returns `firstActionAt` and the no-work waiting-to-start uses it (fallback Open→Submit/now).

- [ ] Step 1: tests — `REQ-SPKD-002` the work rows use only `step_config.details` values and the creation-schema labels; `REQ-SPKD-008` two waits and `firstActionAt`; `DEC-173` the `spk_parts` lines carry no price; the notes come from the time events; the placement attaches only to the Part Replacement step; the cost filter and `Total only`; the stooring area is `—` (no `stooring_rates` query); `DEC-174` no money in the step assignment/results.
- [ ] Step 2–4: RED, implement, GREEN (`TZ=UTC pnpm --filter @bmi/api test:int -t "REQ-SPKD|DEC-173|DEC-174"` plus the unit suites); the TASK-212 suites stay green; `pnpm check:layers` → 0.
- [ ] Step 5: commit `feat(spk): v2 document source and model [TASK-216, REQ-SPKD-002, REQ-SPKD-008, DEC-173, DEC-174]`.

### Task 3: Versioned checksum, freeze v2 and Completed read

**Files:** modify `apps/api/src/core/spk/spk-document-checksum.ts` (+`.spec.ts`), `apps/api/src/core/spk/spk-document-service.ts`, `apps/api/src/infra/db/completion-effects.ts`, `apps/api/src/core/spk/spk-document-pdf-service.ts` (stored version), `apps/api/test/integration/spk/spk-document-snapshot.test.ts`, `apps/api/test/integration/spk/spk-document-routes.test.ts`, `apps/api/test/integration/spk/document-harness.ts`, `apps/api/test/integration/db/migration-0021.test.ts` (the fixture stays a valid v1 row).

- [ ] Step 1: tests — `DEC-174 [B1]` a new completion writes `template_version = 2` and a v2 checksum; a stored v1 row reads its v1 snapshot, renders the v1 layout and recomputes the stored checksum; the Completed read uses the stored version; the freeze rollback and the trigger stay; the route response reports the stored version; v1 is never rewritten.
- [ ] Step 2–4: RED, implement, GREEN; `pnpm check:layers`.
- [ ] Step 5: commit `feat(spk): versioned checksum and v2 snapshot [TASK-216, REQ-SPKD-003, DEC-174]`.

### Task 4: PDF goldens (v1 and v2 normal/maximal) and print rules

**Files:** modify `apps/api/test/integration/spk/spk-document-pdf.test.ts`; keep `apps/api/test/fixtures/spk-document/{normal.json,maximal.json,golden.json,normal.pdf}` (v1) unchanged and add the v2 normal/maximal fixtures and PDFs; the shared CSS from Task 1 carries the page-number/break-inside/footer v2 rules.

- [ ] Step 1: tests — the v1 golden still matches (text/page count/hash); the v2 normal is one A4 page and prints the two waits, the filtered cost table, the bottom approval block and `Template v2`; the v2 maximal (30 cost-bearing lines) continues with Page x of y and every value present; the page numbers print; the step rows/approval block do not split; no forbidden string and no `Rp` in the step assignment.
- [ ] Step 2–4: RED, implement/regenerate the v2 goldens, GREEN; the queue path stays covered by the Redis-backed CI test.
- [ ] Step 5: commit `test(spk): v1/v2 PDF goldens and print rules [TASK-216, REQ-SPKD-001, DEC-173, DEC-174]`.

### Task 5: E2E `spk-document`, seeds and web regression

**Files:** modify `apps/web/e2e/spk-document.spec.ts`, `apps/api/src/infra/db/trial/trial-seed.ts`, `apps/api/src/infra/db/seed-completed-document.ts`, `apps/api/src/infra/db/e2e-database-cli.ts`, `apps/api/test/integration/trial/trial-seed.test.ts`, `apps/web/components/spk/spk-document.test.tsx` (the version metadata/HTML assertions); the routes/page need no new code.

- [ ] Step 1: tests — `DEC-173` the E2E opens the v2 document from SPKDetail, SPKDetailVerify, SPKRejected, CompletionReview and CancelSPK: the step assignment, the two waits, the no-money step block, the filtered cost table, the bottom approval block, `Template v2`, the checksum, Print; the trial/e2e seeds freeze v2; a stored v1 snapshot still opens in the v1 layout (the snapshot test); the regression specs of the touched screens.
- [ ] Step 2: build, run with `E2E_SERVER_START_MS=300000` → FAIL. Step 3: implement the seeds/assertions. Step 4: GREEN; the `spk-document` spec and the regression (`spk-detail`, `completion`, `approvals`, `users`) pass.
- [ ] Step 5: commit `test(e2e): v2 SPK document and seeds [TASK-216, REQ-SPKD-001, DEC-174]`.

### Task 6: Gates, final whole-branch review, QA and evidence

- [ ] `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test`, `TZ=UTC pnpm --filter @bmi/api test:int`, `pnpm e2e`, `pnpm check:layers`, `pnpm check:secrets`, `node specs/tools/check-coverage.mjs --tests` → Coverage OK; `pnpm gen:client && pnpm check:client` → 0 (no route change, but run it).
- [ ] A fresh read-only whole-branch review against the Review Focus and DEC-173/174; fix Critical/Important test-first, list deferred minors.
- [ ] QA at 1440×900 on `bmi_trial`: the Not final and Completed document, Print, the PDF, the v2 footer/two waits/cost filter/approval block against the revised artboard; the regression of SPKDocument, SPKDetail, SPKDetailVerify, SPKRejected, CompletionReview, CancelSPK, UsersRoles and AMAccountForm; a seeded v1 snapshot still renders the v1 layout.
- [ ] Extend `specs/evidence/TASK-216.tdd.md` (TDD RED/GREEN table, gates, known local-only failures, QA table, the v1/v2 goldens, the TASK-214 addendum); `tasks.source.mjs` done → build-tasks; CONTEXT row 68 updated with the implementation results; AGENT_LOG with the workflow audit; commit `docs(spec): TASK-216 evidence and session log [TASK-216]`; push; stop before the PR.

## Self-check before the plan commit

- [x] Every DEC-173/174 clause and finding (B1–B6, S1–S11, N1–N7) is assigned to a task.
- [x] Every task is RED-first with one commit and its exact gates.
- [x] v1 compatibility (stored snapshot, stable checksum, unchanged v1 golden) has an explicit task and Review Focus.
- [x] No migration/§3/§9/permission change; the stooring area is a `—` seam until TASK-405.
- [x] The plan writes no implementation code and does not touch the TASK-214 PR.

**Plan approval gate:** the owner chooses **Native** or **Subagent** execution; no implementation starts before that approval.
