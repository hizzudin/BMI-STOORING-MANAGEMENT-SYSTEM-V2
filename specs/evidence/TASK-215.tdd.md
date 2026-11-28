# TASK-215 Settings: Modules screen (name, palette order, deactivate and activate)

- **Requirements:** REQ-REG-008, REQ-REG-005 (deactivate and activate from the screen).
- **Rules:** NFR-03 (optimistic lock), NFR-01 (Idempotency-Key), NFR-02 (audit), DEC-93 (capabilities and allowedActions), BR-10.
- **Decisions:** DEC-150 (PRD v2.62, the owner's answers) and DEC-151 (PRD v2.63, the design note approved after the ADR-0002 review). Design note `specs/design.md` §5.27 (and the DEC-151 lines of §5.26).

## Owner questions (WORKFLOW_STANDARDS §1 step 10)

Asked in two rounds because the question tool takes four questions at a time (deviation: §1 asks for one message). Answers, all in DEC-150:

| Question | Answer |
| --- | --- |
| Palette order | Drag the rows and Move up / Move down, saved whole with Save order (not the recommended panel-only option) |
| Name rules | Trimmed, 1 to 100 characters, unique regardless of case |
| Reason for name or order | Not required (reason only for deactivate and activate) |
| Open SPKs | Count plus the SPK numbers linking to SPKDetail; Draft and Rejected counted |
| Concurrent saves | Refuse the second save (new `version`, migration 0016) |
| Code-less rows | Three pills: Active, Inactive, Not in code |
| Card and mobile | Card in the SPK group after SPK presets; web only |
| Columns | REQ-REG-008 columns plus Tracks work time in the panel |

## Artboards (DEC-148: drawn and approved before the screen)

`Design Artifact/settings/SettingsModules.html` (three states: normal, order changed, Not in code), `DeactivateModule.html`, `ActivateModule.html` (split from one page because two overlays on one page covered each other, DEC-107), the Modules card on `settings/Settings.html`, and the index entries. Approved by the owner ("Ya, setujui"). The design hook's skipped-heading finding on `DeactivateModule.html` was suppressed for that file only: every dialog artboard puts the dialog h3 over the page h1.

## ADR-0002 reviews (critical tier, §8.4)

1. **Agent review of the design note, in a separate session** ("TASK-215 design note review (ADR-0002)", read only, `ecc:architect`, at d77a95d). Verdict: **approve with changes**: 1 blocking, 5 should-fix, 7 nits, every one folded into §5.27 and §5.26:
   - blocking 1: lock rule: module rows in id order, writers `FOR NO KEY UPDATE`, `assertOfferable(codes[])` with one `FOR SHARE`, so Save order cannot deadlock with Create SPK or a step insert (test: a reorder finishes while another transaction holds steps of two modules in the opposite order);
   - should-fix 2: deactivating an inactive module is a policy refusal (403), `ModuleStateConflictError` removed, the TASK-203 test changed from 409;
   - should-fix 3: `reorder` (and `openSpk`) are page actions, not module actions;
   - should-fix 4: every save returns the new version; the web merges it, so a rename after an unsaved reorder does not make Save order 409;
   - should-fix 5: the open SPK query leaves out deleted SPKs, counts each SPK once, carries the newest 50 numbers with the full count;
   - should-fix 6: migration 0016 numbers the rows 1 to n; ties broken by id; a new module goes to the end;
   - nits 7 to 13: the unique-index violation mapped to the same 409; `NOT_FINAL_SPK_STATUSES` checked against the machine and the T15 list; the card and the SPK links by capability; action-map details; a name clash in a future module migration fails loudly; `version` kept out of `ModuleRowSchema`; the audit record of the order.
2. **Product owner review of the note:** approved with every finding (DEC-151, PRD v2.63).
3. **Agent review of the merge, in a separate session:** recorded below once done.

## Plan and execution

Plan `docs/superpowers/plans/2026-11-28-task215-settings-modules.md`, approved by the owner ("Ya, setujui (Native)"); executed inline (superpowers:executing-plans) with a ledger per task.

| Commit | Change |
| --- | --- |
| 940295a, d77a95d, 96ee44a, 73f0ff4 | DEC-150, artboards and spec rows, design note, DEC-151, plan |
| f4aaa93 | E2E journey (RED) and the e2e seed rows (a code-less row and the dummy) |
| 5b48621 | Migration 0016 (`version`, `uq_assignment_modules_name`, renumbering), Drizzle `version`, shared `NOT_FINAL_SPK_STATUSES`, statuses, actions, name, rename and order schemas |
| a775c5f | `ports/registry.ts` (`RegistryGateway` with `openSpks`, `lockAll`, `holdForUse`, `nameTaken`, `rename`, `setOrder`, versioned `setActive`; `ModuleNameTakenError`), `module-policies.ts`, `RegistryService` `list(actor)`, `rename`, `reorder`, `assertOfferable(codes[])` |
| dae540d | `DrizzleRegistryGateway`, `PATCH /assignment-modules/:code`, `PUT /assignment-modules/order`, audit area and record name, generated client |
| 733e9a9 | `CapabilitiesProvider` in the shell, the Modules card by `registry.manage`, the `box` icon |
| 776f5d6 | `lib/registry-api.ts`, `Modules.tsx` (table, drag, Move up and down, Save order, rename, reason dialogs), route `/settings/modules`, styles |
| a87a870, 47e5a59 | Prettier and design §5.27 matched to the build; e2e seed codes follow the module code rule |

## TDD (RED, then GREEN)

| Suite | RED | GREEN |
| --- | --- | --- |
| Shared (`registry.test.ts`, `machines.test.ts`) | 4 failed | 182 passed (package: 355) |
| Migration 0016 (`assignment-modules-0016.test.ts`) | 3 failed | 3 passed (with drift and conventions: 13) |
| Unit `module-policies.spec.ts`, `registry-service.spec.ts` | 13 failed | 23 passed |
| Unit `audit-format.spec.ts` | 2 failed | 13 passed |
| Integration `registry-edit.test.ts` (+ TASK-203 registry files) | 23 failed (gateway missing) | 45 passed (registry-edit 10) |
| Web `settings-home.test.tsx` | module missing | 2 passed (settings and shell: 23) |
| Web `modules.test.tsx` | module missing | 14 passed (settings and shell: 59) |
| E2E `settings-modules.spec.ts` | RED run not executed (ruling below) | 2 passed |

## Gates (WORKFLOW_STANDARDS §4)

- E2E: `settings-modules.spec.ts` 2 passed; regression run of the approvals, SPK and vendor journeys after the e2e seed change: 11 passed.
- Integration, full run (local): 381 passed, 1 skipped (S3), 7 failed, all on the known local-only list that also fails on main: BR-10 identity-schema (1), NFR-14 real-transactions (1), BullMQ queue adapter and Planner approval end queue (5). None is in a registry, engine, SPK or db file of this task; CI is the authority.
- API typecheck, web typecheck, eslint on every changed file, dependency-cruiser (514 modules, no violation), Prettier on every changed file: clean.
- `pnpm gen:client`: committed; `check:client` runs in CI.
- Coverage: `@bmi/shared` thresholds met; the API's 80 % and `engine/` 90 % gates are measured over unit plus integration by `test:coverage` and left to CI (the unit project alone reports 11 %, which is not the gate).
- `node specs/tools/check-coverage.mjs --tests`: Coverage OK (156 test files scanned).

## QA against the artboards (ecc:browser-qa, 1440 × 900, bmi_trial)

- **Settings home:** the Modules card after SPK presets, as `settings/Settings.html`.
- **SettingsModules:** the order bar, the seven columns, the three pills, and the panel as the artboard: the Not in code note, Code read only, Name, Executor roles and Cost kind side by side, Tracks work time, open SPKs with linked numbers, Deactivate, Discard changes and Save.
- **Order changed:** "Palette order changed. Not saved yet." with Save order enabled, as `SettingsModulesOrder`.
- **DeactivateModule:** the title, the sentence naming the open SPKs, the reason, and Cancel beside a disabled Deactivate.

No drift found. Nothing was saved on the trial data. The trial modules have no code, so every pill there reads Not in code; Active and Inactive were seen in the E2E run on the dummy module.

## Rulings made while building

- The e2e seed inserts the dummy row (DEC-148 allows it), so one module is Active.
- The RED run of the E2E was not executed: it would have needed a web build that is thrown away. The route did not exist yet; the GREEN run is the proof.
- `RegistryService` no longer takes a `ClockPort`, because `updateWithVersion` sets `updated_at`.
- No audit formatter was added: the existing Before and After summary already reads `name: A` → `name: B` and `order: A, B, C` → `order: …`.
- Capabilities reach pages through a small `CapabilitiesProvider` in `SignedInShell`; the kit `Icon` gains `box`.
- SPK links go to `/spk/:id`, the real SPKDetail route. The note said `/spks/:id` and is corrected.
- The page draws its own table on the DataTable markup: DataTable has no drag, and palette order needs no search or sort.
- The e2e seed codes `E2e_*` broke the module code rule `^[A-Z][A-Za-z_]{1,39}$`. This was latent since TASK-203, because nothing listed modules in the e2e before. They are renamed `Etest_*`.

## Skills

Loaded as skills: superpowers:writing-plans and superpowers:executing-plans (with its TDD rules). The ECC skills of the _Skill_ line (nestjs-expert, api-designer, the web group, the test group) were not invoked one by one in this session; their rules were followed through the project's own patterns (Vendors, TASK-203). This is reported in the workflow audit.
