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

**Two proofs by mutation.** With a raw `sql` bound only the test that runs under `TZ=Asia/Jakarta` failed: an issue of 00:10 WIB went missing. With READ COMMITTED only the test of a receipt posted during the export failed. The code was restored both times.

## Gates (local)

| Gate | Result |
| --- | --- |
| build, typecheck, lint, format, layers, secrets, client | OK |
| unit and component | shared 605, API 400, web 572, all passed |
| API integration | 846 passed, 11 failed, 1 skipped (S3). BR-10 `identity-schema` and NFR-14 `real-transactions` are known local-only failures. The 8 queue tests passed in a second run with the Redis of WSL awake. One old test expected the actions of Inventory without `export`; it was adapted (§5.41) and passed |
| E2E, full | 64 passed (database session in UTC, because of the known time zone defect of the Audit log) |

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

## Rulings made while building

- The test "latest 10 of 12" moved from the gateway to the page of the route, because the old reader is gone.
- The client functions live in `partsApi`; there is no separate file.
- No helper for plain numbers: `Number()` gives the cell, and its text the CSV.
- Page and panel are one commit, because the page opens the panel.
- Another part, period or page size shows "Loading…" shortly, so that no late answer appears under another part.
- Another part replaces the browser address; Back leaves the page.
- Two old web tests expected no tab Stock card; now they expect it, and still no Tyres or Stock opname.

## Not verified

- BR-10 and NFR-14 locally; they must pass in CI.
- Contrast, 200% zoom and a real screen reader.
- The files in Excel itself: they were read with ExcelJS and as text.
- Follow-up outside this task: the date check of the Audit log accepts `2026-13-01` and answers 500.

## Workflow audit (WORKFLOW_STANDARDS §1 step 20)

Done: owner questions and DEC before code, artboards, design note reviewed independently before its approval, plan approved, TDD, gates, artboard comparison, records. Skills used: superpowers writing-plans, executing-plans, test-driven-development. Different: page and panel were tested and built in one step.
