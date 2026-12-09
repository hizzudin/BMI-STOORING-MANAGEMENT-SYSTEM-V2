# Design — BMI Stooring System v2

> How Release 1 is built. Behaviour, rules and data are decided by the PRD ([PRD.md](../PRD.md), [docs/prd/](../docs/prd/)); the look of every screen by its artboard ([Design Artifact/](../Design%20Artifact/index.html), DEC-96). This file decides only what the PRD leaves to the implementation, and records each choice in §11.
> Spec version: PRD v2.24. A change to this file that diverges from the PRD needs an ADR in [docs/adr/](../docs/adr/) first (CLAUDE.md divergence protocol).

## 0. One entity, one name (PRD §0.7, DEC-106)

The entity is SPK everywhere: `spks`, `SpkGateway`, `core/spk/`, `spk.*`, `CreateSPK`, and Surat Perintah Kerja or SPK in what people read. The number is SPK-yymmddNNNN.

## 1. Architecture (PRD §8.2, DEC-66)

```
apps/web (Next.js) ──┐                                ┌──► PostgreSQL 16  (Cloud SQL Jakarta; local: WSL)
                     ├── HTTPS / JSON ──► apps/api ───┼──► Redis + BullMQ (Memorystore; local: WSL)
apps/mobile (Expo) ──┘   generated client  (NestJS)   └──► Object storage (R2; local: filesystem adapter)
  Android APK + mobile web (react-native-web, HTTPS), one code base (DEC-142)
                                           └── worker entry (jobs, PDFs, file processing)
```

- Only the API touches the database, Redis and storage. Clients hold no business rule beyond form checks imported from `packages/shared`.
- One NestJS code base, two entry points: `main.ts` (HTTP) and `worker.ts` (BullMQ processors). Both deploy to Cloud Run.
- Every business rule, transaction, permission check, scope lock and number runs on the server (REQ-MOB-002).

## 2. File structure

```
/
├── apps/
│   ├── api/                      NestJS: HTTP + worker
│   │   ├── src/
│   │   │   ├── core/             domain + application services per area (no DB driver imports)
│   │   │   │   ├── iam/ vehicles/ documents/ spk/ approvals/ inventory/ tyres/
│   │   │   │   └── placements/ baseline/ pm/ schedule/ notifications/ billing/ files/ audit/
│   │   │   ├── engine/           assignment engine: sequencing, step lifecycle, step time (imports no module)
│   │   │   ├── modules/          one folder per registered module: stock/ purchase/ mechanic/ part-check/
│   │   │   │                     mobilisasi/ placement/ document/ (+ dummy/ for tests)
│   │   │   ├── ports/            gateway interfaces, UnitOfWork, StoragePort, PushPort, EmailPort (reset link, DEC-102), ClockPort, PdfPort
│   │   │   ├── infra/            adapters: db/ (Drizzle + SQL), storage/ (fs, r2), queue/ (BullMQ), pdf/, push/
│   │   │   ├── http/             controllers, DTOs (Zod from shared), guards, allowedActions, OpenAPI
│   │   │   ├── jobs/             daily job, reconciliation, archive, file cleanup processors
│   │   │   └── main.ts  worker.ts
│   │   ├── migrations/           plain SQL, numbered, in the order of TX-01
│   │   └── test/integration/     per area; harness/ (template DB, factories, fake clock)
│   ├── web/                      Next.js App Router
│   │   ├── app/                  one route per artboard screen; module step screens under steps/
│   │   ├── components/           design kit re-created from DESIGN.md and the artboards (never imported)
│   │   ├── lib/                  query hooks over the generated client, formatting, capability helpers
│   │   └── e2e/flows/            Playwright, one file per FLW
│   └── mobile/                   Expo React Native (Android; spike in step 1, app in step 7)
│       ├── app/                  expo-router, one stack per role menu
│       └── src/                  offline drafts (SQLite), upload queue, secure store, location trail
├── packages/
│   ├── shared/                   enums (9.1), state machine tables (§3), permission catalogue (§2.4),
│   │                             Zod schemas, decimal money, life used, numbering formats, WIB formatting
│   ├── api-client/               generated from the API's OpenAPI (openapi-typescript + openapi-fetch)
│   ├── chassis-map/              layout → positions → drawing; web and native renderers
│   └── config/                   tsconfig, eslint, prettier, vitest presets
├── specs/                        requirements, design, tasks, CONTEXT, tdd-user-journeys, evidence/
├── docs/                         prd/, adr/, dev-setup.md
├── .github/workflows/            ci.yml
└── pnpm-workspace.yaml  turbo.json  package.json
```

Package names: `@bmi/api`, `@bmi/web`, `@bmi/mobile`, `@bmi/shared`, `@bmi/api-client`, `@bmi/chassis-map`, `@bmi/config`.

## 3. Layering inside the API (hexagonal)

| Layer | May import | Never imports |
| --- | --- | --- |
| `core/*`, `engine/`, `modules/*` | `@bmi/shared`, `ports/` | Drizzle, `pg`, BullMQ, S3 SDK, Nest HTTP types |
| `engine/` | `core/iam` (policies, `assertAllowed`, `allowedActions`), `core/idempotency` (`runIdempotent`), `core/` contracts, `ports/` (DEC-146) | any `modules/*` folder (checked in CI, §8.3), `infra/` |
| `modules/*` | the engine's module contract, `core/`, `ports/` | another module |
| `infra/*` | everything above | — |
| `http/*` | `core/`, `engine/`, `modules/` services | `infra/` directly |

Enforced by `dependency-cruiser` rules in CI (TASK-008).

### 3.1 Gateways and UnitOfWork (D-07)

- One port per aggregate: `UserGateway`, `RolePermissionGateway`, `VehicleGateway`, `DocumentGateway`, `SpkGateway` (SPK, approvals, steps), `StockLedgerGateway`, `PurchaseGateway`, `TyreGateway`, `PlacementGateway`, `PartItemGateway`, `AlertGateway`, `ScheduleGateway`, `NotificationOutboxGateway`, `InvoiceGateway`, `FileGateway`, `AuditGateway`, `SettingsGateway`.
- `UnitOfWork.run(async (tx) => …)` hands every gateway the same transaction; each TX-* of §9.13 is exactly one `run`. Retries are idempotent through an `Idempotency-Key` on every mutating request (NFR-01), stored with its response in `idempotency_keys` inside the same `run` (TX-22, DEC-108).
- Row locks (`SELECT … FOR UPDATE`) for TX-03, TX-05 and TX-21 live inside gateway methods (`lockSkus(ids)`), never in a service.
- Optimistic lock (NFR-03): every update of an `-- OL` table carries `WHERE version = $n`; a miss raises `ConcurrentUpdateError` → HTTP 409 with a clear message.
- Migrations: `infra/db/migrate.ts` applies numbered files, each in one transaction, and refuses an applied file that was edited. Its ledger `meta.schema_migrations` lives in schema `meta`, outside the §9 tables in `public`.
- Schema: the plain SQL migrations are the source of truth (enums, CHECKs, triggers, partial unique indexes of §9). Drizzle table definitions match them and are checked against the migrated database in CI (drift test), so §9 is never changed through Drizzle (D-12).

## 4. State machines and transition endpoints (D-05)

- `packages/shared/src/machines/<sm>.ts` holds one table per machine, `{ from, event, to, actor, guard? }[]`, typed from the §9.1 enums, plus a pure `transition(machine, state, event)` returning the target or a refusal.
- The server has one transition endpoint per aggregate (e.g. `POST /spk/:id/transitions { event, reason? }`), which runs L1, L2 (§5) and the table, then that event's TX. UIs read the table only to label states; buttons come from `allowedActions`.
- Tests: `it.each` over every row (accepted) and every missing (state, event) pair (refused), §8.3.
- SM-VEH, including OFF, is derived: one pure `deriveVehicleStatus(facts)` with the precedence table, recomputed on every trigger listed in §3.4.

## 5. Permissions (PRD §2.4, DEC-93)

- `packages/shared/src/permissions/index.ts` holds the permission code catalogue, the 2.2 matrix cell for cell, the DEC-115 lock rules, `defaultRolePermissions()` and the menu table with `menuFor()`, once. Migration `0004_role_permissions_seed.sql` is generated from `defaultRolePermissions()` (440 rows) and an integration test keeps the two equal.
- `effectiveCapabilities(inputs)` in `core/iam/capabilities.ts` (pure), loaded per request by `CapabilityService` through `CapabilityGateway` (`role_permissions`, app_settings `planner_approval_kinds`, `planner_approval_until`, `system_mode`; no row means Setup, REQ-IAM-010; the switch is on while at least one kind is ticked and the end time has not passed): the role's `role_permissions` rows with `allowed`, plus `spk.approve` / `count.approve` while the Planner switch is on for the ticked kinds, minus the codes blocked in Setup mode; the System Admin holds every operational code and never `accounts.manage`. The guard, the record policies, `GET /me` and `allowedActions` all call this one function.
- `@RequireCapability('spk.approve')` with `SessionGuard` on every endpoint (L1); several codes mean any of them; a refusal is 403 "You do not have permission to do this." `AppModule` exports the guard so every feature module uses it. Record policies (L2) are one function per action, e.g. `canApprove(user, object)` covering every approval kind, four-eyes, self-approval marks and the Planner switch (§8.3).
- `core/iam/actions.ts`: a record type declares one `Policies` table (per action: the codes of L1 and the L2 rules, each a function answering null or the sentence that refuses). `allowedActions(policies, actor, record)` builds the list for the response and `assertAllowed(...)` checks the action when it is sent, both through the one `refusalOf`; a refusal is 403 with that sentence. Shared rules: `inState`, `onlyOwner`, `notOwnWork` (BR-03, with `isSelfDecision` for the System Admin mark) and `withinScope` (BR-02: needs the payload, so it passes while listing and is checked when sent). The test helper `findContractBreaks` (`test/integration/harness/allowed-actions-contract.ts`) is the contract every record type runs: every listed action is accepted, every other one answers 403.
- Web: every page behind the sign-in sits in the `app/(app)` route group, whose layout renders `SignedInShell`: it loads `GET /me` on each page load (one refresh on 401), builds the rail from `menuFor(capabilities, systemMode)`, marks the item of the open path, shows the not-allowed page for the path of a hidden item (NAV-9), keeps the rail choice per user in the browser (C-02) and signs out (C-04).
- A generated matrix test turns the §2.2 rows × roles into expected codes and checks the guard of each endpoint.

### 5.2 Users and roles (REQ-IAM-002 to REQ-IAM-004, DEC-116)

- `core/iam/account-service.ts` behind `AccountGateways` (`accounts`, `audit` and the sign-in gateways): list with each account's `allowedActions` (edit, unlock, reset_password, deactivate, activate) from one `Policies` table, create with a temporary password, edit, unlock, reset password, deactivate (ends every session), activate, and Move System Admin role. Every change writes one `audit_logs` row (entity `user`); the move is one transaction: the old holder's role row is deleted, the new holder's row becomes System_Admin.
- Routes `/accounts` need `accounts.manage` at the controller (`@RequireCapability` on the class; the guard reads class and route). 404 and 409 come from `AccountErrorFilter`. NFR-01 asks idempotency for submit, approve, post and issue, so these routes take no Idempotency-Key.
- Rules: the create form never offers System Admin; an edit may send the current System_Admin role, and a change to or from it is refused; an Access Manager cannot change its own role or deactivate itself, and the last active Access Manager stays (DEC-116). The temporary password is returned once and never stored in clear.
- Web: `app/(app)/users` renders `UsersRoles` (table with search and column filters, status pills, tabs as links to the area's pages, the account and move panels, confirmations). A user without the Dashboard item lands on its first menu item, so the Access Manager opens Users and roles.

### 5.3 Roles and permissions (REQ-IAM-005, DEC-115, DEC-117)

- `@bmi/shared` `permissions/groups.ts`: `PERMISSION_GROUPS` (the 2.4 codes by area, each code once), `PERMISSION_MEANINGS` (2.4 text) and `isSwitchableCell` (the Planner S cells). The DEC-117 lock rule (approval codes outside Supervisor, GM, System Admin; account codes outside the Access Manager) sits in `defaultRolePermissions()`; migration `0005_role_permissions_locks.sql` applies it to a database seeded by 0004, and the seed test runs both (`harness/role-permissions.ts`).
- `core/iam/role-permission-service.ts` behind `RolePermissionGateways` (`rolePermissions`, `audit`): `matrix(actor)` returns every cell with `isLocked`, `switchable` and the page action `edit`; `change(actor, changes)` locks the rows (`FOR UPDATE`), refuses the whole save with 403 when any change touches a locked or S cell, skips changes equal to the stored value and writes one `audit_logs` row (entity `role_permissions`, entity_id 0, before and after `{ role: { code: allowed } }`) when anything changed.
- Routes `GET` and `PATCH /role-permissions`, `accounts.manage` on the controller. A change shows on the user's next request, because the capability set is read per request (NAV-9).
- Web: `app/(app)/users/roles` renders `RolesPermissions`: ten role columns, group rows, a toggle per unlocked cell (`aria-pressed`), staged cells marked "changed", a sticky bar with the count, Cancel and Save changes, and the leave guard while anything is staged. The Planner approval card of the artboard is TASK-109.

### 5.4 Planner approval switch (REQ-IAM-008, RL-7, TX-20, DEC-118)

- `@bmi/shared` `schemas/planner-approval.ts`: `APPROVAL_KINDS` with labels (the API's capability function imports them), the response (`on`, `kinds`, `until`, `allowedActions` switch_on, change, switch_off) and the requests (kinds, optional ISO end time, reason; switch off: reason). `time/wib.ts` reads and writes a datetime-local field in WIB.
- `core/iam/planner-approval-service.ts` behind `PlannerApprovalGateways` (`plannerApproval` over app_settings `planner_approval_kinds` and `planner_approval_until` with a transaction advisory lock, `audit`) and the `PlannerApprovalEndScheduler` port: `state`, `set` (switch on or change; an end time must be later than now, 400), `switchOff` (403 when already off) and `endIfDue`. Every change writes one `audit_logs` row (entity `planner_approval`, entity_id 0, before, after, reason); a switch whose end time passed is ended first in every call, with one "end" record and no user.
- `infra/queue/planner-approval-end-queue.ts`: a delayed BullMQ job per end time (job id = the end time), connected on first use, given up after 3 s with an error log so a down Redis never holds the save; `worker.ts` runs `endIfDue` for each job. Capabilities never wait for the job: they read the end time on every request (REQ-IAM-012).
- Routes `GET` and `PUT /planner-approval`, `POST /planner-approval/switch-off`, `iam.planner_approval_switch` on the controller.
- Web: `PlannerApprovalCard` above the matrix on `/users/roles`, its side panel (kinds, end time in WIB, reason) through the shared `kit/SidePanel`. The notice to Supervisors and GMs is TASK-130 (DEC-118).

### 5.5 Vehicle classes and chassis layouts (REQ-PLC-013, REQ-PLC-017, REQ-PLC-019, DEC-120)

- Migration `0006_vehicle_classes_layouts.sql`: `chassis_layouts`, `vehicle_classes`, `part_positions` as in §9.3 (identity ids, ON DELETE RESTRICT).
- `core/fleet/vehicle-class-service.ts` behind `VehicleClassGateways` (`vehicleClasses`, `audit`): `list` (each class with its default layout version), `create` (a typed code unique without regard to case, 409; layout v1 with the class code; positions from `generatePositions`; one audit record) and `newLayoutVersion` (class row locked; the next version of the layout code with its positions becomes the class default; older versions and their positions stay for the vehicles that use them; one audit record). Routes `GET`/`POST /vehicle-classes`, `POST /vehicle-classes/:id/layouts` under `masterdata.manage`; 404 and 409 from `VehicleClassErrorFilter`.
- Web: `/settings/chassis-layouts` renders `ChassisLayouts`: the class table, the layout panel (new class: code, name, unit kind; existing: name with its version note), front drawing, axle rows (role, tyres per side, spacing after the first, remove), Add axle, spare positions, the live preview from `@bmi/chassis-map` (its style sheet loads in the root layout; the package is transpiled by Next), Discard with a confirmation (C-16) and Save. The Vehicles column (TASK-119, DEC-123) counts the vehicles that are not soft-deleted on each layout version (`layout.vehicleCount`).

### 5.6 Document types (REQ-DOC-001, REQ-DOC-002, DEC-20, DEC-121)

- Migration `0007_document_types.sql`: `document_types` (without `preset_id`, which comes with the SPK presets in TASK-208) and `document_type_classes`, and the four launch types STNK_Annual, STNK_5Year, KIR and Insurance (30 warning days, receipt required, no class). `vehicle_documents` and `document_corrections` come with the document first entry in TASK-601 (DEC-122).
- `core/fleet/document-type-service.ts` behind `DocumentTypeGateways`: `list` (active types, the classes, page actions create, edit, deactivate), `create` (C-31; a typed code unique without regard to case, 409), `update` (C-17; fields and required classes in one transaction; unknown class 400), `deactivate` (C-32; the type leaves the list, documents already entered keep it); one audit record each. Routes under `masterdata.manage`; `DocumentTypeErrorFilter` for 400, 404 and 409.
- Web: `/settings/document-types` renders `DocumentTypes` (list, record panel with code fixed once saved, validity and warning days, receipt, class checklist, New marked New, Discard changes and Deactivate with confirmations, Saved). The non-compliance count (TASK-119, DEC-123): each class carries `vehicleCount` (vehicles that are not Inactive); ticking a class the saved type does not require shows "Saving makes N vehicles of … non-compliant until each has a …" before Save.

### 5.7 Vehicles (REQ-VEH-001 to REQ-VEH-004, REQ-PLC-018, DEC-17, DEC-122, DEC-123)

- Migration `0008_vehicles.sql`: `vehicles` as in §9.3 (SD, OL), `customer_id` without its reference until TASK-701; TX-18 partial unique indexes on the plate and the VIN among rows that are not soft-deleted; class and layout references ON DELETE RESTRICT.
- `core/fleet/vehicle-service.ts` behind `VehicleGateways` (`vehicles`, `vehicleClasses`, `audit`) and the `VehicleActivityGateway` port (`VEHICLE_ACTIVITY`): mounted tyres and open SPK numbers per vehicle. The adapter `DrizzleVehicleActivity` reads the open SPKs of each vehicle from `spks` (TASK-120, DEC-124); mounted tyres stay 0 until TASK-501 adds them. The vehicles integration test sets both with a fake; `vehicle-open-spk.test.ts` uses the real adapter. One policy table (`edit`, `change_class`, `deactivate`) answers both the check and `allowedActions`: nothing on an Inactive vehicle; `change_class` refused with the `classLock` sentence while a tyre is mounted or an SPK is open (DEC-17); `deactivate` refused while an SPK is open (REQ-VEH-004).
- `create` (vehicle.manage): the class decides the layout version (its default) and the counts; a Towed class takes no odometer (400 when one is given, stored 0, REQ-PLC-018); the typed odometer sets `current_odometer` (its log entry comes with TASK-605); plate and VIN unique without regard to case (409); empty optional texts are stored as null. `update` needs a reason (written to the audit record) and the version it was read at (`updateWithVersion`, 409 when stale); a new class takes its default layout. `deactivate` sets Inactive with the reason and the time; the record stays readable. Routes `GET /vehicles`, `GET /vehicles/:id` (vehicle.view or vehicle.manage; the form classes and the page action `create` only for vehicle.manage), `POST /vehicles`, `PATCH /vehicles/:id`, `POST /vehicles/:id/deactivate` (vehicle.manage); `VehicleErrorFilter` for 400, 404 and 409.
- Web: `/vehicles` (`VehicleList`: status tabs All, Active, Repair, OFF, Blocked, Inactive; plate, class, odometer with a dash for a Towed unit, status), `/vehicles/new` and `/vehicles/:id/edit` (`VehicleForm`: plate, class, odometer for a Powered unit only and read only after AddVehicle (DEC-123), axles and tyres read only from the layout, VIN, engine number, brand, model, year, fuel type, the layout preview, the class lock note, the reason, Cancel with C-16, Deactivate vehicle with its reason dialog), `/vehicles/:id` (`VehicleDetail`: status pill beside the plate through `PageHead status`, Overview and Chassis and parts with the read-only map, every position Missing until the baseline of TASK-511). DEC-122 hides, not disables, what later tasks build: the Documents, SPK history and Inspections tabs, Parts baseline, Create SPK, Record reading, Odometer history and Change driver, the Customer field and column, the Driver and alert count columns, the first documents and "Save and add parts".

### 5.8 SPK tables and numbering (NFR-15, DEC-104, DEC-111, DEC-124)

- Migration `0009_spks.sql`: `assignment_modules` (empty; each module registers itself in its own task), `spk_number_seq`, `spks` (SD, OL; partial unique number and DEC-80 source indexes that skip deleted rows), `spk_assignments`, `spk_approvals` (AO trigger), `spk_parts`, `spk_attachments`, and the setting `numbering_formats` seeded with `NUMBERING_CONFIG`. DEC-124: a column that refers to a table a later task builds is a plain column; the owning task adds its reference (listed in DEC-124 and on those tasks).
- `ports/numbering.ts` (`DocumentNumberGateway.next(kind, createdAt)`, `NumberingConfigError`) and `ports/spks.ts` (`SpkGateway`: `insert`, `findById`, `openNumbersByVehicle`), implemented in `infra/db/spk-gateways.ts`: a number reads the stored formats, checks them with `NumberingConfigSchema` (a missing or broken value is refused), takes `nextval` of the code's own sequence inside the caller's transaction (never given back, also after a rollback or a cancel) and formats it with the WIB date. `OPEN_SPK_STATUSES` in `@bmi/shared` is the REQ-SCH-001 list.
- The drift check compares `numeric(p, s)` without the space Drizzle writes.

### 5.9 In-app notifications (REQ-NTF-001, REQ-NTF-005, C-03, DEC-118, DEC-125)

- Migration `0010_notifications.sql`: `notifications` with `dedupe_key` (unique per user) and `notification_deliveries`; `device_id` stays a plain column until `push_devices` comes with mobile push (the DEC-124 rule).
- `ports/notifications.ts` and `infra/db/notification-gateways.ts`: `send(userIds, notice)` is the outbox of 8.3. It writes the notices in the caller's transaction (`ON CONFLICT (user_id, dedupe_key) DO NOTHING`) and an InApp delivery row, Sent, for each one written. Recipients the matrix names by role come from `activeUsersWithRoles`, active accounts only. Every later task adds its events by calling `send` in its own transaction with a key naming the event.
- `core/notifications/notification-service.ts` and `/notifications` for any signed-in user, own notices only:
  - list: the newest 50, with unread counts per tab;
  - unread count;
  - read one: 404 when it is not the user's;
  - read all.
- DEC-118: `PlannerApprovalService` sends "switched on", "changed", "switched off" and "ended" to active Supervisors and GMs, kind Approval, no link, in the transaction of its audit record. The end is keyed by the end time it passed, so a rerun of the end job adds nothing.
- Web:
  - `SignedInShell` takes `notices`. It reads the badge on page load and every `NOTIFICATION_POLL_MS` (60 s), and opens `NotificationCenter` from the bell of `PageHead`.
  - The panel has tabs All, Approvals, Steps, Alerts and Schedule with unread counts, Mark all read, Close and Escape (C-14). A notice marks itself read, then opens its link or stays (DEC-125). Times are shown in WIB.

### 5.10 Create SPK (REQ-SPK-001, REQ-SPK-002, REQ-SPK-013, REQ-SPK-015, T1, T2, T5, DEC-126)

- `core/spk/spk-service.ts` behind `SpkGateways` (`spks`, `numbers`, `audit`, `notifications`, `plannerApproval`).
- One policy table (`edit`, `submit`) answers both the check and `allowedActions`: spk.create, Draft or Rejected, the creator only.
- `create` (T1):
  - refuses an unknown or Inactive vehicle (400, REQ-SPK-013); Setup mode already removes spk.* (REQ-IAM-010);
  - takes the number from `spk_number_seq` with the stored format;
  - the source is Manual_Planner for a Planner, otherwise Manual_Admin (REQ-SPK-002).
- `update` (C-15) saves at the version on screen (409 when stale).
- `submit` (T2, T5):
  - refused with "Add at least one step before submitting." while the SPK has no step (DEC-126; TASK-207 adds the section checks of REQ-SPK-004);
  - sets Pending_Approval and writes one `spk_approvals` row (Creation, Submit);
  - notifies Supervisors, GM and System Admin, plus Planners while the switch covers spk_creation (REQ-NTF-005), keyed per submission.
- One audit record per create, update and submit.
- Routes: `GET /spks/options` (vehicles that are not Inactive), `POST /spks`, `GET /spks/:id` (spk.view or spk.create), `PATCH /spks/:id`, `POST /spks/:id/submit`.
- Vehicles: a vehicle's `allowedActions` gains `create_spk` (spk.create, not Inactive), and VehicleOverview shows Create SPK (C-11).
- Web:
  - `/spk`: the page header with Create SPK; SPKList comes with TASK-125.
  - `/spk/new?vehicle=`: CreateSPK with the common fields (title, vehicle, category, urgency with the order of REQ-SPK-015, Vehicle goes to the workshop, description), Cancel (C-12), Save draft (the page follows the new draft to `/spk/:id/edit`), and Submit for approval (saves first).
  - An SPK no longer Draft or Rejected shows read only with its status and urgency pills.
  - The Steps section, palette, Checks and presets stay hidden until TASK-207 and TASK-208, and PartPicker comes with TASK-306.

### 5.11 SPK list and detail (REQ-SPK-010, REQ-SPK-011, REQ-SPK-015, DEC-127)

- `core/spk/spk-list-service.ts` behind the same `SpkGateways`; the port takes plain filters (`SpkListFilter`: statuses, My steps, search, type, vehicle), and the Drizzle query lives in `infra/db/spk-gateways.ts`.
- Tabs: Active is Active, In_Progress, Pending_Verification and Pending_Amendment; Draft, Pending approval, Rejected, Completed and Cancelled are one status each; All is every status.
- My steps: an SPK with an Open or In_Progress step that is assigned to the user, or unassigned with the user's role among its executor roles (matching data in `executor_roles`, not a permission).
- Every tab count uses the same search, type and vehicle. Search is "contains, any case" over the SPK number, the title and the plate.
- Order: Urgent, High, Normal, Low, then newest first. Pages of 10, 20, 50 or 100 (20 by default); `totalPages` is at least 1.
- Each row: the SPK with its `allowedActions` from the Create SPK policy table, its current step and who it waits on. The current step (DEC-147) is the first step that is Open or In_Progress, else the first not Verified or Skipped; one function `currentStepOf` in `@bmi/shared` serves SPKList and the SPKDetail tracker:

  | Status | Waiting on |
  | --- | --- |
  | Draft, Rejected, Pending_Amendment | the creator (role and name) |
  | Pending_Approval | "Approvers" |
  | Active, In_Progress | the assignee of the current step, else its executor roles |
  | Pending_Verification | the verifier role of the current step |
  | Completed, Cancelled | none |

- The page action is `create` with spk.create; the response also carries the vehicles that have an SPK (the vehicle filter).
- Detail: the header, the vehicle with class, unit kind and odometer, the creator, the steps (status, executor roles, assignee, opened, submitted and verified times), the `spk_approvals` rows and the costs with their total, as decimal strings.
- Routes: `GET /spks` (spk.view, `SpkListQuerySchema`) and `GET /spks/:id/detail` (spk.view, 404 when unknown), both in `SpksController`.
- Web:
  - `/spk`: SPKList with the search in the header, Create SPK when the page allows it, the tabs with counts, type and vehicle filters, a plain table (server-side pages cannot use the client-side `DataTable`), and the pager.
  - The vehicle filter is a select of the vehicles that have an SPK, where the SPKList artboard shows a text input (owner, 2026-11-16).
  - Open goes to Create SPK when the row allows `edit`; every other row offers View.
  - `/spk/:id`: SPKDetail read only, with the Steps tab (`StepTracker`, `StepCard`, the context card with odometer and cost so far, `ApprovalBlock`) and the History tab (the `spk_approvals` rows, newest first).
  - What later tasks build stays hidden (DEC-127).

### 5.12 Approvals (REQ-SPK-005 to REQ-SPK-007, REQ-APR-001 to REQ-APR-007, BR-03, BR-04, DEC-128)

- `core/approvals/can-approve.ts`: one policy table (`APPROVAL_POLICIES`) for every approval kind (§8.3). An `ApprovalItem` carries:
  - the kind;
  - the owner (the creator, or the counter, BR-03);
  - whether it still waits;
  - the kinds the Planner switch covers now.

  Its rules:
  - the kind's capability (`spk.approve` for the SPK kinds, `count.approve` for the counts);
  - a Planner decides only the ticked kinds while the switch is on;
  - the item must still wait;
  - `notOwnWork`, with the System Admin as the one exception, marked Self-approved.

  The inbox lists the items the user may decide now (`inInbox`). The other kinds reuse the table when their tasks come.
- `core/approvals/approval-service.ts` behind `ApprovalGateways` (the SPK gateways plus `approvals` and `idempotency`). The Planner switch is read inside the transaction of each request.
  - Approve (T3, TX-02):
    - lock the SPK;
    - set Active at the version on screen;
    - `openFirstStep`: step 1 Open with `opened_at`, the rest Locked;
    - write the Approve row (`self_approved`) and `audit_logs.self_decision`;
    - notify the users of step 1's executor roles.
  - Reject (T4):
    - a reason is required ("Give a reason to reject.");
    - set Rejected;
    - write the Reject row with the reason;
    - notify the creator.
  - Both run under `runIdempotent` with the `Idempotency-Key` (NFR-01, TX-22).
- Inbox order: Urgent, High, Normal, Low, then the longest waiting. The waiting time runs from the last Submit row.
- History lists the Approve and Reject rows of every Approver, newest first. "Decided by" shows the role the decision was taken in.
- Routes:

  | Route | Needs |
  | --- | --- |
  | `GET /approvals/count` | spk.approve or count.approve |
  | `GET /approvals/history` | spk.approve or count.approve |
  | `GET /approvals/spk` | spk.approve |
  | `GET /approvals/spk/:id` | spk.approve |
  | `POST /approvals/spk/:id/approve` | spk.approve and an Idempotency-Key |
  | `POST /approvals/spk/:id/reject` | spk.approve and an Idempotency-Key |

  An unknown SPK is 404; a stale version is 409.
- SPKList: a Rejected SPK waited on "Rejected: <reason>" until SPKRejected came in TASK-123 (5.13). It now waits on its creator again.
- Web:
  - `/approvals` (Surat Perintah Kerja tab):
    - the chips All and Creation, and the search;
    - the DEC-128 columns, with the urgency pill and Yours;
    - a preview panel of the selected row; Open review on each row and in the preview.
  - `/approvals/history`:
    - the chips All, Approved and Rejected;
    - the PRD columns;
    - a preview with the stamp, the reason and Open SPK.
  - `/approvals/spk/:id` (ApprovalReview):
    - the SPK, its title, description and steps;
    - the decision card: Reject is enabled once the reason has text (C-25); Approve commits at once (C-24);
    - the stamp plays a short scale-in, none under reduced motion (DEC-83);
    - a retry of the same decision keeps its key.
  - The Approvals menu item shows the waiting count, read when a page loads and every 60 seconds (as DEC-125).
  - Hidden until their tasks: the Warehouse tab, the Amendment and Completion chips, the report reference and part age, and Needs my action.
- E2E: until TASK-207, the e2e database command seeds three SPKs waiting for approval, with their steps (DEC-126). The web still never touches the database (DEC-66).

### 5.13 Rejected SPK and the creator's cancel (REQ-SPK-007, T5, T6, DQ-06, DEC-101, DEC-129)

- **T5:** built in TASK-121. `SPK_POLICIES.edit` and `submit` allow a creator's Draft or Rejected SPK. Submit writes a new Submit row and notifies the Approvers again.
- **T6:** `SPK_POLICIES.cancel` needs spk.create, a Draft or Rejected SPK, and its creator.
  - The rejector holds no spk.create, so a rejection cannot be reverted (DQ-06).
  - `SpkService.cancel` runs under the Idempotency-Key (`SpkGateways.idempotency`):
    - lock the SPK and assert `cancel`;
    - `spks.cancel` sets Cancelled, `cancel_reason` and `cancelled_by` at the version on screen;
    - write one audit record `cancel` with the reason (its time is the cancel time; §9.6 has no `cancelled_at`);
    - notify nobody.
  - Route: `POST /spks/:id/cancel`, which needs spk.create and an Idempotency-Key. A missing reason is 400; a refusal is 403; a stale version is 409.
  - Cancelling a system-made Draft as a Planner or the System Admin (TX-24) comes with the Report Breakdown tasks.
- **Web:**
  - **`SpkDetail`** renders **`SpkRejected`** while the SPK is Rejected. It shows:
    - the crumb, the title and the Rejected pill, and the subline;
    - the latest Reject row as a `.note.bad` ("Rejected by <role> <name> · <time WIB>" and the reason);
    - the SPK card and the Steps card, with each step's real status;
    - for the creator only, Edit and resubmit (`/spk/:id/edit`) and Cancel SPK.

    SPK document stays hidden.
  - **`CancelSpkDialog`:** a required reason; Keep SPK, Escape and the scrim close it (C-14); a retry keeps its key. On success the page goes to `/spk?tab=cancelled`.
  - **`CreateSpk`:** shows the rejection note above the form for a Rejected SPK, and Cancel SPK when the SPK allows `cancel`. Cancel still leaves without saving (C-12).
  - **SPKList:** reads `?tab=`, and a Rejected row opens `/spk/:id`.
- **E2E seed:** two SPKs ("Resubmit me", "Cancel me") already rejected by the e2e Supervisor, numbered from `spk_number_seq`.

### 5.14 Local trial (DEC-113, DEC-130, ADR-0003)

- **`apps/api/src/infra/db/trial/`** (ADR-0003 first named `apps/api/seeds/local/`, outside the API build):
  - **`trial-target.ts`:** the trial URL. `TRIAL_DATABASE_URL` overrides the default; only `bmi_trial` on `localhost` or `127.0.0.1` is accepted.
  - **`trial-seed.ts`:** `seedTrial(db, {now, password})`, typed by hand (ADR-0001), in one transaction. It refuses a database that already holds `@trial.test` accounts. It writes:
    - one account per role;
    - Live mode;
    - two layouts and two classes (Powered, Towed) and four vehicles;
    - the modules Stock, Part_Purchase and Mechanic_Action (`ON CONFLICT DO NOTHING`);
    - one SPK per status, numbered from `spk_number_seq`, with steps and approval rows that agree.

    Times are written as UTC text (NFR-14). Without stored numbering formats it uses `NUMBERING_CONFIG`.
  - **`trial-cli.ts`:** creates `bmi_trial` when it is missing (`--reset` drops it first), migrates, and seeds once. It writes `.data/trial-accounts.md` and prints emails only.
- **`scripts/trial.mjs`:** builds the shared package and the API, runs the CLI, then starts the API on `bmi_trial` and `next dev` with `[api]`/`[web]` prefixes; Ctrl+C stops both. `pnpm trial` and `pnpm trial:reset` (database only).
- **CI:** "Local trial seed follows the migrations" runs the CLI with `--reset` after the tests.
- **`.claude/launch.json`:** `api-trial` runs the API on `bmi_trial` for the preview tools.
- **Later tasks:** each adds its dummy data to `seedTrial`.

### 5.15 Audit log, export and Access history (REQ-IAM-007, NFR-02, DEC-74, DEC-131)

- **Writer:** every service already writes through `AuditGateway.write` in its own transaction. `core/audit/audit-format.ts` `AREA_OF` maps each written entity to an area:

  | Entity | Area |
  | --- | --- |
  | spk | SPK |
  | user, role_permissions, planner_approval | Access |
  | vehicle, vehicle_class | Vehicles |
  | document_type | Settings |

  A unit test reads every `entity: '…'` that `src/` writes and fails while one has no area; a later task adds its entity there and its area to `AUDIT_AREAS` (`@bmi/shared`).
- **Shared (`schemas/audit.ts`):**
  - `AuditLogQuerySchema`: `userId`, `area`, `from`, `to` (WIB days, From ≤ To), `page`, and `pageSize` of 10, 20, 50 or 100.
  - `AuditLogExportQuerySchema`: the same filters and `format` (csv or xlsx).
  - `AccessHistoryQuerySchema`: the page only.
  - `selfLabel`: Self-approved, or Self-verified for a verify action.
- **Port (`ports/audit-log.ts`):**
  - `AuditLogGateway`: `page`, `count`, `one`, `users`, `userNames`;
  - `ExportLogGateway.write` into `export_logs`;
  - `SpreadsheetWriter.xlsx`, implemented by `infra/files/exceljs-spreadsheet-writer.ts` (the one library DEC-131 allows), so the core never imports it.
- **Gateway (`infra/db/audit-log-gateways.ts`):** newest first (`at`, then `id`). The record name comes from left joins on the entity: SPK number, plate, account name, class code or document type code.
- **Service (`core/audit/audit-log-service.ts`):**
  - **Range:** without dates, the last 7 WIB days up to today. The dates become UTC instants with an exclusive end.
  - **Summary:** the status when it changes; otherwise the changed top-level fields, at most 3, cut at 120 characters.
  - **Export:** refused above 10,000 rows ("Narrow the filters to export at most 10,000 rows."). CSV is RFC 4180 with CRLF and a UTF-8 BOM. A cell that starts with `=`, `+`, `-`, `@`, a tab or a carriage return is prefixed with `'`. xlsx cells are text. Each export writes `export_logs` (`audit_log`, the format, the effective filters) in the same transaction.
  - **Access history:** the Access-area rows, all time, in words (`accessChange`).
- **Routes:**

  | Route | Needs | Answers |
  | --- | --- | --- |
  | `GET /audit-logs` | `audit.view` | a page of rows |
  | `GET /audit-logs/export` | `audit.view` | a file, `audit-log-<WIB day>.<format>` |
  | `GET /audit-logs/:id` | `audit.view` | one row with its full JSON |
  | `GET /access-history` | `accounts.manage` | a page of access changes |

  A file route carries `@ApiFileContract` (its media types in the OpenAPI document; the interceptor passes the bytes through).
- **Migration 0011:** `export_logs` as §9.12, append-only by trigger.
- **Web:**
  - **`/audit-log` (`AuditLog`):**
    - the filters: User, Area, From and To; `?area=` opens it on one area;
    - the table: Time (WIB), User, Role, Area, Record, Before, After, Self;
    - the pager (`kit/Pager`);
    - the Record button opens the "Audit record" panel: the full JSON and the reason;
    - Export opens the C-26 dialog (xlsx or csv, then a download).
  - **`/users/history` (`AccessHistory`):** When, Who, What, the pager, and "Full trail in Audit log" (`/audit-log?area=Access`).
- **E2E seed:** "Self approval check", an SPK submitted by the System Admin, waits for creation approval (FLW-SA-06).

### 5.16 Setup mode and Go live, both ways (REQ-IAM-010, AC-IAM-006, DEC-56, DEC-132)

- **Shared (`schemas/system-mode.ts`):**
  - `SETUP_SIGN_IN_ROLES` (System_Admin, Access_Manager);
  - `GO_LIVE_PHRASE` and `BACK_TO_SETUP_PHRASE`;
  - `SystemModeSwitchRequestSchema` (`reason`, `confirmation`);
  - `SystemModeResponseSchema` (`mode`, `wentLiveAt`, `checklist`, `allowedActions`);
  - `SYSTEM_MODE_MESSAGES`.
- **Menu:** the Setup and go live item shows in both modes (`setupModeOnly` is no longer set on it).
- **Auth gate (`AuthService`):** `signIn`, `authenticate` and `refresh` refuse `setupMode` (403, "The system is being set up.") while the mode is Setup and the account's role is not in `SETUP_SIGN_IN_ROLES`.
  - The check runs before the session-open check, so a session that Back to Setup revoked answers "being set up" while in Setup, and "session ended" once Live again.
- **Service (`core/iam/system-mode-service.ts`), `setup.golive` only:**
  - `status`: the mode, the latest Go live, and the checklist counts (active accounts; active vehicle classes plus document types; vehicles).
  - `goLive` and `backToSetup`:
    - the trimmed reason is required, and the phrase must match exactly;
    - the current mode must be the other one ("The system is already Live." / "already in Setup mode");
    - each runs under an Idempotency-Key in one transaction, and writes `system_mode` (and `went_live_at` on Go live);
    - Back to Setup revokes every open session of the other roles;
    - each writes one audit record (entity `system_mode`, action `go_live` or `back_to_setup`, before and after mode, the reason; area Settings).
- **Gateway (`infra/db/system-mode-gateways.ts`):**
  - `app_settings` upserts;
  - the counts;
  - `revokeSessionsExceptRoles`: an `UPDATE auth_sessions` of the users not in `user_roles` for those roles.
- **Routes:** `GET /system-mode`, `POST /system-mode/go-live` and `POST /system-mode/back-to-setup`. Refusals answer 400 (`SystemModeErrorFilter`).
- **Web:**
  - **`/setup` (`SetupGoLive`):**
    - in Setup: the crumb "Setup mode", the checklist (`ol.steps`, ticked when the count is above 0), the lock note and Go live;
    - in Live: the crumb "Live since …", the note and Back to Setup;
    - the dialogs GoLiveConfirm and BackToSetupConfirm ask for the reason and the typed phrase, with one Idempotency-Key per dialog;
    - after a switch the page loads again, so `/me` and the menu follow.
  - **Landing:** in Setup the holder of `setup.golive` lands on `/setup` (WebLogin row).
- **Tests run Live unless they test Setup:** `auth.test.ts` now sets Live, as the other suites do.
- **DEC-133 (PRD v2.45):**
  - **Setup mode removes no capability:** `blockedInSetupMode` is gone, and `effectiveCapabilities` ignores the mode.
  - **`Actor` carries `systemMode`:** `actorOf` copies it from the signed-in snapshot.
  - **`notOwnWork`:** refuses one's own work while Live, whatever the role (the System Admin included), and allows it in Setup. `isSelfDecision` still marks the stamp and the audit record.
  - **Approvals:** the inbox (REQ-APR-006) and `allowedActions` use the same policy, so one's own SPK is hidden and refused while Live, and shown as Yours and decidable in Setup.

### 5.17 Vendor master (REQ-INV-014, DEC-134)

- **Migration 0012:** `vendors` as §9.7 with the §9.0 columns (SD `deleted_at`). The code is unique; the service checks it without regard to case.
- **Shared (`schemas/vendors.ts`):**
  - `VENDOR_KINDS`;
  - `VendorSchema` (with `isActive`);
  - `VendorRequestSchema`: a code of 1 to 20 letters, digits and underscores; a name; the kind; phone and address, which may be null;
  - `VendorUpdateRequestSchema`: without the code;
  - the list, the options query and the options response.
- **API:**
  - `ports/vendors.ts`, `core/inventory/vendor-service.ts` and `infra/db/vendor-gateways.ts`;
  - every save writes one audit record (entity `vendor`, area Settings); the Audit log names the record by its code.
- **Routes:**

  | Route | Needs |
  | --- | --- |
  | `GET /vendors`, `POST /vendors`, `PATCH /vendors/:id`, `POST /vendors/:id/deactivate`, `POST /vendors/:id/activate` | `masterdata.manage` |
  | `GET /vendors/options?kind=` (active vendors by name) | any of `masterdata.manage`, `inventory.manage`, `tyre.manage`, `purchase.line`, `mechanic.execute` |

- **Web `/settings/vendors` (`Vendors`), on the DocumentTypes pattern:**
  - the table: Vendor (with an Inactive pill), Kind, Phone;
  - the panel: Code (fixed once saved), Vendor, Kind, Phone, Address;
  - Deactivate (with C-32) or Activate, Discard changes (C-16) and Save (C-17).
- **Trial seed:** three dummy vendors (Supplier, Workshop, Retread).

### 5.18 Storage port and adapters (REQ-FUP-004, REQ-FUP-008, NFR-13, D-03, DEC-135)

- **Shared:** `STORAGE_LINK_SECONDS` (900) and `storageKey` (`{env}/{yyyy}/{mm}/{entity}/{id}.{ext}` by the UTC month; parts are letters, digits, `_` and `-`).
- **Port (`ports/storage.ts`):**
  - `StoragePort`: `signUpload` (an exact content type and size), `signDownload`, `head`, `read`, `write` (refuses an existing key), `remove` (DEC-136: incoming objects and never-attached files only, a missing key is not an error) and `totalBytes`; a Ready or attached file is never removed (BR-10);
  - `SignedLinkServer` for an adapter that serves its own links;
  - the errors `StorageOverwriteError` (409), `StorageLinkError` (403), `StorageMismatchError` (400) and `StorageMissingError` (404).
- **`FsStorageAdapter`:**
  - files under `STORAGE_FS_ROOT` (`.data/storage`), written with `wx`;
  - an HMAC token (key, operation, expiry, type, size) with `STORAGE_SIGNING_SECRET` on the injected clock;
  - links are `{STORAGE_PUBLIC_URL}/storage/fs/{token}`.
- **`S3StorageAdapter` (AWS SDK v3):**
  - path-style, region auto;
  - uploads presigned with the content type, length and `If-None-Match: *` signed;
  - writes are conditional (412 is an overwrite);
  - `totalBytes` pages `ListObjectsV2`.
- **Routes:** `FsStorageController` (`PUT`/`GET /storage/fs/:token`) is registered only when `STORAGE_DRIVER=fs`, injects `STORAGE_LINKS` (`useExisting: STORAGE`) and reads the raw body up to 25 MB.
- **Composition:** `STORAGE_DRIVER` (`fs` or `s3`) picks the adapter; s3 needs `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY`.
- **Contract suite (`test/integration/storage/storage-contract.test.ts`):**
  - one `describe.each` for fs always, and for s3 when `R2_ENDPOINT` is set;
  - CI runs LocalStack (`localstack/localstack:4.0.3`, S3 only, signature validation on) and sets the `R2_*` names;
  - without them the s3 run is reported skipped.

### 5.19 Upload pipeline, server (REQ-FUP-001, 002, 003, 005, 009, 010, 013, NFR-06, DEC-31, DEC-136)

- **Shared (`files/index.ts`, `schemas/files.ts`):**
  - `UPLOAD_PROFILES` (the 8.1 table), `sniffFileType` (JPEG, PNG, PDF and HEIC/HEIF by their first bytes; video and everything else is `unknown`), `checkUpload` and `checkStepFileLimits` (10 photos, 5 documents), with `FILE_MESSAGES`;
  - `UploadLinkRequestSchema`, `UploadLinkResponseSchema` and `StoredFileResponseSchema`.
- **Port (`ports/files.ts`):** `FileGateway` (insert, find, set Ready, set Rejected, list expirable, set Expired), `MediaProcessor` and `FileJobs`.
- **Core (`core/files/`):**
  - `FileService`: `requestUpload` (needs `files.upload`, checks the declared type and size, creates a Pending row and signs an upload to `incoming/{storage_key}`), `markUploaded` (enqueues one job per file) and `get` (only the uploader until the attach tasks; signed links only when Ready). Both POSTs take an Idempotency-Key;
  - `FileProcessor`: reads the incoming object, sniffs it, runs `checkUpload`, compresses images or counts PDF pages, writes the output and the `-thumb.jpg` thumbnail, sets Ready with sha256, size, width, height or pages, then removes the incoming object. An earlier output found on a rerun is kept. An error is thrown for a retry; on the last attempt the file is Rejected with one sentence;
  - `FileCleanup`: Pending or Rejected rows never attached and older than 24 hours lose their objects and become Expired; a rerun finds nothing.
- **Infra:**
  - `SharpPdfjsMediaProcessor` (`infra/files/media-processor.ts`): sharp (EXIF rotation, resize without upscaling, flatten on white, the quality ladder, no metadata written, `captured_at` from EXIF), `heic-decode` for HEIC, `pdfjs-dist` legacy build with `@napi-rs/canvas` for the first page. Image and PDF are one class because they serve one port;
  - `DrizzleFileGateway` (`infra/db/file-gateways.ts`);
  - `FileProcessingQueue` (job id `file-{id}`, 4 attempts, exponential backoff from 5 s) and `FileCleanupQueue` (an hourly job scheduler), both registered in `worker.ts`.
- **Routes (`FilesController`, all `files.upload`):** `POST /files/upload-links`, `POST /files/:id/uploaded`, `GET /files/:id`; `FileErrorFilter` maps 400 and 404.
- **Settings:** `STORAGE_ENV` is the first part of every storage key (default `local`).
- **Tests:** `test/integration/files/upload-pipeline.test.ts` runs the worker job in the test (the queue is replaced by a recorder), with photos and PDFs generated in the test and one HEIC fixture (`test/fixtures/photo.heic`, an HEVC still made with ffmpeg and wrapped in HEIF).

### 5.20 Daily storage usage alert (NFR-13, NFR-12, NFR-14, DEC-137)

- **Port (`ports/storage-usage.ts`):** `StorageUsageGateway.settings()` (`storage_budget_gb`, `storage_alert_pct` of app_settings, null when missing) and `highestStepSent(budgetGb)` (from the `storage-usage:{budget}:{step}` dedupe keys of notifications).
- **Core (`core/files/storage-usage.ts`):**
  - `usageStep(pct, alertPct)`: null below the alert percentage, otherwise the 5% step reached (80, 85, … beyond 100);
  - `usageNotice`: "File storage is NN% full" and "X GB of the Y GB budget is used." (one decimal);
  - `StorageUsageCheck.run()`: reads `StoragePort.totalBytes`, applies the defaults 50 GB and 80%, and in one transaction notifies the active System Admins (kind Alert, no link) only when the step is above the highest step sent for this budget. It returns `{ usedBytes, budgetGb, pct, step, notified }`.
- **Infra:** `DrizzleStorageUsageGateway` (`infra/db/storage-usage-gateways.ts`) and `StorageUsageQueue` (a BullMQ job scheduler, cron `30 0 * * *` in `Asia/Jakarta`), started in `worker.ts`, which logs every run.
- **Tests:** `test/integration/files/storage-usage.test.ts` (a storage whose total the test sets, a 1 GB budget) and the unit spec `core/files/storage-usage.spec.ts`.

### 5.21 Monthly audit archive (NFR-17, DEC-57, DEC-131, DEC-138)

- **Migration 0013:** `audit_log_append_only()` replaces the shared append-only function on `audit_logs` only. A DELETE passes when the transaction set `bmi.audit_archive = on` and the row is older than one year by the database clock; every UPDATE and every other DELETE raises the BR-10 error.
- **Port (`ports/audit-archive.ts`):** `monthsBefore(cutoff)` (the WIB months with rows before the cutoff), `rowsOf(from, to)` (every column) and `deleteRange(from, to)` (`SET LOCAL`, then DELETE, returning the count), plus `AuditGateway`.
- **Core (`core/audit/audit-archive.ts`):**
  - `archiveCutoff(wibToday)`: the WIB start of the run month minus 12 months; `wibMonthRange(month)`;
  - `AuditArchiveJob.run()`: per month, the CSV of every column (`toCsv`), its SHA-256, the write at `{env}/{yyyy}/{mm}/audit-archive/audit-{yyyy}-{mm}.csv` (an existing file is kept only when it matches), the read-back check, then one transaction that deletes the month (the count must equal the rows written) and writes the `audit_archive` record (`after`: file, month, records, sha256; by the system). A failing month is reported and the others still run;
  - `AREA_OF.audit_archive = Access`.
- **Shared:** `storageKey` takes `csv`; the fs adapter serves it as `text/csv`.
- **Infra:** `DrizzleAuditArchiveGateway` (`infra/db/audit-archive-gateways.ts`) and `AuditArchiveQueue` (cron `30 0 1 * *` in `Asia/Jakarta`), started in `worker.ts`, which logs each month's file, count and SHA-256, or its error.
- **Tests:** `test/integration/audit/audit-archive.test.ts` (rows in 2025 with the clock at 2026-11-01, because the trigger checks the real age) and `core/audit/audit-archive.spec.ts`.

### 5.22 Web upload: FileDrop, upload queue, PhotoViewer (REQ-FUP-006, 007, 012, 014, 016, DEC-139)

- **API follow-ups of TASK-114:** `UploadLinkRequest` takes `capturedAt` and `originalBytes` (the size before the browser compressed it, §9.12); `StoredFile` returns `uploadedBy { name, role }` and `uploadedAt`. The worker keeps the EXIF time when there is one, otherwise the time the browser sent.
- **`lib/uploads/prepare.ts`:** the device check of 8.1 step 2 (`sniffFileType`, `checkUpload`, the PDF page count) and step 3. JPEG is compressed down the profile quality ladder; HEIC and PNG go unchanged (the server converts HEIC and flattens transparency on white). The browser parts (`lib/uploads/browser.ts`) are `browser-image-compression` on the page, without its web worker (that worker loads the library from a CDN), `exifr` for the capture time and pdf.js (`lib/uploads/pdf.ts`, worker served by the app).
- **`lib/uploads/upload-queue.ts` (`UploadQueue`, framework free):** the items with the three user states, link, PUT and uploaded signal each done once with their Idempotency-Keys, 3 retries after 1, 2 and 4 s, a retry when the browser comes online, polling until Ready or Rejected, and `submitWhenReady(slots, submit)`, which runs the submit once when every file of the slots is done.
- **`components/files/UploadProvider.tsx`:** one queue in the `(app)` layout, so uploads and a pending Submit go on across navigation; `useUploads` reads it with `useSyncExternalStore`.
- **`components/files/FileDrop.tsx`:** the FileUploadStates artboard: the slot card, thumbnails with only the ring, check or red badge (the local copy until the server thumbnail is Ready), the drop area, the note, and the detail panel (Original, Stored, Profile, the sentence, Retry, Remove); `onUploadingChange` lets the screen ask once before leaving (REQ-FUP-014). `SubmitWhenReady` shows "Sending when photos finish…" (C-18) until the queue submits.
- **`components/files/PhotoViewer.tsx`:** the PhotoViewer artboard: the photo with zoom (to 400%), 100% and drag to pan, a PDF page by page fitted to the stage, previous and next across the record (C-29), the details (Step, Slot, Taken at, Uploaded by and role, Uploaded at), Close and Esc (C-14), and Remove only when the screen passes `onRemove`.
- **Kit gallery:** `components/dev/UploadsPreview.tsx` over an in-memory queue (development only).
- **Local setting:** with the filesystem storage, `STORAGE_PUBLIC_URL` must point at an origin the browser can PUT to (the web proxy `/api` locally); with R2 the bucket needs a CORS rule for the web origin (TASK-128).

### 5.23 Approver cancel (REQ-SPK-008, T15, TX-14, BR-06, DEC-140)

Written before code (WORKFLOW_STANDARDS §1 step 10); updated at the end of TASK-124 if the build differs. Plan: `docs/superpowers/plans/2026-11-20-task124-approver-cancel.md`.

- **Policy:** `SPK_POLICIES.approverCancel` needs spk.cancel (Supervisor, GM, System Admin) and an SPK in `OPEN_SPK_STATES` (every state but Completed and Cancelled, Draft and Rejected included). T6 (`cancel`, §5.13) is unchanged.
- **Port `SpkCancelSteps`** (`SpkGateways.cancelSteps`): `reversePostedIssues`, `releaseIssuedTyres`, `listPurchasedItems`, `leaveOpenSchedule`, `reopenReportBreakdown`, called in that order. The adapter `NoCancelStepsYet` does nothing; TASK-308, TASK-502, TASK-313, TASK-612 and TASK-610 fill one method each.
- **`SpkService.approverCancel`** under the Idempotency-Key, in one transaction: lock the SPK and assert `approverCancel`; the five steps; `spks.cancel` (Cancelled, `cancel_reason`, `cancelled_by`, at the version on screen); a `spk_approvals` row `Cancel` with the reason as note (stage Creation before Active, Amendment in Pending_Amendment, Completion otherwise); one audit record `approver_cancel` with the reason; a notice of kind Approval to the creator unless the creator cancels (executors from TASK-206).
- **Route:** `POST /spks/:id/approver-cancel`, needs spk.cancel and an Idempotency-Key, body `SpkCancelRequest`. A missing reason is 400; a refusal is 403, a final SPK included ("This SPK is already Completed or Cancelled.", as every policy refusal, like T6); an unknown id 404; a stale version 409.
- **Shared:** `APPROVER_CANCEL_STATUSES` (every state but Completed and Cancelled, Rejected included, unlike `OPEN_SPK_STATUSES`), kept equal to the From states of T15 by `machines.test.ts`; `approverCancel` in `SPK_ACTIONS`.
- **Web:** SPKDetail shows Cancel SPK in its header when `allowedActions` holds `approverCancel`; `ApproverCancelDialog` (in `CancelSpkDialog.tsx`, sharing the dialog of T6) is the CancelSPK artboard (reason required, Keep the SPK, Cancel SPK; the SPK document link hidden until TASK-212); after the cancel SPKDetail reloads Cancelled with the History row. A Rejected SPK shows SPKRejected (DEC-129), so its header carries the same Cancel SPK for an Approver who is not its creator; the creator keeps T6.
- **Tests:** `spk-policies.spec.ts`, `approver-cancel.spec.ts` (TX-14 order with a recording fake), `test/integration/spk/spk-approver-cancel.test.ts`, `approver-cancel-dialog.test.tsx`, `spk-detail.test.tsx`, `spk-rejected.test.tsx`, `e2e/approvals-flw-apr-05.spec.ts` with the seeded SPK "Approver cancel me". `playwright.config.ts` reads `E2E_SERVER_START_MS` (default 120 s) for slow local machines.
- **Moved out (DEC-140):** AssignStep to TASK-206, CorrectStepTime to TASK-204.

### 5.25 Engine core: approved design note (REQ-ENG-001 to 003, BR-05, TX-02, DEC-139, DEC-145, DEC-146)

Critical tier (§8.4). Reviewed before code under ADR-0002: an independent agent review in a separate session (`ecc:architect`, verdict "approve with changes", 2 blocking and 9 other findings) and the product owner, who approved the note with the changes (DEC-146). The review is recorded in `specs/evidence/TASK-202.tdd.md`.

- **Where:** `apps/api/src/engine/` (new): `step-lifecycle.ts` (pure functions: which step opens next, whether the SPK moves T7 or T11) and `step-service.ts` (`StepService.submit`). It imports `ports/`, `@bmi/shared`, `core/iam` and `core/idempotency` (DEC-146), never `modules/` or `infra/` (dependency-cruiser rule `engine-never-imports-a-module`, already in CI). Port `ports/engine.ts`: `EngineGateways` = the SPK and step rows locked for update, the step write methods, stored file statuses, notifications, audit, idempotency.
- **Freeze (DEC-145, DEC-146):** the `spk_assignments` rows are the frozen steps. Migration `0015` adds a trigger that, while the SPK is not Draft or Rejected, refuses an INSERT of a step, a DELETE of a step, and an UPDATE of `spk_id`, `module`, `sequence_no`, `step_config`, `is_optional`, `executor_roles` or `verifier_role`; the lifecycle columns stay writable. A test lists every column of `spk_assignments` as frozen or lifecycle, so a new column has to be placed. Change requests (TASK-611) apply a revision through a named exception, `SET LOCAL bmi.step_revision = 'on'`, as migration 0013 does for the audit archive.
- **Submit (`POST /spks/:id/steps/:stepId/submit`, Idempotency-Key, body `{ fileIds: number[] }`), one transaction:**
  1. lock in one fixed order, the SPK, then its steps, then the files (the same order in approve, cancel and change requests); the SPK must be Active or In_Progress (Pending_Amendment freezes the open step, T8);
  2. the step must be Open or In_Progress, moved by `transition(STEP_MACHINE, …, 'Submit')` (SM-STEP gains Open → Submitted, DEC-146; the "not paused" check comes with Pause in TASK-204); a submitted step gets 409 "This step is already submitted." for another key, the same key replays;
  3. L1: the actor holds the execute capability of the step's module, from one map in `@bmi/shared/permissions` (`MODULE_EXECUTE_CAPABILITY`; the tests' dummy module maps to `mechanic.execute`; an unknown module refuses). L2 (REQ-ENG-003): `passesExecutorCheck(role, executorRoles)` in `@bmi/shared`, true for one of the step's roles or the System Admin (RL-3, DEC-08); the same predicate serves `allowedActions` and later verify (TASK-205); no Setup-mode limit (a submit is not a decision, DEC-133);
  4. DEC-139, REQ-FUP-006, REQ-FUP-009: every `fileIds` file is locked, must be the actor's and unattached; a Rejected or Expired file refuses with its sentence, a Pending one with 409 "Wait until every file is ready." (the client queue retries with the same key); Rejected is checked first. The notice naming a Rejected file is written in its own unit of work after the refusal, so the rollback keeps it (dedupe `file:<id>:failed`). On success each file gets `attached_at`;
  5. the step becomes Submitted with `submitted_at` and `executed_by`; only the step at `sequence_no + 1` opens, and only while Locked (a resubmit after a Return opens nothing), with `opened_at`; its assignee, or else the users of its executor roles, are notified (dedupe `spk:<id>:step:<assignmentId>:open:a<attempt>`); the verifiers (Planners and the System Admin) are notified of the submit (REQ-NTF-005);
  6. T7: an Active SPK becomes In_Progress with `started_at` (the vehicle Repair status is TASK-604); T11: when no step is Locked, Open or In_Progress, the SPK becomes Pending_Verification. A one-step SPK runs T7 then T11 in the same transaction; each SPK status change goes through `transition(SPK_MACHINE, …)`, raises `spks.version` and writes its audit record;
  7. one audit record `step_submit` (entity `spk_assignment`, area SPK) with the step status before and after and the `fileIds`.
- **Policy:** `submit` is a step action in a policy table, so the step's `allowedActions` in SPKDetail equals what the server accepts (DEC-93), with the contract test per record type.
- **Not here:** the step time log (`step_time_events`, TASK-204), files attached to the step record (each module), verify and return (TASK-205), the module contract and hooks (TASK-203), any step screen or button (DEC-145).
- **Review answers (DEC-146):** (a) the System Admin exception stays, in one shared predicate behind the L1 check (DEC-93 governs L1 and L3; REQ-ENG-003 defines L2 by role); (b) the database trigger; (c) a Pending file refuses with 409, the client queue waits. Concurrency is tested with two submits in parallel on real transactions and a submit against a change request lock (T8 locks the SPK row too).

### 5.24 Engine tables (DEC-95, DEC-124, DEC-144)

Written before code (WORKFLOW_STANDARDS §1 step 10). Plan: `docs/superpowers/plans/2026-11-28-task201-engine-migrations.md`.

- **Migration `0014_engine_tables.sql`:** `spk_presets` (SD; the `UNIQUE (name, version)` of §9.6 becomes a unique index `WHERE deleted_at IS NULL`, §9.0), `spk_preset_steps`, `step_time_events`, `step_time_corrections`, `mobilisation_location_trail` (the last three AO with `refuse_change_of_append_only()`), `cr_number_seq` and `spk_change_requests`, `spk_check_items` (`sku` and `part_item_type_id` plain columns until TASK-301 and the part item task, DEC-124); then the foreign keys of `spks.preset_id`, `spk_attachments.check_item_id` and `spk_approvals.change_request_id`. Every foreign key `ON DELETE RESTRICT`; the standard columns of §9.0.
- **Drizzle:** the seven tables in `infra/db/schema/index.ts` and in `allTables`, so the D-12 drift check covers them.
- **No gateway method and no module row** (DEC-144): TASK-202 registers the dummy module in its harness and adds the methods it uses.

### 5.26 Module registry and contract: approved design note (REQ-REG-002, REQ-REG-005, REQ-REG-006, NFR-11, DEC-05, DEC-144, DEC-148, DEC-149)

Critical tier (§8.4). Reviewed before code under ADR-0002: an independent agent review in a separate session (`ecc:architect`, verdict "approve with changes", 3 blocking, 4 should-fix, 3 nits) and the product owner, who approved the note with every finding (DEC-149). The review is recorded in `specs/evidence/TASK-203.tdd.md`. No screen and no migration: `assignment_modules` (§9.6, migration 0009) already has every column.

- **Two halves of one module (DEC-148):** the row in `assignment_modules` (data, PR-6) and the code in `apps/api/src/modules/<folder>/` (one folder per module, §8.2). A module's own task adds both: the folder and a migration that inserts its row. Only migrations insert an `assignment_modules` row (the tests and the e2e seed insert the dummy's); TASK-215 edits only `name`, `sort_order` and `is_active` (DEC-150). A module's migration inserts `sort_order = (SELECT coalesce(max(sort_order), 0) + 1 FROM assignment_modules)`, so a new module goes to the end of the palette; it fails loudly on a name another row already has (unique `lower(name)`, DEC-150), and the runbook renames that row first (DEC-151). The row is what the designer, the workspace and the SPK document read; the code is what runs on submit.
- **Contract in code (`engine/module-contract.ts`):**
  ```ts
  interface ModuleContract<G = void> {
    code: string;                         // = assignment_modules.code
    executeCapability: PermissionCode;    // DEC-148: replaces the DEC-146 map in @bmi/shared
    row: ModuleRowDefinition;             // what its migration writes (shared Zod, below)
    validateSubmit?(ctx: SubmitContext, gateways: G): Promise<ModuleRefusal | null>; // { status: 400 | 409, sentence }
    onSubmit?(ctx: SubmitContext, gateways: G): Promise<void>;                        // the module's TX, same transaction
  }
  interface SubmitContext { spkId; stepId; sequenceNo; stepConfig: unknown; actor: Actor; fileIds; now: Date }
  defineModule<G>({ contract: ModuleContract<G>, gateways: (tx: TxHandle) => G }): RegisteredModule
  ```
  A module parses `stepConfig` with its own Zod schema (equal to `row.configSchema`; since DEC-160 `stepConfig` is the envelope `{ options, details }` of §5.31 and the module parses both); a parse failure of a frozen step is a defect (500), not user input. `onVerify` (TASK-205) and the document rows (TASK-212) are added by the tasks that call them, by a DEC (DEC-144 rule).
- **Typed module gateways (DEC-149):** `defineModule` pairs a contract with the factory of its own port `G` (`ports/modules/<folder>.ts`, adapter in `infra/db/modules/`), so a wrong factory fails `tsc`. The registry turns each pair into `hooksOf(code): { validate(ctx, tx), submit(ctx, tx) } | null`, closures that build `G` on the engine's transaction handle; `G` never appears in the engine's types. `EngineGateways` gains only the opaque `tx: TxHandle`. Hooks do database work only, through `G`; an external effect (storage, push, queue) goes through the outbox. A module's own row locks come after the engine's (SPK, steps, files, then the module's rows, such as the TX-03 SKUs); cancel (TX-14) and change requests keep the same order. The dummy has `G = void`.
- **Row shapes (`@bmi/shared/src/registry/`, DEC-149):**
  - `config_schema` (step options) and the free fields of a creation section: `{ fields: { key, label, type: 'text'|'number'|'boolean'|'select', required, options? }[] }`;
  - `creation_schema` (null = the step shows only its name): `{ required: boolean, lists: ('parts_with_quantity'|'parts'|'tyre_sizes_with_quantity'|'parts_to_check'|'vehicle_document')[], fields }`, the kinds of the 4.3 contract table;
  - `scope_rules` and `completion_section`: a minimal strict object now (`{}` accepted, the columns are NOT NULL). Their full shape and the enforcement of the scope lock (BR-02) are decided by a DEC in TASK-306 (scope rules) and TASK-212 (completion section), before the first real module row is migrated. TASK-203 does not claim the scope-lock half of REQ-REG-006.
  - `ModuleRowSchema` adds `code` (`^[A-Z][A-Za-z_]{1,39}$`), `name`, `uiComponent`, `executorRoles` (at least one role), `costKind`, `tracksWorkTime`, `isActive`, `sortOrder`.
- **Code list (`src/app.modules.ts`, built so; the note said `modules/index.ts`):** `MODULES: RegisteredModule[]` sits at the composition root, because pairing a contract with its gateway adapter needs `infra/`, which a `modules/` file may not import. Nest gets it through the token `MODULE_LIST` (tests override it with test-only modules) and builds `ModuleCatalogService` under `MODULE_CATALOG`. The catalog and `RegistryService` receive the list in their constructors and import no module. `modules/dummy/` is always in the list: with no row in staging or production (DEC-144) it is never offered there; the harness and the e2e seed insert its row from `dummy.row`.
- **CI rules (DEC-149):** besides `engine-never-imports-a-module` and `module-never-imports-another-module`, `.dependency-cruiser.cjs` gains `core-never-imports-a-module`, `core-never-imports-the-engine`, `only-the-composition-root-imports-the-module-list` (only `app.module.ts` and tests import `app.modules.ts`, merge review 2) and `only-the-composition-root-imports-a-module` (only `app.modules.ts`, the module folders and test files may import `modules/`).
- **Registry service (`engine/registry/registry-service.ts`, 90 % coverage, D-09):** built from `MODULES` and `RegistryGateway` (port `ports/registry.ts`, Drizzle in `infra/db/registry-gateways.ts`). Refuses at construction two modules with one code or a `row` that fails `ModuleRowSchema`.
  - `list()`: every row by `sort_order`, then `name`, each with `isActive`, `implemented` (a contract has its code) and `offered` (active and implemented, REQ-REG-002, DEC-148).
  - `assertOfferable(gateways, codes[])` (DEC-151, from one code to all the codes of one request): runs on the caller's own transaction and holds the rows with one `SELECT … WHERE code = ANY($1) ORDER BY id FOR SHARE` (merge review 5: a concurrent deactivation waits; two Create SPKs do not queue behind each other); refuses an inactive or unimplemented module, "This module is not available for new steps." "New use" (REQ-REG-005, DEC-149) is every way a step is added, each calling it: Create SPK (TASK-207), a preset saved or started from (TASK-208), a change request adding steps (TASK-611), and the SPKs the system drafts (TASK-610 breakdown, TASK-607 alerts and PM): a system draft is made without the step of an inactive module and the Planner is notified which step was left out.
  - `executeCapabilityOf(code)` and `executeCapabilities()` (the union over `MODULES`): the narrow port `ModuleCatalog` in `ports/registry.ts`, which `core/spk` depends on (§3 unchanged).
  - `hooksOf(code)`: the bound hooks or null.
  - `deactivate(actor, code, { reason })` and `activate(...)`: a reason of 1 to 500 characters, one transaction under an Idempotency-Key with an audit record (entity `assignment_module`, action `deactivate` or `activate`, before and after `is_active`, the reason). DEC-151: the module policy table (§5.27) decides them on the locked row, so `registry.manage` is L1 and deactivating an inactive module or activating an active one is 403 with "This module is already inactive." or "This module is already active." (was 409; `ModuleStateConflictError` is removed).
  - **Lock rule (DEC-151):** every lock on `assignment_modules` rows is taken in `id` order; the writers (rename, reorder, deactivate, activate) take `FOR NO KEY UPDATE`, which never changes `code` and so does not conflict with the `FOR KEY SHARE` that the `spk_assignments.module` foreign key takes when a step is inserted; `assertOfferable` takes `FOR SHARE`.
- **Deactivation (REQ-REG-005):** stops new use only. Steps already saved keep their module (a Draft included, which may still be submitted and approved, REQ-REG-004 adds no other rule), every SPK stays readable (the row is never deleted, BR-10), and a running step can still be submitted, so no SPK is stuck.
- **Engine changes (TASK-202 code, one commit):** the step policy table moves from `engine/` to `core/steps/step-policies.ts` (ADR-0002 merge review 1), so `core/spk` imports only `core/`, ports and `@bmi/shared` and the engine builds on core; `StepItem` gains `executeCapability: PermissionCode | null` from `ModuleCatalog.executeCapabilityOf(step.module)`, used by `StepService` and by `SpkListService` (SPKDetail `allowedActions`); a null refuses with "The module of this step is not available yet." (a row with no code, DEC-148). `moduleExecuteCapability` and its map leave `@bmi/shared`. The submit route's guard (`http/spks/module-execute.guard.ts`, after `SessionGuard`) and `stepPolicies(codes).submit.anyOf` both use `executeCapabilities()`, so a user with no execute code (Accounting) is refused at the guard and a new module touches no route. In `submitIn`, after the file checks: `validate` (its refusal is 400 or 409 with its sentence), then `submit`, then the engine's own writes; a throw rolls back the whole submit.
- **Gateway (`infra/db/registry-gateways.ts`):** reads the JSONB columns with the shared schemas strictly, so a stored row that does not fit them is a defect (500), not a silent default.
- **Routes (`http/registry/assignment-modules.controller.ts`, `@ApiContract`):** `GET /assignment-modules` (`registry.manage`; the list above), `POST /assignment-modules/:code/deactivate` and `/activate` (`registry.manage`, Idempotency-Key, body `{ reason }`); 400 without a reason, 404 for an unknown code, 409 as above. The name and palette order edit is TASK-215.
- **Contract test suite (`test/integration/registry/module-contract.suite.ts`, REQ-REG-006):** `describe.each(MODULES)`: the code is unique; the names of the `MODULES` rows are distinct regardless of case (DEC-151); `row` passes `ModuleRowSchema`; every role in `row.executorRoles` holds `executeCapability` in the seeded 2.2 matrix; the stored row (inserted for the dummy, migrated for a real module) equals `row` except `name`, `sort_order` and `is_active`; a step of the module in a one-step SPK is submitted through the engine route by an executor and refused for another role. A test-only second module, built in the test and not in `MODULES`, runs the same suite and submit with no engine change. A module with a `validateSubmit` gives the suite a submit fixture (its step options and a `prepare` that returns the files), and the suite fails loudly without one (merge review 3); the refusal case prefers a role that holds the capability but is not an executor, so it reaches the executor check and its sentence (merge review 7). TASK-207 adds the rule that a step's `executor_roles` are a subset of its module's.
- **Static checks (DEC-149, merge review 4, `test/integration/registry/static-checks.test.ts`):** no file of `apps/api/src/{engine,core,http,ports,infra}`, `packages/shared/src`, `apps/web/{app,components,lib}` or `apps/mobile/{app,src}` (tests excepted, the trial and e2e seeds excepted by name, DEC-148) contains a quoted literal, single or double, of a module-only code (`Part_Purchase`, `Mechanic_Action`, `Part_Replacement`, `Mobilisasi`, `Dummy`), nor compares or switches on `Stock`, `Document` or `Part_Check` as a module (`module === …`, `module: …`, `code === …`, `case …`); those three are also a cost kind, an SPK category or an SPK source (§9.1). A legitimate use is listed by file and code in the test's allowlist, empty today. No file in `apps/api/migrations/` inserts the dummy's code.
- **Tests RED first:** shared schema tests, the registry service unit test with a fake gateway, the step policy test for the null capability, the engine integration tests (hooks in the transaction, a refusing `validate` with 400 and 409, a throwing `submit` rolls back), the guard test (no execute code is 403 at the guard), the routes, the suite, the static checks. Every title starts with its ID (REQ-REG-002, REQ-REG-005, REQ-REG-006).

### 5.27 Settings Modules screen: approved design note (REQ-REG-008, REQ-REG-005, NFR-03, DEC-148, DEC-150, DEC-151)

Critical tier (§8.4, area REG). Reviewed before code under ADR-0002: an independent agent review in a separate session (`ecc:architect`, verdict "approve with changes", 1 blocking, 5 should-fix, 7 nits, every one folded in below) and the product owner (DEC-151). The review is recorded in `specs/evidence/TASK-215.tdd.md`. Artboards approved by the owner: `settings/SettingsModules`, `DeactivateModule`, `ActivateModule`, and the Modules card on the Settings home.

- **Migration `0016_assignment_modules_name_version.sql`:**
  - `version INT NOT NULL DEFAULT 1` on `assignment_modules` (§9.6 OL);
  - `CREATE UNIQUE INDEX uq_assignment_modules_name ON assignment_modules (lower(name))`, so two saves racing to one name cannot both pass the service check;
  - renumbers the existing rows 1 to n by (`sort_order`, `name`, `id`), so no two rows tie (review 6).

  Drizzle gains `version` (D-12 drift test). The seeds and the tests that insert several rows keep distinct names.
- **Shared (`registry/index.ts`, `enums/index.ts`):**
  - `NOT_FINAL_SPK_STATUSES` in `enums` (which `machines` imports, so it cannot read the machine): `SPK_STATUSES` without Completed and Cancelled, kept equal to `SPK_MACHINE.states` minus its `finals` and to `APPROVER_CANCEL_STATUSES` by a test. `OPEN_SPK_STATUSES` is not the right list, because it leaves out Rejected, which DEC-150 counts;
  - `ModuleNameSchema`: trimmed, 1 to 100 characters;
  - `AssignmentModuleSchema` gains `version`, `status` (`Active` | `Inactive` | `Not_in_code`; Not in code when no contract has the code, whatever `is_active`), `openSpkCount`, `openSpks: { id, spkNumber }[]` (the newest 50) and `allowedActions`. `version` stays out of `ModuleRowSchema` and is added to `StoredModuleRow` (review 12);
  - `AssignmentModuleListResponseSchema` gains the page's `allowedActions`;
  - `ModuleRenameRequestSchema` `{ name, version }`; `ModuleOrderRequestSchema` `{ items: { code, version }[] }` (at least one).
- **Policies (`engine/registry/module-policies.ts`, `Policies` tables of `core/iam/actions.ts`, DEC-93; review 2 and 3):**
  - `MODULE_PAGE_POLICIES { reorder, openSpk }`: the actor is the page, `reorder` needs `registry.manage` and `openSpk` (the SPK links, DEC-151) `spk.view`; it fills the list response's `allowedActions`, as `VENDORS_PAGE_ACTIONS` does;
  - `MODULE_POLICIES { rename, deactivate, activate }`: `registry.manage` for all three; deactivate refuses an inactive row ("This module is already inactive."), activate an active one ("This module is already active."); they fill each item's `allowedActions`;
  - the service asserts each action after locking, on the locked row; `findContractBreaks` runs both tables, one case per page and one per record.
- **Lock rule (DEC-151, review 1, also in §5.26):** every lock on `assignment_modules` rows is taken in `id` order, and the writers use `FOR NO KEY UPDATE`.
- **Port (`ports/registry.ts`, `RegistryGateway`):**
  - `list()` returns the rows with `version`, ordered by `sort_order` then `id`, so a rename never moves a row (review 6);
  - `openSpks(limit, code?)` (with a code, one module, so every save answers its open SPKs, merge review 1): `SELECT a.module, s.id, s.spk_number FROM spks s JOIN spk_assignments a ON a.spk_id = s.id WHERE s.deleted_at IS NULL AND s.status = ANY($1) GROUP BY a.module, s.id ORDER BY s.id DESC`, with the count per module and the newest `limit` numbers. It is read by the Settings list; TASK-207 (Create SPK) must read the modules without it, through a list that skips the open SPKs (TASK-215 merge review minor 6, deferred). It needs no index at this size;
  - `lock(code)` and `lockAll()` (`ORDER BY id FOR NO KEY UPDATE`);
  - `nameTaken(name, exceptId)` (case-insensitive);
  - `rename(id, name, version)` and `setOrder(id, sortOrder, version)` through `updateWithVersion` (which sets `updated_at`); `setActive(id, isActive, version)`. All three raise the version, return the stored row (`RETURNING`), and a miss is `ConcurrentUpdateError` (409);
  - a unique violation on `uq_assignment_modules_name` maps to `ModuleNameTakenError` (review 7).
- **`RegistryService` (90 % coverage, D-09):**
  - `list(actor)`: the items with `status`, `openSpkCount`, `openSpks` and their `allowedActions`, plus the page's `allowedActions`;
  - `rename(actor, code, { name, version }, key)`: one transaction under the Idempotency-Key (a retried committed save replays its answer rather than a stale 409):
    - lock the row (404 when absent) and assert `rename`;
    - a stale version is 409 with the `ConcurrentUpdateError` sentence;
    - an unchanged name is accepted with no write and no audit record;
    - a name another module has, in any case, is 409 "Another module already has this name.";
    - then the write and one audit record (entity `assignment_module`, action `rename`, before and after `{ name }`, no reason). Returns the item with its new version;
  - `reorder(actor, { items }, key)`: one transaction under the Idempotency-Key:
    - assert `reorder`, then lock every row;
    - 400 "The order must list every module once." for a duplicate or unknown code in the body;
    - 409 (the `ConcurrentUpdateError` sentence) when a module exists that the body leaves out (added since the list was read) or a version differs;
    - set `sort_order` 1 to n in the given order, writing and raising the version only where the stored value differs;
    - one audit record (entity `assignment_modules`, entity id 0 as the role matrix, action `reorder`, before and after `{ order: codes[] }`);
    - when every target already equals the stored value, nothing is written and no audit record is made;
    - returns the new list;
  - `deactivate` and `activate`: the policy on the locked row and the version (§5.26). Each returns the item with its new version (review 4).
- **Routes (`http/registry/assignment-modules.controller.ts`, `@ApiContract`, `registry.manage`, Idempotency-Key):**
  - `PATCH /assignment-modules/:code` (body `ModuleRenameRequest`, returns `AssignmentModule`);
  - `PUT /assignment-modules/order` (body `ModuleOrderRequest`, returns `AssignmentModuleListResponse`);
  - 400 for an invalid body, 403 for a refused action, 404 for an unknown code, 409 for a name that is taken or a stale version;
  - Postgres deadlocks are not expected under the lock rule; none is mapped;
  - `pnpm gen:client` regenerates `@bmi/api-client`.
- **Audit display (`core/audit/audit-format.ts`, review 13):**
  - `AREA_OF` keeps `assignment_module` in Settings and adds `assignment_modules`;
  - `recordOf` names the order record "Module palette order";
  - the existing Before and After summary already reads "name: A" → "name: B" and "order: A, B, C" → "order: A, C, B" (codes), so no formatter is added (TASK-215 ruling).
- **Web `/settings/modules` (`components/settings/Modules.tsx`, `ModulesPage.tsx`, `lib/registry-api.ts`), on the Vendors pattern:**
  - **Table:** palette order, with the grip, position, module (name, with the code under it), executor roles, cost kind, the status pill (Active ok, Inactive neutral, Not in code warn) and the open SPK count. A row click selects it (C-07); selecting another row while the name is dirty asks first (C-16);
  - **Order:** while the page's `allowedActions` holds `reorder`, rows drag by native HTML5 drag and drop (no new library), and Move up and Move down act on the selected row (Move up disabled at the top, Move down at the bottom). Both change a local order only. Save order is enabled while the local order differs from the saved one; it sends every code with its version and shows Saved. "Palette order changed. Not saved yet." shows while it differs;
  - **Panel:**
    - the Not in code note; Code, read only;
    - Name, editable only when the item lists `rename`, with Save (shows Saved, C-17) and Discard changes (C-16);
    - Executor roles, Cost kind, Tracks work time;
    - Open SPKs that use it: `openSpkCount`, then the numbers it has. Each is a link to SPKDetail (`/spk/:id`) when the page lists `openSpk` (`spk.view`), plain text otherwise;
    - Deactivate or Activate from `allowedActions`;
  - **Versions (review 4):** the version of every response is merged into the saved list and into the local pending order. Only a reload after a 409 drops the local order. A 409 shows its sentence and reloads;
  - **Dialogs:** `DeactivateModule` and `ActivateModule`, with a reason of 1 to 500 characters; Deactivate names the open SPK count;
  - **Leaving:** `useLeaveGuard` asks before leaving with an unsaved name or order (C-13). Back to Settings is C-28;
  - **Settings home:** the Modules card (icon `box`) after SPK presets, shown only when `GET /me` holds the capability of its catalogue menu entry. The other cards are unchanged.
- **Tests RED first, each title starting with REQ-REG-008 or REQ-REG-005:**
  - shared schema tests and the `NOT_FINAL_SPK_STATUSES` derivation;
  - `module-policies.spec.ts`;
  - `registry-service.spec.ts`: rename, reorder, stale, duplicate, unchanged, added since read, open SPKs, status, version returned;
  - `test/integration/registry/registry-edit.test.ts`: the routes; two parallel saves on real transactions (409); two modules renamed in parallel to one name (one 409); a reorder in parallel with a two-step insert in the opposite order (both finish); the audit records; the migration renumbering; the allowedActions contract for page and record; `assignment-modules.test.ts` updated to 403;
  - `modules.test.tsx`: table, select, drag, Move up and down, Save order, rename, reorder then rename then Save order succeeds, dialogs, 409, card visibility;
  - `e2e/settings-modules.spec.ts` on the e2e seed: rename, reorder, deactivate and activate with a reason, as the System Admin and as a Planner.

### 5.28 Step time: design note after the ADR-0002 review (REQ-ENG-012 to REQ-ENG-017, DEC-87, DEC-95, DEC-140, DEC-152, DEC-153)

Critical tier (§8.4, area ENG). Reviewed before code under ADR-0002: an independent agent review in a separate session (`ecc:architect`, verdict "approve with changes", 1 blocking, 12 should-fix, 7 nits, every one folded in below; review numbers in brackets) and the product owner (DEC-152, DEC-153). The review is recorded in `specs/evidence/TASK-204.tdd.md`. No new table: `step_time_events` and `step_time_corrections` exist (migration 0014, append-only). The CorrectStepTime artboard is corrected to pick a recorded event (review 11).

- **Event log (DEC-87):** every Open, Start, Pause, Resume and Submit of a step is one `step_time_events` row of its attempt (`attempt_no`), written in the transaction of the action; Return and Verify are written by TASK-205, Skip is P1. The row is never changed; a correction is a `step_time_corrections` row, and every reader takes the latest correction of each event (the newest `corrected_at`, then the highest id) as its effective time.
  - **Lock rule (review 4):** every writer of `step_time_events` and `step_time_corrections` holds the SPK row lock first, then the steps (the TASK-202 order). Approve's `openFirstStep` does; no step action runs on a Pending_Approval SPK.
  - **Order (review 15):** "the last event" and "the last Pause or Resume" mean the last by id (insertion order). The effective time serves only display, durations and the correction neighbours, so a corrected time can never flip the paused state.
  - **Open:** one infra helper `insertOpenEvents(db, stepIds, at)` takes `attempt_no` from the row (review 16); `SpkGateway.openFirstStep` (TX-02) and the engine's opening of the next step both call it. Actor NULL (System).
  - **Paused** = the last Pause or Resume event of the current attempt is a Pause; no column. `lockSteps` returns it, with the reason, note and time of that Pause.
  - **Attempt start** = the Open event of attempt 1, or the Return event of a later attempt (TASK-205).
  - **Backfill (review 9):** migration `0017` inserts an Open event (attempt 1, `at` = `recorded_at` = `opened_at`, actor NULL) for every step with `opened_at` and no Open event, so the steps opened by TASK-202 code have an attempt start; it is tested as the TASK-215 renumbering was.
- **Times of an action (review 1, 2, 7, DEC-153):**
  - The **effective time** of an action is server now, or for an action from the phone's offline queue the phone time `at`. It sets the event's `at`, `started_at`, `submitted_at`, `claimed_at` and the next step's `opened_at` and Open event. `recorded_at` and `updated_at` stay server time.
  - `at` is accepted only together with `deviceNow`, the phone clock when the request is sent (a strict schema: one without the other is 400). The web never sends either; TASK-704's queue sends both.
  - An `at` later than server now is stored as now and flagged, so a queued action is never lost. An `at` before the attempt start or before the last event of the step is 400 "This time is before the step's last event.".
  - `clock_flag` (REQ-ENG-016) = `deviceNow` more than 10 minutes from `recorded_at`: a wrong phone clock, not the time spent in the queue.
  - An event with `recorded_at − at` above 10 minutes is shown as "recorded later (offline)" on the History tab (and in the report with REQ-RPT-005); its audit record carries `at`, `recordedAt`, `deviceNow` and `clockFlag`. DEC-153: visibility, not refusal, is the control for a back-dated offline time.
  - `onBehalfOf` (1 to 150 characters, the external workshop) on Start, Start earlier, Pause, Resume and Submit; who may act for a workshop is the executor check; the External team rule is TASK-402.
- **Pure rules (`core/steps/step-time.ts`, importing only `@bmi/shared`, review 12; 90 % coverage):**
  - `stepDurations(events, now)` per attempt: waited to start (Start minus attempt start), paused (sum of Resume minus Pause; an open pause runs to the Submit or to now), worked (Submit or now, minus Start, minus paused); `worked_seconds` and `paused_seconds` sum every attempt. `core/spk` reuses it for the SPK document (TASK-212); the step cards show one phase line from the effective times and no durations (DEC-169, DEC-170).
  - `startEarlierRefusal(startedAt, attemptStart, now)`: refused before the attempt start ("A step cannot start before it opened."), more than 2 hours and 60 seconds before now ("You can start at most 2 hours back."; the 60 seconds absorb the request time, so the panel's "2 h ago" passes, review 8), or after now. An absolute time, because AC-ENG-009 starts from 14:22.
  - `correctionRefusal(event, newAt, neighbours, now)`: only Start, Pause, Resume and Submit; the neighbours are the step's previous and next events in its whole sequence (attempt, then id), whatever the attempt, so a Submit of attempt 1 cannot pass the Return of attempt 2 (review 6); equal allowed; not after now; an unchanged time is "Enter a different time.".
  - `clockFlag(deviceNow, recordedAt)` and `recordedLate(at, recordedAt)`.
- **Step policies (`core/steps/step-policies.ts`, DEC-93):** `StepItem` gains `tracksWorkTime`, `paused`, `hasTimeEvents` and `assignedTo`. `STEP_ACTIONS` gains `start`, `startEarlier`, `pause`, `resume`, `correctTime`.
  - **409 or 403 (review 5):** one conflict function per action, called before `assertAllowed` (409) and reused as its policy rule, each with its sentence in `STEP_MESSAGES`: `startConflict` ("This step is already started."), `pauseConflict` ("This step is already paused."), `resumeConflict` ("This step is not paused."), and `submitConflict` extended ("Press Start before you submit this step.", "Resume the step before you submit it."). An SPK that is not Active or In_Progress is also a 409 ("The steps of this SPK cannot be submitted now."), as the TASK-202 submit already answers; a capability, executor or assignee refusal stays 403. The System Admin exception of the assignee rule is one shared predicate, `passesAssigneeCheck`, beside `passesExecutorCheck` (DEC-146).
  - `start` and `startEarlier`: Open, the module tracks work time; `pause`: In_Progress, not paused, tracks work time; `resume`: In_Progress and paused; `submit`: In_Progress and not paused, or Open for a module that does not track work time (SM-STEP, DEC-152). Each keeps the TASK-202 rules: the module capability, the executor check, the SPK Active or In_Progress (so Pending_Amendment refuses every one, T8).
  - **Assignee (DEC-153, review 10):** every execute action, submit included, needs the step unassigned or assigned to the actor; the System Admin passes (RL-3). Another executor is refused with 403 "This step is assigned to <name>." and sees it read only. Assign, reassign and release stay TASK-206.
  - `correctTime`: `step.correct_time` (System Admin only, DEC-152) and at least one Start, Pause, Resume or Submit event; any SPK status.

  The same table fills SPKDetail and the step page `allowedActions`; the contract test runs over it.
- **`StepTimeService` (`engine/step-time-service.ts`), each under an Idempotency-Key in one transaction, SPK then steps locked, with its audit record (entity `spk_assignment`) carrying the status before and after, `at`, `recordedAt`, `deviceNow`, `clockFlag` and `onBehalfOf` (review 19):**
  - every status change goes through `transition(STEP_MACHINE, stepState(step), event)`, and the service never writes Paused (review 14); T7 is one helper `startSpkIfActive(gateways, spk, actor, at)` used by start, start earlier, first action and submit, writing `spks.started_at`, the version and its audit record one way (review 14);
  - `start(actor, spkId, stepId, { at?, deviceNow?, onBehalfOf? })` and `startEarlier(actor, spkId, stepId, { startedAt, reason, onBehalfOf? })`: Open → In_Progress (`'Start'` or `'StartEarlier'`); `started_at` (the entered time with `start_entered`); the Start event (`entered_late`, `note` = the reason text: Forgot to press Start, No signal, Phone was off; the service is the only check that an entered start has its note, §9 unchanged, review 19); an unassigned step is claimed (`assigned_to`, `claimed_at`, REQ-ENG-012); T7. Audit `step_start`, `step_start_earlier`;
  - `pause(actor, …, { reason, note?, at?, deviceNow?, onBehalfOf? })` and `resume(actor, …, { at?, deviceNow?, onBehalfOf? })`: the Pause event (reason from `PAUSE_REASONS`; Change_Request is not in the user schema, so 400; the note required for Other) or the Resume event. Audit `step_pause`, `step_resume`;
  - `correct(actor, spkId, stepId, { eventId, newAt, reason }, key)`: the event must be of that step (404 otherwise); `correctionRefusal`; one `step_time_corrections` row (`old_at` = the effective time before). `started_at` follows a corrected Start of the current attempt, and `submitted_at` a corrected Submit of the last attempt; `worked_seconds` and `paused_seconds` are counted again when the current attempt has a Submit event (Submitted or Verified); while a later attempt runs, the cache waits for its Submit, so it never holds a running figure (final review). DEC-153: `spks.started_at` never follows; the next step's `opened_at` and Open event do not follow a corrected Submit. Audit `step_time_correct`, before and after `{ event, attempt, at }`, the reason (REQ-ENG-014). Returns the SPK detail's time events;
  - `pauseForChangeRequestIn(gateways, spk, steps, at)` and `resumeAfterDecisionIn(gateways, spk, steps, at)` (REQ-ENG-013): they take the rows already locked by `lockSpk` and `lockSteps`, so the type shows the precondition (review 4). The In_Progress step of a module that tracks work time, not already paused, gets a Pause with reason Change_Request and no actor; the decision resumes it only when its last event is that pause, so an executor's own pause stays. A module without work time gets no event (frozen by the SPK status, 3.3). Audit with `userId` null (System). **Seam (review 3):** TASK-611's change request service lives in `engine/`, because it changes step state under the `bmi.step_revision` exception; `core-never-imports-the-engine` stays;
  - `firstActionIn(gateways, actor, spk, steps, stepId, at)` (REQ-ENG-017): Open → In_Progress (`'FirstAction'`), claims an unassigned step, T7; no Start event and no `started_at`; a step already In_Progress is a no-op, since every save calls it (review 3); a module that tracks work time is refused. **Seam (review 3):** a module reaches it through the engine. TASK-508 adds the engine route `POST /spks/:id/steps/:stepId/save`, which calls `firstActionIn` and then a new `save` hook of the module contract, by a DEC (the DEC-144 rule). In TASK-204 it is tested on the engine's unit of work.
- **`tracks_work_time` (review 17):** read live from the module row. A module migration never changes it (added to the DEC-151 module runbook), so a running step never changes mode.
- **Submit changes (§5.25):** the policy refusals above; the assignee rule; the Submit event (`at`, `deviceNow`, `onBehalfOf`, `clock_flag`); `submitted_at` at the effective time; `worked_seconds` and `paused_seconds` from `stepDurations`; a module without work time submitted from Open claims an unassigned step and runs T7; the next step opens at the effective time with its Open event. The comments of the SM-STEP Open → Submit row and of `spkMovesAfterSubmit` lose "until Start exists in TASK-204" (review 14). DEC-145's T7 on the first submit is superseded by DEC-152.
- **Port (`ports/engine.ts`):** `EngineStepRow` gains `tracksWorkTime`, `paused`, `pausedAt`, `pauseReason`, `pauseNote`, `openedAt`, `startedAt`, `startEntered`, `executedBy`, `assigneeName`, `hasTimeEvents`. `StepGateway` gains `stepEvents(stepId)` (every event with its effective time and corrections, by attempt then id), `appendTimeEvent(row)`, `markStarted(stepId, { at, entered, claim })`, `markInProgress(stepId, claim)`, `appendCorrection(row)`, `setStartedAt`, `setSubmittedAt`, `cacheTimes(stepId, worked, paused)`; `markSubmitted` gains the cached times and the claim; `open` writes the Open event. Drizzle in `infra/db/engine-gateways.ts`.
- **Permission (DEC-152):** `step.correct_time` in `PERMISSION_CODES`, a 2.2 row "Correct a step time" (XL for the System Admin, `-` elsewhere), locked for every other role by `lockedByRoleRule`. Migration `0017_step_time.sql` inserts its ten `role_permissions` rows (equal to `defaultRolePermissions()`, checked by the role permission test) and the Open backfill; the capability matrix test counts 45 codes.
- **Request bodies (review 18):** strict Zod schemas; every time is ISO 8601 with an offset (`z.string().datetime({ offset: true })`); the CorrectStepTime dialog turns its WIB entry into that form (the database session is UTC).
- **Routes (`http/spks/steps.controller.ts`, `@ApiContract`):**
  - `GET /spks/:id/steps/:stepId` (`spk.view`): `StepWorkspaceResponse` = the SPK (id, number, plate, title, status), the step (sequence, step count, module name, status, paused with reason, note and time, attempt start, started at, start entered, attempt, tracks work time, executor roles, assignee), the server's now, and `allowedActions`;
  - `POST …/start`, `…/start-earlier`, `…/pause`, `…/resume` (ModuleExecuteGuard, Idempotency-Key), each returning the workspace;
  - `POST …/time-corrections` (`step.correct_time`, Idempotency-Key);
  - 400 for a body or time refused, 403 for a refused action, 404 for an unknown SPK, step or event, 409 for the conflicts above. `pnpm gen:client`.
- **SPK detail (`core/spk`, `SpkGateway.detail`):** `SpkDetail` gains `timeEvents`: per event its id, step (id, sequence, name), attempt, event, effective `at`, `recordedAt`, the original `at` when corrected, pause reason, note, entered late, clock flag, recorded late, actor (NULL as System), on behalf of, its corrections (old, new, reason, by, when) and `correctable` (its step lists `correctTime` and the event is a Start, Pause, Resume or Submit).
- **Shared (`@bmi/shared`):** `PAUSE_REASONS` (the C-21 labels, Change_Request apart), `START_EARLIER_REASONS` (C-20), the schemas above, `STEP_ACTIONS`.
- **Web:**
  - `/spk/[id]/steps/[stepId]` (`components/steps/StepPage.tsx`, `StepTimeBar.tsx`, `lib/steps-api.ts`): the head of the step artboards (crumb "SPK number · plate · Step n of N", the module name, the status pill), the muted executor line, the time bar from `allowedActions` (Start work and I started earlier while Open; Pause and Submit step while running; Resume while paused), "Waiting to start since HH:MM:SS" while Open, and the Paused note of StepPaused ("Paused HH:MM:SS · reason. The form is read only."). A module without work time shows no time control; a step assigned to someone else shows read only with the assignee. The module form area stays empty until each module task fills it; TASK-211 adds the full banner;
  - `PauseStep` dialog (C-21: Reason, Note required for Other, Cancel, Pause) and `StartEarlier` side panel (C-20: Started 15 min, 30 min, 1 h, 2 h ago, the options before the attempt start disabled by the server's now in the workspace, "Never before the step opened."; Why; Cancel, Start from that time);
  - SPKDetail: Open step on the step card when the step lists an execute action; Correct time in the Steps panel bar when a step lists `correctTime`, opening `CorrectStepTime` as corrected (Event: every correctable event, "Step 1 Stock · Start 07:46:30 (attempt 1)"; New time `YYYY-MM-DD HH:MM:SS` WIB prefilled with its hint; Reason; Cancel, Save); the History tab merges the approval rows and the time events, newest first ("Started step 3 Mechanic Action", "… from 14:22:00: Forgot to press Start", "Paused step 3 …: Break or shift ended", "Corrected the Start of step 3 … from 09:10:00 to 09:05:00: reason", "for <workshop>", "recorded later (offline)", "phone clock off by more than 10 minutes").
- **Seeds:** the e2e seed gains an Active SPK with a dummy step opened an hour before, for FLW-MEC-07; the trial seed writes the Open event of its Open steps.
- **Existing tests:** the step submit tests and the contract suite start a tracked step before submitting it (a harness `startStep`); a test-only module with `tracksWorkTime: false` covers AC-ENG-010.
- **Not here:** Return, Verify and the new attempt itself (TASK-205); assign, reassign and release (TASK-206); the phase line on the step cards (TASK-211; no durations, DEC-169, DEC-170); the step time report and dashboard card (REQ-RPT-005, REQ-DSH-010); the SPK document Execution time (TASK-212); the phone screens and offline queue (TASK-704, TASK-708, TASK-712); the External team (TASK-402); change requests (TASK-611); the save route (TASK-508).
- **Tests RED first, titles starting with their ID (review 13):**
  - unit `core/steps/step-time.spec.ts`: durations of AC-ENG-007 and AC-ENG-008, two attempts, an open pause running to now, the latest of several corrections, start earlier at 2 h and 2 h 61 s and before the open, correction neighbours across attempts, the clock flag against the queue delay (a correct clock queued two hours gives no flag and shows recorded later; a clock 15 minutes off sent at once gives the flag);
  - unit `step-policies.spec.ts`: every action with its 409 or 403, the assignee rule;
  - integration `test/integration/engine/step-time.test.ts`, on real transactions with the fake clock at the AC times:
    - AC-ENG-007 to AC-ENG-010; the claim; T7 on Start;
    - two Starts in parallel (200 and 409, one Start event); Start in parallel with a submit; a correction in parallel with a submit; a change request pause in parallel with a Resume (one consistent last event);
    - an offline replay with the same key (one event); a future `at` clamped and flagged; an offline submit opening the next step at the event time; `onBehalfOf` stored and shown;
    - a correction across attempts refused; a Verified step recounted; `spks.started_at` unchanged by a corrected T7 Start;
    - a paused submit (409); Pending_Amendment refusing Start, Pause and Resume; Change_Request as a user reason (400); `firstActionIn` twice (no-op); another executor refused on an assigned step (403);
    - the audit records of every action; the Open backfill of migration 0017;
  - the role permission and capability matrix tests; `step-page.test.tsx`, `pause-step.test.tsx`, `start-earlier.test.tsx`, `correct-step-time.test.tsx`, `spk-detail.test.tsx`; `e2e/steps-flw-mec-07.spec.ts`.
- **Built so (TASK-204):**
  - `engine/step-context.ts` holds what every step action shares: the step errors (re-exported by `step-service.ts`), `lockStep`, `stepItemOf`, `actionTime`, `assertAfterLastEvent`, `assertModuleAvailable` and `startSpkIfActive`;
  - a step whose module has no code is refused (403, "The module of this step is not available yet.") before any state check, so that sentence still wins over "Press Start before you submit this step.";
  - `StepGateway` gains `readSpk` and `readSteps`, the same rows without a lock, for the step page (`GET`), so a read never queues a writer;
  - `core/steps/step-time-view.ts` (`timeEventView`) maps an event for SPKDetail and the correction answer; an entered start is never "recorded later" (found by the FLW-MEC-07 E2E);
  - `infra/db/step-time-events.ts` holds `insertOpenEvents`, `readStepEvents` and `readStepTimeFacts`, used by the engine and the SPK gateways;
  - the allowedActions contract helper accepts a list of refusal statuses; the step record type passes `[403, 409]`, because a state conflict of a step action is 409 (review 5);
  - the integration tests run with `TZ=UTC` (as CI), so raw `pg` fixtures and Drizzle read TIMESTAMP columns alike; the harness `engine.at(clock, time)` moves the fake clock and signs the accounts in again;
  - the pause and start earlier reasons live in `@bmi/shared` `schemas/step-time.ts` (not `enums/`, which mirrors §9.1 enum types); `PersonSchema` moved to `schemas/person.ts`; the kit `Icon` gains `play` and `pause`;
  - "I started earlier" counts back from the server time now: the page keeps the server clock offset of its last response (final review), never the time it loaded;
  - the web tests named in the list above are `step-page.test.tsx` (step page, PauseStep and StartEarlier together), `correct-step-time.test.tsx`, `spk-detail.test.tsx` and `lib/steps-api.test.ts`.

### 5.29 Verify and Return with attempts: approved design note (REQ-ENG-005, REQ-ENG-007, REQ-ENG-010, REQ-ENG-015, BR-03, T12, DEC-87, DEC-154, DEC-155)

Critical tier (§8.4, area ENG). Reviewed before code under ADR-0002: an independent agent review in a separate session (`ecc:architect`, verdict "approve with changes", 1 blocking, 8 should-fix, 7 nits) and the product owner, who approved the note with every finding (DEC-155). The review is recorded in `specs/evidence/TASK-205.tdd.md`; review numbers in brackets in "Review changes" below, which win over any line above them. No migration: every column exists (`verified_by`, `verified_at`, `self_verified`, `return_note`, `attempt_no` on `spk_assignments`; `Return` and `Verify` in `step_time_events.event`), and the freeze trigger of 0015 leaves these lifecycle columns writable.

- **Shared (`@bmi/shared`):**
  - `STEP_ACTIONS` gains `verify` and `return`;
  - `StepVerifyRequestSchema` (strict) `{ note?: string }`, trimmed, 1 to 500 characters when given; `StepReturnRequestSchema` (strict) `{ note: string }`, trimmed, 1 to 500 characters, "Write a note to return the step." (AC-ENG-005);
  - `SpkDetailStepSchema` gains `selfVerified`, `returnCount` (= `attempt_no − 1`, REQ-ENG-015 "each step keeps its number of returns") and `returned` (true while the step is Open or In_Progress in an attempt after a Return);
  - `StepWorkspaceSchema.step` gains `verifierRole`, `previous: { sequenceNo, name } | null` (StepLocked: "Waits for step 2 Part Purchase") and `returned: { by: Person, at, note } | null` (the Return event of the current attempt, while the step is Open or In_Progress);
  - `StepVerificationSchema` (StepVerify): the SPK head, the step (id, sequence, step count, name, status, attempt, tracks work time), `submitted: { by: Person, at, onBehalfOf } | null` (the last Submit event), `times: { workedSeconds, pausedSeconds, pauseReasons: PauseReason[] } | null` (null when the module does not track work time, REQ-ENG-017), `slots: { slot: AttachmentType, files: StoredFile[] }[]` in the §9.1 order of `attachment_t`, `allowedActions` and `verifyRefusal: string | null` (the policy sentence when Verify is refused, so the button shows disabled with its reason, C-18 pattern).
- **Policies (`core/steps/step-policies.ts`, DEC-93):**
  - `StepItem` gains `executedBy: number | null`;
  - `verifyConflict(item)` (409, checked before `assertAllowed` and the first rule of both actions): the SPK not In_Progress or Pending_Verification is "The steps of this SPK cannot be verified now." (Pending_Amendment included, DEC-154); a Verified step is "This step is already verified."; any other non-Submitted step is "This step is not submitted.";
  - `verify`: `anyOf: ['step.verify']`, rules `verifyConflict`, then `notOwnWork(executedBy, "You submitted this step, so you cannot verify it.")` (BR-03, REQ-ENG-007: the last attempt's submitter only, DEC-154; passes in Setup mode, where `isSelfDecision` marks it); no executor, module or assignee rule;
  - `return`: `anyOf: ['step.verify']`, rule `verifyConflict` only (the executor may return its own step, DEC-154);
  - `verifier_role` is information only (DEC-154).
- **Engine (`engine/step-verify-service.ts`, `StepVerifyService`), each under an Idempotency-Key in one transaction, `lockStep` (SPK, then steps), its conflict as 409, then `assertAllowed`:**
  - `verify(actor, spkId, stepId, { note? }, key)`: `transition(STEP_MACHINE, 'Submitted', 'Verify')`; `markVerified(stepId, { by, at: now, selfVerified })` with `selfVerified = isSelfDecision(actor, executedBy)`; the Verify event (current attempt, actor, `note`); audit `step_verify` (before and after the status, `selfVerified`, the note). The SPK does not move (T13 is TASK-210). No notice (the REQ-NTF-005 matrix has none).
  - `return(actor, spkId, stepId, { note }, key)`: `transition(…, 'Submitted', 'Return')` = Open; `markReturned(stepId, { note })`: status Open, `attempt_no + 1`, `return_note`, `started_at` NULL, `start_entered` false (the next attempt needs Start again, REQ-ENG-015); `opened_at`, `submitted_at`, `executed_by`, the assignee and the cached times stay; the Return event of the new attempt (`attempt_no` = the new number, actor, `note`), which is that attempt's start, so the time from the Return to the next Start counts as waiting to start (`stepDurations` already reads it, §5.28); later steps are untouched (REQ-ENG-005). T12: an SPK in Pending_Verification moves to In_Progress through `transition(SPK_MACHINE, …, 'StepReturned')` with `moveSpk` at the locked version and an audit record `step_returned` on the SPK. The notice "Step returned" (REQ-NTF-005) to `executed_by` (the executor of the step), kind Step, link `/spk/:id/steps/:stepId`, dedupe `spk:<id>:step:<stepId>:returned:a<newAttempt>`. Audit `step_return` (before and after the status and attempt, the note).
  - After a Return the step is a normal Open step: Start (or Start earlier from the Return time), Pause, Resume and Submit run as in §5.28; the submit opens nothing (the next step is not Locked) and runs T11 again when no step is left to do; `worked_seconds` and `paused_seconds` sum every attempt.
  - `verification(actor, spkId, stepId)` (read, no lock: `readSpk`, `readSteps`): the `StepVerification` above; `spk.view` (Approvers and verifiers both look at evidence, DEC-33); a step with no Submit event yet has `submitted: null`.
- **Port (`ports/engine.ts`, Drizzle in `infra/db/engine-gateways.ts`):**
  - `EngineStepRow` gains `returnNote`, `verifierRole`;
  - `StepGateway` gains `markVerified`, `markReturned` and `attachments(stepId)`: the step's `spk_attachments` rows that are not deleted, joined to `stored_files` on `storage_key = file_url`, as `{ slot, fileId }` by slot then id;
  - a narrow port `FileViews` (`ports/files.ts`: `views(fileIds): Promise<StoredFile[]>`, the same mapping and signed links as `FileService.view`), implemented by `FileService` and injected into `StepVerifyService`, so the engine never imports `core/files` or `infra/`. An attached file is shown to every reader of the step, not only its uploader (REQ-FUP-016).
- **Routes (`http/spks/steps.controller.ts`, `@ApiContract`):** `GET /spks/:id/steps/:stepId/verification` (`spk.view`); `POST …/verify` and `POST …/return` (`step.verify`, Idempotency-Key, the bodies above), each returning the SPK detail's step list item (`SpkDetailStep`) with the SPK status and version; 400 for a body refused, 403 for a refused action (BR-03 sentence included), 404 for an unknown SPK or step, 409 for the conflicts above. The step workspace (`GET /spks/:id/steps/:stepId`) gains the fields above. `pnpm gen:client`.
- **SPK detail (`core/spk`, `SpkGateway.detail`):** each step's `selfVerified`, `returnCount`, `returned` and the new actions; `timeEvents` carry Verify and Return with their note (not correctable).
- **Web:**
  - **StepCard (SPKDetail and SPKDetailVerify):** Verify and Return when the step lists them, Return leading to StepVerify with the note focused (`/spk/:id/steps/:stepId/verify?focus=note`); View step (`btn ghost`) on every card without Open step (DEC-154); the line of a Verified step names "verified by X" or "self-verified by X"; a returned Open step shows the pill Returned (SM-STEP "Open, shown as Returned") and "Returned · waiting to start since HH:MM:SS".
  - **SPKDetailVerify** is SPKDetail while the SPK is Pending_Verification: the step cards in the SPKDetailVerify style (module name, "Submitted by X HH:MM:SS" or "Verified by X"), no StepTracker or Context card, the ApprovalBlock on the right (ui.md 7.4); the Completion card waits for TASK-210, the SPK document for TASK-212 (DEC-154); tabs Steps and History as on SPKDetail.
  - **StepVerify** (`/spk/[id]/steps/[stepId]/verify`, `components/steps/StepVerify.tsx`): crumb "SPK number · Step n of N", title "Verify <module>", the status pill; left card "Submitted by X · HH:MM:SS" with Working time and Paused (HH:MM:SS, "· reasons") for a tracked module, then the thumbnails by slot, each opening `PhotoViewer` with `{ step, slot }` (C-29, previous and next within the step's files); "No photos or invoices." when none; right card Decision: "Note (required to return)", Return to executor (danger) and Verify (primary) from `allowedActions`, Verify disabled with `verifyRefusal` under it; Return without a note shows "Write a note to return the step." before sending; both return to `/spk/:id`. Open trail on map waits for the Mobilisasi task.
  - **Step page (`StepPage.tsx`):** a Locked step shows StepLocked (Back to SPK; the locked step card "Waits for step n−1 <name> to be submitted", or "Waits for the SPK approval" for step 1; the lock note "This step opens when … You get a notification."; the card Executor and verifier: Executed by the executor roles, Verified by the verifier role); a returned step shows the StepReturned note "Returned by <name> · YYYY-MM-DD HH:MM:SS: <note>" above the head, and Submit reads "Submit step again" (C-18); every other control stays as in §5.28; the module content, Save draft, Release step, the team switch and Raise change request wait for their tasks (DEC-154).
  - **PhotoViewer:** unchanged API (it already takes `{ step, slot }`); regression-checked with files from StepVerify.
  - **History tab:** "Verified step n <module>" (": note" when given), "Self-verified step n …", "Returned step n <module>: note".
- **Seeds:** the e2e seed gains an In_Progress SPK with a dummy step Submitted by a Mechanic, one Ready photo in storage attached through `spk_attachments` (Repair_Photo), and a second Open step, for FLW-PLN-05 and FLW-MEC-04; the trial seed is unchanged.
- **Tests RED first, titles starting with their ID:**
  - unit `step-policies.spec.ts`: verify and return in every SPK and step state (409), without `step.verify` (403), BR-03 Live (403) and Setup (allowed), the executor returning its own step;
  - unit `step-time.spec.ts`: waiting to start counted from the Return (REQ-ENG-015), worked and paused summed over two attempts;
  - integration `test/integration/engine/step-verify.test.ts` on real transactions: AC-ENG-004 (a Mechanic who executed the step is refused; the System Admin who submitted is refused while Live and Self-verified in Setup); AC-ENG-005 (no note 400; with a note the workspace shows it, attempt 2, Start needed again); Verify stamps and the Verify event with its note; Return keeps later steps as they are; T12 from Pending_Verification; resubmit after a Return runs T11 again; Pending_Amendment refuses both (409); verify and return in parallel (one 200, one 409); a replay with the same key; the notice to the executor; the audit records; the verification read with attachments by slot; the allowedActions contract for both actions;
  - web `step-verify.test.tsx`, `step-page.test.tsx` (StepLocked, StepReturned), `spk-detail.test.tsx` (Verify, Return, View step, the SPKDetailVerify cards, History texts), PhotoViewer regression;
  - e2e `e2e/steps-flw-pln-05.spec.ts` and `e2e/steps-flw-mec-04.spec.ts`.
- **Not here:** request and approval of completion (TASK-210); step banner and times on the cards (TASK-211); Skip (P1); the reversal verification (TASK-308); the Part Check verify screen (its module task); the push channel of "Step returned" (R1 step 7; this task writes the in-app notice).
- **Review changes (DEC-155):**
  - **[1] Module verify hook:** `ModuleContract` gains optional `onVerify?(ctx: VerifyContext, gateways: G): Promise<void>`, with `VerifyContext` = the submit context plus `verifiedBy`, `selfVerified` and `note`; `hooksOf(code)` gains `verify(ctx)` (a no-op when the module declares none). `StepVerifyService.verify` calls it after `markVerified` and the Verify event and before the audit, on the same transaction; a throw rolls the verify back. Rows a hook locks come after the SPK and its steps. Verify of a step whose module has no code is 403 `moduleNotAvailable` (`assertModuleAvailable`, as submit); Return needs no hook and stays allowed. The dummy module records the calls, so the integration test proves one call inside the transaction and none on Return or a refused verify. The contract suite asserts each module's `onVerify` is a function or absent.
  - **[2] Return notice:** to `assigned_to`, and to `executed_by` when different, one notice each (dedupe `spk:<id>:step:<stepId>:returned:a<newAttempt>` per recipient).
  - **[3] Columns on Return:** `submitted_at` becomes NULL (attempt n's time stays in its Submit event); `executed_by` stays and means "the submitter of the last submitted attempt" (the next submit overwrites it before anyone can verify); `return_note` is written for §9 and the list, while StepReturned and History read the Return event's note; the cached times keep the submitted attempts until the next submit recounts them.
  - **[4] AC-ENG-004 test:** grants `step.verify` to the Mechanic role in the test, then expects 403 with "You submitted this step, so you cannot verify it."; a second case without the capability expects the plain 403; the submitter of an earlier attempt may verify a later attempt submitted by someone else.
  - **[5] Attached files:** `FileGateway.findByIds(ids)`; `FileService.views(fileIds)` implements `FileViews`, returns only files with `attached_at` set, without the uploader check, through the existing `view` mapping. Authorisation stays in the engine (`spk.view` and the attachment row of that step). Fixtures and the e2e seed set `attached_at` and `file_url = storage_key`. Tests: a Planner who did not upload sees the thumbnail; a file of another step is not returned.
  - **[6] Attachments read:** `spk_attachments` has no soft delete, so no `deleted_at` filter; filter by `spk_id` and `assignment_id`; inner join on `storage_key = file_url`, and an attachment with no file row is logged as a warning; sorted by the §9.1 `attachment_t` order, then id.
  - **[7] Times:** `times: { attemptNo, workedSeconds, pausedSeconds, pauseReasons, totalWorkedSeconds, totalPausedSeconds } | null`; the attempt figures from the submitted attempt in `stepDurations(...).attempts`, the reasons from its Pauses, all from effective (corrected) times, never the cached columns; StepVerify shows the attempt figures, and the totals too when `attemptNo > 1`.
  - **[8] Response and step items:** `StepDecisionResponseSchema = { spk: { id, status, version }, step: SpkDetailStep }` names the verify and return response. `SpkStepRow` and `SpkGateway.detail` gain `executedBy`, so `stepOf` in `core/spk/spk-list-service.ts` and `stepItemOf` in the engine judge the same item; the allowedActions contract runs through both builders, for the submitter and another verifier, in Live and in Setup.
  - **[9] PhotoViewer and tests:** PhotoViewer gains `slotOf?(file): string`, so each file shows its own slot while previous and next walk every file of the step (C-29); the fixed `context.slot` stays for the other callers. StepVerify passes no `onRemove`. Added tests: the last step submitted while an earlier step is returned (no T11; the earlier resubmit runs it); Start earlier in attempt 2 before the Return refused; correction neighbours around the Return refused both ways; the resubmit notice "Step submitted" again (`a2`); `returnCount` 1 and `returned` true, then false after the resubmit; verify of a Skipped, Locked and Open step 409.
  - **[10]** `verifyRefusal` is set only when L1 passes; the Decision card is hidden when the actor lacks `step.verify`. **[11]** A Verify note blank after trimming counts as absent (preprocess), not 400. **[12]** The service methods are `verify` and `returnStep`. **[13]** A dependency-cruiser rule: `engine/` imports from `core/` only `iam`, `idempotency` and `steps`. **[14]** Waiting for verification of attempt n runs from its Submit to its Verify or to the Return stamped attempt n+1 (for TASK-211 and REQ-RPT-005). **[15]** "Self-verified step n" reads `spk_assignments.self_verified` (one Verify per step); `startEarlierRefusal`'s sentence becomes "A step cannot start before it opened or was returned.". **[16]** The step page serves every step of an SPK the reader may view, a Draft or Pending_Approval one included (step 1 then says "Waits for the SPK approval").

### 5.30 Assign, reassign, claim and release a step: approved design note (REQ-ENG-011, AC-ENG-006, BR-03, DEC-58, DEC-59, DEC-140, DEC-153, DEC-156, DEC-157, DEC-158)

Critical tier (§8.4, area ENG). Reviewed before code under ADR-0002: an independent agent review in a separate session (`ecc:architect`, verdict "approve with changes", 0 blocking, 6 should-fix, 8 nits) and the product owner, who approved the note with every finding (DEC-157). The review is recorded in `specs/evidence/TASK-206.tdd.md`; review numbers in brackets in "Review changes" below, which win over any line above them. No migration and no §3 or §9 change: `assigned_to` and `claimed_at` exist on `spk_assignments` and are lifecycle columns, so the freeze trigger of 0015 leaves them writable; `step.assign` is in the catalogue (Planner X, System Admin X, migration 0004). Plan: `docs/superpowers/plans/2026-12-05-task206-assign-step.md`.

- **Meaning of the columns (DEC-156):** `assigned_to` is the step's holder, NULL when unassigned; `claimed_at` is when the current holder got it, by a claim or an assignment (written together with `assigned_to`, cleared together on a release). The draft belongs to the step (a module keys its draft by `spk_assignments.id`, never by user), so assign, reassign and release write only these two columns and `updated_at`; no other column, no time event and no attachment changes (DEC-59).
- **Claim (DEC-156):** an unassigned step is claimed by the actor of its first action: Start and Start earlier (already, `markStarted`), the first action of a module without work time (`markInProgress`), Submit (`markSubmitted`), and now Pause and Resume (a new `StepGateway.claim(stepId, claim)` in `pauseOrResumeIn`, used only when `assignedTo` is NULL). Reading the step page (`GET /spks/:id/steps/:stepId`) never claims. The claim needs no new policy: `isAssignee` already passes an unassigned step for every executor (DEC-153).
- **Shared (`@bmi/shared`):**
  - `STEP_ACTIONS` gains `assign` and `release`;
  - `StepAssignRequestSchema` (strict): `{ userId: positive int, reason?: string, expectedAssigneeId: positive int | null }`, the reason trimmed, blank counted as absent (as the Verify note, DEC-155 [11]), at most 500 characters; `expectedAssigneeId` is the assignee the dialog showed (the optimistic check of NFR-03: `spk_assignments` has no `version`, and `spks.version` moves with every T7 and approval, so it would refuse for unrelated changes);
  - `StepReleaseRequestSchema` (strict): `{ reason: string }`, trimmed, 1 to 500 characters, "Write a reason to release the step.";
  - `StepAssigneesSchema`: `{ users: { id, name, role }[], assignee: { id, name, role } | null }` (DEC-158: the holder as read with the list; the dialog sends its id as `expectedAssigneeId`);
  - `ASSIGNABLE_STEP: AsgStatus[] = ['Locked', 'Open', 'In_Progress']`.
- **Policies (`core/steps/step-policies.ts`, DEC-93):**
  - `assignConflict(item)` (409, checked before `assertAllowed` and the first rule): the SPK not Active or In_Progress is "The steps of this SPK cannot be assigned now." (Pending_Amendment included, T8); a step not in `ASSIGNABLE_STEP` is "This step can no longer be assigned.";
  - `assign`: `anyOf: ['step.assign']`, rule `assignConflict` only; no executor or module rule for the Planner (the module capability concerns doing the work, not naming who does it); a step whose module has no code may still be assigned;
  - `releaseConflict(item)` (409): `submitConflict`'s SPK rule ("The steps of this SPK cannot be submitted now."); a step not Open or In_Progress is "This step can no longer be released."; no assignee is "This step is not assigned."; In_Progress and not paused is "Pause the step before you release it.";
  - `release`: `anyOf: executeCodes`, rules `releaseConflict`, `holdsModuleCapability`, `isHolder` (403 "Only the assignee of this step may release it.": `assignedTo === actor.user.id`, or the System Admin, RL-3; one shared predicate `passesHolderCheck` beside `passesAssigneeCheck`, which passes an unassigned step and so cannot serve);
  - both actions join the table that builds SPKDetail's and the step page's `allowedActions`; the contract test runs over them (refusal statuses `[403, 409]`).
- **Engine (`engine/step-assign-service.ts`, `StepAssignService`), each under an Idempotency-Key in one transaction, `lockStep` (SPK, then steps), the conflict as 409, then `assertAllowed`:**
  - `assignees(actor, spkId, stepId)` (read, no lock: `readSpk`, `readSteps`; needs `assign` allowed on the step, else 403): the active users (`is_active`, not soft-deleted) whose role is one of the step's `executor_roles` or `System_Admin` (DEC-156, RL-3), without the current assignee, by role in `executor_roles` order with the System Admin last, then name;
  - `assign(actor, spkId, stepId, { userId, reason?, expectedAssigneeId }, key)`:
    1. `step.assignedTo !== expectedAssigneeId` is 409 "This step was assigned to someone else meanwhile. Reload the SPK." (two Planners at once: the second waits on the SPK lock, then gets this);
    2. the target is read inside the transaction (`StepGateway.assignee(userId)`: id, name, role, active); not found, inactive or soft-deleted, or a role outside `executor_roles` and not the System Admin, is 400 "Pick an active user who can execute this step."; the target equal to the current assignee is 400 "This step is already assigned to <name>."; a step with an assignee and no reason is 400 "Write a reason to reassign the step." (AC-ENG-006);
    3. `StepGateway.setAssignee(stepId, { userId, at: now })`: `assigned_to`, `claimed_at = now`;
    4. audit (entity `spk_assignment`, area SPK): `step_assign` for a first assignment, `step_reassign` for a reassignment, before and after `{ assignedTo: { id, name } | null }`, the reason;
    5. notices (REQ-NTF-005 "Step assigned", kind Step): to the new assignee "SPK-… step n <module> is assigned to you" (link `/spk/:id/steps/:stepId`, dedupe `spk:<id>:step:<stepId>:assign:<auditId>`); on a reassign also to the previous assignee "SPK-… step n <module> is now assigned to <name>" with the reason (link `/spk/:id`); no notice to the actor when the actor is one of them;
    6. returns `StepDecisionResponse` (`{ spk: { id, status, version }, step: SpkDetailStep }`, DEC-155 [8]).
  - `release(actor, spkId, stepId, { reason }, key)`: `releaseConflict`, `assertAllowed`; `StepGateway.setAssignee(stepId, null)` (`assigned_to` and `claimed_at` NULL); audit `step_release` (before the assignee, after null, the reason); the notice "SPK-… step n <module> was released" with the reason and the releaser's name to every active Planner (`notifications.activeUsersWithRoles(['Planner'])`, the releaser left out, DEC-59), link `/spk/:id`, dedupe `spk:<id>:step:<stepId>:release:<auditId>`; returns the step workspace (`StepWorkspaceResponse`).
  - A paused released step is resumed by the next executor, whose Resume claims it; the pause interval runs on, so no time is lost or invented.
- **Port (`ports/engine.ts`, Drizzle in `infra/db/engine-gateways.ts`):** `StepGateway` gains `claim(stepId, claim: Claim)`, `setAssignee(stepId, { userId, at } | null)`, `assignee(userId): { id, name, role, active } | null` and `assignees(roles): { id, name, role }[]`; `audit.write` returns the audit id (as it already does, or gains it).
- **Cancel notice (DEC-140, DEC-156, `core/spk`):** `SpkGateway.stepPeople(spkId)` returns the distinct non-NULL `assigned_to` and `executed_by` of the SPK's steps; `SpkService.approverCancel` sends the same "SPK-… was cancelled" notice (kind Approval, the reason as body, link `/spk/:id`) to them, the creator's notice unchanged, every person once (the creator and the actor left out of this list), dedupe `spk:<id>:cancel` per recipient as today.
- **Routes (`http/spks/steps.controller.ts`, `@ApiContract`):** `GET /spks/:id/steps/:stepId/assignees` (`step.assign`); `POST …/assign` (`step.assign`, Idempotency-Key, `StepAssignRequest`); `POST …/release` (`ModuleExecuteGuard`, Idempotency-Key, `StepReleaseRequest`). 400 for a body or target refused, 403 for a refused action, 404 for an unknown SPK or step, 409 for the conflicts above. `pnpm gen:client`; `check:client` passes.
- **SPK detail and step page:** `SpkDetailStep` already carries `assignee` and `allowedActions`; they now list `assign` and `release`. The step page shows a step held by someone else read only with "Assigned to <name>" (TASK-204); after a release it is open to every executor again.
- **Web:**
  - **StepCard (SPKDetail):** `Assign` (`btn`, user icon) when the step lists `assign` and has no assignee, `Reassign` when it has one, before Open step or View step (DEC-156, the corrected SPKDetail artboard); the card line keeps naming the assignee.
  - **AssignStep dialog** (`components/spk/AssignStepDialog.tsx`, the AssignStep artboard): title "Assign step n <module>" (or "Reassign …"), "Assign to" select from `GET …/assignees` (role then name), "Reason (needed to reassign)" textarea, the muted line "The user is notified.", Cancel and Assign (BusyButton); Assign stays disabled until a user is picked; a reassign without a reason shows "Write a reason to reassign the step." before sending; a 409 shows its sentence and reloads the SPK; on success SPKDetail reloads.
  - **ReleaseStep dialog** (`components/steps/ReleaseStepDialog.tsx`, the ReleaseStep artboard): "Release this step?", "The step becomes unassigned and your draft stays on it.", Reason (required, "Write a reason to release the step."), Cancel and Release step (danger). `Release step` (`btn ghost`) at the right end of the step page's time bar when the workspace lists `release`; after the release the page goes to `/spk/:id`. A running step shows no Release step (the policy refuses it), so the executor pauses first.
  - Nothing else of the AssignStep and ReleaseStep artboards' background is built here (the module forms, Raise change request, team switch: their tasks).
- **MechanicMobileHome (TASK-712):** this task provides `assigned_to` and the claim rules the "My steps" list will read (steps assigned to me, and unassigned Open steps of my role); no phone screen or list route here.
- **Seeds:** the e2e seed gains a second Mechanic (`dedi@e2e.test`, "Dedi E2E") and an Active SPK "Assign me" with an Open unassigned dummy step; the trial seed is unchanged.
- **Tests RED first, titles starting with their ID:**
  - unit `step-policies.spec.ts`: assign and release in every SPK and step state (409), without `step.assign` (403), release by another executor (403), by the System Admin, of a running step (409), of an unassigned step (409);
  - integration `test/integration/engine/step-assign.test.ts`: AC-ENG-006 (Agus starts the unassigned step and holds it, Dedi's workspace is read only with Agus and Dedi's Start is 403 "This step is assigned to Agus…"; the Planner reassigns to Dedi with a reason, both are notified, Dedi may then act); opening the step page claims nothing; the assignee list (executor roles and the System Admin, active only, without the current assignee); assign a Locked step, which then opens on the previous submit with the open notice to its assignee; a first assign without a reason; a reassign without a reason (400); a target outside the roles, inactive, or the same assignee (400); a stale `expectedAssigneeId` (409); two assigns in parallel (one 200, one 409); Pending_Amendment and a Submitted step (409); a reassign changes only `assigned_to`, `claimed_at` and `updated_at` (row snapshot) and no time event (DEC-59); release of an Open step, the Planners notified and not the releaser; release of a running step (409) and of a paused one, then another executor's Resume claims it; release by another executor (403); a replay with the same key; the audit records; the cancel notice to the assignees and last submitters once each, never to the actor; the allowedActions contract for both actions;
  - web `assign-step-dialog.test.tsx`, `release-step-dialog.test.tsx`, `spk-detail.test.tsx` (Assign and Reassign on the cards), `step-page.test.tsx` (Release step shown and hidden);
  - e2e `e2e/steps-flw-pln-09.spec.ts`: Agus starts the step of "Assign me"; Dedi sees it read only with Agus; the Planner reassigns it to Dedi with a reason; Dedi pauses and releases it with a reason; the Planner sees it unassigned with the release notice.
- **Not here:** the assignment rows on the History tab (no requirement; the audit log keeps them); per-line claims of a Stock step with Purchase lines (REQ-STK-010, TASK-307); the phone list (TASK-712); the module drafts (each module task, DEC-156); the push channel of these notices (R1 step 7).
- **Review changes (DEC-157):**
  - **[1] Release without work time:** `releaseConflict` refuses "Pause the step before you release it." only for `status === 'In_Progress' && tracksWorkTime && !paused`; an In_Progress step of a module without work time may be released at any time. The step page shows Release step in its action row when it has no time bar. Unit and integration tests with the test-only untracked module.
  - **[2] Notice keys:** `AuditGateway.write` returns `Promise<number>` (`.returning({ id })` in `DrizzleAuditGateway`; every fake updated; callers may ignore it); the keys are `spk:<id>:step:<stepId>:assign:<auditId>` and `…:release:<auditId>`. Test: A→B→A→B notifies B twice.
  - **[3] Capability in the list:** `assignees` and the assign target need the role in `executor_roles` or `System_Admin` **and** the step's `executeCapability` in the user's effective capability set (`role_permissions`); a module without code: the role alone. `StepGateway.assignees(roles, capability | null)` and `assignee(userId, capability | null)` join `role_permissions`. Test: with the Mechanic's module capability off, Dedi is not listed and assigning him is 400.
  - **[4] Concurrency tests** on real transactions: assign with Start on an unassigned step; release with Resume (at most one Resume event); assign with release; approver cancel with assign.
  - **[5] Sentences and order:** `STEP_MESSAGES` gains `notReleasable` ("The steps of this SPK cannot be released now."), `notAssignable` ("The steps of this SPK cannot be assigned now."), `assignClosed`, `releaseClosed`, `notAssigned`, `pauseBeforeRelease`, `notHolder`; `release` runs `assertModuleAvailable`, then `releaseConflict` (409), then `assertAllowed`, as Start, Pause and Resume; `assign` keeps no module check.
  - **[6] Claim trace:** `StepGateway.claim(stepId, { userId, at: time.at })` in `pauseOrResumeIn` uses the action's effective time; every action that claims (Start, Start earlier, first action, Pause, Resume, Submit) adds `assignedTo: { before: null, after: { id, name } }` to its own audit record. Test: a Resume of a released step records the claim in `step_resume` with `claimed_at` = the Resume's `at`.
  - **[7]** `GET …/assignees`: `step.assign` (403) and `assignConflict` (409) checked separately. **[8]** `stepPeople` returns only active, not soft-deleted users; the previous-assignee notice is skipped for an inactive user; a cancel test with an inactive assignee. **[9]** A reassigned running step keeps its Start and clock (no Pause or Resume written); the AC-ENG-006 test asserts Agus's Pause is then 403 and Dedi's 200. **[10]** A claim sends no notice (the claimer is the only recipient). **[11]** The plan is committed with the code. **[12]** The target user row is read `FOR SHARE`, after the SPK and steps. **[13]** (DEC-157) A System Admin's release notifies only the Planners; the audit record keeps the holder in `before`. **[14]** One builder for the `SpkDetailStep` of `StepDecisionResponse`: the verify service's builder moves to `engine/step-context.ts` and serves verify, return and assign.

### 5.31 Step composer in Create SPK: design note after the ADR-0002 review (REQ-SPK-004, REQ-SPK-017, REQ-REG-001, REQ-REG-004, AC-SPK-003, AC-REG-001, AC-REG-002, AC-REG-004, DEC-85, DEC-149, DEC-159, DEC-160)

Critical tier (§8.4, area REG). Reviewed before code under ADR-0002: an independent agent review in a separate session (verdict "approve with changes", 2 blocking, 9 should-fix, 9 nits, every one folded in under Review changes) and the product owner (DEC-160). The review is recorded in `specs/evidence/TASK-207.tdd.md`. No §3 change. §9.6 gains `assignment_modules.icon` (DEC-159). The freeze trigger of 0015 already allows inserting and deleting the steps of a Draft or Rejected SPK.

- **What the composer builds now (DEC-159):** the palette of offered modules, adding a step by drag or with the palette's Add button, drop zones between steps while dragging, Move up, Move down, Remove (C-30), and under each step card its executor roles, Verified by, Optional, the module's step options (`config_schema.fields`) and the free fields of its creation section (`creation_schema.fields`). The lists of a creation section (`creation_schema.lists`) and the two REQ-REG-004 checks that name a module come with the module tasks (TASK-306, 309, 403, 507, 508, 603), declared through the registry row; nothing in the form, the checks or the server names a module (static checks of §5.26 unchanged). Start from preset and Save as preset stay with TASK-208.
- **Migration `0018_assignment_modules_icon.sql`:** `ALTER TABLE assignment_modules ADD COLUMN icon VARCHAR(40)`. Drizzle gains `icon` (D-12 drift). `ModuleRowSchema` gains `icon: string (^[a-z][a-z0-9-]{0,39}$) | null`; the dummy row has `icon: null`; the harness and the e2e seed write it from `dummy.row` (the contract suite already compares the stored row with `row`). The web shows the kit icon of that name, a generic icon (`route`) when the name is NULL or not in the kit.
- **Step details in `step_config` (DEC-159):** `StepConfigSchema = { options: Record<key, value>, details: Record<key, value> }`, value `string | number | boolean`, both keys defaulting to `{}`, so the existing `'{}'` rows of the seeds and tests read as empty. `options` follows `config_schema.fields`, `details` follows `creation_schema.fields`. A module still parses its frozen `step_config` with its own schema (DEC-149); TASK-306 decides where its creation lists live (`spk_parts` per step or `step_config`) by its DEC.
- **Shared (`@bmi/shared`):**
  - `registry/composer.ts`: `ComposerStepSchema` (strict) `{ module: code, executorRoles: Role[] (at least one, distinct), verifierRole: 'Planner' | 'System_Admin', isOptional: boolean, options, details }`; `ComposerModuleSchema` = the row without scope rules and completion section, plus `offered`.
  - `stepValuesProblem(fields, values)`: a key not among the fields, a value of the wrong type (a number field takes a finite number, a select one of its options), each as one sentence; a blank string counts as no value.
  - `composerChecks({ vehicleInactive, steps, modules })` returns `{ key, level: 'ok' | 'error' | 'warning', sentence, stepNo? }[]`, in this order: "Vehicle is not Inactive" (error when it is, REQ-SPK-013); "Add at least one step" (AC-REG-001, REQ-REG-004); "Every step has an executor role" (error naming the step without one); for each step whose module has a creation section with `required`, "Step n needs its details" when the section is empty (no list has a line, which today is always the case for a list, and no field has a value; AC-SPK-003, REQ-SPK-004); "Step n needs <label>" for a field with `required` and no value. A check with no problem is shown `ok` with its general sentence, as on the artboard. One function: the Checks panel shows it live, the server runs it at submit. `canSubmit(checks)` is true when no check is an error; a warning never blocks (REQ-REG-004).
  - `SpkRequestSchema` and `SpkUpdateRequestSchema` gain `steps: ComposerStep[]` (at most 50); `SpkSchema` gains `steps: (ComposerStep & { sequenceNo })[]`; `SpkFormOptionsResponseSchema` gains `modules: ComposerModule[]` in palette order (every row, so a saved step of a module that has since been deactivated still renders; the palette shows the `offered` ones).
- **Server (`core/spk/spk-service.ts`, behind ports):**
  - `SpkGateways` gains `steps` (`ports/spks.ts`, `SpkStepGateway`: `list(spkId)` the saved steps by `sequence_no`; `replace(spkId, steps)`: delete the SPK's rows, insert the new ones 1 to n, in one statement each) and `modules` (`holdForUse(codes)` of §5.26, `FOR SHARE` in id order, and `rows()` for the options list without open SPKs, TASK-215 minor 6). `SpkService` receives `ModuleCatalog` for `isImplemented`.
  - The offerable check moves to `core/registry/offerable.ts` (`assertOfferable(rows, codes, catalog)`, pure, same sentence "This module is not available for new steps."), called by `RegistryService.assertOfferable` and by `SpkService`, so `core` does not import the engine (CI rule `core-never-imports-the-engine`).
  - **Validation of a step list (400, one sentence):** each module exists (404 sentence of §5.26 as 400 here: "Choose the module from the palette."), its `executorRoles` are a subset of the module's (the §5.26 rule TASK-207 adds), `verifierRole` Planner or System Admin, `options` and `details` pass `stepValuesProblem` against the row. No completeness check at save (C-15: Save draft saves what is typed without the submit checks).
  - **New use (REQ-REG-005, DEC-149):** for each module, the number of its steps in the request above the number already saved for the SPK must be offerable, so a draft keeps a saved step of a module deactivated since, and adds no new one.
  - `create(actor, request, key)` (T1) and `update(actor, id, request, key)` (C-15) run under `runIdempotent` (NFR-01) in one transaction: lock the SPK (update), the `edit` policy, the version (NFR-03, 409), the vehicle (REQ-SPK-013), the step list, the module rows held `FOR SHARE` (lock order: SPK, then module rows, as §5.26), then the fields, then `steps.replace` only when the list differs from the saved one (so a fields-only save keeps the step ids), then one audit record `create` or `update` whose before and after carry `steps` (module, roles, verifier, optional, options, details).
  - `submit(actor, id, request, key)` (T2, T5) under `runIdempotent`: after the policy and before the status change, `composerChecks` on the saved steps and their rows; the first error refuses with its sentence (403, as `noStep` today, through `ActionRefusedError`).
  - `get` and the create, update and submit responses return the saved steps; `options` returns the module rows.
  - TX-02 asks the approval for "the step checks of REQ-REG-004": the steps are frozen from Pending_Approval (trigger 0015) and checked at submit, so approval adds no second check (to confirm in the review).
- **Routes (`http/spks/spks.controller.ts`, `@ApiContract`):** `POST /spks`, `PATCH /spks/:id` and `POST /spks/:id/submit` gain the `Idempotency-Key` header (the web client sends a new key per click and the same key on a retry); bodies and responses as above; `pnpm gen:client`.
- **Web (`components/spk/`):**
  - `StepComposer.tsx` (Steps card) with `StepCard.tsx`, `ModulePalette.tsx` (Modules card) and `ChecksPanel.tsx` (Checks card), laid out as the artboard: the SPK card and Steps on the left, Modules and Checks on the right; the composer is a controlled component (`steps`, `onChange`, `modules`, `readOnly`), so CreateSPKFromAlert (TASK-607), CreateSPKFromReport (TASK-610) and CreateSPKRevision (TASK-611) reuse it.
  - Drag: native HTML5 drag and drop as on Settings Modules (no library). A palette row drags a new step; a step card drags by its whole summary row (DEC-161, the handle stays as its cue); as soon as a palette row or a card starts to drag, a drop zone shows before each step and after the last one. Feedback (DEC-161): the dragged card lifts and fades (`is-dragging`), the zone under the pointer opens and is highlighted (`is-over`), a dropped or added step settles in (`is-new`); `prefers-reduced-motion` removes the motion and keeps the states. Keyboard and touch: the palette row's Add button adds the module at the end; Move up (disabled on the first) and Move down (disabled on the last) move the step; focus stays on the moved step's button. Every move renumbers from the array order and keeps each step's values (AC-REG-004). Remove removes at once (C-30).
  - Step card: the artboard's summary row (handle, number, module icon, name, executor role pills, Move up, Move down, Remove), then: executor roles as toggle chips of the module's roles (all on for a new step), Verified by (Planner, System Admin; Planner for a new step), Optional (off), then one input per field of the options and the details (text, number, checkbox, select), labelled with the field label.
  - Checks card: `composerChecks` live, one row per check, the ok, error and warning look of the artboard. Submit for approval is disabled while a check is an error (ui-action-map). Save draft is never blocked by the checks.
  - The SPK is dirty when its steps change (C-13 leave guard); Save draft and Submit send the steps; a read-only SPK shows its steps read only.
- **Artboard:** CreateSPK is corrected first to show, under each step card, the executor role chips, Verified by, Optional and the fields (DEC-159); the sample data stays non-binding.
- **Seeds:** the e2e seed writes the dummy row with its icon (none). The trial database has no implemented module until TASK-306 (DEC-144), so its palette is empty and its seeded drafts keep their steps.
- **Tests RED first, each title starting with its ID:**
  - shared: `composerChecks` (each check, order, ok rows, warning never blocks), `stepValuesProblem`, the request schemas, `StepConfigSchema` reading `{}`;
  - `spk-service.spec.ts` with fakes: new use with counts, subset of executor roles, verifier role, unchanged list keeps ids, audit before and after with steps;
  - integration `test/integration/spk/step-composer.test.ts` with a test-only module (a required creation section with a list, and one with a required field), registered through `MODULE_LIST`: AC-REG-001 (no step, refused), AC-SPK-003 (a step whose required section is empty, refused with "Step 1 needs its details."), AC-REG-002 (the same module in two steps, saved and submitted), AC-REG-004 (two steps saved, then saved in the other order: renumbered, each keeps its options and details), REQ-REG-005 (an inactive module refused for a new step, a saved step of it kept), Idempotency-Key replays, 409 for a stale version, the freeze trigger (a Pending_Approval SPK refuses a step write), the migration column, the allowedActions contract unchanged;
  - web: `step-composer.test.tsx` (add by button and by drop, Move up and down, drag reorder, remove, details kept, chips, checks live, Submit disabled) and `create-spk.test.tsx` regression;
  - e2e `create-spk.spec.ts` FLW-PLN-01 on the e2e seed: compose two dummy steps, reorder with Move down, Save draft, Submit, find the SPK on the Pending approval tab; Submit disabled with no step.

- **Review changes (ADR-0002 agent review: approve with changes, 2 blocking, 9 should-fix, 9 nits, every one accepted; DEC-160). These win over any line above:**
  - **[B1] Offerable check:** a pure `unavailableModule(rows, codes, isImplemented): 'missing' | 'unavailable' | null` in `@bmi/shared/src/registry/offerable.ts`; `RegistryService.assertOfferable` and `SpkService` each map it to their own error. The error classes `ModuleNotFoundError` and `ModuleUnavailableError` move to `ports/registry.ts` (the engine re-exports them), so `core/spk` throws them without importing the engine. No CI rule is widened.
  - **[B2] Submit in one transaction (DEC-160):** `SpkSubmitRequestSchema` = the update body (fields, steps, version). `submit` locks the SPK, checks the policy and version, validates and saves the fields and steps exactly as `update`, runs `checkVehicle`, then `composerChecks` on what it just saved, then Pending_Approval, all in one `runIdempotent`; a refused check rolls the save back. A never-saved SPK is created as a Draft first (`POST /spks`, its own key) and then submitted: the one documented exception. The web sends one new key per request and reuses it on that request's retry.
  - **[S1] Replace limit:** `SpkStepGateway.replace` refuses, as a defect (500, `StepReplaceDefectError`), when a step of the SPK has a non-composer column set (`team`, the `location_*` columns, `stooring_rate_id`, `assigned_to`, `opened_at`) or a row references a step; a test proves it. TASK-306, TASK-610 and TASK-611 revisit this by their DEC (for example an optional `id` on `ComposerStep` and a keyed upsert with temporary negative `sequence_no`).
  - **[S2] New-use refusals:** an unknown code is 400 "Choose the module from the palette."; an inactive or unimplemented module is 409 "This module is not available for new steps." (as §5.26); `SpkErrorFilter` maps both. Integration test on two connections: a deactivation holding its lock makes the save of a new step wait and the save is then refused 409; a save holding `FOR SHARE` makes the deactivation wait.
  - **[S3] Vehicle and sentences:** `submit` keeps `checkVehicle` (400, the REQ-SPK-013 sentences) before `composerChecks`, which the server calls with `vehicleInactive: false`. Each check has an `ok` sentence and an `error` sentence; the AC-REG-001 refusal stays "Add at least one step before submitting." (`SPK_MESSAGES.noStep`).
  - **[S4] TX-02 at approval:** `ApprovalService.approve` runs `composerChecks` on the frozen steps and current module rows after the policy; the first error refuses with 409 and its sentence; warnings never block. Tested.
  - **[S5] Empty section by kind:** a required section with lists is empty when every list is empty (fields do not count); a required section with fields only is empty when no field has a value. A field with `required`, in the creation section or in the step options (`config_schema`), adds "Step n needs <label>". Both shapes tested with test-only modules.
  - **[S6] Executor roles at save:** `ComposerStepSchema` allows `executorRoles: []` at Save draft (C-15; the column takes `'{}'`); "Every step has an executor role" is a real submit error naming the step.
  - **[S7] `step_config` envelope:** §5.26 and `SubmitContext.stepConfig` now say the module receives `{ options, details }` and parses them with its own schema. `StepConfigSchema` is not strict at the top level (TASK-306 may add list keys by its DEC). The contract suite gains a case: for every module, values `stepValuesProblem` accepts for its row (one per field type) are accepted by the module's own parse.
  - **[S8] Keyboard and screen reader:** when a pressed Move button becomes disabled, focus moves to the step's other Move button; after Add, focus the new step's heading; after Remove, the next step's Remove, else the previous one's, else the palette. One polite `aria-live` region announces "<module> added as step n", "<module> moved to step n of m", "Step n removed". Executor roles are a `fieldset` with legend "Executor roles" and checkboxes. Drop zones are `aria-hidden` (the buttons are the keyboard way). Each tested in `step-composer.test.tsx`.
  - **[S9] Trial (DEC-160):** `pnpm trial` inserts the dummy row from `dummy.row` until the first real module lands (TASK-306 removes it), so the owner can try the composer locally; staging and production still never hold it (DEC-144 amended for the local trial only).
  - **Nits:** [1] the generic icon is a neutral kit glyph (`grid`, added to the kit), not `route`; every test-only row sets `icon: null`. [2] The artboard correction also draws the drag handle and the drop zones. [3] The palette row's button is named "Add step: <module name>", the Add step menu of the action map. [4] The 50-step bound is an input limit against oversized bodies (NFR security), not a business rule. [5] "The list differs": order matters, `executorRoles` compared as a set and stored in the module's role order, options and details deep-compared after dropping blank strings. [6] `ModuleRowSchema` refuses duplicate field keys within one schema and a `select` without options. [7] The required `Idempotency-Key` on `POST /spks`, `PATCH /spks/:id` and `POST /spks/:id/submit` changes `apps/web/lib/spks-api.ts`, the SPK integration tests and the e2e helpers; they change in the RED step. [8] `SpkGateways.modules` is `ModuleUseGateway { holdForUse, rows }` in `ports/registry.ts`, which `RegistryGateway` extends, one adapter. [9] Integration also proves: audit before and after with steps, create with an inactive module refused, an unchanged list keeps the step ids, a replayed submit after a refused check replays the refusal.

### 5.32 SPK presets (REQ-REG-003, REQ-REG-005, REQ-ENG-004, AC-ENG-003, AC-REG-005, DEC-85, DEC-86, DEC-121, DEC-149, DEC-162, DEC-163)

Critical tier (§8.4, area REG and ENG). Approved by the product owner as DEC-163 after the ADR-0002 agent review (approve with changes: 2 blocking, 7 should-fix, 8 nits, all accepted; the review is kept in `specs/evidence/TASK-208.tdd.md`). No §3 change. §9 unchanged: `spk_presets` and `spk_preset_steps` exist (migration 0014); migration 0019 adds only `document_types.preset_id`, which §9.4 already has. Artboards approved by the owner (commit 1e93039): SettingsSPKPresets (7.4, with an Inactive variant), RenamePreset (new), DocumentTypes (SPK preset field), StartFromPreset (the workshop flag and the left-out note); SavePreset unchanged; CreateSPK corrected under DEC-163 so that Start from preset and Save as preset sit only in the Steps card header, as StartFromPreset and SavePreset show them.

- **What a preset is (DEC-162 (1)):** one name with versions; each version is one `spk_presets` row (name, category, `requires_downtime`, `version`, `created_by`, `is_active`) with its `spk_preset_steps` rows 1 to n (module, `step_config` `{ options, details }` as §5.31, `is_optional`, `executor_roles`, `verifier_role`). Version rows are never changed after insert except `name` (Rename), `is_active` (Deactivate) and `updated_at` with them; they are never deleted (BR-10). "The preset" (its family) is the set of rows whose `lower(name)` is equal and `deleted_at` is null; every row of a family has exactly the same name (an invariant kept by the advisory lock and the stored-name rule, tested after a case-only rename); its newest version is the row with the highest `version`; its status is that row's `is_active`. The list, the dialogs and the masters always name a preset by the id of its newest version.
- **Migration `0019_document_types_preset.sql`:** `ALTER TABLE document_types ADD COLUMN preset_id BIGINT REFERENCES spk_presets(id) ON DELETE RESTRICT` (§9.4, DEC-86, DEC-121). Drizzle gains `presetId` (D-12 drift); the §9.0 conventions test runs over it.
- **Shared (`@bmi/shared/src/schemas/spk-presets.ts`, `registry/presets.ts`):**
  - `PresetNameSchema`: trimmed, 1 to 100 characters ("Enter a preset name.", "A preset name has at most 100 characters.").
  - `SpkPresetRequestSchema` `{ name, category: SpkCategory (required, "Choose a category before saving a preset."), requiresDowntime, steps: ComposerStep[] (1 to 50, "Add at least one step before saving a preset.") }`; a step may have no executor role, as Save draft (DEC-160; DEC-162 (6) runs no other submit check), and Submit of an SPK started from it refuses it later.
  - `SpkPresetSchema` `{ id (newest version id), name, category, requiresDowntime, version, status: 'Active' | 'Inactive', steps: (ComposerStep & { sequenceNo })[], usedBy: { kind: 'Document type' | 'PM package', id, name }[], allowedActions: ('rename' | 'deactivate')[] }`; `SpkPresetListResponseSchema` `{ presets, allowedActions: ('create' | 'compose')[] }`; `SpkPresetResponseSchema` `{ preset }`; `SpkPresetRenameRequestSchema` `{ name, currentName }` (`currentName` is the name the panel shows, the optimistic check of NFR-03 without a §9 column). `usedBy` kinds: Document type now, PM package from TASK-209, Alert rule from TASK-607.
  - `SpkRequestSchema` gains `presetId: number | null`: on create optional, default null; on update and submit optional with no default, and an absent `presetId` keeps the stored value (a caller that does not know presets, such as the revision form or a TASK-607/610 draft, never clears it). `SpkSchema` gains `presetId`.
  - `DocumentTypeUpdateRequestSchema` and `DocumentTypeRequestSchema` gain `presetId: number | null` (default null); `DocumentTypeSchema` gains `presetId`; the list response gains `presets: { id, name, version, active }[]` (the active presets at their newest version, plus any inactive preset a type still names, so the select can show it).
  - `startFromPreset(preset, modules)` (pure, `registry/presets.ts`): the preset's steps whose module is offered, in order, and `leftOut: { stepNo, name }[]` for the others (DEC-149, DEC-162 (5)). `nextPresetVersion(presets, name)`: the version Save preset will probably make, `1` for a new name, matched regardless of case; a hint only (JavaScript and PostgreSQL lowercase can differ outside ASCII, and a parallel save can change it): the server's answer is what the panel reports after saving.
- **Policies (`core/presets/preset-policies.ts`, `Policies` of `core/iam/actions.ts`, DEC-93):** `SPK_PRESET_PAGE_POLICIES { create: registry.manage (Save as preset), compose: registry.manage + spk.create (New preset, Edit steps in Create SPK, which open Create SPK) }`; `SPK_PRESET_POLICIES { rename: registry.manage, deactivate: registry.manage + the preset is Active ("This preset is already inactive.") }`, asserted on the locked newest row; `findContractBreaks` runs both. The web shows each control from these actions, never from the role.
- **Port (`ports/spk-presets.ts`, adapter `infra/db/spk-preset-gateways.ts`):**
  - `PresetUseGateway` (narrow, for masters and SPKs, as `ModuleUseGateway`): `holdForReference(id)` runs two statements: (1) `SELECT … FROM spk_presets WHERE id = $1 AND deleted_at IS NULL FOR SHARE`, then (2) a separate `SELECT … WHERE lower(name) = lower($name) AND deleted_at IS NULL ORDER BY version DESC LIMIT 1 FOR SHARE`, so the second sees a version a waiting save committed (READ COMMITTED takes a new snapshot per statement); returns `{ row, newest }` or null. `newestOf(id)`: the family's newest row without a lock, for reads.
  - `SpkPresetGateway extends PresetUseGateway`:
    - `list()`: every preset at its newest version with its steps and `usedBy`, by name (one query for the newest rows, one for their steps, one for the document types naming any version of them, and — from TASK-209 — one for the PM packages naming any version of them, active or inactive);
    - `lockFamily(name)`: `pg_advisory_xact_lock(hashtextextended('spk_preset:' || lower($1), 0))`, then the rows of that family `ORDER BY id FOR UPDATE`; returns them, newest last. Every writer of a preset takes this first. Rename locks the old and the new name in JavaScript code-unit order of their lowercase text (`<`, never `localeCompare`), and a change of case only takes the one lock once, so two renames cannot deadlock;
    - `findNewest(id)`: the family whose newest version has this id, or null, read without a lock and used only to learn the name;
    - `insertVersion({ name, category, requiresDowntime, version, createdBy }, steps)`: the row and its steps 1 to n in one statement each;
    - `rename(ids, name)`, `deactivate(ids)`: every version row, with `updated_at`;
    - `moveReferences(fromIds, toId)`: `UPDATE document_types SET preset_id = toId WHERE preset_id = ANY(fromIds)` returning the moved type ids; `movePackageReferences(fromIds, toId)` (TASK-209) does the same for `pm_packages` with `updated_at = now()` and returns the moved package ids (TASK-607 adds the alert rules).
  - Errors next to the gateway (as `ModuleUnavailableError` in `ports/registry.ts`): `PresetNotFoundError` (404 "This preset does not exist."), `PresetUnknownError` (400 "Choose the preset from the list."), `PresetNotOfferedError` (409 "This preset is no longer offered."), `PresetNameTakenError` (409 "Another preset already has this name.").
  - `SpkPresetGateways` = `presets`, `modules` (`ModuleUseGateway` of §5.31), `audit`, `idempotency`. `SpkGateways` and `DocumentTypeGateways` gain `presets: PresetUseGateway` (one adapter).
- **Global lock order (every writer):** SPK row → preset advisory lock (name) → preset rows → module rows → master rows (`document_types`; `pm_packages` from TASK-209; alert rules from TASK-607). An SPK save takes the SPK, then preset rows `FOR SHARE`, then module rows; a preset writer takes the advisory lock, the preset rows, the module rows, then the master rows in `moveReferences` and `movePackageReferences`, and never an SPK; a document type save and a PM package save take the preset rows `FOR SHARE` before their own row. No cycle.
- **Shared step validation (`core/spk/compose-steps.ts`):** `SpkService.composeSteps` of §5.31 moves to one exported function `composeSteps(modules, catalog, steps, saved)` (same 400 and 409 sentences, rows `FOR SHARE`, roles in the module's order, blank values dropped), used by `SpkService` and `SpkPresetService`, so a preset and an SPK accept the same steps. `SpkInvalidError` and the sentences it uses move into `compose-steps.ts` and are re-exported by `spk-service.ts`, so there is no import cycle (`no-circular`). `core/presets` imports only `core/spk/compose-steps.ts` from `core/spk`, never `spk-service.ts`; no engine file is touched. A preset save passes `saved = []`: every step is a new use (DEC-149, DEC-162 (6)). No submit check runs on a preset.
- **`SpkPresetService` (`core/presets/spk-preset-service.ts`, 90 % coverage, D-09):**
  - `list(actor)`: anyOf `registry.manage`, `spk.create` (Start from preset needs the list); each preset with its `allowedActions`, the page's `allowedActions` (empty for an actor with only `spk.create`).
  - `save(actor, request, key)` (Save as preset, `registry.manage`, `runIdempotent`, one transaction): `lockFamily(name)`; `composeSteps` (400, 409); when the family is empty, version 1 with the typed name; otherwise version = newest + 1 with the stored name (DEC-162 (6)), active again whatever the old status (DEC-162 (3)); `insertVersion`; `moveReferences(older ids, new id)` and `movePackageReferences(older ids, new id)`; one audit record (entity `spk_preset`, entity id the new row, action `create` for version 1 or `new_version`; for `new_version`, before = the previous newest id; after = the preset with its steps and the moved document type and PM package ids). Returns 201 with the preset, whose `version` the panel reports.
  - `rename(actor, id, { name, currentName }, key)`, `runIdempotent`, one transaction, in this order: (1) `findNewest(id)` only to learn the old name (404 when none); (2) lock the old and the new name as above; (3) re-read the family under the lock: when it is empty or its newest row is not `id`, or its stored name is not exactly `currentName`, 409 with the `ConcurrentUpdateError` sentence; (4) assert `rename`; an unchanged name (exactly equal) is accepted with no write and no audit record; a name another family has regardless of case is 409 `PresetNameTakenError`; a change of case only is allowed; (5) `rename` every locked row; one audit record (action `rename`, before and after `{ name }`).
  - `deactivate(actor, id, key)`, `runIdempotent`, one transaction: steps (1) to (3) with the old name only and without `currentName`; (4) assert `deactivate` (403 when already inactive); (5) `deactivate` every locked row; references stay (DEC-162 (3)); one audit record (action `deactivate`, after = the ids deactivated). Deactivate needs no name token: a second Deactivate is refused 403 by its policy (the §5.27 precedent), and a deactivate after a rename acts on the same preset, which is acceptable.
  - The audit area map (`core/audit/audit-format.ts` `AREA_OF`) places `spk_preset` in Settings; `recordOf` names it by its name and version.
- **SPKs (`SpkService`, REQ-ENG-004, AC-ENG-003, AC-REG-005):** the steps of an SPK are always its own `spk_assignments` rows, copied on the client from the preset and saved by Save draft or Submit as any composed steps (§5.31); nothing reads a preset when an SPK is saved, run, approved or printed, so a later version or a deactivation never changes an SPK. `create`, `update` and `submit` store `presetId`:
  - absent (update, submit): the stored value is kept; null: accepted and stored (clears it);
  - unchanged, or in the same family as the stored value: the stored value is kept, with no active check;
  - otherwise `presets.holdForReference`: unknown id 400 `PresetUnknownError`; a family whose newest row is inactive 409 `PresetNotOfferedError` (DEC-149 new use; "active" is the family's status, so an older version of a family active again is accepted); else stored as given, because the steps were copied from that version even if a newer one was saved since.
  - The audit record carries it.
- **Document types (`DocumentTypeService`, DEC-121, DEC-162 (7)):** create and update take `presetId`. When it is not null, `presets.holdForReference(presetId)` runs **before** `load(…, true)` takes the type row (global lock order); then, under the row lock: a request in the same family as the stored value is unchanged and keeps the stored (newest) id with no active check; otherwise unknown 400, inactive family 409, else the family's newest id is stored (a pick made before a new version was saved lands on the newest; an older id is never stored). Null clears it. In the existing update audit record. A preset save that runs at the same time waits on the `FOR SHARE` lock or is waited for, so the reference always ends on the newest version, with no deadlock in either order (tested).
- **Routes (`http/spk-presets/spk-presets.controller.ts`, `@ApiContract`, Idempotency-Key on every write):** `GET /spk-presets` (anyOf `registry.manage`, `spk.create`); `POST /spk-presets` (`registry.manage`, 201); `PATCH /spk-presets/:id` (rename, `registry.manage`); `POST /spk-presets/:id/deactivate` (`registry.manage`). `SpkPresetErrorFilter`: 400 invalid body, unknown module (`SpkInvalidError`) or preset; 403 refused action; 404 unknown id; 409 stale id, name taken, module (`ModuleUnavailableError`) or preset no longer offered. The SPK and document type filters gain the preset errors. `pnpm gen:client`.
- **Web:**
  - `lib/spk-presets-api.ts` over the generated client; a new key per click, the same key on a retry.
  - `/settings/spk-presets` (`components/settings/SpkPresets.tsx`, `SpkPresetsPage.tsx`), on the DocumentTypes and Modules pattern, as the artboard: Back to Settings; New preset (page `compose`) → `/spk/new?from=presets`; search by name and a category filter (client side, NAV-3); the table name, category, steps, version (vN), used by, status pill (Active ok, Inactive neutral, with text); rows reachable by keyboard, Enter or Space selects, `aria-selected` (C-07); the panel: name with the version pill (and Inactive), the Inactive note, Version, Category, Vehicle goes to the workshop, Used by (each user, "Follows the newest version of this preset", or "Nothing uses this preset"), the steps read only (number, module icon from the registry row with the generic glyph, name, details summary, Optional, executor role pills), then Deactivate (item action; `ConfirmDialog` with the C-32 sentence), Rename (item action; `RenamePresetDialog`), Edit steps in Create SPK (page `compose`) → `/spk/new?preset=<id>&from=presets`. The Settings home card shows only with `registry.manage` (as Modules). The built page uses a correct heading order (`h1`, then `h2`) and flattens the step cards inside the panel (no card in a card).
  - `RenamePresetDialog`: the Name field (label "Name") focused with its text selected; sends `currentName`; a refusal through `aria-describedby` and `role="alert"`; Enter submits; focus returns to Rename.
  - Create SPK (`CreateSpk.tsx`): the Steps card header gains Start from preset (while the SPK is editable) and Save as preset (page `create` of the preset list, also on a read-only SPK; DEC-162 (6)); nothing in the page head. `StartFromPresetDialog` (C-14; the select labelled "Preset" lists the active presets as "name vN"; the warn note "This replaces the N steps on the form. Title and category are filled only when empty; Vehicle goes to the workshop is set from the preset." when steps exist and the left-out note per `startFromPreset`, both tied to the select with `aria-describedby`; Replace steps) sets the steps, `presetId`, title and category when empty, and the workshop flag, marks the form changed, moves focus to the Steps heading and announces in the composer's live region, for example "4 steps from TH-20K v4; step 3 Part Purchase left out". `SavePresetPanel` (`role="dialog"` labelled "Save as preset", a right side panel as the artboard; its own idempotency ref, separate from Save draft and Submit; the name, prefilled with the preset's name when the page came from Edit steps; the history note from `nextPresetVersion` "A preset with this name exists: saving makes version N. SPKs keep the version they used."; Cancel C-14, Save preset) sends the steps, category and workshop flag on the form, then shows "Saved as version N." with N from the response in a `role="status"` region, and leaves the form's own unsaved state as it was (DEC-162 (8): the usual leave question stays).
  - On 409 "This preset is no longer offered." from Save draft or Submit, the form drops `presetId`, keeps the steps and shows the sentence, so the next Save works.
  - `/spk/new?preset=<id>&from=presets`: Create SPK started from that preset as Start from preset does, with the Save as preset name filled, and the form marked changed (the steps are unsaved; the leave question applies). An inactive preset copies the steps and leaves `presetId` null (Edit steps on the Inactive variant, so a later Save as preset makes it active again). An id that is unknown or no longer the newest shows a `Refusal`: "This preset has a newer version or does not exist: open it again from SPK presets." with an empty composer. `from=presets` makes Cancel and the after-leave target `/settings/spk-presets` (C-12 "returns to the page it came from"), and is carried over to `/spk/<id>/edit?saved=1&from=presets` after the first Save draft.
  - DocumentTypes: the SPK preset select (label "SPK preset", the hint of the artboard tied to it) under Warning days (None, then the presets "name vN"; an inactive one the type still names shows "(inactive)"); part of the draft, Discard and Save.
- **Seeds:** the e2e seed adds nothing (FLW-PLN-08 builds its presets through the screens with the dummy module). The local trial adds none; the owner makes them on the screens.
- **Not here:** alert rules (TASK-607) add their `usedBy` kind and their `movePackageReferences` statement and inherit the global lock order; drafting an SPK from a preset (TASK-607, TASK-610) reads the preset by its newest version and follows DEC-149 for a module no longer offered; CreateSPKFromAlert reuses the composer. PM packages (TASK-209) are already in the `usedBy` list and the reference move.
- **Tests RED first, each title starting with its ID:**
  - shared: `startFromPreset`, `nextPresetVersion`, the request schemas (no step, no category, 50 steps, a step with no executor role), `SpkRequestSchema.presetId` (absent, null);
  - `spk-preset-service.spec.ts` and `preset-policies.spec.ts` with fakes: versions, case, stored name, rename all versions, taken name, case-only rename (one lock, every row the same name), stale `currentName`, deactivate, stale id, page `compose`, audit records (before of `new_version`, ids of `deactivate`);
  - integration `test/integration/registry/spk-presets.test.ts`:
    - AC-ENG-003 (PM-1 saved as versions 1 to 3, an SPK started on version 3 with its steps, version 4 saved: the SPK keeps its steps and `preset_id` = version 3); AC-REG-005 (the SPK's steps changed and saved: the preset's steps unchanged; a new version later: the SPK unchanged); AC-REG-002 for a preset (the same module in two steps saved);
    - REQ-REG-005: a deactivated preset refused as a new `presetId` (SPK and document type, 409; unknown 400), an unchanged one kept; an older version of a family active again accepted; `presetId` null accepted and absent kept; a preset step of an inactive module refused 409, also from a read-only SPK whose module was deactivated since;
    - references moved to the newest version; the document type pick stored as the newest version; a stale untouched document type id kept after Deactivate;
    - races on real transactions with two connections: two parallel saves of one name (versions n+1 and n+2, no duplicate); Deactivate waiting behind a Save gets 409; Rename waiting behind a Rename of the same preset gets 409; Rename waiting behind a Save gets 409; two renames with the same `currentName`, the second 409; a document type save and a preset save in each order (no deadlock, the reference ends on the newest);
    - rename and deactivate of every version; Idempotency-Key replays; the allowedActions contract for page and record; `GET /spk-presets` for an actor with only `spk.create` (list readable, page actions empty); the audit records, their area and `recordOf`;
    - `db/document-types-0019.test.ts` for the column; `document-types.test.ts` gains the preset field;
  - web: `spk-presets.test.tsx` (table, search, filter, keyboard select, panel, rename with focus and refusal, deactivate, Edit steps and New preset by `compose`, card visibility, headings), `create-spk.test.tsx` (Start from preset: replace, ask with steps, title and category only when empty, workshop flag, left-out note, focus and announcement, `presetId` sent; Save as preset: version note, refused without a category, Saved as version N from the response, own key, a read-only SPK; the 409 "no longer offered" recovery; `?preset=` of an inactive, unknown or stale id; `from=presets` after Save draft), `document-types.test.tsx` (the field and its label);
  - e2e `spk-presets.spec.ts` FLW-PLN-08 on the e2e seed as a Planner: compose a dummy step, Save as preset (v1), open SPK presets, Edit steps in Create SPK, add a step, Save as preset (v2 note, v2), Rename, start a new SPK from the preset and save it as a draft, Deactivate, the preset no longer offered in Start from preset nor in the DocumentTypes select.


### 5.33 PM packages per vehicle class (REQ-REG-007, REQ-PM-008, DEC-70, DEC-86, DEC-162, DEC-164, BR-10, NFR-01, NFR-03)

Critical tier (§8.4, area REG). Approved by the product owner as DEC-165 after the ADR-0002 agent review (approve with changes: 4 blocking, 13 should-fix, 7 nits, all accepted; the review is recorded in `specs/evidence/TASK-209.tdd.md`). No §3 change. §9.5 changes under DEC-164: `pm_packages` gains `version` (`-- OL`, NFR-03), its `preset_id` becomes nullable, and its code is unique per class regardless of case. REQ-PM-010 and AC-PM-004 are asserted in TASK-607 and TASK-608; this task only makes the column nullable so a package can have None. Artboards approved by the owner: `settings/SettingsPMPackages` (corrected) and `settings/PMPackageForm` (drawn).

- **What it builds:** the Settings page that maintains PM packages per vehicle class (REQ-REG-007), with code, name, one fixed class, interval in km and days, an optional SPK preset, an ordered task list, Deactivate and Activate; the PM package half of FLW-PLN-08. The preset side of the journey is TASK-208; this task adds PM packages to a preset's `usedBy` list and to the references a new preset version moves.
- **Migration `0020_pm_packages.sql` (§9.5, DEC-164):**
  - `pm_packages` with `id BIGINT PRIMARY KEY GENERATED ALWAYS AS IDENTITY`, `created_at TIMESTAMP NOT NULL DEFAULT now()`, `updated_at TIMESTAMP`, `version INT NOT NULL DEFAULT 1`, `vehicle_class_id BIGINT NOT NULL` (FK, `ON DELETE RESTRICT`), `package_code VARCHAR(20) NOT NULL`, `package_name VARCHAR(100) NOT NULL`, `interval_km INT CHECK (interval_km > 0)`, `interval_days INT NOT NULL CHECK (interval_days > 0)`, `preset_id BIGINT REFERENCES spk_presets(id) ON DELETE RESTRICT` (nullable), `is_active BOOLEAN NOT NULL DEFAULT true`;
  - `CREATE UNIQUE INDEX uq_pm_packages_code ON pm_packages (vehicle_class_id, lower(package_code))`, so two saves racing to one code in a class cannot both pass the service check and `PM-1` and `pm-1` are one code; a `23505` on that index is `PmPackageCodeTakenError` (409), never a raw database error;
  - `pm_tasks` with `id`, `created_at`, `updated_at`, `package_id BIGINT NOT NULL` (FK), `task_description TEXT NOT NULL`, `sort_order INT NOT NULL DEFAULT 0`; no OL column, because the task list is replaced whole when the package is saved (the audit record keeps before and after);
  - `vehicle_pm_schedule` exactly as §9.5 (`vehicle_id`, `package_id`, `last_done_odometer`, `last_done_date`, `next_due_km`, `next_due_date`, `UNIQUE (vehicle_id, package_id)`); created here, written only from TASK-607 (DEC-164 (2));
  - Drizzle gains the three tables in `allTables` (D-12 drift, §9.0 conventions: FK `ON DELETE RESTRICT`, `updated_at`).
- **Shared (`@bmi/shared/src/schemas/pm-packages.ts`):**
  - `PM_PACKAGE_PAGE_ACTIONS = ['create']`, `PM_PACKAGE_ACTIONS = ['edit', 'deactivate', 'activate']`;
  - `PmPackageCodeSchema`: trimmed, 1 to 20 characters, letters, digits, spaces, hyphens or underscores and at least one letter or digit ("Enter a package code.", "A package code has at most 20 characters.", "Use letters, digits, spaces, hyphens or underscores in the package code."); `PmPackageNameSchema` 1 to 100 ("Enter a package name.", "A package name has at most 100 characters."); `PmTaskSchema` 1 to 200 after trim ("Enter the task or remove the line.", "A task has at most 200 characters.");
  - `pmIntervalProblem(unitKind, intervalKm, intervalDays)` (pure): a Towed class with a km interval is "A Towed class uses days only."; a Powered class without one is "Enter the interval in km."; a missing or non-positive days interval is "Enter the interval in days." / "The interval in days must be above 0." (km likewise); null when valid. The class decides, never the screen;
  - `PmPackageRequestSchema` `{ code, name, vehicleClassId, intervalKm: number | null, intervalDays, presetId: number | null (default null), tasks: PmTask[] (1 to 50, "Add at least one task.") }`; `PmPackageUpdateRequestSchema` = the same without `vehicleClassId` (the class is fixed, DEC-164 (2)) plus `version`, where `presetId` is optional with no default: absent keeps the value read under the row lock and null clears it (S2); `PmPackageStatusRequestSchema` `{ version }` for Deactivate and Activate;
  - `PmPackageSchema` `{ id, code, name, vehicleClassId, vehicleClassName, unitKind, intervalKm, intervalDays, presetId, preset: { id, name, version, active } | null, isActive, status: 'Active' | 'Inactive', tasks: { id, description }[], version, allowedActions }`; `PmPackageListResponseSchema` `{ packages, classes: { id, code, name, unitKind, isActive }[], presets: { id, name, version, active }[], allowedActions }`; `PmPackageResponseSchema` `{ pmPackage }`.
  - `SpkPresetSchema.usedBy` kind grows to `'Document type' | 'PM package'`; the `SpkPreset` response and the client regenerate (`pnpm gen:client`).
- **Policies (`core/registry/pm-package-policies.ts`, DEC-93):** `PM_PACKAGE_PAGE_POLICIES { create: registry.manage }`; `PM_PACKAGE_POLICIES { edit: registry.manage, deactivate: registry.manage + the package is Active ("This package is already inactive."), activate: registry.manage + the package is Inactive ("This package is already active.") }`; `findContractBreaks` runs both. The page fills each item's `allowedActions`; the web shows the buttons from it, never from the role.
- **Port (`ports/pm-packages.ts`, adapter `infra/db/pm-package-gateways.ts`):**
  - `PmPackageRow` (§9.5 row plus `vehicleClassName`, `unitKind`, `tasks: { id, description }[]`), `PmPackageFields` (code, name, intervalKm, intervalDays, presetId, isActive), `PmPackageTask`;
  - `PmPackageGateway.list()` (all packages, active and inactive, by class name then `lower(code)`), `findById(id, { forUpdate? })` (inactive packages included, because Edit package and Activate act on them; a `forUpdate` read is `FOR UPDATE OF pm_packages` and reads the tasks after the row lock, so it locks no preset or class row), `codeTaken(vehicleClassId, code, exceptId?)` (case-insensitive), `insert(vehicleClassId, fields, tasks)` (row and tasks 1 to n; a `23505` on `uq_pm_packages_code` is `PmPackageCodeTakenError`), `update(id, fields, version, tasks)` (row through `updateWithVersion`, then replace the tasks in `sort_order` 1 to n; the same `23505` mapping), `setActive(id, isActive, version)`;
  - `VehicleClassLookup` (narrow: `list()`, `findById(id)` with `unitKind` and `isActive`), implemented on `infra/db/vehicle-class-gateways.ts`;
  - `PmPackageGateways` = `pmPackages`, `vehicleClasses`, `presets` (`PresetUseGateway` of §5.32), `audit`, `idempotency`;
  - errors next to the port: `PmPackageNotFoundError` (404 "This PM package does not exist."), `PmPackageCodeTakenError` (409 "Another package of this class already has this code."), `PmPackageInvalidError` (400, the interval/class/task sentence).
- **`PmPackageService` (`core/registry/pm-package-service.ts`, 90 % coverage, D-09):**
  - `list(actor)`: `registry.manage`; every package (active and inactive) with its class and tasks, and its preset details from one `presets.choices(named)` read (name, version, active; a package with no preset shows None); `classes` from the class lookup; `presets` from the same `choices` (the active presets at their newest version plus any inactive preset a package names, §5.32); page `allowedActions`;
  - `create(actor, request, key)`: `runIdempotent`, one transaction; `assertAllowed(PM_PACKAGE_PAGE_POLICIES, actor, null, 'create')` (S4); load the class (400 "Choose the vehicle class from the list."; an inactive class is 400 "This vehicle class is not active."), run `pmIntervalProblem`, hold the picked preset `FOR SHARE` (preset rows before the master, §5.32 global lock order), refuse a code taken in the class (409), insert the package and its tasks 1 to n, write one audit record (entity `pm_package`, action `create`, after = the fields and tasks). Returns 201 with the package;
  - `update(actor, id, request, key)`: `runIdempotent`, one transaction, in this order (B1): (1) when `presetId` is non-null, `presets.holdForReference(presetId)` **always**, even in the stored family, so a concurrent preset save is waited for and the newest version is seen; null takes no hold; (2) lock the package row `FOR UPDATE` (404 when it does not exist; an inactive package is found, S5); (3) assert `edit`; (4) the stored `presetId` and tasks are read under the lock, so a preset save that committed meanwhile is not overwritten and the audit `before` is the locked row; (5) a stale `version` is 409 (`ConcurrentUpdateError`); (6) `presetId` absent keeps the locked value, null clears it, a same-family pick keeps the locked id with no active check, otherwise the newest version must be active (409 `PresetNotOfferedError`) and its id is stored; (7) the interval check on the package's stored class (the class cannot change), a code another package of the class has is 409, then `update` the fields and replace the tasks; one audit record (action `update`, before and after with the fields and tasks);
  - `deactivate` / `activate(actor, id, { version }, key)`: `runIdempotent`; lock the row (an inactive package is found), assert the action on the locked row first (403 "This package is already inactive." / "This package is already active.", N4), then a stale version is 409, `setActive` and one audit record (action `deactivate` or `activate`, before and after `is_active`); no reason (DEC-164 (5));
  - the preset rules are the document type's (§5.32): a pick in the stored family keeps the stored id with no active check; otherwise the newest version must be active (else 409 `PresetNotOfferedError`) and the family's newest id is stored; a preset made inactive later stays named and is shown as inactive (B4): the form lists None, the active presets at their newest version and the package's named inactive preset, selected and labelled "(inactive)", so an edit that does not touch the field keeps it;
  - the audit map (`core/audit/audit-format.ts`) places `pm_package` in Settings; `infra/db/audit-log-gateways.ts` names the record by its code (join `pm_packages`).
- **Global lock order (DEC-163, unchanged):** … preset rows → module rows → master rows. A PM package save holds the preset `FOR SHARE` before its own row; a preset save holds the preset rows `FOR UPDATE` before its `moveReferences` and `movePackageReferences` update the master rows, so the two never form a cycle. A Deactivate or Activate takes only the package row.
- **SPK presets (touched screen, DEC-162 (4), S6):** `SpkPresetGateway` gains `movePackageReferences(fromIds, toId)`: `UPDATE pm_packages SET preset_id = toId, updated_at = now() WHERE preset_id = ANY(fromIds)` returning the moved package ids; `save` calls it after `moveReferences` and the audit records both `movedDocumentTypes` and `movedPmPackages`. `SpkPresetGateway.list()` reads `pm_packages` (active and inactive, because an inactive package still names the preset) into `usedBy` as `{ kind: 'PM package', id, name }`; `SpkPresets` renders the new kind without a change to its layout. §5.32 now says both.
- **Routes (`http/pm-packages/pm-packages.controller.ts`, `@ApiContract`, `registry.manage`, Idempotency-Key on every write):**
  - `GET /pm-packages` → `PmPackageListResponse`;
  - `POST /pm-packages` (body `PmPackageRequest`, 201, returns `PmPackageResponse`);
  - `PATCH /pm-packages/:id` (body `PmPackageUpdateRequest`, returns the package);
  - `POST /pm-packages/:id/deactivate` and `/activate` (body `PmPackageStatusRequest`, 200, return the package);
  - `PmPackageErrorFilter` catches its own 400 invalid body/class/interval, 403 refused action, 404 unknown package, 409 code taken, and lets the global `ConcurrentUpdateFilter` map a stale version and the global `SpkPresetErrorFilter` map a preset no longer offered (both already registered); `pnpm gen:client` regenerates `@bmi/api-client` (N3).
- **Web (`/settings/pm-packages`, `components/settings/PmPackages.tsx`, `PmPackageForm.tsx`, `PmPackagesPage.tsx`, `lib/pm-packages-api.ts`), on the Modules and SPK presets pattern:**
  - header Back to Settings and New package; search and a class filter (client side, C-33; the search matches code and name, the filter keeps the class while the user stays in the area); table package (name, code under it — the artboard and the Modules precedent win over DESIGN.md's one-fact rule, N2), class, interval ("10.000 km or 180 days", "90 days"), preset ("name vN", "None", "name vN (inactive)") and the status pill; a row is reachable by keyboard, Enter or Space selects it (`aria-selected`, C-07); the empty state says "No PM packages yet. Create the first package for a vehicle class.";
  - panel: the heading shows the package name with its code and the status pill (S1); then class, both intervals, the preset (with "Follows the newest version of this preset; None is allowed"), the tasks in order; Deactivate or Activate from `allowedActions`, Edit package; an inactive package shows the C-32 note and no new-alert use; the known artboard heading quirk is not copied (the built page uses `h1` then `h2`);
  - `PmPackageForm` (`role="dialog" aria-modal="true"`, labelled New package or Edit package, the artboard's scrim and focus containment; S11), fields in the artboard order and labels (N1): Package code, Name, Vehicle class (read only on edit; only active classes offered on create, and New package preselects the class filter's class, S12), Interval in km (hidden with the note "A Towed class uses days only." for a Towed class; the note is tied to the class field with `aria-describedby`), Interval in days, SPK preset (None, then the active presets at their newest version, then the package's named inactive preset labelled "(inactive)" and selected, B4), and the task list: Add task, drag by the grip only (the row has inputs, N7), Move up, Move down, Remove (C-30), up to 50; the dialog focuses Package code, Escape and Cancel are C-14, a dirty dialog asks C-13 first, Save package is C-17 and closes on success with focus back on New package or Edit package and one polite "Package saved." announcement; each error sits under its field with `role="alert"` and focus goes to the first failing field;
  - NFR-01/409 (S7): each click takes a new Idempotency-Key and reuses it on that request's retry; a stale 409 reloads the package and shows the `ConcurrentUpdateError` sentence; a code-taken 409 shows under Package code; a preset-no-longer-offered 409 shows under SPK preset;
  - task keyboard: Add focuses the new input; Move up or Move down keeps focus on the pressed button, or moves to the other at the end; Remove moves focus to the next task's Remove, else the previous, else Add task; one `aria-live` region announces add, move and remove;
  - the Settings home card "PM packages" gains `needs: 'registry.manage'` (it is shown to every role today); the `Settings` screen is regression-checked and the card is tested (S13).
- **Seeds (S8):** the e2e seed adds a Towed class (`E2e_Tow`, `unit_kind = 'Towed'`) and a second class next to `E2e_Apr`; the FLW-PLN-08 spec creates its own active preset each attempt (retry-safe), so the preset form can pick one and the class filter can be tested. The local trial adds four hand-typed packages (`TRL-PM1`, `TRL-PM2`, `TRL-TOW`, `TRL-OLD` inactive) for its own classes `Trial_Head` (Powered) and `Trial_Tail` (Towed) — none copied from the artboard — with tasks and no preset, so the owner can try the page (`trial-seed.ts`). The REQ-PM-002 seed (PM-1 to PM-3 for Tractor_Head and Wingbox_Rigid) stays with TASK-607 (DEC-164 (7)).
- **Tests RED first, each title starting with its ID:**
  - shared: `pmIntervalProblem` (Towed, Powered, missing, zero, negative), the code/name/task schemas, the request schemas (absent vs null `presetId` on update), `usedBy` with the new kind;
  - `pm-package-policies.spec.ts`; `pm-package-service.spec.ts` with fakes: create/update/deactivate/activate, class unit kind, code taken, preset optional/family/newest/inactive, absent vs null preset, stale version, task replace, audit before and after, the page policy refused for a non-holder;
  - integration `test/integration/registry/pm-packages.test.ts`: every route and its sentences; a Towed class with km refused and a Powered class without km refused; code unique per class regardless of case (two concurrent saves: one 201, one 409); a package without a preset; a preset pick stored at its newest version; a preset deactivation kept on the package and the package edit that does not touch it still saving; a new preset version moves the package reference (both save orders, the final reference asserted, and the `movedPmPackages` audit); `usedBy` names the PM package; an inactive package edited and activated; an interval change leaves `vehicle_pm_schedule` untouched; audit records and their area/record name; `allowedActions` for page and record; Idempotency-Key replay; 409 stale; the migration (the five `NOT NULL`s) and D-12 drift;
  - web `pm-packages.test.tsx` (table, search, class filter, select, panel with the name/code/status, empty state, Deactivate/Activate, card visibility with and without `registry.manage`, error, and the form cases: create, edit with the class read only, Towed hides km, the named inactive preset selected, tasks add/drag by the grip/Move/Remove and focus, validation sentences and focus, a retry with the same key, 409 reload and the two field errors, Cancel and C-13, focus return and "Package saved.", modal focus containment); `settings-home.test.tsx` and `spk-presets.test.tsx` regression;
  - e2e `pm-packages.spec.ts` with titles starting FLW-PLN-08: create a package, edit its tasks and preset, filter by class, deactivate and activate, a second class in the filter, the Towed class with days only, the preset's Used by list showing the package, and the preset deactivated under the package; `spk-presets.spec.ts` stays green.
- **Not here:** PM alerts, `vehicle_pm_schedule` calculation and the PM draft SPK (TASK-607); Alert rules (TASK-608); suggested parts (TASK-510, `part_item_types.pm_package_id`); the REQ-PM-002 seed (TASK-607); class changes after creation (Deactivate and make a new package); the phone.

- **Review changes (ADR-0002 agent review: approve with changes, 4 blocking, 13 should-fix, 7 nits, every one accepted; DEC-165). These win over any line above:**
  - **[B1] Update lock order:** hold the picked preset `FOR SHARE` first even in the stored family, then lock the package row and read the stored preset and tasks under the lock; a preset save that commits meanwhile is never overwritten and a same-family pick never clears the preset. The int suite runs both orders.
  - **[B2] Unique code:** the adapter maps a `23505` on `uq_pm_packages_code` to `PmPackageCodeTakenError`; the concurrency test asserts one 201 and one 409.
  - **[B3] §9.5 exact:** migration 0020 and its test keep `vehicle_class_id`, `package_code`, `package_name`, `pm_tasks.package_id` and `pm_tasks.task_description` `NOT NULL`, and the §9.0 `id`, `created_at`, `updated_at`.
  - **[B4] Named inactive preset:** the form's options are None, the active presets at their newest version and the package's named inactive preset, selected and labelled "(inactive)"; an edit that does not touch the field keeps it.
  - **[S1] Panel heading:** the name, the code and the status pill, then the facts.
  - **[S2] `presetId` on PATCH:** absent keeps the value read under the lock; null clears.
  - **[S3] Insert:** `insert(vehicleClassId, fields, tasks)`; the preset details come from `presets.choices`.
  - **[S4] Page policy:** `create` asserts `PM_PACKAGE_PAGE_POLICIES`.
  - **[S5] Inactive rows:** `findById` includes them; the lock is `FOR UPDATE OF pm_packages` and the tasks are read after it.
  - **[S6] §5.32:** `movePackageReferences`, the PM package `usedBy` (inactive included) and `updated_at` on the move; the port signature and the save audit are updated there too.
  - **[S7] Keys and 409:** one new Idempotency-Key per click (the same on its retry); a stale 409 reloads, a code-taken 409 sits under Package code and a preset 409 under SPK preset.
  - **[S8] Seeds:** the e2e seed gains `E2e_Tow` and a second class; the trial uses `Trial_Head`/`Trial_Tail`.
  - **[S9]** REQ-PM-010 and AC-PM-004 are not in this note's header; they are asserted in TASK-607 and TASK-608. This task only makes `preset_id` nullable.
  - **[S10] Tests:** the both-order preset races, the concurrent code saves, absent vs null, the named inactive preset, `vehicle_pm_schedule` untouched, `movedPmPackages`, the Settings home and SPK presets regressions and the five `NOT NULL`s.
  - **[S11] Dialog:** `aria-modal="true"`, the artboard's scrim and focus containment.
  - **[S12] Action-map text:** the C-32 sentence, active classes only, and New package preselecting the class filter's class.
  - **[S13] `Settings` is a touched screen:** the home card test is in `settings-home.test.tsx` and the regression check.
  - **[N1]** The form uses the artboard order and labels (Package code, Name, Vehicle class, …).
  - **[N2]** The Package cell keeps the name and code under it; the artboard and the Modules precedent win over DESIGN.md's one-fact rule, as recorded here.
  - **[N3]** `pnpm gen:client`; `PmPackageErrorFilter` catches its own errors and the global filters map the stale version and the preset errors.
  - **[N4]** Deactivate and Activate check the state policy first, then the version.
  - **[N5]** The button is "Save package" and the announcement "Package saved.".
  - **[N6]** FLW-PLN-08 is read with a class column and a class filter (updates `flows.md`).
  - **[N7]** A task drags only by its grip; the row's inputs never start a drag.

### 5.34 Completion request and completion approval: approved design note (REQ-ENG-006, AC-ENG-002, BR-05, BR-16, TX-13, T11 to T14, DEC-39, DEC-166, DEC-167)

Critical tier (§8.4, area ENG). Reviewed before code under ADR-0002: an independent agent review in a session separate from the author (verdict "approve with changes", 6 blocking, 14 should-fix, 8 nits) and the product owner, who accepted every finding (DEC-167). The review is recorded in `specs/evidence/TASK-210.tdd.md`; the numbers in brackets in "Review changes" below win over any line above them. No migration and no §3 or §9 change: the columns and enums exist (`spks.completion_requested_at`, `spks.completion_approved_by`, `spks.completed_at`; `approval_stage_t` has `Completion`; `approval_action_t` has `Request_Completion`; `SM-SPK` already has T13 `CompletionApproved` and T14 `CompletionRejected`). T11 (last step submitted) and T12 (a step returned) already run (TASK-202, TASK-205); this note adds the request and the decision. The Parts and services read uses `spk_parts`, the only §9.7 table migration 0009 creates; `spk_purchase_lines` (the real bought prices) and `spk_services` (Internal and External) join the same read when TASK-307, TASK-309 and TASK-401 create their tables (DEC-168), and the schema already accepts the four sources.

- **Meaning (DEC-166):** the request is a Planner's or the System Admin's statement that the work is done. It changes no step and no status: it sets `completion_requested_at` and puts the SPK in the Approvals inbox. The decision is the Approver's T13 or T14.
- **Shared (`@bmi/shared`):**
  - `COMPLETION_ACTIONS = ['request', 'approve', 'reject']`; `SpkDetailSchema` gains `completion: { refusal: string | null, allowedActions: CompletionAction[] }`. `refusal` is the approve conflict sentence (C-18, [N4]) and is set only when the actor holds `spk.approve` and the completion cannot be approved now; the request's disabled reason is the request policy's sentence, read through the same field when the actor holds `step.request_completion`. The requested and rejected facts are read from `detail.approvals` (the Completion rows), so the block carries no copy of them [N2].
  - `INBOX_KINDS` gains `Completion`, so the chip, the inbox rows and the History rows carry `kind: 'Completion'`.
  - `CompletionRequestSchema` (strict) `{ version: positive int }`; `CompletionRequestResponseSchema = { spk: { id, status, version, completionRequestedAt } }`. The response is not a full record response, so it carries no `allowedActions`; the page reloads the detail (new action, the REQ-IAM-014 exception stated) [N7].
  - `CompletionReviewSchema`: the head (`spkId`, `spkNumber`, `priority`, `title`, `category`, `description`, `vehicle: { id, licensePlate, className, currentOdometer }`, `createdBy: Person`), `status`, `version`, `requestedBy: Person`, `requestedAt`, `waitingSeconds`, `steps: { sequenceNo, name, status, submittedAt: string | null, verifiedAt: string | null, executedBy: Person | null, verifiedBy: Person | null }[]`, `lines: { item, source: 'Warehouse' | 'Part Purchase' | 'Internal' | 'External', quantity: string, unit: string | null, price: string, total: string, step: string }[]`, `costs: { parts, services, document, stooring, total }` (decimal strings), `evidence: { sequenceNo, name, slots: { slot, files: StoredFile[] }[] }[]`, `decision: ApprovalDecision | null`, `refusal: string | null`, `allowedActions: ('approve' | 'reject')[]`; `CompletionReviewResponseSchema = { review: … }`.
- **Policies (`core/spk/completion-policies.ts`, DEC-93):** the request record is `{ status, completionRequestedAt, steps: { status }[] }`. `COMPLETION_REQUEST_POLICY.request` has `anyOf: ['step.request_completion']` and one rule, `completionConflict`, in this order:
  - the SPK not Pending_Verification: "Completion can be requested only while the SPK is pending verification.";
  - already requested: "This SPK is already waiting for completion approval.";
  - a step not Verified or Skipped: "Every step must be verified or skipped before you can request completion approval." (AC-ENG-002).
  The same function answers `completion.refusal` and the sent action; the send maps it to 409 (`CompletionConflictError`), while L1 stays 403.
- **Approvals (`core/approvals/can-approve.ts`):** `ApprovalItem` gains `requestedById: number | null`; the kind `spk_completion` uses `spk.approve` and the Planner kinds of the switch. Two rules join the one `decision` table: `notOwnWork(createdBy)` (BR-03, the SPK creator, Setup marked Self-approved) and, on the **approve** policy only, `notRequester`: "You requested this completion, so you cannot approve it." while Live (a requester may Reject, [S2]; Setup passes both, marked Self-approved, DEC-133). `DecisionRow` and `ApprovalHistoryItem` carry the requester id (`spk_approvals.acted_by`), which `SpkApprovalRow` gains as `actedById` for the detail [N1].
- **Service (`core/spk/completion-service.ts`, `CompletionService`), one transaction under an Idempotency-Key (NFR-01):**
  - `request(actor, spkId, { version }, key)`: `spks.findById(spkId, { forUpdate: true })` (404), then `gateways.steps.statuses(spkId)` — a status-bearing read, not the composer's `list` [B4] — `completionConflict` (409), `assertAllowed` (403), a roleless account refused as in creation [S13], `spks.requestCompletion(id, version, now)` (`completion_requested_at`, `version + 1`; a stale version is 409, NFR-03), `insertApproval({ stage: 'Completion', action: 'Request_Completion', actedBy, approverRole: actor.user.role })`, the audit record `completion_request` (before and after `completion_requested_at`), then `notifyApprovers` reading the switch for `spk_completion` (Supervisors, GM and System Admin, and the Planners while it covers it; REQ-NTF-005): title "<number> waits for completion approval", body "Completion approval · <plate> · <title>", link `/approvals/spk/:id/completion`, dedupe `spk:<id>:completion-request:v<version>`. It returns the new version and the request time.
  - The decision sits in `core/approvals/approval-service.ts` beside creation, because `canApprove` is one table (§8.3), and Reject runs the same decidable flow as Approve [B5]:
    - `decidableCompletion(gateways, spkId)`: lock the SPK (`forUpdate`), read the completion item (the SPK in any status, with `waiting` = Pending_Verification, `completion_requested_at` set and the last Request_Completion newer than the last decision [C1]), then the 409 when no request was ever made, "This SPK is not waiting for completion approval."; `assertAllowed(APPROVAL_POLICIES, …, 'approve' | 'reject')`, so a request already decided (the loser of two parallel decisions) gets **403** [S1, S10]; then the re-check of the status and every step Verified or Skipped under the lock (409).
    - `completionReview(actor, spkId)` (read; `spk.approve`): the `CompletionReview` above, reading the SPK in any status so a decided completion still shows its stamp, reason and decision [B3]; the lines from `completionLines` [B1], the attachments through `FileViews` (TASK-205) grouped by step and by the §9.1 slot order, and the last Completion decision when it is not waiting.
    - `approveCompletion(actor, spkId, { version }, key)`: `decidableCompletion`, `transition(SPK_MACHINE, status, 'CompletionApproved')` [N6], `spks.complete(id, version, { by, at })` (Completed, `completion_approved_by`, `completed_at`, `version + 1`, the SQL also requiring `status = 'Pending_Verification'` [N9]), the Completion and Approve row with `selfApproved = actor.user.id === createdBy || actor.user.id === requestedById` [S3], the audit record `completion_approve` with `selfDecision`, the `CompletionEffects` port (below), then the notice "<number> is completed" (kind Approval) to the creator and the requester, deduped per recipient with `spk:<id>:completion-approve:v<version>` [B6].
    - `rejectCompletion(actor, spkId, { version, reason }, key)`: `decidableCompletion`, a reason is required (400 "Give a reason to reject."), `transition(SPK_MACHINE, status, 'CompletionRejected')` [N6], `spks.rejectCompletion(id, version, { by, at })` (`completion_requested_at` NULL, status unchanged, `version + 1`, the SQL also requiring `status = 'Pending_Verification'` [N9]), the Completion and Reject row with the reason and the same `selfApproved` mark [S3], the audit record `completion_reject` with `selfDecision`, and the notice "Completion of <number> was rejected" with "Reason: …" to the requester and to the creator when different (dedupe per recipient with the new version).
  - **T12 and the request:** once every step is Verified or Skipped no step can be Returned (Return needs a Submitted step), so the request cannot be withdrawn by T12 in a reachable state. `returnStep` still clears `completion_requested_at` in its transaction (`spks.clearCompletionRequest`) so the invariant holds if a later transition ever reopens a step; the approve re-check above is the guard that matters. The request cannot follow a Return that has already happened: the SPK is then In_Progress and the request refuses it.
  - **T15 and the request:** an approver cancel clears `completion_requested_at` in the same transaction, so a Cancelled SPK never reads as waiting [S12].
  - **BR-16:** a Completed SPK refuses every write; the existing state policies do it and a test asserts request, verify, cancel and edit are refused.
- **Port (`ports/spks.ts`, `ports/approvals.ts`, Drizzle in `infra/db/spk-gateways.ts` and `infra/db/approval-gateways.ts`):**
  - `SpkGateway` gains `requestCompletion(id, version, at)`, `complete(id, version, { by, at })`, `rejectCompletion(id, version, { by, at })` (both with the `status = 'Pending_Verification'` condition), `clearCompletionRequest(spkId)`; `SpkRow` gains `completionRequestedAt: Date | null`; `SpkApprovalRow` gains `actedById: number`; `SpkDetailRow` keeps the completion facts in its approval rows. `SpkStepGateway` gains `statuses(spkId): { sequenceNo, status }[]` [B4].
  - `ApprovalGateway` gains `waitingCompletion(filter: { search?, spkId? })` for the inbox (only Pending_Verification with `completion_requested_at`, the last Request_Completion row as `requestedBy`/`submittedAt`, and the steps), `completionReview(spkId)` for the page (the SPK in any status, its steps with `submitted_at`/`verified_at`, its costs and the last Completion decision) [B3], `completionLines(spkId)` [B1] and `completionEvidence(spkId)`. There is no second decisions read: History uses `decisions()` [N8].
  - `CompletionEffects` (`ports/completion-effects.ts`): `recalculateVehicleStatus(vehicleId, at)` (TASK-604), `resetPartItems(spkId, at)` and `releaseIssuedTyres(spkId, at)` (TASK-513), `markPurchasedPartsAsIssued(spkId, at)` (TASK-513) and `billCompletedSpk(spkId, at)` (TASK-702), in that order inside the completion transaction, after Completed and the audit; the lock order stays SPK, steps, then these tables, and no method locks the SPK again. `NoCompletionEffectsYet` in `infra/db/completion-effects.ts` does nothing, as `NoCancelStepsYet` does for TX-14 (DEC-140); each later task replaces one method and adds its test there.
  - `FileViews` maps the evidence file ids to `StoredFile[]`, so `core/approvals` never imports `core/files` (§5.29).
- **Routes (`http/spks/spks.controller.ts`, `http/approvals/approvals.controller.ts`, `@ApiContract`):** `POST /spks/:id/request-completion` (`step.request_completion`, Idempotency-Key, `CompletionRequest`); `GET /approvals/spk/:id/completion` (`spk.approve`); `POST /approvals/spk/:id/completion/approve` and `POST /approvals/spk/:id/completion/reject` (`spk.approve`, Idempotency-Key, `{ version }` and `{ version, reason }`). 400 for a body refused, 403 for a refused action (with the rule's sentence), 404 for an unknown SPK, 409 for the conflicts and a stale version. `CompletionErrorFilter` maps the new errors; `ConcurrentUpdateError` keeps its filter. `pnpm gen:client` and `pnpm --filter @bmi/api-client build`.
- **Inbox and History (`core/approvals/approval-service.ts`, web):** the Surat Perintah Kerja tab lists the creation and completion items in one order (Urgent and High first, then the longest waiting), the chips filter by `kind`, and `count` counts both. `history` returns the Approve and Reject rows of the Creation and Completion stages, the stage naming the `kind`, and its `requestedBy` is the last Request_Completion of that SPK (the creator when there is none) [S5]; the Amendment and Warehouse stages stay with their tasks. Open review opens `/approvals/spk/:id` for creation and `/approvals/spk/:id/completion` for completion.
- **Web:**
  - **Completion card** (`components/spk/SpkDetail.tsx`): in the verify variant's right column above the ApprovalBlock [N2]. Title "Completion"; a dashed stamp line until the decision; the buttons from `completion.allowedActions` — `request` (`btn primary`) posts the request at the detail's version and reloads, and when the actor holds the capability but the request is refused the button is disabled with the sentence under it (C-18); `approve` and `reject` open CompletionReview, `reject` with `?focus=reason` [S9]. After a request the card reads "Completion requested by <name> · HH:MM:SS" (the last Completion and Request_Completion row) and the Approver still sees the two decision buttons while the review allows them; a 409 shows the sentence and reloads the detail. The card appears only while the SPK is Pending_Verification; a decided SPK shows the ApprovalBlock stamp instead [N2].
  - **ApprovalBlock** (`components/spk/ApprovalBlock.tsx`): the Completion line shows "Not requested yet", the waiting request with a "Waiting for approval" pill, the completed stamp ("Completed · <role> <name> · <time>", Self-approved when marked) [N5], or the rejection (".note.bad": "Completion rejected by <role> <name> · <time>: <reason>"). The creation line is unchanged.
  - **CompletionReview** (`components/approvals/CompletionReview.tsx`, route `/approvals/spk/[id]/completion`): the corrected artboard order — header (crumb, "Completion review", the status pill, the Completion pill and the priority pill (the approved extra, below; DEC-166's artboard first showed status + Completion only), Back to inbox; **Open SPK document stays hidden until TASK-212** [S6]); left the SPK card (number, plate, category, title, description, the vehicle line with the odometer, the creator, the requester and the time [S7], the steps with "Executed by … · submitted HH:MM:SS · verified by … HH:MM:SS" and their status pills [B2], and the Parts and services table from `lines`) and the Evidence card (one row per step **that has files**, each thumbnail opening PhotoViewer on that step's files; no placement snapshot row until TASK-508 and TASK-509 [S8]; "No photos or invoices." when there is none [N3]); right the Cost card (Parts, Services, Stooring, and Document only when it is above 0; Total = the four [S14]), the Decision card (the dashed "Completion stamp: Approver", "Reason (required to reject)", Reject enabled only with text (C-25), Approve completion; on approve the stamp is pressed in (C-24, DEC-83; a plain fade under reduced motion) and Reject is disabled), the Rules card and the History card (the request and each step's verification, newest first). A decided item reads "Decided" with the stamp, the reason and Back to inbox. Keyboard and screen reader: the thumbnails are buttons (Enter opens, Escape closes the viewer), the page opens with focus on the reason field when `?focus=reason` and the in-page Reject stays disabled without text [S9], one `h1` and an `h2` per card, table headers are `<th>`, and every stamp and pill is text (never colour alone).
  - **ApprovalsInbox** (`components/approvals/ApprovalsInbox.tsx`): the chips All, Creation and Completion (the Amendment chip stays hidden until TASK-611); the row's Open review follows `kind`; the preview names the kind and the requester. `priority` and `waitingSeconds` stay internal (the artboard shows no such control) [N10].
  - **ApprovalsHistory** (`components/approvals/ApprovalsHistory.tsx`): unchanged; it renders the new `Completion` kind and its requester [S5]. The Amendment decisions stay with TASK-611.
- **Seeds:** the e2e seed gains "Complete me" (Pending_Verification, every step Verified, the Planner may request) and "Waiting completion" (Pending_Verification, a request already sent), with their approval rows and steps written Draft-then-status (the freeze trigger); the trial seed gains one "Ready to complete" SPK with every step Verified and one whose completion waits, so the QA can request and decide.
- **Tests RED first, titles starting with their ID:**
  - unit `completion-policies.spec.ts`: request in every SPK status and step state (Submitted, Open, Verified, Skipped), without `step.request_completion`, already requested, and the requester and creator rules of `can-approve` (approve refused, reject allowed for the requester, Live and Setup) [S2, S3];
  - integration `test/integration/engine/completion.test.ts`: AC-ENG-002 (a step not verified → 409 with the exact sentence, and `request` absent from `completion.allowedActions`); a reject without a reason (400) and an approve of a non-waiting or unverified SPK (409) [S1, S10]; a stale version (409); the request writes the row, the audit and the notice; approve → Completed, `completion_approved_by`, `completed_at`, the Approve row, the two notices (creator and requester) and one call of every effects method [B6]; reject → Pending_Verification, the request cleared, the Reject row with the reason and `self_approved`, the notices; the requester approves (403) and rejects (200), the creator approves (403), Setup marks Self-approved [S2, S3]; a roleless account (403) [S13]; BR-16; two requests, a request and a verify, a request after a Return, an approve and a reject in parallel (one 200, the loser 403) [S10]; a replay with the same key; the inbox lists both kinds and the History lists a completion decision with its requester and the SPK's completion [S5]; the completion review with lines (a used Stock part and a Part Purchase line; the service line joins with TASK-401) [B1], evidence by step and slot, the step times [B2], an empty evidence card and a decided review, approved and rejected [B3, N3]; the allowedActions contract for the completion block and the review [S4];
  - web `spk-detail.test.tsx` (the card states, the refusal, requester and approver, no decided-state card), `completion-review.test.tsx` (the decision, the reason, the evidence, the lines, the Document row only above 0, the stamp, Open SPK document absent), `approvals-inbox.test.tsx` (the chip and its link);
  - e2e `e2e/completion-flw-pln-07.spec.ts` (the Planner requests; the card names the request; the SPK appears in the Approvals inbox under Completion) and `e2e/completion-flw-apr-03.spec.ts` (the Approver approves, the SPK is Completed with the stamp; a second SPK is rejected with a reason, stays Pending Verification and the Planner is notified).
- **Not here:** the completion stamp on the SPK document and its PDF (TASK-212); the part item reset, the tyre release and the purchased parts (TASK-513); the invoice (TASK-702); the derived vehicle status and OFF (TASK-604); the placement snapshot read until TASK-508 and TASK-509 add the table; the Skip action (P1); the amendment decisions in History (TASK-611); the dashboard "Needs my action" row (TASK-615); the phone screens.
- **Review changes (DEC-167):**
  - **[B1]** Parts and services: `CompletionReviewSchema.lines` and `ApprovalGateway.completionLines(spkId)` read the used parts (`qty > 0`) from `spk_parts`, the only §9.7 table migration 0009 creates: the item name, the source from `for_step` (Stock is Warehouse), the quantity, the unit price and the total, and the module name as the step. `source` is a label, not the module code: the §9.7 value never appears in a business file (REQ-REG-006 static check), so the wire reads "Part Purchase" with a space and the mapper compares only `Stock`. The `spk_purchase_lines` (the real bought prices) and `spk_services` (Internal and External) branches join the same read when TASK-307, TASK-309 and TASK-401 create their tables (DEC-168, correcting this finding's premise that 0009 already creates them); the schema accepts the four sources now. The integration test inserts a used Stock part and a Part Purchase line.
  - **[B2]** Every review step carries `submittedAt` and `verifiedAt` (from `spk_assignments.submitted_at`/`verified_at`); the card and the History card show them.
  - **[B3]** `completionReview(spkId)` reads the SPK in any status, so a decided completion still opens with its stamp, reason and decision; only `waitingCompletion` filters to Pending_Verification with the request. `waiting` is `status === 'Pending_Verification' && completionRequestedAt !== null`.
  - **[B4]** The request reads step statuses through `SpkStepGateway.statuses(spkId)`; the composer's `SavedStep` list has no status.
  - **[B5]** Reject runs `decidableCompletion` like Approve: policy, the status and request re-check and the step check under the SPK lock, `self_approved` and `audit.selfDecision` written, and the refusal sentences of DEC-166.
  - **[B6]** The approve notice goes to the creator and to the requester (when different), one dedupe key per recipient.
  - **[S1]** The approve conflicts use "Every step must be verified or skipped before completion can be approved." and "This SPK is not waiting for completion approval."; the request keeps the AC-ENG-002 sentence.
  - **[S2]** `notRequester` sits on the approve policy only; the requester may Reject.
  - **[S3]** `selfApproved` is true when the actor is the creator or the requester; the audit keeps the same mark.
  - **[S4]** The completion card's `approve` and `reject` come from `APPROVAL_POLICIES` over the completion `ApprovalItem` (owner, requester, waiting, Planner kinds); `SpkListService.detail` reads `plannerApproval` and supplies `completionRequestedAt` and `actedById`, so the card's actions and the server's refusals agree.
  - **[S5]** History's `requestedBy` for a completion row is the last Request_Completion of that SPK; History lists Creation and Completion decisions only.
  - **[S6]** "Open SPK document" is hidden until TASK-212 builds SPKDocument; the action map says so.
  - **[S7]** The review head carries `vehicle` (id, plate, class, odometer) and `createdBy`.
  - **[S8]** The placement snapshot row is not rendered until TASK-508 and TASK-509 add the table and its read.
  - **[S9]** Reject opens the review from the card with `?focus=reason`; the in-page Reject stays disabled without text, and the unreachable "focus on a disabled button" sentence is dropped.
  - **[S10]** The missing tests are added (reject without a reason, unverified approve, stale version, exact notices and recipients, T12 clear, empty evidence, decided review, completion History, request after a Return); the loser of two parallel decisions is 403.
  - **[S11]** "Completion can be requested only while the SPK is pending verification." joins DEC-166 (9).
  - **[S12]** T15 (approver cancel) clears `completion_requested_at` in the cancel's transaction.
  - **[S13]** A roleless account is refused with 403 before the approval row is written, as in creation.
  - **[S14]** The Cost card's total is Parts + Services + Stooring + Document; the Document row appears only when `document_cost` is above 0.
  - **[N1]** The requester id is named on `DecisionRow` and `ApprovalHistoryItem` (and `SpkApprovalRow.actedById`), not on `ApprovalAction`.
  - **[N2]** The decided-state card on SPKDetail is dropped: the ApprovalBlock's stamp and the History tab carry the decision.
  - **[N3]** The Evidence card lists only the steps that have files; an empty card reads "No photos or invoices.".
  - **[N4]** The completion block's `refusal` is the approve conflict sentence (request sentence when the actor holds only `step.request_completion`).
  - **[N5]** The completion stamp reads "Completed · <role> <name> · <time>" (the shared `DecisionStamp`'s "Approved by" is not used for completion).
  - **[N6]** The decision calls `transition(SPK_MACHINE, status, 'CompletionApproved')` and `… 'CompletionRejected'` before the write.
  - **[N7]** `CompletionRequestResponse` carries no `allowedActions`; the REQ-IAM-014 exception is stated, and the page reloads the detail.
  - **[N8]** One review read (`completionReview`); History keeps `decisions()`; no overlapping `completionDecisions`.
  - **[N9]** `spks.complete` and `spks.rejectCompletion` also require `status = 'Pending_Verification'`, the second line of defence.
  - **[N10]** `priority` and `waitingSeconds` stay in the inbox data, with no artboard control.

### 5.35 Step banner and step card times: design note after the ADR-0002 review (REQ-ENG-008, REQ-SPK-011, NFR-14, DEC-87, DEC-93, DEC-96, DEC-169, DEC-170)

High tier (SPK) with a critical-tier requirement (ENG, §8.4): ADR-0002 requires an independent read-only review before code. That review ran on commit `6b127c7` (verdict approve with changes: 3 blocking, 10 should-fix, 8 nits), the product owner accepted every finding (DEC-170) and approved the corrected SPKDetail and StepLocked artboards as-is (the module icon in both the banner and the locked card included); the "Review changes" below wins over any line above it. No §3 or §9 change and no migration: `spk_assignments`, `step_time_events` and `assignment_modules.icon` exist, and the times come from the SPK detail's `timeEvents` and the step workspace's own events. The only API change is one read field, the module icon, on `SpkDetailStep` and `StepWorkspace.step`; everything else is web.

- **Components:**
  - `StepBanner` (`apps/web/components/steps/StepBanner.tsx`), used by `StepPage` for every step screen and by the four module tasks when they put their form on it. Props: `spkNumber`, `licensePlate`, `sequenceNo`, `stepCount`, `moduleName`, `status: AsgStatus`, `returned: boolean`, `moduleIcon: string | null`, `hint?: ReactNode`, `actions?: ReactNode` (the `Back to SPK` link on a Locked step). It computes one display status: "Returned" when the step is Open after a Return (`status === 'Open' && returned`), else `statusText(status)` (so a paused or restarted In Progress step reads "In progress"); the Returned pill uses the danger tone, the others `STEP_TONES`. It renders `PageHead` with the crumb "SPK number · plate · Step n of N", `title` = the module name, the display-status pill, and the module icon (alarm-red tint) at the far right, before the actions; the hint line (`p.subline`) renders only when the screen supplies it. The Returned and Paused notes stay above it in `StepPage` (TASK-204/205). The StepLocked branch uses the same banner (module icon, `Back to SPK`), passes no hint, and keeps its lock note as a `div.note` in the body; `StepVerify` keeps its own head (DEC-169 (5)).
  - `StepCard` (the 7.5 card, `apps/web/components/spk/StepTracker.tsx`, exported beside `StepTracker`; not the composer's step card of Create SPK): it already takes `step: SpkDetailStep` (so `icon` is `step.icon`) and `log`; the new props are `previousName: string | null` and the test seam `now: Date` (the browser clock by default; `SpkDetail` passes it so the tests pin the WIB day). `StepCardLog` keeps `returnedAt` and `submittedBy` and gains `workingSince`, `pausedAt`, `pauseReason` (final review M4, M5). It keeps the module name and the executor/assignee on SPKDetail, the status pill and the module icon, and shows exactly one phase line (see Times). A card that lists an execute action gets the primary `Open step` link (`btn btn-primary`) and `.stepcard.mine` (a brand-red 2px border, pulsing twice when the SPK opens, off under `prefers-reduced-motion`); every other card gets the ghost `View step` link (`btn btn-ghost`); the card itself is not a button. The locked card in `StepPage` gains `ModuleIcon` (`step.icon`), as the StepLocked artboard shows.
  - `ModuleIcon` moves to `apps/web/components/kit/ModuleIcon.tsx` and gains an optional `tone`: `info` (default, the step cards) or `danger` (the banner's alarm-red tint, as the artboards' `.circle-ic.r`). `ModulePalette`, `StepTracker` and `StepBanner` import it from the kit. The icon is decorative (`aria-hidden`): the module name is text beside or under it and the banner's `h1` is the accessible name.
- **Data reads:** `GET /spks/:id/detail` returns `steps[].icon` and the existing `timeEvents`; `GET /spks/:id/steps/:stepId` returns `step.icon` and its existing events. The detail and workspace gateways already join `assignment_modules` for the name and `tracks_work_time`; they also select `icon` there. `SpkDetailStepSchema` and `StepWorkspaceSchema.step` gain `icon: string | null`; `SpkStepRow` and the engine step row carry it; `pnpm gen:client` follows. The web computes the phase line from the effective times and never uses the cached `worked_seconds`/`paused_seconds` for the cards and counts no durations. The last Start/Resume/Pause/Submit/Return is the last by **attempt, then id** (§5.28 review 15), and its effective `at` (the latest correction) is the time shown; a corrected `at` never reorders the events. There is no second API field: a step with no Start or Resume event shows "In progress" without a time (a module without work time, a legacy row; B3, S1). `submittedBy` = the last Submit's actor by attempt/id, else the assignee; `returnedAt` = the last Return's effective time, else `opened_at`.
- **Times (DEC-169, DEC-170):** one line per card, WIB `HH:MM:SS` (`formatTimeWib`), with the date `YYYY-MM-DD` in front when the WIB day of the value differs from the WIB day of "now" (NFR-14; `formatDateWib`). The cards live only on SPKDetail, whose response has no server clock, so the reference is the browser clock; the `now` prop injects a fixed clock in the tests (final review M4). The workspace's `serverNow` stays for the Start earlier panel (TASK-204); the cards do not read it. A WIB midnight/cross-day test covers it.
  - Open → "Waiting to start since HH:MM:SS" (the attempt start: the Open of attempt 1 or the Return of a later attempt; `opened_at` as the fallback);
  - In Progress without any Start or Resume event (a module without work time, a legacy row) → "In progress" (no time, no Pause);
  - In Progress → "Working since HH:MM:SS" (the last Start or Resume by attempt/id, including after a Return);
  - Paused (In Progress, the last Pause/Resume by attempt/id is a Pause) → "Paused HH:MM:SS · <reason>" (`PAUSE_REASON_LABELS`; `Change_Request` reads "Change request"; the `Other` note is not repeated on the card); the pill stays "In progress";
  - Submitted → "Submitted by <name> HH:MM:SS" (the actor of the last Submit);
  - Verified → "Verified by <name> HH:MM:SS"; a Setup-mode self-verification → "Self-verified by <name> HH:MM:SS" (`self_verified`, DEC-133, DEC-155);
  - Returned (**only** Open after a Return: `status === 'Open' && returned`) → "Returned · waiting to start since HH:MM:SS" and the danger "Returned" pill (SM-STEP "Open, shown as Returned"); an In Progress step after a Return reads "Working since …" (or "In progress"), never Returned (B1, B2);
  - Locked → "Opens when step n <module> is submitted", and "Opens when the SPK is approved" for step 1;
  - no durations on the cards: the phase durations stay in the SPK document (TASK-212) and the Step time report/dashboard (REQ-RPT-005, REQ-DSH-010) (DEC-87).
  - The SPKDetailVerify variant keeps its line per its artboard: the module name only, "Submitted by … HH:MM:SS" or "Verified by …" (no time on the verified line), no StepTracker and no Context card, and no red outline; its cards also keep `View step` (DEC-154).
- **Screens and states:** the step page (Stock, Mechanic, Placement and DocStep when built; StepLocked; StepReturned; StepPaused) shows the banner; SPKDetail and SPKDetailVerify show the cards. The banner's display status is the one rule above; the step tracker's small label uses the same display status (final review M9); the module icon comes from the registry row (the generic grid when the value is null or not a kit icon, `isIconName`); the hint is the screen's (the four module tasks add their own, as their artboards show; the Locked step's lock note is a `div.note` in the body, not a hint). The `.stepcard.mine` outline and pulse mark the step the user can act on, decided by `allowedActions` (DEC-93), never by the role name; the `Open step`/`View step` label carries the same fact as text.
- **Keyboard and screen reader:** the banner is the page heading (`h1` module name) with the crumb as text; the status pill is text; the module icon is `aria-hidden`; the hint is a paragraph. The card is a `div` (not a control): its status and phase line are read in order, and each action link has its accessible name (`Open step`, `View step`, `Verify`, `Return`, `Assign`). The red outline and the pulse never carry information alone, and the pulse is off under `prefers-reduced-motion`. No new dialog, focus target or keyboard shortcut; the existing step page and card actions keep their focus order.
- **Error sentences:** no new sentence. A failed detail or workspace load keeps the existing `Refusal`/loading text; a null or unknown `icon` shows the generic grid; a step with no time events shows "In progress" without a time (B3).
- **Design tokens:** `.stepcard.mine` uses the artboard's brand-red border (`--brand-red`, the kit's `--red`) and the twice pulse (a short outline/scale keyframe, disabled under `prefers-reduced-motion`); DESIGN.md records that the banner's module icon is the alarm-red tint (`.circle-ic.r`) while the card's icon stays Harbour Petrol (DEC-96).
- **Not here:** the module forms, Save draft and the ActionBar (each module task); StepVerify's banner and layout (TASK-205, unchanged); durations on the cards, the SPK document and the Step time report/dashboard (TASK-212, REQ-RPT-005, REQ-DSH-010); Skip (P1); the phone screens (TASK-704 to TASK-713); the module-specific hints of Stock, Mechanic, Placement and DocStep (their tasks); any new control, action-map row or permission.
- **Seeds:** the trial and e2e seeds set `assignment_modules.icon` for the modules they create (no migration), using kit names (`box`, `cart`, `wrench`, `tyre`, and `documents` because `doc` is not a kit icon); a row whose icon is null or unknown shows the generic grid and the QA records that drift.
- **Tests RED first, titles starting with their ID:**
  - web `step-banner.test.tsx`: the four banner facts, the display-status rule (Open, In Progress, Paused → In progress, Returned only on Open after a Return, Locked), the module icon (null/unknown → the generic icon), the hint, the Locked `Back to SPK`, and the Returned/Paused notes above it (with `step-page.test.tsx`);
  - web `spk-detail.test.tsx`: every phase line (Open, In Progress, In Progress without an event, Paused with the reason, Submitted by, Verified by, Self-verified by, Returned only on an Open attempt > 1, In Progress after a Return as Working, Locked with the previous module name and step 1), the module icon, `.stepcard.mine` only when an execute action is listed and its absence on the verifier, assign-only and Verify cards, the correction-order case (a corrected `at` does not reorder the phase), the WIB cross-midnight date, and the SPKDetailVerify line without tracker, context or outline but with the three `View step` links (final review I2, I3, M10);
  - web `step-page.test.tsx`: the Returned and Paused notes' order above the banner (`compareDocumentPosition`, final review I3) and the locked card icon;
  - web `format-time`/`step-time` unit tests: WIB with the fixed TZ, a corrected event, the no-work-time case, a WIB midnight, and the unknown icon;
  - regression: `step-page.test.tsx`, `spk-detail.test.tsx`, `step-verify.test.tsx`; the API contract tests for the two `icon` fields and the `icon: null` row (and `pnpm gen:client`); `e2e/spk-list.spec.ts`, `e2e/steps-flw-pln-05.spec.ts`, `e2e/steps-flw-mec-04.spec.ts`, `e2e/steps-flw-mec-07.spec.ts`, `e2e/steps-flw-pln-09.spec.ts`, `e2e/approvals-flw-apr-01.spec.ts` (final review C1; the whole E2E suite runs before the PR); and the side-by-side QA of the four artboards (the _Verify_ is not only E2E).
- **Review changes (DEC-170):**
  - **[B1]** The Returned line/pill only for `status === 'Open' && attempt > 1`; an In Progress step after a Return reads "Working since …" (a returned→Start test).
  - **[B2]** One display-status rule in the banner and card: Returned on Open after a Return, else `statusText` (a paused or restarted In Progress step reads "In progress" with the Paused note above); the StepReturned artboard's pill is corrected from "In Progress" to "Returned"; tests for returned and paused.
  - **[B3]** No `started_at` fallback and no second API field; a step without a Start/Resume event shows "In progress" without a time.
  - **[S1]** The no-work-time case (`tracks_work_time = false`, DEC-95) uses the same "In progress" line (no Start event). The card has no `tracksWorkTime` input, so the no-Start component test covers it and the step page keeps its REQ-ENG-017 test (final review M10 ruling).
  - **[S2]** The Locked note stays in the body; the banner gets no hint; the locked card gains `step.icon`; tested and QA'd; the owner approved the corrected artboards as-is.
  - **[S3]** The last event is chosen by attempt then id (§5.28 review 15), and its effective corrected `at` is shown; a corrected `at` never reorders; tested.
  - **[S4]** §5.28's line that `core/spk` reuses `stepDurations` for the cards is corrected: the cards show a phase line; the durations stay with the SPK document and the Step time report.
  - **[S5]** The header states the review and DEC-170, with this subsection last.
  - **[S6]** The trial and e2e seeds set the module icons (no migration); `doc` is not a kit icon, so Document uses `documents`; a null/unknown icon shows the generic grid and the QA records the drift.
  - **[S7]** `tasks.source.mjs` lists `step_time_events` and `assignment_modules` on the task (with `spk_assignments`).
  - **[S8]** `ModuleIcon` moves to `components/kit/ModuleIcon.tsx` (with `tone`), imported by `ModulePalette`, `StepTracker` and `StepBanner`.
  - **[S9]** `.stepcard.mine` uses brand red and pulses twice (off under `prefers-reduced-motion`); DESIGN.md records the alarm-red banner icon (DEC-96).
  - **[S10]** The WIB date uses the browser clock on SPKDetail (the response has no server clock) and the `now` test seam pins it; the date shows when the WIB day differs; a WIB midnight test.
  - **[N1]** The card's `icon` is `step.icon`; the new props are `previousName` and `now` (`log` stays).
  - **[N2]** The note uses the app's primary/ghost button names (`btn btn-primary`, `btn btn-ghost`), not the artboard's `btn pri`.
  - **[N3]** Status words follow `statusText` ("In progress"); the phase lines start with "Working", "Paused", "In progress", "Verified", "Self-verified by".
  - **[N4]** The "Paused line with no reason" sentence is removed; `step_time_events` has a CHECK, so it cannot occur.
  - **[N5]** The generic icon covers null and any value `isIconName` rejects.
  - **[N6]** The SPKDetailVerify cards also keep `View step` (DEC-154); the note no longer says "only Verify and Return".
  - **[N7]** The banner icon sits at the far right, decorative (`aria-hidden`); the `h1` and the text satisfy the icon rule.
  - **[N8]** The test list names the real E2E specs (`spk-list.spec.ts`, `steps-flw-pln-05.spec.ts`, `steps-flw-mec-04.spec.ts`, `steps-flw-mec-07.spec.ts`, `steps-flw-pln-09.spec.ts`) and adds the side-by-side QA of the four artboards.
  - **Final review changes (DEC-170, accepted):**
    - **[C1]** `e2e/approvals-flw-apr-01.spec.ts` expects "Opens when step 1 Stock is submitted"; the spec joins the regression set and the whole E2E suite runs before the PR.
    - **[I2]** `.stepcard.mine` absence is asserted on the verifier, assign-only and Verify cards; the Verify test also asserts the three `View step` links.
    - **[I3]** The component tests cover a returned step that restarted ("Working since", never Returned) and the Returned/Paused notes' order above the banner (`compareDocumentPosition`).
    - **[M4]** The `now` test seam and the S10 browser-clock reconciliation are recorded above.
    - **[M5]** `pauseNote` is removed; one `EMPTY_STEP_CARD_LOG` is shared by `logOf` and the card's default.
    - **[M6]** The `.stepcard.mine` pulse uses `--brand-red` through `color-mix`, not a literal colour.
    - **[M7]** DEC-169 (1) and (4) carry "(corrected by DEC-170)".
    - **[M8]** The DocStep artboard uses `documents` (DEC-170 S6); the module row will carry it in TASK-603.
    - **[M9]** The step tracker's small label uses the same display status; tested.
    - **[M10]** The component correction-order and WIB midnight cases and the API `icon: null` row are added; the no-work-time card case is the no-Start test (ruling, S1).

### 5.1 Sign-in and sessions (NFR-05, DEC-102, DEC-114)

- Passwords: scrypt hashes from `node:crypto` (OWASP parameters N=2^17, r=8, p=1; no native dependency); rules in `@bmi/shared` (`PasswordSchema`: at least 8 characters, letters and digits) so web, phone and API refuse the same input.
- `core/iam/AuthService` depends on `UserGateway`, `AuthSessionGateway`, `PasswordResetGateway`, `PasswordHasher`, `EmailPort` and `ClockPort` only. Five failures in a row set `locked_until = now + 15 min`; a success resets `failed_logins`. A locked, inactive or unknown account gets the same one-sentence refusal, except a locked one, which says it is locked and who unlocks it.
- A sign-in creates one `auth_sessions` row and returns a short-lived access token (JWT, 5 minutes, claims `sub` and `sid`) and an opaque refresh token (32 random bytes; only its SHA-256 is stored, rotated on every refresh). The guard checks the token and that its session is open: a web session closes 30 minutes after `last_seen_at` (touched at most once a minute), a mobile one at `expires_at` (30 days). Sign out ends its own row; a reset by link, an Access Manager reset and a deactivation set `revoked_at` on every open row of the user, and a password change on every row but the current one, so the next request on those devices is refused.
- Web: the Next.js app proxies `/api/*` to the API (same origin), and the API sets both tokens as `HttpOnly`, `Secure` (outside local), `SameSite=Strict` cookies; mutating requests also need the `Origin` of the web app. Phone: tokens in the response body, kept in Expo secure store.
- `must_change_password` lets the session reach only `POST /auth/change-password`, `POST /auth/sign-out` and `GET /me` until the password is changed.
- Forgot password: `POST /auth/forgot-password` always answers the same way (no account discovery); for an active account it voids older links, stores the SHA-256 of a new 32-byte token valid 60 minutes, and sends the link through `EmailPort`. Adapters: `FakeEmailAdapter` (tests), `ConsoleEmailAdapter` (local trial, prints the link), the provider adapter after Q-03. `POST /auth/reset-password` accepts a token once, sets the new password, clears the lock and `must_change_password`, and revokes every session.

## 6. Assignment engine and module registry (critical tier)

- The engine is built and tested first with `modules/dummy` (§8.3). It owns step order, freezing the steps at approval by locking their `spk_assignments` rows (TX-02, DEC-145), Locked → Open on the previous submit (BR-05), claim and assignment (REQ-ENG-011), the step time log (`step_time_events`, REQ-ENG-012 to 017, honouring `tracks_work_time`), verify and return attempts, and the completion request.
- Module contract (`engine/module-contract.ts`, §5.26, DEC-148, DEC-149): `code`, `executeCapability`, `row` (the values of its `assignment_modules` row) and the hooks `validateSubmit` and `onSubmit` on the module's own typed gateways; `onVerify` and the document rows come with TASK-205 and TASK-212. A module is registered by its `assignment_modules` row and wired only through it (REQ-REG-006).
- One contract test suite (`test/integration/registry/module-contract.suite.ts`, §5.26) runs against every module in `modules/index.ts`, current and future.
- The ENG/REG design note is reviewed before coding (§8.4), under ADR-0002 until an internal developer joins.

## 7. Transactions and jobs

- Migrations follow the TX-01 creation order; each release step adds the §9 groups it first needs.
- Daily job (TX-16, NFR-12, NFR-14): a BullMQ repeatable job at 00:30 WIB. Each sub-job (documents, PM and part items, tyres, schedule Missed / roll-forward / OFF days, late alerts, vehicle status) is idempotent through a unique index on its output (one pending alert per subject, `off_last_counted_date`) and is logged. Staging has a dry-run mode that lists what it would create (§8.3).
- Other jobs: daily stock reconciliation, cleanup of unattached uploads after 24 h (REQ-FUP-009), storage usage check (NFR-13), monthly audit archive (NFR-17), PDF rendering, exports.
- Notifications: an outbox row is written in the event's transaction; a worker delivers in-app (and push for the R1 mobile roles from step 7) with a dedupe key (§8.3), to the recipients of the REQ-NTF-005 matrix.
- Time: stored in UTC; a `ClockPort` gives "now" and the WIB calendar day; tests use a fake clock.

## 8. Files (8.1, NFR-06, NFR-13)

- `StoragePort` with `FsStorageAdapter` (local and tests: files under `.data/storage`, signed links are API URLs with an expiring HMAC token) and `R2StorageAdapter` (staging and production). Both pass one contract suite; the R2 run happens in CI against staging once Q-03 is answered (D-03).
- The client compresses per profile (Photo 1600 px, Document image 2400 px) and uploads through a signed link with an idempotency key; the worker re-checks type, size and dimensions and compresses anything uncompressed before Ready; only the compressed file and its thumbnail are kept.

## 9. Clients

- API contract first (§8.2): each route carries `@ApiContract` with its Zod schemas from `@bmi/shared`; the OpenAPI document is generated from the controllers, a route without a contract stops it, and an interceptor checks every response at run time; `pnpm gen:client` writes `@bmi/api-client` with openapi-typescript + openapi-fetch (D-04). CI fails when the committed client differs from a fresh generation.
- Web: Next.js App Router, TanStack Query over the generated client, the shell (floating rail, main sheet, pill tabs) and the kit re-created from DESIGN.md and the artboards. Menus from `GET /me`; buttons from `allowedActions`. Every screen is compared with its artboard (`ecc:browser-qa`) before its task closes.
- Mobile: Expo on an SDK that still supports Android 8 (NFR-18), expo-router, the same client; SQLite drafts and a photo queue offline (REQ-MOB-009); the location trail only while a Mobilisasi step is In_Progress and online.
- Chassis map (DEC-73, DEC-119): `@bmi/shared` `schemas/chassis-layout.ts` holds the definition schema (axles from the front with role, tyres per side and Close or Wide spacing, front drawing, spare count) and `generatePositions` (A<n>_L/R, A<n>_LO/LI/RI/RO, SP<n>, labels, ordinals), used by the API when a layout is saved (TASK-116) and by the map. `@bmi/chassis-map` turns a definition into pure geometry (`chassisGeometry`: rails, crossmembers, bumper or kingpin, fifth wheel over the drive axles, axles, tyres, spares in the first gap they fit, else behind the last axle), so a native renderer can reuse it, and draws it with the React `ChassisMap` (read only as an image; with `onSelect` each position is a button; a tyre shows only its code and status colour, Act now and Empty with a dashed outline; a guide under the map gives each colour with its status and meaning). Its style sheet is `@bmi/chassis-map/chassis-map.css` on the web tokens. Image snapshots: one standalone SVG per layout (the launch layouts, AC-PLC-007, AC-PLC-010 and the 108 generated ones) in `src/__image_snapshots__`, compared on every run; SVG, not PNG, so the comparison is the same on Windows and on the Linux CI.

## 10. Environments, local setup, CI and testing

| Item | Choice |
| --- | --- |
| Local services | PostgreSQL 16 and Redis inside the existing WSL Ubuntu 24.04, moved to D: (D-01); API, web and tests run on Windows against `localhost` |
| Integration DB isolation | migrations applied once to `bmi_template`; each Vitest worker gets `test_w<N>` created from it; tables truncated between test files; no per-test rollback (D-02) |
| Storage locally | filesystem adapter (D-03) |
| CI | GitHub Actions on every PR: install, lint, typecheck, unit, integration (Postgres and Redis service containers), Playwright, dependency-cruiser, client drift, migration drift, coverage gates (D-06) |
| Coverage | 80 % global; 90 % for `@bmi/shared` and `engine/`, which holds the module registry service in `engine/registry/` (D-09) |
| Branches and merges | `type/phaseN-taskNNN-slug`; RED and GREEN checkpoint commits on the branch; squash merge to `main` with the RED/GREEN summary in the PR body; evidence in `specs/evidence/TASK-nnn.tdd.md` (D-08) |
| Environments | development (local), staging, production; staging and production deploys wait for Q-03 |
| Staging seed | canvas example values re-typed as a staging-only seed script; never imported from artboards, never in production (ADR-0001) |

Test layers, naming and journeys: [tdd-user-journeys.md](tdd-user-journeys.md). `_Verify_` lines in tasks.md filter tests by AC or FLW ID.

## 11. Design decisions

| ID | Decision | Why | Origin |
| --- | --- | --- | --- |
| D-01 | Local Postgres 16 and Redis in WSL Ubuntu (moved to D:), no Docker | Little disk (C: 7,5 GB free); WSL already installed; real PostgreSQL as §8.2 requires | grilling Q4, Q10 |
| D-02 | One test database per worker from a template, truncate per file | Tests must exercise real commits, rollbacks and row locks (NFR-01, §8.3) | Q11 |
| D-03 | Filesystem storage adapter locally, R2 in staging, one contract suite | No MinIO install; NFR-13 adapter boundary kept | Q12 |
| D-04 | openapi-typescript + openapi-fetch, TanStack Query on top | Thin generated layer, same client on web and mobile | Q14 |
| D-05 | Plain transition tables and a pure `transition()` in `@bmi/shared`, no XState | State lives in the database; one table drives server, UI labels and tests (§8.3) | Q15 |
| D-06 | GitHub Actions with service containers; `main` accepts only green PRs | Runners have Docker without local disk cost | Q13 |
| D-07 | A gateway port per aggregate + UnitOfWork; Drizzle and locks inside infra | CLAUDE.md hexagonal rule; each TX-* is one `run` | Q16 |
| D-08 | Squash merge; RED/GREEN summary in the PR body and `specs/evidence/` | Clean `main` without losing the TDD proof | Q21, Q22 |
| D-09 | Coverage 80 % global, 90 % for shared, ENG and REG | Critical tier (§8.4) | Q23 |
| D-10 | Tasks are vertical slices per AC group or journey with Req/Journey/Skill/Verify/Depends lines; foundations are horizontal tasks | Small PRs, each proving one journey | Q17 |
| D-11 | Mobile spike split: sign-in, camera, location in Expo Go on the owner's phone over the LAN, with no Expo account (DEC-141); push and signed APK wait for Q-03 | Q-03 open; a local Android SDK is too large for the disk | Q18, DEC-141 |
| D-12 | Plain SQL migrations are the schema source; Drizzle definitions are checked for drift | §8.2 keeps enums, CHECKs and triggers in the database; §9 cannot change silently | PRD §8.2 |
| D-13 | One NestJS code base with HTTP and worker entry points | Shared services and transactions; two Cloud Run services | PRD §8.2 |
| D-14 | Spec files and code in English; a short Indonesian summary for the product owner in CONTEXT.md | Same terms as the PRD and the code | Q8 |
| D-16 | Local trial with a dummy seed (DEC-113, ADR-0003) | The owner tries each feature on a local database as it lands; `pnpm trial` migrates, seeds and runs the API and web app, `pnpm trial:reset` reseeds | PRD §10 |
| D-17 | One Expo code base for the Android APK and the mobile web app in Chrome on the phone (Expo Router web with react-native-web) | DEC-142: the field users must work from the phone browser or the app; one set of screens and rules; camera, position and push in the browser need HTTPS; the web build is served from the API's origin behind a proxy, so the API needs no CORS (DEC-143) | DEC-142, DEC-143 |
| D-15 | big.js for decimal money in `packages/shared` | Exact decimals with half-up rounding on web, phone and API; small, no dependencies, MIT; a private constructor keeps its settings local | NFR-16 |

ADRs (divergences): [ADR-0001](../docs/adr/0001-staging-seed-from-canvas-values.md), staging seed from canvas values (Q6); [ADR-0002](../docs/adr/0002-interim-review-rule.md), interim reviewer rule until an internal developer joins (Q20).

## 12. Skill map

Always on for every implementation task (not repeated on task lines): `ecc:search-first`, `ecc:coding-standards` + `typescript-pro`, `ecc:git-workflow`, `ecc:verification-loop`, `ecc:architecture-decision-records` (before any divergence), `ecc:tdd-workflow`.

| Area | Skills named on `_Skill_` lines |
| --- | --- |
| API | nestjs-expert, api-designer, fullstack-guardian, ecc:nestjs-patterns, ecc:backend-patterns, ecc:api-design, ecc:error-handling |
| Data seam | ecc:hexagonal-architecture |
| PostgreSQL | postgres-pro, database-optimizer, ecc:postgres-patterns, ecc:database-migrations, ecc:benchmark |
| Jobs | ecc:redis-patterns |
| Web | nextjs-developer, impeccable, frontend-design-direction, ecc:frontend-patterns, ecc:react-patterns, ecc:react-performance, ecc:design-system, ecc:make-interfaces-feel-better, ecc:motion-foundations, ecc:frontend-a11y |
| Mobile | react-native-expert, ecc:react-native-patterns, ecc:accessibility |
| Tests | test-master, ecc:react-testing, ecc:e2e-testing, ecc:browser-qa |
| Security | security-reviewer, ecc:security-review, ecc:production-audit |
| Deploy | ecc:deployment-patterns, ecc:docker-patterns, ecc:delivery-gate, ecc:canary-watch |
| Docs | code-documenter, ecc:living-docs-governance |

## 13. Spec tooling: how the specs stay identical to the PRD

| File | Role |
| --- | --- |
| `specs/tools/tasks.source.mjs` | The only hand-written part of the plan: per task its ID, phase, title, the explicit REQ IDs it builds, extra PRD IDs (AC, BR, SM, TX, NFR, RL, C-, NAV-, DQ-, DEC-), extra screens and tables, flows, dependencies, skill bundles, scope sentence, extra verify lines; plus `ACCEPTANCE_HOME` (an AC moved to the task where it can pass, with the reason) and `SCREEN_HOME` (the task that builds a screen several tasks touch) |
| `specs/tools/build-tasks.mjs` | Generates `specs/tasks.md`, `specs/decision-index.md` and `specs/acceptance-tests.md` (every AC with its area file, the task that writes its test RED, the journeys that also assert it, and the test name prefix). Tests come from three sources: acceptance criteria, user flows, and rules and machines (tdd-user-journeys.md §0.0). For every task it **derives** from the PRD: the screens (with their artboard links) and tables named by its requirements' Screens and Data columns, the rules of their Rules column, every AC that verifies them, and the `_Read_` list (area files, data-model sections, ui.md and ui-action-map.md rows, artboards, flows) |
| `specs/tools/check-coverage.mjs` | Reads the PRD directly and fails unless every P0 REQ (and the R1 part of REQ-NTF-002), every AC that verifies one, every BR, NFR, SM, TX, flow, P0 screen of the 7.3 inventory, §9 table, shared control C-*, NAV-*, DQ-* and decision is placed in a task, every screen has its artboard in `Design Artifact/`, and every task has `_Read_`, an `ecc:` skill and `_Verify_`. Deferred items are named in the tool with their PRD reason (Supervisor/GM mobile flow; the AI, tyre-minimum and push-mute tables) |

The checker runs in CI (TASK-008) and before a task is closed. When the PRD changes, the plan is regenerated and the checker shows what the change left unplaced.

## 14. Open questions

Tracked in [CONTEXT.md](CONTEXT.md) under Open questions; answered ones move into this file.

