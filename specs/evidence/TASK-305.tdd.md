# TASK-305 Reorder point and low stock alert

REQ-INV-009, REQ-NTF-005; FLW-WHM-03; DEC-125, DEC-177, DEC-178, DEC-181, DEC-182; high tier (INV).

Branch `feat/phase3-task305-low-stock-alert` from `main` fbd9932. Design note `specs/design.md` §5.42. Plan `docs/superpowers/plans/2026-12-15-task305-low-stock-alert.md`. No migration, no new table, column, route, screen or permission; no web screen source changed. The existing NotificationCenter of TASK-130 shows the alert.

## Owner decisions

- **DEC-181** (PRD v2.93): the answers asked one by one on 2026-12-15: every stock-reducing movement while the part is at or below its reorder point alerts; the movements are Goods Issue, a GR correction that reduces the quantity, a stock opname variance that reduces the stock, a receipt reversal and any later reducing document; reaching 0 still alerts; a raised reorder point or an activation that leaves the part low alerts; a new part starting at 0 sends none; every Setup → Live Go live sends once for the parts already low and Setup sends none; one notice per part and one per reducing movement of the same SKU; title `Low stock: <part name>`, body with the SKU, the quantity with its unit and the reorder point, link `/inventory/<id>`; the active Warehouse Managers get it in the app as kind `Alert`; the DashboardWarehouse Low example is corrected to Stock 5 · reorder point 5; one E2E step is added to FLW-WHM-03.
- **Design note §5.42, ADR-0002 review (2026-12-15):** approve with changes, 0 Critical, 7 Important, 7 Minor. The owner answered "Ya, terima semua" and accepted every finding and points (a) to (f). Recorded as **DEC-182** (PRD v2.94).
- **Design note §5.42:** approved by the owner on 2026-12-15 with "Ya, setujui".
- **Plan:** approved on 2026-12-15 with "Ya, setujui (Native)".
- **Final whole-branch review (2026-12-16):** approve with fixes, 0 Critical, 1 Important, 5 Minor (I-1, M2 to M6). All are worked in; the fixes and the decisions are below.

## What was built

- **`packages/shared`:** `lowStockNotice({ id, name, sku, quantity, unit, reorderPoint })` returns the title, body and link; the unit always prints through `unitLabel` (pcs included, `m²`, `cm²`) and the numbers use NFR-09. It calls `formatNumber`, not JavaScript arithmetic.
- **API core (`core/inventory/low-stock.ts`):** `LowStockAlert` implements `LowStockAlerts` with three gateways from the same unit of work: the notification gateway, the system-mode reader and the low-stock gateway. It reads the mode itself (`FOR SHARE`), so nothing is sent in Setup, reads the recipients once per operation, and sends one notice per event:
  - movements: `low-stock:card:<stockCardId>`, one per card-writing movement whose quantity falls and leaves the part at or below the reorder point (`isBelowReorder`), with the quantity after the movement;
  - a part write: `low-stock:part:<id>:<new version>`;
  - Go live: `low-stock:go-live:<auditId>:<sku>`.
  `NoLowStockAlert` is the no-op of the seeds and of tests that do not test the alert.
- **Ledger (`core/inventory/stock-ledger.ts`):** `StockPosition` now carries the part id, name and reorder point under the same `FOR NO KEY UPDATE` lock; `insertCards` returns the card ids in the order the cards were written (one by one, so each movement owns its id). `StockLedger.post` raises the events after the cards and positions are written. All direct callers and test harnesses pass a `LowStockAlerts` (`NoLowStockAlert` where the test does not test the alert).
- **Part writes (`core/inventory/part-service.ts`):** after an update that raises the stored reorder point, or after an activation, the notice is raised with the after row and its new version; create, deactivate, lowered/equal reorder point and other-field edits send nothing.
- **Go live (`core/iam/system-mode-service.ts`, `infra/db/system-mode-gateways.ts`):** the switch locks the `system_mode` row `FOR UPDATE`, writes the audit record and calls `LowStockAlert.goLive(auditId)`. The sweep asks `DrizzleLowStockGateway.activeParts()` for the active, not deleted parts and filters them with `isBelowReorder` itself. The alert's shared read and the switch's exclusive read both insert the row as `Setup` with `INSERT ... ON CONFLICT DO NOTHING` before locking it (final review I-1), so a fresh database serializes through the unique key.
- **Seeds:** `seedPart` and the trial seed's receipt/correction gateways use `NoLowStockAlert`; both seeds write `Live` directly and leave no notification. The trial seed test checks `TRL-BRK-07` (2 set, reorder point 3) and `TRL-CLT-02` (0, reorder point 1) are low with no notice; the E2E seed CLI fails if a notification exists after seeding. `E2E-GR-01` in the E2E seed gets reorder point 2.
- **E2E:** the existing FLW-WHM-03 `AC-INV-002` test now clicks the bell after the correction, finds the notice by its title `Low stock: Air filter E2E` **and** its body `SKU: E2E-GR-01 · Quantity: 2 pcs · Reorder point: 2 pcs`, opens `/inventory/<id>` and sees `Air filter E2E`. The title+body filter is needed because other specs' Go live sweeps leave older notices with the same title. FLW-WHM-04 keeps its assertions; its activation now raises a notice as a side effect of DEC-181 (4).
- **Docs:** `docs/prd/flows.md` FLW-WHM-03 and `specs/tdd-user-journeys.md` carry the same low-stock step. `specs/design.md` §5.42 records the approved note and the final review changes.

## TDD (RED, then GREEN)

| Part | RED | GREEN |
| --- | --- | --- |
| Shared `lowStockNotice` | Missing export; the 4 new tests failed | 4 passed; shared 613 passed |
| E2E FLW-WHM-03 new step | The notice `Low stock: Air filter E2E` was not found (1 passed, 1 failed, 2 did not run) | Targeted FLW-WHM-03/04 8 passed; full E2E 64 passed after the later selector fix |
| `LowStockAlert` and the ports (unit) | Module missing; no tests ran | 12 passed (13 after the M5 cycle test) |
| Ledger movement alert (integration) | `low-stock-gateways` module missing; the file could not load | 11 passed in the first run; 25 after part, Go live and I-1 tests |
| Part write and Go live tests | **Process note:** they were written before the code, but their separate RED run was not captured. They were first run after the code was in place and passed (the failures were test-setup errors: the BR-14 one-role rule and the session cut of back-to-setup, both fixed) | 32 passed in the focused run (low-stock 25 + system-mode 7) |
| Final review I-1: absent `system_mode` row | Both new two-connection tests failed: the alert was not blocked by Go live and Go live was not blocked by the movement; the second test then timed out because the first failure left transactions open | 2 passed after the Setup-insert serialization fix |
| Final review M5: low → above → down again | The unit test was added after the rule existed (it passed at once; it closes the claim of the note) | 13 unit tests passed |
| Final review M4: E2E selector | The full E2E showed 61 passed, 1 failed, 2 did not run: `getByText('Low stock: Air filter E2E')` matched more than one notice after Go live sweeps | The selector filters the correction's title and body; full E2E 64 passed |

- **Two-connection locks.** With the `system_mode` row present the alert waits for Go live's exclusive lock and Go live waits for the alert's shared lock, proved with `pg_blocking_pids`. The final-review tests repeat both orders starting with the row deleted. The fix: both reads insert the row as Setup with `ON CONFLICT DO NOTHING` before locking (first Go live + alert, or movement + Go live, serialize on the unique key).
- **Setup is silent.** A reducing movement, an OB and a part edit that raises the reorder point in Setup write no notice; only a Go live sweeps.
- **Recipients.** Both active Warehouse Manager accounts get one notice; the System Admin-only account and the Planner get none. BR-14 enforces one role per account (`uq_one_role_per_user`), so the ADR-0002 "dual-role" case cannot exist; the note, DEC-182 and the plan were corrected (M3).
- **One notice row, one InApp delivery.** Each stored notice has exactly one `notification_deliveries` row, channel `InApp`, status `Sent`; no `Push` row. The rejected/retried requests add nothing (NFR-01).

## Gates (local)

| Gate | Result |
| --- | --- |
| build, typecheck, lint, format, layers, secrets, client | `pnpm build` 5/5 successful (before the final review); API build after the review passed; typecheck, lint, `format:check`, `check:layers`, `check:client`, `check:secrets` passed; the layer check found and fixed one reader cycle |
| unit and component | shared 613, API 413, web 585 (`--maxWorkers=2`), all passed |
| API integration, `_Verify_` `int "REQ-INV-009"` | 26 passed (25 low-stock + 1 trial seed), 860 skipped (UTC session) |
| API integration, focused regressions | 158 passed in 9 files (low-stock 23 at that time, stock-ledger 23, gr-correction 20, goods-receipt-post 18, parts 23, part-gateway 33, stock-cards 6, notifications 5, system-mode 7); after the final review, low-stock 25 + system-mode 7 = 32 passed; trial seed 11 passed |
| API integration, full | **Not completed locally.** The full `test:int` was stopped after about two hours because the migration test `step-time-0017` ran about 6,987 s and timed out on this slow disk; 22 files had completed. BR-10 `identity-schema` failed (known local-only). It remains for CI. |
| E2E | Full 64/64 passed (7.5 m) with `TZ=UTC` and the UTC database session, with the local `--timeout=120000`; the first cold sign-in of a spec can exceed the default 30 s on this disk. After the final review, FLW-WHM-03, FLW-WHM-04 and FLW-SA-08 (`setup-golive`) passed 9/9 with the same UTC session |
| Coverage | `node specs/tools/check-coverage.mjs --tests` after TASK-305 was marked done: Coverage OK (262 test files, 76 finished tasks) |
| CI (run 49655338556) | verify **SUCCESS** in 9m16s: shared 613, web 585, API integration 1304 passed / 1 skipped, E2E 64/64; PR #43 |

Known local-only: the full integration run and its migration timeout; BR-10 `identity-schema`; NFR-14 `real-transactions`; the 8 Redis queue tests (WSL/Redis was not reachable; E2E does not need it); the S3 contract skip; the web unit worker-start flake (the same suite passed with `--maxWorkers=2`); the first cold sign-in E2E timeout at the default 30 s. CI run 49655338556 ran the full suite green: API integration 1304 passed / 1 skipped (BR-10, NFR-14 and the 8 queue tests included; the S3 contract is the one skipped) and E2E 64/64; the local-only list above is what did not run or flaked on this machine.

## Artboard comparison (trial app, 1440 × 900)

The QA ran on the local trial `bmi_trial` through `pnpm trial` (Next dev on `http://localhost:3000`) after `pnpm trial:reset`, signed in as the Warehouse Manager. The trigger was the GR correction of `GR-TRIAL-0003` for `TRL-BRK-07` from 2 to 1 set; the bell then read `Notifications, 1 unread` and the notice was `Low stock: Brake lining rear`, body `SKU: TRL-BRK-07 · Quantity: 1 set · Reorder point: 3 set`.

| Screen / state | Built | Artboard / check |
| --- | --- | --- |
| Bell | Badge 1 on the bell in the header | Artboard's bell has no badge drawn; the shared shell is unchanged; the count is the state of C-03 |
| NotificationCenter, All, unread | Panel with All, Approvals, Steps, Alerts (count 1) and Schedule; title, body with SKU, quantity and reorder point, time and Unread pill | Matches the NotificationCenter artboard's panel layout, tabs, icons and row style; the artboard's sample notices differ |
| NotificationCenter, Alerts, unread | The same notice under Alerts, with the count on the tab | Matches the artboard's Alerts tab |
| Notice click | Marks it read and opens `/inventory/3` (Brake lining rear, Low, 1 set, reorder point 3 set) | The existing click-and-open of C-03 and the action map |
| NotificationCenter, All and Alerts, read | No Unread pill and no Alerts count after the click | Same panel; the read state is shown |
| Inventory | List with the corrected part at 1 set and Low; no source change | Unchanged screen |
| PartDetail | Opened from the notice and directly: Brake lining rear, Low, 1 set, 3 set, Rp 815.000, B-05 | Unchanged screen |
| Stock card | `TRL-BRK-07` shows the GRC `GRC-2612160002` (out 1 set, balance 1) and GR `GR-TRIAL-0003` (in 2 set, balance 2) | Unchanged screen |

No console error was reported by the browser. Screenshots: `D:/project/BMI Stooring System v2/.data/task305-qa/` (`01-inventory.png`, `02-bell.png`, `03-bell-button.png`, `04-notifications-all-unread.png`, `05-notifications-alerts-unread.png`, `06-partdetail-opened-from-notice.png`, `07-notifications-all-read.png`, `08-notifications-alerts-read.png`, `09-inventory-trl-brk-07.png`, `10-partdetail.png`, `11-stock-card.png`, `artboard-notification-center.png`). The temporary QA script was not committed. Inventory, PartDetail and Stock card were not edited by this task; a new pixel comparison of those three against their artboards was not made.

## Independent reviews (ADR-0002)

- **Design note §5.42**, in its own session, 2026-12-15: approve with changes; 0 Critical, 7 Important, 7 Minor. All findings and points (a) to (f) were accepted by the owner ("Ya, terima semua") and folded into the note and DEC-182. The design note was approved with "Ya, setujui" and the plan with "Ya, setujui (Native)".
- **Whole branch** (`a8b0bfe`), in its own session, 2026-12-16: approve with fixes; 0 Critical, 1 Important, 5 Minor.
  - **I-1, fixed test-first.** A fresh database has no `system_mode` row; the alert's `FOR SHARE` then locked nothing and read Setup while the switch's `INSERT ... ON CONFLICT DO NOTHING` was not committed, so an alert could be lost around the first Go live, and Go live's sweep could miss an uncommitted low movement. Now both the shared read and the exclusive switch insert the row as Setup with `ON CONFLICT DO NOTHING` before locking it, serializing the absent-row case through the unique key; two connection tests start with the row deleted in both orders.
  - **M2, done.** The note header records the approval date and "Ya, setujui".
  - **M3, done.** BR-14 gives an account one role, so the dual-role case cannot exist; §5.42 (Who gets it and Tests), PRD DEC-182 (7), the plan Review Focus and the tests say so; the tests check both active Warehouse Managers, the System Admin-only account and the Planner.
  - **M4, done.** §5.42 says the E2E finds the notice by its title and body, and why.
  - **M5, done.** A unit test covers low → above → down again with a new card key.
  - **M6, done.** `docs/prd/flows.md` and `specs/tdd-user-journeys.md` carry the same step.
  - **Process note, done.** This evidence states that the Part and Go-live tests were written before the code but their separate RED run was not captured; they passed in the combined run after implementation. The known local-only list is above.

## Rulings made while building

- **BR-14 (one role per account) makes the review's dual-role case impossible.** The design note was corrected after the ADR-0002 acceptance; the test checks both active Warehouse Managers and that the System Admin-only account and the Planner get none (not a second role, which the database refuses).
- **The E2E notice selector needs the body.** Go live sweeps of other specs create older notices with the title `Low stock: Air filter E2E` in the shared E2E database; the step filters the correction's title and its body. §5.42 records this (M4).
- **The test order of the Go live tests.** A `back-to-setup` revokes the non-admin sessions, so its test is last among the signed-in tests; the lock tests need no session. The low-stock integration file clears notifications before each test and resets the part limits before the Go live tests so their counts are their own.
- **Setup read creates the row.** The shared read also creates the `system_mode` row as Setup (final review I-1); this is an implementation detail of the approved note and is recorded in §5.42.
- **The final review's fixes are spec corrections, not a new owner decision.** No new DEC was needed; DEC-182 was corrected for the BR-14 and E2E wording and §5.42 carries a "Final review changes" paragraph.

## PR and merge

- PR **#43** ([https://github.com/hizzudin/BMI-STOORING-MANAGEMENT-SYSTEM-V2/pull/43](https://github.com/hizzudin/BMI-STOORING-MANAGEMENT-SYSTEM-V2/pull/43)) was opened on the owner's "Ya, buat PR", with the body modelled on PR #41.
- CI run **49655338556** (pull_request, head 2aae96f): verify **SUCCESS** in 9m16s; API integration 1304 passed / 1 skipped; E2E 64/64. The CI log shows the REQ-INV-009 test lines (for example "REQ-INV-009 a Go live raises the alert" and "REQ-INV-009 a GR correction that brings a part to its limit alerts each active Warehouse Manager once"). The E2E `github` reporter prints only dots and the summary on success, so the literal FLW-WHM-03 name does not appear there; the full 64-test suite includes its four tests, and the same spec passed 4/4 locally with the UTC database session.
- The owner answered "Ya, merge setelah hijau + record merge"; the PR was merged by **squash as `294f690`** on 2026-12-16, the remote feature branch was deleted, and this docs commit records the merge on `main`.

## Not verified

- The full API integration suite **locally**: the `step-time-0017` migration test timed out after about two hours; BR-10 `identity-schema` failed (known local-only); 22 files had completed. CI run 49655338556 ran the full suite green (API 1304 passed / 1 skipped).
- Locally: NFR-14 `real-transactions`; the 8 Redis queue tests (WSL/Redis was not reachable); the S3 contract skip; the web unit default worker-start flake (passed with `--maxWorkers=2`); the first cold sign-in E2E timeout at the default 30 s (passed with `--timeout=120000`). CI passed the first four of these (the S3 contract is the one skipped).
- A new pixel comparison of Inventory, PartDetail and Stock card against their artboards (no source change; QA screenshots show them normally).
- A production-build QA of the trial (the QA ran on the trial dev server); the E2E ran the production build.
- Contrast, 200% zoom and a real screen reader.

## Workflow audit (WORKFLOW_STANDARDS §1 step 20)

Done: owner answers asked one at a time; DEC-181/182; artboard correction; design note independently reviewed before approval; plan approved (Native); TDD with RED/GREEN for the shared notice, the E2E step, the alert core, the ledger, the final-review race tests and the E2E selector; gates; QA at 1440 × 900 on `bmi_trial`; evidence; records. Skills: test-driven-development, tdd-workflow, nestjs-expert, api-designer, fullstack-guardian, nestjs-patterns, backend-patterns, api-design, error-handling, test-master, react-testing, e2e-testing, browser-qa.

Different: the Part and Go-live tests were written before the code but their separate RED run was not captured (they passed in the combined run after implementation; the failures were test-setup errors); the full local integration run was not completed due to the local migration timeout; the QA ran on the trial dev server, not a production build; §5.42 and DEC-182 were corrected after the ADR-0002 acceptance for BR-14 and again at the final review (the owner had accepted the ADR-0002 findings; the final review was the lead's process). The task is marked done in `tasks.source.mjs`; PR #43 was merged by squash as `294f690` on 2026-12-16 after the green CI run 49655338556, and this docs commit records the merge on `main`. Next task: TASK-306 (not started).
