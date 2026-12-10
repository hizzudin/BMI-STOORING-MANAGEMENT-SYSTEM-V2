# TASK-213 Master journey §6.9 on dummy modules — Implementation Plan

> **For agentic workers:** use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task by task. Steps use checkbox (`- [ ]`)
> syntax for tracking. **No test or code is written until the owner approves this plan and chooses
> Native or Subagent execution.**

**Goal:** Prove the assignment engine end to end before any real module: one Playwright test runs a
PM service from Create SPK through creation approval, three Dummy steps, verification, completion
approval and the completed SPK document, with one browser session per role. This is the **dummy
variant** of `docs/prd/flows.md` §6.9; the real-module version is TASK-617.

**Architecture:** Test-only. One E2E spec, `apps/web/e2e/flows/golden-path-pm.spec.ts`, under the
existing Playwright project (`testDir: './e2e'`, `workers: 1`, production build, API on 3001 against
`bmi_e2e`, web on 3100). No production code, route, schema, permission, control, migration or seed
change. The spec builds its own data through the existing `addVehicle` API helper and the Create SPK
screen, and uses the `Dummy` module row the e2e seed already registers (DEC-144). One
`browser.newPage()` per role (Planner, Supervisor, Mechanic), each signed in once; the default
`page` fixture is unused. App selectors are role/accessible-name based (`specs/tdd-user-journeys.md`
§0.1), never CSS classes; the generated SPK document is asserted by its own text (the section
headings and cap lines) and its cap markup, since it is a rendered artifact, not the app UI.
Artboards are not imported or parsed.

**Tech Stack:** Playwright E2E (TypeScript), the existing e2e accounts and helpers (`accounts.ts`,
`spk-helpers.ts`), the existing Vitest/CI gates.

**Spec:** `docs/prd/flows.md` §6.9; `specs/tdd-user-journeys.md` §2 (the master journey and its file
name); `specs/tasks.md` TASK-213; PRD §8.3 (the engine is built and tested first on a dummy module);
DEC-144 (the dummy row is seeded only by the tests); `specs/design.md` §5.34 (completion), §5.35
(step banner/cards), §5.36 (SPK document); the existing specs `create-spk.spec.ts`,
`approvals-flw-apr-01.spec.ts`, `steps-flw-mec-07.spec.ts`, `steps-flw-pln-05.spec.ts`,
`completion-flw-pln-07.spec.ts`, `completion-flw-apr-03.spec.ts`, `spk-document.spec.ts`; the e2e
seed `apps/api/src/infra/db/e2e-database-cli.ts`.

**Owner rulings (Gate 1, 2026-12-10):**

- **Q1 = B:** 3 Dummy steps, mirroring the three execution steps of §6.9; only the existing `Dummy`
  module, no second dummy row.
- **Q2 = A:** the test builds its own vehicle and SPK every run; roles Planner, Supervisor,
  Mechanic; completion is approved by the Supervisor (no GM account; §6.9 allows Supervisor or GM).
- **Q3 = A:** `apps/web/e2e/flows/golden-path-pm.spec.ts` (new `flows/` folder), one long test, one
  context per role.
- **Q4 = A:** no `specs/design.md` §5.x design note and no ADR-0002 review — test-only, no
  architecture or behaviour change. This plan records that ruling.
- **Q5 = A:** a real defect is recorded and reported; it is fixed in TASK-213 only if it blocks the
  journey and the PRD clearly requires the fix, otherwise a separate task.

## Global Constraints

- **Test-only.** No change to `apps/api`, `packages/*`, `apps/web` production code, routes,
  permissions, controls, `specs/design.md`, `PRD.md`, §3, §9, migrations (0022 stays free) or the
  trial seed. The only code artifact is the E2E spec; the e2e seed already has the `Dummy` row,
  three e2e accounts and the NIPs.
- **Self-built data.** Every run creates its own vehicle class + vehicle (`addVehicle`) and its own
  SPK through the UI, with a unique `run`/title; the spec depends on no other spec's order or seed
  row. No mock: the real API and the real `bmi_e2e` database.
- **Roles from capabilities and `allowedActions` (DEC-93).** Buttons are asserted through their
  accessible names and through what must **not** show (no `Approve completion` for the Planner, no
  completion controls for the Mechanic); never by role-name checks in the test code.
- **One session per role.** `browser.newPage()` for Planner, Supervisor and Mechanic (as
  `approvals-flw-apr-01.spec.ts` already does, which inherits the project baseURL); each is signed in
  once and closed in `finally`. No repeated sign-out/sign-in on one page.
- **Slow HDD.** `test.setTimeout(300_000)`; the run uses `E2E_SERVER_START_MS=300000`; waits are on
  visible text/URL, never fixed sleeps. The debounced inbox search waits for the filtered row
  (`toHaveCount(1)`) before opening it.
- **Out of scope (later tasks).** §6.9 step 1 (PM alert, TASK-607+), step 4 (schedule,
  TASK-612/613), step 5 (Stock, TASK-306) and the real Mechanic Action / Placement (TASK-402 /
  TASK-508) are not built; the three Dummy steps stand in for them. The vehicle returning to Active
  waits for the `CompletionEffects` implementation in TASK-604, so the test asserts the SPK
  **Completed** and the frozen document, not the vehicle status. The real-module version is TASK-617.
- **Honest RED.** The spec is written before any product change (there is none). The first run is
  recorded. If it passes, the evidence says the engine already supported the journey and the spec
  is the deliverable — no fake RED. If it fails on a real defect, that failure is the RED; stop and
  report per Q5.
- **Files and safety.** Stage by name; never stage `HANDOFF_PROMPT.md`, `.impeccable/`, `check_*.js`,
  `apps/web/AGENTS.md`, `apps/web/next-env.d.ts`, `PRD-MANUSIA.md`, `docs/handoff/`, `.data/`, or
  screenshots. Commit only the spec and the spec/docs updates below.

## Scenario (dummy variant of §6.9)

| # | Role | Action | Assert | §6.9 / ID |
| --- | --- | --- | --- | --- |
| 1 | Planner | `addVehicle` via the API helper; open `/spk/new?vehicle=<id>`; title `Master journey <run>`, category `PM`, urgency `Normal`, description; add **3** `Dummy step`; Save draft; Submit for approval | `Saved.`; `Pending approval`; 3 steps; capture `spkId` from `/spk/<id>/edit` | step 2, T1, T2 |
| 2 | Supervisor | `/approvals` → `Creation` chip → search the title → `Open review` → `Approve` | `Approved by Supervisor: Budi E2E`; `Decided`; SPK `Active`; step 1 `Open`; step 2 `Opens when step 1 Dummy step is submitted`; step 3 locked | step 3, T3, AC-SPK-002 |
| 3 | Mechanic | `/spk/<id>` → `Open step` step 1 → `Start work` → `Submit step` | `In progress` on the step page; after Submit, step 2's `Waiting to start since …` and step 3's `Opens when step 2 Dummy step is submitted` are visible | step 5 (engine), T7 |
| 4 | Planner | `/spk/<id>` → step 1 `Verify` → `Verify` | `Submitted by Agus E2E · HH:MM:SS`; `Verified by Planner E2E …`; step 2's `Waiting to start since …` stays visible (parallel verification) | step 6 |
| 5 | Mechanic | step 2 `Open step` → Start → Submit; step 3 `Open step` → Start → Submit | step 3 opens after step 2; after step 3 submit the SPK is `Pending verification` (T11) | step 7, T11 |
| 6 | Planner | verify steps 2 and 3; Completion card → `Request completion approval` | `Verified` pill ×3; `Completion requested by … Planner E2E`; no `Approve completion` for the Planner | step 8, AC-ENG-002 |
| 7 | Supervisor | `/approvals` → `Completion` chip → search the title → `Open review` → `Approve completion` | `Completion review`; `Decided`; `Completed · …`; SPK `Completed` | step 9, T13 |
| 8 | Planner | `/spk/<id>/document` | iframe: `SURAT PERINTAH KERJA`, `FINAL — COMPLETED ON`, no `NOT FINAL`, the SPK number and plate, `Created by Planner E2E`, creation summary `Budi E2E · NIP SPV002`, executor `Agus E2E` / `Mechanic · NIP MCH003`, verifier `Planner E2E` / `Planner · NIP PLN001`; the **completion section** `COMPLETION APPROVAL (AT THE VERY BOTTOM)` with its `Completion · SPK-…` cap carrying `APPROVED` / `Budi E2E` / `Supervisor · NIP SPV002`; meta `Completed` + `Checksum <8 uppercase hex>`; the checksum is captured for step 10 | step 10, REQ-SPKD-001/003 |
| 9 | Planner and Mechanic | the Completed SPK | no `Open step` for either; the Mechanic sees no `Verify` and no completion control; `View step` stays read only (no Start/Submit/Pause/Resume and no `Return` on the Verified step page) | negative `allowedActions` |
| 10 | Supervisor | open the document from the completion review | `Open SPK document`; URL `/spk/<spkId>/document`; the **same** document: the captured `spkNumber` and the captured `Checksum <8 hex>` in the Supervisor's iframe and meta | step 10 |

Side paths stay in their own flow files (§6.9 note): no rejection, cancellation, return, change
request or assignment in this spec.

## Review Focus

1. **Journey fidelity.** The three-step shape opens sequentially (step 2 on step 1 Submit, step 3 on
   step 2 Submit), T3/T7/T11/T13 are each asserted, verification runs while the next step is open,
   the completion request is refused to the wrong actor, and the document caps are the real stamped
   facts — Tasks 1–2.
2. **Data isolation and order-independence.** A unique vehicle/SPK per run, built through the real
   UI/API, no seed row and no dependence on another spec; the test passes alone and in the full
   suite — Task 1.
3. **Selector robustness.** Role/accessible-name selectors, no CSS classes, the debounced inbox
   search waited on, one `Open step` at a time, the `Pending approval` and `Verified` transitions
   waited on — Task 1.
4. **Slow-HDD stability and honesty.** A 300 s test timeout, `E2E_SERVER_START_MS=300000`, no
   fixed sleeps, one sign-in per role, and an honest RED/GREEN record (no invented RED) — Tasks 1–3.
5. **Scope discipline.** Test-only; no production/seed/spec-rule change; no design note/ADR-0002; a
   real defect is reported with evidence instead of silently fixed; the PM alert, schedule, Stock,
   Mechanic, Placement and vehicle-status assertions are explicitly out of scope — Tasks 2–5.

---

### Task 1: The E2E spec and its first run (RED)

**Files:** create `apps/web/e2e/flows/golden-path-pm.spec.ts` (new `flows/` folder). Local helpers
inside the spec (`openSpk(spkId)`, `openStep(n)`, `verifyStep(n)`) keep `spk-helpers.ts` untouched
unless a shared helper is clearly reusable.

- [ ] Write `test.describe('§6.9 Master journey: a PM service from alert to SPK document (dummy
      variant)')` with one test whose title starts with the journey IDs it re-asserts
      (`§6.9 REQ-SPK-004 AC-ENG-001 AC-ENG-002 REQ-SPKD-001 …`).
- [ ] `test.setTimeout(300_000)`; create the three role pages in `browser.newPage()`; sign in with
      `signIn(page, 'planner' | 'supervisor' | 'mechanic')`; close all in `finally`.
- [ ] Implement the 10-row scenario with role/name selectors and the waits above; use
      `addVehicle(request, origin, run)` from `spk-helpers.ts` for the vehicle.
- [ ] Build (`pnpm --filter @bmi/shared build && pnpm --filter @bmi/api build && pnpm --filter
      @bmi/web build`), then run the focused spec with
      `TEST_DATABASE_URL=postgres://bmi:bmi_local_dev@localhost:5432/bmi_dev E2E_SERVER_START_MS=300000
      pnpm --filter @bmi/web exec playwright test e2e/flows/golden-path-pm.spec.ts`.
- [ ] Record the first run: the exact failure (or the pass). If it passes, record "no feature RED;
      the engine already supported the journey; the spec is the deliverable".
- [ ] Commit `test(e2e): §6.9 golden path on the dummy module, RED [TASK-213]`.

### Task 2: GREEN and defect triage

- [ ] Fix test-authoring gaps only (selectors, waits, data, URL capture). Re-run the focused spec
      until green.
- [ ] If the journey finds a real engine/UI defect: record the failing step, the trace/screenshot and
      the API response; **stop and report to the lead** with the evidence. Fix in TASK-213 only if it
      blocks the journey and the PRD clearly requires the fix (test first); otherwise propose a
      separate task. Do not silently change behaviour.
- [ ] Commit `test(e2e): §6.9 golden path on the dummy module [TASK-213, REQ-SPK-004, AC-ENG-001,
      AC-ENG-002, REQ-SPKD-001]`.

### Task 3: Gates

- [ ] Focused spec green; then the full `pnpm e2e` (workers 1, `E2E_SERVER_START_MS=300000`) green,
      with the new spec counted.
- [ ] `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check` (Prettier on the new file
      only), `pnpm check:layers`, `pnpm check:client`, `pnpm check:secrets`,
      `node specs/tools/check-coverage.mjs --tests` → Coverage OK.
- [ ] `pnpm test` and the full local integration run
      (`TZ=UTC TEST_DATABASE_URL=postgres://bmi:bmi_local_dev@localhost:5432/bmi_dev
      pnpm --filter @bmi/api test:int`); list the known local-only failures by name (BR-10
      `identity-schema`, NFR-14 `real-transactions`, the Redis queue tests, the S3 contract skip)
      and never count them as passed. The E2E change touches none of them.
- [ ] Commit any gate fix; push the branch.

### Task 4: Return before the final whole-branch review

- [ ] Report to the lead with the spec path, the focused and full E2E counts, the gates, and the
      defect/scope notes; **stop**. The lead arranges a fresh read-only reviewer for the whole branch
      if the change warrants it.
- [ ] Fix every Critical/Important finding test first; commit and re-run the focused spec. List
      deferred Minor findings in the evidence.

### Task 5: Evidence and bookkeeping

- [ ] `specs/evidence/TASK-213.tdd.md`: the owner rulings (Q1–Q5), the "no design note/ADR-0002"
      statement, the plan ledger, the RED/GREEN record (or the honest no-RED note), the gates with
      the local-only failures, the §6.9 coverage table (covered by which dummy action / out of
      scope), the final review and the skills.
- [ ] `specs/tools/tasks.source.mjs`: set TASK-213 `done: true` and extend `scope` to name the dummy
      variant (one E2E spec, 3 Dummy steps, the flow; the real modules stay with TASK-306/402/508/
      607+/612/613 and the real-module journey with TASK-617); then
      `node specs/tools/build-tasks.mjs` and `node specs/tools/check-coverage.mjs --tests`.
- [ ] `specs/CONTEXT.md`: update the Resume block (TASK-213 done, next TASK-214) and add session
      row **66** with the date, summary and files.
- [ ] `AGENT_LOG.md`: one row at the top with the workflow audit (steps skipped or done
      differently; for example no fake RED and no design note by owner ruling).
- [ ] Commit `docs(spec): TASK-213 evidence and session log [TASK-213]`; push; **stop before PR**
      and wait for "Ya, buat PR".

## Self-check before the plan commit

- [x] Every owner ruling (Q1–Q5) is reflected: 3 Dummy steps, self-built data, Supervisor
      completion, `e2e/flows/`, no design note/ADR-0002, defect policy A.
- [x] Every §6.9 step is either covered (2, 3, 5-engine, 6, 7, 8, 9, 10) or explicitly out of scope
      (1, 4, 5-real, real modules, vehicle status until TASK-604).
- [x] The test builds its own data; no seed, migration, production-code or §3/§9 change.
- [x] One session per role; role/name selectors; slow-HDD timeout; no fixed sleeps.
- [x] Review Focus has five items, each owned by a task.
- [x] The plan is concise, follows the TASK-208/TASK-212 model, and does not restate the PRD.

**Plan approval gate:** the owner chooses **Native** or **Subagent**; no implementation starts before
that approval.
