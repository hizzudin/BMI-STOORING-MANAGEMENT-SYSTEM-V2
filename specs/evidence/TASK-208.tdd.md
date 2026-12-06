# TASK-208 SPK presets: Save as preset (versions), Start from preset, presets page

REQ-REG-003, REQ-REG-005, REQ-ENG-004; AC-ENG-003, AC-REG-005; NFR-01, NFR-03; DEC-148, DEC-149, DEC-162, DEC-163; FLW-PLN-08.

Branch `feat/phase2-task208-spk-presets`. Design note `specs/design.md` §5.32. Plan `docs/superpowers/plans/2026-12-06-task208-spk-presets.md`.

## Owner questions (WORKFLOW_STANDARDS §1 step 10)

DEC-162 (v2.74). The owner accepted the recommendations ("Setujui, terima semua"):
- **Versions:** a preset is one name with its versions, one `spk_presets` row per version. The list shows each preset once, at its newest version.
- **Artboard:** SettingsSPKPresets corrected to 7.4 before code; New preset opens a blank Create SPK. RenamePreset was added (1e93039).
- **Rename and Deactivate:**
  - Rename renames every version; the name is unique regardless of case.
  - Deactivate asks first and deactivates every version. There is no Activate: a later Save as preset with that name adds a new active version.
- **References:** a master's preset follows the newest version. An SPK never follows.
- **Start from preset, Save as preset, DocumentTypes field and Edit steps in Create SPK:** as DEC-162 (5) to (8).

DEC-163 (v2.75): the owner accepted every finding of the ADR-0002 review (below). In that round the owner chose:
- Rename sends the name it shows ("Kirim nama saat ini");
- the two buttons sit only in the Steps card ("Hanya di kartu Steps").

The CreateSPK and DocumentTypes artboards were corrected first ("Ya, setujui artboard"). The plan was approved ("Setujui rencana").

## ADR-0002 review (critical tier, §8.4)

- **Design note:** reviewed by an independent agent (read only; notes folder `task208-note-review.md`). Verdict: approve with changes, with 2 blocking, 7 should-fix and 8 nits, all folded into §5.32 and DEC-163.
- **Blocking findings:**
  - B1: Rename and Deactivate learn the name from the id, lock the family, then re-check under the lock and answer 409.
  - B2: one global lock order for every writer (SPK → advisory lock → preset rows → module rows → document_types). A document type save holds the preset before its own row.

## Plan and execution

| Commit | Change |
| --- | --- |
| 0830f6d, 1e93039, c08dcc1, 13f6c67, 85e8c8b | DEC-162, artboards, design note §5.32, DEC-163, plan |
| 5fe6fdb | Shared: preset schemas, `nextPresetVersion`, start-from-preset |
| 511b5cd | Migration 0019 (`document_types.preset_id`), preset gateway, shared step validation |
| 61b78e4 | Preset service and policies (save, rename, deactivate) |
| 0bbdb2f | Routes, `presetId` on SPKs and document types, generated client |
| 52fd220 | E2E FLW-PLN-08, RED |
| f681d57 | Web: SPK presets page, Rename dialog, Start from preset, Save as preset, DocumentTypes field |
| 2a79acc | Final review fixes |

## TDD (RED, then GREEN)

| Suite | RED | GREEN |
| --- | --- | --- |
| Shared preset schemas and `nextPresetVersion` | module missing | 418 passed (package) |
| Integration `registry/spk-presets.test.ts`: versions, rename, deactivate, B1 and B2 races, AC-ENG-003, AC-REG-005, `presetId` rules, audit, Idempotency-Key | routes missing | 22 passed |
| Integration migration 0019, drift and conventions | column missing | passed |
| API unit preset service | service missing | 188 passed (API unit) |
| Web `spk-presets.test.tsx` (13), `create-spk-presets.test.tsx` (16), `document-types.test.tsx` (+2) | components missing | 392 passed (web) |
| E2E `spk-presets.spec.ts` FLW-PLN-08 | failed: no Save as preset | passed |
| Review fixes: B2 test with a type that names v1, Submit keeps the stored preset, 409 reload, focus return, plural note | failed first | passed |

**Mutation check (I1):** moving `holdPreset` back after `load(…, true)` makes the new B2 test deadlock. The source was then restored.

## Gates (WORKFLOW_STANDARDS §4)

- **E2E:** spk-presets, create-spk, create-spk FLW-PLN-03 and document-types all pass.
- **Integration, full local run (TZ=UTC):** 520 passed. The failures are the 7 known local-only ones:
  - BR-10 identity schema;
  - NFR-14 real transactions;
  - the BullMQ and planner-approval queue tests (no Redis on Windows).
- **Audit test:** it also failed in that run, from the list date window. It now reads the detail route, and it passes.
- **Unit:** API 188, shared 418, web 392. One web run exited 1 on a vitest worker timeout under load; the rerun was clean.
- **Build, typecheck and lint:** turbo build, typecheck and lint pass.
- **Other checks:**
  - dependency-cruiser: no violations (593 modules);
  - `check:client` passes;
  - `check:coverage` prints Coverage OK;
  - `check:secrets` passes.
- **Left to CI:** the queue tests with Redis, and the coverage gates.

## QA against the artboard (ecc:browser-qa, bmi_trial, 1440 × 900)

bmi_trial was migrated to 0019. The Planner saved one trial preset, "QA brake check" (Dummy steps only), and then deactivated it.

| Screen | What was compared | Result |
| --- | --- | --- |
| CreateSPK Steps header | Start from preset and Save as preset in the Steps card only | Match |
| SavePreset | Panel title, Preset name, version note, Cancel and Save preset; "Saved as version 1." | Match |
| SettingsSPKPresets | Search, category filter, columns, panel facts, steps with icon and role pills, Deactivate, Rename, Edit steps in Create SPK | Match |
| SettingsSPKPresets, inactive | Inactive pill and note, no Deactivate, Rename and Edit steps kept | Match |
| RenamePreset | Dialog "Rename {name}", Name focused and selected | Match |
| StartFromPreset | Preset select "QA brake check v1", replace warning, Cancel, Replace steps; title, category and workshop filled and the steps replaced | Match |
| DocumentTypes SPK preset field | Needs a System Admin sign-in, so it was not typed in the browser | Covered by the e2e System Admin context and `document-types.test.tsx` |

## Final whole-branch review

A fresh reviewer (general-purpose agent, read only; notes folder `task208-merge-review.md`) gave "approve with fixes".
- **Fixed, test first (2a79acc):**
  - I1: the B2 test could not catch a lock-order regression. It now uses a type that names v1, as the mutation check above proves.
  - M2: a 409 on Rename or Deactivate reloads the list.
  - M4, in part: a Submit test for "no presetId keeps the stored preset", and the e2e title no longer claims AC-ENG-003 (the integration test proves it).
  - M5: focus returns to the Steps header buttons.
  - M6: plural agreement in the left-out note.
- **Deferred:**
  - M1: Start from preset run again within the same family keeps the stored version. §5.32 says so, so changing it needs the owner.
  - M3: lowercasing of non-ASCII names differs between JavaScript and PostgreSQL in Used by and the rename lock set.
  - M7: each preset write reloads the whole list to build its answer (low at NFR-19 volume).
  - M4, the rest:
    - there is no two-connection test of an SPK save running together with a preset save;
    - the read-only SPK case is the same API call as the plain case, so the plain test covers it.

## Rulings made while building

- The label is "Preset name", as in the SavePreset artboard.
- After Save preset the panel stays with "Saved as version N." and Cancel closes it.
- The version note uses the kit's `clock` icon (the kit has no history icon).
- The e2e fills Description before Save draft, because Save draft requires one.
- The audit test reads `GET /audit-logs/:id`, which has no date window.
- `test.slow()` on the FLW-PLN-08 journey (slow HDD).
- A stale or unknown `?preset=` link shows a note and copies nothing.

## Skills

- **Loaded as skills:**
  - superpowers:writing-plans;
  - superpowers:executing-plans;
  - superpowers:test-driven-development.
- **Not invoked one by one:** the ECC skills of the _Skill_ line. Their rules were followed through the project's own patterns (TASK-204 to TASK-207). The workflow audit reports this.
