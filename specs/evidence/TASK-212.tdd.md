# TASK-212 SPK document

REQ-SPKD-001, REQ-SPKD-002, REQ-SPKD-003, REQ-SPKD-004, REQ-SPKD-005, REQ-SPKD-007, REQ-SPKD-008, REQ-REG-006, REQ-IAM-002; AC-REG-003, AC-IAM-004; BR-10; DEC-03, DEC-33, DEC-87, DEC-93, DEC-171, DEC-172; NFR-01, NFR-13, NFR-14; FLW-PLN-07.

Branch `feat/phase2-task212-spk-document`. Design note `specs/design.md` §5.36. Plan `docs/superpowers/plans/2026-12-09-task212-spk-document.md`. Base `main@6560790`.

## Owner questions (WORKFLOW_STANDARDS §1 step 10)

- **DEC-171** (PRD v2.83): the one printable, exportable, black-and-white A4 SPK document. The owner chose the system-generated cap (action, context, an empty wet-signature area, name, role, NIP, WIB time; the signature is written by hand), rejected the wet/online-signature proposal, chose the creation approver cap above the steps and the completion approver cap at the very bottom, no photos (DEC-33), no odometer/VIN/brand/model/year/axles/tyres/customer, the merged cost table including stooring/mobilisasi, the execution-time table with total working and lead time separate, the frozen snapshot, the checksum in the footer, the `users.nip` field and the NIP column on UsersRoles and the account form. The corrected `Design Artifact/spk/SPKDocument.html`, `access/AMAccountForm.html` and `access/UsersRoles.html` are committed.
- **DEC-172** (PRD v2.84): the owner accepted every finding of the ADR-0002 review (B1–B9, S1–S14, N1–N12). The review changes are folded into §5.36 and the implementation. The owner approved the design note ("Ya, setujui") and the plan ("Ya, setujui (Native)" / delegated execution).

## ADR-0002 review (critical/high tier, §8.4)

- **Design note:** independent agent review in a separate session, read only. Verdict: **approve with changes; 9 blocking, 14 should-fix, 12 nits**, every finding accepted as DEC-172 and folded into §5.36 "Review changes".
- **Main changes:** the `CompletionSectionSchema` v1 and `documentRows` module hook (B1); the tx-scoped freeze after `billCompletedSpk` (B2); the `PdfJobs` port, deterministic keys, idempotent head/adopt and the stored completed PDF (B3); the iframe `srcdoc` print (B4); the server-side checksum with `node:crypto` (B5); canonical JSON and no "Printed" time (B6); the NIP on the artboard (B7); `printBackground`/`preferCSSPageSize` and the Final bar (B8); the overflow rule and the maximal fixture (B9); the time rules (S1); the cost sources (S2); the NIP rules (S3); the empty creation cap (S4); the self marks and cap order (S5); the test list (S6); the CancelSPK link (S7); the Chromium toolchain (S8); the Drizzle definitions (S9); the PDF response union (S10); the trigger (S11); the read joins (S12); the sentences and headings (S13); the E2E (S14).
- **Owner approval:** the design note and the plan are approved; this evidence records the final review fixes and QA.

## Plan and execution

The plan was executed task by task with a ledger line per group.

| Commit | Change |
| --- | --- |
| `b0a5291`, `3309c2b`, `36bbddb`, `1132eb0` | DEC-171, the design note, its ADR-0002 changes (DEC-172) and the plan |
| `3bfeed8` | Shared document model/template, NIP and completion-section schemas |
| `4a63a58`, `b8ffb24` | Migration 0021 (`users.nip`, `spk_documents`), NIP account API, module `documentRows`, Drizzle |
| `f5c5057` | Document read service, pure times/costs/caps, checksum, AC-REG-003 |
| `edb918d` | Freeze the snapshot in TX-13, immutable caps, Completed read |
| `d73339c` | Document/PDF routes, PdfJobs, Chromium worker, storage, golden PDF |
| `ef5b640`, `afd3a9a` | SPK document page, iframe print, links, NIP form |
| `7b82065`, `0b558e5` | E2E `spk-document` plus the own seeds of the touched regressions |
| `fa7eabd`, `532ce77`, `0724636`, `120d2ef`, `01b1c1e` | Final-review fixes: Final bar, SPK-number cap context, nullable cap time, frozen-only Completed reads, seeded snapshots, real cap events, idempotent PDF/account saves, 202, NIP hint, a11y, polling timeout, spec debris |
| `104adeb`, `0572b73` | Static-check fixture name and the QA cap-bar/context/logo drift |
| `5b74112` | Lint: no non-null assertions in the new tests |

## TDD (RED, then GREEN)

| Suite | RED | GREEN |
| --- | --- | --- |
| Shared `schemas/documents.test.ts`, `documents/spk-document.ts` | the model/template/contracts missing | 462 passed (package) |
| Integration `db/migration-0021.test.ts`, `registry/module-contract.suite.ts`, `assignment-modules.test.ts` | the NIP columns, `spk_documents` trigger, `documentRows`, the legacy section | passed |
| Unit `core/spk/spk-document-model.spec.ts`, `spk-document-times.spec.ts`, `spk-document-checksum.spec.ts` | the model/times/checksum missing | 8 model, 5 times and 3 checksum tests passed |
| Integration `spk/spk-document.test.ts` (AC-REG-003, caps, costs, attachments, 403/404) | the read service missing | 7 passed |
| Integration `spk/spk-document-snapshot.test.ts` (TX-13, rollback, frozen read, I4, I5) | the freeze adapter missing | 6 passed |
| Integration `spk/spk-document-routes.test.ts` (GET/POST/status, NFR-01, 202, same-key 409, PDF 403, checksum 409) | the routes missing | 11 passed |
| Integration `spk/spk-document-pdf.test.ts` (golden one page/A4/text, maximal page count, worker write/adopt/recover, I5 footer) | the worker/golden missing | 7 passed |
| Integration `trial/trial-seed.test.ts` (C2/I4: frozen Completed row, every cap time, checksum) | the seed had no frozen row and no cap events | 8 passed |
| Integration `iam/accounts.test.ts` (NFR-01 account replay/409, NIP) | the account save had no Idempotency-Key | 19 passed |
| Web `spk-document.test.tsx` (iframe/print/checksum/PDF/403/poll timeout) | the page missing | 8 passed |
| Web `users-roles.test.tsx` (NIP column, hint, 409) | the NIP field missing | 12 passed |
| E2E `spk-document.spec.ts` | failed at the document link/page | 7 passed |
| Review fixes | C1/C2/I1–I5 had no test; the new assertions reproduced the review's failures before the fix (C1 no Final bar, C2 1970 cap, I1 no number, I2 wrong totals/Longest, I4 live fallback, I5 no round-trip checksum) | shared 462, API unit 247, web 452 |
| QA drift | the cap action/context wrapped and the BMI mark was missing | shared template test, golden PDF and E2E re-run |

## Gates (WORKFLOW_STANDARDS §4)

- **Build:** `pnpm build` passes (turbo, 5/5 tasks).
- **Typecheck and lint:** `pnpm typecheck` and `pnpm lint` pass (9/9 tasks each).
- **Format:** `pnpm format:check` passes.
- **Layers:** `pnpm check:layers` — no violations (675 modules, 2351 dependencies).
- **Client:** `pnpm gen:client` regenerated and committed; `pnpm check:client` passes.
- **Secrets:** `pnpm check:secrets` passes.
- **Spec coverage:** `node specs/tools/check-coverage.mjs --tests` — **Coverage OK** (262 REQ, 146 AC, 95 tables; 66 finished tasks).
- **Unit:** shared **462**, API **247**, web **452**, mobile **7**, api-client **2**; chassis-map **129** passes alone. The parallel `pnpm test` turbo run hit the known local Vitest fork-start timeout on the untouched chassis-map (`Timeout waiting for worker to respond`); the same suite passed 129/129 on its own rerun. CI runs the full `test:coverage`.
- **Integration, full local run (TZ=UTC):** **634 passed, 2 failed, 1 skipped**. The two failures are the known local-only list:
  - **BR-10** `db/identity-schema.test.ts` (a referenced account cannot be physically deleted; local schema identity behavior);
  - **NFR-14** `harness/real-transactions.test.ts` (the database session time zone is `Asia/Bangkok` locally, not UTC).
  The S3 storage contract test is skipped locally (MinIO in CI). The BullMQ/queue tests passed in this run with WSL Redis reachable.
- **E2E:** full `pnpm e2e` — **55 passed** (workers 1, `E2E_SERVER_START_MS=300000`), including `spk-document` 7 passed and the regression specs of SPKDetail, SPKDetailVerify, SPKRejected, CompletionReview, CancelSPK, UsersRoles and AMAccountForm.
- **Golden:** the normal fixture is one A4 page; the PDF text matches `golden.json`; the maximal fixture continues with Page x of y and no value cut; the Completed PDF footer prints the stored checksum (`I5`).
- **Left to CI:** the coverage gates and the S3/MinIO contract test; the known local-only failures are not counted as passed.

## QA against the artboards (bmi_trial, 1440 × 900)

`pnpm trial:reset` rebuilt `bmi_trial` with migration 0021 and the seed; the Completed trial SPK has its frozen `spk_documents` row and every cap time. The built API ran on 3001 against `bmi_trial`, `next start` on 3100, and the artboards on 4173.

Screenshots: `.data/task212-qa/` (untracked): `app-completed.png`, `app-notfinal.png`, `app-spk-rejected.png`, `app-completion-review-doc.png`, `app-cancel-spk-link.png`, `app-users-roles.png`, `app-account-form.png`, `artboard-spkdocument.png`, `artboard-usersroles.png`, `artboard-amaccountform.png`.

| Screen | What was compared | Result |
| --- | --- | --- |
| SPKDocument Completed | the black FINAL — COMPLETED ON bar, header, summary, cap columns, cost/execution/placement sections, completion cap, checksum | Match |
| SPKDocument Not final | the dashed NOT FINAL banner, the not-final checksum, the empty caps and the open step | Match |
| SPKDocument print | Print calls the iframe `contentWindow.print()` (observed in the browser) | Match |
| SPKDocument PDF | Download PDF returns a private signed link and a PDF (`application/pdf`) | Match |
| Cap layout | the artboard's action bar + context line and the decorative BMI mark | Drift fixed test first (`0572b73`): the action and context were wrapping in one bar; now the action is alone in the bar, the context under it, the BMI mark left, and the QA was re-run |
| SPKRejected | detail header and the SPK document link | Match |
| CompletionReview | the review screen and the "Open SPK document" link | Match |
| CancelSPK | the dialog and the page-header SPK document link | Match |
| UsersRoles | the NIP column and the account rows | Match |
| AMAccountForm | the NIP value and the hint "1-20 letters or digits, unique, required for a new account. The cap prints it." | Match |
| Regression | SPKDetail, SPKDetailVerify, SPKRejected, CompletionReview, CancelSPK, UsersRoles, AMAccountForm | Match via the E2E specs above |

The QA script checked 18 behaviours: the Final bar, the 8 uppercase hex checksum, no NOT FINAL banner, the completion cap, Print, the signed PDF, no console errors, the NOT FINAL banner and checksum, the SPKRejected link, CompletionReview's link, the Cancelled-page link, the NIP column, the NIP value and hint.

## Final whole-branch review

A fresh read-only reviewer read `6560790..0b558e5` (the whole branch) against the plan's Review Focus, the design note and the PRD.

- **Verdict:** approve with fixes — **2 CRITICAL, 6 IMPORTANT, 10 MINOR**.
- **Verified by the reviewer:** the golden, the layers, the unit suites, the template/Chromium path, the snapshot/trigger, the PDF recovery and the NIP.
- **Fixed test first (this pass):**
  - **C1:** the black `.spk-final` bar `FINAL — COMPLETED ON <WIB time>` when `!notFinal`, using the completion cap time; shared, golden and PDF assertions.
  - **C2:** `DocumentCap.at` nullable; a cap without its event prints `—` (no `1970-01-01`); the e2e/trial seeds write Start/Submit/Verify events and the executor columns only with them; the cap time is asserted.
  - **I1:** every cap context carries the SPK number (`Step n · SPK-…`, `Creation · SPK-…`, `Completion · SPK-…`); fixtures and golden updated.
  - **I2:** the normal fixture totals are the sums of its step cells, the lead is the first Open to the last Verify, `Longest` is the largest cell, and an invariant test protects both fixtures; `normal.json`, `normal.pdf`, `golden.json` and the shared fixture are regenerated.
  - **I3:** migration 0021 backfills `completion_section='{}'` to `{"rows":[]}` and the registry has a safe default for a legacy row; a legacy-row test proves the module list stays 200.
  - **I4:** the trial and e2e seeds write the frozen `spk_documents` row through the same pure builder/checksum; a Completed SPK without the row is refused (`This completed SPK has no frozen document.`) instead of a live fallback; the E2E opens the frozen Completed artifact.
  - **I5:** the snapshot test recomputes `documentChecksum(SpkDocumentSchema.parse(row.snapshot)) === row.checksum` after the JSONB round-trip; the frozen PDF footer prints the stored checksum.
  - **I6:** this evidence, the task `[x]`, CONTEXT row 64 and the AGENT_LOG row.
- **Minors fixed:** M1 `pdf_key` 300; M2 POST 202 (200 when ready) and the Idempotency-Key same-key/different-body 409 on the PDF and the account save; M3 the NIP hint; M4 `h1` number+title, `h2` sections and the signature-area role; M5 "Longest", one total row and a single dash; M6 dummy fixture identities and no placement snapshot; M7 the design debris removed; M8 `DocumentContext.actor` (`Actor | null`, null at the freeze); M9 the web 403, PDF 403 and checksum 409, the polling timeout and the E2E Print assertion; M10 the stored `approverRole` for the approval caps.
- **Deferred minors:** none.

## Rulings made while building

- A Completed SPK always has its `spk_documents` row; a missing row is a defect (500) and never a live document with a newly computed checksum.
- `DocumentContext.actor` is `Actor | null`: the live read passes the reader, the completion freeze builds the snapshot as the system. The design note records this.
- The PDF POST documents 202 as its OpenAPI default (queued/rendering) and answers 200 when the stored object is already ready; the signed link is refreshed on the status route.
- The account create/update now take an Idempotency-Key (NFR-01) and replay the same account and temporary password; the same key with another body is 409.
- A legacy `completion_section='{}'` is normalised by migration 0021 and by the registry gateway; the fixed local `bmi_trial` was rebuilt, not hand-edited.
- The typed document fixture carries its own dummy identities, a neutral module name (`Transport`) and no placement snapshot; it is not the artboard sample data (ADR-0001, N12).
- The cap action and context are two lines with the decorative BMI mark, matching the artboard; the golden PDF is regenerated.

## Skills

- **Not invoked one by one:** the ECC/Claude skills named on the `_Skill_` line (for example `ecc:tdd-workflow`, `ecc:verification-loop`, `ecc:api-design`, `nextjs-developer`). Their rules were followed through the project's own patterns and the workflow standards. The plan and the design note were the primary guides; the final-review pass used the test-first repair and the evidence-before-assertions discipline.
- **Available and used as a work practice:** the repository's plan-driven implementation, test-first repair, whole-branch review and QA-against-the-artboard workflow.
