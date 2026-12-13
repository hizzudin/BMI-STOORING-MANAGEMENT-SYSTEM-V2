# TASK-316 Stock ledger revision after the design review

BR-06, BR-07, DEC-176, DEC-177; TX-05, TX-06, TX-07; NFR-01, NFR-03, NFR-16. High tier.

Branch `feat/phase3-task316-stock-ledger-revision` from `main` 410ce1d. Design note `specs/design.md` §5.38. Plan `docs/superpowers/plans/2026-12-13-task316-stock-ledger-revision.md`. Backend only: no route, screen, permission or artboard.

## Owner decisions

- **DEC-177** (PRD v2.89): the answers to the design review of TASK-301, with "Hitung ulang dari awal" for the average cost. Point 9 ("Tolak"): a quantity correction is refused while an opname that counted the part is not approved yet, or was approved after the receipt. The document tasks TASK-303 and TASK-310 build that refusal.
- **Design note §5.38:** approved on 2026-12-13 with "Ya, setujui".
- **Plan:** approved on 2026-12-13 with "Ya, setujui (Native)", with the rule that units without a cost take the price of the next receipt.

## What was built

- **`packages/shared/src/quantity`:** the part units, `parseQuantity` (text with two decimals; whole for pcs and set) and `formatQuantity` (4, 2,5).
- **Migration `0023_stock_ledger_revision.sql`:** quantities as NUMERIC(10,2), the receipt and issue line on a stock card, the unit of a part.
- **`core/inventory/stock-replay.ts`:** the average cost recomputed from the cards of a part, with each receipt line as corrected.
- **`stock-movement.ts`, `stock-ledger.ts` and the gateway:** a correction (TX-06) and a reversal (TX-05) recompute the average; an opname (TX-07) applies its variance; new refusals `UnknownLine` and `NoCost`. The cards are read after the part lock.
- The SPK document and the completion review print quantities with `formatQuantity`.

## TDD (RED, then GREEN)

| Part | RED | GREEN |
| --- | --- | --- |
| Units and quantities | The module did not exist | 25 passed |
| Migration 0023 and decimals | 26 unit and 36 integration tests failed | unit 76; integration `db`, `inventory`, document and completion 166 passed, with the 2 known local-only failures |
| Replay | `stock-replay.js` did not exist | 97 passed in `src/core/inventory` |
| Corrections, reversals, opnames | 29 unit tests failed | 112 passed |
| The same in PostgreSQL | 10 failed, 17 passed on the code of 5c932d8 | 27 passed |
| Review finding I-1 | 3 failed: average 92.3077 and 101.5385 instead of 120.0000, and a surplus was not refused | 117 passed |

The integration tests of corrections, reversals and opnames were written after the code, while the database was busy. They were proved afterwards by running them on the old code (row 5).

**The test of movements at the same time was too weak at first.** With the cards read before the lock, all 27 tests still passed. The test now posts an issue and a receipt next to the correction, so the average depends on every card. With the cards read before the lock it fails (1 failed, 26 passed); with the right order 27 passed.

The two worked examples of DEC-177 give 103333.3333 and 87500.0000. Three seeds of 350 random movements compare the stored average with the replay after each movement.

## Gates (local)

| Gate | Result |
| --- | --- |
| build, typecheck, lint, format, layers, secrets, client, coverage check | OK |
| unit | shared 507, api 367, web 456, all passed. In the full web run 3 of 56 files did not start in time (386 passed); alone they passed (70) |
| integration, full, with Redis | 701 passed, 4 failed, 1 skipped (S3). BR-10 `identity-schema` is the known local-only failure. Three tests of `db/migrate.test.ts` timed out on this slow disk, as in TASK-301; the file is unchanged |
| E2E, full | 56 passed |

Integration and E2E ran with `TZ=UTC` and a UTC database session, because of the known audit-log time zone defect (a separate task).

## QA for the owner

There is no stock screen yet, so the screenshots come from the two screens that print part quantities, on the production build of the branch and the rebuilt `bmi_e2e`, at 1440 x 900 (1 run passed, no page error and no 5xx answer):

- Before any issue the SPK document shows no spare part and a total of Rp 0.
- After an issue of 2,5 L oil at Rp 100.000 and 4 filters at Rp 80.000 through the ledger, the document shows "Oli mesin QA × 2,5 · Filter oli QA × 4" and Rp 570.000. The completion review shows the same quantities, prices and total to the Supervisor.
- An issue of 1,5 pcs is refused.
- The first oil receipt is then corrected to Rp 120.000. The average cost in stock becomes 108571.4286 (7,5 at 120.000 and 10 at 100.000), and the SPK keeps Rp 570.000.

A script did the receipts, the issues, the part lines and the cost total of the SPK, because their screens are later tasks. The refusal and the average are read from the script, not from a screen. Files: `.data/task316-qa/` (not in the repository). The temporary Playwright spec was deleted.

## Independent reviews (ADR-0002, 2026-12-13)

**Design note §5.38, before the owner's approval.** One read-only agent on Opus 5.5: approve with changes; 1 blocking, 7 should-fix, 8 nits. All were worked into the note and the scopes of the later tasks.

**Whole branch, 410ce1d..fa832f7.** One read-only agent on Opus 5.5: **ready with fixes; 0 critical, 1 important, 2 minor**.

| # | Finding | Outcome |
| --- | --- | --- |
| I-1 | Units issued without a cost came back as a return at Rp 0 and pulled the average down | Fixed test-first (185f486); sentence added to §5.38 |
| M-1 | No test of one document that corrects two lines of one part | Test added; it passed at once |
| M-2 | §5.38 said that 0023 refuses every old stock card; it refuses GR, GRC, GI and GIR cards | Sentence corrected |

Not judged by the reviewer, and left to the document tasks: a return larger than its issue (TASK-308), and a receipt or issue that names a line of another part.

## Rulings made while building

- The migration tests of 0022 and 0023 share `harness/old-schema.ts`.
- The cards are also read for a receipt, issue or opname of a part whose average is 0, and `stock-ledger.spec.ts` tests through `StockLedger` on an in-memory gateway.

## Not verified

- A full local integration run without timeouts; CI is the check for it.
- The migration on staging data (no staging exists until Q-03). `bmi_trial` was not migrated in this task.

## Workflow audit (WORKFLOW_STANDARDS §1 step 20)

Done: owner questions and DEC before code, design note reviewed independently before its approval, plan approved, TDD, gates, independent review of the branch, records. Skills loaded: superpowers writing-plans, executing-plans, test-driven-development, requesting-code-review; ecc database-migrations, postgres-patterns, hexagonal-architecture. Different: the integration tests of the ledger came after the code (see TDD), and postgres-pro, database-optimizer and test-master were not loaded.
