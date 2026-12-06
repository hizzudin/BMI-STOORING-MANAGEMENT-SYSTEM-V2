# TASK-209 PM packages per vehicle class — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. This plan is executed inline (Native) unless the owner chooses Subagent.

**Goal:** A Planner or the System Admin maintains PM packages per vehicle class on Settings → PM packages: New package and Edit package (code, name, one fixed class, interval in km and days, an optional SPK preset, an ordered task list), Deactivate and Activate; a Towed class takes days only; a preset's Used by list names the packages that use it and a new preset version moves their reference.

**Architecture:** Shared Zod schemas and one pure interval rule in `@bmi/shared`; migration 0020 creates `pm_packages` (with the optimistic lock), `pm_tasks` and `vehicle_pm_schedule`; one port `ports/pm-packages.ts` with one Drizzle adapter; `PmPackageService` in `core/registry` over a unit of work, `PresetUseGateway` and a narrow vehicle class lookup; `http/pm-packages` routes; the preset gateway gains the PM package `usedBy` join and `movePackageReferences`. Writers hold the preset rows `FOR SHARE` before the package row, the global lock order of §5.32.

**Tech Stack:** NestJS, Drizzle + plain SQL migrations, Zod, Next.js App Router, Vitest, Playwright.

**Spec:** `specs/design.md` §5.33 (approved as DEC-165 after the ADR-0002 review), DEC-164 and DEC-70 in `PRD.md`, §9.5 in `docs/prd/data-model.md`, ui-action-map rows SettingsPMPackages and PMPackageForm; artboards `SettingsPMPackages` (corrected) and `PMPackageForm` (drawn); touched screen `SettingsSPKPresets` (regression).

## Global Constraints

- `core/registry` imports only `ports/`, `core/` and `@bmi/shared`; never `engine/`, `modules/`, `infra/`, `http/`, `@nestjs/*`, `drizzle-orm` or `pg` (`pnpm check:layers`). No engine file changes.
- Buttons from `allowedActions` (page `create`; record `edit`, `deactivate`, `activate`), never role names (DEC-93).
- Every write route needs an `Idempotency-Key` (NFR-01) and runs through `runIdempotent`; every update, deactivate and activate carries the package `version` (NFR-03) and a stale one is 409 `ConcurrentUpdateError`.
- Lock order (§5.32, DEC-163): preset rows `FOR SHARE` → `pm_packages` row `FOR UPDATE`; a preset save holds its rows `FOR UPDATE` before `movePackageReferences`; a deactivate or activate takes only the package row. No SPK is locked.
- Sentences: "Enter a package code.", "A package code has at most 20 characters.", "Use letters, digits, spaces, hyphens or underscores in the package code.", "Enter a package name.", "A package name has at most 100 characters.", "Add at least one task.", "A task has at most 200 characters.", "Choose the vehicle class from the list.", "This vehicle class is not active.", "A Towed class uses days only.", "Enter the interval in km.", "The interval in km must be above 0.", "Enter the interval in days.", "The interval in days must be above 0.", "This PM package does not exist." (404), "Another package of this class already has this code." (409), "This package is already inactive." (403), "This package is already active." (403), "This preset is no longer offered." (409, reused), "Package saved." (announcement).
- Test titles start with their ID (REQ-REG-007, REQ-REG-005, REQ-PM-010, DEC-70, DEC-164, NFR-01, NFR-03, FLW-PLN-08).
- Stage files by name; never stage `HANDOFF_PROMPT.md`, `.impeccable/`, `check_*.js`, `apps/web/AGENTS.md`, `apps/web/next-env.d.ts`, `PRD-MANUSIA.md` or `docs/handoff/`.
- Re-create the artboard look from the kit and DESIGN.md; never copy artboard HTML, CSS or sample data. The built page uses `h1` then `h2` (the artboard's `h3` quirk is not copied).
- Read the Next.js docs under `node_modules/next/dist/docs/` before writing the page (`apps/web/AGENTS.md`).
- The ADR-0002 review is folded in as DEC-165: the update holds the preset before the package row and re-reads under the lock; a `23505` on the code index is 409; every `NOT NULL` of §9.5 is kept; the form keeps a named inactive preset; `presetId` absent keeps and null clears; `movePackageReferences` and the PM package `usedBy` join §5.32; the dialog is `aria-modal` with focus containment; `Settings` is a touched screen.

## Review Focus

1. A preset save and a package save at the same time, in either order: no deadlock, and the package ends naming the newest version — Task 4 (two-connection int tests, both orders).
2. A package save with a stale `version` writes neither the fields nor the tasks and answers 409 — Task 4 (two-connection int test).
3. A Towed class never stores `interval_km` and a Powered class never omits it, also from a hand-crafted request that bypasses the hidden field — Task 4 (int) and Task 3 (unit).
4. Two packages of one class with `PM-1` and `pm-1`: one is refused 409 and only one row exists — Task 4 (two-connection int).
5. A preset deactivated after a package named it: the package still lists it as inactive, a package save that does not touch the preset still succeeds, and a new pick of an inactive preset is 409 — Task 3 (unit), Task 4 (int), Task 6 (web).

---

### Task 1: Shared PM package layer

**Files:** create `packages/shared/src/schemas/pm-packages.ts`, `pm-packages.test.ts`; modify `schemas/spk-presets.ts` (+test, `usedBy` kind), `src/index.ts` exports.

**Interfaces (Produces):** `PmPackageCodeSchema`, `PmPackageNameSchema`, `PmTaskSchema`, `pmIntervalProblem(unitKind, intervalKm, intervalDays): string | null`, `PmPackageRequestSchema`, `PmPackageUpdateRequestSchema`, `PmPackageStatusRequestSchema`, `PmPackageSchema`, `PmPackageListResponseSchema`, `PmPackageResponseSchema`, `PM_PACKAGE_PAGE_ACTIONS`, `PM_PACKAGE_ACTIONS`; `SpkPreset.usedBy` kind `'Document type' | 'PM package'`.

- [ ] Step 1: tests — `REQ-REG-007 the code is trimmed, 1 to 20 characters, allows lowercase and spaces, refuses punctuation-only`; name and task bounds; `DEC-164 pmIntervalProblem refuses km for a Towed class, refuses a missing km for a Powered class, refuses zero and negative intervals`; the request schemas (class required, 1 to 50 tasks, null preset, version required on update); `DEC-164 SpkPresetSchema accepts a PM package in usedBy`.
- [ ] Step 2: `pnpm --filter @bmi/shared test` → FAIL. Step 3: implement. Step 4: PASS, 90 % coverage kept.
- [ ] Step 5: commit `feat(shared): PM package schemas and interval rule [TASK-209, REQ-REG-007, DEC-164]`.

### Task 2: Migration 0020, ports and adapters

**Files:** create `apps/api/migrations/0020_pm_packages.sql`, `apps/api/src/ports/pm-packages.ts`, `apps/api/src/infra/db/pm-package-gateways.ts`, `apps/api/test/integration/db/pm-packages-0020.test.ts`; modify `apps/api/src/infra/db/schema/index.ts` (`pmPackages`, `pmTasks`, `vehiclePmSchedule`, `allTables`), `apps/api/src/ports/vehicle-classes.ts` (a narrow lookup type), `apps/api/src/infra/db/vehicle-class-gateways.ts` (lookup), `apps/api/src/ports/spk-presets.ts` (`movePackageReferences`), `apps/api/src/infra/db/spk-preset-gateways.ts` (`usedBy` from `pm_packages`, `movePackageReferences`).

**Interfaces:** `PmPackageRow`, `PmPackageTask`, `PmPackageFields`, `PmPackageGateway { list, findById, codeTaken, insert, update, setActive }`, `VehicleClassLookup { list, findById }`, `PmPackageGateways { pmPackages, vehicleClasses, presets, audit, idempotency }`; errors `PmPackageNotFoundError`, `PmPackageCodeTakenError`, `PmPackageInvalidError`; `SpkPresetGateway.movePackageReferences(fromIds, toId): Promise<number[]>`; `StoredPreset.usedBy` kind `'Document type' | 'PM package'`.

- [ ] Step 1: tests — `DEC-164 migration 0020 creates pm_packages with version 1 not null, interval_km nullable with a positive CHECK, a nullable preset FK, the unique lower(code) index per class, pm_tasks and vehicle_pm_schedule, and every NOT NULL of §9.5`; the gateway inserts/reads tasks 1..n, `codeTaken` ignores case, `update` raises the version and replaces tasks, `setActive` raises it, `findById` returns an inactive package, a `23505` maps to `PmPackageCodeTakenError`; `movePackageReferences` moves every older id and raises `updated_at`; D-12 drift and §9.0 conventions.
- [ ] Step 2: migration test RED (`TZ=UTC pnpm --filter @bmi/api test:int -t "DEC-164|pm-package"`). Step 3: implement. Step 4: GREEN; `pnpm check:layers` → 0.
- [ ] Step 5: commit `feat(registry): migration 0020, PM package gateway and preset references [TASK-209, REQ-REG-007, DEC-164, NFR-03]`.

### Task 3: PM package service and policies (unit)

**Files:** create `apps/api/src/core/registry/pm-package-policies.ts` (+spec), `pm-package-service.ts` (+spec); modify `apps/api/src/core/audit/audit-format.ts` (`AREA_OF`), `apps/api/src/infra/db/audit-log-gateways.ts` (record name from `pm_packages`).

- [ ] Step 1: tests with fakes — `DEC-164 create` stores the fields and tasks 1..n, refuses a Towed class with km and a Powered class without it, refuses a code taken in the class (case-insensitive), accepts a package with no preset, holds the preset `FOR SHARE`, writes one audit record; `update` locks after the preset, a stale version 409, replaces the tasks, keeps a same-family preset with no active check, refuses a newly picked inactive preset 409, stores the newest version of a picked family; `deactivate`/`activate` assert the state, raise the version and audit; page `create` and record `edit`/`deactivate`/`activate`.
- [ ] Step 2–4: RED, implement, GREEN; `core/registry` coverage ≥ 90 % (D-09).
- [ ] Step 5: commit `feat(registry): PM package service and policies [TASK-209, REQ-REG-007, NFR-01, NFR-03, DEC-164]`.

### Task 4: Routes, preset wiring and integration (RED first)

**Files:** create `apps/api/src/http/pm-packages/pm-packages.controller.ts`, `apps/api/test/integration/registry/pm-packages.test.ts`; modify `apps/api/src/app.module.ts` (controller, filter, service factory), `apps/api/src/core/presets/spk-preset-service.ts` (`movePackageReferences` in `save`, `movedPmPackages` in the audit), `apps/api/test/integration/registry/spk-presets.test.ts` (the PM package `usedBy` and moved reference), `packages/api-client` (generated).

- [ ] Step 1: write the int tests of §5.33 "Tests → integration": every route and sentence; Towed/Powered from a raw request; code unique regardless of case; no preset; preset newest and inactive; preset deactivation kept; usedBy; audit records and record name; allowedActions; Idempotency-Key replay; stale 409; the two-connection races (package save with a preset save in both orders; two saves of one code) — Review Focus 1, 2, 4, 5.
- [ ] Step 2: `TZ=UTC pnpm --filter @bmi/api test:int -t "REQ-REG-007|REQ-REG-005|REQ-PM-010|DEC-164|NFR-01|NFR-03"` → FAIL.
- [ ] Step 3: implement the controller, filter, app wiring and the preset save change.
- [ ] Step 4: GREEN; `pnpm gen:client && pnpm --filter @bmi/api-client build`; `pnpm check:client` → 0; the TASK-208 preset suite stays green.
- [ ] Step 5: commit `feat(registry): PM package routes and preset references [TASK-209, REQ-REG-007, REQ-REG-005, DEC-164]`.

### Task 5: E2E FLW-PLN-08 (RED)

**Files:** create `apps/web/e2e/pm-packages.spec.ts`; modify `apps/api/src/infra/db/e2e-database-cli.ts` (a Towed class `E2e_Tow`, an active preset `E2E PM preset` with one `Dummy` step).

- [ ] Step 1: the spec with titles starting `FLW-PLN-08`: create a package with the preset, tasks and a class; see it in the table and panel; the preset's Used by names the package; edit name and task order; filter by class; deactivate and activate; a Towed class shows no km field and saves days only; deactivate the preset and see it named as inactive on the package, then save the package without touching the preset.
- [ ] Step 2: build and run with `E2E_SERVER_START_MS=300000` → FAIL at the first PM package step. Commit `test(e2e): FLW-PLN-08 PM packages, RED [TASK-209, FLW-PLN-08]`.

### Task 6: Web page and dialog

**Files:** create `apps/web/lib/pm-packages-api.ts`, `apps/web/app/(app)/settings/pm-packages/page.tsx`, `components/settings/PmPackages.tsx`, `PmPackageForm.tsx`, `PmPackagesPage.tsx`, `pm-packages.test.tsx`; modify `components/settings/SettingsHome.tsx` (+test, card `needs: registry.manage`), `app/globals.css` only if a kit class is missing.

- [ ] Step 1: tests as §5.33 "Tests → web" (table, search, class filter, memory of the filter while in the area, keyboard select with `aria-selected`, panel with name/code/status, empty state, inactive note, Deactivate/Activate from `allowedActions`, dialog `aria-modal` with focus containment, create/edit with class read only, Towed hides km and shows the note, the named inactive preset selected, task add/drag by the grip/Move up/Move down/Remove with focus and the live region, validation sentences and focus, a retry with the same key, 409 reload and the code/preset field errors, Cancel and C-13, focus return and "Package saved.", the Settings card only with `registry.manage`).
- [ ] Step 2: RED (`pnpm --filter @bmi/web test`). Step 3: implement (kit components, no artboard CSS). Step 4: GREEN; run the E2E `pm-packages.spec.ts` plus the regression `spk-presets.spec.ts` and `settings-modules.spec.ts` → PASS.
- [ ] Step 5: commit `feat(web): Settings PM packages page and package dialog [TASK-209, REQ-REG-007, FLW-PLN-08, DEC-164]`.

### Task 7: Gates, final review, QA, evidence

- [ ] Run `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check` (Prettier on the touched files), `pnpm test`, the full `test:int` with `TZ=UTC`, the E2E, `pnpm check:layers`, `pnpm check:client`, `pnpm check:secrets`, `node specs/tools/check-coverage.mjs --tests` → Coverage OK; list the known local-only failures by name.
- [ ] Final whole-branch review by a fresh, read-only reviewer against this plan's Review Focus; fix every Critical and Important finding test first; list deferred minors in the evidence.
- [ ] QA in a real browser at 1440 x 900 on `bmi_trial`: SettingsPMPackages (active, inactive, empty, the class filter, the dialog) and PMPackageForm against their artboards; regression SettingsSPKPresets (Used by) and the Settings home card.
- [ ] `specs/evidence/TASK-209.tdd.md` (owner questions, ADR-0002 review, plan/commits, RED then GREEN per suite, gates, QA table, final review, rulings, skills); `tasks.source.mjs` `done: true` and scope; `node specs/tools/build-tasks.mjs`; `node specs/tools/check-coverage.mjs`; CONTEXT row 61 and AGENT_LOG at the top with the workflow audit; commit `docs(spec): TASK-209 evidence and session log [TASK-209]`; push; ask the owner before the PR.
