# TASK-319 — Whole-branch review against PRD/Spec (findings, not approval)

Reviewed branch `feat/phase3-task319-workflow-composer` at `65f308d` + working tree fixes (`5718185`), against PRD DEC-184/DEC-191..204, `specs/design.md` §5.44, plan `2026-12-25-task319-composer-and-overview.md`, and the five artboards. **Not ready for final gate/PR.**

## Confirmed substantially implemented

- DEC-200/DEC-203 condition catalogue: `/spks/options` exposes typed core + persisted module `conditionFields`; `spksApi.decideSplit` generated client path is E2E-proven.
- DEC-202 composer scope: CreateSPK/Edit Draft holds `ComposerPlan`, saves/submits `steps/gateways/edges`; preset application is linear; Save-as-preset is linear-only.
- DEC-201 partial hook: `hideOptional` can suppress Optional for a step carrying shared data.
- DEC-204 placement: non-linear overview replaces only the linear tracker; legacy linear keeps StepTracker; verify cards remain below; read-only overview has no Add gateway/Undo/Remove node. E2E passes for linear/legacy and non-linear overview/Decide.
- DEC-199 Decide entry: held split allowedActions gating, Default/Manual decision sources, exact 409 sentence, stale second decision E2E passes.
- `/spks/options` catalogue contract and generated client are valid; API focused test + E2E save/load passed.
- Web production build via `next build --webpack` exit 0; typecheck green.

## Update after focused fix

- Finding 6/7: `overviewPlan` now maps `SpkDetailStep.id` to canonical `Step:<id>` keys (not sequenceNo), fixing the orphaned-edge/misclassified-linear bug; unit test updated and passed 1/1. Read-only canvas now spans full width. Recaptured `SPKDetail.png` visibly shows the DAG. Non-linear verify uses the same corrected mapping; a separate verify-DAG screenshot/test is still pending.
- Finding 1 is partially improved (composer CSS added; recaptured screenshots show styled cards/dialogs and a DAG in SPKDetail), but artboard parity is still incomplete because Flow clipping/layout and GatewayCondition UX remain as reported in `QA-ARTBOARD-REVIEW.md`.

## Findings requiring correction before Task 10 closure

1. **[Blocker, PRD DEC-184/R-12..R-16 / design §5.44 artboard parity]** Composer/overlays are unstyled: no CSS selectors exist for the new classes (`composer-*`, `flow-*`, `overlay-backdrop`, `step-detail-overlay`, `gateway-editor`, `condition-editor`). Screenshots show native controls/text nodes and invisible edges, not the artboard. See `QA-ARTBOARD-REVIEW.md` F1.
2. **[Blocker, R-16/R-72/R-74 / GatewayCondition artboard]** Gateway/condition UX is split into a minimal kind dialog and a separate edge-condition dialog; no branch cards, per-branch all/any/not condition builders, operator restriction by field type, literal-list inputs for `in`/`not_in`, preview string, or unified decider/default flow. F2.
3. **[Major, R-21/R-22/R-25/R-29/R-30/M5 / §5.44]** `validatePlan` messages are never rendered in the composer and do not gate Save/Submit; unconnected gateways/arity/cycle errors surface only as API alert after save. F6.
4. **[Major, R-14/touch/keyboard]** `Insert here` on an edge is a drop-only `<button>` with no `onClick`/keyboard action; no node drag-move or `Move…` alternative exists (`Composer` positions are static `autoLayout`), and selection/focus states are absent. Artboard/requirements for keyboard/touch editing and selection are not met. F3.
5. **[Major, DEC-201]** Shared-step hook is only a synthetic `shared` cast on a type that has no shared field; no shared badge/row or real shared-data path is implemented or tested. F5.
6. **[Major, DEC-199 verify]** `5718185` adds non-linear overview in verifying mode after the last build/screenshot set; that exact path has no green test evidence yet (unit worker timeout after change; typecheck passed). Rebuild and verify before closure. F7.
7. **[Major, DEC-204 read-only affinity]** `SpkWorkflowOverview` passes `modules={[]}`, so untitled nodes show raw module codes rather than module names; the read-only view still exposes the same generic `Details` controls as authoring and lacks runtime visual treatment. F4.
8. **[Medium, evidence]** Artboard HTML updates are lightweight variant additions for SPKDetail/Verify, not full visual recapture; five implementation screenshots do not prove parity (`SPKDetailVerify.png` is legacy linear, not DAG verify). F8.
9. **[Medium, evidence/FLW-PLN-12]** workflow-composer E2E covers two-step linear editing and save/reload only; gateway branches, condition groups/default radio, drag-morph, keyboard/touch and invalid-plan feedback remain untested. F9.
10. **[Closure]** Full gate suite (all-package build, full lint/format/layers/client/secrets/coverage, API/client/shared regressions), `CONTEXT.md`/`AGENT_LOG.md`/task source `done: true`, and a fresh whole-branch reviewer sign-off are still pending. Do not request PR until fixed and re-verified.

## Evidence-backed passes (not a substitute for the findings)

Real E2E passing: `create-spk` 2/2; `workflow-composer` FLW-PLN-12 1/1; `workflow-decision` FLW-PLN-14+FLW-MEC-12 2/2 (Manual, stale 409, Default source); `spk-detail-dag` legacy linear 1/1. Composer/decision unit tests 20/20. Targeted ESLint on ten flagged files 0/0. Build exit 0. See `TASK-319.tdd.md`.
