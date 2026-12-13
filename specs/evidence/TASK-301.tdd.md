# TASK-301 Inventory migrations and the stock ledger function

BR-06, DEC-11, DEC-124, DEC-176; NFR-01, NFR-03, NFR-15, NFR-16; TX-03, TX-05, TX-06, TX-07, TX-18. High tier.

Branch `feat/phase3-task301-stock-ledger` from `main` 670ec01. Design note `specs/design.md` §5.37. Plan `docs/superpowers/plans/2026-12-12-task301-stock-ledger.md`. Backend only: no route, screen, permission or artboard.

## Owner decisions

- **DEC-176** (PRD v2.88): five questions answered one by one, about the costs of a correction, an opening balance and a stock card row.
- **Design note §5.37:** approved on 2026-12-12 with "Ya, setujui", including five points beyond DEC-176 and the corrected part lock of TX-03.
- **Plan:** approved as Native on 2026-12-12.

## What was built

- **Migration `0022_inventory.sql`:** 5 sequences, 11 tables, the references of `spk_parts.sku`, `spk_parts.goods_issue_item_id` and `spk_check_items.sku`, append-only `stock_cards`, and a deferred check that the stock and average cost of a part equal its last card at commit.
- **`core/inventory/stock-movement.ts`:** the pure calculation of one movement (GR, GRC, GI, GIR, SA, OB).
- **`core/inventory/stock-ledger.ts`** with `ports/stock-ledger.ts` and `infra/db/stock-ledger-gateway.ts`: `StockLedger.post`, the only writer of stock, average cost and cards, inside the caller's transaction.

## TDD (RED, then GREEN)

| Part | RED | GREEN |
| --- | --- | --- |
| Migration 0022 | 17 failed, 4 passed: the tables, sequences and references did not exist | 82 passed in 7 files, with drift, conventions and the suites that now need a catalog part |
| TX-18 exception | 1 failed: the unique index behind a foreign key was reported | same run |
| One movement | `Cannot find module './stock-movement.js'` | 45 passed |
| Posting a document | `Cannot find module '…/core/inventory/stock-ledger.js'`; then 2 failed, 10 passed with a plain `FOR UPDATE`: `deadlock detected` (40P01), and `updated_at` not set | 12 passed with `FOR NO KEY UPDATE` and `updated_at` |
| Review finding 2 (price with more than 4 decimals) | 1 failed, 47 passed: average `0.0000` instead of `0.0001` | 48 passed |

Tests that passed at once were proved by breaking the code and putting it back:

- The price correction counted against the stock after the change: 1 failed ("a new price reaches the stock before the quantity change").
- No row lock: 2 failed (both issues of the last units were posted; a receipt was lost).

## Gates (final code, local)

| Gate | Result |
| --- | --- |
| build, typecheck, lint, format, layers, secrets, coverage check | OK |
| client check | OK (run before the review fixes; no route or schema changed after it) |
| unit | api 298, shared 482, web 456, chassis-map 129, mobile 7, api-client 2, all passed. Web and chassis-map were run alone: in the full run some test workers did not start in time on this machine |
| `unit @bmi/api "stock ledger"` | 48 passed |
| `int "BR-06"` | `inventory-0022` 17 and `stock-ledger` 12 passed |
| integration, full, with Redis | 669 passed, 4 failed, 1 skipped (S3). BR-10 `identity-schema` is the known local-only failure. Three tests of `db/migrate.test.ts` timed out; that file is unchanged and passes alone (4 of 4) |
| E2E, full | 56 passed (run before the last commit, which changes one integration test only) |

Integration and E2E ran with `TZ=UTC` and a UTC database session, because of the known audit-log time zone defect (a separate task).

**A slow test found on the way.** Two full integration runs had timeouts of 180 s in `migrate.test.ts` and in the new test of migration 0022 on old rows. Measured alone, the first `CREATE`/`DROP DATABASE` took 41 to 46 s on this disk, and the new test added a second database. It now runs the migration files in a schema inside one transaction that is rolled back: 41 s became 1 s. `migrate.test.ts` still times out in a full local run: on the idle server one `DROP DATABASE` took 70 s, because it waits for a checkpoint on this disk, and that file does one for each test. CI must show it green.

## QA for the owner

The owner asked for QA evidence before the pull request. The task has no screen, so 11 warehouse scenarios ran on the built code and PostgreSQL (throwaway database `test_w1`, sample data) on 2026-12-12: **11 of 11 as expected**. They cover the moving average, rounding, a price correction, an issue above stock, a reversal, the opening balance, a stock opname, a refused line in a document, two issues of the last units at once, a direct stock change and a change of a stock card. Report with the stock cards: `.data/task301-qa/hasil-qa.html` (not in the repository), sent to the owner.

**Web screenshots.** The owner then asked for screenshots taken from the web. There is no stock screen yet, so the check used the screen that already prints the part lines this task links to the catalog: the SPK document. On the production build of the branch and the rebuilt `bmi_e2e`, at 1440 x 900, signed in as the Planner (1 run passed, no page error and no 5xx answer):

- Before any issue the SPK shows no spare part and a total of Rp 0.
- After two receipts (10 at Rp 80.000, 10 at Rp 100.000) and an issue of 4 through the ledger, it shows "Filter oli QA × 4" and Rp 360.000, 4 at the average of Rp 90.000.
- After the second receipt is corrected to Rp 120.000, the average cost in stock becomes Rp 102.500 and the SPK keeps Rp 360.000 (DEC-176, BR-07).

A script did the receipts, the issue, the part line and the cost total of the SPK, because their screens and the Stock step are TASK-303 and TASK-306. Files: `.data/task301-qa/web/` (not in the repository). The temporary Playwright spec was deleted.

## Independent review (ADR-0002)

One read-only agent reviewed 670ec01..b7742ad on 2026-12-12. It ran on Opus 5.5: the first start on Fable 5.2 stopped before any work because its usage credits were finished. It ran no tests. Result: **ready to merge with fixes; 0 critical, 0 important, 8 minor**.

| # | Finding | Outcome |
| --- | --- | --- |
| 1 | Two posts in one transaction break the SKU lock order | Rule added to §5.37 and the port: the caller first locks the SKUs of all its documents |
| 2 | A price with more than 4 decimals was averaged unrounded and saved rounded | Fixed test-first |
| 3 | A quantity or price too large for its column gives a database error | Not changed: the transaction rolls back; the limits belong to the input schemas of the document tasks (§5.37) |
| 4 | The AC-PTR-001 figures had no test | Test added |
| 5 | No test of a price change with a lower quantity | Test added and proved |
| 6 | Test names that start with an AC ID of a later task would satisfy its coverage gate | Renamed; AC-INV-001, AC-INV-006 and AC-STK-001 stay open for TASK-303, 311 and 307 |
| 7 | Which number a reversal card carries was unclear | §5.37 and the port: the number of the reversing `goods_issues` row, its own document |
| 8 | Wrong column name in a comment | Fixed |

The test of two issues at the same time had no fixed order, as the reviewer noted; the second issue now starts while the first is posted but not committed.

## Rulings made while building

- The pure function and the service are two small files, not one.
- A reference to a user has no index, as in the earlier migrations.
- The subject of commit c9913ad says "approve"; the approval line itself is in 4b59998. The history was not rewritten.

## Not verified

- A full local integration run without timeouts (see above); CI is the check for it.
- The migration on staging data (no staging exists until Q-03). `bmi_e2e` and `bmi_trial` hold no SKU rows, so nothing there blocks it. `bmi_trial` was not migrated in this task.

## Skills

Loaded: superpowers writing-plans, executing-plans, test-driven-development, requesting-code-review; ecc database-migrations, postgres-patterns, hexagonal-architecture. Not loaded: postgres-pro, database-optimizer, test-master, ecc:tdd-workflow (the superpowers TDD skill was used) and the always-on ecc skills; their rules were followed from WORKFLOW_STANDARDS. The UI and E2E skills of the _Skill_ line do not apply: no screen.

## Workflow audit (WORKFLOW_STANDARDS §1 step 20)

Done: claim by branch, owner questions and DEC before code, design note and plan approved, TDD, gates, independent review, records. Different: the skills named above were not loaded, and the review did not run on the most capable model.

## Independent review of the design note, after the merge (ADR-0002, 2026-12-13)

The design note §5.37 was approved by the owner and built without an independent review: ADR-0002 asks for one only on ENG and REG notes. The owner was not told this at the approval and asked for the review afterwards. One read-only agent (`ecc:architect` on Opus 5.5) reviewed the note, DEC-176 and the merged code on `main`. It ran no tests. Result: **approve with changes; 3 blocking, 6 should-fix, 7 nits**.

| Finding | Checked by the author | Outcome |
| --- | --- | --- |
| B1 a correction re-prices units that were already issued | Confirmed by running the merged `applyMovement`: 10 @ 200, issue 9, 10 @ 100, corrected to 100 gives 18.1818; a typing error of 1.000.000 stays at 181.818,1818 | DEC-177 (1), TASK-316 |
| B2 a reversal has no state for returned or cancelled | Confirmed in 0022 | scope of TASK-308 |
| B3 parts of a cancelled SPK: no link to the purchase line, no not-kept reason, whole numbers only, vendor and invoice required | Confirmed in 0022 | DEC-177 (6), (7); TASK-316 and the scope of TASK-313 |
| S1 a reversal after a price correction brings the old price back | Confirmed: 460.000 instead of 100.000 | DEC-177 (2), TASK-316 |
| S2 a correction larger than what its lot holds | Confirmed against TX-25 | DEC-177 (3), scope of TASK-315 |
| S3 drafts refused by the database | Confirmed for the opname reason, `physical_qty` and `gr_corrections` | DEC-177 (8), scope of TASK-310 |
| S4 no submit time of an opname | Confirmed in 0022 | scope of TASK-310 |
| S5 stock that moves between count and approval | Confirmed in the old TX-07 | DEC-177 (4), TASK-316 |
| S6 a surplus of a part without a cost enters at 0 | Confirmed by running the code | DEC-177 (5), TASK-316 |
| N1, N2, N3, N5, N6, N7 | N1, N3 and N7 read in the files; the others taken from the report | scopes of TASK-309, 303, 304, 312 and 308; TX-03 corrected |
| N4 a unit cost on an opname line switches off the reason check | Read in 0022 | open: the service of TASK-310 refuses it |
