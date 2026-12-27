# TASK-319 — Read-only visual audit of SPK detail and SPK detail verify

Date: 2026-12-27
Scope: implementation vs the approved artboards at `HEAD aaf0cce` (artboard-only changes; UI code and CSS not edited by this audit).
Approved targets:
- `Design Artifact/spk/SPKDetail.html` — all five screen blocks: `SPKDetail`, `SPKDetailWarehouse`, `SPKDetailDriverCall`, `SPKDetailStockOpname`, `SPKDetailStockOpnameBlind`.
- `Design Artifact/spk/SPKDetailVerify.html` — `SPKDetailVerify`.

Evidence read:
- `specs/evidence/task319/artboard-SPKDetail-parallel-screen.png`
- `specs/evidence/task319/artboard-SPKDetailVerify-parallel-screen.png`
- `specs/evidence/task319/artboard-SPKDetailWarehouse-allblocks.png`, `...DriverCall...`, `...StockOpname...`, `...StockOpnameBlind...`
- `apps/web/components/spk/SpkDetail.tsx`, `StepTracker.tsx`, `composer/WorkflowOverview.tsx`, `apps/web/app/globals.css`.

This is an audit only. No UI, CSS, tests or artboards were changed.

## Gap matrix

| # | Gap | Current implementation evidence | Approved artboard target | Severity |
|---|---|---|---|---|
| G1 | **SPKDetailVerify has no workflow graph at all** | `SpkDetail.tsx` computes `verifying = spk.status === 'Pending_Verification'` (line 150) and hides both branches with `!verifying` (line 193); no `WorkflowOverview` or `StepTracker` is rendered in that state. | `SPKDetailVerify` shows the compact static DAG above the step list, including verified, submitted, unlocked and locked states. | P0 |
| G2 | **Linear, single-step, warehouse and stock-opname states still use old StepTracker** | `SpkDetail.tsx` line 194–201: only `isNonLinearWorkflow(detail)` gets `WorkflowOverview`; everything else gets `<StepTracker steps={steps} />`. `StepTracker.tsx` renders the old `.steps` number/circle sequence. | Every SPKDetail screen block uses the compact static DAG; old step tracker is replaced, not conditionally retained. | P0 |
| G3 | **Non-linear overview is the full composer canvas, not a compact static graph** | `WorkflowOverview.tsx` lines 184–253 render a `workflow-overview card white` with Flow/List toggle (lines 185–199), `flow-viewport` (CSS: **620px** height, grid, zoom controls), full node cards with `Active:`/`Not taken:` text, edge list, and decision detail. It also allows Flow/List switching. | Compact static graph: no zoom/pan controls, no Flow/List toggle, no port dragging, height limited to the approved compact block (~112px graph track), only step title + status + colour indicator; read-only. | P0 |
| G4 | **Step cards do not use the approved composer-list row geometry** | `.stepcard` in `globals.css` lines 1253–1301: `padding: 12px 16px`, `gap: 14px`, `border-radius: var(--radius-card)` (~22px), `background: var(--frost)`, no resting border; `.num` is 40px; `.stepcard + .stepcard` has 8px margin. `StepCard` renders num + module icon + text + status pill + actions. | Approved step list row: `.wf-step-list` gap 6px; rows `padding: 7px 10px`, `gap: 8px`, radius 12px, 1px hairline border, white background, compact number/icon sizing, same row actions (Assign, Verify, Return, View/Open step) kept at right. | P0 |
| G5 | **No compact graph exists for the new parallel AND split/join case** | `WorkflowOverview` draws full layout using `layoutPositions(plan)` and full-size node cards; gateways are full 64px diamonds. There is no compact stacked-branch layout and no compact AND split/join diamond styling in the SPK detail UI. | Compact graph shows `Stock → AND split → [Part Purchase | Mechanic Action] → AND join → Part Replacement` with branches stacked, green done connectors, red current connectors, neutral future connectors, and AND diamonds. | P0 |
| G6 | **Runtime state-to-colour mapping and wording are not aligned with the approved compact legend** | Current node text uses `status Needs_Decision`/`Active:`/`Not taken:` and `runtimeGatewayStatus`; WorkflowOverview uses green/red only for edges (`active`/`not-taken`). No compact mapping for Done=green, Current=red, Not active=grey, Not taken=dashed. | Legend: Done (green), Current (red), Not active (grey). Each node carries status text; not-taken branches are dashed/muted. Status must never rely on colour alone. | P1 |
| G7 | **Compact graph presentation differs in information density and copy** | Full overview includes Flow/List toggle, `Read-only workflow · saved graph`, edge list, full decision details; node cards include status and branch text beyond the compact target. | Compact block has only: `Workflow`, Done/Current/Not active legend, compact nodes (number/check, title, status), tiny read-only note; no debug/detail JSON, no extra edge list or canvas chrome. | P1 |
| G8 | **Decision action placement is unresolved against the minimal artboard** | `WorkflowOverview.tsx` renders `decisionButton(key)` inside full nodes and `DecideDialog` is invoked from that button; the approved compact artboard intentionally shows only title/status/colour and does not draw a Decide button. | Must keep held-split Decide action reachable (runtime requirement) without adding unapproved visual chrome to the compact graph. Needs placement in the step list row or an approved artboard amendment before implementation. | P1 |
| G9 | **SPKDetail still branches on runtime graph shape instead of using one consistent detail/verify rendering contract** | `SpkDetail.tsx` uses `isNonLinearWorkflow(detail)` only; no shared compact-graph view model or component; `verifying` branches also change the step card variant and suppress side context. | Same compact DAG + composer-style step list contract across detail and verify, all five screen variants, linear/single/branching graphs. | P0 |
| G10 | **Tests and evidence still assert the old presentation** | Existing `StepTracker`/`WorkflowOverview` tests and E2E flows exercise old `.steps` and full overview only; no assertions for compact graph in `Pending_Verification`, all variants, compact height, absence of zoom/Flow-List chrome, or composer-style row geometry. | After implementation: unit mapping tests, component tests per graph shape/status, 1440×900 screenshot comparison against approved artboard, and E2E detail/verify flows. | P1 |

## Implementation plan (not started)

1. **Define the compact graph view model** from the existing workflow plan + runtime (`layoutPositions`, gateways, edges, step status). Map status to `done | now | later | not-taken` and words (`Verified`, `Open`, `In Progress`, `Submitted`, `Locked`) without changing API/data.
2. **Build one read-only `CompactWorkflowGraph`** for the Steps tab:
   - compact fixed-height track (~112px) with stacked parallel branches and AND/XOR/OR split/join diamonds;
   - no zoom, pan, drag, ports, Flow/List toggle, edge-list or decision JSON;
   - text + colour for every step; dashed/muted not-taken branches.
3. **Use it in both modes** — detail and `Pending_Verification` — replacing `StepTracker` and full `WorkflowOverview` on SPKDetail; remove the `isNonLinearWorkflow` rendering branch. All five SPKDetail screen blocks and SPKDetailVerify then share the same contract.
4. **Create scoped composer-style step-list styles** for SPK detail/verify, recreated from design tokens (do not import artboard HTML/CSS): 6px row gap, 7×10px padding, 8px inner gap, 12px radius, 1px hairline, compact num/icon, right-aligned status/actions. Keep `Verify`, `Return`, `Assign/Reassign`, `View step`/`Open step` and existing permissions/capabilities.
5. **Resolve G8 without visual invention**: confirm placement of the held-split `Decide` action (suggest keeping it in the affected step row). If it needs a new graph affordance, update/approve artboard first.
6. **Tests/evidence**: add status mapping unit tests; component tests for linear, single, parallel split/join, warehouse, stock-opname blind and `Pending_Verification`; assert compact graph present, no zoom/Flow-List chrome, row layout classes/measurements; update 1440×900 screenshots and E2E FLW-PLN-12/14/FLW-MEC-12.
7. **Gate**: typecheck/lint/format/tests/build/E2E/QA side-by-side; TASK-319 remains `[ ]` until approved screenshots and full PR gate.

## Explicitly out of scope for this audit

- No edits to `apps/web` code/CSS.
- No edits to `Design Artifact` artboards.
- No change to PRD, data model, API or permissions.
