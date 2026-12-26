# TASK-318 Workflow graph: execution, decisions, read models, document v3

REQ-ENG-018..025; AC-ENG-011..031; BR-05, DEC-183, ADR-0004, DEC-191, DEC-193..198 (plus post-QA scope amendment DEC-199). High tier. Branch `feat/phase3-task318-workflow-graph` from `origin/main` `d8b113f`, worktree `D:\project\bmi-deepseek-task318`; final product code commit before the evidence/scope follow-ups was `2575704`, then records `b4a45ad`, TASK-319 scope `af1a3d3`, and PR-CI coverage/test follow-ups `8666c3c`, `b25ed40`, `7d933c6`, `27a96d6`, `76ce39d`, `a7ae183`, `1cc9479`, final records head `40eef28`. The owner gave literal **“Ya, buat PR”** on 2026-12-21; PR **#45** was opened and its exact-head CI run `50728515439` passed on `1cc9479`. The owner then gave literal **“Ya, merge setelah hijau”**; PR #45 was squash-merged into `main` as **`41a293b`** on 2026-12-21 after final records-head CI run `50729854481` passed on `40eef28`. Design note `specs/design.md` §5.43 (pre-code design and DEC-198 Review changes); plan `docs/superpowers/plans/2026-12-20-task318-workflow-graph.md`.

## Owner decisions

- **DEC-193** (PRD v2.105): TASK-318 writes document template **v3** with step Titles and Workflow decisions; TASK-320 later raises new completions to v4 with the target header. Stored v1/v2 remain under their own checksum/renderer.
- **DEC-194** (v2.106): graph-aware completion refusal sentence for request and approval: `Every required step, gateway and split decision must be complete before completion approval can be requested or approved.`
- **DEC-195** (v2.107): one new “Split needs a decision” in-app Step notice, sent to active users in the configured decider role holding `spk.create` plus active System Admins; title `<SPK number> needs a split decision`, body `<node display name or gateway label> · <plate> · <SPK title>`, link `/spk/<id>`, dedupe `spk:<spkId>:split:<decisionId>:needs-decision`. No decision-made/gateway-done notices.
- **DEC-196** (v2.108): condition registry/evaluator/snapshot now; real providers only for existing SPK/vehicle/SPK cost totals. `history.*`, warehouse-scoped `stock.*`/`cost.*`, `step.*` stay registered and report missing until their owning tasks connect adapters.
- **DEC-197** (v2.109): multiple starts + reusable start-opening engine action proved on a revision-like fixture in TASK-318; TASK-611 wires the approved-revision route/plan version. No change-request route or plan-version column now.
- **DEC-198** (v2.110): the owner accepted all 4 Blocking, 11 Should-fix and nits of the independent ADR-0002 design review; the accepted rulings are folded into design §5.43 “Review changes”. The final branch reviewer also rechecked these decisions; no owner question remained open.
- **DEC-199** (v2.111, post-closure scope amendment 2026-12-21): the owner chose to expand TASK-319 beyond the composer and `Decide…` form: `SPKDetail` and `SPKDetailVerify` will also show a read-only workflow DAG overview (nodes/branches/statuses, active vs not-taken, gateways, held split and live decision context) from the existing `SpkDetail.workflow` read model, with no editing controls and no new API/migration. TASK-319 has not been started; the TASK-319 entry and design §5.11/§5.44 now carry the expansion.

Design gate: literal **“Ya, setujui”** after independent ADR-0002 review. Plan gate: literal **“Ya, setujui (Native)”**. Final review gate: owner chose **“Ya, mulai review akhir”** before the final whole-branch review. PR gate: literal **“Ya, buat PR”** on 2026-12-21, PR **#45** opened against `main`. Merge gate is still pending: only literal **“Ya, merge setelah hijau”** authorizes a squash merge.

## What was built

- **Shared (`@bmi/shared`):** condition grammar/registry/evaluator (typed field values, Kleene unknown, exact money/quantity), DAG validation and readiness/labels, `evaluateSplit` with per-branch results, `decideSplit`, `evaluateJoin`, `nextStepUnlock`, `workflowBlockers` for T11/T13; plan/read/decision schemas and v3 SPK document schema/fixtures.
- **Migration 0026:** gateway/edge/decision/event tables, new assignment plan columns, linear backfill (including already-opened state), freeze/finality/append-only triggers; Drizzle schema and drift/convention tests.
- **Engine:** `WorkflowEngine` is the one runtime writer: fixed-point start/join/gateway/split execution, automatic XOR/OR decisions with snapshots, manual `decide` with auth-before-conflict and finality, R12 `supersedeForRevision`, notices, audits and frozen workflow events. Runtime is wired into Submit, Verify, T3 start opening, T11, T12/T13 completion guards and the DEC-194 sentence.
- **Runtime/completion effects:** legacy sequence-only opening and notice helpers retired; explicit graph edges in fixtures/seeds; Stock Opname completion hook is the first effect after the Completed stamp/approval/audit, before COMMIT.
- **Plan API:** explicit DAG save/read (both graph arrays or neither), validation before writes, refusal of cycles/self/duplicate/edge issues/conditions/default conflicts, legacy linear-chain derivation, defaults (XOR/OR decider Planner; default from single `is_default`), canonical `Step:<id>`/`Gateway:<id>` keys, generated client.
- **Decision/read/UI:** `POST /spks/:id/junction-decisions/:decisionId/decide` with Idempotency-Key; split policy (`spk.create` plus configured role/System Admin, 403 before 409); `SpkDetail.workflow` with live decisions, branches, snapshots, actors and frozen events; derived labels/titles in detail/list/timeline/notices; read-only History rows (no Decide control in the working app; TASK-319 owns the form).
- **Document v3:** each step’s frozen display Title and label, v3 Workflow decisions section after total line and before Cost, v1/v2 renderers/checksums unchanged, v3 normal/maximal fixtures and Chromium PDF/text goldens, freeze stores v3.
- **Artboards:** `SPKDocument`, `SPKDetail`, `SPKDetailVerify` refreshed for titles/workflow decisions/read-only history; static 1440×900 Chromium renders had zero console/page errors.

## Commits

| Commit | Task |
| --- | --- |
| `61173cc` | TASK-318 design note and owner decisions |
| `2a81495` | fold ADR-0002 design review (DEC-198) |
| `8c6c962` | approved implementation plan |
| `85f0bcb` | shared workflow graph rules and conditions |
| `df85e4a` | migration 0026 workflow graph schema |
| `6586445` | WorkflowEngine graph execution and decisions |
| `1eeed5f` | runtime integration: T3/T11/T13, completion guards, DEC-191 hook |
| `9b740e1` | DAG plan validation/save/read API and generated client |
| `1930692` | split decision endpoint, read model and read-only History |
| `f2dbb99` | SPK document template v3 and goldens |
| `23818ee` | refreshed SPKDocument/SPKDetail/SPKDetailVerify artboards |
| `b8c0657` | final-review fixes (decision terminal guard, legacy settings, labels/titles, event detail, gateway reset, layering) |
| `2575704` | live-QA follow-up: labels/titles in step-time timeline events |
| `b4a45ad` | evidence, task closure, regenerated specs, CONTEXT/AGENT_LOG |
| `af1a3d3` | DEC-199 TASK-319 read-only DAG overview scope expansion |
| `8666c3c` | shared workflow branch-coverage suite (45 shared files / 645 tests; branches 92%) |
| `b25ed40` | align stale API expectations (`trial-seed` template v3; `steps.list` new plan fields) |
| `7d933c6` | lint fix for the API regression test |
| `27a96d6` | first engine coverage scenarios (manual OR gateway, auto AND gateway, missing SPK, no-open supersede) |
| `76ce39d` | reconciliation/decision/graph-defense coverage scenarios |
| `a7ae183` | final defensive engine branch coverage scenarios |
| `1cc9479` | both join outgoing activation outcomes; final CI-green head before this records commit |
| this commit | record owner PR gate, PR #45, green exact-head CI and updated evidence |

## TDD (RED, then GREEN)

| Part | RED evidence | GREEN evidence |
| --- | --- | --- |
| Shared workflow rules | First run of the new shared workflow suite: 18 failed (functions/modules missing) | 19/19 final (after AC-ENG-015 anchor added); full shared 636/636 before final title-only anchor edits, final docs+workflow 64+19 checked |
| Migration 0026 | Migration withheld: new workflow-graph integration suite 6 failed | 6/6; step-freeze conventions 23/23 |
| WorkflowEngine runtime | First engine integration run had 2 real failures: join gateway status expectation was wrong (corrected) and held-split notice body named step number instead of display name (fixed); 6/6 green | `workflow-advance.test` 9/9 after review-fix tests |
| Runtime wiring | Existing step-submit/completion tests first exposed legacy fixtures without explicit edges (all starts opened); fixtures/seeds updated; old message assertions updated | `step-submit` 21/21, `approvals` 16/16, `step-verify` 28/28, `completion` 25/25, `completion-gateways` 9/9 |
| Plan API and validation | New tests added with implementation; no separate RED run captured for this pass | `create-spk.test` 11/11 at Task 5 (14/14 after decision tests; 15/15 final), step-composer 14/14, presets 22/22 |
| Decision endpoint/read model | Tests authored for 403/400/404, manual/default/auto read, replay, concurrency; no separate RED run captured | `create-spk.test` final 15/15 (includes held/Manual/Default/concurrent/label/title/legacy-settings cases); web `spk-detail` 35/35, `spk-list` 8/8 |
| Document v3 | v3 fixtures/goldens new; tests authored with implementation; v2/v1 existing goldens stayed green | shared documents* 46/46; v3 Chromium PDFs normal 1 A4 page, maximal 4 pages, 30 cost rows; document read 10/10, routes 12/12, snapshot 7/7 |
| Final review fix wave | Reviewer findings reproduced as new tests: cancelled-SPK decide, legacy general-settings save, held notTaken/source Auto, OR-step/gateway supersede, labels/titles in read models; fixture/test corrections made after first test run (valid cancel columns, revision trigger setting) | `workflow-advance` 9/9; `create-spk` 15/15; shared 19/19 workflow; web 35/35 + 8/8; layering/client/typecheck/build green |

## Full gates (local)

| Gate | Result |
| --- | --- |
| `pnpm build` | Green — 5 successful tasks (shared, api-client, chassis-map, api, web Next production build; mobile has no build task) |
| `pnpm typecheck` | Green — 9 successful tasks (7 packages) |
| `pnpm lint` | Green — 9 successful tasks |
| `pnpm format:check` | Green after formatting 3 files (`v3-normal.json`, `v3-maximal.json`, `document-harness.ts`) |
| `pnpm check:layers` | Green — no dependency violations (815 modules, 3014 dependencies) |
| `pnpm check:client` | Green — generated OpenAPI/schema diff clean |
| `pnpm check:secrets` | Green |
| `node specs/tools/check-coverage.mjs --tests` | Green after marking TASK-318 done and adding named AC anchors (AC-ENG-015/027/029/031); 77 finished tasks |
| Shared tests | Final full shared run **645/645** with **coverage green**: statements 98.86%, branches 92.00%, functions 98.41%, lines 99.13% (all above thresholds). CI's first PR run caught that the plain shared `test` command does not enforce the 90% branch gate; the new `workflow-branches.test.ts` suite exercises every condition literal/operator, malformed expression/combinator path and DAG validation edge (27 workflow tests total). |
| API unit tests | Final 406/406 after review fixes; typecheck/lint green |
| API integration (targeted final) | `workflow-advance` **19/19** after PR-CI coverage additions (full engine coverage is checked by CI), `create-spk` 15/15, document read/routes/snapshot 29/29 after final fixes; `trial-seed` + `spk-gateway` 21/21 after updating two stale expectations caught by the PR CI run (trial seed now asserts template v3 per DEC-193; `steps.list` expectation includes the new plan fields/key); earlier final-runtime checks: step-submit 21/21, completion 25/25, approvals 16/16, step-verify 28/28; all through real routes/fixtures |
| Web unit (touched) | `spk-detail` 35/35, `spk-list` 8/8; full web suite not rerun after final review fixes (earlier task-scoped suites green) |
| Full API integration | Earlier pre-final-fix run reached only known local-only failures: BR-10 `identity-schema`, NFR-14 `real-transactions`, and Redis queue tests (`ECONNREFUSED :6379`); queue tests are not counted as passed locally. After final review fixes targeted suites above were rerun; CI remains authority for local-only failures and full E2E |

Local-only environment notes: PostgreSQL is the local Windows server on 5432; Redis is unavailable on 6379 locally, so queue tests fail/hang locally. Web Vitest occasionally fails to start forks workers under load (`Timeout waiting for worker to respond`) and passes on retry; no product failure was recorded from that.

## PR and exact-head CI (owner gates “Ya, buat PR” → “Ya, merge setelah hijau”)

- **PR:** [#45](https://github.com/hizzudin/BMI-STOORING-MANAGEMENT-SYSTEM-V2/pull/45) — `feat(workflow): TASK-318 workflow graph engine, decisions, exposure and document v3`; base `main`, head branch `feat/phase3-task318-workflow-graph`. Created only after the owner's literal **“Ya, buat PR”**; **MERGED** by squash as **`41a293b9de89b65dbd4eb01658e0f44cb82ec083`** on 2026-12-21T05:08:15Z after the owner's literal **“Ya, merge setelah hijau”** and green exact-head CI.
- **Final exact-head CI runs:** [50728515439](https://github.com/hizzudin/BMI-STOORING-MANAGEMENT-SYSTEM-V2/actions/runs/50728515439) on test head `1cc9479` — **verify SUCCESS in 6m45s**; and the final records-head run [50729854481](https://github.com/hizzudin/BMI-STOORING-MANAGEMENT-SYSTEM-V2/actions/runs/50729854481) on `40eef28557ab467bf5876b954aea9e0e249f0c33` — **verify SUCCESS in 9m3s**. Both were green on every step: PRD coverage/named tests, Kiro skills, secret scan, format, lint, typecheck, generated client, layers, unit+integration checks with coverage gates, local trial seed migration reset, and E2E **64 passed**.
- **CI evidence exercised during the run:** shared 45 files / 645 tests and branches 92%; web 64 files / 445 tests (coverage branches 84.21%); API 121 test files passed with coverage branches 86.1% and the critical `src/engine/**` branch threshold green (the prior run was 89.95%, one branch short; final `1cc9479` adds both join outgoing outcomes); AC-ENG-titled tests ran, including `AC-ENG-023/AC-ENG-028`, `AC-ENG-017/AC-ENG-021/AC-ENG-026`, `AC-ENG-026/AC-ENG-027`, `AC-ENG-027/AC-ENG-023`, `DEC-193/AC-ENG-027`; E2E log shows 64 passed in 1.9m.
- **CI-hardening history:** the initial PR runs surfaced and we fixed: shared branch coverage 82.63%→92% (new `workflow-branches.test.ts`), two stale API expectations (trial template v3 and new `steps.list` fields), one unused destructured alias lint error, and critical engine branch coverage 84.86%→89.95%→green via new real-transaction `workflow-advance` scenarios (18→19 tests). All subsequent iterations kept product behavior unchanged except test coverage; every failure was addressed on the branch, never by lowering a threshold. Final records head `40eef28` CI is green and the merge is recorded on `main`.

## Migration 0026

- `apps/api/migrations/0026_workflow_graph.sql` adds `spk_gateways`, `spk_workflow_edges`, `spk_junction_decisions`, `spk_workflow_events` and assignment plan columns; backfills a linear edge chain from consecutive assignment sequence numbers (`active=true` only when target was opened) before enabling freeze/finality triggers.
- `apps/api/test/integration/db/workflow-graph-0026.test.ts`: 6/6 — CHECKs/self-edge/duplicate branch/split config, freeze after approval versus allowed runtime columns, one decision or one supersede per open row, linear backfill with opened state. `step-freeze` conventions 23/23.
- Trial reset applied the migration and seeded local trial DB successfully; live app used the migrated schema.

## Live-app QA (after final review fixes, 1440×900)

Started local trial API + Next dev on the current worktree, reset `bmi_trial` with migration 0026 and seed, created real DAG data through API as Planner/Supervisor/Mechanic, then signed in through the web UI as Planner and captured screenshots. No console/page errors were reported for any capture. Every started server was stopped after QA; ports 3000/3001 were verified free. Queries from the trial database were not committed (`.data/` ignored).

| Screenshot (`specs/evidence/TASK-318/`) | Screen/state checked |
| --- | --- |
| `held-default-detail-history.png` | Seeded/created `SPK-2612210012`; History shows `Diagnose brake system · 1 evaluated · Needs_Decision`, held split before any decision; no Decide control (TASK-319 boundary) |
| `held-default-document.png` | Live v3 document, Not final: step heading `1 Diagnose brake system`, Workflow decisions row `Needs_Decision`, Template v3 |
| `manual-detail-history.png` | `SPK-2612210013` after Planner chose non-default branch `road`: read-only History shows `Manual`, taken road / not taken repair |
| `manual-document.png` | Live v3 document with Manual decision row, active/not-taken branches and decider/time |
| `auto-detail-steps.png` | `SPK-2612210014` two starts: labels `1a Prepare tools`, `1b Diagnose brake system`, then `3 Repair brakes` (Open) and `4 Road test` (Locked); module icon/title fallback consistent |
| `auto-detail-history.png` | Auto split: History shows labels/titles on time and workflow events, `Active · source Auto · taken repair · not taken road`; step-time rows use `1a/1b` labels and Titles |
| `auto-document.png` | Live v3 document: `1a Prepare tools`, `1b Diagnose brake system`, `3 Repair brakes`, `4 Road test`; Workflow decisions Auto row with taken/not-taken branches |
| `pending-verify.png` | Seeded `SPK-2612190007` (`Ready to complete`) in Pending verification: `SPKDetailVerify` variant with verify-style cards, completion card and approval block |
| `completed-document.png` | Seeded Completed `SPK-2612200010 PM 20.000 km` (id 10 from trial): frozen v3 document, Template v3, final mark and no gateway decision row (`No gateway or split decision.`) |

Artboards were compared with the live screens: titles/labels appear in step tracker, list row, timeline, and document; held/default/manual/auto and not-taken states read consistently. No working-app `Decide…` control was added; the artboards show read-only history, and the missing form is deliberately TASK-319.

## Independent final whole-branch review (ADR-0002)

Fresh read-only reviewer checked committed HEAD `23818ee` (`origin/main...HEAD`, 108 files) on 2026-12-21: **CHANGES REQUESTED — no Critical, six Important** (line references against `23818ee`; the reviewer excluded the then-uncommitted layering fix).

- **I1 fixed test-first:** decision command accepted held splits on terminal/cancelled SPKs and could open successors/notices; `WorkflowEngine.decide` now refuses non-running SPKs 409 after authorization, fixed point opens/gateways only on Active/In_Progress; new cancelled-SPK test checks no edge/step/event/notice/decision change.
- **I2 fixed test-first:** legacy ordered save ignored changed Title/Instructions/NextUnlock because `sameSteps` only compared old fields; save now preserves omitted legacy new settings and compares full normalized settings + legacy linear graph, replacing only on a real change; new test covers changed title/instructions/NextUnlock and fields-only preservation.
- **I3 fixed test-first:** derived 1a/1b labels and COALESCE Title now appear in `SpkDetailStep`, list `currentStep`, workflow events, step-time events (`StepTimeEventView`), submitted notices, and v3 document headings/cost rows; new assertions cover two starts and named step.
- **I4 fixed test-first:** held/ambiguous evaluations record no not-taken branches; `split_superseded` records actual owner mode; automatic `gateway_done` records `source:Auto`; web test updated and workflow tests assert held `[]` and auto source.
- **I5 fixed test-first:** a superseded gateway resets from `Needs_Decision` to `Locked` before the fixed point (and follows new join/AND rules); new gateway supersede test proves no orphan `Needs_Decision`.
- **I6 fixed:** engine import of `core/spk/workflow-view` moved to `core/steps/workflow-view`; workflow data-port types split (`ports/workflow-data.ts`) to break the ports cycle; `pnpm check:layers` green.
- **Minor fixed during review:** `validateDag` now only accepts split config on exact `Xor_Split`/`Or_Split` (not joins); stale E2E expectations updated for DEC-194 sentence and Template v3; step-time History label/title drift found in live QA fixed and committed (`2575704`).
- **Deferred Minor (recorded, no live failure):** DB finality/freeze triggers do not pin `id`/`created_at` on otherwise allowed updates (harden later if required); AND/single-successor activation writes audit rows but not `spk_workflow_events` (confirm literal “every change” expectation later); `evaluateSplit` calls `evaluateCondition` without registry (future mis-typed providers could be evaluated under snapshot type; current providers always emit declared type); full E2E and full integration are left to CI after local environment limits.

No reviewer Critical finding remained; every Important was addressed in `b8c0657` (plus `2575704` for the live-QA follow-up) and verified by the targeted tests above.

## Rulings made while building

- `evaluateSplit` takes typed `FieldValue` declarations from the evaluator boundary; `validateCondition` remains the plan-save validator.
- Legacy empty Draft remains valid (existing Create SPK contract); explicit empty graph is refused; Submit still refuses no-step.
- OpenAPI cannot carry recursive `ConditionExprSchema` with the current Zod emitter; edge `condition` is open on the wire and validated by shared `validateCondition` in the plan service before write.
- `SpkDetail.workflow` lists only live decisions; superseded history is events only; the read projection defensively filters superseded rows.
- Document v3 normal fixture has 2 workflow decisions (Auto + Manual) and its final golden is 1 A4 page after v3-only spacing; maximal keeps 30 cost rows over 4 pages. Cost rows in v3 use derived label + Title (not module name).
- No new permission code or role: manual split uses existing `spk.create` + configured decider role (or System Admin). No new real condition provider beyond existing SPK/vehicle/cost; missing fields evaluate unknown.

## Workflow audit

Done: owner questions/DECs before code; independent ADR-0002 design review folded into design before approval; plan approved; TDD and targeted regressions; fresh final whole-branch review after owner gate; findings fixed test-first; live-app QA on `bmi_trial` at 1440×900; evidence/screenshots; task closure and generated specs; build/typecheck/lint/format/layers/client/secrets/coverage gates; trial servers stopped. Skills actually used in this session: writing-plans/executing-plans style plan, TDD/verification-loop discipline, code-reviewer role via fresh read-only subagent, browser/static artboard render checks. Some ecosystem skills named in the plan were not available in the DSH catalog; work followed the project’s own specs and AGENTS/CLAUDE instructions. No unrelated refactors or accepted old plans were edited. Next: report to owner in Indonesian and request literal **“Ya, buat PR”**; only then open PR; merge only on **“Ya, merge setelah hijau”**. Do not start TASK-319.

---

## Post-merge compliance fixes — DEC-205, DEC-206 (2026-12-26)

The owner asked for a read-only re-review of the merged TASK-318 (review report `.data/TASK-318-review-2026-12-26.md`): one Critical (`After_Verified` deadlock), six Important (inactive-branch steps in the v3 document; gateway History detail/actor; DEC-194 precedence; ordered date equality; freeze-trigger bypass; weak AC tests) and minors. Owner decisions: D1 = Option B (design §5.43 line 1807 required-set rule; T11 waits; SPK stays In_Progress), D2 = full scope, D3 = tracked on TASK-318 (no new task number), D4 = TASK-319 claim released (fresh implementation from main later, old branch/worktree untouched). Recorded as DEC-205 / PRD v2.117 (`0e02fa2`) and DEC-206 / v2.118 after the independent ADR-0002 design review of the DEC-205 note (verdict approve with changes: 0 Blocking, 5 Should-fix, 5 Nits; owner accepted every finding; `75c9635`). Plan: `docs/superpowers/plans/2026-12-26-task318-fix.md` (gates: owner "Ya, setujui" and "Ya, setujui (Native)" after interactive questions). Branch `fix/phase3-task318-workflow-compliance`, base main `7b34b25`, pushed. Docs commits were made in worktree `D:/project/bmi-deepseek-task318-fix`; because dependencies did not install there in the slow environment, the branch was then checked out in the installed worktree `D:/project/bmi-deepseek-task401` and implementation continued there.

Commits on the branch: `79b096e` plan; `0e02fa2` DEC-205/spec; `f437828` plan aligned to D3/D4; `75c9635` DEC-206 review changes; `71a8b64` required-set/After_Verified, conditions, document-source filter and DEC-194 precedence; `f328d9a` migration 0027 trigger hardening, gateway/edge event detail + frozen labels/RevisionRef + R12 action, T3 graph-before-module lock order; `c03e210` Prettier formatting; plus the lint fix commit recorded below.

Implemented: shared `requiredNodeKeys` (null edge from required source keeps target required; `active === false` excluded) used by `workflowBlockers`, `WorkflowEngine` and the document source; updated shared/integration After_Verified tests (Submit stays In_Progress; Verify opens successor; held XOR split decided in In_Progress; route-level linear and split cases); conditions (date equality, canonical UTC datetime and real calendar, money/quantity decimal strings, malformed snapshot value unknown for every operator, missing-field reasons, AC-016 all-true OR and AC-019 condition-less branch tests); v3 document source filters to required steps (dedicated DAG golden/snapshot test still pending); DEC-194 precedence after capability/kind/planner eligibility for Request/Approve only, Reject unchanged; new forward migration `0027_task318_hardening.sql` replacing the three freeze functions (both OLD and NEW spk_id; revision never moves a row) and decision finality (id/created_at immutable), with direct-SQL tests; gateway events write mode/source/outcome/branch arrays/branchResults, automatic actor null, `edge_activated` events with source node/edge id, frozen displayName/label on step-node events and frozen node titles read by `workflowView`; `RevisionRef = { changeRequestId; revision? }` in `ports/workflow.ts` and `detail.revisionRef`; T3 approval locks the workflow graph before module rows; extra tests AC-022 Xor_Join, AC-025 Return keeps the opened On_Submit successor Open, AC-028 start added on an In_Progress SPK.

Verification so far: shared workflow tests 29/29 passed after the code changes; API unit targeted completion-policies/can-approve 13/13 passed, full API unit run showed 406/407 with one stale completion-service expectation that was fixed; integration in one combined run: completion 25/25 and workflow-advance passed, three failures were test-setup errors in new tests (frozen-plan setup UPDATE and identity-column error text) and were fixed; targeted rerun `workflow-graph-0026 step-submit -t DEC-205` passed 4/4; earlier targeted `workflow-advance -t DEC-205` passed 4/4. `pnpm build` passed (5 tasks), `pnpm typecheck` passed (9 tasks). First `pnpm lint` failed on 5 test non-null assertions; fixes applied and the re-run gates are recorded below. Known local-only environment failures are not counted as passed.

Final verification on the branch: shared **647/647**; API unit **407/407**; `pnpm build` 5 tasks; `pnpm typecheck` 9 tasks; `pnpm lint` 9 tasks; `pnpm format:check` passed; `pnpm check:layers` (816 modules, 3015 dependencies); `pnpm check:secrets`; `node specs/tools/check-coverage.mjs --tests` → **Coverage OK** (266 test files, 77 finished tasks). Integration: `completion.test.ts` 25/25, `workflow-advance.test.ts` passed, and after fixing three test-only setup failures the targeted rerun `workflow-graph-0026 step-submit -t DEC-205` passed 4/4 (earlier `workflow-advance -t DEC-205` 4/4). `pnpm test` (turbo) failed only in `packages/chassis-map` with `Timeout waiting for worker to respond` starting Vitest forks; with `node node_modules/vitest/vitest.mjs run --pool=threads --maxWorkers=1` the same package passed **129/129** (local-only forks-worker issue; no code in that package touched). Follow-up commit `41667d9`: runtime gateway UPDATEs now filter by `spk_id` and verify the affected row, and the two-connection R12 decision-vs-supersede serialization test passes (`workflow-advance -t DEC-206`: 2 passed). Commit `7a050aa`: web `spk-detail.test.tsx` 35/35 with threads pool now asserts the gateway row (`AND split done · Done · source Auto · taken a · not taken b`); web typecheck passed.

Closed after that checkpoint (`08924cc`): the DAG document snapshot test in `create-spk.test.ts` (`AC-ENG-027/AC-ENG-030 freezes a completed DAG with the inactive step excluded`) passed 1/1 — after a Manual XOR decision, Verify of the split and chosen step, Request completion and T13 approve, the stored template-3 snapshot has 2 required steps (the Locked inactive step 3 absent), one Done/XOR/Manual Workflow decision with active `yes` and not-taken `no`, and recomputes to the stored checksum. `documents-v2.test.ts` now pins the literal SHA-256 of the normal v1 and v2 fixtures (`7bb3c768...526d`, `8135a408...7d35`) and passed 19/19. `pnpm check:client` passed (API build, OpenAPI emit, api-client generate, no generated diff). Shared workflow tests 29/29 and full API unit 407/407 were re-confirmed after the test-title normalization.

E2E / QA: `e2e/spk-document.spec.ts` passed **7/7** after the document/fix changes, including opening the Not final document from SPKDetail/Verify/Rejected/CompletionReview/CancelSPK and the Completed checksum page; run again with the Playwright viewport overridden to **1440×900** it passed **7/7** live against the server (config restored afterwards). `e2e/completion-flw-pln-07.spec.ts` passed **2/2**; `e2e/flows/golden-path-pm.spec.ts` failed once on a transient `/spk/:id` URL parse (`NaN`) during the slow first run and passed **1/1** on retry. The last remaining gap—the dedicated T3 lock-order concurrency test—was closed in `5d31067` (branch `test/task318-t3-lock-order`): `approvals.test.ts` now holds a real module row (`T3_Lock_Step`) FOR NO KEY UPDATE in one transaction, starts the approve request, finds its backend through `pg_blocking_pids`, and asserts that while it waits for the module row it already holds a granted lock on `spk_assignments`; releasing the holder lets the approval return 200/Active. The test passed 1/1. **Merge record:** owner gate "Ya, buat PR dan merge ke main"; PR **#46** (https://github.com/hizzudin/BMI-STOORING-MANAGEMENT-SYSTEM-V2/pull/46), head `63136c8`, first CI run 51941825677 failed only on the `src/engine/**` branch threshold (89.6% vs 90%); `63136c8` removed unreachable null branches in the gateway/detail path and added the held ambiguous-XOR gateway true-result test (workflow-engine branches 92.11% locally), then CI run **51947656014** passed (`verify` 6m25s). Squash-merged 2026-12-26T12:34:43Z as **`70c6c8af1eb394b34fd426d4b45a322666820628`**. CONTEXT row 92 and AGENT_LOG record the merge; TASK-319 claim exception (D4) remains recorded in row 91.
**Follow-up merge record:** owner gates "Ya, buat PR dan merge setelah hijau"; PR **#47** (https://github.com/hizzudin/BMI-STOORING-MANAGEMENT-SYSTEM-V2/pull/47), head `490d8a3`; CI run **51951294113** passed (`verify` 7m38s); squash-merged 2026-12-26T13:08:49Z as **`3df27386f8451d9fc78015046cf945c6468ad63a`**. Remote branch `test/task318-t3-lock-order` deleted. All TASK-318 gaps are closed.