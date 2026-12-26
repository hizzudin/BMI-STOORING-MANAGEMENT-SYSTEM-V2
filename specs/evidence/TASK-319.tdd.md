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
