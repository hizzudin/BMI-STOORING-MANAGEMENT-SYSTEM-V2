# TASK-211 Step banner and step card times — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Execution:** Native in this session (the implementer executes the plan inline, keeping a ledger). It runs as Subagent only if the owner answers "Ya, setujui (Subagent)" at the plan gate.

**Goal:** Every step screen carries one shared `StepBanner` (SPK number, plate, "Step n of N", module, display status, module icon, hint; `Back to SPK` on a Locked step; the Returned and Paused notes above it). The SPK detail step cards show the module icon and one line of the current phase (Open, In Progress, Paused, Submitted, Verified/Self-verified, Returned, Locked) in WIB `HH:MM:SS`, with no durations, and the card of a step the user can open carries the `.mine` brand-red outline and the twice pulse. SPKDetailVerify keeps its variant.

**Architecture:** One read field `icon: string | null` on `SpkDetailStep` and `StepWorkspace.step`, selected from the existing `assignment_modules` join (no migration, no new route). Pure helpers in `apps/web/components/spk/step-card-times.ts` choose the display status and the phase line from the existing `timeEvents` (last by attempt then id, effective time; no `started_at` fallback). `components/steps/StepBanner.tsx` wraps `PageHead`; `ModuleIcon` moves to `components/kit/ModuleIcon.tsx` with an `info`/`danger` tone; the trial and e2e seeds set the registry icons.

**Tech Stack:** NestJS, Drizzle (no migration), Zod, Next.js App Router, Vitest, Playwright.

**Spec:** `specs/design.md` §5.35 (approved as DEC-169 + DEC-170), §5.28 (the S4 correction) and §5.29; DEC-169 and DEC-170 in `PRD.md` §11.1; `docs/prd/ui.md` §7.4–7.5; `ui-action-map.md` rows SPKDetail and StepReturned; artboards SPKDetail, SPKDetailVerify, StepLocked, StepReturned, StepPaused, Stock, Mechanic, Placement, DocStep; `docs/prd/data-model.md` §9.6 (`spk_assignments`, `step_time_events`, `assignment_modules`).

## Global Constraints

- No migration, no §3/§9 change, no new route or permission. The only API change is `icon: string | null` on the two responses, from the existing `assignment_modules` join; `pnpm gen:client` follows. No second API field and no `started_at` fallback.
- Display status: **Returned only** when `status === 'Open' && returned`; otherwise `statusText(status)` (a paused or restarted In Progress step reads "In progress"). The Returned pill is the danger tone; the banner and the cards share the one rule.
- Phase lines, exactly: "Waiting to start since HH:MM:SS"; "In progress" (no Start/Resume event, no time); "Working since HH:MM:SS"; "Paused HH:MM:SS · <reason>"; "Submitted by <name> HH:MM:SS" (else the assignee, then "Submitted HH:MM:SS"); "Verified by <name> HH:MM:SS"; "Self-verified by <name> HH:MM:SS"; "Returned · waiting to start since HH:MM:SS"; "Opens when step n <module> is submitted"; step 1 "Opens when the SPK is approved". WIB `HH:MM:SS`; a `YYYY-MM-DD ` prefix only when the WIB day differs from the browser clock on SPKDetail (the `now` prop pins it in tests; the workspace `serverNow` is not read by the cards). No durations on the cards (TASK-212 and the Step time report own them).
- `StepCard` adds `previousName` and the test seam `now`; `StepCardLog` has `returnedAt`, `submittedBy`, `workingSince`, `pausedAt`, `pauseReason` and one shared `EMPTY_STEP_CARD_LOG`.
- The last Start/Resume/Pause/Submit/Return is by **attempt, then id**; its effective corrected `at` is shown; a corrected `at` never reorders.
- `.stepcard.mine` = a brand-red 2px border and the twice pulse, off under `prefers-reduced-motion`; it appears only when an execute action is listed (never a role check, DEC-93). DESIGN.md records the alarm-red banner icon and the petrol card icon (DEC-96).
- `ModuleIcon` at `components/kit/ModuleIcon.tsx` with `tone` `info` (cards) / `danger` (banner); a null or unknown name (`isIconName`) shows `grid`.
- Buttons from `allowedActions`; the banner's `Back to SPK` is the C-28 link; the card actions (Verify, Return, View step, Assign, Open step) stay as built (DEC-154, DEC-156).
- Test titles start with their ID (REQ-ENG-008, REQ-SPK-011, NFR-14, DEC-169, DEC-170, DEC-93). Stage files by name; never stage `HANDOFF_PROMPT.md`, `.impeccable/`, `check_*.js`, `apps/web/AGENTS.md`, `apps/web/next-env.d.ts`, `PRD-MANUSIA.md`, `docs/handoff/`, `.data/` or `apps/web/qa-artboard.mjs`.

## Review Focus

1. A returned-then-restarted step (In Progress, attempt 2) reads "Working since HH:MM:SS" and the "In progress" pill, never Returned; an Open attempt 2 reads "Returned · waiting to start since HH:MM:SS" and the danger pill — Task 2 (unit), Task 3 (banner) and Task 4 (component).
2. A paused step (In Progress, last event a Pause) reads "Paused HH:MM:SS · reason" while the banner pill stays "In progress" and the Paused note sits above it; Resume returns to "Working since HH:MM:SS" — Task 2 (unit), Task 3 (banner) and Task 4 (component).
3. A step with no Start/Resume event (a module without work time, a legacy row) reads "In progress" without a time; no `started_at` fallback and no second API field — Task 2 (unit) and Task 4 (component).
4. A corrected event whose `at` moves before an earlier event does not change the chosen phase or its order, and a WIB midnight value shows the date (S3, S10) — Task 2 (unit).
5. The module icon is the registry's, not hard-coded: the API returns `steps[].icon` and `workspace.step.icon` (null/unknown → the generic grid), the seeds set it, and `.mine` appears only for a step with an execute action, never for a verifier or an assigner — Task 1 (integration), Task 4 (component), Task 5 (seeds) and Task 6 (QA).

---

### Task 1: Shared icon field and the API read (RED first)

**Files:** modify `packages/shared/src/schemas/spks.ts` and `spks.test.ts`, `apps/api/src/ports/spks.ts`, `apps/api/src/ports/engine.ts`, `apps/api/src/infra/db/spk-gateways.ts`, `apps/api/src/infra/db/engine-gateways.ts`, `apps/api/src/core/spk/spk-list-service.ts`, `apps/api/src/engine/step-context.ts`, `apps/api/src/engine/step-time-service.ts`, `apps/api/src/core/approvals/completion-decision.spec.ts`; add the integration assertions in `apps/api/test/integration/engine/step-time.test.ts`.

**Interfaces (Produces):** `SpkDetailStepSchema.icon: string | null`; `StepWorkspaceSchema.step.icon: string | null`; `SpkStepRow.icon`; `EngineStepRow.moduleIcon`; `stepOf` and `spkDetailStepOf` return `icon`; `workspaceOf` returns `step.icon`.

- [ ] Step 1: tests — `REQ-ENG-008 SpkDetailStepSchema carries the module icon and accepts null`; `REQ-ENG-008 StepWorkspaceSchema.step carries the module icon`; int `REQ-ENG-008 the step workspace and the SPK detail return the registry icon` with a test module row `{ icon: 'wrench' }` (and a row with `icon: null`).
- [ ] Step 2: `pnpm --filter @bmi/shared test` and `TZ=UTC … pnpm --filter @bmi/api test:int -t "REQ-ENG-008"` → FAIL.
- [ ] Step 3: implement the two schema fields, the two gateway selects (`assignmentModules.icon`), `SpkStepRow.icon`/`EngineStepRow.moduleIcon`, `stepOf`/`spkDetailStepOf`/`workspaceOf`, and the `completion-decision.spec.ts` fixture (`icon: null`).
- [ ] Step 4: GREEN; `pnpm gen:client && pnpm --filter @bmi/api-client build`; `pnpm check:client` → 0; `pnpm check:layers` → 0.
- [ ] Step 5: commit `feat(engine): module icon on the SPK detail and step workspace [TASK-211, REQ-ENG-008, REQ-SPK-011, DEC-170]`.

### Task 2: Web display status and phase line helpers (RED first)

**Files:** create `apps/web/components/spk/step-card-times.ts`, `step-card-times.test.ts`.

**Interfaces (Produces):** `type DisplayStatus = AsgStatus | 'Returned'`; `displayStatusOf({ status, returned })`; `DISPLAY_TONES`; `StepCardLog { returnedAt, submittedBy, workingSince, pausedAt, pauseReason, pauseNote }`; `logOf(events, stepId): StepCardLog`; `stepCardLine(step, log, previousName, now): string`; `formatStepStamp(at, now): string`; the phase/status text helpers.

- [ ] Step 1: tests — `DEC-170 an Open attempt 2 reads Returned, an In Progress attempt 2 reads Working`; `DEC-170 a paused step reads Paused…reason and a resumed one Working since`; `DEC-170 a step with no Start/Resume event reads In progress`; `REQ-ENG-008 every phase line and the step-1 Locked line`; `DEC-170 the last event is chosen by attempt then id, not by a corrected at`; `NFR-14 a WIB midnight takes the date and a same-day value does not`; `DEC-170 Submitted falls back to the assignee and then to no name`.
- [ ] Step 2: `pnpm --filter @bmi/web test step-card-times` → FAIL. Step 3: implement. Step 4: PASS, web coverage kept.
- [ ] Step 5: commit `feat(web): step card display status and phase times [TASK-211, REQ-SPK-011, NFR-14, DEC-169, DEC-170]`.

### Task 3: StepBanner and the kit ModuleIcon (RED first)

**Files:** create `apps/web/components/kit/ModuleIcon.tsx`, `apps/web/components/steps/StepBanner.tsx`, `apps/web/components/steps/step-banner.test.tsx`; modify `apps/web/components/spk/ModulePalette.tsx` and `apps/web/components/spk/StepCard.tsx` (import `ModuleIcon` from the kit), `apps/web/components/steps/StepPage.tsx`, `apps/web/components/steps/step-page.test.tsx`.

**Interfaces (Produces):** `ModuleIcon({ icon, tone = 'info' })`; `StepBanner({ spkNumber, licensePlate, sequenceNo, stepCount, moduleName, status, returned, moduleIcon, hint?, actions? })` with the display status and the banner icon.

- [ ] Step 1: tests — `REQ-ENG-008 StepBanner shows the four facts, the display status, the module icon, the hint and Back to SPK on Locked`; `DEC-170 the Returned and Paused notes stay above the banner` (also their order against the banner with `compareDocumentPosition`); `DEC-170 a null or unknown icon shows the generic grid`; `DEC-170 the locked card carries the module icon` (in `step-page.test.tsx`).
- [ ] Step 2: `pnpm --filter @bmi/web test step-banner step-page` → FAIL. Step 3: implement (no artboard CSS copied; kit classes only). Step 4: PASS.
- [ ] Step 5: commit `feat(web): step banner and kit module icon [TASK-211, REQ-ENG-008, DEC-169, DEC-170]`.

### Task 4: StepCard on SPKDetail and SPKDetailVerify (RED first)

**Files:** modify `apps/web/components/spk/StepTracker.tsx`, `apps/web/components/spk/SpkDetail.tsx`, `apps/web/app/globals.css` (`.stepcard.mine` and its pulse), `apps/web/components/spk/spk-detail.test.tsx`, `apps/web/components/spk/assign-step-dialog.test.tsx` and `apps/web/components/steps/step-page.test.tsx` (fixtures gain `icon`), `apps/web/e2e/steps-flw-mec-04.spec.ts` and `apps/web/e2e/steps-flw-pln-05.spec.ts` (the two card-line expectations: "Submitted by …" and "Verified by …").

**Interfaces:** `StepCard` gains `previousName` and the `now` test seam; `SpkDetail` builds the log by attempt/id, passes `previousName` and `now`, and the card uses the icon and `.mine`; the Verify variant keeps its line, no tracker/context/outline, and keeps `View step`.

- [ ] Step 1: tests — every phase line and the Verify variant; the module icon; `.mine` only with an execute action and absent on the verifier, assign-only and Verify cards; the Verify variant's three `View step` links; a returned-then-restarted step ("Working since", never Returned); the tracker's Returned label; the correction-order case; the WIB cross-midnight date; the two updated E2E expectations (a ruling: the card line is covered by the component RED, the full E2E run in Task 5 is the regression; no new FLW).
- [ ] Step 2: `pnpm --filter @bmi/web test spk-detail step-page` → FAIL. Step 3: implement the card, the log wiring and the CSS. Step 4: GREEN; no mocked-API test replaces the E2E.
- [ ] Step 5: commit `feat(web): step cards with phase times on the SPK detail [TASK-211, REQ-SPK-011, NFR-14, DEC-169, DEC-170]`.

### Task 5: Seeds and the E2E regression

**Files:** modify `apps/api/src/infra/db/trial/trial-seed.ts`, `apps/api/src/infra/db/e2e-database-cli.ts` (add the `icon` column and values: trial Stock `box`, Part Purchase `cart`, Mechanic Action `wrench`, Dummy null; e2e Stock `box`, Mechanic `wrench`, codeless and Dummy null; a Document row, when one is added, uses `documents`, not the kit-less `doc`); no migration.

- [ ] Step 1: seed the icons (no migration); the `trial-seed.test.ts` Dummy row stays `icon: null`.
- [ ] Step 2: build shared/API/web, start the E2E stack (`E2E_SERVER_START_MS=300000`, `workers: 1`) and run `spk-list.spec.ts`, `steps-flw-pln-05.spec.ts`, `steps-flw-mec-04.spec.ts`, `steps-flw-mec-07.spec.ts`, `steps-flw-pln-09.spec.ts`, `approvals-flw-apr-01.spec.ts` → PASS (the regression of SPKDetail, SPKDetailVerify, StepLocked and StepReturned; no new FLW). The **whole E2E suite runs before the PR** (final review C1).
- [ ] Step 3: commit `feat(seed): module icons in the trial and e2e data [TASK-211, REQ-ENG-008, REQ-SPK-011]`.

### Task 6: Gates, final review, QA, evidence and specs

- [ ] Gates: `pnpm build`, `typecheck`, `lint`, `format:check`; unit shared/API/web; full integration (`TZ=UTC TEST_DATABASE_URL=… pnpm --filter @bmi/api test:int`, the known local-only failures listed, never counted as passed); `pnpm check:layers`, `check:client`, `check:secrets`; `node specs/tools/check-coverage.mjs --tests` → Coverage OK.
- [ ] Final whole-branch review by a fresh read-only reviewer (the plan's Review Focus; fix Critical/Important test first, list deferred minors). The note's ADR-0002 review is already recorded in §5.35.
- [ ] QA on `bmi_trial` at **1440 × 900** against the artboards: SPKDetail (Verified, Open + `.mine` + the pulse, In Progress, Paused, Returned, Locked; Submitted on SPKDetailVerify), SPKDetailVerify, StepLocked, StepReturned, StepPaused, and the banner on the trial's Stock/Mechanic step pages (the form area is empty until its module task; compare the four module artboards' banner). Reach the states through the UI (Start, Pause, Resume, Submit, Return) or the trial seed; the seeded icons must show. Record any drift.
- [ ] `specs/evidence/TASK-211.tdd.md` (owner questions/DECs, ADR-0002 review, plan and execution ledger, TDD RED/GREEN per suite, gates and local-only failures, QA table, final review, rulings, skills not invoked); `tasks.source.mjs` `done: true` + `build-tasks.mjs` + `check-coverage.mjs`; CONTEXT row 63; AGENT_LOG with the workflow audit; commit `docs(spec): TASK-211 evidence and session log [TASK-211]`; push; **stop before the PR** and wait for "Ya, buat PR".

## Plan self-check

- [x] Every requirement has a task: REQ-ENG-008 (Task 3, with the card in Task 4), REQ-SPK-011 (Task 4), NFR-14 (Task 2), DEC-169/DEC-170 (all tasks).
- [x] Every step produces exactly one thing (a schema field, a helper, a banner, a card, a seed, a gate).
- [x] Names and types match across tasks: `icon`, `StepCardLog`, `displayStatusOf`, `StepBanner`, `ModuleIcon` at `components/kit/`, `.stepcard.mine`, `previousName`, `moduleIcon`.
- [x] Review Focus has five items, each owned by a named test.
- [x] The plan is concise; it names files and interfaces, not code bodies.
