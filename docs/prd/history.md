# Spec history

Decisions, requirements and transactions that no longer apply, and the assumption log. Nothing here is built; every current rule lives in PRD.md and docs/prd/. Kept so old IDs can still be looked up.

## Superseded decisions

| ID | Decision | Applies to |
| --- | --- | --- |
| DEC-25 | Superseded by DEC-41: the driver mobile app is built in R1 step 7; until then the System Admin enters driver data in Vehicles > Inspections | 4.11 |
| DEC-38 | One Stock step can be worked by the Warehouse Manager, the Field Coordinator and the System Admin, and can cut stock and buy parts in the same step | REQ-STK-010 |
| DEC-40 | Superseded by DEC-90: one-time position capture at Mechanic Action submit is removed. The work location is captured once from the Driver's breakdown report and verified through the Mobilisasi step's location trail (REQ-MOB-003, REQ-MBL-005). | REQ-MEC-008 (retired), REQ-MBL-005 |
| DEC-49 | The Field Coordinator never cuts warehouse stock; any of the three Stock roles may submit the step. The WO creator sets each part line to Cut stock or Purchase mode, and Purchase mode raises a purchase alert (superseded by DEC-60) | REQ-STK-010 to 012 |
| DEC-52 | Superseded by DEC-90: the stooring area and location no longer sit on the Mechanic Action step. The Mobilisasi module carries the stooring area (from the breakdown destination) and records the mechanic's location trail for the Planner and System Admin to check | REQ-MEC-007 (retired), REQ-MEC-008 (retired), REQ-MBL-005 |
| DEC-71 | Superseded by DEC-90: the 15-second one-time position capture at Mechanic Action submit is removed with the capture itself; location now comes from the breakdown report and the Mobilisasi location trail | REQ-MEC-008 (retired), REQ-MBL-005 |
| DEC-105 | Superseded by DEC-106 (one entity, one name). SPK and WO are one entity, not two: the rename of DEC-104 changes only the name people read. An agent never adds a second table, ID family, state machine, module, permission code, screen or number series for SPK, and never maps or migrates between the two names. An SPK is one row of work_orders (0.7) | 0.7 |
| DEC-24 | Superseded by DEC-109: a breakdown report drafts an SPK only when it is Urgent. | REQ-BRK-003 |
| DEC-34 | Superseded by DEC-64, then DEC-109: the Field Coordinator (Korlap) created and submitted draft SPKs; there is no separate field admin role, the System Admin covers that work | RL-6 |
| DEC-97 | Superseded by DEC-109: the draft SPK request screen was shared by the Mechanic and the Field Coordinator. Both now share the Report Breakdown form | REQ-BRK-001, FLW-MEC-10 |

## Retired requirements

| ID | P | Requirement | Screens | Data | Rules |
| --- | --- | --- | --- | --- | --- |
| REQ-STK-005 | P0 | Retired (DEC-60): parts bought outside are recorded in the Part Purchase step (REQ-PUR-002 to 006). | [`Stock`](<../../Design Artifact/steps/Stock.html#Stock>), [`PartPurchase`](<../../Design Artifact/steps/PartPurchase.html#PartPurchase>) | `work_order_parts`, `wo_attachments` | BR-06 |
| REQ-STK-007 | P0 | Retired (DEC-60): a tyre bought outside is recorded in the Part Purchase step (REQ-PUR-005). | [`Stock`](<../../Design Artifact/steps/Stock.html#Stock>), [`PartPurchase`](<../../Design Artifact/steps/PartPurchase.html#PartPurchase>) | `tyres`, `tyre_attachments` |  |
| REQ-STK-010 | P0 | Retired (DEC-60): the Stock step is executed by the Warehouse Manager or the System Admin and cuts stock only; buying is the Part Purchase step (REQ-PUR-001). | [`Stock`](<../../Design Artifact/steps/Stock.html#Stock>), [`FCMobilePurchase`](<../../Design Artifact/mobile/FCMobilePurchase.html#FCMobilePurchase>) | `work_order_parts.done_by`, `done_at`, `work_order_assignments.executor_roles` | BR-03 |
| REQ-STK-012 | P0 | Retired (DEC-60): there is no Cut stock or Purchase mode per line; the steps built in Create WO decide which steps exist, and the required part list holds only warehouse parts. | [CreateWO](<../../Design Artifact/spk/CreateSPK.html#CreateSPK>), [FCCreateWO](<../../Design Artifact/spk/ReportBreakdownForm.html#ReportBreakdownForm>), [Stock](<../../Design Artifact/steps/Stock.html#Stock>) | work\_order\_parts.- | BR-02 |
| REQ-MEC-007 | P0 | Retired: the stooring area is no longer picked on a Mechanic Action step. The stooring (mobilisation) fee is produced by the Mobilisasi module (`REQ-MBL-*`), which carries the stooring area; a Mechanic Action step neither asks a location nor charges stooring. | [`Mechanic`](<../../Design Artifact/steps/Mechanic.html#Mechanic>), [`MechanicExternal`](<../../Design Artifact/steps/MechanicExternal.html#MechanicExternal>) |  | REQ-MBL-002 |
| REQ-MEC-008 | P0 | Retired: a Mechanic Action step no longer captures the device position at submit. The work location for a field job is captured once from the Driver's breakdown report (`REQ-MOB-003`) and verified through the Mobilisasi step's location trail (`REQ-MBL-005`). | [`MechanicMobileStep`](<../../Design Artifact/mobile/MechanicMobileStep.html#MechanicMobileStep>), [`StepVerify`](<../../Design Artifact/steps/StepVerify.html#StepVerify>) |  | REQ-MBL-005 |
| REQ-MEC-009 | P0 | Retired: a Mechanic Action step no longer charges the stooring (mobilisation) fee. The stooring fee is now produced by the Mobilisasi module (`REQ-MBL-006`); the WO stooring cost and its WO-document and WO-cost lines are unchanged in meaning, only their source step changes. | [WorkOrder](<../../Design Artifact/spk/SPKDetail.html#SPKDetail>), [WODocument](<../../Design Artifact/spk/SPKDocument.html#SPKDocument>) | work\_orders.stooring\_cost | REQ-MBL-006, BR-07 |
| REQ-SPK-014 | P0 | Retired (DEC-109): the Requests list of draft SPKs is replaced by the Report Breakdown list (`REQ-BRK-005`). |  |  |  |
| REQ-SPK-016 | P0 | Retired (DEC-109): a Mechanic or Field Coordinator no longer sends a Draft SPK for review; they send a Report Breakdown (`REQ-BRK-001`). The parts-needed list and `spk_part_requests` are removed. |  |  |  |
| REQ-PM-005 | P0 | Retired (DEC-109): breakdown for a driver is now `REQ-BRK-001`. |  |  |  |
| REQ-MOB-004 | P0 | Retired (DEC-109): the Mechanic field finding is now a Report Breakdown (`REQ-BRK-001`). |  |  |  |

## Retired acceptance criteria

| ID | Verified | Acceptance criterion | Why retired |
| --- | --- | --- | --- |
| AC-STK-002 | REQ-STK-005 (retired) | IF an external line has no invoice image, THEN it SHALL be refused; WHEN it has one, it SHALL save and warehouse stock SHALL be unchanged. | DEC-60: the Stock step only cuts warehouse stock; parts bought outside, with their receipt photo, are the Part Purchase step (REQ-PUR-002 to 006, AC-PUR-003) |
| AC-MOB-002 | REQ-MOB-004 (retired) | WHEN a field finding is sent, exactly one Draft SPK SHALL exist and no step SHALL open. | DEC-109: replaced by AC-BRK-001 |
| AC-MOB-004 | REQ-MOB-006 | WHEN a Field Coordinator sends a draft SPK from a driver breakdown on the phone, the SPK SHALL stay Draft, marked Sent for review. | DEC-109: replaced by AC-BRK-005 |

## Retired transactions

| ID | Name | What it writes |
| --- | --- | --- |
| TX-04 | Retired (DEC-60) | Parts supplied by an external workshop are recorded in the Part Purchase step (TX-21). Formerly: write only `work_order_parts` and `wo_attachments` (and, for a tyre, a new `tyres` row with source External\_Workshop, status Issued, plus `tyre_attachments`); never touch `parts_catalog`, `goods_issues` or `stock_cards`. |

## Assumptions \[A\] (all confirmed, DEC-58)

| ID | Assumption built into this spec | Where | Question for the product owner |
| --- | --- | --- | --- |
| ASM-01 | PostgreSQL syntax for the schema | 9 | Confirmed (DEC-58). |
| ASM-02 | Part Replacement and the map cover tyres only; other parts are tracked as part items | 4.6 | Confirmed (DEC-58). |
| ASM-03 | Map position statuses Normal, Due soon, Act now, Empty, Missing, from km and days since fitting, tread and pressure | REQ-PLC-008 | Confirmed (DEC-58). |
| ASM-04 | Decided: a map snapshot is saved at step submit, shown in colour in the system and printed in the WO document as a black-and-white line drawing with a table of changed positions (DEC-33) | REQ-PLC-014 | Decided. |
| ASM-05 | An optional step can be skipped with a reason and Approver consent (P1) | REQ-ENG-009 | Confirmed (DEC-58). |
| ASM-06 | A step returned while the WO is Pending\_Verification puts the WO back to In\_Progress | SM-WO T12 | Confirmed (DEC-58). |
| ASM-07 | No change request while the WO is Pending\_Verification | REQ-CR-007 | Confirmed (DEC-58). |
| ASM-08 | Vehicle status precedence: Inactive, OFF, Blocked, Repair, Active (OFF inserted at precedence 2 by DEC-92) | SM-VEH | Confirmed (DEC-58); OFF added by DEC-92. |
| ASM-09 | A rejected completion keeps the WO in Pending\_Verification | SM-WO T14 | Confirmed (DEC-58). |
| ASM-10 | An Issued tyre returns to In\_Stock when its WO is cancelled or completed without mounting it | SM-TYRE | Confirmed (DEC-58). |
| ASM-11 | A tyre bought by an external workshop is recorded as a new tyre, Issued to the WO (now in the Part Purchase step, DEC-60) | REQ-STK-007 | Confirmed (DEC-58). |
| ASM-12 | The serial number is unique per brand, not across all tyres | REQ-TYR-002 | Confirmed (DEC-58). |
| ASM-13 | Demount offers Needs\_Retread, Worn\_Out or Back to stock; a Worn\_Out tyre cannot go to retread; a retread dispatch needs no approval | 4.14 | Confirmed (DEC-58). |
| ASM-14 | Tyre statuses are master data that the System Admin can extend | REQ-TYR-003 | Confirmed (DEC-58). |
| ASM-15 | A part item without a baseline shows Missing and raises no alert | REQ-BSL-004 | Confirmed (DEC-58). |
| ASM-16 | A completed WO resets every part item linked to its lines through the service or part catalog | REQ-BSL-006 | Confirmed (DEC-58). |
| ASM-17 | A renewal receipt image is required by default, set per document type | REQ-DOC-007 | Confirmed (DEC-58). |
| ASM-18 | The Access Manager can edit the permission matrix (`role_permissions`), except locked cells | REQ-IAM-005 | Confirmed (DEC-58). |
| ASM-19 | The audit log is visible to Access Managers and the System Admin | REQ-IAM-007 | Confirmed (DEC-58). |
| ASM-20 | 5 failed sign-ins lock an account for 15 minutes | REQ-IAM-001 | Decided (DEC-55). |
| ASM-21 | Files are limited to 10 MB each | NFR-06 | Confirmed (DEC-58). |
| ASM-22 | Reports are visible to Supervisor, GM, Planner and System Admin; the Warehouse Manager sees only the Inventory tab | REQ-RPT-004 | Confirmed (DEC-58). |
| ASM-23 | Low stock per tyre size, the overdue retread alert and the Inventory report contents | REQ-TYR-015, REQ-RPT-003 | Confirmed (DEC-58). |
| ASM-24 | Approvers get a reminder when an item waits longer than a set time (P1) | REQ-APR-008 | Confirmed (DEC-58). |
| ASM-25 | The Planner and System Admin record manual odometer readings; the person who entered a reading can request its void | REQ-VEH-006, REQ-VEH-007 | Confirmed (DEC-58). |
| ASM-26 | Forms are full pages; WO cards are dragged directly on the schedule | NAV-4 | Confirmed (DEC-58). |
| ASM-27 | Cancelling a WO reverses its posted issues without a separate verification | TX-14 | Confirmed (DEC-58). |
| ASM-28 | Cloudflare R2 is the first storage provider: US$0,015 per GB-month, 10 GB free, no egress fee | NFR-13 | Confirmed (DEC-58). |
| ASM-29 | Uploaded images are compressed (1600 px, about 80% quality) and the original is not kept | NFR-06 | Confirmed (DEC-58). |
| ASM-30 | Files older than 12 months move to Infrequent Access; storage budget 50 GB with an alert at 80% | NFR-13 | Confirmed (DEC-58). |
| ASM-31 | GPS and every EXIF field except capture time are removed from photos | 8.1 | Confirmed (DEC-58). |
| ASM-32 | Limits: PDF at most 20 pages; a step holds at most 10 photos and 5 documents; signed links expire after 5 minutes | REQ-FUP-002, REQ-FUP-010 | Confirmed (DEC-58). |
| ASM-33 | Seamless upload: images up to 30 MB are accepted and compressed without a message; Submit waits for uploads and sends by itself; 3 silent retries before the user is asked | 8.1 | Confirmed (DEC-58). |
| ASM-34 | One invoice per vehicle per day (not one per customer per day with several vehicles) | REQ-BIL-002 | Decided: per vehicle per day (DEC-43). |
| ASM-35 | Invoice lines are parts and services (DEC-44); tyres count as parts with the markup; document renewal costs are billed at cost; lines are never merged | REQ-BIL-003 | Decided (DEC-50). |
| ASM-36 | PPN 11% from Settings, can be set to 0 | REQ-BIL-004 | Decided: PPN 11% (DEC-45). |
| ASM-37 | Invoices need no approval; Draft, Issued, Paid, Void; full payment only in R1; no email in R1; the running number of the invoice number never resets | REQ-BIL-005, REQ-BIL-006 | Decided (DEC-46, DEC-50). |
| ASM-38 | Early-failure tolerance 80% of normal life per part item type | REQ-BSL-009 | Decided: the Planner adjusts it in Settings (DEC-47); 80% is only the starting value. |
| ASM-39 | GM extra data: all report tabs including Cost, fleet-wide cost cards, early-failure report, audit log; the Supervisor sees no Cost tab | RL-8 | Decided. |
| ASM-40 | Planner approval covers the kinds the Access Manager ticks (DEC-48), with an optional end time | RL-7 | Decided (DEC-48). |
| ASM-41 | The Field Coordinator records Purchase lines but never issues warehouse stock; any of the three roles may submit the step | REQ-STK-010 | Decided (DEC-49); superseded by DEC-60. |
| ASM-42 | The interface says "WO"; "SPK" is listed in the glossary as the same thing | 1.5 | Decided: the interface says WO. |
| ASM-43 | Push notifications are P0 for the R1 mobile roles | REQ-NTF-002 | Confirmed (DEC-58). |
| ASM-44 | A position is required for every submit, on the phone and on the web | REQ-MEC-008 | Decided (DEC-53). |
| ASM-45 | One stooring fee per WO per region per day, even when several steps are done there | REQ-MEC-009 | Decided (DEC-53). |
| ASM-46 | Stooring is billed to the customer at cost, without markup | REQ-BIL-003 | Decided (DEC-53). |
| ASM-47 | Opening balance entered by the System Admin in Setup mode, no approval | REQ-INV-013 | Decided (DEC-55). |
| ASM-48 | Priorities Low, Normal, High, Urgent without deadlines; Urgent notifies every Approver at once | REQ-WO-015 | Decided (DEC-55). |
| ASM-49 | Temporary password from the Access Manager, no email reset; web session 30 minutes idle, mobile 30 days | REQ-IAM-009, NFR-05 | Decided (DEC-55). |
| ASM-50 | Mobile drafts are kept offline but Submit needs a connection | REQ-MOB-009 | Decided (DEC-55). |
| ASM-51 | No branches | RL-10 | Decided (DEC-55). |
| ASM-52 | WIB everywhere; daily job at 00:30 | NFR-14 | Decided (DEC-55). |
| ASM-53 | Number formats of NFR-15 | NFR-15 | Decided: keep for now; editable later (DEC-55). |
| ASM-54 | Rounding half up to a whole rupiah per unit price and on PPN | NFR-16 | Decided (DEC-55). |
| ASM-55 | Daily backup and audit logs kept 1 year | NFR-17 | Decided (DEC-55). |
| ASM-56 | Setup mode before go-live, then normal operation | 10 | Decided (DEC-55). |
| ASM-57 | A vendor not in the master can be typed as Other | REQ-PUR-004 | Decided (DEC-62): choose from the master or type by hand. |
| ASM-58 | No receipt total field or match check; the buyer checks the lines against the receipt by eye | REQ-PUR-003 | Decided (DEC-61). |
| ASM-59 | A confirmed shortfall adds a Part Purchase step right after the Stock step | REQ-PUR-008 | Confirmed (DEC-62). |
| ASM-60 | Parts bought outside are picked from the catalog and reset part items and early failure like issued parts | REQ-PUR-009 | Decided (DEC-62). |
| ASM-61 | Which parts a WO uses is designed by the Planner or System Admin; a part not yet in the catalog is added to the catalog before it is put on the WO | REQ-PUR-002 | Decided (DEC-63). |
| ASM-62 | The buyer types the quantity after buying and may buy more than the shortfall | REQ-PUR-002 | Decided (DEC-64). |
| ASM-63 | Files are on Cloudflare R2 (DEC-32); the API server, workers, PostgreSQL and Redis run on a cloud provider chosen by the internal developers, in a region close to Indonesia | 8.2 | Decided (DEC-67). |
| ASM-64 | Bulk import is available only in Setup mode, and classes, layouts, document types, part item types and PM packages are entered in their screens | REQ-IAM-011 | Decided: Setup mode only. Bulk import is not available after go-live; post-launch records are added through their own screens. |


## Change history

v2.47 (2026-11-17) adds DEC-135, product owner decision on the storage port: the filesystem and S3 (R2, AWS SDK v3) adapters behind one port, one contract suite run for the filesystem everywhere and for S3 against LocalStack in CI, signed links of 15 minutes both ways, the daily usage alert in a new TASK-133 after TASK-114, and the Infrequent Access move as an R2 lifecycle rule with the deploy in TASK-128.

v2.48 (2026-11-17) adds DEC-136, product owner decision on the upload pipeline: sharp with a WebAssembly HEIC decoder, pdf.js with @napi-rs/canvas for PDF pages and thumbnails, the upload link checked by `files.upload` with the record, step and per-step limit checks applied at attach time by each step task, an incoming key removed after processing, and the 8.1 serve link time corrected from 5 to 15 minutes (DEC-135).

v2.49 (2026-11-17) adds DEC-137, product owner decision on the storage usage alert: the daily job at 00:30 WIB notifies the System Admin once per 5% step from 80% of the budget, each step once per budget, with the used and budget GB in the notice.

v2.50 (2026-11-18) adds DEC-138, product owner decision on the monthly audit archive: the 1st of each month at 00:30 WIB, one CSV per WIB month older than 12 months, the checksum in a new audit record and the worker log, and a narrow exception in the audit_logs append-only trigger for the archive job (migration 0013).

v2.51 (2026-11-18) adds DEC-139, product owner decision on the web upload: browser-image-compression with the capture time read by exifr, HEIC sent unchanged, pdf.js in PhotoViewer, one upload queue in the web shell that submits when every file is Ready, and the failure notification left to the step submit (TASK-202).

v2.52 (2026-11-20) adds DEC-140, product owner decision on the approver cancel: TASK-124 builds T15 and CancelSPK only (AssignStep to TASK-206, CorrectStepTime to TASK-204), an Approver cancels in any open status, and the TX-14 steps before Cancelled are ports that the owning tasks fill.

v2.53 (2026-11-28) adds DEC-141, product owner decision on mobile spike part A: Expo Go on the owner's Android 8+ phone over the same Wi-Fi, no Expo account for part A, one temporary development screen that signs in, uploads one camera photo through /files and reads the position; part B stays blocked by Q-03.

v2.54 (2026-11-28) adds DEC-142, product owner decision: the mobile app is one Expo code base built as the Android APK and as a web app for Chrome on the phone over HTTPS; NFR-18 names the browser; push and offline drafts in the browser are open question OQ-11.

v2.55 (2026-11-28) adds DEC-143, product owner decision: the web build of the mobile app is served from the same origin as the API through a proxy set up in TASK-128, and the API stays without CORS.

v2.56 (2026-11-28) adds DEC-144, product owner decision on the engine tables: TASK-201 adds the seven §9.6 tables and the references DEC-124 left open, the dummy module is registered by the tests only, and gateway methods come with the tasks that use them.

v2.57 (2026-11-28) adds DEC-145, product owner decision on the engine core: steps frozen by locking their rows (no JSON snapshot; §8.3 corrected), one engine submit route with the executor check, the next step opened at once, T7 and T11 on submit, the DEC-139 failed-file rule, and the design note reviewed under ADR-0002.

v2.58 (2026-11-28) adds DEC-146, product owner decision after the ADR-0002 review of the engine design note: SM-STEP gains Open → Submitted, the engine may import core/iam and core/idempotency, and the accepted review findings.

v2.59 (2026-11-28) adds DEC-147, product owner decision after the TASK-202 QA: the current step of an SPK is the first Open or In_Progress step, else the first not Verified or Skipped.

v2.60 (2026-11-28) adds DEC-148, product owner decision on the module registry: TASK-203 builds the contract, registry service, contract test suite and routes with no screen; StartFromPreset and SavePreset move to TASK-208; each module task adds its own registry row; a holder of registry.manage deactivates or activates a module with a reason, and the new SettingsModules screen (REQ-REG-008, TASK-215) also edits name and palette order; the execute capability of a module comes from its contract, replacing the DEC-146 map.

v2.61 (2026-11-28) adds DEC-149, product owner decision after the ADR-0002 review of the module registry design note (approve with changes, every finding accepted): the submit guard from the modules' execute capabilities, scope lock and completion section shapes left to TASK-306 and TASK-212, a narrow registry port and two CI rules, typed module gateways, stricter contract tests, and system drafts made without a step of an inactive module, with a notice to the Planner.

v2.62 (2026-11-28) adds DEC-150, product owner decision on the Settings Modules screen (TASK-215, REQ-REG-008): web only for registry.manage, the card in the SPK group, three statuses (Active, Inactive, Not in code), the open SPKs as a count and linked numbers (Draft and Rejected counted), a unique trimmed name of 1 to 100 characters, the palette order by drag and Move up and Move down saved whole with Save order, no reason for name or order, one audit record per save, and the optimistic lock on assignment_modules (version, migration 0016).

v2.63 (2026-11-28) adds DEC-151, product owner decision after the ADR-0002 review of the Settings Modules design note (approve with changes, every finding accepted): module row locks in id order with FOR NO KEY UPDATE and a set-wide FOR SHARE check, 403 for deactivating an inactive module, reorder as a page action, versions returned, the open SPK query bounded to 50 numbers, renumbering in migration 0016 and new modules at the end, the Modules card and SPK links by capability.

v2.64 (2026-11-29) adds DEC-152, product owner decision on step time (TASK-204, REQ-ENG-012 to REQ-ENG-017): one shared step page with the step time bar and the PauseStep and StartEarlier dialogs; ReleaseStep, SwitchTeam, CatalogPicker, NothingBought and MobilePauseSheet move to the tasks that own their behaviour; the new code `step.correct_time` for the System Admin only, with an event picked by step, attempt and time; the external workshop name and the offline phone time on the server now; change request pause and resume and the first action of a module without work time as engine functions; Submit after Start for a module that tracks work time and T7 on the first Start; the SM-STEP row Open → Submit is limited to modules that do not track work time.

v2.65 (2026-11-29) adds DEC-153, product owner decision after the ADR-0002 review of the step time design note (approve with changes, every finding accepted): offline phone times only with the phone clock, future times stored as server time and flagged, the clock flag on the phone clock, late recorded events shown, a corrected Start never changes the SPK start, the assignee rule for every step action now, one lock order for the time log, 409 for state refusals, correction neighbours across attempts, the Open backfill in migration 0017, the time rules in core/steps, the seams for change requests and the first action, and the CorrectStepTime artboard listing recorded events.

v2.66 (2026-12-05) adds DEC-154, product owner decision on Verify and Return (TASK-205, REQ-ENG-005, REQ-ENG-007, REQ-ENG-010, REQ-ENG-015): BR-03 refuses only the last attempt's submitter, the executor may return its own step, both actions only while the SPK is In_Progress or Pending_Verification, T12 confirmed (the [A] mark removed), the optional Verify note kept on the Verify event, `step.verify` alone as L1, the evidence read from `spk_attachments`, later tasks' controls hidden, and View step on every step card that has no Open step (SPKDetail and SPKDetailVerify artboards and the action map).

v2.67 (2026-12-05) adds DEC-155, product owner decision after the ADR-0002 review of the Verify and Return design note (approve with changes, every finding accepted): the optional module `verify` hook in the Verify transaction, the Return notice to the assignee and the last submitter, `submitted_at` cleared on Return, attached files readable by every SPK reader, attempt and total times on StepVerify, a slot per file in PhotoViewer, and an engine import rule.

v2.68 (2026-12-05) adds DEC-156, product owner decision on assigning a step (TASK-206, REQ-ENG-011, AC-ENG-006): an unassigned step is claimed by its first action, never by opening the step page; Assign or Reassign on each step card of SPKDetail for a Locked, Open or In_Progress step while the SPK is Active or In_Progress; the AssignStep dialog lists the active users of the executor roles and the System Admin, a reason only to reassign, no unassign; Release step by the assignee or the System Admin with a reason, only while Open or paused, the Planners notified; the draft belongs to the step; the DEC-140 cancel notice reaches the assignees and last submitters. The SPKDetail and AssignStep artboards are corrected.

v2.69 (2026-12-05) adds DEC-157, product owner decision after the ADR-0002 review of the assign and release design note (approve with changes, every finding accepted): a step without work time may be released while In_Progress, the System Admin release notifies only the Planners, the assignee list checks the module execute capability, claims are written into the audit record of the claiming action, unique notices by audit id, no notices to inactive users, four more concurrency tests.

v2.70 (2026-12-05) adds DEC-158, product owner decision during TASK-206: the AssignStep list also answers the current assignee with its id, which the dialog sends as `expectedAssigneeId`.

v2.71 (2026-12-06) adds DEC-159, product owner decision on the step composer (TASK-207, REQ-SPK-004, REQ-SPK-017, REQ-REG-001, REQ-REG-004): the creation section's free fields and required flag now, its lists and the two checks that name a module with the module tasks; Save draft and Submit send the whole step list, the steps of a Draft or Rejected SPK are replaced; `assignment_modules.icon` (9.6); the step card shows the executor roles, Verified by, Optional and the module's fields, and the CreateSPK artboard is corrected.

v2.72 (2026-12-06) adds DEC-160, product owner decision after the ADR-0002 review of the step composer design note (approve with changes, every finding accepted): Submit saves, checks and submits in one transaction; the REQ-REG-004 step checks also at approval (TX-02); replacing draft steps refused when a step carries other data; 409 for a new step of an inactive module; the local trial holds the dummy module row until TASK-306 (DEC-144 and DEC-148 amended for the local trial only).

v2.73 (2026-12-06) adds DEC-161, product owner decision at the TASK-207 PR gate: the whole step card row drags, to reorder and from the palette, with animated drag feedback (lift, open drop zone, settle) and no motion under `prefers-reduced-motion`

v2.74 (2026-12-06) adds DEC-162, product owner decision on SPK presets (TASK-208, REQ-REG-003, REQ-ENG-004): a preset is a name with versions; SettingsSPKPresets corrected to 7.4 with New preset kept; Rename and Deactivate act on every version, no Activate, a later Save as preset makes a new active version; a master's preset reference follows the newest version while an SPK never does; Start from preset sets the workshop flag and leaves out steps of modules no longer offered; Save as preset needs a step and a category and is offered on read-only SPKs too; DocumentTypes gains the SPK preset field; Edit steps in Create SPK keeps the usual leave question. ui-action-map gains the SettingsSPKPresets rows and the DocumentTypes preset field.

v2.75 (2026-12-06) adds DEC-163, product owner decision after the ADR-0002 review of the SPK presets design note (approve with changes, every finding accepted): Rename and Deactivate re-check the newest version under the family lock; one global lock order with masters last; Rename carries the current name (NFR-03); the rules for an SPK's preset (absent, null, same family, active family); Start from preset and Save as preset only in the Steps card header, the CreateSPK artboard corrected; New preset and Edit steps need registry.manage and spk.create. TASK-208.

v2.76 (2026-12-06) adds DEC-164, product owner decision on PM packages per vehicle class (TASK-209, REQ-REG-007, DEC-70): SettingsPMPackages becomes a master–detail page with search, a class filter, a status column, a detail panel and the PMPackageForm dialog for New package and Edit package; a package belongs to one fixed class, a Towed class takes days only, and an interval change affects future calculations only; `pm_packages.preset_id` becomes nullable (a package may have None, and Alert rules refuses Save for a drafting package without one, REQ-PM-010); the code is freer (1 to 20 letters, digits, spaces, hyphen and underscore, unique per class regardless of case, editable) and the name is 1 to 100; the task list is ordered by drag or Move up and Move down and saved whole; Deactivate and Activate replace deletion (BR-10); suggested parts stay with the part item types of TASK-510; the REQ-PM-002 seed stays with TASK-607. §9.5, §7.3, §7.4 and the action map are corrected, and the SettingsPMPackages and PMPackageForm artboards are corrected or drawn.

v2.77 (2026-12-06) adds DEC-165, product owner decision after the ADR-0002 review of the PM packages design note (approve with changes, every finding accepted): the update holds the preset before the package row and re-reads under the lock; the unique code violation is a 409; every NOT NULL of §9.5 is kept; the form keeps a named inactive preset; `findById` returns inactive packages; `presetId` absent keeps and null clears; §5.32 gains `movePackageReferences` and the PM package usedBy; the dialog is a real modal with focus containment; the C-32 sentence and class filter are fixed; Settings joins the touched screens; FLW-PLN-08 is read with a class column and filter. TASK-209.

v2.78 (2026-12-07) adds DEC-166, product owner decision on the completion request and completion approval (TASK-210, REQ-ENG-006, T11 to T14): a Planner or the System Admin requests completion only while every step is Verified or Skipped, and the request sets `completion_requested_at`, writes a Completion and Request_Completion approval row and notifies the Approvers; one Approver approves (T13, Completed, the stamp, the effects port) or rejects with a reason (T14, still Pending_Verification, the request cleared, the Planner notified); the SPK creator never approves and the requester cannot approve that request (a BR-03 refinement); a Return after the request withdraws it; the Approvals inbox gains the Completion chip, CompletionReview is corrected to 7.4 with the Evidence card, and the Completion card and the ApprovalBlock show the waiting request, the stamp and the rejection. The completion effects stay with TASK-513, TASK-702, TASK-604 and TASK-212. No §9 or §3 change and no migration.

v2.79 (2026-12-08) adds DEC-167, product owner decision after the ADR-0002 review of the completion design note (approve with changes, 6 blocking, 14 should-fix, 8 nits, every finding accepted): the review reads the Parts and services lines and each step's submitted and verified times, and shows a decided completion as well as a waiting one; the request reads the step statuses; Reject runs through the same policy and lock as Approve with the self-decision marks; the approve notice reaches the creator and the requester; the approve conflicts use their own sentences; the requester is barred from Approve only; History names the requester and lists Creation and Completion; Open SPK document waits for TASK-212 and the placement snapshot for TASK-508/509; Reject opens the review with the reason focused; the parallel loser is 403; an approver cancel clears the request; the detail's decisions come from the same policies; the total is Parts + Services + Stooring + Document. "Completion can be requested only while the SPK is pending verification." joins DEC-166 (9). TASK-210.

v2.80 (2026-12-08) adds DEC-168, product owner decision correcting DEC-167 (B1) of the completion review (TASK-210): `completionLines` reads the used parts from `spk_parts`, the only §9.7 table migration 0009 creates, with the source, quantity, price, total and step; `spk_purchase_lines` and `spk_services` join the same read when TASK-307/309/401 create their tables, and the schema already accepts the four sources. The §5.34 sentence that 0009 creates all of those tables is corrected; the artboard does not change.

v2.81 (2026-12-09) adds DEC-169, product owner decision on the step banner and the step card times (TASK-211, REQ-ENG-008, REQ-SPK-011): one `StepBanner` shows the SPK number, plate, "Step n of N", module, status pill, module icon and hint on every step screen, with Back to SPK on a Locked step and the Returned and Paused notes above it; the SPK detail `StepCard` shows the module, the executor, the status and one line of the current phase (waiting to start, working, paused with its reason, submitted or verified by name and time, returned, locked) in WIB HH:MM:SS, with no durations and the red outline on the card of a step the user can open; SPKDetailVerify keeps its variant; the SPKDetail and StepLocked artboards are corrected; the web reads the module icon from two responses and nothing else changes in the API, the schema or the state machines.

v2.82 (2026-12-09) adds DEC-170, product owner decision after the ADR-0002 review of the step banner and step card times design note (approve with changes, 3 blocking, 10 should-fix, 8 nits, every finding accepted): the Returned line and pill only on an Open step after a Return (an In Progress step after a restart reads "Working since …"); one display-status rule and the StepReturned artboard corrected to "Returned"; no `started_at` fallback and no second API field (a step without a Start/Resume event reads "In progress" without a time); the Locked note stays in the body and the locked card gains the module icon; the last event is chosen by attempt then id and shows its corrected time; §5.28 corrected; the module icons seeded in the trial and e2e data and `doc` mapped to `documents`; `ModuleIcon` moved to the kit; `.stepcard.mine` uses brand red and the twice pulse (off under reduced motion) and DESIGN.md records the alarm-red banner icon; the WIB date uses the server time when available and shows the date when the day differs; the task data lists `step_time_events` and `assignment_modules`; the test list names the real E2E specs and adds the four-artboard QA.

v2.83 (2026-12-09) adds DEC-171, product owner decision for the SPK document (TASK-212): one A4 page; the BMI system cap replaces wet or online signature images — action and context, an empty wet-signature area, name, role, NIP and WIB time at the bottom, black and white; two cap columns per step (executor and verifier), the creation approver cap above the step rows and the completion approver cap at the very bottom after the cost and execution-time tables (superseding DEC-03's approval-block position; the two lines stay); the completion cap stays "— (not requested yet)" until granted; one merged cost table per step including stooring or mobilisasi, one execution-time table with total working and lead time separate and the approval waits; the removed fields (VIN, brand/model/year, odometer at creation, tyre and axle counts, customer); a SHA-256 8-hex document checksum in the footer and no per-cap code; `spk_documents` freezes the snapshot at Completed (migration 0021); `users.nip` (alphanumeric 1-20, unique, required for new accounts, editable by the Access Manager with an audit record) and the UsersRoles NIP field; the `SPKDetail`, `SPKRejected` and `CompletionReview` document links. The earlier wet/online-signature recommendation is replaced.

v2.84 (2026-12-09) adds DEC-172, product owner decision after the ADR-0002 review of the SPK document design note (approve with changes, 9 blocking, 14 should-fix, 12 nits, every finding accepted): the module `CompletionSectionSchema` v1 rows and `documentRows`; the tx-scoped `freezeSpkDocument` after `billCompletedSpk` in TX-13; the `PdfJobs` port, the idempotent key and the recovery; the iframe `srcdoc` print path; the server-side checksum (node:crypto) over a canonical snapshot without the checksum, the "Printed" footer removed and the 8 hex uppercase; the AMAccountForm NIP field and the UsersRoles NIP column; the PDF `printBackground`/`preferCSSPageSize`; the one-page target with the owner's overflow rule (shrink to the minimum readable sizes, continue with Page x of y, never cut data; the maximal fixture); the execution-time functions and AC-SPKD-008; the cost sources; the NIP alphanumeric 1-20 schemas/audit/409; the creation empty cap; the self marks/order; the test list with AC-IAM-004; the CancelSPK document link; playwright-core/Chromium before the API tests; the Drizzle schema; the PDF response union; the trigger freeze; the read ports; the exact sentences/headings; the e2e/spk-document spec; the nits.

v2.85 (2026-12-11) adds DEC-173, product owner decision after the Step 2 UAT review of the SPK document layout (TASK-216): the step assignment is the record (work content, spare parts used without money, results from the module completion rows, notes, attachments as text and the step's own times; two BMI system caps per step); the separate execution-time table is removed and one total line (working, paused, waiting, lead time) stays under the steps for REQ-SPKD-008; the cost table is the only place for money and hides every empty row and column; placement prints only inside a Part Replacement step that has a placement snapshot; the creation and completion caps sit side by side in one APPROVAL block at the bottom; the instructional cap headings and build legends are removed; template version 2 for new Completed documents while an existing frozen snapshot keeps version 1; no migration, no §3 and no §9 change; the data comes from the existing `spk_parts` lines, `completion_section`/`documentRows`, `step_time_events` notes and times, `spk_attachments`, the step assignment details and the placement snapshot when it exists. The A4 sheet, logo, black and white, Not final mark, Page x of y, checksum, frozen snapshot, Print and Download PDF stay as approved in DEC-171/DEC-172.

v2.86 (2026-12-11) adds DEC-174, product owner decision after the ADR-0002 review of the SPK document layout revision design note (TASK-216; approve with changes, 6 blocking, 11 should-fix, 7 nits, every finding accepted): the schema, parser, renderer, canonical JSON and checksum are versioned, `spk_documents.template_version` selects v1 or v2, a stored v1 snapshot stays readable with its stable checksum and old layout, and the golden files cover v1 and v2 normal/maximal; TASK-216 also carries REQ-REG-006, so AC-REG-003 joins AC-IAM-004 in its acceptance and verify; the work content uses the module `creation_schema` labels and only the `step_config.details` values, and no money prints in the step assignment or its results; each step prints two waiting times and a no-work-time step has `firstActionAt` with `Started —`; TASK-216 depends TASK-214 and its evidence notes the TASK-214 addendum; the v2 fixture is non-monetary and the v2 maximal has 30 cost-bearing lines; the stooring area, the per-step placement contract, the cap states, the forbidden instructional strings, Page x of y, break-inside, the footer `Template v2`, the screens regression, the 4.3 wording, the CONTEXT, the `Total only` category and the h2/logo/signature/alt/dependency nits are folded in. No migration, no §3 and no §9 change.

v2.87 (2026-12-11) adds DEC-175, product owner decision after the final whole-branch review of the SPK document layout revision (TASK-216; approve with fixes, 0 critical, 8 important, 8 minor, every finding fixed): the v2 step block prints its pauses with the time, reason and note, an entered start prints `(entered)`, the printed footer uses the Chromium page footer (`Page x of y`) while the screen-print margin box stays, the stooring area prints `—` until TASK-405, a requested-but-not-approved completion prints its pending cap and elapsed wait, the maximal v2 is exactly four pages with its own golden and every value, the real source is tested for the creation labels/details/options, pause/return notes, first action and v2 freeze, the work/parts/notes limits are removed so a large document stays readable, and the minor findings are fixed (named page logo, no dead approval rule, placement label/alternative, `—` for the no-work cells, tall-step test, web v2 case, v2 Completed route, not-final PDF version 2).

v2.88 (2026-12-12) adds DEC-176, product owner decision on the stock ledger (TASK-301): a corrected receipt price changes only the units still in stock; a quantity correction is valued at its receipt price and never makes the stock value negative; a GR correction names its receipt line; an opening balance line stores its unit cost and rack and needs no variance reason; every stock card row stores its unit cost and the average cost after it. §9.8 changes: `goods_receipts.vendor_id` replaces `supplier_name` as it was planned; `gr_corrections.goods_receipt_item_id` replaces `goods_receipt_id` and `sku`; `stock_adjustment_items` gains `unit_cost` and `rack_location`; `stock_cards` gains `unit_cost` and `average_after`. TX-05 to TX-07 say so. No §3 change.

v2.89 (2026-12-13) adds DEC-177, product owner decision after the independent review of the TASK-301 design note (approve with changes): a GR correction recomputes the average cost as if the line had been right from the start, and a reversal returns stock at the corrected cost; a correction may take from other lots; an opname applies its variance to the stock at approval and refuses a surplus without a cost; part quantities have two decimals, with fractions for metric units only; a receipt from a cancelled SPK may have no vendor or invoice number; a GR correction has no draft, and its quantity change is refused when a stock opname of the part is open or was approved after the receipt. The quantity columns of §9.7 and §9.8 become NUMERIC(10,2), `stock_cards` gains `goods_receipt_item_id` and `goods_issue_item_id`, `goods_receipts` gains `vendor_other`. TX-03, TX-05 to TX-07 and TX-25, REQ-INV-001, REQ-INV-011 and REQ-STK-008 say so. No §3 change.

v2.90 (2026-12-13) adds DEC-178, product owner decision on the parts master (TASK-302): controls of later tasks are hidden; the latest stock card rows and Used on are built now; a deactivated part stays listed and can be activated again; the SKU is typed in capitals, and SKU and unit are locked once an SPK or a document names the part; a category is picked or typed; a part on an open stock opname or a return that waits for its verification is not deactivated; a reorder point of 0 means none is set. REQ-INV-001 to REQ-INV-003, REQ-INV-009, FLW-WHM-04 and the action map say so; the PartEdit artboard gains the reason and Activate part. No §3 change, no table change.

v2.46 (2026-11-17) adds DEC-134, product owner decision on the vendor master: every REQ-INV-014 field with a typed code fixed once saved, deactivated vendors stay listed and can be activated again, the page is the System Admin's only, and TASK-112 gives the active vendors to pick from; the SettingsVendors artboard gains Code, Phone and Address and loses its Planner viewer.

v2.45 (2026-11-17) adds DEC-133, product owner decision on Setup mode and self-decisions: Setup mode removes no capability, so the System Admin may create, submit and approve in Setup; BR-03 now forbids every self-decision while Live, the System Admin included, and allows it, still marked Self-approved or Self-verified, while in Setup mode. BR-03, RL-3, the 2.4 capability set, the glossary, REQ-IAM-010, REQ-IAM-012, AC-IAM-006, REQ-SPK-006, AC-SPK-006, REQ-ENG-007, REQ-APR-006, AC-APR-003 and AC-INV-004 are corrected.

v2.44 (2026-11-17) adds DEC-132, product owner decision on Setup mode and Go live: the switch is reversible with a reason and a typed confirmation, going back to Setup ends the other roles' sessions, opening balance and bulk import open again in Setup, the checklist shows counts and hides later items, and Backup restore test is removed from the artboard; REQ-IAM-010, AC-IAM-006, REQ-INV-013, FLW-SA-08 and the OpeningBalance action row are corrected, and BackToSetupConfirm is added.

v2.43 (2026-11-16) adds DEC-131, product owner decision on the Audit log in phase 1: the monthly audit archive moves to TASK-132 after the storage port, server-side pages like SPKList, a short before/after summary with a detail panel, and export in CSV and xlsx.

v2.42 (2026-11-16) adds DEC-130, product owner decision on the local trial in phase 1: `pnpm trial` and `pnpm trial:reset` on a dedicated `bmi_trial` database, random dummy passwords written to `.data/trial-accounts.md` instead of the public repository (ADR-0003 amended), vehicles without documents until TASK-601, one SPK in each of the nine statuses, and the Verify adjusted until TASK-207.

v2.41 (2026-11-16) adds DEC-129, product owner decision on the Rejected SPK and the creator's cancel in phase 1: DEC-101 holds (the SPKRejected action map row and artboard text corrected), SPKDetail shows SPKRejected while Rejected, CreateSPK shows the rejection note and gains Cancel SPK, Cancel SPK asks for a reason and goes to the Cancelled tab.

v2.40 (2026-11-16) adds DEC-128, product owner decision on Approvals in phase 1: the inbox columns of REQ-APR-002 with the urgency pill, Urgent and High first then the longest waiting, a preview panel with Open review, History with the decisions of every Approver (REQ-APR-007 changed from the user's own), the badge read every 60 seconds, the rejection reason in SPKList and SPKDetail until TASK-123, and what later tasks build hidden.

v2.39 (2026-11-16) adds DEC-127, product owner decision on the SPK list and detail in phase 1: server-side pages of 20 rows (10, 20, 50 or 100), the urgency pill beside the SPK number with Urgent and High first, and what later tasks build hidden on SPKDetail and in the Open action.

v2.38 (2026-11-12) adds DEC-126, product owner decision on Create SPK in phase 1: the common fields, Save draft and Submit with its notices; the steps, palette, Checks and presets hidden until TASK-207 and Submit refused without a step; PartPicker moved to the Stock module (TASK-306); Create SPK opened from the menu and the vehicle page.

v2.37 (2026-11-11) adds DEC-125, product owner decision on the notifications foundation: notifications.dedupe_key (one notice per user and event), the Planner approval switch notice as kind Approval with no link, and the bell badge refreshed on page load, panel open and every 60 seconds.

v2.36 (2026-11-11) adds DEC-124, product owner decision on the SPK tables build order: references to tables of later tasks start as plain columns that those tasks constrain, the module registry starts empty, and an open SPK is the list of REQ-SCH-001.

v2.35 (2026-11-11) adds DEC-123, product owner decision on the vehicle edit: the odometer is read only after AddVehicle and changes by readings under BR-09; it also writes down how the Vehicles column of ChassisLayouts and the non-compliance count of DocumentTypes count vehicles.

v2.34 (2026-11-11) adds DEC-122, product owner decision on the vehicles build order: customer reference with the customers (TASK-701), first documents with the document entry (TASK-601), driver screen and table with REQ-VEH-010 (TASK-606), and the class change rule built now with its tests when tyres and SPKs exist.

v2.33 (2026-11-11) adds DEC-121, product owner decision on document types: the four launch types seeded as data, the fields and controls of DocumentTypes, the non-compliance count added with the vehicles in TASK-119 and the SPK preset of a type added with the presets in TASK-208.

v2.32 (2026-11-11) adds DEC-120, product owner decision on vehicle classes and chassis layouts: New class with a typed code, a layout change saved as a new version that existing vehicles do not follow, no layout restriction by unit kind, and the vehicle count per layout added with the vehicles in TASK-119.

v2.31 (2026-11-11) revises DEC-119 at the product owner's request: a tyre on the map shows only its code and status colour (no "?", tread marks or hub rings), and a guide under the map explains each colour.

v2.30 (2026-11-11) adds DEC-119, product owner decision on the chassis map: the map shows the PRD position codes (A2_LO, SP1), the look of the Missing status, and the Close or Wide spacing of each axle.

v2.29 (2026-11-11) adds DEC-118, product owner decision on the Planner approval switch: the card and side panel, Change while on, a reason for every change, an audit record when the end time ends it, and the notice to Supervisors and GMs sent from TASK-130.

v2.28 (2026-11-11) adds DEC-117, product owner decision on the Roles and permissions matrix: all ten roles, rows grouped by area with their meaning, staged changes saved together with one audit record; REQ-IAM-005 read as locking the approval codes outside Supervisor, GM and System Admin and the account codes outside the Access Manager.

v2.27 (2026-11-10) adds DEC-116, product owner decision on Users and roles: where Move System Admin role and Deactivate sit, Activate for a deactivated account, and the Access Manager may not deactivate itself or the last active Access Manager.

v2.26 (2026-11-10) adds DEC-115, product owner decision on the permission matrix: which cells are locked, what a - cell means and which roles hold `files.upload`.

v2.25 (2026-11-09) adds DEC-114, product owner decision on sign-in: REQ-IAM-009 now follows DEC-102 (reset link by email, 60 minutes, once), and 9.2 gains `auth_sessions` and `password_reset_tokens`.

v2.24 (2026-11-09) adds DEC-113, product owner decision: trial first. Phase 1 is reordered so a local trial with dummy data (TASK-131, ADR-0003) comes as early as the task dependencies allow. No requirement changes.

v2.23 (2026-11-09) adds DEC-112 and area PTR, product owner decision: stock lots so an issued part keeps its vendor and price, part installations for every part item fitting, repairs from verified Mechanic Action services and tyre services, a part item history panel, and in Release 2 a Parts report and retread vendor analysis per retread cycle, by cost per km and per day. New: `stock_lots`, `goods_issue_item_lots`, `part_installations`, `part_repairs`, TX-25, TX-26, three screens. Existing tyre cost per km (REQ-TYR-014, REQ-RPT-003) is kept and extended.

v2.22 (2026-11-06) adds DEC-111, product owner decision after the TASK-101 review: SPK source `Part_Item_Alert`, column `spk_change_requests.cr_number`, an OB number in `sa_number` for an opening balance, one database sequence per running code, and the formats stored as the setting `numbering_formats`, checked before use.

v2.21 (2026-11-05) adds DEC-110, product owner decision: CR, GR, GRC, GI, SA, OB, TR, RD, TC and tyre codes TY follow the pattern of SPK and RB, CODE-yymmddNNNN. Each code has its own running number, which never resets. Customer invoices keep NNNN/BMI/dd-mm-yy (DEC-46). Sample numbers in the spec and artboards are updated.

v2.20 (2026-11-05) adds DEC-109, product owner decision: the field sends a Report Breakdown, which is not an SPK. Draft SPKs come automatically only from system alerts, a verified Part Check and an Urgent breakdown report (with one Mobilisasi step); the Planner drafts every other SPK with the report as its reference, shown as "Report reference: RB-yymmddNNNN" in the description. An Urgent breakdown report from a Driver, or entered for one, shows every Planner a blocking pop-up until one presses Create SPK. An inspection Fail, now also by a Mechanic, raises a report. New: area BRK, SM-BRK, TX-23, TX-24, `breakdown_report_photos`, numbering RB-yymmddNNNN. Removed: REQ-SPK-014, REQ-SPK-016, REQ-PM-005, REQ-MOB-004, `spk_part_requests`, `sent_for_review_at`, `spks.dvir_log_id`, the sources Driver\_DVIR, Driver\_Breakdown, Manual\_Mechanic and Manual\_Field\_Coordinator, and the Inspection fail, Breakdown and Field report alert rules. Screens: FCRequests is BreakdownReports, FCCreateSPK is ReportBreakdownForm, FCDraftCancel is RejectReport, FCMobileRequests is MobileReports, DriverBreakdown is MobileReportBreakdown (also replacing MechanicMobileFieldReport and FCMobileCreateSPK), DriverInspection is MobileInspection; new CreateSPKFromReport and UrgentReportPopup. Assumption [A]: the pop-up arrives within 30 seconds.

v2.19 (2026-11-04) adds DEC-108: the table `idempotency_keys` (9.12) and TX-22 give NFR-01 its store; the daily job (TX-16) removes rows older than 30 days [A]. Product owner decision.

v2.18 (2026-11-04) adds DEC-107: the design artifact moves from 61 module files, which held several screens each, to one page per screen. The dialogs, panels and states that the action map named without an artboard get their pages and join the inventory (7.3). Tab names follow REQ-SPK-010 and 7.4 (SPK list, Inventory, Invoices, Reports). All artboard links in the spec point at the new pages. No requirement, table or rule changes.

v2.17 (2026-11-04) adds DEC-106: one entity, one name. The former name is replaced everywhere, also in IDs, tables, permission codes, artboards, files and code; 0.7 is rewritten; DEC-105 is superseded. Entries below this one and the retired items keep the old words as written at the time; this table translates them.

| Former | Now |
| --- | --- |
| Work Order, WO | Surat Perintah Kerja, SPK |
| REQ-WO-*, AC-WO-*, SM-WO, area WO | REQ-SPK-*, AC-SPK-*, SM-SPK, area SPK |
| REQ-WOD-*, AC-WOD-*, area WOD | REQ-SPKD-*, AC-SPKD-*, area SPKD |
| work_orders, work_order_*, wo_*, *_wo_id | spks, spk_*, spk_*, *_spk_id |
| wo.* | spk.* |
| CreateWO, WOList, WorkOrder, WODocument, CancelWO, WOPresets | CreateSPK, SPKList, SPKDetail, SPKDocument, CancelSPK, SPKPresets |
| work-orders/, 4.1-wo.md, 4.9-wod.md | spk/, 4.1-spk.md, 4.9-spkd.md |

v2.16 (2026-11-04) adds 0.7 and DEC-105: SPK and the former Work Order are one entity with two names, with a table of which name appears where. No rule or data changes.

v2.15 (2026-11-04) adds DEC-104: Work Order is renamed Surat Perintah Kerja (SPK) in the spec, DESIGN.md, PRODUCT.md, README and every artboard, and the number becomes SPK-yymmddNNNN (NFR-15, `wo_number_seq` in 9.6; the running part never resets). Requirement IDs, tables, permission codes and artboard names keep WO. Entries below this one and the retired items of this file keep the old name as written at the time.

v2.14 (2026-11-03) adds the product owner's answers OQ-7 to OQ-9: DEC-101 (a Rejected WO can be cancelled by its creator, T6; DQ-06 corrected), DEC-102 (password reset email through an email adapter, the only email in Release 1; 1.4 and Q-03 updated), DEC-103 (DashboardAdmin integration rows are status only in Release 1; DQ-05 updated).

v2.13 (2026-11-03) is editorial only: the screen inventory (7.3) now lists the two artboards it lacked, `Mobilisasi` (the web step view, REQ-MBL-002 to 006) and `ScheduleMonth` (the month view of REQ-SCH-002), found by the coverage check of specs/tools. No rule changes.

v2.12 (2026-11-03) adds DEC-100: MobileProfile is P0 in Release 1 (every R1 mobile menu has Profile); its push mute settings (REQ-NTF-003) stay P1.

v2.11 (2026-11-03) adds the product owner's answers to the plan review: DEC-97 (one draft WO request screen, FCCreateWO, for the Mechanic and the Field Coordinator; FLW-MEC-10), DEC-98 (the Mechanic mobile menu moves to Release 1, R1 step 7; REQ-MOB-004 and REQ-MOB-010 become P0; push for the Mechanic; supersedes the Mechanic part of DEC-41) and DEC-99 (Part Check and Mobilisasi placed in R1 step 4 for server and web, phone screens in step 7); §10 release rows, 2.1, 4.19, 4.20, 7.3 screen priorities and flows 6.2 follow them. TX-16 now names the DEC-92 roll-forward, late alerts and the OFF-day count (editorial).

v2.10 (2026-11-03) is editorial only: flows 6.8e added for requirements that had no flow: FLW-MEC-07 step time (REQ-ENG-012 to 016), FLW-MEC-08 Part Check and FLW-PLN-10 its follow-up WO (REQ-CHK-001 to 007), FLW-MEC-09 Mobilisasi (REQ-MBL-001 to 006), FLW-APR-09 a WO that overruns its planned day, OFF and the OFF-unit cost (DEC-92); the traceability matrix links them. No rule changes.

v2.9 (2026-11-03) is editorial only: flows (6) brought in line with the decisions already in force: Start before editing a step and no Start for Part Replacement (DEC-87, DEC-95), automatic schedule roll-forward (DEC-92), Part Purchase lines from the WO's part list only (DEC-62, DEC-63), a breakdown draft pre-seeded with one Mobilisasi step and stooring moved off Mechanic Action (DEC-90, DEC-91). AC-STK-002 retired with REQ-STK-005; AC-STK-006 now verifies REQ-STK-004 and REQ-PUR-008 instead of the retired REQ-STK-010; AC-REG-002 reworded for WOs and presets (DEC-85); the traceability matrix (12) gets the missing AC ranges and a Part Check row. No rule changes.

v2.8 (2026-11-03) adds DEC-96: the design artifact is the visual target of the end product (0.1, 0.6, 7.1, 7.7); visual style is no longer free at implementation.

v2.7 (2026-11-03) adds DEC-95: `assignment_modules.tracks_work_time`; Part Replacement steps have no Start or Pause and no work time (REQ-ENG-017, AC-ENG-010, SM-STEP row).

v2.6 (2026-11-03) adds DEC-94: design artifacts organised by module (52 files, every old artboard name kept as an anchor, 1.419 links rewritten) and the round floating-rail shell; DESIGN.md updated to match. No behaviour rule changes.

v2.5 (2026-11-03) is editorial only: the single PRD.md is split into the core PRD.md and docs/prd/ (one file per functional area of 4 plus 8.1, flows, UI, action map, data model, traceability, history), with the same section numbers and IDs; fully superseded decisions (DEC-25, DEC-38, DEC-40, DEC-49, DEC-52, DEC-71), retired requirements (REQ-STK-005/007/010/012, REQ-MEC-007/008/009), the retired TX-04 and the assumption log move here. No rule changes.

v2.4 (2026-11-03) adds DEC-93: the three permission layers, the effective capability set, the permission catalogue and menu table (2.4), `GET /me` and `allowedActions` (REQ-IAM-012 to 014, AC-IAM-008 to 010), NAV-9, three new 2.2 rows and the stored Planner approval kinds; no table or column of 9 changes. v2.3 (2026-10-27) adds DEC-59 and DEC-60: step draft on reassignment, and the Part Purchase module (4.4a) split from the Stock step; new assumptions ASM-57 to ASM-60. v2.2 (2026-10-27) adds DEC-43 to DEC-58: invoice lines, markup, numbering and stooring; silent position capture; Setup mode and Go live; opening balance; priorities and late alerts; passwords, offline, time, numbering, rounding and retention rules; no branches; vendor master, driver assignment and step assignment; every earlier assumption confirmed. v2.1 (2026-10-27) applies the meeting decisions DEC-34 to DEC-42: Accounting role and invoices (4.23), Field Coordinator draft WOs and purchase lines, Planner approval switch, GM as director, part age and early failure, mixed Stock step, GPS work location, mobile app for Driver, Field Coordinator and System Admin in R1 step 7; new assumptions ASM-34 to ASM-43. v2 (2026-10-26) restructures the earlier PRD for SDD agents: IDs on every requirement, EARS acceptance criteria, state machines, a consolidated schema (the earlier A.1 to A.14 with every ALTER applied), traceability to screens and tables, and all "added in October" and "Decided" items merged into their sections. Behaviour is unchanged except where 11.2 marks a new assumption (ASM-06, ASM-08, ASM-21, ASM-27) or 9 normalizes a structure (`document_type_classes`, `role_permissions`, `maintenance_alerts.alert_type`).
