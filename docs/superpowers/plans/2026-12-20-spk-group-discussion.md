# Plan G — SPK Group Discussion: spec/PRD, artboard and backlog

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the SPK Group Discussion: one discussion thread per SPK and per Report Breakdown, one thread continuing from the report into the SPK created from it; all assigned step-team members, Planners, System Admin and Approvers can talk about the SPK, including text, photo, short video and voice-note messages; a terminal SPK/report keeps the text log as audit while automatically deleting its media.

**Architecture:** Documentation-only. Three new tables (`spk_discussions` header, `spk_discussion_messages`, `spk_discussion_attachments`); the existing private `stored_files` upload pipeline gains Photo-profile photos plus two discussion-only media profiles (Video, Voice) as an explicit exception to DEC-31/NFR-06. The thread is linked to a `breakdown_report_id` before an SPK exists and to the SPK when converted; conversion keeps the same thread id and messages. No application code, SQL migration, seed or test is written here.

**Tech Stack:** Markdown PRD/spec; static Design Artifact HTML (web and `mobile/`); existing `next-numbers.mjs`, `build-tasks.mjs`, `check-coverage.mjs --tests`; Node content/link checks; Playwright screenshots.

**Spec:** `PRD.md`, `docs/prd/areas/4.1-spk.md`, `4.11a-brk.md`, `8.1-fup.md`, `docs/prd/data-model.md` §9.6/§9.13, `specs/design.md`; owner answers to the 2026-12-20 Group Discussion questions (recorded in DEC-192 below). Final decisions of Plans A–F stay binding (targets, DAG/gates, per-warehouse ledger, shared steps, Driver Call, Stock Opname via SPK).

**Depends on:** Plans A–F complete at `23531b2` (stacked branch `docs-workflow-redesign-plans-b-f`). **Expected numbers:** DEC-192; PRD v2.104; ADR-0010; new area 4.25-dsc (`REQ-DSC-001..010` + ACs); new tasks TASK-330/331 free (verify at execution); indicative migrations 0028/0029 (data-model numbering resolves when SQL is written; the next-numbers migration line is a known tool artifact).

## Global constraints

- Documentation only; no application/web/mobile code, SQL, seed or application test. No merge/push/PR without the owner's literal gate.
- One thread per SPK, one per Report Breakdown. A report-origin thread is the **same thread** when the report creates an SPK (`Create SPK from Report Breakdown`, the automatic Urgent SPK of REQ-BRK-003, or any other conversion route): same `spk_discussions.id`, same messages, no copy. If a report-linked SPK is Cancelled and REQ-BRK-007 returns the report to New, the thread stays open on the report and later links to the next SPK.
- **Report phase access (DEC-192):** the reporter and active holders of `breakdown.view` (Planner, System Admin, Field Coordinator) may read and post; Field Coordinator **may send**, not only read. No Approver access before an SPK exists. Other roles: no access.
- **SPK phase access (DEC-192):** active holders of `spk.create` (Planner, System Admin) and `spk.approve` (any Approver-eligible user, including Planner while the approval switch is on), plus every user currently `assigned_to` any step/slice of the SPK or ever `executed_by` one, plus the assigned executor of a shared-step header that has a slice in this SPK, may read and post. **Approver may send**, not only read. Any user who loses qualification (for example is unassigned before executing and holds no qualifying capability) loses access; executed users keep access. Report-only participants who do not qualify under this rule do not carry into the SPK phase; their messages remain in the thread (controller plan default; DEC-192 may refine).
- No new role. No new permission-code row is needed: access is a participant rule on top of existing `breakdown.view`, `spk.create`, `spk.approve` and the assignment/execution facts. The thread's `allowedActions` expose `discussion.read`/`discussion.post` for that user; do not infer them from a role name.
- Message: text up to 4,000 characters and/or **one** attachment (Photo, short Video or Voice note); an empty message is refused. No editing or deletion of a sent message by any user. Chronological display; author and WITA/WIB timestamp shown.
- Media: photos use the existing Photo profile. Discussion-only video and voice-note profiles are the **only** exception to DEC-31/NFR-06 ("video is never accepted"): short Video (MP4/WebM, max 50 MB, max 60 seconds) and Voice note (WebM/Opus, OGG/Opus or MP4/AAC, max 10 MB, max 5 minutes), private storage, magic-byte validation, no public links. Video/voice are recorded/attached messages, not live calls. No live audio/video calls.
- Text log is retained as audit data forever; messages and attachment metadata are immutable. On a terminal closure media is deleted automatically: SPK Completed; Report Breakdown Rejected; SPK Cancelled that does not return the report to New. If a report-linked SPK is Cancelled and the report returns to New (REQ-BRK-007), that is **not** terminal: thread stays open, media stays. On closure the thread is read-only immediately and no API may serve its media; a retrying purge removes original media, thumbnails/derivatives and marks rows purged, keeping text + metadata. Closed SPK archive text is readable by every user who can view that SPK (`spk.view`), read-only; rejected-report archive text is readable by the reporter and `breakdown.view` holders. No reopen after terminal.
- All new tables/columns keep the repo's DDL conventions (BIGINT ids, timestamps, named CHECKs/FKs/indexes, guards, TX rows) and must permit the required actions; align `stored_files` profile/type CHECKs, upload validation, expiry/purge semantics and NFR-06/8.1 text. Do not silently change other upload slots' accepted types (video/audio remain refused there).
- Stage by name; commit per task; final records in Task 6. No `TBD`. Do not edit Plans A–F final decisions except the explicit DEC-31/NFR-06 discussion-only exception and references to the new thread.

## Interfaces

| File / artefact | Change |
| --- | --- |
| `docs/adr/0010-spk-group-discussion.md` | New ADR: context, decisions, alternatives (per-step groups, copied thread, open public chat, no media purge, live calls rejected), consequences. |
| `PRD.md` | DEC-192 row; v2.104 history; §1.4 out-of-scope exception; NFR-06; §2 roles/participant rule/glossary; §4 row for 4.25; §5 rules/BR references; §7 screen inventory. |
| `docs/prd/areas/4.25-dsc.md` | New area DSC: `REQ-DSC-001..010`, AC-DSC rows; mention exact screen anchors. |
| `docs/prd/areas/4.11a-brk.md`, `4.1-spk.md`, `8.1-fup.md` | Report Breakdown discussion entry and same-thread conversion; SPK detail discussion; upload profiles/retention exception; cross-references. |
| `docs/prd/data-model.md` | `spk_discussions`, `spk_discussion_messages`, `spk_discussion_attachments`; stored_files profile/type extension + purge columns; indexes/guards; TX rows for create, convert, cancel return-to-New, terminal close/purge; migration 0028/0029 indicative. |
| `specs/design.md` §5.52 (+ small references) | Thread model, participant resolver, message/attachment flow, terminal closure + purge worker, archive rules, report conversion hooks, tests/AC traces. |
| `docs/prd/ui.md`, `ui-action-map.md`, `flows.md`, `traceability.md`, `specs/tdd-user-journeys.md` | New screens/actions; FLW new rows for report→SPK discussion continuity and terminal archive/media purge; trace rows. |
| `Design Artifact/spk/SPKDiscussion.html`, `Design Artifact/mobile/MobileSPKDiscussion.html` | New web/mobile thread artboards (Report phase, SPK phase, photo/video/voice message states, closed archive, composer disabled). Update `SPKDetail`, `SPKList` if entry point, `BreakdownReports`, `CreateSPKFromReport`, `MobileReports` and index; screenshots `docs/superpowers/plans/evidence/2026-12-20-g-*.png`. |
| `specs/tools/tasks.source.mjs`, generated `specs/tasks.md`, `acceptance-tests.md`, `decision-index.md`, `requirements.md` | Add TASK-330 (phase 6: server/web core, thread, messages, media profiles, access, closure/purge, report continuity) and TASK-331 (phase 7: mobile discussion/photo-video-voice capture UI); update affected unfinished tasks only as needed; regenerate; coverage OK. |

## Tasks

### Task 1: ADR-0010, DEC-192 and version/numbering

- [x] **Step 1:** RED/GREEN: DEC-192 absent before; `next-numbers.mjs` gives DEC-192/v2.104. Add `docs/adr/0010-spk-group-discussion.md` (context, decisions incl. owner answers, alternatives, consequences), DEC-192 row in PRD §11 and PRD v2.104 history entry dated 2026-12-20 (session 2026-12-20), explicit DEC-31/NFR-06/§1.4 discussion-only exception cross-reference.
- [x] **Step 2:** Minimal CONTEXT placeholder; do not yet write requirements or bump further.
- [x] **Step 3:** Commit `docs(adr): SPK group discussion with media retention [DEC-192]`.

### Task 2: Requirements and cross-area rules

- [x] **Step 1:** Write `docs/prd/areas/4.25-dsc.md` with `REQ-DSC-001..010` covering thread continuity, report access, SPK access, messages/media, UI/actions, terminal closure, automatic media purge, archive readability, audit/immutability, and the DEC-31/8.1 exception; add AC-DSC rows.
- [x] **Step 2:** Amend 4.1-spk, 4.11a-brk, 8.1-fup, PRD §2/§4/§5/§7, design §5.52, ui/ui-action-map/flows/traceability/journeys, and NFR-06/DEC-31 text. Use existing journey path `specs/tdd-user-journeys.md`. Run content checks.
- [x] **Step 3:** Commit `docs(spec): SPK and Report Breakdown group discussion requirements [REQ-DSC-001..010, DEC-192]`.

### Task 3: Data model and invariants

- [x] **Step 1:** Add canonical DDL and migration notes for the three tables, `stored_files` extensions (profiles/type/status/purge fields) with guards, indexes and CHECKs; add TX rows (thread creation, conversion thread link, cancel-report-return-New unlink/keep open, terminal close, purge/retry, message insert immutability); make guards/triggers permit the required terminal/immutability actions. Define attachment metadata kept when media is purged.
- [x] **Step 2:** Align §9.13.2 with design §5.52 and account for existing `stored_files` NFR-06/8.1. Run data-model content checks.
- [x] **Step 3:** Commit `docs(data-model): discussion threads, messages, media and audit retention [DEC-192]`.

### Task 4: Artboards and visual checks

- [x] **Step 1:** Create `Design Artifact/spk/SPKDiscussion.html` and `Design Artifact/mobile/MobileSPKDiscussion.html` with states: Report phase, SPK phase, text/photo/video/voice messages, composer/permission/closed archive; update the existing report/SPK artboards and index to link the discussion; update ui.md/ui-action-map.md.
- [x] **Step 2:** Render at 1440×900 (mobile at phone viewport within the artboard) with repo serve-artifact and the primary-checkout Playwright; zero console/page/request errors; save evidence PNGs `2026-12-20-g-*.png`; preserve all Plan A–F states.
- [x] **Step 3:** Commit `docs(design): SPK and Report Breakdown group discussion artboards [TASK-330, TASK-331, DEC-192]`.

### Task 5: Backlog and affected tasks

- [x] **Step 1:** Add TASK-330/331 (verify free) with `REQ-DSC-001..010`, DEC-192, ADR-0010, screens, tables, departments; split phase 6 server/web core and phase 7 mobile UI, with dependencies so each `_Verify_` is satisfiable by its phase and no table/screen is owned by a task that cannot build it.
- [x] **Step 2:** Update only affected unfinished tasks (e.g. report/SPK/upload/mobile tasks), record supersessions; regenerate `specs/tasks.md`, `acceptance-tests.md`, `decision-index.md`, `requirements.md`.
- [x] **Step 3:** Run build-tasks and `check-coverage --tests`; expected Coverage OK. Commit `docs(spec): SPK group discussion backlog and affected tasks [TASK-330, TASK-331, DEC-192]`.

### Task 6: Records, steering and final checks

- [x] **Step 1:** Audit DEC-192/ADR-0010, REQ-DSC-001..010, AC-DSC, TASK-330/331, links, coverage, no `TBD`, no code/SQL/tests; fix proven Plan G inconsistencies.
- [x] **Step 2:** Update CONTEXT final Resume/session row (next free; actual date 2026-12-20, decision dated 2026-12-20; next steps: Plan G complete, owner gate; no new plans), AGENT_LOG, AGENT_GUIDE, FILE_MAP, WORKFLOW_STANDARDS, DESIGN.md as relevant (new area/upload profiles/thread/retention).
- [x] **Step 3:** Run next-numbers/build-tasks/check-coverage --tests/content/link checks; clean tree; commit `docs(spec): SPK group discussion records and checks [DEC-192]`. Stop before push/PR/merge; report owner gates.

> **Final-review fix wave (2026-12-20).** The independent whole-branch review returned **With fixes**; one fix-wave commit on top of `664effb` applies controller rulings R66–R70 and folds them into this plan: the reporter is `breakdown_reports.entered_by` (never the subject driver's user id); the migration order is create/extend tables and indexes → backfill the final rows while the final triggers are not yet enabled → install/enable the final guards (Completed link-then-close; a report-linked Cancelled SPK whose report returned to New stays unlinked on the Open report thread; multiple Cancelled SPKs tie-break to the rejection cancellation or go to the reconciliation list); R1 phone entries are `MobileReports` (TASK-707, AC-DSC-020; its own entry regression QA) and `MechanicMobileStep` (TASK-712, AC-DSC-021), with TASK-331 the direct-route screen only and the end-to-end FLW-MEC-14 flow/E2E owned by TASK-712 only (TASK-707 carries no FLW-MEC-14 flow); all discussion media is served/streamed only through the API (authenticated proxy or range stream) after a per-request participant + Open + Active/Ready check, never via a pre-signed object-store URL or redirect, and closure returns HTTP 410 immediately even before the purge worker deletes the object. Report: `.superpowers/sdd/2026-12-20-spk-group-discussion/final-fix-plan-g-report.md`.

## Acceptance focus (task plans must cover)

- AC for the same thread id and preserved chronological messages from Report Breakdown → SPK (`Create SPK from Report Breakdown` and automatic Urgent SPK); no duplicate thread.
- AC for report-phase access: reporter + `breakdown.view` holders (Planner, System Admin, Field Coordinator) read/post; FC can send; Approver/Driver not involved/other roles refused; SPK-phase access: `spk.create`, `spk.approve` (Approver may send), current `assigned_to`, `executed_by`, shared-step assignee; user removed before executing loses access; report-only participant not qualified loses access; execution keeps access.
- AC for message validation: text-only, attachment-only, text+caption; empty refused; more than one attachment refused; photo/video/voice formats, size/duration limits; magic-byte validation; no edit/delete; private file access only to thread participants.
- AC for terminal closure: SPK Completed → read-only, text log readable by all `spk.view` holders, media unavailable immediately and purged automatically (original + thumbnails/derivatives), metadata retained and purge retry; Report Rejected → same with report-view archive; SPK Cancelled with no report → same; report-linked SPK Cancelled returning report to New → thread open, no purge, future conversion reuses thread.
- AC for NFR-06/DEC-31 exception: discussion video/voice allowed only in this feature; other upload slots still refuse video/audio; stored_files profiles/CHECKs updated; no new role and no new permission-code row (participant-based allowedActions).
- Task verification: TASK-330 phase 6 owns server/web/API, media profiles/purge, report continuity, AC-DSC; TASK-331 phase 7 owns mobile UI/capture and its AC-DSC subset; affected task IDs updated; coverage OK; 2 new artboards rendered with evidence; all prior A–F counts preserved (starting point 153 tasks/181 decisions/286 ACs; coverage OK 337 REQ/286 AC/113 tables).
