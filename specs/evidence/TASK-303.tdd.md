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
| Review finding I-1 | 3 failed: a change, two calls together and Sign out stayed at 401 | 12 passed |
| Review finding I-2 | 2 failed: `85,000` was accepted; then 1 failed: a saved price showed as `48000,125` | shared 12, web 61 passed |

**Lock proof.** With the key-update lock on the part taken out and the clock read before the stock positions, exactly the four tests that name those rules failed: the time of posting, the time of a correction, and the two orders of a correction and an opname row. The code was restored.

## Gates (local)

| Gate | Result |
| --- | --- |
| build, typecheck, lint, format, layers, secrets, client, Kiro skills | OK |
| unit and component | shared 587, web 553, chassis map 129, mobile 7, api-client 2, all passed |
| API, unit and integration | 1213 passed, 10 failed, 1 skipped (S3). All 10 are known local-only failures: BR-10 `identity-schema`, NFR-14 `real-transactions` and 8 queue tests. With the Redis of WSL awake the 8 queue tests passed |
| E2E, full | 63 passed |
| After the review fixes | lint, typecheck, layers OK; shared 590 and web 557 passed; E2E, full, 63 passed. The API code did not change, so its suite was not run again |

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

## Independent reviews (ADR-0002)

**Design note §5.40**, in its own session, 2026-12-13: approve with changes; 0 critical, 3 important, 6 minor. All were worked in before the approval.

**Whole branch, 06dc706..00d56f7**, in its own session, 2026-12-14, by reading only: **ready with fixes; 0 critical, 2 important, 13 minor**.

| # | Finding | Outcome |
| --- | --- | --- |
| I-1 | After 5 minutes on a page every change is refused with "Your session ended", and a reload loses what was typed. Older than this branch; it concerns the whole web app | Fixed here, as the owner chose (c25b422): `browserApi` renews once and sends the same request again. The journey drops the access cookie before Post receipt |
| I-2 | `85,000` was read as Rp 85 | Refused as a thousands separator (e415d1a) |
| M-1 | Fields stay editable while a request runs, and a change made then is dropped | Deferred |
| M-2 | Prices before and after are compared and shown with 2 decimals | Deferred |
| M-3 | A lost answer followed by an edit makes a second draft | Deferred |
| M-4 | The audit record of a correction names neither the line nor the file | Deferred |
| M-5 | Two lines of one part have the same labels, also for Remove | Deferred |
| M-6 | Some messages are not announced to a screen reader | Deferred |
| M-7 | The focus is lost after Remove file | Deferred |
| M-8 | The part search closes only with Escape or a choice | Deferred |
| M-9 | The present rack put back on a second line of the part is ignored | Deferred |
| M-10 | A future date is refused in the bottom bar, not at the field | Deferred |
| M-11 | The print view keeps Open file | Deferred |
| M-12 | The Planner E2E can pass before the page has answered; the API tests cover the 403 | Deferred |
| M-13 | Five cases without a test, none with a known defect | Deferred |

## Rulings made while building

- A write answers a short summary without file links, because the answer is stored under the idempotency key and a signed link in it would expire.
- The head, status and time of a posted receipt are saved in one versioned update.
- A file that cannot be attached to a correction is refused with 409 in the words of the step engine; a file uploaded as a photo is refused.
- Add part on the Goods Receipts page follows the capability `inventory.manage`.
- A typed rack equal to the rack of the part is no change.
- GR correction has its own file slot and waits for that file; taking the file away never posts by itself.
- Two lines of one part read `· line N` in Line to correct.
- The trial receipts are written by the services, so cards, numbers and audit records are real.
- The two counts read every 60 seconds never renew a session, so 30 minutes without activity still end it (NFR-05).
- The audit records keep the prices before and after, so a reader with `audit.view` sees them. No PRD rule hides them; the owner was told at the PR gate.

## Not verified

- BR-10 and NFR-14 locally; they pass in CI (run 49170908866: API 1229 passed, 1 skipped; E2E 63 of 63). The 8 queue tests passed here only with the Redis of WSL awake, and pass in CI.
- Contrast, 200% zoom and a real screen reader on the four screens.
- The print view after its last style fix.
- `bmi_trial` was not reset, so it has no trial receipts until the next `trial:reset`. The local trial has no Redis and no worker, so a file there ends at "Needs attention".

## Workflow audit (WORKFLOW_STANDARDS §1 step 20)

Done: owner questions and DEC before code, artboards, design note reviewed independently before its approval, plan approved, TDD, gates, artboard comparison with screenshots to the owner, independent review of the branch in its own session, records. Skills used: superpowers writing-plans, executing-plans, test-driven-development. Different: the tests of the two API tasks were written and seen failing in one run.
