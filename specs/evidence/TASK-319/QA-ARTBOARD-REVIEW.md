# TASK-319 — Artboard vs implementation QA (findings, not a pass)

Date: 2026-12-26. Method: rendered all five `Design Artifact/spk` HTML files at 1440×900 with Chromium (artboard-*.png in this folder) and captured the live implementation at the same viewport (CreateSPK.png, WorkflowComposerList.png, GatewayCondition.png, SPKDetail.png, SPKDetailVerify.png). Compared structure, styling and interaction affordances against `specs/design.md` §5.44, PRD DEC-184/DEC-191..204, and the four related spec sections.

## Verdict

**FAIL / visual parity not achieved.** Functional E2E paths pass, but the implementation is still materially different from the artboards. This is a release blocker for TASK-319/S10; Task 10 remains open.

### DAG mapping + full-width read-only canvas fix recapture

`SpkWorkflowOverview` now maps `SpkDetailStep.id` to canonical workflow keys `Step:<assignment id>` (instead of `Step:<sequenceNo>`), and read-only `.composer-flow.is-readonly .composer-flow-body` uses one full-width canvas column. Unit test `spk-workflow-overview.test.tsx` was updated to real `SpkDetailStep` shape and passed 1/1; web typecheck green; production build exit 0; extended-timeout `workflow-artboards.spec.ts` recaptured the five screenshots **1 passed (1.9m)**. The current `SPKDetail.png` now visibly shows the read-only DAG Flow with three positioned nodes, two branch edges and `Decide…`; the verify conditional uses the same corrected `overviewPlan` for non-linear graphs. Remaining visual/UX findings below still apply.

### Post-fix recapture (commit 6c07a7e CSS)

Extended-timeout recapture (`E2E_SERVER_START_MS=600000`) passed in 5.9m and replaced the five implementation screenshots. The composer now has styled toolbars, dotted canvas, node cards, pills and dialog chrome; overlays are usable and read-only can be distinguished. Remaining visual blockers after recapture: Flow canvas at 900px viewport still clips/overlaps the second node and its edge labels/controls, the palette is a vertical card rather than the artboard's horizontal strip, and the condition overlay is still a generic leaf dialog rather than the GatewayCondition branch-card UX. F1 is therefore **partially improved, still FAIL**; F2 remains open.

## Findings (severity, evidence, required correction)

### F1 — BLOCKER: composer has no visual styling
`rg` over `apps/web` CSS finds no selectors for `composer-flow`, `composer-toolbar`, `flow-canvas`, `flow-node`, `flow-edge`, `flow-edge-label`, `composer-palette`, `overlay-backdrop`, `step-detail-overlay`, `gateway-editor`, `condition-editor`. The live `CreateSPK.png`/`GatewayCondition.png` show unstyled native buttons and controls, plain text nodes, no node cards/diamonds/edges, no positioned layout, and the toolbar appears above a vertical Modules card. Artboard `CreateSPK.png` has a horizontal pill toolbar, Modules palette strip, positioned node cards/diamond gateways, SVG arrows and labels inside a dotted, bounded flow panel. Required: add DESIGN.md-token-based styling for every new class used by Composer and overlays; recapture screenshots and compare side-by-side.

### F2 — BLOCKER: gateway/condition UX does not match GatewayCondition artboard
Implementation uses a small `GatewayEditor` dialog with one `<select>` for six kinds and a separate `ConditionEditor` dialog opened per edge (only one leaf/group at a time, raw operator names, all operators offered regardless of field type, no branch cards or branch previews). Artboard `artboard-GatewayCondition.png` requires an overlay titled Edit gateway with AND/XOR/OR + Join/Split segmented controls, Decider role field, explicit branch cards (BRANCH 1/2, target title, Default branch radio), per-branch condition groups (all/any/not), typed operator lists and preview strings, plus the locked-decision note. Required: unify gateway and branch conditions in the gateway editor, restrict operators by field type, add branch/default controls and preview; then retest with the catalogue from `/spks/options`.

### F3 — MAJOR: Flow/List toolbar and canvas not at artboard parity
Implementation screenshot lacks title/description labels and hierarchy from `CreateSPK.png`; `Flow`/`List` render as unstyled buttons; `Auto layout` appears as a raw button; palette is vertical `Modules` card; nodes are `<article>` text blocks; edges are not visibly drawn; there is no dotted grid, node number/module icon, status/optional/flags, or selected/focus state. Required: style/interaction parity and a visual comparison pass.

### F4 — MAJOR: read-only overview still visually unstyled and may expose confusing affordances
`SpkWorkflowOverview` reuses `Composer` with readOnly, but the read-only view still renders `Details` buttons on nodes/gateways and the same unstyled Flow/List controls. It does not visibly distinguish the runtime active/skipped branches from editable nodes except text; no artboard-level hierarchy/status treatment. Required: verify DEC-199/204 read-only affordance against refreshed SPKDetail/SPKDetailVerify artboards; label/details controls must read as view-only, not edit.

### F5 — MAJOR: shared-step hook is not implemented beyond an optional flag
DEC-201 allows a reserved conditionally shown shared badge/row; implementation only has `hideOptional` and checks a synthetic `shared` property that `ComposerStepDraft` does not define. No shared badge/row exists when shared data exists. Acceptable only if explicitly treated as deferred follow-up; otherwise add the reserved hook/test or record the limitation in spec/evidence.

### F6 — MAJOR: validation feedback is not shown in the composer
`validatePlan` exists in `model.ts`, but `Composer`/CreateSPK does not surface `messagesByNode`/`messagesByEdge`; Save/Submit relies on the API error alert. Users can add an unconnected gateway or invalid branch without inline feedback until save. Artboard/design require node-local and gateway-arity feedback. Required: display validation messages near nodes/edges and gate save/clear errors as specified.

### F7 — MAJOR: some DEC-199 verify-state behavior was changed after screenshots/build
Commit `5718185` added non-linear overview on SPKDetails verifying branch after the last production build/screenshot capture; no green unit/E2E evidence for that exact path yet (spk-detail test retries hit local Vitest worker timeout after the change, typecheck passed). Rebuild, rerun SPKDetail tests and add a verify-mode DAG assertion before claiming closure.

### F8 — MEDIUM: screenshots/artboards prove presence, not parity
The five `specs/evidence/TASK-319/*.png` files are implementation captures; `artboard-*.png` are the control renders now committed. Earlier claims that artboards were refreshed are accurate only for lightweight variant text; no pixel/structure comparison pass was completed before this report. `SPKDetailVerify.png` captures the legacy linear verify page, not a non-linear verify overview.

### F9 — MEDIUM: E2E coverage names overstate scope
`workflow-composer.spec.ts` covers two-step linear Flow authoring via buttons/select edits, save/reload and List readiness. It does not exercise gateway creation with branches, condition builder groups/default radio, keyboard/touch authoring path, drag-morph, or invalid-plan messaging. `FLW-PLN-12` therefore is only partially evidenced. `FLW-PLN-14` manual/default/stale paths and FLW-MEC-12 read-only overview are covered and passing.

## Already-verified functional paths (do not confuse with visual QA)

- Real E2E: CreateSPK regression 2/2; workflow-composer 1/1; workflow-decision 2/2 (Manual + stale 409 + Default source + FLW-MEC-12); legacy SPKDetail linear 1/1.
- Composer/decision unit tests: 20/20 across eight files.
- Web production build via `next build --webpack`: exit 0; targeted ESLint on the ten previously failing files: 0/0.
- Pending: full repository gate suite, evidence/CONTEXT/AGENT_LOG/task-source closure, final fresh whole-branch review, and all above UI fixes with recaptured evidence.
