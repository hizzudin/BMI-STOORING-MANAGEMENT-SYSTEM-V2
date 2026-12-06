# TASK-208 SPK presets — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Planner or the System Admin saves an SPK's steps as a versioned preset (Save as preset), starts an SPK from a preset (Start from preset), manages presets on Settings → SPK presets (Rename, Deactivate, Edit steps in Create SPK), and links a document type to a preset; an SPK never follows a later version.

**Architecture:** A pure layer in `@bmi/shared` (`schemas/spk-presets.ts`, `registry/presets.ts`); a new `core/presets` service over one port `ports/spk-presets.ts` (`SpkPresetGateway extends PresetUseGateway`) with one adapter; the step validation of §5.31 extracted to `core/spk/compose-steps.ts` and shared by SPKs and presets; `SpkService` and `DocumentTypeService` reach presets only through `PresetUseGateway`. Writers serialise per preset name with an advisory lock and follow one global lock order.

**Tech Stack:** NestJS, Drizzle + plain SQL migrations, Zod, Next.js App Router, Vitest, Playwright.

**Spec:** `specs/design.md` §5.32 (approved as DEC-163), DEC-162 and DEC-163 in `PRD.md`, ui-action-map rows CreateSPK, SettingsSPKPresets, DocumentTypes; artboards SettingsSPKPresets, RenamePreset, StartFromPreset, SavePreset, CreateSPK, DocumentTypes.

## Global Constraints

- `core/presets` imports from `core/spk` only `compose-steps.ts`; `core/*` never imports `engine/` or `modules/`; no engine file changes (`.dependency-cruiser.cjs` unchanged, `no-circular` green).
- Buttons from `allowedActions` (page `create`, `compose`; record `rename`, `deactivate`), never role names (DEC-93).
- Every write route needs `Idempotency-Key` (NFR-01); Rename carries `currentName` and a stale id or name is 409 `ConcurrentUpdateError` (NFR-03).
- Global lock order: SPK row → advisory lock (name) → preset rows → module rows → master rows.
- Sentences: "Enter a preset name.", "A preset name has at most 100 characters.", "Choose a category before saving a preset.", "Add at least one step before saving a preset.", "This preset does not exist." (404), "Choose the preset from the list." (400), "This preset is no longer offered." (409), "Another preset already has this name." (409), "This preset is already inactive." (403), "This preset has a newer version or does not exist: open it again from SPK presets.", "Saved as version N.".
- Test titles start with their ID (AC-ENG-003, AC-REG-005, AC-REG-002, REQ-REG-003, REQ-REG-005, REQ-ENG-004, NFR-01, NFR-03, DEC-163, FLW-PLN-08).
- Stage files by name; never touch the untracked `HANDOFF_PROMPT.md`, `.impeccable/`, `check_*.js`, `apps/web/AGENTS.md`, `apps/web/next-env.d.ts`, `PRD-MANUSIA.md`.

## Review Focus

1. Deactivate that waits behind a Save of the same preset must be refused 409, not deactivate a version the user never saw — Task 4 (two-connection int test).
2. A document type save and a preset save at the same time, in either order: no deadlock, and the type ends on the newest version — Task 4 (two-connection int tests, both orders).
3. An SPK started on v3 keeps its steps and `preset_id` = v3 after v4 is saved, and changing the SPK's steps never changes the preset — Task 4 (AC-ENG-003, AC-REG-005).
4. A draft whose preset is deactivated after Start from preset can still be saved — Task 6 (web: the 409 recovery drops `presetId`) and Task 4 (absent `presetId` keeps, null clears).
5. A case-only rename ("pm-1" → "PM-1") leaves every version with exactly the same name and takes one lock — Task 3 (unit) and Task 4 (int).

---

### Task 1: Shared preset layer

**Files:** create `packages/shared/src/schemas/spk-presets.ts`, `spk-presets.test.ts`, `packages/shared/src/registry/presets.ts`, `presets.test.ts`; modify `schemas/spks.ts` (+test), `schemas/document-types.ts` (+test), `src/index.ts` exports.

**Interfaces (Produces):** `PresetNameSchema`; `SpkPresetRequestSchema`; `SpkPresetSchema`; `SpkPresetListResponseSchema` (`allowedActions: ('create' | 'compose')[]`); `SpkPresetResponseSchema`; `SpkPresetRenameRequestSchema { name, currentName }`; `SpkRequestSchema.presetId` (create: optional, default null; update and submit: optional, no default); `SpkSchema.presetId`; document type request `presetId` (default null), `DocumentTypeSchema.presetId`, list response `presets: { id, name, version, active }[]`; `startFromPreset(preset, modules) → { steps, leftOut: { stepNo, name }[] }`; `nextPresetVersion(presets, name): number`.

- [ ] Step 1: tests — `REQ-REG-003 SpkPresetRequestSchema refuses no step, no category, 51 steps, accepts a step with no executor role`; name trimmed and 100 characters; `REQ-REG-005 startFromPreset leaves out a step of a module not offered and names it`; `nextPresetVersion` (new name 1, case-insensitive match newest + 1); `DEC-163 SpkUpdateRequestSchema leaves presetId undefined when absent, keeps null`; document type `presetId`.
- [ ] Step 2: `pnpm --filter @bmi/shared test` → FAIL. Step 3: implement. Step 4: PASS, coverage kept.
- [ ] Step 5: commit `feat(shared): SPK preset schemas and start-from-preset [TASK-208, REQ-REG-003, REQ-REG-005, DEC-162, DEC-163]`.

### Task 2: Migration 0019, ports, adapter, compose-steps extraction

**Files:** create `apps/api/migrations/0019_document_types_preset.sql`, `apps/api/src/ports/spk-presets.ts`, `apps/api/src/infra/db/spk-preset-gateways.ts`, `apps/api/src/core/spk/compose-steps.ts`, `apps/api/test/integration/db/document-types-0019.test.ts`; modify `infra/db/schema/index.ts` (`presetId`), `core/spk/spk-service.ts` (uses and re-exports `composeSteps`, `SpkInvalidError`), `ports/spks.ts` and `ports/document-types.ts` (gateways gain `presets: PresetUseGateway`), `infra/db/spk-gateways.ts`, `infra/db/document-type-gateways.ts` (`presetId` read and write).

**Interfaces:** `PresetUseGateway { holdForReference(id): Promise<{ row, newest } | null>; newestOf(id) }` (two statements); `SpkPresetGateway extends PresetUseGateway { list(); lockFamily(name); findNewest(id); insertVersion(row, steps); rename(ids, name); deactivate(ids); moveReferences(fromIds, toId) }`; errors `PresetNotFoundError`, `PresetUnknownError`, `PresetNotOfferedError`, `PresetNameTakenError`.

- [ ] Step 1: tests — `DEC-86 migration 0019 adds document_types.preset_id bigint null with an FK to spk_presets`; gateway int tests: `insertVersion` writes steps 1..n, `list` shows the newest version with `usedBy`, `moveReferences` moves every older id, `holdForReference` returns the newest committed after its wait; drift and §9.0 conventions run.
- [ ] Step 2–4: RED, implement, GREEN (`TZ=UTC pnpm --filter @bmi/api test:int -t "DEC-86|spk-preset-gateway|drift|conventions"`); the TASK-207 suites stay green (`-t "REQ-SPK-017|AC-REG"`); `pnpm check:layers` → 0.
- [ ] Step 5: commit `feat(registry): preset gateway, migration 0019, shared step validation [TASK-208, REQ-REG-003, DEC-86, DEC-163]`.

### Task 3: SpkPresetService and policies (unit)

**Files:** create `apps/api/src/core/presets/preset-policies.ts`, `spk-preset-service.ts`, `spk-preset-service.spec.ts`, `preset-policies.spec.ts`; modify `core/audit/audit-format.ts` (`AREA_OF`, `recordOf`).

- [ ] Step 1: tests with fakes — versions 1..n with the stored name, active again; case-only rename (one lock, every row the same name); taken name 409; stale id and stale `currentName` 409 after the lock; unchanged name writes nothing; deactivate every version, second deactivate 403; page `create` and `compose`; audit records (`create`, `new_version` with the previous id, `rename`, `deactivate` with ids); lock order of rename by code unit.
- [ ] Step 2–4: RED, implement, GREEN; coverage of `core/presets` ≥ 90 % (D-09).
- [ ] Step 5: commit `feat(registry): SPK preset service and policies [TASK-208, REQ-REG-003, NFR-03, DEC-162, DEC-163]`.

### Task 4: Routes, SPK and document type wiring (integration RED first)

**Files:** create `apps/api/test/integration/registry/spk-presets.test.ts`, `apps/api/src/http/spk-presets/spk-presets.controller.ts`, `spk-preset-error.filter.ts`, module wiring; modify `core/spk/spk-service.ts` (`presetId` rules), `core/fleet/document-type-service.ts` (hold before `load(…, true)`, family compare, newest stored), the SPK and document type filters, `apps/api/test/integration/fleet/document-types.test.ts`.

- [ ] Step 1: write the int tests listed in §5.32 "Tests" (AC-ENG-003, AC-REG-005, AC-REG-002 for a preset, REQ-REG-005 cases, references moved, the six two-connection races, Idempotency-Key replays, allowedActions contract, `spk.create`-only list, audit area).
- [ ] Step 2: `TZ=UTC pnpm --filter @bmi/api test:int -t "AC-ENG-003|AC-REG-005|REQ-REG-003|REQ-REG-005|NFR-03|DEC-163"` → FAIL.
- [ ] Step 3: implement controller, filter, SPK and document type rules.
- [ ] Step 4: GREEN; `pnpm gen:client && pnpm --filter @bmi/api-client build`; `pnpm check:client` → 0.
- [ ] Step 5: commit `feat(registry): SPK preset routes, presetId on SPKs and document types [TASK-208, REQ-REG-003, REQ-REG-005, REQ-ENG-004, AC-ENG-003, AC-REG-005]`.

### Task 5: E2E FLW-PLN-08 (RED)

**Files:** create `apps/web/e2e/spk-presets.spec.ts`.

- [ ] Step 1: `FLW-PLN-08` as a Planner: compose a dummy step, Save as preset (v1), SPK presets, Edit steps in Create SPK, add a step, Save as preset (v2 note, v2), Rename, start a new SPK from the preset and save it as a draft, Deactivate, not offered in Start from preset nor in DocumentTypes.
- [ ] Step 2: build, run with `E2E_SERVER_START_MS=300000` → FAIL at "Save as preset". Commit `test(e2e): FLW-PLN-08 SPK presets, RED [TASK-208, FLW-PLN-08]`.

### Task 6: Web

**Files:** create `apps/web/lib/spk-presets-api.ts`, the `/settings/spk-presets` route page (folder as the Modules page), `components/settings/SpkPresets.tsx`, `SpkPresetsPage.tsx`, `RenamePresetDialog.tsx`, `spk-presets.test.tsx`, `components/spk/StartFromPresetDialog.tsx`, `SavePresetPanel.tsx`; modify `components/spk/CreateSpk.tsx` (Steps card header buttons, `presetId`, `?preset=&from=presets`, the 409 recovery, `from` carried after Save draft), `create-spk.test.tsx`, `components/settings/DocumentTypes.tsx` (+test), `components/settings/SettingsHome.tsx` (card `needs: registry.manage`).

- [ ] Step 1: tests as §5.32 "Tests → web" (table, search, filter, keyboard select, panel, rename focus and refusal, deactivate, `compose` controls, headings; Start from preset replace, ask, title and category only when empty, workshop flag, left-out note, focus and announcement; Save as preset version note, own key, N from the response, read-only SPK; the 409 recovery; `?preset=` inactive, unknown, stale; `from=presets`; DocumentTypes field and label).
- [ ] Step 2: RED (`pnpm --filter @bmi/web test`). Step 3: implement (kit components, no artboard CSS copied). Step 4: GREEN; e2e FLW-PLN-08 plus `create-spk-flw-pln-03`, the TASK-207 create-spk spec and the document types spec → PASS.
- [ ] Step 5: commit `feat(web): SPK presets page, Start from preset, Save as preset, document type preset [TASK-208, REQ-REG-003, REQ-ENG-004, FLW-PLN-08]`.

### Task 7: Gates, review, QA, evidence

- [ ] build, typecheck, lint, unit, int (TZ=UTC), e2e, `pnpm check:layers`, drift, conventions, `node specs/tools/check-coverage.mjs --tests` → Coverage OK.
- [ ] Final whole-branch review by a fresh reviewer agent in a separate session (critical tier, ADR-0002).
- [ ] QA in the browser pane at 1440x900: SettingsSPKPresets (and Inactive), RenamePreset, StartFromPreset, SavePreset against their artboards; CreateSPK and DocumentTypes regression.
- [ ] `specs/evidence/TASK-208.tdd.md` (the note review record, results per suite, local-only failures, skills loaded); `tasks.source.mjs` done → build-tasks; CONTEXT row 60; AGENT_LOG with the workflow audit; commit `docs(spec): TASK-208 evidence and session log [TASK-208]`; push; ask the owner before the PR.
