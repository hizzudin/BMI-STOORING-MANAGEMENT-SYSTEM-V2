# TASK-319 DAG composer — implementation evidence

## Progress checkpoint (plan approved: owner "Ya, setujui")

- Plan `docs/superpowers/plans/2026-12-26-task319-dag-composer.md`, commit `5a7f662`.
- `404f02f` — Task 1: `SpkFormOptionsResponse.conditionFields` exposes the typed core + module-declared catalogue; `ConditionFieldSchema`; options integration test `REQ-SPK-018/TASK-319 options exposes the typed condition catalogue` passed 1/1; client regenerated (`pnpm gen:client`). Task 2: pure composer model (`apps/web/components/spk/composer/model.ts`) with add/insert/connect/rewire/remove, M5 cleanup, readiness groups, validation adapter; 7 model tests passed.
- `2f3b0c6` — Task 3–6 first slice: structured `ConditionBuilder` (typed field/operator/value only, no script/expression input), `WorkflowComposer` with one plan for Flow/List, Undo/Redo, Auto-layout, palette add/drag-drop start, add-after, connect, remove, gateway kind/default/decider/branch conditions, detail overlay and general settings, live validation summary; `CreateSpk` now edits the DAG plan, sends explicit gateways/edges only for non-linear plans and keeps the legacy linear payload, adapts presets to a linear plan and offers Save as preset only for linear plans.
- `2c871e0` — compatibility/accessibility fixes so the existing CreateSPK suites remain green.

## Verification so far

- API options test: 1/1 passed; shared build passed; API and web typecheck passed; `pnpm gen:client` regenerated with the new options field.
- `model.test.tsx` (`--environment node`): 7/7 passed.
- `create-spk.test.tsx`: 13/13 passed; `create-spk-presets.test.tsx`: 16/16 passed.
- Local note: jsdom Vitest worker startup exceeded Vitest's hard-coded 60 s START_TIMEOUT on this slow disk; for the local run only, `node_modules/.../vitest/dist/chunks/index.Di8au7q4.js` START_TIMEOUT was temporarily raised to 300 s (not committed). CI is unaffected.

## Still open before TASK-319 can be marked done

- Remaining composer fidelity: full pointer-drag morph/arrow insertion/rewire gestures, overlay leave/flip/no-layout-shift/Esc/focus rules, dependency-chip editor and row-drag/filter/grouping in List, node-local gateway Save dialog and focus-first-invalid behavior, richer structured condition groups and limits UI.
- Held-split `DecideDialog` + runtime overlay in the composer and SPKDetail/Verify; read-only DAG overview replacing StepTracker for non-linear saved graphs, Decide entry only when allowed.
- Tests named by AC-SPK-007..019 still to be added beyond the current model/CreateSPK coverage; artboard refresh, E2E FLW-PLN-12/14/FLW-MEC-12, QA at 1440×900.
- Full gates, final evidence, CONTEXT/AGENT_LOG closure and PR gate. TASK-319 remains `[ ]`.
## Composer fidelity round (commit `1dda154`)

- Drag/preview/drop: palette drag sets the preview state (`Drop <module> on the canvas or an arrow…`, Esc/end clears), canvas and arrow drop targets highlight; drop on canvas adds a start step, drop on an arrow inserts between its endpoints (conditional branch attributes kept on the split→new edge per AC-SPK-007); node drop still adds after. Edges expose `Rewire target…` / `Rewire source…` selects plus remove; invalid self/duplicate/cycle is announced and changes nothing.
- Overlay: opens on hover/focus/tap (aria-expanded), is absolutely positioned inside the positioned node layer so opening/closing causes no layout shift, flips horizontally/vertically near canvas edges, stays open while focus is inside, closes on Esc/outside and returns focus to the card; suppressed while a module drag is active.
- List: readiness groups and display-only filter (`All / My steps / Verify first / module`), `Group by: readiness level`, per-row drag within its own group (crossing refused with a message), Move row up/down display controls, dependency chips with `＋` predecessor/successor editor and per-chip removal, JOIN/SPLIT/START/VERIFY FIRST/OPTIONAL/FINAL STEP labels.
- Gateway: new `GatewayDialog` (role dialog, aria-modal) opened by `Add gateway` / `Edit gateway…`; node-local Save validates decider, branch keys/default uniqueness and each structured condition; invalid input keeps the dialog open, applies nothing and focuses the first invalid control; a new gateway saves as an unconnected draft diamond and plan save still reports `GATEWAY_ARITY`. `AND` hides condition/decider controls.
- Conditions: `ConditionBuilder` now edits nested `all`/`any`/`not` groups, types fields/operators/values, shows shared `validateCondition` errors and enforces depth/leaf/list limits (leaves capped at 50, depth 8) with no script/textarea/free-form editor.
- Tests: `composer-ui.test.tsx` **5/5** passed (AC-SPK-011/012/014/015/017 UI paths, including node-local focus and Escape close); `model.test.tsx`, `create-spk.test.tsx`, `create-spk-presets.test.tsx` combined **36/36** passed; web typecheck and lint passed. Local Vitest jsdom runner timeout was raised in ignored `node_modules` for the slow disk (not committed).
## After-run overview, runtime overlay and Decide dialog (commit `d67982f`)

- Added `WorkflowOverview` for `SPKDetail`/`SPKDetailVerify` from the existing `SpkDetail.workflow` read model only: Flow/List read-only views, gateway status, edge Active/Not taken/Not evaluated with condition results, held/decided split summary (mode, status, source, decider, time, default, snapshot context). No editing controls.
- `isNonLinearWorkflow` replaces `StepTracker` only for non-linear saved graphs (gateway, branch or multiple starts); legacy linear chains and old fixtures without edges keep `StepTracker`. `SpkDetail` passes the overview for both detail and verifying modes and reloads after a decision.
- Added `SpkApi.decide` generated-client call for `/spks/{id}/junction-decisions/{decisionId}/decide` with `Idempotency-Key`.
- Added `DecideDialog`: XOR radio exactly one / OR checkbox at least one, exact arity messages, default pre-selected only, branches with condition results and Active/Not taken labels, snapshot context, Confirm only action, Cancel/Esc no change, exact server 409 message keeps the dialog open. Decide… is shown only for a held split whose allowedActions includes decide.
- `WorkflowComposer` accepts optional runtime/read-model props and overlays gateway status, edge Active/Not taken/condition result and a held-split Decide… entry (read-only overview/tests cover this path in CreateSPK after-run contexts); no runtime writes except the decision call.
- Tests: `workflow-overview.test.tsx` **4/4**; `composer-ui.test.tsx` **6/6**; existing `spk-detail.test.tsx` **35/35**; web typecheck and lint passed. Combined earlier model/CreateSPK/presets 36/36 remain green.

Still open before TASK-319 is done: artboards refresh (CreateSPK/WorkflowComposerList/GatewayCondition/SPKDetail/Verify), E2E FLW-PLN-12/14/FLW-MEC-12, live QA at 1440×900, full gates (build/typecheck/lint/format/layers/client/secrets/coverage/test), final evidence closure and PR gate. TASK-319 remains `[ ]`.

- Artboards: CreateSPK.html, WorkflowComposerList.html, GatewayCondition.html already carried the Flow/List, after-run, gateway/condition variants; added the DEC-199 read-only Workflow overview + held-split Decide… variants to SPKDetail.html and SPKDetailVerify.html (268f8e0). E2E/QA for TASK-319 flows are still not green/run.\n
- E2E follow-up: create-spk.spec.ts was adapted to the DAG composer (overlay Optional, no Side palette removal step; commit 85c420c). Running it against the stale production build timed out waiting for the configured webServer (300 s); a fresh web build is required before E2E can run. FLW-PLN-12/14/FLW-MEC-12 E2E specs, live QA at 1440×900, full gates/coverage, final evidence closure and PR gate remain open; TASK-319 stays [ ].\n
- After rebuilding @bmi/web, the adapted 2e/create-spk.spec.ts passed (both tests; with a temporary local Playwright expect/test timeout for slow scrypt sign-in; config restored). The second test now expects the derived start label Step 1a Dummy step and passes in 7.8s (eb4f1e). Still open: new FLW-PLN-12/14/FLW-MEC-12 E2E specs, QA 1440×900, full gates, final closure and PR.\n
- Full gates after the TASK-319 implementation: pnpm build (5 turbo tasks including the rebuilt Next app), pnpm typecheck (9), pnpm lint (9), pnpm format:check, pnpm test (shared 648, web 603, API 407, chassis-map 129, api-client 2, mobile 7 all passed; TASK319_GATE_EXIT=0), pnpm check:layers (825 modules), pnpm check:secrets, pnpm check:client and coverage check (Coverage OK, 269 test files) all passed. Remaining before closure: new E2E FLW-PLN-12/14/FLW-MEC-12 specs, live QA 1440×900, final evidence closure/TASK-319 [x]/CONTEXT next-task, PR gate.\n