# TASK-216 SPK document layout revision after owner UAT

REQ-SPKD-001, REQ-SPKD-002, REQ-SPKD-003, REQ-SPKD-004, REQ-SPKD-005, REQ-SPKD-007, REQ-SPKD-008, REQ-REG-006, REQ-IAM-002; AC-REG-003, AC-IAM-004; BR-10; DEC-33, DEC-87, DEC-93, DEC-171, DEC-172, DEC-173, DEC-174.

Branch `feat/phase2-task216-spk-document-revision`, base `main@a93e078`. Design note `specs/design.md` §5.36. Artboard `Design Artifact/spk/SPKDocument.html`. This evidence is opened at the spec/note gate; the implementation, TDD, gates and QA sections are filled after the owner approves the revised design note.

## Owner questions and decisions

- **DEC-173 (PRD v2.85, 2026-12-11).** After the Step 2 UAT the owner rejected the first layout and approved the revised artboard ("Ya, setujui artboard"). The step assignment is the record (work, spare parts without money, results, notes, attachments, times, two caps per step); the execution-time table is removed for one total line; the cost table is the only place for money and hides empty rows/columns; placement prints only inside a Part Replacement step with a snapshot; the creation and completion caps sit side by side in one APPROVAL block at the bottom; instructional text is removed; new documents freeze template version 2 and existing snapshots keep version 1; no migration, no §3/§9 or permission change.
- **DEC-174 (PRD v2.86, 2026-12-11).** The owner accepted every ADR-0002 finding of the layout revision (6 blocking, 11 should-fix, 7 nits): versioned v1/v2 schema/parser/renderer/checksum with a stable v1 checksum; TASK-216 carries REQ-REG-006 and AC-REG-003; work rows from `assignment_modules.creation_schema` labels with only `step_config.details`; two waiting times per step and `firstActionAt` for a no-work-time step; TASK-216 depends TASK-214; the non-monetary v2 fixture and the separate v1/v2 goldens (the v2 maximal has 30 cost-bearing lines); the stooring area; the per-step placement contract; the cap states; the forbidden strings; Page x of y; break-inside; the footer `Template v2`; the screens regression; the 4.3 wording; the CONTEXT; the `Total only` category; the h2/logo/signature/alt/dependency nits.

## Artboard approval

- The revised artboard was approved as-is for: the complete step assignment + two caps per step; money only in the cost table with empty rows/columns hidden; placement only in the Part Replacement step with a snapshot; the creation and completion caps side by side in the bottom APPROVAL block; the one total-time line under the steps (REQ-SPKD-008); the A4/logo/checksum/Not final/Page x of y rules.
- Screenshots (1440×900 viewport; A4 sheet 980×1386) at `.data/task216-design/`: `task216-notfinal-1440x900.png`, `task216-completed-1440x900.png`, `task216-notfinal-page-1440x900.png`, `task216-completed-page-1440x900.png`, `task216-page-1440x900.png` (untracked).
- The artboard now also shows the DEC-174 changes: two waiting times per step, `Started —`/`First action` for the no-work-time Part Replacement step, the stooring area (`3 Mobilisasi · Bekasi`), `—` in an empty cap's bar, and `Template v2` in the footer.

## ADR-0002 review (TASK-216 revision)

- Independent read-only review of the DEC-173 spec commit `b0ad6fd` against §5.36, DEC-173, the artboard and the existing v1 implementation.
- Verdict: **approve with changes — 6 blocking, 11 should-fix, 7 nits**; the owner accepted every finding (DEC-174) and the changes are folded into §5.36's "Review changes (DEC-174)".
- Main changes: versioned v1/v2 model/parser/renderer/checksum; the work source and the no-money rule; the two waiting times and `firstActionAt`; the TASK-214 dependency; the v1/v2 fixtures/goldens; the stooring area; the placement contract; the cap states and forbidden strings; Page x of y, break-inside and the footer v2; the screens regression; the 4.3 wording; the CONTEXT; the `Total only` category; the accessibility nits.

## TASK-214 evidence addendum

TASK-214 (Step 2 UAT and sign-off) is **not signed off**: the owner rejected the first SPK document layout during that UAT and approved the revised artboard here. The TASK-214 evidence needs an addendum recording (1) the post-UAT layout rejection and the DEC-173/DEC-174 revision, (2) that the Step 2 sign-off is conditional on TASK-216, and (3) that the UAT is repeated after TASK-216 is implemented and QA'd. The TASK-214 PR is held by the lead and is not opened, touched or merged by TASK-216.

## Plan and execution

| Commit | Change |
| --- | --- |
| `b0ad6fd` | Artboard revision + DEC-173 (PRD §11.1, history v2.85, areas 4.9/4.3, ui/action-map, §5.36, TASK-216 row and regenerated tasks) |
| the DEC-174 commit | Review changes folded (PRD §11.1 + history v2.86, areas/ui/action-map, §5.36, task row, decision index, artboard, this evidence) |

No implementation code is written before the owner approves the revised note and the plan.

## TDD, gates and QA (pending)

The implementation follows the §5.36 "Review changes (DEC-174)" and the task's `_Verify_` (`int "AC-IAM-004|AC-REG-003"`, golden PDF, `e2e spk-document`, QA against the revised artboard, regression of SPKDocument, SPKDetail, UsersRoles, AMAccountForm, SPKDetailVerify, SPKRejected, CompletionReview and CancelSPK). The RED/GREEN table, the gates and the QA table are added then.

## Rulings

- v1 snapshots are never rewritten: the stored `template_version` selects the parser/renderer and the v1 checksum stays stable; a new completion freezes version 2.
- A no-work-time step prints `Started —` with `firstActionAt` (its first save/action after Open) and both waiting times; no start is fabricated.
- A cost category with an SPK total but no per-step line prints one `Total only` row, so no money is hidden and no step allocation is invented.
- The step assignment and its results never print a currency; the cost table is the only place where money prints.

## Skills

The ECC/Claude skills on the generated `_Skill_` line were not invoked one by one; the project's own workflow (artboard-first, DEC before code, the ADR-0002 review, the evidence-before-assertions discipline) guided the revision, as in TASK-212.
