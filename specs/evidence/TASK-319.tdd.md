# TASK-319 — Workflow Composer & DAG Overview — TDD evidence (in progress)

Status: **IN PROGRESS / NOT READY FOR PR**. This file records executed evidence only; pending gates are listed at the end.

## Scope gates

- Handoff read from the primary checkout before planning: `HANDOFF_PROMPT.md`, `docs/handoff/DEEPSEEK_HANDOFF.md`, `DEEPSEEK_TASK-318_HANDOFF.md`.
- Owner answered five scope questions one at a time via interactive question; recorded as **DEC-200..DEC-204** in `PRD.md`, `docs/prd/history.md` v2.112–v2.116, `specs/design.md` §5.44, and task/decision indexes.
- Owner approved design note with **“Ya, setujui”** and implementation plan with **“Ya, setujui (Native)”** before production code.
- Baseline: branch `feat/phase3-task319-workflow-composer` from `origin/main` `7b34b25`; plan commit `5aa2ec6`, clarifications `05ece3d`.

## Implementation commits

- `0b08054` Task 1 — `GET /spks/options` returns read-only `conditionFields` (core + persisted module declarations); `spksApi.decideSplit`; client regenerated/built.
- `9d86d5c` Task 2 core — pure `ComposerPlan` model: drafts, connect/remove/rewire, insert-on-arrow, M5 cleanup, branch keys, shared validation, readiness groups, auto-layout, undo/redo, fromSpk/toPlanPayload.
- `b181922` Task 3 — CreateSPK plan state, preset linear chain, plan payload save/submit, Save-as-preset linear-only, plain steps for preset panel.
- `a6067e8`, `9409a80`, `188da31` Task 4 — Flow canvas, palette/drag/add, Add gateway, Remove, Connect-to, Rewire, arrow-drop Insert here, Auto layout, Undo/Redo, read-only; wired into CreateSPK and palette side panel removed.
- `71cc808`, `1d7ce1b` Task 5 — `StepDetailOverlay`; `StepComposer` removed from CreateSPK; Flow is the only steps surface; overlay includes title/instructions/next unlock, conditional join/split/decider/default branch, StepCard executor/verifier/module fields/Optional (`hideOptional` for shared).
- `f04a48e`, `2a887c6` Task 6 — `GatewayEditor` (kind/decider/default via saveGateway); `ConditionEditor` using options.conditionFields, typed leaf value inputs, recursive all/any/not groups, group/negate/remove, catalogue-only fields, validation messages, read-only.
- `8f0e5c3`, `de50d7a` Task 7 — Flow/List toggle, readiness groups, dependency chips, Remove and Add dependency edits, Details buttons.
- `a36ae8f`, `b776701` Task 8 — `DecisionDialog` (default-only preselect, XOR radio/others checkbox, decideSplit with key, exact 409 sentence, allowedActions) and `RuntimeWorkflow` after-run read-only display with active/skipped/pending edges, condition labels, Held/Decided decisions; permitted held split opens DecisionDialog.
- `02b7225`, `f4d0c40` Task 9 — `SpkWorkflowOverview` read-only Composer+RuntimeWorkflow in SPKDetail Steps; linear keeps StepTracker; non-linear replaces only tracker; StepCards stay; verify mode unchanged; allowed Decide reloads detail.
- `5c3fa35`, `a8c6028` QA lint fixes — removed forbidden non-null assertions in Task 319 production/test files and moved test lint directives to file top.

## Executed RED/GREEN checks

- API condition catalogue: RED observed `body.conditionFields` undefined before implementation; GREEN focused integration `REQ-SPK-022/REQ-ENG-025 options lists` passed (16-file suite: 1 passed focused, 15 skipped).
- Web `spks-api.test.ts`: RED `api.decideSplit is not a function`; GREEN all **4/4**.
- Composer model: RED module missing; GREEN **5/5** in Node environment.
- CreateSPK plan adapter: RED module missing; GREEN **2/2**.
- CreateSPK suite after plan wiring/Flow integration: **13/13**; presets suite **16/16**.
- Flow canvas suite: **3/3**, then **4/4** after List view/dependency editing test added.
- Step detail overlay suite: **3/3**.
- Gateway editor suite: **2/2**.
- Condition editor suite: **2/2** (after stateful test harness corrected).
- Decision dialog suite: **1/1**.
- Runtime workflow suite: **1/1** (threads pool; transient forks worker timeout locally).
- SPKDetail regression after DEC-199 wiring: **35/35**; overview plan unit test **1/1**.
- Web typecheck (`tsc -p apps/web/tsconfig.json --noEmit`): green after implementation and after lint fixes.
- Targeted ESLint on the 10 previously failing Task 319 web files (`--no-cache`): **0 errors, 0 warnings** after `a8c6028`.

## Local environment limitations

- Fresh worktree dependency install (`pnpm install --offline --frozen-lockfile`) stalled repeatedly; worktree used junctions to the already-installed TASK-318 `node_modules`. Some Vitest forks worker starts timed out transiently; reruns with `--pool=threads` or a retry passed as noted above.
- Bulk ESLint over all changed files hung locally; targeted lint over the 10 flagged files completed. This is an environment/tooling limitation, not recorded as a code pass for the full gate.

## Pending — Task 10 NOT done

- Playwright specs not yet written/executed: `FLW-PLN-12`, `FLW-PLN-14`, `FLW-MEC-12`, DEC-199 overview E2E on approved DAG SPK, legacy linear detail regression.
- Five artboards not yet refreshed; no 1440×900 seeded browser evidence with console/page-error checks.
- Full verification not yet run: all touched unit/E2E, API/client/shared regression, `pnpm build`, full `typecheck`, full `lint`, `format:check`, `check:layers`, `check:client`, `check:secrets`, coverage.
- `specs/CONTEXT.md`, `AGENT_LOG.md`, task source `done: true`, plan ledger pending; final fresh whole-branch review pending.
- PR requires literal owner **“Ya, buat PR”**; merge requires literal **“Ya, merge setelah hijau”**. Neither has been asked.

## Rulings recorded in `.superpowers/sdd/2026-12-25-task319-composer-and-overview/progress.md`

- Options read persisted `assignment_modules.condition_fields` first, fallback to catalog contract declaration (DEC-203/DEC-196).
- Generated branch keys default to sanitized target keys with `branch-N` collision fallback.
- Ordered StepComposer was an interim bridge until Task 4/5 overlay replaced it.
- Gateway editor fields and structured condition builder landed as separate increments; final Task 6 commit is `2a887c6`.
- StepCard summary controls are inert inside the overlay; Flow controls own node remove/move.
- List view shares the same pure model as Flow; dependency edits validate on save consistently.
- RuntimeWorkflow is a reusable component wired by Task 9 into SPKDetail read-only overview.

## Post-lint rerun

- Ran the composer/decision suite after lint cleanup with `--maxWorkers=1 --pool=threads`: 7 files / **16 tests passed**; `flow-canvas.test.tsx` hit a transient worker-start timeout in the combined run, then passed separately **4/4**.
- Thus all eight targeted composer/decision test files are green after lint cleanup: model 5, create-spk-plan 2, flow-canvas 4, step-detail-overlay 3, gateway-editor 2, condition-editor 2, decision-dialog 1, runtime-workflow 1 — **20 tests**.

## Production web build fixed (local environment)

Root cause found via systematic debugging: an earlier `pnpm install` invoked through the fresh worktree's `node_modules` junction rewrote 35 dependency junctions in the TASK-318 `node_modules` to targets under `D:\project\bmi-deepseek-task319\node_modules\.pnpm`; with the fresh worktree's `node_modules` later restored as a junction to TASK-318, those links formed nested junction chains and Next/ESLint startup stalled on the linked filesystem path. Retargeting those 35 dependency junctions directly to TASK-318's own `.pnpm` paths (keeping the workspace package links used for TASK-319 source) removed the chain. Also built the missing `packages/chassis-map` `dist` required by web (tsc exit 0).

Verified after retargeting with the standard relative CLI:
`cd apps/web && CI=true node node_modules/next/dist/bin/next build --webpack` → **exit 0**, `BUILD_ID=True`, 31 static pages generated, compiled in 103s and TypeScript build check passed.
Note: `pnpm --filter @bmi/web build` itself refuses the junction with `ERR_PNPM_UNSAFE_TASK_RUN_STATE_PATH`; the underlying Next build is green via the direct CLI. Restoring real node_modules remains separate environment work.

Further environment repair (after the note above): replaced the five top-level `node_modules` junctions with real directories containing direct child junctions to TASK-318 packages, and made `node_modules/.pnpm-task-run-state-v1` a real directory. `pnpm --filter @bmi/web exec next --version` then worked (Next 16.4.6). A failed default-Turbopack `pnpm --filter @bmi/web build` showed Turbopack refuses files outside the workspace root; `next build --webpack` remains the working production build command. Re-ran after that fix: exit 0, BUILD_ID=True.

## Final E2E executed in this environment

- `TEST_DATABASE_URL=postgres://bmi:bmi_local_dev@localhost:5432/bmi_dev`.
- Existing `e2e/create-spk.spec.ts` (updated to Flow/Details overlay semantics): **2 passed**. First test exposed a real API refusal for empty plan payload (`Add at least one step to the plan.`); fixed CreateSpk to omit `gateways`/`edges` when the plan is empty. Re-ran: both tests passed (1.2m).
- New `e2e/workflow-composer.spec.ts` (`FLW-PLN-12` partial scope): planner adds two steps, edits titles/next unlock via StepDetailOverlay, saves the DAG through real API, reloads and reads Flow + List readiness/dependency chips. **1 passed** (49.5s). First run failed only because saved keys canonicalise from `step-1` to `Step:<id>`; assertion corrected to `/Step:\d+/` and rerun passed.

- New `e2e/workflow-decision.spec.ts`: **1 passed (3.7m)** — planner builds a 3-step DAG with an XOR split (List removes step2→step3 dependency, adds step1→step3, Flow overlay sets XOR), saves/submits; supervisor approves; mechanic (`FLW-MEC-12`) sees `Workflow overview`/`Workflow Flow` with no Add gateway/Undo/Remove node controls; mechanic starts and submits the first step; two stale planner pages open the held split, first manually decides via the real decide endpoint (200, dialog closes, Decided shown), second gets the exact alert `already decided or superseded — reload` after a 409. Default-branch-specific variant is not separately asserted (manual decision path + stale conflict are covered).

- DEC-199 E2E extension: workflow-decision re-run after asserting `getByRole('list', { name: 'Steps' })` is absent on the non-linear overview — **1 passed (1.7m)**. New `e2e/spk-detail-dag.spec.ts` legacy linear regression: create one-step SPK, submit, supervisor approve, planner opens detail, `Steps` StepTracker list visible and no `Workflow overview` — **1 passed (59.1s)**.

- FLW-PLN-14 default-branch variant added and run: `e2e/workflow-decision.spec.ts` **2/2 passed (3.8m)** — second test sets Default branch in StepDetailOverlay, exits held XOR decision with the default radio preselected, decides without changing selection, and asserts the runtime shows source `Default · …`. Manual + Default + stale-conflict paths are now covered.

- Screenshot evidence captured via `e2e/workflow-artboards.spec.ts` (1 passed, 1.2m) at 1440×900 and committed under `specs/evidence/TASK-319/`: `CreateSPK.png`, `WorkflowComposerList.png`, `GatewayCondition.png`, `SPKDetail.png`, `SPKDetailVerify.png` (commit f651c62).
- Post-CSS recapture: reran `e2e/workflow-artboards.spec.ts` with `E2E_SERVER_START_MS=600000` — **1 passed (5.9m)** after composer CSS commit 6c07a7e; screenshots overwritten and QA report updated. Visual QA remains FAIL: Flow clipping/overlap and GatewayCondition UX parity still open.
- Artboards: `CreateSPK.html`, `WorkflowComposerList.html`, `GatewayCondition.html` already contained TASK-319 Flow/List/GatewayCondition variants; added DEC-199 read-only overview variants to `SPKDetail.html` (`SPKDetailDagOverview`) and `SPKDetailVerify.html` (`SPKDetailVerifyDagOverview`) using existing kit classes/tokens. This is a lightweight artboard refresh, not a full visual redesign; screenshot evidence remains separate.

Still not executed: full build/lint/format/layers/client/secrets/coverage gate suite; CONTEXT/AGENT_LOG/task source closure and final whole-branch review.
