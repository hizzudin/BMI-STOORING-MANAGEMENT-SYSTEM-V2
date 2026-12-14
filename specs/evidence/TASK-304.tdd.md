# TASK-304 Stock card, documents-only stock changes, stock card export

REQ-INV-006, REQ-INV-007, REQ-INV-008; FLW-WHM-04; BR-06, DEC-74, DEC-177, DEC-178, DEC-180. High tier.

Branch `feat/phase3-task304-stock-card` from `main` 7d2ed0a. Design note `specs/design.md` §5.41. Plan `docs/superpowers/plans/2026-12-14-task304-stock-card.md`. No migration and no new permission.

## Owner decisions

- **DEC-180** (PRD v2.92): the six answers of 2026-12-14: xlsx and CSV without PDF; a Summary sheet and no sheet for a part without a movement; the two cost columns, off at first; every movement when no period is chosen; at most 10.000 movements; plain numbers in the CSV.
- **Design note §5.41:** approved on 2026-12-14 with "Ya, setujui", with points (a) to (f), after an independent review in its own session.
- **Plan:** approved on 2026-12-14 with "Ya, setujui (Native)".

## What was built

- **`packages/shared`:** the query of the stock card, the choices of an export, the WIB day bounds.
- **API:** `GET /parts/:id/stock-cards` in pages and periods, with SPK, vehicle and user; `GET /stock-cards/export` as xlsx and CSV. Parts, totals and rows are read in one REPEATABLE READ transaction, so a receipt posted in between is in all of the file or in none of it. Each export is a row in `export_logs`.
- **REQ-INV-006** was already enforced by TASK-301 and TASK-316. It is proved here: one writer of stock, a part request with a quantity, a direct UPDATE, a card without a document.
- **Shared export code:** CSV, spreadsheet, export log, and in the web app the behaviour of an export. The Audit log uses the same code; its files and its look did not change.
- **Web:** the tab Stock card, the panel Export stock card, Open stock card on Inventory and PartDetail.

## TDD (RED, then GREEN)

| Part | RED | GREEN |
| --- | --- | --- |
| Journey FLW-WHM-04 Stock card | Link "Stock card" not found | 4 passed |
| Shared rules and schemas | Module and functions missing | 27 passed |
| Several sheets in one workbook, moved export code | The writer took no list of sheets | unit 16, audit integration 21 passed |
| Stock card of a part | 6 of 6 failed | 6 passed; parts and part gateway 56 passed |
| Documents-only stock | 10 passed at once: the rule existed. A planted fault makes the scan fail | 10 passed |
| Table, sheet names, CSV | Module missing | 8 passed |
| Export | 10 of 10 failed | 10 passed |
| Page, panel, shared hook | Modules missing; 2 links Open stock card missing | 145 passed, with the untouched test of the Audit log |
| Branch review I-1: a date that does not exist | 3 of 3 new tests failed: no sentence, every movement asked for | 14 passed |
| Panel longer than the screen (720 px) | E2E: the button Close is outside the viewport | The panel scrolls; 64 passed |

**Two proofs by mutation.** With a raw `sql` bound only the test that runs under `TZ=Asia/Jakarta` failed: an issue of 00:10 WIB went missing. With READ COMMITTED only the test of a receipt posted during the export failed. The code was restored both times.

## Gates (local)

| Gate | Result |
| --- | --- |
| build, typecheck, lint, format, layers, secrets, client | OK |
| unit and component | shared 605, API 400, web 575, all passed |
| API integration | 846 passed, 11 failed, 1 skipped (S3). BR-10 `identity-schema` and NFR-14 `real-transactions` are known local-only failures. The 8 queue tests passed in a second run with the Redis of WSL awake. One old test expected the actions of Inventory without `export`; it was adapted (§5.41) and passed |
| E2E, full | 64 passed after the fixes of the branch review (database session in UTC, because of the known time zone defect of the Audit log). The journey of this task was then made stricter and passed again alone |

## Artboard comparison (production build, 1440 x 900)

StockCard and StockCardExport were compared side by side with their artboards, and ExportDialog of the Audit log was checked to be unchanged. Three gaps were fixed: the rack icon, and the spacing of the headings and of the note in the panel. One xlsx and one CSV were downloaded from the running app and read: opening 9, in 11, out 1, closing 19 for one part, the same in both files and on the page; 1250.5 L is a number in both.

| Screen | Built | Artboard |
| --- | --- | --- |
| All | Notifications bell in the head; no Parts and Tyres switch (Phase 5) and no tab Stock opname (TASK-310) | Bell not drawn; switch and tab drawn |
| StockCard | Pages under the table; "(inactive)" after the name of an inactive part | Not drawn |
| StockCardExport | A sentence while a type is off: the balances still count every type | Not drawn |
| StockCardExport | Check labels in the body text of the kit | Small bold text |

Screenshots: `.data/task304-qa/` (not in the repository). The temporary script was not committed.

## Independent reviews (ADR-0002)

**Design note §5.41**, in its own session, 2026-12-14: approve with changes; 0 critical, 2 important, 10 minor. All were worked in before the approval.

**Whole branch** (`7d2ed0a..c6843c9`), in its own session, 2026-12-14: ready with fixes; 0 critical, 1 important, 6 minor.

- **I-1, fixed test-first.** A date that does not exist, such as 31/11/2026, has no value in the browser and was read as "no date": the page listed every movement, and the file closed with the stock of today. Now the sentence shows, no request is sent and Export is off, on the page and in the panel. A date typed into an empty field sends no change, so the field is also read when it is left and on Enter. The journey proves it with real keys, in either order of day and month.
- **Found while proving I-1, fixed.** A side panel that is longer than the screen did not scroll, so its buttons could not be reached at 720 px. `.overlay.right > .panel` scrolls now, for every side panel.
- **M-6, fixed with I-1.** The panel refuses a From after the To before the request; tested.
- **Deferred:** M-1, the test "bounds as UTC" cannot fail for the fault that §5.41 names, only the tests under `TZ=Asia/Jakarta` do. M-2, the test of a direct UPDATE accepts any error. M-3, the scan for writers of stock misses a raw INSERT into `parts_catalog`; the trigger catches it. M-4, changing the rows per page loses the keyboard focus. M-5, on a slow line the select shows the old part until the server answers.

## Rulings made while building

- The test "latest 10 of 12" moved from the gateway to the page of the route, because the old reader is gone.
- The client functions live in `partsApi`; there is no separate file.
- No helper for plain numbers: `Number()` gives the cell, and its text the CSV.
- Page and panel are one commit, because the page opens the panel.
- Another part, period or page size shows "Loading…" shortly, so that no late answer appears under another part.
- Another part replaces the browser address; Back leaves the page.
- Two old web tests expected no tab Stock card; now they expect it, and still no Tyres or Stock opname.
- Export of the page is off while its period is refused; the sentence beside it says why.

## Not verified

- BR-10 and NFR-14 locally; they pass in CI (run 49340747757: API 1263 passed, 1 skipped; E2E 64 of 64).
- Contrast, 200% zoom and a real screen reader.
- The files in Excel itself: they were read with ExcelJS and as text.
- Follow-ups outside this task: the date check of the Audit log accepts `2026-13-01` and answers 500; its two dates and the expiry date of a Goods Receipt line may read a date that does not exist as no date, as in I-1 (not checked).

## Workflow audit (WORKFLOW_STANDARDS §1 step 20)

Done: owner questions and DEC before code, artboards, design note reviewed independently before its approval, plan approved, TDD, gates, artboard comparison, records. Skills used: superpowers writing-plans, executing-plans, test-driven-development. Different: page and panel were tested and built in one step.
