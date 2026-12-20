# File Map — BMI Stooring System v2

> **Annotated directory structure** — What each folder/file contains and why it exists.
> Read this to navigate the codebase quickly. Generated files marked **[GEN]**, source files marked **[SRC]**.

---

## Project Root

```
D:\project\BMI Stooring System v2\
├── AGENT_GUIDE.md           [SRC]  Single entry point for every agent/session (READ FIRST)
├── AGENT_LOG.md             [SRC]  Append-only log of agent actions across sessions
├── FILE_MAP.md              [SRC]  This file — annotated directory structure
├── WORKFLOW_STANDARDS.md    [SRC]  Enforced workflow for consistent agent behavior
├── CLAUDE.md                [SRC]  Project constitution (rules, constraints, SDD process)
├── PRD.md                   [SRC]  Core spec (SDD Spec v2) — ALWAYS WINS on behaviour/rules/data
├── DESIGN.md                [SRC]  Design tokens (colors, typography, spacing, components)
├── PRODUCT.md               [SRC]  Product summary for context
├── README.md                [SRC]  Project overview
├── package.json             [SRC]  Root pnpm workspace config
├── pnpm-workspace.yaml      [SRC]  Workspace package patterns
├── turbo.json               [SRC]  Turborepo pipeline config
├── .dependency-cruiser.cjs  [SRC]  Layer rules for CI (enforces hexagonal architecture)
├── .gitignore / .gitattributes / .prettierrc / .nvmrc / .editorconfig  [SRC]  Tool configs
└── .claude/                 [SRC]  Claude Code settings, hooks, skills, launch.json
```

---

## specs/ — Generated Spec Artifacts (Single Source of Truth for Implementation)

```
specs/
├── CONTEXT.md               [GEN]  Session journal — resume block, session log, key decisions, open questions, divergences
├── requirements.md          [GEN]  Index of all PRD IDs by release step (P0/P1/P2)
├── design.md                [GEN]  Architecture, file structure, skill map, ADR index
├── tasks.md                 [GEN]  Ordered implementation plan (checkboxes, REQ/AC/Verify/Skill lines) — EDIT tasks.source.mjs
├── acceptance-tests.md      [GEN]  Every AC as a test case (one per AC ID)
├── tdd-user-journeys.md     [GEN]  Every FLW as E2E spec (one per FLW ID)
├── decision-index.md        [GEN]  DEC tracking with status
├── evidence/                [GEN]  Per-task TDD evidence (TASK-nnn.tdd.md)
└── tools/                   [SRC]  Build scripts
    ├── tasks.source.mjs     [SRC]  **EDIT THIS** to add/change tasks — then run build-tasks.mjs
    ├── build-tasks.mjs      [SRC]  Generates tasks.md from tasks.source.mjs + PRD
    ├── check-coverage.mjs   [SRC]  Proves nothing in PRD is left out (must print "Coverage OK"); dependency order uses the declared `phase` in tasks.source.mjs (number hundreds only a fallback, e.g. TASK-329 is phase 6)
    ├── next-numbers.mjs     [SRC]  Lists claimed tasks + next free DEC/PRD version/migration/CONTEXT row
    └── serve-artifact.mjs   [SRC]  Serves Design Artifact for local viewing
```

---

## docs/ — Specification Documents (Part of PRD)

```
docs/
├── prd/
│   ├── areas/               [SRC]  One file per functional area (4.1 through 4.23 + 8.1)
│   │   ├── 4.1-spk.md       [SRC]  SPK lifecycle requirements + ACs
│   │   ├── 4.2-eng.md       [SRC]  Assignment engine: DAG graph, junctions, gateways, conditions and gates (CRITICAL risk)
│   │   ├── 4.3-reg.md       [SRC]  Module registry, workflow composer, condition fields, SPK presets (CRITICAL risk)
│   │   ├── 4.4-stk.md       [SRC]  Stock step (HIGH risk)
│   │   ├── 4.4a-pur.md      [SRC]  Part Purchase step
│   │   ├── 4.5-mec.md       [SRC]  Mechanic Action step
│   │   ├── 4.5a-mbl.md      [SRC]  Mobilisasi step (HIGH risk)
│   │   ├── 4.6-plc.md       [SRC]  Part Replacement + chassis map (HIGH risk)
│   │   ├── 4.7-doc.md       [SRC]  Vehicle documents
│   │   ├── 4.8-cr.md        [SRC]  Change request & amendment
│   │   ├── 4.9-spkd.md      [SRC]  SPK digital document
│   │   ├── 4.10-veh.md      [SRC]  Vehicles & odometer
│   │   ├── 4.11-pm.md       [SRC]  PM, inspections, breakdowns
│   │   ├── 4.11a-brk.md     [SRC]  Report Breakdown
│   │   ├── 4.12-bsl.md      [SRC]  Parts baseline
│   │   ├── 4.12a-ptr.md     [SRC]  Part traceability & performance
│   │   ├── 4.13-inv.md      [SRC]  Parts inventory (HIGH risk)
│   │   ├── 4.14-tyr.md      [SRC]  Tyres & retread
│   │   ├── 4.15-apr.md      [SRC]  Approvals inbox
│   │   ├── 4.16-dsh.md      [SRC]  Role dashboards
│   │   ├── 4.17-sch.md      [SRC]  Maintenance schedule
│   │   ├── 4.18-iam.md      [SRC]  Sign-in, accounts, access
│   │   ├── 4.19-ntf.md      [SRC]  Notifications
│   │   ├── 4.20-mob.md      [SRC]  Mobile app (HIGH risk)
│   │   ├── 4.21-rpt.md      [SRC]  Reports (P1)
│   │   ├── 4.22-ai.md       [SRC]  AI assistant (P1)
│   │   ├── 4.23-bil.md      [SRC]  Customers & invoices
│   │   ├── 4.24-dcl.md      [SRC]  Driver Call to the workshop (DEC-190)
│   │   ├── 4.25-dsc.md      [SRC]  SPK and Report Breakdown group discussion (DEC-192)
│   │   └── 8.1-fup.md       [SRC]  File upload & compression (Photo/Document/PDF + discussion-only Video/Voice, DEC-192)
│   ├── data-model.md        [SRC]  Complete PostgreSQL schema (§9) — dependency order
│   ├── flows.md             [SRC]  User flows by role (FLW-*)
│   ├── ui.md                [SRC]  Layout, screen inventory, key layouts, shared components, navigation, brand
│   ├── ui-action-map.md     [SRC]  Every control on every screen + what it does (C-* + screen rows)
│   ├── traceability.md      [SRC]  Per area: specified, tested, shown, stored, guarded, walked through
│   └── history.md           [SRC]  Superseded decisions, retired requirements, assumption log
├── adr/                     [SRC]  Architecture Decision Records
│   ├── 0001-staging-seed-from-canvas-values.md
│   ├── 0002-interim-review-rule.md
│   ├── 0003-local-trial-seed.md
│   ├── 0004-workflow-graph-gateways-composer.md
│   └── 0005-spk-targets-and-master.md
├── dev-setup.md             [SRC]  Local development setup (WSL, PostgreSQL, Redis)
└── dev-setup-wsl.sh         [SRC]  WSL setup script
```

---

## Design Artifact/ — Visual Target (192 Pages listed in the index, One Per Screen/Dialog/Panel)

```
Design Artifact/
├── index.html               [SRC]  Entry point — screen map with links to all 199 linked artboards/pages listed (Plan G adds SPKDiscussion.html and mobile/MobileSPKDiscussion.html, DEC-192)
├── _kit/                    [SRC]  Shared design kit (bmi.css, kit.js) — tokens, components, interactions
├── shell/                   [SRC]  App shell, sign-in, notification center, user menu, confirm dialogs
├── spk/                     [SRC]  SPK screens (Create, List, Detail, Document, Revisions, WorkflowComposerList, GatewayCondition, etc.; Plan D adds SharedStepComposer.html and SharedStepDetail.html, DEC-188/189; Plan E adds the DriverCall variant of SPKDetail.html, DEC-190; Plan F adds the SPKDetailStockOpname and SPKDetailStockOpnameBlind variants, DEC-191; Plan G adds SPKDiscussion.html — Report phase, SPK phase, text/photo/short-video/voice-note messages, composer, closed archive, rejected archive and no-access states — and the Discussion entry on SPKDetail, SPKList, BreakdownReports and CreateSPKFromReport, DEC-192)
├── steps/                   [SRC]  Step execution screens (one per module, incl. StockTransfer: planning, dispatch, In Transit + receive, verify; Plan D adds the shared-slice states of PartPurchase, Stock, Mechanic, MechanicExternal and DocStep; Plan E adds DriverCall.html — planned day, Start work, map/geofence and verify, DEC-190; Plan F adds StockOpnameSPK.html — Planner configuration, blind count and stop, reveal and reasons, submitted and verify — and the StepVerifyStockOpname variant of StepVerify.html, DEC-191)
├── approvals/               [SRC]  Approval inbox + review screens (Plan F adds CompletionReviewStockOpname and CompletionReviewStockOpnameCounter, DEC-191)
├── fleet/                   [SRC]  Vehicles, documents, chassis, inspections, parts baseline
├── inventory/               [SRC]  Parts, tyres, per-warehouse stock ledger, retread, goods receipts, Stock transfers list (`StockTransfer.html`, DEC-186/187); Plan F adds only the standalone coexistence note to `StockOpname.html` and the SPK-route queue note to `ApprovalsWarehouse.html`/`StockOpnameApproval.html`, DEC-191
├── settings/                [SRC]  All master data screens (incl. SettingsTargets: Warehouse/Pool/Workshop target master, DEC-185: Main warehouse badge, System Admin Set as main warehouse, Warehouse Managers checklist, blocked deactivation DEC-186 — the Plan B ordinary confirmation SettingsTargetsDeactivate is preserved and the blocked Warehouse dialog is the separate SettingsTargetsDeactivateBlocked variant, R49–R53/I9 fix wave; R53 adds the unowned-tyre demount and still-Issued release warehouse chooser to PlacementReplace, CancelSPK and CompletionReview)
├── access/                  [SRC]  Users, roles, permissions, audit
├── dashboard/               [SRC]  Role dashboards
├── schedule/                [SRC]  Maintenance schedule
├── billing/                 [SRC]  Customers & invoices
├── documents/               [SRC]  Document entry/correction
├── setup/                   [SRC]  Setup mode & Go live
├── reports/                 [SRC]  Reports (P1)
├── components/              [SRC]  Shared component references
└── mobile/                  [SRC]  29 mobile screens (Driver, Mechanic, FC, SA, Supervisor/GM; Plan E adds DriverCall.html, screen DriverCallMobile, DEC-190; Plan G adds MobileSPKDiscussion.html — report, SPK/capture, short video + composer, archive/no access — , the Report discussion entry on MobileReports.html, and the `SPK discussion` entry on MechanicMobileStep.html, DEC-192)
```

---

## apps/api/ — NestJS API Server

```
apps/api/
├── src/
│   ├── main.ts              [SRC]  Bootstrap, global pipes, Swagger
│   ├── app.module.ts        [SRC]  Root module — imports all feature modules
│   ├── app.tokens.ts        [SRC]  DI tokens for gateway interfaces (hexagonal)
│   ├── worker.ts            [SRC]  BullMQ worker entry point
│   ├── core/                [SRC]  Domain logic (pure, no framework deps)
│   │   ├── iam/             [SRC]  Identity & access — capabilities, policies, auth
│   │   ├── fleet/           [SRC]  Vehicles, chassis, documents, odometer
│   │   ├── spk/             [SRC]  SPK lifecycle, steps, approvals, assignments
│   │   ├── notifications/   [SRC]  In-app notifications, outbox, delivery
│   │   └── idempotency/     [SRC]  Idempotency key validation
│   ├── http/                [SRC]  Controllers, DTOs, OpenAPI decorators
│   │   ├── auth/            [SRC]  Sign-in, password reset, sessions
│   │   ├── accounts/        [SRC]  Access Manager: accounts, roles, permissions
│   │   ├── role-permissions/ [SRC]  Roles & permissions matrix API
│   │   ├── planner-approval/[SRC]  Planner approval switch API
│   │   ├── spks/            [SRC]  SPK CRUD, approvals, steps, documents
│   │   ├── vehicles/        [SRC]  Vehicles, documents, chassis, odometer
│   │   ├── vehicle-classes/ [SRC]  Vehicle classes & chassis layouts
│   │   ├── document-types/  [SRC]  Document types master
│   │   ├── notifications/   [SRC]  Notification center, bell
│   │   ├── system-mode/     [SRC]  Setup mode & Go live
│   │   ├── openapi/         [SRC]  OpenAPI document generation
│   │   ├── contract.ts      [SRC]  @ApiContract decorator for runtime response validation
│   │   ├── concurrent-update.filter.ts  [SRC]  Optimistic lock exception filter
│   │   ├── contract.interceptor.ts      [SRC]  Response contract interceptor
│   │   ├── health.controller.ts         [SRC]  /health endpoint
│   │   └── idempotency-key.decorator.ts [SRC]  Idempotency key decorator
│   ├── infra/               [SRC]  Infrastructure adapters (implement ports)
│   │   ├── db/              [SRC]  PostgreSQL (Drizzle), migrations, gateways
│   │   │   ├── migrations/  [SRC]  SQL migration files (0001_... to 0010_...)
│   │   │   ├── *.gateway.ts [SRC]  Gateway implementations (implement ports/*)
│   │   │   ├── schema/      [SRC]  Drizzle table definitions
│   │   │   ├── e2e-database-cli.ts [SRC]  Test database management
│   │   │   └── connection.ts [SRC]  Database connection pool
│   │   ├── crypto/          [SRC]  Password hashing, token signing
│   │   ├── email/           [SRC]  Email adapter (console in dev, adapter in prod)
│   │   ├── queue/           [SRC]  BullMQ/Redis queue adapters
│   │   └── clock/           [SRC]  WIB clock (fake in tests)
│   └── ports/               [SRC]  Gateway interfaces (hexagonal — domain depends on these)
│       ├── iam.ts
│       ├── spks.ts
│       ├── vehicles.ts
│       ├── vehicle-classes.ts
│       ├── document-types.ts
│       ├── notifications.ts
│       ├── numbering.ts
│       ├── planner-approval.ts
│       ├── role-permissions.ts
│       ├── accounts.ts
│       ├── idempotency.ts
│       ├── queue.ts
│       ├── clock.ts
│       ├── errors.ts
│       ├── unit-of-work.ts
│       └── system-mode.ts
├── test/                    [SRC]  Integration tests (real PostgreSQL)
├── package.json
├── tsconfig.json
└── vitest.config.mjs
```

---

## apps/web/ — Next.js Web App (App Router, Desktop Browser Only)

```
apps/web/
├── app/                     [SRC]  App Router pages (route segments = folders)
│   ├── (app)/               [SRC]  Authenticated layout group
│   │   ├── spk/             [SRC]  SPK list, detail, create, document
│   │   ├── vehicles/        [SRC]  Vehicles master-detail, overview, edit
│   │   ├── settings/        [SRC]  All master data screens
│   │   ├── access/          [SRC]  Users & roles, permissions matrix, audit log
│   │   ├── approvals/       [SRC]  Approvals inbox, review screens
│   │   ├── schedule/        [SRC]  Maintenance schedule (Planner/FC views)
│   │   ├── inventory/       [SRC]  Parts, tyres, per-warehouse stock, retread, Stock transfers list
│   │   ├── dashboard/       [SRC]  Role dashboards
│   │   └── layout.tsx       [SRC]  AppShell with floating rail, header, bell
│   ├── auth/                [SRC]  Sign-in, password reset, change password
│   ├── layout.tsx           [SRC]  Root layout (fonts, globals.css)
│   └── globals.css          [SRC]  Design tokens + global styles (from DESIGN.md)
├── components/              [SRC]  React components
│   ├── shell/               [SRC]  AppShell, Bell, NotificationCenter, UserMenu, confirm dialogs
│   ├── spk/                 [SRC]  SpkList, SpkDetail, CreateSPK, StepTracker, StepCard, SpkDocument
│   ├── steps/               [SRC]  Stock, StockTransfer, Mechanic, PartCheck, PartPurchase, Mobilisasi, Placement, DocStep
│   ├── fleet/               [SRC]  Vehicles, VehicleOverview, AddVehicle, VehicleEdit, VehicleChassis
│   ├── settings/            [SRC]  SettingsHome, ChassisLayouts, DocumentTypes, SPKPresets, etc.
│   ├── access/              [SRC]  UsersRoles, AMAccountForm, AMRolesPermissions, AMAccessHistory, AuditLog
│   ├── approvals/           [SRC]  Approvals, ApprovalReview, AmendmentReview, CompletionReview
│   ├── inventory/           [SRC]  GoodsReceipts, StockCard, StockTransfers, ReceiveTyres, RetreadDispatch, etc.
│   ├── schedule/            [SRC]  MaintenanceSchedule, ScheduleMonth
│   ├── dashboard/           [SRC]  Role-specific dashboard components
│   ├── kit/                 [SRC]  Design system kit: Button, BusyButton, StatusPill, Tabs, DataTable, Icon, Input, Select, Dialog, ConfirmDialog, useLeaveGuard, useTablePreferences
│   └── ui/                  [SRC]  Primitive UI components (if any)
├── lib/                     [SRC]  Utilities & API clients
│   ├── api-client.ts        [SRC]  Generated from OpenAPI (packages/api-client)
│   ├── spks-api.ts          [SRC]  SPK-specific API helpers
│   ├── vehicles-api.ts      [SRC]  Vehicle API helpers
│   ├── system-mode-api.ts   [SRC]  System mode API helpers
│   ├── allowed-actions.ts   [SRC]  allowedActions hook for UI permissions
│   └── utils.ts             [SRC]  Formatters (Indonesian numbers, WIB dates), validators
├── e2e/                     [SRC]  Playwright E2E tests
│   ├── flows/               [SRC]  One spec per FLW (FLW-PLN-01.spec.ts, etc.)
│   ├── accounts.ts          [SRC]  Test accounts per role
│   ├── global-setup.ts      [SRC]  E2E database setup
│   └── fixtures/            [SRC]  Test fixtures
├── public/                  [SRC]  Static assets
├── package.json
├── tsconfig.json
├── next.config.ts
├── playwright.config.ts
├── vitest.config.mjs
└── AGENTS.md                [SRC]  Web-specific agent notes
```

---

## apps/mobile/ — Expo React Native (Android, Release 1)

```
apps/mobile/
├── app/                     [SRC]  Expo Router screens
│   ├── (auth)/              [SRC]  Sign-in, profile
│   ├── (app)/               [SRC]  Authenticated tabs per role
│   │   ├── driver/          [SRC]  Dashboard, Inspection, Report Breakdown, Odometer, History
│   │   ├── mechanic/        [SRC]  My Steps, Step screens (Mechanic, Part Check, Placement, Mobilisasi)
│   │   ├── fc/              [SRC]  Schedule, Fleet, Alerts, Part Purchase
│   │   ├── sa/              [SRC]  Field menu, Report Breakdown, Inspection
│   │   └── supervisor/      [SRC]  Approvals, Review, Fleet (P1)
│   └── _layout.tsx          [SRC]  Root layout, providers
├── src/                     [SRC]  Shared mobile code
│   ├── components/          [SRC]  Mobile-specific components
│   ├── hooks/               [SRC]  Mobile hooks (camera, location, offline queue, push)
│   ├── lib/                 [SRC]  API client, storage (Expo SecureStore, SQLite)
│   └── utils/               [SRC]  Formatters, validators
├── app.json                 [SRC]  Expo config (name, icons, permissions, plugins)
├── package.json
└── tsconfig.json
```

---

## packages/ — Shared Libraries

```
packages/
├── shared/                  [SRC]  **Core shared package** — imported by api, web, mobile
│   ├── src/
│   │   ├── enums/           [SRC]  All PRD §9.1 enums (role_t, spk_status_t, vehicle_status_t, etc.)
│   │   ├── machines/        [SRC]  State machine tables + transition() functions (SM-SPK, SM-STEP, SM-VEH, etc.)
│   │   ├── schemas/         [SRC]  Zod validation schemas (mirror DB constraints)
│   │   ├── utils/           [SRC]  Numbering, money, date/time, Indonesian format helpers
│   │   ├── constants/       [SRC]  Rule constants (tolerances, markup, numbering formats)
│   │   ├── types/           [SRC]  TypeScript types for API contracts
│   │   └── index.ts         [SRC]  Barrel export
│   ├── test/                [SRC]  Unit tests for shared logic
│   ├── package.json
│   └── vitest.config.mjs
├── api-client/              [GEN]  Generated from OpenAPI (pnpm gen:client)
│   ├── src/
│   │   ├── schema.gen.ts    [GEN]  Zod schemas from OpenAPI
│   │   ├── client.gen.ts    [GEN]  Typed API client
│   │   └── index.ts         [GEN]  Barrel export
│   └── openapi.json         [GEN]  OpenAPI spec from API server
├── chassis-map/             [SRC]  Standalone map library (geometry + React component + snapshot tests)
│   ├── src/
│   │   ├── geometry/        [SRC]  Layout parsing, position generation, SVG rendering
│   │   ├── components/      [SRC]  ChassisMap React component
│   │   └── index.ts         [SRC]  Barrel export
│   ├── test/                [SRC]  116 SVG image snapshot tests (launch + generated layouts)
│   └── package.json
└── config/                  [SRC]  Shared tooling config (ESLint, Prettier, TypeScript bases)
    ├── eslint.config.mjs
    ├── prettier.config.mjs
    └── tsconfig.base.json
```

---

## Key File Relationships

| If you're working on... | Read these first |
|-------------------------|------------------|
| **SPK API** | `apps/api/src/ports/spks.ts` → `apps/api/src/core/spk/` → `apps/api/src/http/spks/` → `packages/shared/src/schemas/spk.ts` |
| **SPK Web UI** | `Design Artifact/spk/` → `apps/web/components/spk/` → `apps/web/app/(app)/spk/` → `apps/web/lib/spks-api.ts` |
| **SPK targets (Plan B, backlog TASK-320/TASK-329)** | `docs/adr/0005-spk-targets-and-master.md` → `specs/design.md` §5.45 → `docs/prd/data-model.md` §9.6/§9.13 (`spk_targets`; `spks.target_type`/`target_id`; `goods_issues.target_type`/`target_id`; `assignment_modules.allowed_target_types`) → target master permissions `targets.read`/`targets.manage` (PRD §2.4) → `Design Artifact/settings/SettingsTargets.html` plus the target-aware `spk/CreateSPK.html`, `SPKList.html`, `SPKDetail.html`, `SPKDocument.html`. No application code exists yet; DEC-185 is spec only. |
| **Shared steps across SPKs (Plan D, backlog TASK-323/TASK-324/TASK-325)** | `docs/adr/0007-shared-steps-and-slices.md` → `specs/design.md` §5.48/§5.49 → `docs/prd/data-model.md` §9.6/§9.13.2 (`shared_steps`, `shared_step_requirements`, `shared_step_entries`, `shared_step_allocations`, `shared_step_files`, `shared_step_events`, `spk_assignments.shared_step_id`, `assignment_modules.shareable`, `goods_issues.shared_step_id`, `goods_receipts.shared_step_id`, `goods_receipt_items.shared_step_allocation_id`, `tyres.shared_step_id`) → future `apps/api/src/ports/shared-steps.ts`, `apps/api/src/core/engine/shared-steps/`, `apps/api/src/modules/shared-step/` and `packages/shared/src/schemas/shared-step.ts` (names from §5.48; no code exists yet) → `Design Artifact/spk/SharedStepComposer.html`, `Design Artifact/spk/SharedStepDetail.html` and the shared-slice states of `Design Artifact/steps/PartPurchase.html`, `Stock.html`, `Mechanic.html`, `MechanicExternal.html`, `DocStep.html` |
| **Driver Call to the workshop (Plan E, backlog TASK-326/TASK-327)** | `docs/adr/0008-driver-call-schedule-geofence.md` → `specs/design.md` §5.50 → `docs/prd/areas/4.24-dcl.md` (REQ-DCL-001..010, AC-DCL-001..012), `4.17-sch.md` (REQ-SCH-008..010, AC-SCH-006..008), `4.20-mob.md` (REQ-MOB-011..014, AC-MOB-006..008), `4.19-ntf.md` matrix rows → `docs/prd/data-model.md` §9.6/§9.11/§9.13.3 (`driver_call_details`, `spk_targets.geofence_radius_m`, `mobilisation_location_trail` reused with `ix_mobilisation_location_trail_assignment`) → capability `drivercall.execute` (Driver; System Admin on behalf under RL-3; no new role) and `BR-21` → artboards `Design Artifact/steps/DriverCall.html#DriverCall`, `Design Artifact/mobile/DriverCall.html#DriverCallMobile`, the DriverCall variant of `SPKDetail.html`, `MaintenanceSchedule.html`, `SettingsTargets.html` → flows FLW-PLN-19, FLW-DRV-05, FLW-DRV-06. TASK-326 (phase 6: server/web, schedule event hooks, tests) and TASK-327 (phase 7: Driver mobile) unchecked |
| **Stock Opname via SPK (Plan F, backlog TASK-328)** | `docs/adr/0009-stock-opname-via-spk.md` → `specs/design.md` §5.51 → `docs/prd/data-model.md` §9.8/§9.13.4 (`approval_route_t`, `stock_adjustments.approval_route`/`spk_id`/`assignment_id`/`counted_at`, `stock_adjustment_items.is_counted` + nullable `physical_qty`, `stock_adjustment_spk_guard()`, `stock_adjustment_item_spk_guard()`, `uq_stock_adjustments_spk_assignment`) → `docs/prd/areas/4.13-inv.md` REQ-INV-027..031 (AC-INV-028..039, AC-INV-004) and `4.15-apr.md` AC-APR-006 → `Design Artifact/steps/StockOpnameSPK.html` (`StockOpnameSPK`, `StockOpnameSPKConfig`, `StockOpnameSPKStopped`, `StockOpnameSPKRevealed`, `StockOpnameSPKSubmitted`, `StockOpnameSPKVerify`), `spk/SPKDetail.html#SPKDetailStockOpname(Blind)`, `steps/StepVerify.html#StepVerifyStockOpname`, `approvals/CompletionReview.html#CompletionReviewStockOpname(Counter)`; the standalone `inventory/StockOpname.html` keeps its behaviour with only a coexistence label. No application code or SQL exists yet: the data-model text is the forward contract for TASK-328. |
| **Multi-warehouse stock and Stock Transfer (Plan C, backlog TASK-321/TASK-322)** | `docs/adr/0006-multi-warehouse-and-stock-transfer.md` → `specs/design.md` §5.46/§5.47 → `docs/prd/data-model.md` §9.8/§9.9/§9.13.1 (`warehouse_parts`, `warehouse_users`, `warehouse_id`, `inventory_main_warehouse_id`, `stock_transfers`, `stock_transfer_items`, `stock_transfer_item_lots`, `Transfer_Out`/`Transfer_In`, SM-XT) → `docs/prd/areas/4.13-inv.md` REQ-INV-015..026 → `Design Artifact/inventory/{Inventory,StockCard,StockTransfer,...}.html`, `Design Artifact/steps/StockTransfer.html`, `Design Artifact/settings/SettingsTargets.html`; implementation in `core/inventory/stock-ledger.ts`, `warehouse-scope.ts`, `transfer-service.ts` and `modules/stock-transfer/` (docs only so far — TASK-321/TASK-322/TASK-507 are unchecked). Final-review rulings R49–R52: TASK-321 migration 0026 is part-stock only; TASK-501 creates `tyres` (`warehouse_id` nullable until first stock entry) and the tyre documents with their `warehouse_id` from the start plus the deferred `stock_transfer_items.tyre_id` FK; TASK-322 is the phase-3 part-line core; TASK-507 delivers the phase-5 tyre lines and AC-INV-024; TASK-508/AC-PUR-007 and TASK-513/AC-PUR-008 own the R51/R53 chosen-warehouse rule for every in-warehouse demount condition (Needs_Retread, Worn_Out, Back to stock) and still-Issued release; TASK-507 carries REQ-INV-024 for the tyre-line half |
| **SPK and Report Breakdown group discussion (Plan G, backlog TASK-330/TASK-331)** | `docs/adr/0010-spk-group-discussion.md` → `specs/design.md` §5.52 → `docs/prd/areas/4.25-dsc.md` (REQ-DSC-001..010, AC-DSC-001..021), `4.1-spk.md`, `4.11a-brk.md`, `8.1-fup.md` → `docs/prd/data-model.md` §9.6/§9.12/§9.13.5 (`spk_discussions`, `spk_discussion_messages`, `spk_discussion_attachments`; extended `stored_files` with Video/Voice, `duration_ms`, `purge_requested_at`, `purged_at`, `purge_attempts`, `PurgePending`/`Purged`; guards `spk_discussion_guard()`, `spk_discussion_close_guard()`, `spk_discussion_message_guard()`, deferred `spk_discussion_message_content_guard()`, `spk_discussion_attachment_guard()`, `stored_files_purge_guard()` (BEFORE INSERT OR UPDATE); TX-27..32 and TX-13/14/23/24 hooks) → Design Artifact `spk/SPKDiscussion.html` (Report phase, SPK phase, composer, closed archive, rejected archive, no access) and `mobile/MobileSPKDiscussion.html` (report, SPK/capture, short video + composer, archive/no access), with entries on `SPKDetail`, `SPKList`, `MechanicMobileStep`, `BreakdownReports`, `CreateSPKFromReport`, `MobileReports` and the index (199 pages) → backlog `TASK-330` (phase 6 server/web core, 16 AC-DSC homes) and `TASK-331` (phase 7 phone UI/capture, AC-DSC-010..012, direct route), `TASK-707` (`MobileReports` entry, AC-DSC-020) and `TASK-712` (`MechanicMobileStep` entry, AC-DSC-021; depends TASK-331). DEC-192; BR-22; no new role or permission code (`discussion.read`/`discussion.post` are thread `allowedActions`); DEC-31/NFR-06 discussion-only Video/Voice exception; text and attachment metadata retained, media purged at terminal closure with retry; flows FLW-PLN-21, FLW-FC-07, FLW-MEC-14; evidence `docs/superpowers/plans/evidence/2026-12-20-g-*.png` (17). Final-review R66–R70 rulings applied: reporter = `breakdown_reports.entered_by`; migration create → backfill (final triggers not yet enabled) → install final guards; phone entries on `MobileReports` and `MechanicMobileStep` only; discussion media served only through the API (authenticated proxy or range stream), never via a pre-signed URL or redirect |
| **Parts API** | `apps/api/src/ports/parts.ts` → `apps/api/src/core/inventory/part-service.ts` → `apps/api/src/infra/db/part-gateways.ts` (with `holdActive` for the document tasks) → `apps/api/src/http/parts/` → `packages/shared/src/{parts/index.ts,schemas/parts.ts}` |
| **Parts Web UI** | `Design Artifact/inventory/` → `apps/web/components/inventory/` → `apps/web/app/(app)/inventory/` → `apps/web/lib/parts-api.ts` |
| **Goods Receipt API** | `apps/api/src/ports/goods-receipts.ts` → `apps/api/src/core/inventory/{receipt,correction}-service.ts` → `apps/api/src/infra/db/receipt-gateways.ts` → `apps/api/src/http/goods-receipts/` → `packages/shared/src/{receipts/index.ts,schemas/goods-receipts.ts}` |
| **Goods Receipt Web UI** | `Design Artifact/inventory/` → `apps/web/components/inventory/Receipt*.tsx` → `apps/web/app/(app)/inventory/receipts/` → `apps/web/lib/receipts-api.ts` |
| **Stock card API** | `apps/api/src/ports/stock-cards.ts` → `apps/api/src/core/inventory/{stock-card-service,stock-card-file}.ts` → `apps/api/src/infra/db/stock-card-gateways.ts` → `apps/api/src/http/{parts,stock-cards}/` → `packages/shared/src/schemas/stock-cards.ts` |
| **Stock card Web UI** | `Design Artifact/inventory/` → `apps/web/components/inventory/{StockCardPage,StockCardExport}.tsx` → `apps/web/app/(app)/inventory/stock-card/` → `apps/web/lib/parts-api.ts` |
| **Exports (shared)** | `apps/api/src/ports/exports.ts` → `apps/api/src/core/exports/csv.ts` → `apps/api/src/infra/files/exceljs-spreadsheet-writer.ts`; web: `apps/web/components/kit/use-export.ts` → `apps/web/lib/export-file.ts` |
| **Date fields (shared)** | `apps/web/components/kit/date-field.ts` (a date that does not exist is not an empty field) → `packages/shared/src/schemas/wib-day.ts` (a day in a query); E2E: `apps/web/e2e/date-helpers.ts` |
| **Vehicle API** | `apps/api/src/ports/vehicles.ts` → `apps/api/src/core/fleet/` → `apps/api/src/http/vehicles/` |
| **Vehicle Web UI** | `Design Artifact/fleet/` → `apps/web/components/fleet/` → `apps/web/app/(app)/vehicles/` |
| **Permissions** | `PRD.md §2.4` → `packages/shared/src/enums/permissions.ts` → `apps/api/src/core/iam/` → `apps/api/src/ports/iam.ts` |
| **State Machines** | `PRD.md §3` → `packages/shared/src/machines/` → `packages/shared/src/schemas/*-status.ts` |
| **Database** | `docs/prd/data-model.md` → `apps/api/src/infra/db/migrations/` → `apps/api/src/infra/db/schema/` |
| **Design Tokens** | `DESIGN.md` → `apps/web/app/globals.css` → `Design Artifact/_kit/bmi.css` |

---

## Generated vs Source Files — Critical Distinction

| File | Type | Edit? |
|------|------|-------|
| `specs/tasks.md` | **[GEN]** | **NO** — edit `specs/tools/tasks.source.mjs` then run `node specs/tools/build-tasks.mjs` |
| `specs/requirements.md` | **[GEN]** | **NO** — generated from PRD |
| `specs/design.md` | **[GEN]** | **NO** — generated from PRD + decisions |
| `packages/api-client/src/*` | **[GEN]** | **NO** — run `pnpm gen:client` from API changes |
| `apps/api/src/infra/db/migrations/*.sql` | **[SRC]** | **YES** — create new migration file for schema changes |
| `Design Artifact/**/*.html` | **[SRC]** | **YES** — visual target; artboard wins over DESIGN.md (DEC-96) |
| `docs/prd/**/*.md` | **[SRC]** | **YES** — part of PRD; changes require PO approval |
| `PRD.md` | **[SRC]** | **YES** — core spec; PO approval required |

---

*Last updated: 2026-12-20 | Matches actual directory structure as of this session*
