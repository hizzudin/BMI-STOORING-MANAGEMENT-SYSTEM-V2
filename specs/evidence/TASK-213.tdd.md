# TASK-213 Master journey §6.9 on dummy modules

§6.9 `docs/prd/flows.md`; `specs/tdd-user-journeys.md` §2; REQ-SPK-004, AC-ENG-001, AC-ENG-002,
REQ-SPKD-001/003, T2, T3, T7, T11, T13; DEC-144 (the seeded `Dummy` row); no design note or
ADR-0002 (test-only, owner ruling Q4=A).

Branch `feat/phase2-task213-master-journey`. Plan
`docs/superpowers/plans/2026-12-10-task213-master-journey.md`. Base `main@19d97fc`.

## Owner questions (WORKFLOW_STANDARDS §1 step 10)

- **Q1 = B:** the dummy variant uses **3 Dummy steps**, mirroring the three execution steps of
  §6.9; only the existing `Dummy` module (DEC-144), no second dummy row.
- **Q2 = A:** the test builds its own vehicle and SPK every run; roles Planner, Supervisor,
  Mechanic; completion approved by the Supervisor (no GM account; §6.9 allows Supervisor or GM).
- **Q3 = A:** `apps/web/e2e/flows/golden-path-pm.spec.ts` (new `flows/` folder), one long test, one
  session per role.
- **Q4 = A:** no `specs/design.md` §5.x design note and no ADR-0002 review — test-only, no
  architecture, behaviour, §3 or §9 change. The plan records the ruling.
- **Q5 = A:** a real defect is recorded and reported; it is fixed in TASK-213 only if it blocks the
  journey and the PRD clearly requires the fix, otherwise a separate task. The audit-log timezone
  defect below is therefore **not** fixed here.

## Plan and execution

| Commit | Change |
| --- | --- |
| `8566ee8` | the plan (owner approved "Ya, setujui (Native)") |
| `128fa65` | plan clarification: the Completed SPK still shows read-only `View step` |
| `cf13a00` | the E2E spec, `apps/web/e2e/flows/golden-path-pm.spec.ts` |
| `51e709f` | final-review fixes I1, I2, M4, M5, M6, M7 (spec + plan) |
| `this commit` | evidence, task done/scope, CONTEXT row 66, AGENT_LOG |

## TDD (RED, then GREEN)

The spec is the deliverable; there is no product change to make red. The **first focused run
passed 1/1 (33.5 s)** on the default local database session: the engine already supported the
journey, so there is **no feature RED** and no fake RED (the plan's honest-RED clause). No defect
was found by the journey itself.

| Suite | First run | After the review fixes |
| --- | --- | --- |
| E2E focused `e2e/flows/golden-path-pm.spec.ts` | **1 passed** (33.5 s; no feature RED) | **1 passed** (31.4 s), `.data/task213-e2e/focused.json` (expected 1, unexpected 0, skipped 0, flaky 0), console `.data/task213-e2e/focused.txt` |
| E2E full `playwright test` | first full local run failed 28 (see the timezone defect; not the golden path) | **56 passed** (4.8 m), `.data/task213-e2e/full.json` (expected 56, unexpected 0, skipped 0, flaky 0), console `.data/task213-e2e/full.txt`; the golden path itself 17.3 s |

Commands (CI combination: `TZ=UTC` for the E2E/API processes **and** the UTC DB session; the review
asked for both, not the DB session alone):

```bash
TZ=UTC \
TEST_DATABASE_URL='postgres://bmi:bmi_local_dev@localhost:5432/bmi_dev?options=-c%20timezone%3DUTC' \
E2E_SERVER_START_MS=300000 \
pnpm --filter @bmi/web exec playwright test e2e/flows/golden-path-pm.spec.ts
# full:
TZ=UTC TEST_DATABASE_URL='...?options=-c%20timezone%3DUTC' E2E_SERVER_START_MS=300000 \
pnpm --filter @bmi/web exec playwright test
# integration:
TZ=UTC TEST_DATABASE_URL='postgres://bmi:bmi_local_dev@localhost:5432/bmi_dev' \
pnpm --filter @bmi/api test:int
```

## Gates (WORKFLOW_STANDARDS §4)

- **Build:** `pnpm build` passes (turbo 5/5, 3 m 1 s).
- **Typecheck and lint:** `pnpm typecheck` 9/9 and `pnpm lint` 9/9.
- **Format:** `pnpm format:check` passes.
- **Layers:** `pnpm check:layers` — no violations (677 modules, 2,355 dependencies).
- **Client:** `pnpm check:client` clean (no generated diff).
- **Secrets:** `pnpm check:secrets` passes.
- **Spec coverage:** `node specs/tools/check-coverage.mjs --tests` — **Coverage OK** (223 test
  files, 66 finished tasks; 262 REQ, 146 AC, 95 tables).
- **Unit:** shared **464**, API **247**, web **455**, mobile **7**, api-client **2**;
  chassis-map **129/129** alone. The parallel `pnpm test` turbo run hit the known local Vitest
  fork-start timeout on the untouched chassis-map; the suite passes on its own rerun.
- **Integration, full local run (`TZ=UTC`):** **626 passed, 10 failed, 1 skipped (637)**. All 10
  failures are the known local-only list; the S3 contract test is skipped locally:
  - **BR-10** `db/identity-schema.test.ts` (`23001` vs `23503`, the local schema identity
    behaviour);
  - **NFR-14** `harness/real-transactions.test.ts` (the DB session is `Asia/Bangkok`, not UTC);
  - **8 Redis queue tests** (Redis 6379 unreachable from Windows): `queue/bullmq-queue` 2,
    `queue/planner-approval-end-queue` 3, `queue/spk-document-queue` 3;
  - **1 S3 skip:** `storage/storage-contract.test.ts`.
- **E2E:** focused **1/1** and full **56/56**, both under `TZ=UTC` + the UTC DB session, with the
  reporter JSON/text kept in `.data/task213-e2e/`.
- **Left to CI:** the coverage gates and the S3/MinIO contract test; the known local-only
  failures are not counted as passed.

## §6.9 coverage (dummy variant)

| §6.9 step | Dummy variant | Covered |
| --- | --- | --- |
| 1. PM alert and Draft on DashboardPlanner | PM alert is TASK-607+; the test starts at Create SPK | out of scope |
| 2. Create from the alert, Submit (T1, T2) | Planner creates the SPK and its 3 Dummy steps on the Create SPK screen, Save draft, Submit | yes |
| 3. Approve creation (T3, AC-SPK-002) | Supervisor opens the Creation review and approves | yes |
| 4. Place on the schedule (AC-SCH-001) | Schedule is TASK-612/613 | out of scope |
| 5. Stock step (T7, AC-ENG-001) | Stock is TASK-306; Dummy step 1 exercises the engine | engine part yes |
| 6. Verify step 1 | Planner verifies step 1 while step 2 is Open | yes |
| 7. Mechanic Action and Part Replacement (T11) | Mechanic actions are TASK-402/508; Dummy steps 2–3 exercise T7/T11 | engine part yes |
| 8. Verify steps 2–3, request completion (AC-ENG-002) | Planner verifies both and requests completion | yes |
| 9. Approve completion (T13) | Supervisor approves in CompletionReview | yes |
| 10. Completed and the SPK document | Completed; the frozen document prints the caps and checksum | yes (REQ-SPKD-001/003) |
| The vehicle returns to Active | `CompletionEffects` is TASK-604 | out of scope |

The real-module journey is **TASK-617**. The test asserts the SPK **Completed** and the frozen
document, not the derived vehicle status (TASK-604).

## Final whole-branch review

A fresh, read-only reviewer read the whole branch (`19d97fc..51e709f`) against the plan's Review
Focus, the PRD and the task. Verdict: **approve with fixes — 0 CRITICAL, 3 IMPORTANT, 5 MINOR**
(report `.data/task213-final-review.md`, untracked).

- **I1** the completion approver cap was not actually asserted (the old line matched the creation
  summary). Fixed: the test asserts the `COMPLETION APPROVAL (AT THE VERY BOTTOM)` section and its
  `Completion · SPK-…` cap carrying `APPROVED`, `Budi E2E` and `Supervisor · NIP SPV002`.
- **I2** step 10 did not prove "the same document". Fixed: the test asserts the captured
  `spkNumber` and the captured 8-hex checksum in the Supervisor's iframe and meta, and the URL
  `/spk/<spkId>/document`.
- **I3** the evidence/bookkeeping was absent. Fixed by this file and the updates below.
- **M4** the read-only negative was partly tautological. Fixed: the test also asserts no `Pause`,
  `Resume`, `Return` on the Verified step page and no `Open step` for the Planner on the Completed
  SPK.
- **M5** plan-vs-spec assertion drift. Fixed: the plan table now names the exact assertions.
- **M6** the `Waiting to start since HH:MM:SS` regex can be date-prefixed across a WIB day. Fixed:
  the optional-date regex `^Waiting to start since (YYYY-MM-DD )?HH:MM:SS$`.
- **M7** pages were created outside `try`. Fixed: the pages are created inside the `try` and all
  are closed in `finally`.
- **M8** no retained reporter output. Fixed: `.data/task213-e2e/focused.json|txt` and
  `full.json|txt` hold the final runs.
- Re-run: focused **1/1**, full **56/56**.

## Defect found (pre-existing, local-only; not fixed — Q5=A)

The full local E2E run with the **default** database session (`Asia/Bangkok`) fails 28 tests in a
cascade; the golden path itself passes alone. Root cause:

- `audit_logs.at` (and `export_logs.at`) is `timestamp without time zone`. The app inserts `now()`
  in the **DB session timezone** (locally `Asia/Bangkok`), so a record made at 21:03 WIB is stored as
  `2026-12-10 21:03`. The audit log range's upper bound is `wibStart(addDays(to, 1))`, the UTC
  instant of the next WIB midnight (`2026-12-10T17:00:00Z`), compared as a `timestamp` (`17:00`).
  Records after **17:00 WIB** are therefore outside the range: the audit log shows "No audit
  record matches."
- The e2e seed writes `now() AT TIME ZONE 'UTC'`, while the app session writes `now()`; the two
  writers disagree under a non-UTC session.
- `apps/web/e2e/audit-log-flw-sa-06.spec.ts` has no `afterAll`/`try/finally` that returns the
  system to **Live**; when its assertion fails it leaves `system_mode = Setup`, and every later
  non-System-Admin sign-in is refused — the 28-test cascade.

CI (UTC) does not reproduce. The task's own tests pass with `TZ=UTC` + the UTC DB session. **Not
fixed in TASK-213** per Q5=A. Proposed separate task: make the audit range/columns timezone-safe
(`timestamptz`, or compare in UTC wall), align the e2e seed's time writes with the app session,
and add a `test.afterAll`/`finally` in `audit-log-flw-sa-06` that restores Live.

## Rulings made while building

- No feature RED: the first focused run passed; the engine already supported the journey. The spec
  is the deliverable, and the evidence records the pass rather than inventing a RED.
- The full local E2E uses the CI combination (`TZ=UTC` + the UTC DB session); the default local
  session exposes the pre-existing audit-log defect above and is not counted as passed.
- The rendered SPK document is a generated artifact: its sections and caps are asserted by their
  text and cap markup (not by app-UI CSS classes), and the same-document check uses the SPK number
  plus the checksum.
- The completion effects and the derived vehicle status stay with TASK-513/604/702; the real-module
  journey is TASK-617.

## Skills

- The ECC/Claude skills named on the `_Skill_` line were not invoked one by one. Their rules were
  followed through the repository's own E2E patterns, the plan, the test-first review repairs and
  the evidence-before-assertions discipline.
