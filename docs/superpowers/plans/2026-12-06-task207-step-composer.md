# TASK-207 Step composer in Create SPK — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Planner or the System Admin composes an SPK's steps in Create SPK (palette, drag, Add step, Move up/down, Remove, per-step roles, verifier, optional flag, module fields, live Checks), saved with the SPK and checked at Submit and at approval.

**Architecture:** One shared pure layer in `@bmi/shared/src/registry/` (step schemas, `stepValuesProblem`, `composerChecks`, `unavailableModule`) used by the web live and by `core/spk` and `core/approvals` on the server. `SpkService` saves the whole step list with the fields in one `runIdempotent` transaction through two new ports (`SpkStepGateway`, `ModuleUseGateway`). The web composer is a controlled component reused later by the other Create SPK screens.

**Tech Stack:** NestJS, Drizzle + plain SQL migrations, Zod, Next.js App Router, Vitest, Playwright.

**Spec:** `specs/design.md` §5.31 (with its Review changes, which win), DEC-159, DEC-160 in `PRD.md`.

## Global Constraints

- Never name a module code outside `modules/`, migrations and tests (static checks of §5.26); the trial and e2e seeds are excepted by name.
- `core/*` never imports `engine/` or `modules/`; the engine imports only `core/(iam|idempotency|steps)` (`.dependency-cruiser.cjs`, unchanged).
- Buttons from `allowedActions`, never role names (DEC-93).
- Every mutating SPK route needs `Idempotency-Key` (NFR-01); saves at the version on screen, 409 when stale (NFR-03).
- Sentences: "Add at least one step before submitting.", "Step n needs its details.", "Step n needs <label>.", "Step n has no executor role.", "This module is not available for new steps." (409), "Choose the module from the palette." (400).
- Test titles start with their ID (AC-SPK-003, AC-REG-001, AC-REG-002, AC-REG-004, REQ-REG-005, REQ-SPK-017, TX-02, FLW-PLN-01).
- Stage files by name; never touch the untracked `HANDOFF_PROMPT.md`, `.impeccable/`, `check_*.js`, `apps/web/AGENTS.md`, `apps/web/next-env.d.ts`, `PRD-MANUSIA.md`.

## Review Focus

1. A draft saved twice with only a field changed must keep its step ids (no replace) — Task 4 (int: ids equal after a fields-only save).
2. A step whose module was deactivated after it was saved stays editable and movable, and Submit still passes — Task 4 (int: REQ-REG-005 kept step).
3. A retry of Submit after a refused check replays the refusal and saves nothing — Task 4 (int: same key twice, step list unchanged, status Draft).
4. A keyboard user moves a step to the top: focus must not fall to `body` — Task 7 (web test: focus on Move down after Move up disables).
5. A number field typed as "12,5" (Indonesian decimal) or left blank — blank counts as no value, "12,5" is read as 12.5, a non-number is refused at save with one sentence — Task 1 (`stepValuesProblem`) and Task 7 (input parses after replacing `,` by `.`).

---

### Task 1: Shared composer layer

**Files:**
- Modify: `packages/shared/src/registry/index.ts` (icon, field-key and select-option rules)
- Create: `packages/shared/src/registry/composer.ts`, `packages/shared/src/registry/offerable.ts`, tests `composer.test.ts`, `offerable.test.ts`
- Modify: `packages/shared/src/schemas/spks.ts`, `spks.test.ts`, `packages/shared/src/index.ts` exports

**Interfaces (Produces):**
- `ModuleRowSchema.icon: string | null` (`/^[a-z][a-z0-9-]{0,39}$/`); `ConfigSchemaSchema` and `CreationSchemaSchema` refine: distinct `fields[].key`, a `select` has at least one option.
- `StepValue = string | number | boolean`; `StepConfigSchema = z.object({ options: z.record(StepValue).default({}), details: z.record(StepValue).default({}) }).passthrough()`.
- `ComposerStepSchema` strict `{ module: string(1..40), executorRoles: Role[] (distinct, may be empty), verifierRole: 'Planner' | 'System_Admin', isOptional: boolean, options: Record<string, StepValue>, details: Record<string, StepValue> }`; type `ComposerStep`.
- `ComposerModuleSchema` = `ModuleRowSchema.omit({ scopeRules, completionSection }).extend({ offered: boolean })`.
- `stepValuesProblem(fields: Field[], values: Record<string, StepValue>): string | null` — unknown key, wrong type (number finite, boolean, select in its options, text a string); a blank string is no value.
- `type ComposerCheck = { key: string; level: 'ok' | 'error' | 'warning'; sentence: string; stepNo?: number }`.
- `composerChecks({ vehicleInactive: boolean, steps: ComposerStep[], modules: Pick<ComposerModule, 'code' | 'name' | 'configSchema' | 'creationSchema'>[] }): ComposerCheck[]` — order: vehicle ("Vehicle is not Inactive" / "This vehicle is Inactive."), steps ("At least one step" / "Add at least one step before submitting."), roles ("Every step has an executor role" / "Step n has no executor role."), details ("Every step has its details" / per step "Step n needs its details." — a required section with lists is empty when every list is empty, which is always the case until a module task adds list data; a fields-only required section is empty when no field has a value — and "Step n needs <label>." for each required creation or config field without a value).
- `canSubmit(checks): boolean` (no `error`).
- `sameSteps(a: ComposerStep[], b: ComposerStep[]): boolean` (order matters, roles as a set, values compared after dropping blank strings).
- `unavailableModule(rows: { code: string; isActive: boolean }[], codes: string[], isImplemented: (code: string) => boolean): 'missing' | 'unavailable' | null`.
- `SpkRequestSchema` gains `steps: ComposerStep[]` (at most 50, default `[]`); `SpkUpdateRequestSchema` likewise; `SpkSubmitRequestSchema` = `SpkUpdateRequestSchema`; `SpkSchema` gains `steps: (ComposerStep & { sequenceNo: number })[]`; `SpkFormOptionsResponseSchema` gains `modules: ComposerModule[]`.

- [ ] Step 1: tests — `REQ-SPK-017 composerChecks lists the checks in order with ok rows`; `AC-REG-001 no step is an error "Add at least one step before submitting."`; `AC-SPK-003 a required section with a list and no line is "Step 1 needs its details." even when its field is filled`; fields-only required section empty; `required config field "Step 2 needs Odometer."`; `"Step 1 has no executor role."`; `canSubmit ignores warnings`; `stepValuesProblem` (unknown key, "abc" for a number, a select value outside its options, blank is no value); `StepConfigSchema reads {} as empty`; `sameSteps` (role order ignored, step order matters); `unavailableModule` (missing, inactive, unimplemented, ok); the row schema refuses duplicate keys and an empty select; the request schemas.
- [ ] Step 2: run `pnpm --filter @bmi/shared test` → FAIL (not defined).
- [ ] Step 3: implement.
- [ ] Step 4: run → PASS, coverage of `@bmi/shared` kept.
- [ ] Step 5: commit `feat(shared): step composer schemas and checks [TASK-207, REQ-SPK-017, REQ-REG-004, DEC-159, DEC-160]`.

### Task 2: Migration 0018, icon, dummy row and seeds, contract case

**Files:** create `apps/api/migrations/0018_assignment_modules_icon.sql`; modify `apps/api/src/infra/db/schema/index.ts` (icon), `apps/api/src/modules/dummy/dummy-module.ts` (`icon: null`), `apps/api/test/integration/harness/modules.ts` (`insertModuleRow` writes icon), `apps/api/src/infra/db/registry-gateways.ts` (reads icon), `apps/api/src/infra/db/e2e-database-cli.ts` (dummy row icon NULL), `apps/api/src/infra/db/trial/trial-seed.ts` (the dummy row from `dummyModule.row`, DEC-160), `apps/api/test/integration/registry/module-contract.suite.ts` (S7 case), a migration test under `apps/api/test/integration/db/`.

- [ ] Step 1: tests — `DEC-159 migration 0018 adds assignment_modules.icon varchar(40) null`; the drift test (existing) covers Drizzle; contract suite `DEC-160 the module accepts every step_config the composer saves for its row`; trial seed `DEC-160 the trial holds the dummy row`.
- [ ] Step 2: RED. Step 3: implement. Step 4: `TZ=UTC pnpm --filter @bmi/api test:int -t "DEC-159|DEC-160|drift|REQ-REG-006"` → PASS.
- [ ] Step 5: commit `feat(registry): module icon column, dummy row in the trial [TASK-207, DEC-159, DEC-160]`.

### Task 3: Ports and gateways

**Files:** `apps/api/src/ports/registry.ts`, `apps/api/src/ports/spks.ts`, `apps/api/src/infra/db/registry-gateways.ts`, `apps/api/src/infra/db/spk-gateways.ts`, `apps/api/src/engine/registry/registry-service.ts` (uses `unavailableModule`, re-exports the moved errors), `apps/api/test/integration/spk/spk-gateway.test.ts`.

**Interfaces (Produces):**
- `ports/registry.ts`: `ModuleNotFoundError`, `ModuleUnavailableError` (moved); `interface ModuleUseGateway { holdForUse(codes: readonly string[]): Promise<StoredModuleRow[]>; rows(): Promise<StoredModuleRow[]> }`; `RegistryGateway extends ModuleUseGateway`.
- `ports/spks.ts`: `SavedStep = ComposerStep & { id: number; sequenceNo: number }`; `interface SpkStepGateway { list(spkId: number): Promise<SavedStep[]>; replace(spkId: number, steps: ComposerStep[]): Promise<void> }`; `StepReplaceDefectError`; `SpkGateways` gains `steps: SpkStepGateway`, `modules: ModuleUseGateway`, `idempotency: IdempotencyGateway`.
- `replace`: refuses with `StepReplaceDefectError` when a step of the SPK has `team`, `location_lat`, `stooring_rate_id`, `assigned_to` or `opened_at` set, or a row of `step_time_events`, `spk_attachments` or `spk_parts` references it; otherwise `DELETE` then one multi-row `INSERT` with `step_config = { options, details }`.

- [ ] Step 1: gateway int tests — `REQ-SPK-017 replace writes steps 1..n with step_config {options, details}`; `DEC-160 replace refuses a step with a location as a defect`; `list reads a '{}' step_config as empty options and details`.
- [ ] Step 2–4: RED, implement, GREEN (`-t "spk-gateway|REQ-SPK-017"`); the registry tests stay green (`-t "REQ-REG"`).
- [ ] Step 5: commit `feat(spk): step and module-use gateways [TASK-207, REQ-SPK-017, DEC-160]`.

### Task 4: SpkService and routes (integration RED first)

**Files:** create `apps/api/test/integration/spk/step-composer.test.ts` (test-only modules: one whose creation section is required with lists `['parts_with_quantity']` and no fields; one whose required section has a required text field `what`; plus the dummy; through `MODULE_LIST`), `apps/api/src/core/spk/spk-service.spec.ts`; modify `apps/api/src/core/spk/spk-service.ts`, `apps/api/src/http/spks/spks.controller.ts`, `apps/api/src/app.module.ts` (wiring); existing callers `test/integration/spk/{create-spk,spk-cancel,spk-list,spk-approver-cancel}.test.ts`, `test/integration/approvals/approvals.test.ts`, `test/integration/engine/{step-submit,step-time}.test.ts`, `test/integration/harness/modules.ts`, `test/integration/trial/trial-seed.test.ts`; `packages/api-client` regenerated.

**Interfaces:** `SpkService.create(actor, request: SpkRequest, key)`, `update(actor, id, request: SpkUpdateRequest, key)`, `submit(actor, id, request: SpkSubmitRequest, key)` → `Promise<IdempotentResponse>` with body `{ spk: Spk }`; `options` adds `modules`; the constructor gains `catalog: ModuleCatalog`. Order in one transaction: lock the SPK → policy → version (409) → `checkVehicle` → validate the steps (400) → `modules.holdForUse(codes)` → new-use count with `unavailableModule` (unknown 400, unavailable 409) → fields → `steps.replace` when `!sameSteps` → (submit: `composerChecks` with `vehicleInactive: false`, the first error → `ActionRefusedError` 403) → status → one audit record with `steps` before and after. The filter maps `ModuleUnavailableError` to 409 and `ModuleNotFoundError` to 400 "Choose the module from the palette.".

- [ ] Step 1: write `step-composer.test.ts`: `AC-REG-001 Submit with no step is refused and nothing is saved`; `AC-SPK-003 a step whose required section is empty is refused with "Step 1 needs its details." and the draft keeps its last saved steps`; `AC-REG-002 the same module in two steps is saved and submitted`; `AC-REG-004 saving two steps in the other order renumbers them and each keeps its options and details`; `REQ-REG-005 a new step of an inactive module is refused 409 on create and update; a saved one is kept, moved and submitted`; `REQ-REG-005 a deactivation and a save on two connections wait for each other`; `REQ-SPK-017 executor roles outside the module's are refused 400`; `REQ-SPK-017 a fields-only save keeps the step ids`; `NFR-01 Idempotency-Key replays create, update and a refused submit`; `NFR-03 a stale version is 409`; `REQ-SPK-017 the audit record holds the steps before and after`; `DEC-145 a Pending_Approval SPK refuses a step save (edit policy 403)`; `GET /spks/options lists the modules with offered`; the allowedActions contract unchanged. Update the existing callers to send `Idempotency-Key` and the new bodies.
- [ ] Step 2: run `TZ=UTC pnpm --filter @bmi/api test:int -t "AC-SPK-003|AC-REG-001|AC-REG-002|AC-REG-004|REQ-REG-005|REQ-SPK-017"` → FAIL.
- [ ] Step 3: unit `spk-service.spec.ts` (new-use counts, executor roles subset, `sameSteps` skip, audit) RED, then implement the service, controller and wiring.
- [ ] Step 4: int + unit → PASS; `pnpm gen:client && pnpm --filter @bmi/api-client build`; `pnpm check:client` → 0.
- [ ] Step 5: commit `feat(spk): save, check and submit the step list in one transaction [TASK-207, REQ-SPK-004, REQ-SPK-017, REQ-REG-001, REQ-REG-004, AC-SPK-003, AC-REG-001, AC-REG-002, AC-REG-004]`.

### Task 5: Step checks at approval (TX-02)

**Files:** `apps/api/src/core/approvals/approval-service.ts`, `apps/api/src/ports/approvals.ts` (gateways gain `steps.list` and `modules.rows`), `apps/api/src/infra/db/approval-gateways.ts`, `apps/api/test/integration/approvals/approvals.test.ts`.

- [ ] Step 1: test `TX-02 approve refuses 409 when a module row changed so a step's required section is empty`.
- [ ] Step 2–4: RED, implement (`ApprovalStepCheckError` 409, mapped by the approvals filter), GREEN.
- [ ] Step 5: commit `feat(approvals): the step checks of REQ-REG-004 at approval [TASK-207, TX-02, DEC-160]`.

### Task 6: E2E FLW-PLN-01 (RED)

**Files:** `apps/web/e2e/create-spk.spec.ts`, `apps/web/e2e/spk-helpers.ts`.

- [ ] Step 1: `FLW-PLN-01 composes two steps, moves one, saves, submits and finds the SPK on Pending approval`: sign in as a Planner, `/spk/new`, fill the fields, press "Add step: Dummy step" twice, tick Optional on step 2, press "Move step up" on step 2, Checks shows no error, Save draft ("Saved."), Submit for approval, the Pending approval tab lists the title. `FLW-PLN-01 Submit for approval is disabled with no step`. Absent: "Start from preset" (TASK-208).
- [ ] Step 2: build the web, run with `E2E_SERVER_START_MS=300000` → FAIL at "Add step". Commit `test(e2e): FLW-PLN-01 step composer, RED [TASK-207, FLW-PLN-01]`.

### Task 7: Artboard correction and web composer

**Files:** `Design Artifact/spk/CreateSPK.html` first (drag handle, drop zones, executor roles fieldset, Verified by, Optional, fields under each card); `apps/web/components/kit/Icon.tsx` (`grid`); create `apps/web/components/spk/{StepComposer,StepCard,ModulePalette,ChecksPanel}.tsx` and `step-composer.test.tsx`; modify `CreateSpk.tsx`, `create-spk.test.tsx`, `apps/web/lib/spks-api.ts` (`create(body, key)`, `update(id, body, key)`, `submit(id, body, key)`), `apps/web/app/globals.css` where a style is missing.

**Interfaces:** `StepComposer({ steps: ComposerStep[]; modules: ComposerModule[]; readOnly: boolean; onChange(steps: ComposerStep[]): void })`; `ChecksPanel({ checks: ComposerCheck[] })`; `newStep(module: ComposerModule): ComposerStep` (all the module's roles, Planner, not optional, empty values). Key: `crypto.randomUUID()` per click, reused on that request's retry.

- [ ] Step 1: tests — `REQ-REG-001 Add step: <module> adds at the end and focuses its heading`; `AC-REG-004 Move up and Move down renumber and keep the details`; `a drop on a zone inserts at that place; dragging a card reorders`; `Remove removes at once and focuses the next Remove`; `focus moves to Move down when Move up disables`; `aria-live announces add, move and remove`; `the executor roles fieldset toggles`; `fields render by type; "12,5" in a number field is 12.5`; `Checks live; Submit disabled while an error`; `the palette lists only offered modules; a saved step of a module no longer offered renders`; `an unknown icon falls back to grid`; `Submit sends fields, steps and version in one request with a key`; `a new SPK is created first, then submitted`; `a read-only SPK shows its steps read only`; `a step change marks the page dirty`.
- [ ] Step 2: RED (`pnpm --filter @bmi/web test`). Step 3: implement. Step 4: GREEN; e2e FLW-PLN-01 plus the `create-spk-flw-pln-03`, `spk-list`, `approvals-flw-apr-01` regression → PASS.
- [ ] Step 5: commits `docs(artboard): CreateSPK step details under each card [TASK-207, DEC-159]` then `feat(web): step composer in Create SPK [TASK-207, REQ-SPK-017, REQ-REG-001, AC-REG-004, FLW-PLN-01]`.

### Task 8: Gates, review, QA, evidence

- [ ] build, typecheck, lint, unit, int (TZ=UTC), e2e, `pnpm check:layers`, drift, conventions, `node specs/tools/check-coverage.mjs --tests` → Coverage OK.
- [ ] Final whole-branch review by a fresh reviewer agent (critical-tier merge, ADR-0002).
- [ ] QA in the browser pane at 1440x900: CreateSPK against its artboard; regression of CreateSPK; try it in `pnpm trial`.
- [ ] `specs/evidence/TASK-207.tdd.md` (review record, results per suite, local-only failures, skills loaded); `tasks.source.mjs` done → build-tasks; CONTEXT row 59; AGENT_LOG with the workflow audit; commit `docs(spec): TASK-207 done, evidence, CONTEXT row 59, agent log [TASK-207, ...]`.
