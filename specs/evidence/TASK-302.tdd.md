# TASK-302 Parts master: add, edit, detail, deactivate

REQ-INV-001, REQ-INV-002, REQ-INV-003, AC-INV-005; FLW-WHM-04; DEC-177, DEC-178; NFR-01, NFR-03, NFR-08. High tier.

Branch `feat/phase3-task302-parts-master` from `main` 9d836d9. Design note `specs/design.md` §5.39. Plan `docs/superpowers/plans/2026-12-13-task302-parts-master.md`. No migration and no new permission.

## Owner decisions

- **DEC-178** (PRD v2.90): controls of later tasks are hidden; stock card rows and Used on with real data; Activate part; SKU, category and lock rules; what blocks a deactivation; reorder point 0 means none. An inactive part is also refused while a return to stock waits ("Tidak boleh").
- **Design note §5.39:** approved on 2026-12-13, after the independent review the owner asked for.
- **Plan:** approved on 2026-12-13 with "Ya, setujui (Native)".

## What was built

- **`packages/shared`:** part rules (SKU, category, status, reorder point), schemas, and the quantity and unit texts.
- **API:** `GET /parts`, `/parts/stock-cards`, `/parts/:id`, `POST /parts`, `PATCH /parts/:id`, `/deactivate`, `/activate`. `PartService` locks the part (`FOR UPDATE`), checks permission, then version, then SKU and unit lock or blockers. Every write is idempotent and audited.
- **Stock ledger:** a movement that brings an inactive part above 0 is refused (`InactivePart`).
- **Web:** Inventory, PartDetail, AddPart, PartEdit and the PartDeactivate dialog. The shared `DataTable` gained keyboard selection.
- **Trial seed:** five parts, with every status.

## TDD (RED, then GREEN)

| Part | RED | GREEN |
| --- | --- | --- |
| Journey FLW-WHM-04 | Failed at the missing heading Inventory | 3 passed |
| Shared rules and schemas | Written first | shared 552 |
| Ledger refuses an inactive part | 8 unit tests failed | unit 125, integration 23 |
| Part gateway and its locks | With `FOR NO KEY UPDATE` all 5 lock tests failed, 29 others passed | 34 passed |
| Routes, AC-INV-005 | 5 failed with "404 Cannot POST /parts" | 21 passed |
| List, detail and keyboard | Module missing; 2 kit tests failed | 39 passed |
| Add, edit, deactivate | Module missing | 34 passed |
| Trial parts | 1 failed, no parts | 9 passed |
| Review finding I-1 | With the lock taken out of `PartService`, 2 failed ("No connection waits for a lock") | 23 passed |

The two integration cases of the ledger ran only after the code; their unit cases were seen failing first.

## Gates (local)

| Gate | Result |
| --- | --- |
| build, typecheck, lint, format, layers, secrets, client, Kiro skills, coverage check | OK |
| unit | shared 558, api 388, api-client 2, web 493, all passed. In the full web run 3 of 58 files did not start in time (423 passed); alone they passed (70) |
| integration, full | 755 passed, 10 failed, 1 skipped (S3). All 10 are known local-only failures: BR-10 `identity-schema`, NFR-14 `real-transactions`, and 8 queue tests, because Redis in WSL cannot be reached from Windows |
| E2E, full | 59 passed |

## Artboard comparison (production build, 1440 x 900)

All five screens were compared side by side with their artboards. No console error, no 5xx answer, no sideways scrolling. Three differences were found and fixed (80e1f5d): a long part name pushed Status out of view, the cards stretched to the same height, and number headings were not right-aligned.

Differences that stay, accepted by the owner at the PR gate (2026-12-13, "Ya, buat PR"):

| Screen | Built | Artboard |
| --- | --- | --- |
| AddPart | Category starts at "Choose a category" | Starts at Filter |
| Inventory | Clock icon on the stock card | History icon |
| PartDetail | Document icon on Used on, as SPK in the menu | Clipboard icon |
| Inventory | Search and column filters of the shared table | Not drawn |
| PartEdit | The Inactive notice is at the top | At the bottom, as a second state |
| PartEdit | The notice also says why a part cannot be deactivated | Not drawn |

Hidden by DEC-178: Parts or Tyres, Goods Receipt, the tabs, Open stock card, part item type.

Files: `.data/task302-qa/` (not in the repository). The temporary Playwright spec was deleted.

## Independent reviews (ADR-0002, 2026-12-13)

**Design note §5.39.** A first read-only review found 12 points. A second one ran in its own session, as the owner asked: approve with changes; 0 critical, 3 important, 13 minor. All were worked in before the approval. The lock rules were tried on PostgreSQL.

**Whole branch, 9d836d9..80e1f5d**, in its own session, by reading only: **ready with fixes; 0 critical, 1 important, 5 minor**.

| # | Finding | Outcome |
| --- | --- | --- |
| I-1 | No test failed when `PartService` stopped locking the part | Two tests over HTTP with an uncommitted receipt line (74b54c7) |
| M-1 | With two spellings of one category, Edit part shows the first option for the second spelling | Deferred |
| M-2 | Rows of the shared table take focus only while something is selected (Vendors and three more lists) | Deferred |
| M-3 | The selected row may not be announced and has no focus ring of the design | Deferred |
| M-4 | The Planner E2E can pass before the page has answered; the 403 is covered in `parts.test.ts` | Deferred |
| M-5 | A blank reorder point is 0 in the form, but 400 in the API | Deferred |

## Rulings made while building

- A row of `GET /parts` has no `allowedActions`: what blocks a deactivation is known per part only.
- `infra/db/seed-part.ts` is shared by the E2E and trial seeds. The trial seed also has one issue, so Used on is filled.
- A refused deactivation closes the dialog and shows its sentence in the bottom bar.
- An address without a part number gets the sentence of the API.
- The summary figures are 22px as drawn; `DESIGN.md` is corrected.

## Not verified

- The queue tests, BR-10 and NFR-14 locally; CI is the check for them.
- `bmi_trial` was not reset, so it has no trial parts until the next `trial:reset`.

## Workflow audit (WORKFLOW_STANDARDS §1 step 20)

Done: owner questions and DEC before code, design note reviewed independently before its approval, plan approved, TDD, gates, independent review of the branch, records. Skills used: superpowers writing-plans, executing-plans, test-driven-development. Different: the first review of the note ran inside the author's session, so the owner asked for a second one in its own session.
