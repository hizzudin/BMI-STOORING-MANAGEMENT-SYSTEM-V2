# TASK-303 Goods Receipt and GR correction

REQ-INV-004, REQ-INV-005, AC-INV-001, AC-INV-002; FLW-WHM-03; TX-06, BR-12, DEC-12, DEC-177, DEC-179. High tier.

Branch `feat/phase3-task303-goods-receipt` from `main` 06dc706. Design note `specs/design.md` §5.40. Plan `docs/superpowers/plans/2026-12-13-task303-goods-receipt.md`. Migration 0024. No new permission.

## Owner decisions

- **DEC-179** (PRD v2.91): the eleven answers of 2026-12-13.
- **Design note §5.40:** approved on 2026-12-13 with "Ya, setujui", after an independent review in its own session.
- **Plan:** approved on 2026-12-13 with "Ya, setujui (Native)".

## What was built

- **`packages/shared`:** receipt rules and schemas.
- **API:** `GET` and `POST /goods-receipts`, `GET`, `PATCH` and delete of one receipt, post, and correction. `ReceiptService` and `CorrectionService` lock the document, its parts and the stock positions, and only then read the time. Every write is idempotent, versioned and audited.
- **Web:** GoodsReceipts, GoodsReceiptDetail, GoodsReceiptForm and GRCorrection; Inventory shows the tab and the button Goods Receipt.
- **Trial seed:** a posted receipt of two lines with one correction, and a draft.

## TDD (RED, then GREEN)

| Part | RED | GREEN |
| --- | --- | --- |
| Journey FLW-WHM-03 | Link "Goods Receipts" not found, on a build without the pages | 4 passed |
| Shared rules and schemas | Written first | shared 587 |
| Migration 0024 | 8 failed | 144 passed with the neighbouring suites |
| Receipts, posting and corrections in the API | Written first, seen failing in one run | integration 257, unit 391 |
| List and detail | Module missing; Inventory missed the link Goods Receipt | 92 passed |
| Form | Module missing | 73 passed |
| GR correction | Module missing | 111 passed |
| Trial receipts | 1 failed, no draft | 10 passed |

**Lock proof.** With the key-update lock on the part taken out and the clock read before the stock positions, exactly the four tests that name those rules failed: the time of posting, the time of a correction, and the two orders of a correction and an opname row. The code was restored.

## Gates (local)

| Gate | Result |
| --- | --- |
| build, typecheck, lint, format, layers, secrets, client, Kiro skills | OK |
| unit and component | shared 587, web 553, chassis map 129, mobile 7, api-client 2, all passed |
| API, unit and integration | 1213 passed, 10 failed, 1 skipped (S3). All 10 are known local-only failures: BR-10 `identity-schema`, NFR-14 `real-transactions` and 8 queue tests. With the Redis of WSL awake the 8 queue tests passed |
| E2E, full | 63 passed |

A first full E2E run is not counted: 30 failed, 19 passed. It started at 23:57 WIB. The local database session runs in WIB instead of UTC (the known NFR-14 failure), so from 17:00 WIB a new audit record lies on the next day and the Audit log did not show it. One spec stopped there and left the system in Setup, which refused every later sign-in. The same commit plus the style fixes passed 63 of 63 after midnight.

## Artboard comparison (production build, 1440 x 900, and 1024 x 768)

All four screens and Inventory were compared side by side with their artboards. A real picture was uploaded as the corrected invoice, with Redis and the file worker running, and opened from the detail. No console error, no 4xx or 5xx answer, no sideways scrolling.

Found and fixed (67eed09): figures in the fields were right-aligned, the cells of a row were not centred, the icon of a note shrank, and the print view kept a gap on the left. The browser could not upload with the filesystem storage: `STORAGE_PUBLIC_URL` now points at the web app in the E2E run and in `pnpm trial`, as §5.22 asks.

| Screen | Built | Artboard |
| --- | --- | --- |
| All | Notifications bell in the head, the document icon of the kit | Not drawn; a plain sheet icon |
| GoodsReceipts | The number is a link; page size and pages under the table | Plain text; not drawn |
| GoodsReceipts | No magnifier in the search field, as in Inventory | Magnifier |
| GRCorrection | A row with the file name, its state, Retry and Remove | Not drawn |
| GRCorrection | `· line N` when one part is on two lines (DEC-176) | Not drawn |

Files: `.data/task303-qa/` (not in the repository). The temporary Playwright spec was not committed.
