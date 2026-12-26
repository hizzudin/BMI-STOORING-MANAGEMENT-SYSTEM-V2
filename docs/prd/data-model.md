# 9. Data model

> Part of the BMI Stooring System spec (§9 data model). Core rules, roles, state machines, business rules and decisions: [PRD.md](../../PRD.md). Section numbers and IDs are unchanged from the single-file PRD v2.4.


This is the final schema in PostgreSQL syntax, the database of 8.2; any relational database with transactions can implement it. It already includes every later decision, so there are no ALTER steps to replay. File columns (file\_url, photo\_url, receipt\_url) hold the storage\_key of a Ready row in stored\_files (9.12), never a public URL (8.1, NFR-13). Tables appear in dependency order except where 9.13 notes a circular key.

## 9.0 Conventions

- Every table has `id BIGINT PRIMARY KEY GENERATED ALWAYS AS IDENTITY`, `created_at TIMESTAMP NOT NULL DEFAULT now()` and `updated_at TIMESTAMP`; they are left out below.
- `-- SD` = soft delete (`deleted_at TIMESTAMP`); unique indexes on such tables ignore deleted rows. Every foreign key is `ON DELETE RESTRICT`.
- `-- OL` = optimistic lock (`version INT NOT NULL DEFAULT 1`).
- `-- AO` = append-only: no UPDATE or DELETE is allowed; the one controlled exception is `spk_documents`, whose three PDF columns the worker sets together once under its trigger (DEC-172).
- Money `NUMERIC(14,2)`, unit cost `NUMERIC(14,4)`; dates `DATE`, timestamps `TIMESTAMP`.
- `-- guard` = also enforced in the service layer (section 5); the database check is the second line of defence.

## 9.1 Enumerations

```sql
CREATE TYPE role_t            AS ENUM ('Planner','Mechanic','Warehouse_Manager','Supervisor','GM','System_Admin','Access_Manager','Driver','Field_Coordinator','Accounting');
CREATE TYPE vehicle_status_t  AS ENUM ('Active','Repair','Blocked','OFF','Inactive');   -- OFF: a scheduled SPK ran past its planned day while in Repair (SM-VEH, DEC-92)
CREATE TYPE doc_status_t      AS ENUM ('Valid','Warning','Expired','Missing');
CREATE TYPE odo_source_t      AS ENUM ('Admin','Driver','Mechanic','GPS');   -- Mechanic: the inspection of REQ-BRK-008
CREATE TYPE trigger_t         AS ENUM ('Mileage','Time');
CREATE TYPE alert_type_t      AS ENUM ('PM','Part_Item','Tyre','Document');
CREATE TYPE alert_status_t    AS ENUM ('Pending','Converted_To_SPK','Dismissed');
CREATE TYPE spk_status_t       AS ENUM ('Draft','Pending_Approval','Rejected','Active','In_Progress','Pending_Verification','Pending_Amendment','Completed','Cancelled');
CREATE TYPE spk_source_t       AS ENUM ('System_PM','Tyre_Alert','Part_Item_Alert','Document_Alert','Breakdown_Report','Part_Check','Manual_Planner','Manual_Admin');
CREATE TYPE report_kind_t      AS ENUM ('Breakdown','Inspection_Fail');   -- REQ-BRK-001, REQ-BRK-009
CREATE TYPE report_status_t    AS ENUM ('New','Converted','Rejected');    -- SM-BRK
CREATE TYPE spk_category_t     AS ENUM ('PM','Corrective','Tyre','Document','Other');   -- DEC-85
CREATE TYPE target_kind_t      AS ENUM ('Vehicle','Warehouse','Pool','Workshop');   -- the SPK target kinds: exactly these four, no Other (REQ-SPK-024, DEC-185); spk_targets.kind is restricted to the last three
CREATE TYPE asg_status_t      AS ENUM ('Locked','Open','In_Progress','Submitted','Verified','Skipped');
CREATE TYPE next_unlock_t     AS ENUM ('On_Submit','After_Verified');   -- Next step opens of an assignment step (REQ-ENG-022, DEC-183)
CREATE TYPE junction_mode_t   AS ENUM ('AND','XOR','OR');               -- per-node Join/Split mode (REQ-ENG-018, REQ-ENG-019, DEC-183)
CREATE TYPE junction_kind_t   AS ENUM ('And_Split','Xor_Split','Or_Split','And_Join','Xor_Join','Or_Join');   -- gateway kind (REQ-ENG-019, DEC-183)
CREATE TYPE gateway_status_t  AS ENUM ('Locked','Pending','Needs_Decision','Done');   -- gateway control status, never a step status (REQ-ENG-019, REQ-ENG-024, DEC-183)
CREATE TYPE workflow_node_kind_t AS ENUM ('Step','Gateway');            -- a graph node reference: Step = spk_assignments, Gateway = spk_gateways
CREATE TYPE junction_decision_source_t AS ENUM ('Auto','Manual','Default');   -- what decided an XOR/OR split (R-04, REQ-ENG-021, DEC-183)
CREATE TYPE approval_stage_t  AS ENUM ('Creation','Completion','Amendment');
CREATE TYPE approval_action_t AS ENUM ('Submit','Approve','Reject','Cancel','Request_Completion');
CREATE TYPE cr_status_t       AS ENUM ('Submitted','In_Revision','Pending_Approval','Approved','Rejected');
CREATE TYPE part_source_t     AS ENUM ('Warehouse');   -- the Stock step cuts stock only; outside purchases live in spk_purchases (DEC-60)
CREATE TYPE invoice_status_t  AS ENUM ('Draft','Issued','Paid','Void');
CREATE TYPE location_capture_t AS ENUM ('Captured','Denied','Unavailable');
CREATE TYPE team_t            AS ENUM ('Internal','External');
CREATE TYPE attachment_t      AS ENUM ('Invoice','Repair_Photo','Document_Scan','Receipt','DVIR_Photo','Check_Photo');
CREATE TYPE tyre_type_t       AS ENUM ('Tube','Tubeless');
CREATE TYPE placement_act_t   AS ENUM ('Baseline','Mount','Rotate','Demount','Scrap');
CREATE TYPE stock_tx_t        AS ENUM ('OB','GR','GRC','GI','GIR','SA','Transfer_Out','Transfer_In');   -- opening balance, receipt, receipt correction, issue, issue reversal, stock opname, Stock Transfer dispatch at the source, Stock Transfer receipt at the destination (DEC-187)
CREATE TYPE stock_transfer_status_t AS ENUM ('Draft','Sent','In_Transit','Received','Closed','Cancelled');   -- SM-XT of PRD 3.7 (DEC-187, REQ-INV-022 to REQ-INV-026)
CREATE TYPE shared_step_status_t AS ENUM ('Draft','In_Progress','Submitted','Closed','Cancelled');   -- shared_steps.status (Plan D, DEC-188, REQ-ENG-027): Draft before the header run has started (runStarted false); In_Progress from the run start until every requirement is Fulfilled or Replaced/residual-closed and every connected slice is Submitted, Verified or closed through a residual; Submitted only then when at least one slice is Submitted and every connected slice is Submitted/Verified (fixed); Closed when every requirement is settled and every slice is Verified or closed through a residual; an Unable requirement alone never settles the header; Cancelled only by whole-step removal before the run or all connected SPKs cancelled before the start (R-25). Never derived as Cancelled: sharedHeaderStatus returns Draft, In_Progress, Submitted or Closed
CREATE TYPE reason_t          AS ENUM ('Damaged','Entry_Error','Lost','Found');
CREATE TYPE approval_route_t  AS ENUM ('Standalone','SPK');   -- stock_adjustments.approval_route: the standalone Warehouse-tab route (REQ-INV-010/011) or the Stock Opname step of a Warehouse-target SPK posted at SPK completion approval (DEC-191, REQ-INV-027..031)
CREATE TYPE ai_provider_t     AS ENUM ('OpenAI','Anthropic');
-- Guard of assignment_modules.allowed_target_types (REQ-REG-009, REQ-SPK-028): non-empty, no NULL entry, a subset of the four target kinds and no duplicate. Immutable so it can be used in a column CHECK.
CREATE FUNCTION target_kinds_valid(ks target_kind_t[]) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT ks IS NOT NULL
     AND cardinality(ks) > 0
     AND NOT EXISTS (SELECT 1 FROM unnest(ks) AS k WHERE k IS NULL)
     AND ks <@ ARRAY['Vehicle','Warehouse','Pool','Workshop']::target_kind_t[]
     AND (SELECT count(*) FROM unnest(ks) AS k) = (SELECT count(DISTINCT k) FROM unnest(ks) AS k)
$$;
-- Modules and tyre statuses are rows, not enums: assignment_modules (9.6), tyre_statuses (9.9).
```

## 9.2 Identity, access and audit

```sql
CREATE TABLE users (                          -- SD
  name VARCHAR(100) NOT NULL,
  nip VARCHAR(20),                            -- alphanumeric 1-20, unique; required for a new account (DEC-171, DEC-172)
  email VARCHAR(150) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  failed_logins SMALLINT NOT NULL DEFAULT 0,
  must_change_password BOOLEAN NOT NULL DEFAULT true,   -- REQ-IAM-009
  locked_until TIMESTAMP                      -- 5 failed sign-ins lock 15 minutes [A]
);
CREATE UNIQUE INDEX uq_users_nip ON users (nip) WHERE nip IS NOT NULL AND deleted_at IS NULL;   -- DEC-171, DEC-172
CREATE TABLE auth_sessions (                  -- one signed-in device (NFR-05, DEC-114)
  user_id BIGINT NOT NULL REFERENCES users(id),
  client VARCHAR(10) NOT NULL CHECK (client IN ('web','mobile')),
  refresh_token_hash VARCHAR(64) NOT NULL UNIQUE,   -- SHA-256 of the current refresh token; it rotates on every refresh
  last_seen_at TIMESTAMP NOT NULL DEFAULT now(),    -- web: ends 30 minutes after this
  expires_at TIMESTAMP NOT NULL,              -- mobile: created_at + 30 days
  revoked_at TIMESTAMP                        -- sign out, password change, reset, deactivation
);
CREATE INDEX ix_auth_sessions_user ON auth_sessions (user_id) WHERE revoked_at IS NULL;
CREATE TABLE password_reset_tokens (          -- Forgot password? link (DQ-02, DEC-102, DEC-114)
  user_id BIGINT NOT NULL REFERENCES users(id),
  token_hash VARCHAR(64) NOT NULL UNIQUE,     -- SHA-256 of the token in the link; the token itself is never stored
  expires_at TIMESTAMP NOT NULL,              -- created_at + 60 minutes
  used_at TIMESTAMP                           -- works once; a newer link or a password change voids the older ones
);
-- Service layer: a password change or reset, an Access Manager reset and a deactivation revoke every open auth_sessions row of the user.
CREATE TABLE user_roles (
  user_id BIGINT NOT NULL REFERENCES users(id),
  role role_t NOT NULL,
  PRIMARY KEY (user_id, role)
);
CREATE UNIQUE INDEX uq_one_role_per_user ON user_roles (user_id);                            -- BR-14
CREATE UNIQUE INDEX uq_one_system_admin  ON user_roles (role) WHERE role = 'System_Admin';   -- BR-14
CREATE TABLE role_permissions (               -- [A] permission matrix of 2.2, edited by the Access Manager
  role role_t NOT NULL,
  permission_code VARCHAR(60) NOT NULL,       -- for example spk.create, spk.approve, stock.issue
  allowed BOOLEAN NOT NULL,
  is_locked BOOLEAN NOT NULL DEFAULT false,   -- fixed by a business rule; cannot be changed
  PRIMARY KEY (role, permission_code)
);
CREATE TABLE audit_logs (                     -- AO; the one exception (DEC-57, DEC-138): the monthly archive job deletes rows older than one year, in a transaction with SET LOCAL bmi.audit_archive = 'on', after the month is written to storage
  entity VARCHAR(60) NOT NULL,
  entity_id BIGINT NOT NULL,
  action VARCHAR(40) NOT NULL,
  before JSONB,
  after JSONB,
  reason TEXT,
  user_id BIGINT REFERENCES users(id),
  user_role role_t,
  self_decision BOOLEAN NOT NULL DEFAULT false,   -- Self-approved or Self-verified
  at TIMESTAMP NOT NULL DEFAULT now()
);
CREATE INDEX ix_audit_entity ON audit_logs (entity, entity_id);
-- Moving System_Admin (Access_Manager only): one transaction deletes the old user_roles row, inserts the new one, writes audit_logs.
-- Service layer: refuse to deactivate or soft-delete the user who holds System_Admin.
```

## 9.3 Fleet, chassis and odometer

```sql
CREATE TABLE chassis_layouts (
  code VARCHAR(40) NOT NULL,
  name VARCHAR(100) NOT NULL,
  version INT NOT NULL DEFAULT 1,
  definition JSONB NOT NULL,                  -- axles in order: role (Steer, Drive, Trailer), tyres per side (1 or 2), spacing; front drawing (None, Fifth_wheel, Kingpin); spare_count (REQ-PLC-017)
  axle_count SMALLINT NOT NULL CHECK (axle_count > 0),
  tyre_count SMALLINT NOT NULL CHECK (tyre_count > 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (code, version)
);
CREATE TABLE vehicle_classes (
  code VARCHAR(30) NOT NULL UNIQUE,           -- Tractor_Head, Trailer_Tail, Wingbox_Rigid, Pickup_Patrol, Light_Van, future classes
  unit_kind VARCHAR(7) NOT NULL DEFAULT 'Powered' CHECK (unit_kind IN ('Powered','Towed')),   -- Towed: no odometer, days only (REQ-PLC-018)
  name VARCHAR(100) NOT NULL,
  default_chassis_layout_id BIGINT NOT NULL REFERENCES chassis_layouts(id),
  is_active BOOLEAN NOT NULL DEFAULT true
);
CREATE TABLE part_positions (                 -- generated from a layout's definition when the layout is saved
  chassis_layout_id BIGINT NOT NULL REFERENCES chassis_layouts(id),
  code VARCHAR(40) NOT NULL,                  -- for example A2_LO
  position_kind VARCHAR(5) NOT NULL DEFAULT 'Wheel' CHECK (position_kind IN ('Wheel','Spare')),   -- REQ-PLC-019
  axle_index SMALLINT,                        -- NULL for a Spare position
  side VARCHAR(5) CHECK (side IN ('Left','Right')),   -- NULL for a Spare position
  CHECK (position_kind = 'Spare' OR (axle_index IS NOT NULL AND side IS NOT NULL)),
  ordinal SMALLINT NOT NULL,                  -- inner or outer on a dual axle
  label VARCHAR(80) NOT NULL,
  UNIQUE (chassis_layout_id, code)
);
CREATE TABLE vehicles (                       -- SD, OL
  license_plate VARCHAR(20) NOT NULL UNIQUE,
  vin VARCHAR(30) UNIQUE,
  engine_number VARCHAR(30),
  vehicle_class_id BIGINT NOT NULL REFERENCES vehicle_classes(id),
  chassis_layout_id BIGINT NOT NULL REFERENCES chassis_layouts(id),   -- layout version in use
  brand VARCHAR(50), model VARCHAR(50), year SMALLINT,
  fuel_type VARCHAR(20),
  customer_id BIGINT REFERENCES customers(id),   -- REQ-BIL-001; NULL = not billable (9.14)
  current_odometer INT NOT NULL DEFAULT 0 CHECK (current_odometer >= 0),   -- latest reading that is not voided, mainly from the Driver's daily inspection (DEC-76); stays 0 for a Towed unit (REQ-PLC-018); axle and tyre counts are read from the layout (DEC-80)
  status vehicle_status_t NOT NULL DEFAULT 'Active',                       -- derived (SM-VEH)
  deactivated_at TIMESTAMP,
  deactivate_reason TEXT,
  version INT NOT NULL DEFAULT 1
);
CREATE TABLE drivers (                        -- SD
  user_id BIGINT UNIQUE REFERENCES users(id), -- the driver's mobile account (R1 step 7); NULL until it is created
  name VARCHAR(100) NOT NULL,
  assigned_vehicle_id BIGINT REFERENCES vehicles(id)
);
CREATE TABLE odometer_logs (
  vehicle_id BIGINT NOT NULL REFERENCES vehicles(id),
  reading INT NOT NULL CHECK (reading > 0),
  reading_at TIMESTAMP NOT NULL,              -- when it was read, not when entered
  source odo_source_t NOT NULL,
  note TEXT,
  jump_warning BOOLEAN NOT NULL DEFAULT false,   -- more than 1.500 km per day
  recorded_by BIGINT REFERENCES users(id),
  void_requested_by BIGINT REFERENCES users(id), -- [A]
  voided_at TIMESTAMP,
  voided_by BIGINT REFERENCES users(id),      -- must hold System_Admin
  void_reason TEXT,
  CHECK (voided_at IS NULL OR (voided_by IS NOT NULL AND void_reason IS NOT NULL))
);
-- trigger (BR-09): reading >= the last reading of the vehicle WHERE voided_at IS NULL; then refresh vehicles.current_odometer
```

## 9.4 Documents

```sql
CREATE TABLE document_types (
  code VARCHAR(30) NOT NULL UNIQUE,           -- STNK_Annual, STNK_5Year, KIR, Insurance, ...
  name VARCHAR(100) NOT NULL,
  usual_validity_months SMALLINT,             -- prefills the new expiry on renewal (REQ-DOC-007)
  warning_days SMALLINT NOT NULL DEFAULT 30 CHECK (warning_days > 0),  -- also edited in Settings: Alert rules (DEC-86)
  preset_id BIGINT REFERENCES spk_presets(id), -- preset of the SPK its expiry alert drafts (REQ-PM-008); moved to each new version of that preset (DEC-162)
  receipt_required BOOLEAN NOT NULL DEFAULT true,
  is_active BOOLEAN NOT NULL DEFAULT true
);
CREATE TABLE document_type_classes (          -- which classes must have the type
  document_type_id BIGINT NOT NULL REFERENCES document_types(id),
  vehicle_class_id BIGINT NOT NULL REFERENCES vehicle_classes(id),
  PRIMARY KEY (document_type_id, vehicle_class_id)
);
CREATE TABLE vehicle_documents (              -- SD, the current document per type
  vehicle_id BIGINT NOT NULL REFERENCES vehicles(id),
  document_type_id BIGINT NOT NULL REFERENCES document_types(id),
  document_number VARCHAR(60) NOT NULL,
  issuer VARCHAR(150),
  issue_date DATE,
  expiry_date DATE NOT NULL,
  status doc_status_t NOT NULL DEFAULT 'Valid',   -- set by the daily job; Missing is derived for a required type with no row
  file_url VARCHAR(500) NOT NULL
);
CREATE UNIQUE INDEX uq_vehicle_doc ON vehicle_documents (vehicle_id, document_type_id) WHERE deleted_at IS NULL;
CREATE TABLE document_corrections (           -- Correct entry, only before the first renewal
  vehicle_document_id BIGINT NOT NULL REFERENCES vehicle_documents(id),
  field VARCHAR(30) NOT NULL,
  old_value TEXT, new_value TEXT,
  reason TEXT NOT NULL,
  corrected_by BIGINT NOT NULL REFERENCES users(id),   -- must hold System_Admin
  corrected_at TIMESTAMP NOT NULL DEFAULT now()
);   -- guard: refused when document_renewals has a row for the document
CREATE TABLE document_view_logs (             -- AO
  vehicle_document_id BIGINT NOT NULL REFERENCES vehicle_documents(id),
  action VARCHAR(10) NOT NULL CHECK (action IN ('View','Download')),
  user_id BIGINT NOT NULL REFERENCES users(id),
  at TIMESTAMP NOT NULL DEFAULT now()
);
-- document_renewals is in 9.6 because it references spks
```

## 9.5 Maintenance rules, part items, alerts and inspections

```sql
CREATE TABLE pm_packages (                    -- OL (NFR-03)
  vehicle_class_id BIGINT NOT NULL REFERENCES vehicle_classes(id),   -- each package belongs to one class (DEC-70); fixed after creation (DEC-164)
  package_code VARCHAR(20) NOT NULL,          -- typed, 1 to 20 characters, unique per class regardless of case (DEC-164); PM-1, PM-2, PM-HILUX
  package_name VARCHAR(100) NOT NULL,
  interval_km INT CHECK (interval_km > 0),     -- NULL for a Towed class (REQ-PLC-018); required otherwise (DEC-164)
  interval_days INT NOT NULL CHECK (interval_days > 0),
  preset_id BIGINT REFERENCES spk_presets(id),   -- steps drafted for this package's alerts (REQ-REG-007, REQ-SPK-012); NULL = no preset yet (DEC-164)
  is_active BOOLEAN NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX uq_pm_packages_code ON pm_packages (vehicle_class_id, lower(package_code));
CREATE TABLE pm_tasks (
  package_id BIGINT NOT NULL REFERENCES pm_packages(id),
  task_description TEXT NOT NULL,
  sort_order INT NOT NULL DEFAULT 0
);   -- the task list is replaced whole when the package is saved; the audit record keeps before and after (DEC-164)
CREATE TABLE vehicle_pm_schedule (            -- state for the km-or-days trigger
  vehicle_id BIGINT NOT NULL REFERENCES vehicles(id),
  package_id BIGINT NOT NULL REFERENCES pm_packages(id),
  last_done_odometer INT NOT NULL DEFAULT 0,
  last_done_date DATE NOT NULL,
  next_due_km INT NOT NULL,
  next_due_date DATE NOT NULL,
  UNIQUE (vehicle_id, package_id)
);
CREATE TABLE part_item_types (                -- tracked service parts
  code VARCHAR(30) NOT NULL UNIQUE,           -- ENGINE_OIL, OIL_FILTER, BRAKE_PADS_FRONT, BATTERY, ...
  name VARCHAR(100) NOT NULL,
  category VARCHAR(30) NOT NULL,              -- Lubricant, Filter, Brake, Fluid, Electrical
  default_life_km INT, default_life_days INT,  -- normal life, set by the Planner or System Admin
  early_failure_pct SMALLINT NOT NULL DEFAULT 80 CHECK (early_failure_pct BETWEEN 1 AND 100),   -- REQ-BSL-009 [A]
  pm_package_id BIGINT REFERENCES pm_packages(id),
  is_active BOOLEAN NOT NULL DEFAULT true
);
CREATE TABLE part_item_type_classes (
  part_item_type_id BIGINT NOT NULL REFERENCES part_item_types(id),
  vehicle_class_id BIGINT NOT NULL REFERENCES vehicle_classes(id),
  PRIMARY KEY (part_item_type_id, vehicle_class_id)
);
CREATE TABLE vehicle_part_items (             -- baseline and current state of each service part
  vehicle_id BIGINT NOT NULL REFERENCES vehicles(id),
  part_item_type_id BIGINT NOT NULL REFERENCES part_item_types(id),
  sku VARCHAR(40) REFERENCES parts_catalog(sku),
  last_replaced_date DATE NOT NULL,
  last_replaced_odometer INT NOT NULL CHECK (last_replaced_odometer >= 0),
  life_km INT, life_days INT,                 -- copied from the type, editable per vehicle
  next_due_km INT, next_due_date DATE,
  source VARCHAR(10) NOT NULL DEFAULT 'Baseline' CHECK (source IN ('Baseline','SPK')),
  last_spk_id BIGINT REFERENCES spks(id),   -- set once an SPK touched it; Correct baseline is then refused
  UNIQUE (vehicle_id, part_item_type_id),
  CHECK (source = 'Baseline' OR last_spk_id IS NOT NULL)
);
CREATE TABLE part_installations (             -- REQ-PTR-003: one fitting of a part item on a vehicle
  vehicle_part_item_id BIGINT NOT NULL REFERENCES vehicle_part_items(id),
  vehicle_id BIGINT NOT NULL REFERENCES vehicles(id),
  part_item_type_id BIGINT NOT NULL REFERENCES part_item_types(id),
  sku VARCHAR(40) REFERENCES parts_catalog(sku),
  brand VARCHAR(80),                          -- snapshot of parts_catalog.brand
  source VARCHAR(13) NOT NULL CHECK (source IN ('Baseline','Stock','Part_Purchase')),
  vendor_id BIGINT REFERENCES vendors(id),    -- from the issued lots or the purchase; NULL for Baseline, Opening lots or a typed vendor
  vendor_other VARCHAR(150),                  -- spk_purchases.vendor_other
  qty NUMERIC(10,2),
  purchase_cost NUMERIC(14,2),                -- lot prices or purchase line total; NULL for Baseline
  installed_spk_id BIGINT REFERENCES spks(id),
  installed_date DATE NOT NULL,
  installed_odometer INT,                     -- NULL for a Towed vehicle
  removed_spk_id BIGINT REFERENCES spks(id),
  removed_date DATE,
  removed_odometer INT,
  km_used INT, days_used INT,
  end_reason VARCHAR(10) CHECK (end_reason IN ('Replaced')),
  early_failure_event_id BIGINT REFERENCES early_failure_events(id),
  CHECK (source = 'Baseline' OR installed_spk_id IS NOT NULL),
  CHECK ((removed_date IS NULL) = (end_reason IS NULL))
);
CREATE UNIQUE INDEX uq_open_installation ON part_installations (vehicle_part_item_id) WHERE removed_date IS NULL;
CREATE TABLE part_repairs (                   -- REQ-PTR-004
  part_installation_id BIGINT REFERENCES part_installations(id),
  tyre_id BIGINT REFERENCES tyres(id),
  spk_id BIGINT NOT NULL REFERENCES spks(id),
  spk_service_id BIGINT NOT NULL UNIQUE REFERENCES spk_services(id),
  repaired_date DATE NOT NULL,
  odometer INT,
  cost NUMERIC(14,2) NOT NULL CHECK (cost >= 0),
  CHECK ((part_installation_id IS NULL) <> (tyre_id IS NULL))
);
CREATE TABLE early_failure_events (           -- AO, REQ-BSL-009; never blocks an SPK
  vehicle_id BIGINT NOT NULL REFERENCES vehicles(id),
  spk_id BIGINT NOT NULL REFERENCES spks(id),
  part_item_id BIGINT REFERENCES vehicle_part_items(id),
  tyre_id BIGINT REFERENCES tyres(id),
  stage VARCHAR(10) NOT NULL CHECK (stage IN ('Submitted','Completed')),
  km_used INT NOT NULL, days_used INT NOT NULL,
  life_km INT, life_days INT,
  life_used_pct NUMERIC(5,1) NOT NULL,         -- larger of km and days ratio
  tolerance_pct SMALLINT NOT NULL,
  detected_at TIMESTAMP NOT NULL DEFAULT now(),
  CHECK (part_item_id IS NOT NULL OR tyre_id IS NOT NULL)
);
CREATE TABLE maintenance_alerts (
  vehicle_id BIGINT NOT NULL REFERENCES vehicles(id),
  alert_type alert_type_t NOT NULL,
  package_id BIGINT REFERENCES pm_packages(id),             -- PM
  part_item_id BIGINT REFERENCES vehicle_part_items(id),    -- Part_Item
  tyre_id BIGINT REFERENCES tyres(id),                      -- Tyre (tread below threshold)
  vehicle_document_id BIGINT REFERENCES vehicle_documents(id),   -- Document
  trigger_reason trigger_t,                   -- which limit came first (PM, Part_Item)
  alert_date DATE NOT NULL,
  status alert_status_t NOT NULL DEFAULT 'Pending',
  CHECK ((alert_type = 'PM' AND package_id IS NOT NULL) OR (alert_type = 'Part_Item' AND part_item_id IS NOT NULL)
      OR (alert_type = 'Tyre' AND tyre_id IS NOT NULL) OR (alert_type = 'Document' AND vehicle_document_id IS NOT NULL))
);
CREATE UNIQUE INDEX uq_open_pm_alert   ON maintenance_alerts (vehicle_id, package_id) WHERE status = 'Pending' AND package_id IS NOT NULL;
CREATE UNIQUE INDEX uq_open_part_alert ON maintenance_alerts (part_item_id) WHERE status = 'Pending' AND part_item_id IS NOT NULL;
CREATE UNIQUE INDEX uq_open_tyre_alert ON maintenance_alerts (tyre_id) WHERE status = 'Pending' AND tyre_id IS NOT NULL;
CREATE TABLE alert_rules (                    -- SD, one row per alert kind; Settings: Alert rules (DEC-86)
  rule_kind VARCHAR(20) NOT NULL UNIQUE CHECK (rule_kind IN ('PM','Document','Tyre','Part_Item')),
  drafts_spk BOOLEAN NOT NULL DEFAULT true,    -- false = Show the alert only
  draft_at VARCHAR(12) CHECK (draft_at IN ('Due_Soon','Due','Warning','Expiry','Act_Now')),
  preset_id BIGINT REFERENCES spk_presets(id), -- Tyre and Part_Item; NULL = no preset, the Planner adds steps; PM uses pm_packages.preset_id, Document uses document_types.preset_id
  priority VARCHAR(6) NOT NULL DEFAULT 'Normal' CHECK (priority IN ('Normal','High','Urgent')),
  notify_roles role_t[] NOT NULL DEFAULT '{Planner}',
  trigger_config JSONB NOT NULL DEFAULT '{}', -- PM: due_soon_km, due_soon_days; Tyre: act_now_mm = 3, due_soon_mm = 4, pressure_pct = 10; Part_Item: due_soon_pct = 10, check_time
  updated_by BIGINT NOT NULL REFERENCES users(id)
);
CREATE TABLE dvir_logs (                      -- inspection by a Driver (daily) or a Mechanic (REQ-BRK-008)
  vehicle_id BIGINT NOT NULL REFERENCES vehicles(id),
  driver_id BIGINT REFERENCES drivers(id),   -- NULL for a Mechanic's inspection
  inspector_role role_t NOT NULL CHECK (inspector_role IN ('Driver','Mechanic','System_Admin')),
  log_date TIMESTAMP NOT NULL,
  odometer_log_id BIGINT REFERENCES odometer_logs(id),   -- the reading this inspection saved (source Driver, DEC-76, or Mechanic); NULL for a Towed unit
  inspection_status VARCHAR(4) NOT NULL CHECK (inspection_status IN ('Pass','Fail')),
  checklist JSONB NOT NULL,                  -- brakes, lights, tyres, engine oil, body damage: Pass or Fail each
  notes TEXT,
  photo_url VARCHAR(500),
  entered_by BIGINT NOT NULL REFERENCES users(id),   -- the driver in the app, or the System Admin entering for a driver
  entered_for_driver BOOLEAN NOT NULL DEFAULT false, -- shown as Entered by System Admin
  CHECK (inspection_status = 'Pass' OR (photo_url IS NOT NULL AND notes IS NOT NULL)),
  CHECK (driver_id IS NOT NULL OR inspector_role = 'Mechanic')
);
CREATE SEQUENCE report_number_seq;            -- running part of RB-yymmddNNNN, never reset, never reused (NFR-15, DEC-109)
CREATE TABLE breakdown_reports (              -- Report Breakdown (REQ-BRK-001); not an SPK
  report_number VARCHAR(30) NOT NULL UNIQUE,   -- RB-yymmddNNNN: WIB creation date + report_number_seq, at least 4 digits
  report_kind report_kind_t NOT NULL DEFAULT 'Breakdown',
  status report_status_t NOT NULL DEFAULT 'New',  -- SM-BRK
  urgency VARCHAR(10) NOT NULL DEFAULT 'Normal' CHECK (urgency IN ('Low','Normal','High','Urgent')),   -- as the reporter chose it; the SPK keeps its own priority
  vehicle_id BIGINT NOT NULL REFERENCES vehicles(id),
  driver_id BIGINT REFERENCES drivers(id),    -- set for a Driver's report and one entered for a driver
  dvir_log_id BIGINT UNIQUE REFERENCES dvir_logs(id),   -- the inspection that raised it (kind Inspection_Fail)
  reporter_role role_t NOT NULL CHECK (reporter_role IN ('Driver','Mechanic','Field_Coordinator','System_Admin')),
  entered_for_driver BOOLEAN NOT NULL DEFAULT false,
  reported_at TIMESTAMP NOT NULL DEFAULT now(),
  location TEXT,
  location_lat NUMERIC(9,6), location_lng NUMERIC(9,6),   -- the device location captured once at report (REQ-BRK-001); seeds the Mobilisasi destination (REQ-MBL-002)
  location_captured_at TIMESTAMP,
  location_capture location_capture_t NOT NULL,
  description TEXT NOT NULL CHECK (btrim(description) <> ''),   -- the finding note
  entered_by BIGINT NOT NULL REFERENCES users(id),
  urgent_ack_by BIGINT REFERENCES users(id),  -- the Planner who pressed Create SPK on the pop-up (REQ-BRK-004)
  urgent_ack_at TIMESTAMP,
  rejected_by BIGINT REFERENCES users(id),
  rejected_at TIMESTAMP,
  rejected_reason TEXT,
  CHECK (status <> 'Rejected' OR rejected_reason IS NOT NULL),
  CHECK (report_kind = 'Breakdown' OR dvir_log_id IS NOT NULL)
);
CREATE TABLE breakdown_report_photos (        -- at least one per report (REQ-BRK-001)
  report_id BIGINT NOT NULL REFERENCES breakdown_reports(id),
  file_url VARCHAR(500) NOT NULL,
  file_name VARCHAR(255), mime_type VARCHAR(100), size_bytes INT,
  uploaded_by BIGINT NOT NULL REFERENCES users(id)
);
```

## 9.6 SPKs, steps and approvals

```sql
CREATE TABLE spk_targets (                    -- the target master for Warehouse, Pool and Workshop SPKs (REQ-SPK-025, DEC-185, R-40); vehicles stay in vehicles (9.3) and are never copied here
  kind target_kind_t NOT NULL CONSTRAINT ck_spk_targets_kind CHECK (kind IN ('Warehouse','Pool','Workshop')),   -- Warehouse, Pool or Workshop only, never Vehicle: a Vehicle target is a vehicles row
  code VARCHAR(40) NOT NULL,                   -- required for every kind, unique in spk_targets (uq_spk_targets_code); a duplicate is refused TARGET_CODE_TAKEN (409)
  name VARCHAR(150) NOT NULL,                  -- required for every kind
  address TEXT,                                -- required (non-blank) for a Workshop; optional for Warehouse and Pool
  lat NUMERIC(9,6), lng NUMERIC(9,6),          -- both set or both NULL; lat -90..90, lng -180..180; both required for a Workshop; the Driver Call geofence centre and map destination (DEC-190)
  geofence_radius_m INTEGER NOT NULL DEFAULT 100,   -- Workshop: the Driver Call arrival geofence radius in metres (default 100, valid 50..1000, REQ-DCL-002, DEC-190); prefills step_config.geofenceRadiusM; ignored for Warehouse and Pool targets
  pic_user_id BIGINT REFERENCES users(id),     -- optional PIC; an active user at save
  is_active BOOLEAN NOT NULL DEFAULT true,     -- new targets start Active; only an active target may be chosen for a new SPK; deactivation keeps existing SPKs resolving it; no physical delete (BR-10)
  vendor_id BIGINT,                            -- optional external-Workshop link (vendors.id; FK added after vendors in 9.8). Present = external Workshop; NULL = internal Workshop. Always NULL for Warehouse and Pool
  CONSTRAINT uq_spk_targets_code UNIQUE (code),
  CONSTRAINT uq_spk_targets_kind_id UNIQUE (kind, id),   -- referenced by the composite target FK of spks and goods_issues: (target_type, target_id) must name a row of exactly that kind
  CONSTRAINT ck_spk_targets_code_name CHECK (btrim(code) <> '' AND btrim(name) <> ''),   -- Code and Name are required for every kind
  CONSTRAINT ck_spk_targets_workshop_required CHECK (kind <> 'Workshop' OR (address IS NOT NULL AND btrim(address) <> '' AND lat IS NOT NULL AND lng IS NOT NULL)),   -- Workshop: Address and Geopoint are required
  CONSTRAINT ck_spk_targets_geo CHECK ((lat IS NULL) = (lng IS NULL) AND (lat IS NULL OR lat BETWEEN -90 AND 90) AND (lng IS NULL OR lng BETWEEN -180 AND 180)),   -- geopoint paired and in range
  CONSTRAINT ck_spk_targets_geofence_radius CHECK (geofence_radius_m BETWEEN 50 AND 1000),   -- the Driver Call geofence radius range (REQ-DCL-002, DEC-190); default 100
  CONSTRAINT ck_spk_targets_vendor CHECK (vendor_id IS NULL OR kind = 'Workshop')   -- a vendor link exists only on a Workshop row (an external Workshop)
);
CREATE TABLE assignment_modules (             -- OL (DEC-150); module registry (REQ-REG-002)
  code VARCHAR(40) NOT NULL UNIQUE,           -- Stock, Part_Purchase, Mechanic_Action, Mobilisasi (MBL), Part_Replacement, Document, Part_Check (DEC-88), future modules
  name VARCHAR(100) NOT NULL,
  description TEXT,
  ui_component VARCHAR(80) NOT NULL,
  config_schema JSONB,
  creation_schema JSONB,                       -- fields the SPK creator fills for this module's step; NULL = none (REQ-SPK-017)
  executor_roles role_t[] NOT NULL,
  scope_rules JSONB NOT NULL,
  completion_section JSONB NOT NULL,          -- v1 rows { label, value }[]; documentRows returns the values (DEC-172)
  cost_kind VARCHAR(10) NOT NULL CHECK (cost_kind IN ('Parts','Labor','Document','None')),
  tracks_work_time BOOLEAN NOT NULL DEFAULT true, -- false: no Start, Pause or Resume and no work time; seeded false for Part_Replacement (DEC-95)
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort_order INT NOT NULL DEFAULT 0,
  icon VARCHAR(40),                            -- web kit icon name shown in the Create SPK palette and step cards; NULL = a generic icon (DEC-159)
  condition_fields JSONB NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(condition_fields) = 'array'),   -- module-declared typed condition fields (REQ-ENG-025, R-05, controller ruling R11): an array of ConditionFieldDeclaration objects { key, label, type, unit?, enumValues? } (design §5.44), every key under the module's own step.<Code>. prefix; read-only metadata, no query, script or code. The module's own migration writes it from declaresConditionFields() (DEC-148); a module without condition fields has '[]'
  allowed_target_types target_kind_t[] NOT NULL CONSTRAINT ck_assignment_modules_allowed_target_types CHECK (target_kinds_valid(allowed_target_types))   -- REQ-REG-009, REQ-SPK-028, DEC-185: the target kinds a step of this module may be placed in; a non-empty subset of exactly Vehicle, Warehouse, Pool, Workshop, no NULL entry, no duplicate, no Other (function target_kinds_valid, 9.1). Written by the module's own migration (DEC-148) from allowedTargetTypes; Plan B migration 0025 backfills the existing rows — Stock, Part_Purchase, Mechanic_Action and Document: all four kinds; Part_Replacement, Mobilisasi and Part_Check: {Vehicle}. SettingsModules edits only name and palette order
  , shareable BOOLEAN NOT NULL DEFAULT false   -- Plan D (DEC-188, REQ-ENG-026, AC-REG-011): true only for the four R1 shareable modules Part_Purchase, Stock, Mechanic_Action and Document (screen DocStep); false for Placement, Part_Replacement, Mobilisasi, Part_Check, Stock_Transfer and every other module. Written by the module's own migration from its contract declaration `shareable` (like condition_fields and allowed_target_types); Settings > Modules edits neither it nor allowed_target_types; a shared_steps row whose module is not shareable is refused by trg_shared_steps_module_guard (9.13.2)
);
CREATE UNIQUE INDEX uq_assignment_modules_name ON assignment_modules (lower(name));   -- a name is unique regardless of case (DEC-150)
CREATE TABLE spk_presets (                     -- SD; saved step sequences, a starting point only (DEC-85)
  name VARCHAR(100) NOT NULL,
  category spk_category_t NOT NULL,
  requires_downtime BOOLEAN NOT NULL DEFAULT true,   -- a preset template attribute only (controller ruling R35): copied to spks.requires_downtime only when the SPK's target is Vehicle; ignored for Warehouse, Pool and Workshop, and stored false when a non-vehicle SPK is saved as a preset. A preset stores no target; a Document step's `step_config` is target-kind-specific and a mismatch is refused at apply (ruling R46, see `spk_preset_steps.step_config`)
  version INT NOT NULL DEFAULT 1,             -- Save as preset with an existing name adds a version (REQ-REG-003)
  created_by BIGINT NOT NULL REFERENCES users(id),
  is_active BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (name, version)
);
CREATE TABLE spk_preset_steps (                -- one row per step per preset version
  preset_id BIGINT NOT NULL REFERENCES spk_presets(id),
  sequence_no INT NOT NULL CHECK (sequence_no > 0),
  module VARCHAR(40) NOT NULL REFERENCES assignment_modules(code),
  step_config JSONB NOT NULL DEFAULT '{}',     -- saved step details; a Document step's step_config is target-kind-specific (ruling R46): saved from a Warehouse, Pool or Workshop SPK it holds the same required_documents evidence shape as spk_assignments.step_config (ruling R34), saved from a Vehicle SPK it holds the vehicle-renewal config (no required_documents). Applying a preset containing a Document step whose stored config does not match the SPK's target kind (required_documents evidence config for a Vehicle target, or vehicle-renewal config for a Warehouse, Pool or Workshop target) is refused with PRESET_TARGET_CONFIG_MISMATCH: nothing applied, no step created; a matching config applies normally
  is_optional BOOLEAN NOT NULL DEFAULT false,
  executor_roles role_t[] NOT NULL,           -- one or more; a Stock step: Warehouse_Manager, Field_Coordinator, System_Admin
  verifier_role role_t NOT NULL CHECK (verifier_role IN ('Planner','System_Admin')),
  CONSTRAINT ck_spk_preset_steps_required_documents CHECK (NOT (step_config ? 'required_documents') OR module = 'Document'),   -- the non-vehicle Document-step evidence config is stored only on a Document preset step (ruling R34)
  UNIQUE (preset_id, sequence_no)             -- the same module may repeat; step_config holds the saved step details
);
CREATE SEQUENCE spk_number_seq;                -- running part of SPK-yymmddNNNN, never reset, never reused (NFR-15, DEC-104)
CREATE TABLE spks (                    -- SD, OL
  spk_number VARCHAR(30) NOT NULL UNIQUE,      -- SPK-yymmddNNNN: WIB creation date + spk_number_seq, at least 4 digits
  target_type target_kind_t NOT NULL DEFAULT 'Vehicle',   -- REQ-SPK-024, BR-18, DEC-185: existing rows and an old client payload without target fields take 'Vehicle'; frozen with the SPK content at approval
  target_id BIGINT,                            -- the Warehouse, Pool or Workshop target of a non-vehicle SPK; NULL for a Vehicle SPK. The composite FK (target_type, target_id) -> spk_targets(kind, id) below is the target FK and the kind guard: the referenced row's kind must equal target_type
  vehicle_id BIGINT REFERENCES vehicles(id),   -- Vehicle target only: NOT NULL for a Vehicle SPK, NULL for a Warehouse, Pool or Workshop SPK (was NOT NULL). A Vehicle target is a vehicles row and is never copied into spk_targets
  title VARCHAR(150) NOT NULL,                -- prefilled from the preset name, editable
  category spk_category_t NOT NULL,            -- lists, filters and reports
  requires_downtime BOOLEAN NOT NULL DEFAULT true,   -- Vehicle goes to the workshop (REQ-SPK-009): only a Vehicle target may be true; stays false for Warehouse, Pool and Workshop (controller ruling R35)
  preset_id BIGINT REFERENCES spk_presets(id), -- where the steps started from; NULL = built from blank; never followed later
  request_source spk_source_t NOT NULL,
  alert_id BIGINT REFERENCES maintenance_alerts(id),
  breakdown_report_id BIGINT REFERENCES breakdown_reports(id),
  vehicle_document_id BIGINT REFERENCES vehicle_documents(id),   -- Document SPK: the vehicle-document renewal of a Vehicle-target SPK only (REQ-DOC-007, REQ-SPK-026); NULL for a Warehouse, Pool or Workshop SPK (ruling R34)
  source_assignment_id BIGINT,                -- the verified Part Check step this draft came from (REQ-CHK-003); FK added after spk_assignments
  priority VARCHAR(10) NOT NULL DEFAULT 'Normal',
  description TEXT NOT NULL,
  finding_note TEXT,                          -- the field-finding note copied once from breakdown_reports.description when the SPK is created from a report; never overwritten when the Planner edits description (DEC-91)
  status spk_status_t NOT NULL DEFAULT 'Draft',
  status_before_amendment spk_status_t,
  amendment_no INT NOT NULL DEFAULT 0,
  created_by BIGINT NOT NULL REFERENCES users(id),
  approved_by BIGINT REFERENCES users(id),
  approved_at TIMESTAMP,
  activated_at TIMESTAMP,
  started_at TIMESTAMP,
  completion_requested_at TIMESTAMP,          -- only when graph-aware completion is allowed (every active step Verified or Skipped, every active gateway Done, every step-node XOR/OR split decided; REQ-ENG-024); cleared when the request is rejected (T14) or a step is returned (T12), DEC-166
  completion_approved_by BIGINT REFERENCES users(id),
  completed_at TIMESTAMP,
  cancelled_by BIGINT REFERENCES users(id),
  cancel_reason TEXT,
  labor_cost NUMERIC(14,2) NOT NULL DEFAULT 0,     -- cached sums of the line tables
  parts_cost NUMERIC(14,2) NOT NULL DEFAULT 0,
  document_cost NUMERIC(14,2) NOT NULL DEFAULT 0,
  stooring_cost NUMERIC(14,2) NOT NULL DEFAULT 0,   -- sum of the Mobilisasi steps' stooring fees (REQ-MBL-006)
  off_days INT NOT NULL DEFAULT 0 CHECK (off_days >= 0),   -- Vehicle target only: number of WIB days this SPK's vehicle has been OFF because this SPK ran past its scheduled day (SM-VEH OFF, REQ-SCH-003); billed as the Off_Unit invoice line = off_days × the OFF-unit daily rate (REQ-BIL-003, DEC-92); a Warehouse, Pool or Workshop SPK stays 0
  off_last_counted_date DATE,                       -- the last WIB day already counted into off_days; the idempotent daily job (00:30 WIB, NFR-14) increments off_days once per day only when off_last_counted_date < today, so a re-run never double-counts; cleared of effect once the SPK is Completed or Cancelled (counting stops)
  version INT NOT NULL DEFAULT 1,
  CHECK (status <> 'Cancelled' OR cancel_reason IS NOT NULL),
  CHECK (request_source <> 'Breakdown_Report' OR (breakdown_report_id IS NOT NULL AND finding_note IS NOT NULL)),   -- an SPK from a report carries its note (DEC-91, REQ-BRK-006)
  CONSTRAINT ck_spks_target CHECK ((target_type = 'Vehicle' AND vehicle_id IS NOT NULL AND target_id IS NULL)
      OR (target_type IN ('Warehouse','Pool','Workshop') AND target_id IS NOT NULL AND vehicle_id IS NULL)),   -- exactly one target, a Vehicle or one spk_targets row (BR-18, REQ-SPK-024, AC-SPK-021)
  CONSTRAINT ck_spks_requires_downtime CHECK (target_type = 'Vehicle' OR requires_downtime = false),   -- the workshop flag is Vehicle-only (controller ruling R35, REQ-SPK-027)
  CONSTRAINT fk_spks_target FOREIGN KEY (target_type, target_id) REFERENCES spk_targets (kind, id)   -- target kind = target_type, enforced by the database; a Vehicle row (target_id NULL) is not checked (MATCH SIMPLE)
);
-- one live SPK per source; the source finds its SPK through these keys (DEC-80)
CREATE INDEX ix_spks_target ON spks (target_type, target_id);   -- target filter, target resolution and openSpksForTarget (REQ-SPK-024, REQ-SPK-025, REQ-SPK-029)
CREATE UNIQUE INDEX uq_spk_alert     ON spks (alert_id)            WHERE alert_id IS NOT NULL AND status <> 'Cancelled';
CREATE UNIQUE INDEX uq_spk_breakdown ON spks (breakdown_report_id) WHERE breakdown_report_id IS NOT NULL AND status <> 'Cancelled';
-- approver <> creator is a service-layer rule (BR-03) because the System Admin may self-approve
CREATE UNIQUE INDEX uq_open_document_spk ON spks (vehicle_document_id)
  WHERE vehicle_document_id IS NOT NULL AND status NOT IN ('Completed','Cancelled');
CREATE UNIQUE INDEX uq_spk_check ON spks (source_assignment_id) WHERE source_assignment_id IS NOT NULL;   -- one follow-up draft per Part Check step, kept even when discarded
CREATE TABLE shared_steps (            -- Plan D (DEC-188, DEC-189, ADR-0007; REQ-ENG-026..030): ONE shared step of a shareable module across two or more live SPKs; the one run, its clock, inherited settings and (Stock) the one source warehouse. The per-SPK slices are ordinary spk_assignments rows with shared_step_id set (below); module records are shared_step_requirements/entries/allocations/files/events (after spk_assignments)
  module VARCHAR(40) NOT NULL REFERENCES assignment_modules(code),   -- one of the shareable modules: Part_Purchase, Stock, Mechanic_Action, Document (screen DocStep); a non-shareable module is refused by trg_shared_steps_module_guard (assignment_modules.shareable must be true) and in the service (MODULE_NOT_SHAREABLE)
  title VARCHAR(150) NOT NULL CHECK (length(btrim(title)) > 0),   -- the shared Title; every slice's spk_assignments.title mirrors it read-only (shared_step_slice_guard)
  executor_roles role_t[] NOT NULL CHECK (cardinality(executor_roles) > 0),   -- one shared set for the whole run; a non-empty subset of the module's executor_roles (service guard, SHARED_ROLE_INVALID); System Admin always allowed
  assignee_id BIGINT REFERENCES users(id),   -- optional named active user holding one of executor_roles (service guard); NULL = Unassigned — the first eligible executor who acts claims the run (claimed_by)
  verifier_role role_t NOT NULL DEFAULT 'Planner' CHECK (verifier_role IN ('Planner','System_Admin')),   -- inherited by every slice; each slice is verified for its SPK by that SPK's verifier (step.verify, BR-03)
  instructions TEXT,   -- optional plain text for the executor; inherited by every slice
  config JSONB NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(config) = 'object'),   -- module shared settings (never executable code); per-SPK inputs stay in each slice's step_config
  status shared_step_status_t NOT NULL DEFAULT 'Draft',   -- Draft (run not started) → In_Progress → Submitted (whole work submitted, fixed) → Closed (every slice Verified or closed via a residual); Cancelled only by whole-step removal before the run or all connected SPKs cancelled before the start (R-25)
  source_warehouse_id BIGINT REFERENCES spk_targets(id),   -- Stock only: the ONE source warehouse of the whole shared run (an active Warehouse target, service guard WAREHOUSE_REQUIRED/INVALID/INACTIVE); NULL for Part_Purchase, Mechanic_Action and Document; frozen once the run starts
  started_at TIMESTAMP, paused_at TIMESTAMP, pause_reason VARCHAR(22) CHECK (pause_reason IS NULL OR pause_reason IN ('Waiting_Parts','Waiting_Vehicle','Waiting_Vendor_Agency','Break_Shift_End','Change_Request','Other')),   -- the ONE run clock (R-23): Start, Pause, Resume on the header only; slices keep no second clock
  worked_seconds INT, paused_seconds INT,   -- active and paused time cached from shared_step_events at Submit; sharedTimeRecordedOnce reads the same events
  submitted_at TIMESTAMP, closed_at TIMESTAMP, cancelled_at TIMESTAMP, cancel_reason TEXT,
  created_by BIGINT NOT NULL REFERENCES users(id),
  claimed_by BIGINT REFERENCES users(id), claimed_at TIMESTAMP,   -- the one executor who started/claimed the unassigned run
  CONSTRAINT ck_shared_steps_module CHECK (module IN ('Part_Purchase','Stock','Mechanic_Action','Document')),   -- the R1 shareable registry codes only (the same four as assignment_modules.shareable = true, AC-REG-011); future shareable modules need their own migration of this CHECK and the shareable flag
  CONSTRAINT ck_shared_steps_stock_source CHECK ((module = 'Stock') = (source_warehouse_id IS NOT NULL) OR status = 'Cancelled'),   -- a Stock shared step names one source warehouse; only a cancelled Draft may have none; non-Stock modules never carry one
  CONSTRAINT ck_shared_steps_stamps CHECK (submitted_at IS NULL OR status IN ('In_Progress','Submitted','Closed')),   -- submitted_at is written when the executor's whole shared work is submitted; it stays as history if a verifier's Return reopens a slice (header In_Progress again)
  CONSTRAINT ck_shared_steps_closed CHECK (closed_at IS NULL OR status = 'Closed'),
  CONSTRAINT ck_shared_steps_cancelled CHECK (cancelled_at IS NULL OR status = 'Cancelled')
);
CREATE INDEX ix_shared_steps_module ON shared_steps (module, status);
CREATE INDEX ix_shared_steps_source_warehouse ON shared_steps (source_warehouse_id) WHERE source_warehouse_id IS NOT NULL;

CREATE TABLE spk_assignments (         -- the SPK's steps, one row per step; edited in Create SPK while Draft or Rejected, frozen at approval (TX-02)
  spk_id BIGINT NOT NULL REFERENCES spks(id),
  sequence_no INT NOT NULL,
  title VARCHAR(150),                         -- per-step Title: display name COALESCE(title, module name) shown on the node, banner and SPK document (frozen in the document snapshot; TASK-318 writes template v3 for new completions and TASK-320 raises the current template to v4, DEC-193); NULL or blank = the module name (REQ-ENG-023, REQ-SPK-019, R-14, R-28)
  module VARCHAR(40) NOT NULL REFERENCES assignment_modules(code),
  step_config JSONB NOT NULL DEFAULT '{}',    -- step details of the module's creation section. On a Document step of a Warehouse, Pool or Workshop target it holds the target-evidence requirements: { "required_documents": [ { "key": "<stable key, 1-60 chars, unique in the step>", "name": "<required document name>", "instructions": "<what the executor must upload>" }, ... ] } — a non-empty array of one or more items (one item is the single required item), all three strings non-empty (REQ-SPK-026, AC-SPK-030, ruling R34). A Vehicle-target Document step keeps the vehicle-document renewal config (vehicle_documents); no vehicle_documents/document_types row exists for a non-vehicle DocStep
  is_optional BOOLEAN NOT NULL DEFAULT false,
  instructions TEXT,                          -- optional plain text for the executor (REQ-SPK-019, R-14); never evaluated as code
  executor_roles role_t[] NOT NULL,           -- set per step in Create SPK
  verifier_role role_t NOT NULL,
  status asg_status_t NOT NULL DEFAULT 'Locked',
  team team_t,                                -- Mechanic_Action and Part_Check
  location_lat NUMERIC(9,6), location_lng NUMERIC(9,6),   -- Mobilisasi step: destination (from breakdown_reports, or filled by the Planner, REQ-MBL-002) and arrival point at submit; the in-progress trail is in mobilisation_location_trail (REQ-MBL-005). No longer set by Mechanic Action (REQ-MEC-008 retired)
  location_accuracy_m INT,
  location_captured_at TIMESTAMP,
  location_capture location_capture_t,
  stooring_rate_id BIGINT REFERENCES stooring_rates(id),   -- Mobilisasi step: region of the destination; Workshop = fee 0 (REQ-MBL-006)
  stooring_fee NUMERIC(14,2) NOT NULL DEFAULT 0,   -- snapshot of the region price at the Mobilisasi step submit (BR-07, REQ-MBL-006)
  assigned_to BIGINT REFERENCES users(id),    -- REQ-ENG-011: named executor, set by Planner or System Admin or by the first claim; the Assignee general setting of REQ-SPK-019 (called assignee_id in the Plan A interface sheet: this existing column is the one assignee storage, no second assignee column is added)
  claimed_at TIMESTAMP,
  opened_at TIMESTAMP,                        -- Locked to Open; waiting to start counts from here (DEC-87)
  executed_by BIGINT REFERENCES users(id),
  started_at TIMESTAMP,                       -- set only by Start (REQ-ENG-012), of the current attempt
  start_entered BOOLEAN NOT NULL DEFAULT false,   -- Start from an earlier time (REQ-ENG-014)
  attempt_no SMALLINT NOT NULL DEFAULT 1,     -- +1 after each return
  worked_seconds INT, paused_seconds INT,     -- cached from step_time_events at submit, all attempts
  submitted_at TIMESTAMP,
  verified_by BIGINT REFERENCES users(id),
  verified_at TIMESTAMP,
  self_verified BOOLEAN NOT NULL DEFAULT false,
  return_note TEXT,                           -- set when returned; shown as Returned
  skip_reason TEXT,
  next_unlock next_unlock_t NOT NULL DEFAULT 'On_Submit',   -- Next step opens: applies to all outgoing edges; a sink step keeps this default and ignores it (REQ-ENG-022, §5.43)
  join_mode junction_mode_t NOT NULL DEFAULT 'AND',          -- Join mode when the step has two or more incoming edges; AND where it does not apply (REQ-ENG-018, REQ-ENG-019, INVALID_MODE)
  split_mode junction_mode_t NOT NULL DEFAULT 'AND',         -- Split mode when the step has two or more outgoing edges; AND where it does not apply (REQ-ENG-018, REQ-ENG-019, INVALID_MODE)
  split_decider_role role_t,                  -- plan-time config of a step-node XOR/OR split only (R-04, controller ruling R8): the configured decider role; the composer writes 'Planner' by default (shown as 'Planner or System Admin'; the System Admin always passes the role check, RL-3); NULL on every other step
  split_default_branch_key VARCHAR(40),       -- plan-time config of a step-node XOR/OR split only (R-04, controller ruling R8): branch_key of its one outgoing edge with is_default = true, or NULL; NULL on every other step
  CHECK ((split_decider_role IS NULL AND split_default_branch_key IS NULL) OR split_mode IN ('XOR','OR')),   -- split config exists only on a step whose Split mode is XOR/OR
  CONSTRAINT ck_spk_assignments_required_documents CHECK (NOT (step_config ? 'required_documents') OR module = 'Document'),   -- the target-evidence requirement list is a Document-step config only (ruling R34),
  shared_step_id BIGINT REFERENCES shared_steps(id),   -- Plan D (DEC-188, REQ-026..030): set only on a slice of a shared step; one slice per shared step per SPK (partial unique uq_spk_assignments_shared_slice), a normal assignment node of this SPK's own graph (its edges all carry this spk_id). NULL on every ordinary step, which keep today's behaviour. A slice is never Optional: trg_shared_step_slice_guard refuses is_optional = true (SHARED_NOT_OPTIONAL) and requires module = shared_steps.module and title = shared_steps.title; its executor_roles, assigned_to, verifier_role and instructions mirror the header read-only. The slice keeps its own next_unlock, join_mode, split_mode, step_config, status, opened_at, submitted_at, verified_by/verified_at and attempt_no; its started_at, start_entered, worked_seconds and paused_seconds stay NULL (the one run clock is on shared_steps)
  UNIQUE (spk_id, sequence_no)
);
CREATE UNIQUE INDEX uq_spk_assignments_shared_slice ON spk_assignments (shared_step_id, spk_id) WHERE shared_step_id IS NOT NULL;   -- exactly one slice per connected SPK (SHARED_DUPLICATE_SPK)
CREATE INDEX ix_spk_assignments_shared_step ON spk_assignments (shared_step_id) WHERE shared_step_id IS NOT NULL;

CREATE TABLE shared_step_requirements (     -- Plan D (DEC-189, REQ-PUR-010..012, REQ-ENG-029): the Planner's buy plan of a shared Part Purchase — parts, target quantities and destinations; also the residual requirement of a shared Stock shortage where the area needs one
  shared_step_id BIGINT NOT NULL REFERENCES shared_steps(id),
  spk_id BIGINT REFERENCES spks(id),            -- kind SPK_Slice: the connected SPK whose need this is; kind Stock: NULL (Warehouse stock destination; the receiving warehouse is named per allocation)
  kind VARCHAR(10) NOT NULL CHECK (kind IN ('SPK_Slice','Stock')),
  sku VARCHAR(40) NOT NULL REFERENCES parts_catalog(sku),
  target_qty NUMERIC(10,2) NOT NULL CHECK (target_qty > 0),   -- DEC-177 precision (two decimals; whole for pcs and set); the stock target for kind Stock
  status VARCHAR(10) NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending','Fulfilled','Unable','Replaced')),   -- Pending → Fulfilled (SPK_Slice: allocations equal target; Stock: the Goods Receipt lines of its allocations are posted for the full target) | Unable (the executor declared the unfilled remainder, unable_qty + note) | Replaced (closed by a residual step: replaced_by_step_id set; or the connection was withdrawn: replaced_by_step_id NULL)
  unable_qty NUMERIC(10,2) CHECK (unable_qty IS NULL OR (unable_qty > 0 AND unable_qty <= target_qty)),   -- the declared unable remainder (partial allowed); the rest stays fulfilled by its allocations
  note TEXT,                                   -- required when Unable (service guard)
  replaced_by_step_id BIGINT,                  -- historical id, no FK: the new spk_assignments.id of the residual step in the affected SPK when replaced_by_kind = 'Assignment', or the new shared_steps.id when replaced_by_kind = 'Shared_Step'
  replaced_by_kind VARCHAR(16) CHECK (replaced_by_kind IN ('Assignment','Shared_Step')),
  CONSTRAINT ck_shared_step_requirements_destination CHECK ((kind = 'SPK_Slice') = (spk_id IS NOT NULL)),
  CONSTRAINT ck_shared_step_requirements_replaced CHECK (replaced_by_step_id IS NULL OR status = 'Replaced'),
  CONSTRAINT ck_shared_step_requirements_replaced_pair CHECK ((replaced_by_step_id IS NULL) = (replaced_by_kind IS NULL)),
  CONSTRAINT ck_shared_step_requirements_unable CHECK (unable_qty IS NULL OR status <> 'Pending')
);
CREATE UNIQUE INDEX uq_shared_step_requirements_slice ON shared_step_requirements (shared_step_id, spk_id, sku) WHERE kind = 'SPK_Slice';   -- one requirement per SPK and SKU
CREATE UNIQUE INDEX uq_shared_step_requirements_stock ON shared_step_requirements (shared_step_id, sku) WHERE kind = 'Stock';   -- one stock target per SKU
CREATE INDEX ix_shared_step_requirements_step ON shared_step_requirements (shared_step_id);

CREATE TABLE shared_step_entries (          -- Plan D (DEC-189, REQ-PUR-011, REQ-PUR-014): one actual bought line recorded by the buyer on the shared Part Purchase header; actual price is binding (BR-07)
  shared_step_id BIGINT NOT NULL REFERENCES shared_steps(id),
  kind VARCHAR(10) NOT NULL CHECK (kind IN ('Purchase','Invoice','Other')),
  sku VARCHAR(40) REFERENCES parts_catalog(sku),   -- Purchase: the part bought; Invoice/Other: NULL
  vendor_id BIGINT REFERENCES vendors(id), vendor_other VARCHAR(150),   -- master vendor or typed Other (at least one for Purchase)
  invoice_no VARCHAR(60), invoice_date DATE,   -- receipt number where given; receipt date (required for Purchase)
  price NUMERIC(14,4) CHECK (price >= 0),      -- the actual unit price typed from the receipt — binding snapshot (BR-07); NULL for Invoice/Other
  qty NUMERIC(10,2) CHECK (qty > 0),           -- quantity actually bought (DEC-177 precision); NULL for Invoice/Other
  note TEXT,
  created_by BIGINT NOT NULL REFERENCES users(id),
  CONSTRAINT ck_shared_step_entries_purchase CHECK (kind <> 'Purchase' OR (sku IS NOT NULL AND qty IS NOT NULL AND price IS NOT NULL AND invoice_date IS NOT NULL AND (vendor_id IS NOT NULL OR vendor_other IS NOT NULL))),
  CONSTRAINT ck_shared_step_entries_other CHECK (kind = 'Purchase' OR (sku IS NULL AND qty IS NULL AND price IS NULL AND vendor_id IS NULL AND vendor_other IS NULL)),
  CONSTRAINT ck_shared_step_entries_vendor_other CHECK (vendor_id IS NULL OR vendor_other IS NULL)
);
CREATE INDEX ix_shared_step_entries_step ON shared_step_entries (shared_step_id, sku);

CREATE TABLE shared_step_allocations (      -- Plan D (DEC-189, REQ-PUR-011, REQ-PUR-012): the buyer's actual allocation of an entry to one requirement (an SPK's need or the Warehouse stock target) — free within the remaining target, never above it (trg_shared_step_allocation_guard, 9.13.2)
  entry_id BIGINT NOT NULL REFERENCES shared_step_entries(id),
  requirement_id BIGINT NOT NULL REFERENCES shared_step_requirements(id),   -- every R1 allocation names its requirement: an allocation without one would bypass the need/stock-target cap, so the plan interface's nullable sketch is narrowed to NOT NULL
  spk_id BIGINT REFERENCES spks(id),          -- SPK_Slice requirement: copied from requirement.spk_id; Stock requirement: NULL
  warehouse_id BIGINT REFERENCES spk_targets(id),   -- Stock requirement: the receiving active Warehouse target (kind Warehouse, WAREHOUSE_INVALID/WAREHOUSE_INACTIVE); SPK_Slice: NULL
  qty NUMERIC(10,2) NOT NULL CHECK (qty > 0), -- DEC-177 precision
  created_by BIGINT NOT NULL REFERENCES users(id),
  CONSTRAINT ck_shared_step_allocations_recipient CHECK ((spk_id IS NOT NULL) <> (warehouse_id IS NOT NULL))
);
CREATE INDEX ix_shared_step_allocations_entry ON shared_step_allocations (entry_id);
CREATE INDEX ix_shared_step_allocations_requirement ON shared_step_allocations (requirement_id);
CREATE INDEX ix_shared_step_allocations_spk ON shared_step_allocations (spk_id) WHERE spk_id IS NOT NULL;
CREATE INDEX ix_shared_step_allocations_warehouse ON shared_step_allocations (warehouse_id) WHERE warehouse_id IS NOT NULL;

CREATE TABLE shared_step_files (            -- Plan D (DEC-189, REQ-PUR-011, REQ-STK-015): files on the SHARED HEADER — the shared Stock invoice images and the shared Part Purchase receipt photos (stored_files storage_key in file_url, never a public URL, REQ-FUP-*); not copied into a slice's spk_attachments and never deleted by a slice return
  shared_step_id BIGINT NOT NULL REFERENCES shared_steps(id),
  attachment_type VARCHAR(16) NOT NULL CHECK (attachment_type IN ('Invoice','Receipt','Other')),   -- Stock: Invoice; Part Purchase: Receipt (at least one before a slice is submitted); Other: supporting header note evidence
  file_url VARCHAR(500) NOT NULL,             -- storage_key of a Ready row in stored_files
  file_name VARCHAR(255), mime_type VARCHAR(100), size_bytes INT,
  uploaded_by BIGINT NOT NULL REFERENCES users(id)
);
CREATE INDEX ix_shared_step_files_step ON shared_step_files (shared_step_id);

CREATE TABLE shared_step_events (           -- Plan D (DEC-188, DEC-189; REQ-ENG-028): AO, append-only audit of the shared header — every connection, disconnection, requirement revision, entry, allocation, unable declaration, residual step, edit, run action, submit, return, verify and cancel; a trigger refuses UPDATE and DELETE
  shared_step_id BIGINT NOT NULL REFERENCES shared_steps(id),
  event VARCHAR(40) NOT NULL,                 -- shared_step_created, spk_connected, spk_disconnected, slice_placed, slice_edges_changed, shared_step_edited, requirement_revised, entry_recorded, entry_revised, allocation_recorded, allocation_revised, unable_declared, requirement_closed, residual_step_added, run_started, run_paused, run_resumed, run_submitted, slice_submitted, slice_returned, slice_verified, shared_run_reassigned, shared_step_cancelled, slice_closed_no_work, connection_withdrawn
  slice_id BIGINT,                            -- historical id of the spk_assignments slice the event concerns (no FK: a withdrawn or replaced slice may have been removed from the plan)
  requirement_id BIGINT, entry_id BIGINT, allocation_id BIGINT,   -- historical ids, no FK
  spk_id BIGINT REFERENCES spks(id),          -- the connected SPK concerned, when any
  actor_id BIGINT REFERENCES users(id),       -- NULL = System
  at TIMESTAMP NOT NULL DEFAULT now(),
  detail JSONB NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(detail) = 'object')   -- before/after values, quantities, reasons, new step id/kind; log data, never executable code
);
CREATE INDEX ix_shared_step_events_step ON shared_step_events (shared_step_id, at);
CREATE INDEX ix_shared_step_events_spk ON shared_step_events (spk_id, at) WHERE spk_id IS NOT NULL;
-- AO: trg_shared_step_events_append_only refuses UPDATE and DELETE on shared_step_events (BR-10).

-- verifier <> executor is a service-layer rule (BR-03)
CREATE TABLE spk_gateways (                   -- a dedicated control node of the plan; no work time, executor, assignee, next unlock or step status (REQ-ENG-019, DEC-183)
  spk_id BIGINT NOT NULL REFERENCES spks(id),
  kind junction_kind_t NOT NULL,              -- And_Split, Xor_Split, Or_Split, And_Join, Xor_Join, Or_Join (REQ-ENG-019)
  status gateway_status_t NOT NULL DEFAULT 'Locked',   -- Locked, Pending, Needs_Decision, Done; engine-owned (REQ-ENG-024)
  split_decider_role role_t,                  -- plan-time config of an Xor_Split/Or_Split gateway only (R-04, controller ruling R8): configured decider role, default 'Planner' (shown as 'Planner or System Admin'; System Admin always allowed, RL-3); NULL on And_Split and every join
  split_default_branch_key VARCHAR(40),       -- plan-time config of an Xor_Split/Or_Split gateway only: branch_key of its one outgoing edge with is_default = true, or NULL; NULL otherwise
  CHECK (kind IN ('Xor_Split','Or_Split') OR (split_decider_role IS NULL AND split_default_branch_key IS NULL))   -- no split config on AND splits or joins
);
CREATE INDEX ix_spk_gateways_spk ON spk_gateways (spk_id);
CREATE TABLE spk_workflow_edges (             -- one row per directed dependency edge of the plan; the only storage of dependencies (REQ-ENG-018, REQ-ENG-019, REQ-ENG-020)
  spk_id BIGINT NOT NULL REFERENCES spks(id),
  from_kind workflow_node_kind_t NOT NULL,    -- source node: Step = spk_assignments, Gateway = spk_gateways
  from_id BIGINT NOT NULL,                    -- spk_assignments.id or spk_gateways.id; same spk_id as this row (service guard)
  to_kind workflow_node_kind_t NOT NULL,
  to_id BIGINT NOT NULL,                      -- the single target node of the edge; same spk_id as this row (service guard)
  branch_key VARCHAR(40),                     -- the branch identifier: NOT NULL on every outgoing edge of a split node (two or more outgoing edges), including an AND split; unique within the source node; NULL on a single-successor edge
  condition JSONB CHECK (condition IS NULL OR jsonb_typeof(condition) = 'object'),   -- structured expression of §5.43; NULL unless the source is an XOR/OR split (validateDag: CONDITION_NOT_ALLOWED)
  is_default BOOLEAN NOT NULL DEFAULT false,  -- TRUE on at most one outgoing edge of an XOR/OR split; always FALSE on an AND split branch or a single-successor edge (DEFAULT_NOT_ALLOWED, MULTIPLE_DEFAULTS)
  active BOOLEAN,                             -- runtime, engine only: NULL undecided/not reached; TRUE activated or chosen; FALSE not taken (XOR/OR split branches only)
  condition_result BOOLEAN,                   -- runtime, engine only: the branch predicate at evaluation on an XOR/OR split branch (TRUE/FALSE); NULL on an AND split branch or a single-successor edge
  CHECK (from_kind <> to_kind OR from_id <> to_id),   -- no self-edge (SELF_EDGE)
  CHECK (branch_key IS NULL OR length(branch_key) > 0),
  CHECK (NOT is_default OR branch_key IS NOT NULL)
);
CREATE UNIQUE INDEX uq_spk_workflow_edges_pair ON spk_workflow_edges (from_kind, from_id, to_kind, to_id);   -- one edge per (from, to): DUPLICATE_EDGE
CREATE UNIQUE INDEX uq_spk_workflow_edges_branch ON spk_workflow_edges (from_kind, from_id, branch_key) WHERE branch_key IS NOT NULL;   -- one branch_key per split owner: DUPLICATE_BRANCH_KEY
CREATE INDEX ix_spk_workflow_edges_spk ON spk_workflow_edges (spk_id);
CREATE INDEX ix_spk_workflow_edges_from ON spk_workflow_edges (from_kind, from_id);
CREATE INDEX ix_spk_workflow_edges_to ON spk_workflow_edges (to_kind, to_id);
CREATE TABLE spk_junction_decisions (         -- one live row per evaluated XOR/OR split, at a gateway or a step node: the decision record or the open held state; an open row superseded by an approved revision is kept as history (superseded_at set) (REQ-ENG-020, REQ-ENG-021, REQ-ENG-024, controller ruling R12)
  spk_id BIGINT NOT NULL REFERENCES spks(id),
  owner_kind workflow_node_kind_t NOT NULL,   -- Step or Gateway; only an XOR/OR split owner gets a row
  owner_id BIGINT NOT NULL,                   -- spk_assignments.id or spk_gateways.id; same spk_id as this row (service guard)
  decider_role role_t NOT NULL,               -- copy of the owning node's split_decider_role at evaluation (default Planner; System Admin by RL-3)
  default_branch_key VARCHAR(40),             -- copy of the owning node's split_default_branch_key at evaluation; NULL = no default; pre-selected only, never activated by itself
  decided_by BIGINT REFERENCES users(id),     -- NULL while open, for Auto and on a Superseded row; the decider for Manual/Default
  decided_at TIMESTAMP,                       -- NULL while open and on a Superseded row; evaluation time for Auto, decision time for Manual/Default
  decision_source junction_decision_source_t, -- NULL while open (held) and always on a Superseded row; Auto, Manual or Default once decided
  condition_snapshot JSONB NOT NULL CHECK (jsonb_typeof(condition_snapshot) = 'object'),   -- { "values": { "<key>": <typed value> }, "missing": ["<key>", …] } read once at evaluation; immutable; on a Superseded row retained only as the record of the superseded evaluation
  active_branch_keys text[],                  -- NULL while open and on a Superseded row; the activated branch keys once decided; immutable
  superseded_at TIMESTAMP,                    -- NULL = live row (open or decided); set once when an approved revision that changes this undecided split invalidates the open evaluation. The row becomes Superseded history: never decided, no active branches, no runtime effect; a fresh evaluation records a new live row under the revised configuration (controller ruling R12)
  CHECK ((decision_source IS NULL) = (decided_at IS NULL)),
  CHECK ((decision_source IS NULL) = (active_branch_keys IS NULL)),
  CHECK ((decided_by IS NOT NULL) = coalesce(decision_source IN ('Manual','Default'), false)),
  CHECK (superseded_at IS NULL OR decision_source IS NULL),   -- a Superseded row was never decided
  CHECK (superseded_at IS NULL OR (decision_source IS NULL AND decided_at IS NULL AND active_branch_keys IS NULL))
);
CREATE UNIQUE INDEX uq_spk_junction_decisions_owner ON spk_junction_decisions (spk_id, owner_kind, owner_id) WHERE superseded_at IS NULL;   -- one live decision row per evaluated split (open or decided); at most one open decision per split node; a Superseded row frees the split for the fresh evaluation under the revised configuration (controller ruling R12)
CREATE INDEX ix_spk_junction_decisions_spk ON spk_junction_decisions (spk_id);
CREATE INDEX ix_spk_junction_decisions_owner ON spk_junction_decisions (owner_kind, owner_id);
CREATE TABLE spk_workflow_events (            -- AO; append-only history: every evaluation, decision, join readiness change and node/gateway event (REQ-ENG-019..024, BR-10); a trigger refuses UPDATE and DELETE
  spk_id BIGINT NOT NULL REFERENCES spks(id),
  event VARCHAR(40) NOT NULL,                 -- e.g. step_opened, split_evaluated, decision_recorded, split_superseded, join_readiness, gateway_pending, gateway_needs_decision, gateway_done
  node_kind workflow_node_kind_t NOT NULL,    -- the step or gateway the event is about
  node_id BIGINT NOT NULL,                    -- spk_assignments.id or spk_gateways.id of this SPK; historical id, no FK (a later approved revision may remove an undecided node)
  edge_id BIGINT,                             -- the branch/edge the event is about, when any; historical id, no FK
  decision_id BIGINT,                         -- the spk_junction_decisions row the event is about, when any; historical id, no FK
  outcome VARCHAR(16),                        -- Active|Needs_Decision|Ambiguous for a split evaluation; Waiting|Ready for a join change; NULL otherwise
  detail JSONB NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(detail) = 'object'),   -- reasons, missing field keys, branch keys, join mode, incoming states; log data, never executable code
  actor_id BIGINT REFERENCES users(id),       -- NULL = System (automatic evaluation/event); the decider for a manual decision
  at TIMESTAMP NOT NULL DEFAULT now()
);
CREATE INDEX ix_spk_workflow_events_spk ON spk_workflow_events (spk_id, at);
CREATE INDEX ix_spk_workflow_events_node ON spk_workflow_events (node_kind, node_id);
CREATE INDEX ix_spk_workflow_events_decision ON spk_workflow_events (decision_id) WHERE decision_id IS NOT NULL;
CREATE TABLE step_time_events (               -- AO, every Open, Start, Pause, Resume, Submit, Return, Verify of a step (DEC-87)
  assignment_id BIGINT NOT NULL REFERENCES spk_assignments(id),
  attempt_no SMALLINT NOT NULL,
  event VARCHAR(8) NOT NULL CHECK (event IN ('Open','Start','Pause','Resume','Submit','Return','Verify','Skip')),
  at TIMESTAMP NOT NULL,                      -- when it happened; server time, or phone time for an offline phone
  recorded_at TIMESTAMP NOT NULL DEFAULT now(),   -- when the server received it
  pause_reason VARCHAR(22) CHECK (pause_reason IN ('Waiting_Parts','Waiting_Vehicle','Waiting_Vendor_Agency','Break_Shift_End','Change_Request','Other')),
  note TEXT,                                  -- required for Other and for an entered start
  entered_late BOOLEAN NOT NULL DEFAULT false,   -- Start from an earlier time, at most 2 h before recorded_at and never before Open
  clock_flag BOOLEAN NOT NULL DEFAULT false,  -- phone time more than 10 min off the server time
  actor_id BIGINT REFERENCES users(id),       -- NULL for System events
  on_behalf_of VARCHAR(150),                  -- external workshop name when a Field Coordinator or System Admin acts for it
  CHECK (event <> 'Pause' OR pause_reason IS NOT NULL),
  CHECK (pause_reason IS DISTINCT FROM 'Other' OR note IS NOT NULL)
);
CREATE TABLE step_time_corrections (          -- AO, System Admin only; the original event is never changed
  event_id BIGINT NOT NULL REFERENCES step_time_events(id),
  old_at TIMESTAMP NOT NULL,
  new_at TIMESTAMP NOT NULL,
  reason TEXT NOT NULL,
  corrected_by BIGINT NOT NULL REFERENCES users(id),
  corrected_at TIMESTAMP NOT NULL DEFAULT now()
);   -- reports and the SPK document use the latest correction of each event
CREATE TABLE mobilisation_location_trail (    -- AO; the step-scoped location trail while a Mobilisasi or Driver_Call step is In_Progress and not paused (REQ-MBL-005, REQ-DCL-007, RSK-09); already keyed by assignment_id, so Driver Call reuses it unchanged (DEC-190)
  assignment_id BIGINT NOT NULL REFERENCES spk_assignments(id),   -- a Mobilisasi step or a Driver_Call step (the table is already step-scoped by assignment_id)
  attempt_no SMALLINT NOT NULL,
  lat NUMERIC(9,6) NOT NULL, lng NUMERIC(9,6) NOT NULL,
  accuracy_m INT,
  recorded_at TIMESTAMP NOT NULL,             -- only between Start and Submit of the step; recording stops at Submit and pauses on Pause (Driver Call: server receive time, REQ-DCL-006/007)
  received_at TIMESTAMP NOT NULL DEFAULT now()
);   -- visible to Planner and System Admin only; every read is written to an access log (RSK-09, NFR-04)
CREATE INDEX ix_mobilisation_location_trail_assignment ON mobilisation_location_trail (assignment_id, recorded_at);   -- Driver Call verify view reads the trail of one assignment and attempt in time order (DEC-190)
CREATE TABLE driver_call_details (            -- Plan E (DEC-190, REQ-DCL-001..010): one row per Driver_Call assignment; the current acceptance or decline and the current-attempt Start and latest submit facts; earlier acceptances and submissions stay in audit_logs and step_time_events
  assignment_id BIGINT PRIMARY KEY REFERENCES spk_assignments(id),   -- module Driver_Call, never a shared slice (driver_call_detail_guard)
  workshop_id BIGINT NOT NULL REFERENCES spk_targets(id),   -- the destination of step_config.workshopTargetId; kind Workshop with Address and valid geopoint (driver_call_detail_guard); an existing step keeps resolving a deactivated Workshop target
  geofence_radius_m INTEGER,                  -- effective radius snapshot at Start from step_config.geofenceRadiusM (50..1000); NULL before the first Start; refreshed at each new attempt's Start only
  accepted_by BIGINT REFERENCES users(id),
  accepted_at TIMESTAMP,
  accepted_for_day DATE,                      -- the planned day (WIB) the current acceptance was given for; live only while equal to spk_schedule.planned_date
  declined_by BIGINT REFERENCES users(id),
  declined_at TIMESTAMP,
  declined_for_day DATE,                      -- the planned day of the latest rejection; a live decline blocks Accept until the day is moved or the step reassigned
  decline_reason TEXT,
  reschedule_preferred_date DATE,             -- optional reschedule request: preferred new day
  reschedule_note TEXT,                       -- optional reschedule request: note
  started_by BIGINT REFERENCES users(id),
  started_at TIMESTAMP,                       -- Start of the current attempt (server time); set at each new Start after a Return
  paused_total_seconds INT NOT NULL DEFAULT 0 CHECK (paused_total_seconds >= 0),   -- paused seconds of the current attempt, kept equal to the step clock
  arrived_at TIMESTAMP,                       -- server time of the latest submit (auto or manual)
  arrival_lat NUMERIC(9,6), arrival_lng NUMERIC(9,6), arrival_accuracy_m INT,   -- arrival point of the latest submit: auto = the validated inside-geofence point; manual = the position sent when available, else NULL
  auto_submitted BOOLEAN NOT NULL DEFAULT false,   -- true only for the server-validated geofence auto-submit
  submitted_method VARCHAR(16) CHECK (submitted_method IN ('Auto_Geofence','Manual')),
  created_at TIMESTAMP NOT NULL DEFAULT now(),
  updated_at TIMESTAMP NOT NULL DEFAULT now(),
  CONSTRAINT ck_dcd_accept CHECK ((accepted_by IS NULL) = (accepted_at IS NULL) AND (accepted_at IS NULL) = (accepted_for_day IS NULL)),
  CONSTRAINT ck_dcd_decline CHECK ((declined_by IS NULL) = (declined_at IS NULL) AND (declined_at IS NULL) = (declined_for_day IS NULL) AND (declined_at IS NULL) = (decline_reason IS NULL)),
  CONSTRAINT ck_dcd_decline_reason CHECK (decline_reason IS NULL OR btrim(decline_reason) <> ''),
  CONSTRAINT ck_dcd_reschedule CHECK ((reschedule_preferred_date IS NULL AND reschedule_note IS NULL) OR declined_at IS NOT NULL),
  CONSTRAINT ck_dcd_one_answer CHECK (accepted_at IS NULL OR declined_at IS NULL),   -- one live answer; a reset clears both before a new answer (history stays in audit_logs)
  CONSTRAINT ck_dcd_radius CHECK (geofence_radius_m IS NULL OR geofence_radius_m BETWEEN 50 AND 1000),
  CONSTRAINT ck_dcd_radius_at_start CHECK (started_at IS NULL OR geofence_radius_m IS NOT NULL),
  CONSTRAINT ck_dcd_start_pair CHECK ((started_by IS NULL) = (started_at IS NULL)),
  CONSTRAINT ck_dcd_arrival_pair CHECK ((arrival_lat IS NULL) = (arrival_lng IS NULL) AND (arrival_accuracy_m IS NULL OR arrival_lat IS NOT NULL)),
  CONSTRAINT ck_dcd_auto_submit CHECK (auto_submitted = false OR (submitted_method = 'Auto_Geofence' AND arrived_at IS NOT NULL AND arrival_lat IS NOT NULL AND arrival_lng IS NOT NULL)),
  CONSTRAINT ck_dcd_method_pair CHECK ((submitted_method IS NULL) = (arrived_at IS NULL)),
  CONSTRAINT ck_dcd_method_auto CHECK (auto_submitted = (COALESCE(submitted_method, '') = 'Auto_Geofence')),   -- auto only as Auto_Geofence; Manual is always auto_submitted = false
  CONSTRAINT ck_dcd_submit_needs_start CHECK (submitted_method IS NULL OR started_at IS NOT NULL)
);
CREATE INDEX ix_driver_call_details_workshop ON driver_call_details (workshop_id);
CREATE INDEX ix_driver_call_details_accepted_day ON driver_call_details (accepted_for_day) WHERE accepted_for_day IS NOT NULL;   -- stale acceptances to reset / read by planned day
CREATE TABLE spk_discussions (                 -- Plan G (DEC-192, ADR-0010; REQ-DSC-001..010): one group-discussion thread per Report Breakdown or SPK; a report-origin thread is the SAME row continued into the SPK, never a copy
  breakdown_report_id BIGINT REFERENCES breakdown_reports(id),   -- set for a report thread; NULL for a direct SPK thread
  spk_id BIGINT REFERENCES spks(id),          -- set when the SPK exists (direct SPK first save, report conversion, automatic Urgent SPK); NULL before a report is converted or after a report-linked SPK is cancelled and the report returns to New
  status VARCHAR(8) NOT NULL DEFAULT 'Open' CHECK (status IN ('Open','Closed')),
  closure_reason VARCHAR(24) CHECK (closure_reason IN ('SPK_Completed','Report_Rejected','SPK_Cancelled')),
  closed_at TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT now(),
  updated_at TIMESTAMP NOT NULL DEFAULT now(),
  CONSTRAINT ck_spk_discussions_origin CHECK (breakdown_report_id IS NOT NULL OR spk_id IS NOT NULL),
  CONSTRAINT ck_spk_discussions_closure CHECK ((status = 'Open' AND closure_reason IS NULL AND closed_at IS NULL) OR (status = 'Closed' AND closure_reason IS NOT NULL AND closed_at IS NOT NULL)),
  CONSTRAINT ck_spk_discussions_reason_link CHECK (closure_reason IS NULL OR (closure_reason = 'Report_Rejected' AND breakdown_report_id IS NOT NULL) OR (closure_reason = 'SPK_Completed' AND spk_id IS NOT NULL) OR (closure_reason = 'SPK_Cancelled' AND spk_id IS NOT NULL AND breakdown_report_id IS NULL))
);
CREATE UNIQUE INDEX uq_spk_discussions_report ON spk_discussions (breakdown_report_id) WHERE breakdown_report_id IS NOT NULL;   -- one thread per Report Breakdown
CREATE UNIQUE INDEX uq_spk_discussions_spk ON spk_discussions (spk_id) WHERE spk_id IS NOT NULL;   -- one thread per SPK
CREATE INDEX ix_spk_discussions_status ON spk_discussions (status, updated_at);

CREATE TABLE spk_discussion_messages (         -- messages are immutable (no edit, no delete; REQ-DSC-004, BR-22); text retained forever as audit data
  discussion_id BIGINT NOT NULL REFERENCES spk_discussions(id),
  author_id BIGINT NOT NULL REFERENCES users(id),
  body TEXT,                                   -- plain text, at most 4,000 characters; a non-blank body is stored byte-for-byte unchanged; NULL for an attachment-only message and for whitespace-only text that accompanies an attachment; whitespace-only text with no attachment is refused (deferred content guard)
  created_at TIMESTAMP NOT NULL DEFAULT now(),
  updated_at TIMESTAMP NOT NULL DEFAULT now(),
  CONSTRAINT ck_spk_discussion_messages_body CHECK (body IS NULL OR (char_length(btrim(body)) > 0 AND char_length(body) <= 4000))
);
CREATE INDEX ix_spk_discussion_messages_discussion ON spk_discussion_messages (discussion_id, created_at, id);   -- chronological reads and the archive

CREATE TABLE spk_discussion_attachments (      -- at most one attachment per message (REQ-DSC-004..005); the metadata stays after the media is purged (REQ-DSC-008)
  message_id BIGINT NOT NULL REFERENCES spk_discussion_messages(id),  -- one attachment per message, never deleted; CONSTRAINT uq_spk_discussion_attachments_message UNIQUE (message_id) below
  kind VARCHAR(8) NOT NULL CHECK (kind IN ('Photo','Video','Voice')),
  stored_file_id BIGINT NOT NULL REFERENCES stored_files(id),   -- the private Ready row in stored_files, never a public URL; CONSTRAINT uq_spk_discussion_attachments_file UNIQUE (stored_file_id) below
  mime_type VARCHAR(30) NOT NULL,              -- stored MIME: Photo image/jpeg; Video video/mp4 or video/webm; Voice audio/webm, audio/ogg or audio/mp4
  bytes INT NOT NULL CHECK (bytes > 0),       -- final stored bytes: at most 50 MB Video, 10 MB Voice, 30 MB Photo (ck_sda_limit)
  duration_ms INT,                             -- Video 1..60000; Voice 1..300000; NULL for Photo (ck_sda_duration)
  status VARCHAR(12) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active','PurgePending','Purged')),
  purge_requested_at TIMESTAMP,
  purge_attempted_at TIMESTAMP,
  purged_at TIMESTAMP,
  purge_attempts INT NOT NULL DEFAULT 0 CHECK (purge_attempts >= 0),
  created_at TIMESTAMP NOT NULL DEFAULT now(),
  updated_at TIMESTAMP NOT NULL DEFAULT now(),
  CONSTRAINT uq_spk_discussion_attachments_message UNIQUE (message_id),
  CONSTRAINT uq_spk_discussion_attachments_file UNIQUE (stored_file_id),
  CONSTRAINT ck_sda_kind_mime CHECK ((kind = 'Photo' AND mime_type = 'image/jpeg') OR (kind = 'Video' AND mime_type IN ('video/mp4','video/webm')) OR (kind = 'Voice' AND mime_type IN ('audio/webm','audio/ogg','audio/mp4'))),
  CONSTRAINT ck_sda_duration CHECK ((kind = 'Photo' AND duration_ms IS NULL) OR (kind = 'Video' AND duration_ms BETWEEN 1 AND 60000) OR (kind = 'Voice' AND duration_ms BETWEEN 1 AND 300000)),
  CONSTRAINT ck_sda_limit CHECK (bytes <= CASE kind WHEN 'Video' THEN 52428800 WHEN 'Voice' THEN 10485760 ELSE 31457280 END),
  CONSTRAINT ck_sda_purge_state CHECK ((status = 'Active' AND purge_requested_at IS NULL AND purge_attempted_at IS NULL AND purged_at IS NULL AND purge_attempts = 0) OR (status = 'PurgePending' AND purge_requested_at IS NOT NULL AND purged_at IS NULL) OR (status = 'Purged' AND purge_requested_at IS NOT NULL AND purge_attempted_at IS NOT NULL AND purged_at IS NOT NULL AND purge_attempts >= 1))
);
CREATE INDEX ix_spk_discussion_attachments_purge ON spk_discussion_attachments (status, purge_requested_at) WHERE status = 'PurgePending';   -- the purge worker's queue
CREATE SEQUENCE cr_number_seq;                 -- running part of CR-yymmddNNNN, never reset, never reused (NFR-15, DEC-110)
CREATE TABLE spk_change_requests (
  cr_number VARCHAR(30) NOT NULL UNIQUE,       -- CR-yymmddNNNN (DEC-111)
  spk_id BIGINT NOT NULL REFERENCES spks(id),
  assignment_id BIGINT NOT NULL REFERENCES spk_assignments(id),
  requested_by BIGINT NOT NULL REFERENCES users(id),   -- executor of the open step
  reason TEXT NOT NULL,
  requested_change JSONB NOT NULL,
  revision JSONB,                             -- proposed content from the SPK creator
  revised_by BIGINT REFERENCES users(id),
  status cr_status_t NOT NULL DEFAULT 'Submitted',
  decided_by BIGINT REFERENCES users(id),     -- Supervisor, GM or System Admin
  decided_at TIMESTAMP,
  decision_note TEXT,
  amendment_no_applied INT
);
CREATE TABLE spk_approvals (           -- AO, feeds the approval block
  spk_id BIGINT NOT NULL REFERENCES spks(id),
  change_request_id BIGINT REFERENCES spk_change_requests(id),
  stage approval_stage_t NOT NULL,
  action approval_action_t NOT NULL,
  acted_by BIGINT NOT NULL REFERENCES users(id),
  approver_role role_t NOT NULL,
  acted_at TIMESTAMP NOT NULL DEFAULT now(),
  note TEXT,
  self_approved BOOLEAN NOT NULL DEFAULT false,
  CHECK (action NOT IN ('Approve','Reject') OR approver_role IN ('Supervisor','GM','System_Admin','Planner')),   -- Planner only while planner approval is on (REQ-IAM-008), service layer
  CHECK (action <> 'Reject' OR note IS NOT NULL)
);
CREATE TABLE spk_documents (           -- AO, the frozen SPK document (DEC-171)
  spk_id BIGINT NOT NULL UNIQUE REFERENCES spks(id),   -- one document per SPK
  snapshot JSONB NOT NULL,             -- the document data frozen at completion: template v3 for TASK-318 and template v4 after TASK-320 (DEC-193; version 3 introduced the step Titles and decisions) carries each step's Title/display name COALESCE(title, module name) and workflowDecisions (node/gateway title, junction kind AND/XOR/OR split/join, status, active branches, not-taken branches, decider, decided at WIB, source Auto/Manual/Default) (REQ-ENG-024, §5.36, R-28, R-31). It also carries the target header frozen with the snapshot (TASK-320, REQ-SPK-026, R-76): for a Vehicle target the vehicle plate and class as before; for a Warehouse, Pool or Workshop target { kind, code, name } and no plate, vehicle class, odometer, VIN, brand/model/year, tyre/axle counts or other vehicle-only field; the target header is frozen when the document is frozen (T13) and a stored snapshot is never re-evaluated
  template_version INT NOT NULL,       -- the approved document template version: 4 for a new completion with the target header (TASK-320; a new version because the rendered bytes change); 3 for a completion with step Titles and the Workflow decisions section; stored 1, 2 and 3 stay readable (all Vehicle targets, earlier layout and stable checksum)
  checksum CHAR(64) NOT NULL,          -- SHA-256 of the canonical snapshot; 8 uppercase hex in the footer
  frozen_at TIMESTAMP NOT NULL,
  pdf_key VARCHAR(300),                -- the completed PDF in object storage
  pdf_sha256 CHAR(64),                 -- SHA-256 of the stored PDF
  pdf_written_at TIMESTAMP
);
-- AO: a trigger refuses UPDATE of spk_id, snapshot, template_version, checksum and frozen_at, and every DELETE;
-- the worker sets pdf_key, pdf_sha256 and pdf_written_at together once, and updated_at moves with that one update (DEC-172).
ALTER TABLE spks ADD FOREIGN KEY (source_assignment_id) REFERENCES spk_assignments(id);
CREATE TABLE spk_check_items (         -- Part Check lines (DEC-88): requested by the SPK creator, or added by the executor
  assignment_id BIGINT NOT NULL REFERENCES spk_assignments(id),
  line_no INT NOT NULL,
  sku VARCHAR(40) REFERENCES parts_catalog(sku),
  part_item_type_id BIGINT REFERENCES part_item_types(id),
  tyre_position VARCHAR(10),                  -- for a tyre, the position on the chassis layout
  label VARCHAR(150) NOT NULL,                -- what the line shows, for example Air brake hose, axle 2
  what_to_check TEXT,                         -- from the SPK creator
  added_by_executor BOOLEAN NOT NULL DEFAULT false,
  condition_note TEXT,                        -- required at submit
  decision VARCHAR(7) CHECK (decision IN ('Good','Repair','Replace')),   -- required at submit
  unsafe_to_drive BOOLEAN NOT NULL DEFAULT false,
  decided_by BIGINT REFERENCES users(id),
  UNIQUE (assignment_id, line_no),
  CHECK (decision IS NOT NULL OR NOT unsafe_to_drive),
  CHECK (decision IS DISTINCT FROM 'Good' OR NOT unsafe_to_drive)
);   -- submit guard: every line has condition_note, decision and at least one Check_Photo
CREATE TABLE spk_attachments (
  spk_id BIGINT NOT NULL REFERENCES spks(id),
  assignment_id BIGINT NOT NULL REFERENCES spk_assignments(id),
  spk_part_id BIGINT REFERENCES spk_parts(id),
  spk_service_id BIGINT REFERENCES spk_services(id),
  check_item_id BIGINT REFERENCES spk_check_items(id),   -- Check_Photo of one checked part (REQ-CHK-002)
  attachment_type attachment_t NOT NULL,
  label VARCHAR(10) CHECK (label IN ('Before','After')),   -- P1
  requirement_key VARCHAR(60),                 -- target-evidence upload of a Warehouse, Pool or Workshop Document step (ruling R34): equals the "key" of one entry of that step's step_config.required_documents; NULL for every other attachment. Such a row has attachment_type 'Document_Scan' (existing enum label, no new attachment type)
  note TEXT,                                   -- optional executor note on a target-evidence upload; NULL for every other attachment (CHECK ck_spk_attachments_note: a note only when requirement_key is set)
  file_url VARCHAR(500) NOT NULL,
  file_name VARCHAR(255), mime_type VARCHAR(100), size_bytes INT,
  uploaded_by BIGINT NOT NULL REFERENCES users(id),
  CONSTRAINT ck_spk_attachments_note CHECK (note IS NULL OR requirement_key IS NOT NULL),
  CONSTRAINT ck_spk_attachments_requirement CHECK (requirement_key IS NULL OR attachment_type = 'Document_Scan')
);
CREATE UNIQUE INDEX uq_spk_attachment_requirement ON spk_attachments (assignment_id, requirement_key) WHERE requirement_key IS NOT NULL;   -- one uploaded file per required document item of a DocStep (ruling R34, AC-SPK-030)
-- guard (REQ-SPK-026, ruling R34): a non-NULL requirement_key is written only on a Document step of a Warehouse, Pool or Workshop SPK and its value must equal one required_documents[].key of that step's step_config; a Vehicle-target Document step writes ordinary renewal evidence (no requirement_key). Submit is refused, at the missing item, while any required_documents[].key of the step has no attachment row; an Optional step skipped under REQ-ENG-009 needs none.
CREATE TABLE document_renewals (              -- written by the Document step
  vehicle_document_id BIGINT NOT NULL REFERENCES vehicle_documents(id),
  spk_id BIGINT NOT NULL REFERENCES spks(id),   -- guard
  old_number VARCHAR(60), new_number VARCHAR(60) NOT NULL,
  old_expiry DATE NOT NULL, new_expiry DATE NOT NULL,
  issue_date DATE,
  cost NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (cost >= 0),
  file_url VARCHAR(500) NOT NULL,             -- new scan
  receipt_url VARCHAR(500),                   -- required when document_types.receipt_required
  entered_by BIGINT NOT NULL REFERENCES users(id),
  CHECK (new_expiry > old_expiry)
);
-- document_renewals is written only by a Vehicle-target Document step (vehicle-document renewal, REQ-DOC-007, REQ-SPK-026). A Warehouse, Pool or Workshop target-evidence DocStep (ruling R34) writes no row here, no vehicle_documents or document_types row, no SM-DOC transition and no spks.document_cost.
```

**Workflow graph: migration and backfill of existing plans (DEC-183; documentation only, no data code is written by Plan A).** Existing `spk_assignments` rows take the new column defaults: `next_unlock = 'On_Submit'`, `join_mode = 'AND'`, `split_mode = 'AND'`, `title` and `instructions` NULL, `split_decider_role` and `split_default_branch_key` NULL; their existing `assigned_to` is the assignee. Existing plans have no edges, gateways, decisions or workflow events. The backfill inserts, for every existing SPK, one `spk_workflow_edges` row between each step and the next one in its `sequence_no` order (from `Step:<step i>` to `Step:<step i+1>`, same `spk_id`), with `branch_key`, `condition` and `condition_result` NULL and `is_default = false`. `active` is set `true` on an edge whose target step has already opened (`opened_at IS NOT NULL`) and left NULL otherwise; this preserves the already-opened state of an in-flight SPK and the rule that an opened successor is never re-locked. The result is a linear chain preserving sequence order. No gateway, decision or event row is created and no split configuration is set, and no implicit "no edges means linear" reading remains: after the backfill every existing plan is represented by its edges. Plans in Draft or Rejected are then edited and validated as DAGs. The implementation task writes this migration; Plan A records it only.

## 9.7 SPK content: parts, tyres and services

```sql
CREATE TABLE service_catalog (                -- SD, Internal services
  service_code VARCHAR(30) NOT NULL UNIQUE,
  service_name VARCHAR(150) NOT NULL,
  standard_price NUMERIC(14,2) NOT NULL CHECK (standard_price >= 0),
  part_item_type_id BIGINT REFERENCES part_item_types(id),   -- [A] resets that part item when an SPK completes
  is_tyre_service BOOLEAN NOT NULL DEFAULT false,   -- a repair of one tyre, picked in the step (REQ-PTR-004)
  CHECK (NOT (is_tyre_service AND part_item_type_id IS NOT NULL)),
  is_active BOOLEAN NOT NULL DEFAULT true
);
CREATE TABLE spk_parts (               -- planned lines (required list) and actual lines
  spk_id BIGINT NOT NULL REFERENCES spks(id),
  assignment_id BIGINT REFERENCES spk_assignments(id),   -- set when actual use is recorded
  sku VARCHAR(40) REFERENCES parts_catalog(sku),
  tyre_size VARCHAR(30),                      -- planned tyre line: size and quantity, for example 11R22.5 x 2. Vehicle-target SPK only
  tyre_id BIGINT REFERENCES tyres(id),        -- actual tyre line: one row per chosen tyre. Vehicle-target SPK only
  part_name VARCHAR(150) NOT NULL,
  for_step VARCHAR(13) NOT NULL DEFAULT 'Stock' CHECK (for_step IN ('Stock','Part_Purchase')),   -- Part_Purchase lines have no planned quantity (DEC-64)
  planned_qty NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (planned_qty >= 0),   -- whole for pcs, set and tyres (DEC-177)
  qty NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (qty >= 0),
  unit_price NUMERIC(14,4) NOT NULL DEFAULT 0,   -- snapshot (BR-07)
  source part_source_t,
  goods_issue_item_id BIGINT REFERENCES goods_issue_items(id),
  reverses_line_id BIGINT REFERENCES spk_parts(id),
  CHECK (sku IS NOT NULL OR tyre_size IS NOT NULL OR tyre_id IS NOT NULL),
  CHECK (source IS DISTINCT FROM 'Warehouse' OR qty = 0 OR goods_issue_item_id IS NOT NULL OR tyre_id IS NOT NULL)
);
-- The subject of every spk_parts line is the SPK through spk_id (a Vehicle, Warehouse, Pool or Workshop target; no vehicle column is added). guard (REQ-SPK-026, REQ-SPK-027): a Warehouse, Pool or Workshop SPK carries part lines only — no tyre_size and no tyre_id line; tyre lines, tyre issuing and selected tyres exist only for a Vehicle-target SPK.
CREATE TABLE spk_purchases (          -- Part Purchase step header (REQ-PUR-004)
  spk_id BIGINT NOT NULL REFERENCES spks(id),
  assignment_id BIGINT NOT NULL REFERENCES spk_assignments(id),
  vendor_id BIGINT REFERENCES vendors(id),
  vendor_other VARCHAR(150),                  -- typed when the vendor is not in the master [A]
  receipt_number VARCHAR(60),
  receipt_date DATE NOT NULL,
  calculated_total NUMERIC(14,2) NOT NULL DEFAULT 0,
  nothing_bought_reason TEXT,                 -- set when the step is submitted with no lines
  bought_by BIGINT NOT NULL REFERENCES users(id),
  CHECK (vendor_id IS NOT NULL OR vendor_other IS NOT NULL OR nothing_bought_reason IS NOT NULL)
);
CREATE TABLE spk_purchase_lines (     -- part from the catalog, typed quantity and price (REQ-PUR-002)
  purchase_id BIGINT NOT NULL REFERENCES spk_purchases(id),
  spk_part_id BIGINT NOT NULL REFERENCES spk_parts(id),   -- the planned line it buys (DEC-63)
  kind VARCHAR(5) NOT NULL DEFAULT 'Part' CHECK (kind IN ('Part','Tyre')),   -- 'Tyre' and tyre_id: Vehicle-target SPK only (REQ-SPK-027); a non-vehicle SPK buys parts only
  sku VARCHAR(40) REFERENCES parts_catalog(sku),   -- copied from the planned line; NULL only for a Tyre line
  item_name VARCHAR(150) NOT NULL,            -- snapshot of the catalog name
  quantity NUMERIC(10,2) NOT NULL CHECK (quantity > 0),
  unit VARCHAR(10) NOT NULL DEFAULT 'pcs',
  unit_price NUMERIC(14,2) NOT NULL CHECK (unit_price >= 0),
  line_total NUMERIC(14,2) NOT NULL,          -- quantity x unit_price, shown live
  tyre_id BIGINT REFERENCES tyres(id),        -- Tyre lines create a tyre Issued to the SPK (REQ-PUR-005)
  CHECK (kind = 'Part' OR tyre_id IS NOT NULL),
  CHECK (kind = 'Tyre' OR sku IS NOT NULL)
);
CREATE TABLE stooring_rates (                 -- SD, master data of the System Admin (REQ-MEC-010)
  code VARCHAR(20) NOT NULL UNIQUE,
  region_name VARCHAR(100) NOT NULL,          -- Workshop Cikarang, Bekasi, Karawang, Jakarta, ...
  price NUMERIC(14,2) NOT NULL CHECK (price >= 0),   -- 0 for the workshop
  is_active BOOLEAN NOT NULL DEFAULT true
);
CREATE TABLE spk_services (
  spk_id BIGINT NOT NULL REFERENCES spks(id),
  assignment_id BIGINT NOT NULL REFERENCES spk_assignments(id),
  team team_t NOT NULL,
  service_id BIGINT REFERENCES service_catalog(id),
  vendor_name VARCHAR(150),
  description TEXT NOT NULL,
  price NUMERIC(14,2) NOT NULL CHECK (price >= 0),   -- catalog snapshot for Internal, free for External
  performed_by BIGINT NOT NULL REFERENCES users(id),
  vehicle_part_item_id BIGINT REFERENCES vehicle_part_items(id),   -- the part item this service repairs (REQ-PTR-004): Vehicle-target SPK only; NULL for a Warehouse, Pool or Workshop SPK
  tyre_id BIGINT REFERENCES tyres(id),        -- the tyre a tyre service repairs; mounted on the SPK's vehicle. Vehicle-target SPK only; NULL for a Warehouse, Pool or Workshop SPK
  CHECK (vehicle_part_item_id IS NULL OR tyre_id IS NULL),
  CHECK ((team = 'Internal' AND service_id IS NOT NULL AND vendor_name IS NULL)
      OR (team = 'External' AND service_id IS NULL AND vendor_name IS NOT NULL))
);
-- The subject of every spk_services line is the SPK through spk_id: team, service_catalog service, vendor_name, description and price are target-neutral (Mechanic Action is allowed for all four targets); no vehicle_part_item_id and no tyre_id may be set on a Warehouse, Pool or Workshop SPK (guard, REQ-SPK-026, REQ-SPK-027).
-- Part_Check has cost_kind Labor and uses spk_services for its check service; at least one line is required (REQ-CHK-007).
-- Evidence on submit: Internal needs at least one Repair_Photo (for Part_Check: a Check_Photo per checked part); External services and Part Purchase steps need at least one Invoice or receipt in spk_attachments.
```

## 9.8 Parts inventory and stock ledger

```sql
CREATE TABLE parts_catalog (                  -- SD, OL; parts only, never tyres; the global part master only after DEC-186 — no stock, average cost, reorder point, rack or last-movement column exists (stock lives in warehouse_parts below)
  sku VARCHAR(40) NOT NULL UNIQUE,            -- never reused: foreign keys refer to it, so deleted rows count (DEC-176, TX-18); capitals, digits and hyphens, locked once a line names it (DEC-178, guard)
  part_name VARCHAR(150) NOT NULL,
  category VARCHAR(60),
  unit VARCHAR(10) NOT NULL DEFAULT 'pcs' CHECK (unit IN ('pcs','set','L','mL','kg','g','m','cm','mm','m2','cm2')),   -- locked with the SKU (DEC-178); pcs and set: whole quantities only (DEC-177, guard)
  brand VARCHAR(80),
  description TEXT,
  part_item_type_id BIGINT REFERENCES part_item_types(id),
  is_active BOOLEAN NOT NULL DEFAULT true,    -- deactivate only when every warehouse_parts.stock_qty is 0, no dispatch of a Stock Transfer line naming the part is in transit and no other REQ-INV-003 blocker exists (open SPK list, Draft Goods Receipt, unapproved stock opname, return to stock waiting for verification)
  version INT NOT NULL DEFAULT 1
);
-- The former stock_qty, reorder_point, average_cost, rack_location and last_movement_at columns are copied to warehouse_parts(main warehouse, sku) and then dropped by the TASK-321 migration (9.13.1); no query or write reads them from parts_catalog.
CREATE TABLE vendors (                        -- SD, REQ-INV-014; every vendor_name column below becomes vendor_id REFERENCES vendors(id)
  code VARCHAR(20) NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL,
  vendor_type VARCHAR(10) NOT NULL CHECK (vendor_type IN ('Supplier','Workshop','Retread','Shop')),
  phone VARCHAR(30), address TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true
);
ALTER TABLE spk_targets ADD FOREIGN KEY (vendor_id) REFERENCES vendors(id);   -- REQ-SPK-025, ruling M-2: a Workshop target's optional external-vendor link. vendor_id present = external Workshop; NULL = internal Workshop (also NULL for every Warehouse and Pool by the spk_targets CHECK)
CREATE SEQUENCE gr_number_seq;                 -- running part of GR-yymmddNNNN (DEC-110)
CREATE TABLE goods_receipts (                 -- SD, OL; posted without approval (BR-12)
  gr_number VARCHAR(30) NOT NULL UNIQUE,      -- GR-yymmddNNNN (NFR-15, DEC-110)
  warehouse_id BIGINT NOT NULL REFERENCES spk_targets(id),   -- the one receiving warehouse (DEC-186, REQ-INV-004, REQ-INV-018); kind Warehouse and active at insert (warehouse_target_guard); immutable after posting
  po_number VARCHAR(40),
  vendor_id BIGINT REFERENCES vendors(id),    -- the supplier (REQ-INV-014); may be empty only in a draft (DEC-179) or with source_spk_id (DEC-177)
  vendor_other VARCHAR(150),                  -- the typed shop of the purchase, only with source_spk_id (DEC-177)
  source_spk_id BIGINT REFERENCES spks(id),   -- set for a receipt of parts bought for a cancelled SPK (REQ-SPK-008)
  invoice_number VARCHAR(60),                 -- invoice or delivery note; may be empty only in a draft (DEC-179) or with source_spk_id (DEC-177)
  received_date DATE NOT NULL,
  status VARCHAR(10) NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft','Posted')),
  created_by BIGINT NOT NULL REFERENCES users(id),
  posted_by BIGINT REFERENCES users(id),
  posted_at TIMESTAMP,
  CHECK (status = 'Draft' OR (posted_by IS NOT NULL AND posted_at IS NOT NULL)),
  CHECK (status = 'Draft' OR source_spk_id IS NOT NULL OR (vendor_id IS NOT NULL AND invoice_number IS NOT NULL AND vendor_other IS NULL)),
  shared_step_id BIGINT REFERENCES shared_steps(id)   -- Plan D (DEC-189, REQ-PUR-013, R-75): set on the Goods Receipt that receives the Warehouse-stock allocations of a shared Part Purchase (a Draft created/attached by the buyer's allocation; posted by the Warehouse Manager of warehouse_id; one per receiving warehouse per shared header). NULL on every ordinary receipt, which keeps today's behaviour; a receipt carrying shared lines writes stock only into warehouse_id, and only through the ordinary posting (stock_cards GR, warehouse_parts average, stock_lots)
);
CREATE INDEX ix_goods_receipts_shared_step ON goods_receipts (shared_step_id) WHERE shared_step_id IS NOT NULL;
CREATE TABLE stock_lots (                     -- REQ-PTR-001; the remaining quantities of a SKU in a warehouse add up to that warehouse's warehouse_parts.stock_qty (TX-25)
  sku VARCHAR(40) NOT NULL REFERENCES parts_catalog(sku),
  warehouse_id BIGINT NOT NULL REFERENCES spk_targets(id),   -- the warehouse holding the lot (DEC-186, REQ-INV-018); kind Warehouse and active at insert; a destination lot created by a transfer receipt is source 'Transfer' (REQ-INV-024)
  source VARCHAR(10) NOT NULL CHECK (source IN ('GR','Opening','Opname','Transfer')),
  goods_receipt_item_id BIGINT REFERENCES goods_receipt_items(id),   -- source GR
  stock_adjustment_item_id BIGINT REFERENCES stock_adjustment_items(id),   -- source Opening or an Opname surplus
  stock_transfer_item_id BIGINT,              -- source Transfer: the transfer line whose destination receipt created this lot; FK added after stock_transfer_items below; NULL for GR, Opening and Opname lots
  vendor_id BIGINT REFERENCES vendors(id),    -- NULL for Opening and Opname
  unit_price NUMERIC(14,4) NOT NULL CHECK (unit_price >= 0),   -- a Transfer lot carries the carried source_cost, not the source lot's purchase price
  qty_received NUMERIC(10,2) NOT NULL CHECK (qty_received >= 0),
  qty_remaining NUMERIC(10,2) NOT NULL CHECK (qty_remaining >= 0),
  received_at TIMESTAMP NOT NULL,              -- the oldest lot is issued first; a Transfer lot keeps the source lot's received_at (its age carries over)
  CHECK (qty_remaining <= qty_received),
  CHECK ((source = 'GR') = (goods_receipt_item_id IS NOT NULL)),
  CHECK ((source = 'Transfer') = (stock_transfer_item_id IS NOT NULL))
);
CREATE TABLE goods_issue_item_lots (          -- which lots an issue line took (REQ-PTR-002)
  goods_issue_item_id BIGINT NOT NULL REFERENCES goods_issue_items(id),
  stock_lot_id BIGINT NOT NULL REFERENCES stock_lots(id),
  qty NUMERIC(10,2) NOT NULL CHECK (qty > 0),
  UNIQUE (goods_issue_item_id, stock_lot_id)
);
CREATE TABLE goods_receipt_items (
  goods_receipt_id BIGINT NOT NULL REFERENCES goods_receipts(id),
  sku VARCHAR(40) NOT NULL REFERENCES parts_catalog(sku),
  qty NUMERIC(10,2) CHECK (qty > 0),          -- empty only in a draft (DEC-179, guard); at most 1.000.000 (guard)
  unit_price NUMERIC(14,4) CHECK (unit_price >= 0),   -- empty only in a draft (DEC-179, guard); at most Rp 1.000.000.000 (guard)
  expiry_date DATE,
  rack_location VARCHAR(30),                  -- becomes the rack of that warehouse's position (warehouse_parts.rack_location of the receipt's warehouse) when posted; empty changes nothing (DEC-179, DEC-186)
  shared_step_allocation_id BIGINT REFERENCES shared_step_allocations(id),   -- Plan D (DEC-189, REQ-PUR-013, R-75): the Warehouse-stock allocation this line receives; its unit_price is the allocation entry's binding price, its qty the allocation qty, its sku the allocation's requirement SKU. NULL on every ordinary receipt line. Posting this line (the receipt is Posted) fulfils the allocation's Stock requirement once; deleting a Draft receipt deletes its lines and returns the allocation to awaiting receipt (the partial unique index below keeps one line per allocation across receipts)
  UNIQUE (id, sku)                            -- so a stock card can only name a line of its own part
);
CREATE UNIQUE INDEX uq_goods_receipt_items_shared_allocation ON goods_receipt_items (shared_step_allocation_id) WHERE shared_step_allocation_id IS NOT NULL;   -- one receipt line per Warehouse-stock allocation
-- guard (trg_shared_receipt_item_guard, 9.13.2): a line with shared_step_allocation_id is written only on a Draft receipt whose shared_step_id is the allocation's header warehouse_id = allocation.warehouse_id, sku/qty/unit_price equal the allocation entry's values; a Posted shared receipt line is immutable like every posted receipt line.
CREATE SEQUENCE grc_number_seq;                -- running part of GRC-yymmddNNNN (DEC-110)
CREATE TABLE gr_corrections (                 -- fixes a posted receipt line; no approval
  correction_number VARCHAR(30) NOT NULL UNIQUE,   -- GRC-yymmddNNNN
  goods_receipt_item_id BIGINT NOT NULL REFERENCES goods_receipt_items(id),   -- the line it corrects, and so its receipt and SKU (DEC-176)
  qty_change NUMERIC(10,2) NOT NULL DEFAULT 0,
  new_unit_price NUMERIC(14,4) CHECK (new_unit_price >= 0),
  reason TEXT NOT NULL CHECK (length(trim(reason)) > 0),
  invoice_file_url VARCHAR(500),              -- the corrected invoice, optional (DEC-179)
  posted_by BIGINT NOT NULL REFERENCES users(id),
  posted_at TIMESTAMP NOT NULL DEFAULT now(),
  CHECK (qty_change <> 0 OR new_unit_price IS NOT NULL)
);
CREATE SEQUENCE gi_number_seq;                 -- running part of GI-yymmddNNNN (DEC-110)
CREATE TABLE goods_issues (                   -- Warehouse source only
  gi_number VARCHAR(30) NOT NULL UNIQUE,      -- GI-yymmddNNNN
  warehouse_id BIGINT NOT NULL REFERENCES spk_targets(id),   -- the source warehouse of the Stock step (step_config.source_warehouse_id, DEC-186, REQ-STK-003, REQ-INV-018); copied to a reversal row; kind Warehouse and active at insert; immutable
  spk_id BIGINT NOT NULL REFERENCES spks(id),          -- guard (BR-01)
  assignment_id BIGINT NOT NULL REFERENCES spk_assignments(id),
  target_type target_kind_t NOT NULL DEFAULT 'Vehicle',   -- the SPK's target kind (REQ-SPK-026, BR-02); existing rows take 'Vehicle'
  target_id BIGINT,                            -- the SPK's Warehouse, Pool or Workshop target for a non-vehicle SPK; NULL for a Vehicle SPK
  vehicle_id BIGINT REFERENCES vehicles(id),   -- Vehicle SPK only: equals the SPK's vehicle (BR-02); NULL for a Warehouse, Pool or Workshop SPK (was NOT NULL)
  issued_date DATE NOT NULL,
  issued_by BIGINT NOT NULL REFERENCES users(id),
  reverses_gi_id BIGINT REFERENCES goods_issues(id),                -- a reversal
  reversal_reason TEXT,
  reversal_verified_by BIGINT REFERENCES users(id),                 -- stock returns only after verification
  shared_step_id BIGINT REFERENCES shared_steps(id),               -- Plan D (DEC-189, REQ-STK-014, R-28): set on a shared Stock slice's own Goods Issue; together with the partial unique index uq_goods_issues_shared_slice it allows at most one live (non-reversal) issue per slice. NULL on every ordinary issue and on every reversal (GIR) row, which keep today's behaviour. Its warehouse_id = shared_steps.source_warehouse_id (trg_shared_issue_guard, 9.13.2), spk_id/assignment_id = that SPK and its slice, and each connected SPK has its own gi_number, target columns, stock cards, average cost and spk_parts rows
  CHECK (reverses_gi_id IS NULL OR reversal_reason IS NOT NULL),
  CONSTRAINT ck_goods_issues_target CHECK ((target_type = 'Vehicle' AND vehicle_id IS NOT NULL AND target_id IS NULL)
      OR (target_type IN ('Warehouse','Pool','Workshop') AND target_id IS NOT NULL AND vehicle_id IS NULL)),   -- exactly one target, the same combination as spks (REQ-SPK-026, AC-SPK-025)
  CONSTRAINT fk_goods_issues_target FOREIGN KEY (target_type, target_id) REFERENCES spk_targets (kind, id)   -- the non-vehicle target exists and its kind equals target_type
);
-- trigger trg_goods_issues_target_guard (BR-02, REQ-SPK-026): BEFORE INSERT OR UPDATE OF spk_id, target_type, target_id, vehicle_id on goods_issues, the row's target_type, target_id and vehicle_id must equal (IS NOT DISTINCT FROM) the target_type, target_id and vehicle_id of its spks row, otherwise the write is refused with SQLSTATE 23514 and the message "goods issue target must equal the SPK target (BR-02)". The function is goods_issues_target_guard(). A reversal row (GIR) carries the same target as the original issue and its SPK. A non-vehicle SPK's goods issue never carries a vehicle_id and the guard never checks a vehicle for it.
CREATE UNIQUE INDEX uq_goods_issues_shared_slice ON goods_issues (assignment_id) WHERE shared_step_id IS NOT NULL AND reverses_gi_id IS NULL;   -- at most one live Goods Issue per shared Stock slice (each SPK gets its own)
CREATE INDEX ix_goods_issues_shared_step ON goods_issues (shared_step_id) WHERE shared_step_id IS NOT NULL;
CREATE TABLE goods_issue_items (
  goods_issue_id BIGINT NOT NULL REFERENCES goods_issues(id),
  sku VARCHAR(40) NOT NULL REFERENCES parts_catalog(sku),           -- guard: on the SPK part list
  qty NUMERIC(10,2) NOT NULL CHECK (qty > 0),
  unit_cost NUMERIC(14,4) NOT NULL                                  -- average cost at issue time
);
CREATE SEQUENCE sa_number_seq;                 -- running part of SA-yymmddNNNN (DEC-110)
CREATE SEQUENCE ob_number_seq;                 -- running part of OB-yymmddNNNN (DEC-110)
CREATE TABLE stock_adjustments (              -- stock opname document (standalone or SPK-route), or the opening balance
  kind VARCHAR(8) NOT NULL DEFAULT 'Opname' CHECK (kind IN ('Opname','Opening')),   -- Opening: REQ-INV-013, Setup mode only, saved without approval, always approval_route = 'Standalone'
  sa_number VARCHAR(30) NOT NULL UNIQUE,      -- SA-yymmddNNNN; OB-yymmddNNNN when kind is Opening (DEC-111)
  warehouse_id BIGINT NOT NULL REFERENCES spk_targets(id),   -- the one warehouse the sheet counts or opens (DEC-186, REQ-INV-010, REQ-INV-011, REQ-INV-013); kind Warehouse and active at insert; immutable once submitted/saved; for approval_route = 'SPK' it equals the SPK's target warehouse (stock_adjustment_spk_guard)
  adjustment_date DATE NOT NULL,
  rack_filter VARCHAR(30),
  approval_route approval_route_t NOT NULL DEFAULT 'Standalone',   -- Standalone: own Warehouse-tab approval (REQ-INV-010/011); SPK: the Stock Opname step of a Warehouse-target SPK, never in the standalone queue, posted only at SPK completion approval T13 (DEC-191, REQ-INV-027..031, REQ-INV-030)
  spk_id BIGINT REFERENCES spks(id),          -- SPK route only: the SPK whose Stock_Opname step this opname belongs to (NULL on the standalone route and the opening balance)
  assignment_id BIGINT REFERENCES spk_assignments(id) ON DELETE SET NULL,   -- SPK route only: the Stock_Opname assignment that owns this opname; one opname per assignment (uq_stock_adjustments_spk_assignment). NULL on the standalone route, and on an SPK-route Cancelled row whose step was removed (step_removed; the assignment row was deleted) — spk_id and the audit keep the history
  status VARCHAR(24) NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft','Pending_Approval','Approved','Pending_SPK_Completion','Cancelled')),
      -- Standalone/Opening: Draft -> Pending_Approval -> Approved (SM-SA), Pending_Approval -> Draft; SPK: Draft <-> Pending_SPK_Completion, Pending_SPK_Completion -> Approved (T13) or Cancelled, Draft -> Cancelled; never Pending_Approval on the SPK route (REQ-INV-029..031)
  returned_reason TEXT,                       -- set by a standalone reject or by the Planner's step Return on the SPK route; shown as Returned
  counted_by BIGINT REFERENCES users(id),     -- the counter/revealer. Standalone/Opening: NOT NULL (ck_stock_adjustments_counted_by). SPK route: NULL until the reveal (a blind save leaves it NULL), set with counted_at to the revealing executor (R59); the finish never overwrites it; a Return clears it and the fresh reveal sets the new revealer; the completion approver must not be the current counted_by or any earlier revealer of the opname while Live (BR-03)
  counted_at TIMESTAMP,                       -- SPK route only: when the blind count was submitted (the reveal); from then system_qty/variance are revealed to the executor and physical_qty/is_counted are frozen; NULL until the reveal and after a Return (a Return also clears counted_by; R59); NULL on standalone/Opening
  approved_by BIGINT REFERENCES users(id),    -- Supervisor, GM or System Admin; on the SPK route the T13 completion approver; not the current counted_by or any earlier revealer unless Setup mode (DEC-133, R59)
  approved_at TIMESTAMP,                      -- when it was approved, or when an opening balance was saved; compared with goods_receipts.posted_at (DEC-177, DEC-179)
  self_approved BOOLEAN NOT NULL DEFAULT false,
  CHECK (status <> 'Approved' OR approved_at IS NOT NULL),
  CONSTRAINT ck_stock_adjustments_route CHECK (
       (approval_route = 'Standalone' AND spk_id IS NULL AND assignment_id IS NULL AND counted_at IS NULL
          AND (kind = 'Opening' OR status IN ('Draft','Pending_Approval','Approved')))
    OR (approval_route = 'SPK' AND kind = 'Opname' AND spk_id IS NOT NULL
          AND status IN ('Draft','Pending_SPK_Completion','Approved','Cancelled')
          AND (assignment_id IS NOT NULL OR status = 'Cancelled'))),   -- assignment_id NULL only on a Cancelled row whose step was removed (ON DELETE SET NULL)
  CONSTRAINT ck_stock_adjustments_counted_by CHECK (approval_route = 'SPK' OR counted_by IS NOT NULL),
  CONSTRAINT ck_stock_adjustments_spk_state CHECK (
       approval_route <> 'SPK'
    OR (status IN ('Pending_SPK_Completion','Approved') AND counted_at IS NOT NULL AND counted_by IS NOT NULL)
    OR (status IN ('Draft','Cancelled') AND (counted_at IS NULL OR counted_by IS NOT NULL))),
  CONSTRAINT ck_stock_adjustments_spk_approved_by CHECK (approval_route <> 'SPK' OR status <> 'Approved' OR approved_by IS NOT NULL)
);
CREATE TABLE stock_adjustment_items (
  stock_adjustment_id BIGINT NOT NULL REFERENCES stock_adjustments(id),
  warehouse_id BIGINT NOT NULL REFERENCES spk_targets(id),   -- equals the warehouse_id of its stock_adjustments sheet (trigger, 9.13.1 and 9.13.4); an opening-balance line names its warehouse here (REQ-INV-013)
  sku VARCHAR(40) NOT NULL REFERENCES parts_catalog(sku),
  system_qty NUMERIC(10,2) NOT NULL,          -- SPK route: a placeholder until the reveal, then the target warehouse's stock_qty at the reveal moment; never sent to the executor before counted_at
  physical_qty NUMERIC(10,2) CHECK (physical_qty >= 0),   -- nullable only for a Not_Counted SPK-route row (is_counted false); a counted row and every standalone/opening row is NOT NULL (ck_sai_counted_qty)
  variance NUMERIC(10,2) GENERATED ALWAYS AS (physical_qty - system_qty) STORED,   -- NULL exactly for a Not_Counted row (physical_qty NULL)
  is_counted BOOLEAN NOT NULL DEFAULT true,   -- SPK route: true = counted (physical_qty entered); false = Not_Counted (never zero physical, never adjusted, no reason/note). Standalone and opening rows are always counted (default true)
  reason_code reason_t,                       -- R58: a counted non-zero variance needs the reason code in Pending_SPK_Completion/Approved (and always on standalone rows); on the SPK route it MAY be NULL only while the opname is Draft (blind save, reveal with reasons still absent, reasons entry); NULL on a zero-variance or Not_Counted row
  explanation TEXT,                           -- R58: the Note shown beside the reason code; non-blank whenever the variance rule applies; MAY be NULL only on an SPK-route Draft row (with reason_code)
  unit_cost NUMERIC(14,4) CHECK (unit_cost >= 0),   -- Opening only, and required there (DEC-176); guard
  rack_location VARCHAR(30),                  -- Opening only (REQ-INV-013)
  UNIQUE (stock_adjustment_id, sku),
  CONSTRAINT ck_sai_counted_qty CHECK ((is_counted AND physical_qty IS NOT NULL) OR (NOT is_counted AND physical_qty IS NULL)),
  CONSTRAINT ck_sai_uncounted_blank CHECK (is_counted OR (reason_code IS NULL AND explanation IS NULL AND unit_cost IS NULL AND rack_location IS NULL)),
  -- R58: NO unconditional variance CHECK here. A CHECK cannot see the parent's route/status, so the variance rule is enforced by the route-aware trigger pair stock_adjustment_variance_guard() (trg_stock_adjustment_items_variance BEFORE INSERT OR UPDATE ON stock_adjustment_items, and trg_stock_adjustments_variance BEFORE UPDATE OF status ON stock_adjustments), documented in §9.13.4 invariants 2 and 4.
  -- Standalone/Opening parent (approval_route = 'Standalone'): the pre-DEC-191 rule, unchanged: unit_cost IS NOT NULL OR physical_qty = system_qty OR (reason_code IS NOT NULL AND length(trim(coalesce(explanation, ''))) > 0); a NULL physical passes.
  -- SPK-route parent: a Not_Counted row / NULL physical is exempt; a counted non-zero variance MAY have reason_code and explanation NULL while the parent opname is Draft (blind save before the reveal, the reveal writing system_qty/variance while reasons are still absent, and reasons entry); once the parent is Pending_SPK_Completion or Approved the same row MUST have reason_code NOT NULL and length(trim(coalesce(explanation, ''))) > 0; a Cancelled SPK-route opname posts nothing and is exempt.
);
CREATE TABLE stock_cards (                    -- AO ledger
  sku VARCHAR(40) NOT NULL REFERENCES parts_catalog(sku),
  warehouse_id BIGINT NOT NULL REFERENCES spk_targets(id),   -- the one warehouse this movement belongs to (DEC-186, REQ-INV-017); kind Warehouse and active at insert; immutable
  transaction_type stock_tx_t NOT NULL,      -- OB, GR, GRC, GI, GIR, SA, Transfer_Out, Transfer_In (DEC-187)
  reference_doc_id VARCHAR(30) NOT NULL,      -- OB, GR, GRC, GI, GIR, SA or stock_transfers.transfer_no (ST-yymmddNNNN) number: no movement without a document (BR-06)
  spk_id BIGINT REFERENCES spks(id),          -- the SPK whose movement this is; the stock card's consumer target is read through this link (its target_type/target_id/vehicle_id); set on a transfer card (the transfer's SPK)
  vehicle_id BIGINT REFERENCES vehicles(id),  -- the consumer vehicle of a GI or GIR of a Vehicle-target SPK only; NULL for a Warehouse, Pool or Workshop SPK's goods issue and for GR, GRC, SA, OB and Transfer_Out/Transfer_In. Never set for a non-vehicle target (REQ-INV-007, REQ-SPK-026, REQ-SPK-027, REQ-INV-024)
  goods_receipt_item_id BIGINT REFERENCES goods_receipt_items(id),   -- GR and GRC: the receipt line (DEC-177)
  goods_issue_item_id BIGINT REFERENCES goods_issue_items(id),       -- GI: its line; GIR: the line of the original issue (DEC-177)
  stock_transfer_item_id BIGINT,              -- Transfer_Out and Transfer_In: the transfer line; FK added after stock_transfer_items below (REQ-INV-024)
  qty_in NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (qty_in >= 0),
  qty_out NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (qty_out >= 0),
  balance_after NUMERIC(10,2) NOT NULL CHECK (balance_after >= 0),
  unit_cost NUMERIC(14,4) NOT NULL CHECK (unit_cost >= 0),          -- cost of this movement (DEC-176); Transfer_Out = source average at dispatch, Transfer_In = the carried source_cost
  average_after NUMERIC(14,4) NOT NULL CHECK (average_after >= 0),  -- average cost of the SKU in this warehouse after it (DEC-176, REQ-INV-017)
  user_id BIGINT NOT NULL REFERENCES users(id),                    -- the actor of the movement (dispatcher or receiver for a transfer card)
  tx_at TIMESTAMP NOT NULL DEFAULT now(),
  FOREIGN KEY (goods_receipt_item_id, sku) REFERENCES goods_receipt_items (id, sku),   -- the line is of the same part
  CHECK ((transaction_type IN ('GR','GRC')) = (goods_receipt_item_id IS NOT NULL)),
  CHECK ((transaction_type IN ('GI','GIR')) = (goods_issue_item_id IS NOT NULL)),
  CHECK ((transaction_type IN ('Transfer_Out','Transfer_In')) = (stock_transfer_item_id IS NOT NULL)),
  CHECK (transaction_type <> 'Transfer_Out' OR (qty_out > 0 AND qty_in = 0)),
  CHECK (transaction_type <> 'Transfer_In' OR (qty_in > 0 AND qty_out = 0)),
  CHECK (transaction_type NOT IN ('Transfer_Out','Transfer_In') OR (spk_id IS NOT NULL AND vehicle_id IS NULL)),
  CHECK (qty_in = 0 OR qty_out = 0)           -- both are 0 only when a correction or opening balance changes the cost alone
);
-- One GR card per receipt line, one GI card per issue line and one Transfer card per transfer line and side: partial unique indexes (DEC-177, REQ-INV-024, REQ-INV-026).
-- At commit, warehouse_parts.stock_qty and average_cost of a (warehouse_id, sku) equal balance_after and average_after of its last stock_cards row of that warehouse, or 0 when it has none (BR-06, per-warehouse trigger below).
CREATE TABLE warehouse_parts (                -- the per-warehouse stock ledger position (DEC-186, REQ-INV-016); replaces the former stock columns of parts_catalog
  warehouse_id BIGINT NOT NULL REFERENCES spk_targets(id),   -- kind Warehouse (warehouse_target_guard)
  sku VARCHAR(40) NOT NULL REFERENCES parts_catalog(sku),
  stock_qty NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),   -- DEC-177 precision: at most two decimals, whole for pcs and set; never below 0
  average_cost NUMERIC(14,4) NOT NULL DEFAULT 0 CHECK (average_cost >= 0),   -- this warehouse's own moving average, rounded half up to 4 decimals after each movement (NFR-16)
  reorder_point NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (reorder_point >= 0),   -- 0 means none is set (DEC-178); judged per (warehouse_id, sku)
  rack_location VARCHAR(30),                  -- this warehouse's rack of the SKU
  updated_at TIMESTAMP NOT NULL DEFAULT now(),
  PRIMARY KEY (warehouse_id, sku)
);
CREATE TABLE warehouse_users (                -- the warehouses a Warehouse Manager account is assigned to (DEC-186, REQ-INV-015); a data-scope rule, not a capability
  user_id BIGINT NOT NULL REFERENCES users(id),
  warehouse_id BIGINT NOT NULL REFERENCES spk_targets(id),   -- kind Warehouse (trigger warehouse_user_guard); active at insert/change
  created_at TIMESTAMP NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, warehouse_id)
);
CREATE SEQUENCE st_number_seq;                -- running part of ST-yymmddNNNN (DEC-110 pattern, DEC-187)
CREATE TABLE stock_transfers (                -- the Stock Transfer inventory document (DEC-187, REQ-INV-022 to REQ-INV-026); part of inventory, not a second stock entity
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  transfer_no VARCHAR(30) NOT NULL UNIQUE,    -- ST-yymmddNNNN from st_number_seq; immutable
  spk_id BIGINT NOT NULL REFERENCES spks(id),
  assignment_id BIGINT UNIQUE REFERENCES spk_assignments(id) ON DELETE SET NULL,   -- the Stock_Transfer step of the SPK while the transfer is Draft or later: one transfer per assignment (REQ-INV-022). Plan A's steps.replace deletes and reinserts the SPK's assignments (R49): while Draft the FK action sets this NULL and TransferService rebinds it in the same transaction to the surviving Stock_Transfer step's new assignment id, or cancels the transfer when no Stock_Transfer step remains. Mutable only while Draft; a committed NULL exists only when the transfer was Cancelled by removal from a Draft SPK; non-null and frozen from Sent onward.
  source_warehouse_id BIGINT NOT NULL REFERENCES spk_targets(id),   -- equals the SPK's Warehouse target (trigger stock_transfer_guard); the source; never changes
  destination_warehouse_id BIGINT NOT NULL REFERENCES spk_targets(id),   -- step_config.destination_warehouse_id; an active Warehouse target different from the source; may change only while Draft when a Draft SPK is re-saved, frozen from Sent
  status stock_transfer_status_t NOT NULL DEFAULT 'Draft',   -- SM-XT: Draft, Sent, In_Transit, Received, Closed, Cancelled
  dispatched_by BIGINT REFERENCES users(id),
  dispatched_at TIMESTAMP,
  received_by BIGINT REFERENCES users(id),
  received_at TIMESTAMP,
  note TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT now(),
  updated_at TIMESTAMP NOT NULL DEFAULT now(),
  CONSTRAINT ck_stock_transfers_assignment CHECK (assignment_id IS NOT NULL OR status IN ('Draft','Cancelled')),   -- R49: NULL is allowed under Draft only transiently inside the steps.replace save (the FK action runs before the rebind); the DEFERRABLE INITIALLY DEFERRED constraint trigger trg_stock_transfers_assignment_commit below refuses at COMMIT any NULL whose status is not Cancelled, so no Draft with NULL can be committed and a Cancelled row keeps NULL only when it was cancelled by draft removal
  CONSTRAINT ck_stock_transfers_warehouses CHECK (source_warehouse_id <> destination_warehouse_id),
  CONSTRAINT ck_stock_transfers_dispatch CHECK ((status IN ('Draft','Sent','Cancelled')) = (dispatched_by IS NULL AND dispatched_at IS NULL)),
  CONSTRAINT ck_stock_transfers_dispatch_pair CHECK ((dispatched_by IS NULL) = (dispatched_at IS NULL)),
  CONSTRAINT ck_stock_transfers_receipt CHECK ((status IN ('Received','Closed')) = (received_by IS NOT NULL AND received_at IS NOT NULL)),
  CONSTRAINT ck_stock_transfers_receipt_pair CHECK ((received_by IS NULL) = (received_at IS NULL)),
  CONSTRAINT ck_stock_transfers_received_dispatched CHECK (status NOT IN ('Received','Closed') OR (dispatched_by IS NOT NULL AND dispatched_at IS NOT NULL))
);
-- trg_stock_transfers_assignment_commit: CONSTRAINT TRIGGER AFTER INSERT OR UPDATE OF assignment_id, status ON stock_transfers DEFERRABLE INITIALLY DEFERRED FOR EACH ROW: at COMMIT, assignment_id IS NULL is accepted only with status = 'Cancelled' (SQLSTATE 23514, "a stock transfer keeps its assignment unless it is cancelled by removal from a Draft SPK"). It is the commit-time half of R49's CHECK: a Draft rebind is atomic, so the only committed NULL is a Cancelled transfer whose Stock_Transfer step was removed while Draft.
CREATE TABLE stock_transfer_items (           -- one line of a Stock Transfer: a part line (sku, qty, lot_id optional) or a tyre line (tyre_id, qty 1, sku NULL)
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  transfer_id BIGINT NOT NULL REFERENCES stock_transfers(id) ON DELETE CASCADE,
  sku VARCHAR(40) REFERENCES parts_catalog(sku),   -- part line: the SKU; NULL for a tyre line
  qty NUMERIC(10,2) NOT NULL CHECK (qty > 0),   -- DEC-177 precision (at most two decimals; whole for pcs and set); tyre line: qty = 1
  source_cost NUMERIC(14,4) CHECK (source_cost >= 0),   -- NULL until dispatch; written once at dispatch (the line is still Sent while it is stamped, then the transfer becomes In_Transit) and never changes afterwards. Part line: the source warehouse's average_cost (never NULL), carried to the destination on receipt. Tyre line: tyres.purchase_cost at dispatch, which MAY be NULL when that tyre has no recorded purchase cost (M7); the line writes no card or average, so NULL is the recorded carried cost
  lot_id BIGINT REFERENCES stock_lots(id),   -- part line: the chosen source lot, of the source warehouse and the line's SKU; NULL means the dispatch takes the source warehouse's oldest lots first
  tyre_id BIGINT,                             -- tyre line: one tyre In_Stock in the source warehouse at planning (In_Transit ones excluded) and not already on another line of this transfer; NULL for a part line. No FK here: tyres is created in phase 5 by TASK-501, which adds the deferred FK fk_stock_transfer_items_tyre (tyre_id) REFERENCES tyres(id) in its own migration (R52)
  received_qty NUMERIC(10,2) CHECK (received_qty >= 0),   -- NULL until receipt; written once at receipt while the transfer is In_Transit (then the transfer becomes Received); in R1 at receipt it equals qty (no partial receipt)
  line_note TEXT,                             -- frozen from Sent (approval) onward like every other line content field
  CONSTRAINT ck_stock_transfer_items_one_kind CHECK ((sku IS NOT NULL) <> (tyre_id IS NOT NULL)),
  CONSTRAINT ck_stock_transfer_items_lot_part_only CHECK (lot_id IS NULL OR (sku IS NOT NULL AND tyre_id IS NULL)),
  CONSTRAINT ck_stock_transfer_items_tyre_qty CHECK (tyre_id IS NULL OR qty = 1),
  CONSTRAINT ck_stock_transfer_items_full_receive CHECK (received_qty IS NULL OR received_qty = qty),
  CONSTRAINT uq_stock_transfer_items_transfer_tyre UNIQUE (transfer_id, tyre_id)   -- a tyre appears on at most one line of one transfer (R50); part lines have tyre_id NULL and are not compared
);
CREATE TABLE stock_transfer_item_lots (       -- which source lots a part line took (one row per source lot the line consumed, written once at dispatch while the transfer is Sent and never changed; the counterpart of goods_issue_item_lots, REQ-PTR-001, REQ-INV-024)
  transfer_item_id BIGINT NOT NULL REFERENCES stock_transfer_items(id) ON DELETE CASCADE,
  stock_lot_id BIGINT NOT NULL REFERENCES stock_lots(id),   -- a source lot, of the source warehouse
  qty NUMERIC(10,2) NOT NULL CHECK (qty > 0),
  PRIMARY KEY (transfer_item_id, stock_lot_id)
);
ALTER TABLE stock_lots
  ADD CONSTRAINT fk_stock_lots_transfer_item FOREIGN KEY (stock_transfer_item_id) REFERENCES stock_transfer_items(id);   -- a Transfer lot is created only by a transfer receipt
ALTER TABLE stock_cards
  ADD CONSTRAINT fk_stock_cards_transfer_item FOREIGN KEY (stock_transfer_item_id) REFERENCES stock_transfer_items(id);   -- a Transfer card names its transfer line
CREATE INDEX ix_warehouse_users_warehouse ON warehouse_users (warehouse_id);
CREATE INDEX ix_warehouse_parts_sku ON warehouse_parts (sku);   -- the PK (warehouse_id, sku) serves the per-warehouse read; this reverse index serves part deactivation and "zero in every warehouse"
CREATE INDEX ix_stock_cards_warehouse_sku_date ON stock_cards (warehouse_id, sku, tx_at);   -- the stock card of a warehouse and SKU, newest first
CREATE INDEX ix_stock_cards_warehouse_date ON stock_cards (warehouse_id, tx_at);   -- reports and dead stock per warehouse by date
CREATE INDEX ix_goods_receipts_warehouse_date ON goods_receipts (warehouse_id, received_date);
CREATE INDEX ix_goods_issues_warehouse_date ON goods_issues (warehouse_id, issued_date);
CREATE INDEX ix_stock_adjustments_warehouse_date ON stock_adjustments (warehouse_id, adjustment_date);
CREATE UNIQUE INDEX uq_stock_adjustments_spk_assignment ON stock_adjustments (assignment_id) WHERE approval_route = 'SPK' AND assignment_id IS NOT NULL;   -- one SPK-route opname per Stock_Opname assignment; a Cancelled step_removed row with NULL is outside the index (REQ-INV-029, REQ-INV-031)
CREATE INDEX ix_stock_adjustments_spk ON stock_adjustments (spk_id) WHERE spk_id IS NOT NULL;   -- the opnames of one SPK: completion approval and cancellation
CREATE INDEX ix_stock_adjustments_route_status ON stock_adjustments (approval_route, status);   -- the standalone queue filter (approval_route = 'Standalone') and the SPK-route status reads
CREATE INDEX ix_stock_lots_warehouse_sku ON stock_lots (warehouse_id, sku, received_at, id) WHERE qty_remaining > 0;   -- oldest-first lots of one warehouse and SKU
CREATE INDEX ix_stock_transfers_spk ON stock_transfers (spk_id);
CREATE INDEX ix_stock_transfers_source_status ON stock_transfers (source_warehouse_id, status);   -- In Transit by source warehouse; deactivation blocker
CREATE INDEX ix_stock_transfers_destination_status ON stock_transfers (destination_warehouse_id, status);
CREATE INDEX ix_stock_transfer_items_transfer ON stock_transfer_items (transfer_id);
CREATE INDEX ix_stock_transfer_items_tyre ON stock_transfer_items (tyre_id) WHERE tyre_id IS NOT NULL;
CREATE INDEX ix_stock_transfer_items_lot ON stock_transfer_items (lot_id) WHERE lot_id IS NOT NULL;
CREATE UNIQUE INDEX uq_stock_cards_transfer_out ON stock_cards (stock_transfer_item_id) WHERE transaction_type = 'Transfer_Out';   -- one Transfer_Out card per transfer line
CREATE UNIQUE INDEX uq_stock_cards_transfer_in ON stock_cards (stock_transfer_item_id) WHERE transaction_type = 'Transfer_In';     -- one Transfer_In card per transfer line
-- warehouse_target_guard() (trigger on every table carrying warehouse_id; installed by the migration that creates or adds the column): BEFORE INSERT OR UPDATE OF the warehouse column, the named spk_targets row must exist with kind = 'Warehouse' (SQLSTATE 23514, message "warehouse_id must name a Warehouse target (REQ-INV-015/021)"), and on INSERT or on a changed warehouse_id it must be active (23514, "warehouse_id must name an active Warehouse target"). Existing rows of an inactive warehouse stay readable and other columns of a posted document can still be updated. TASK-321's migration 0026 installs it only on the tables it owns: stock_cards, goods_receipts, goods_issues, stock_adjustments, stock_adjustment_items, stock_lots, warehouse_parts, warehouse_users and both stock_transfers warehouse columns. TASK-501's tyres migration installs it on tyres (only for a non-null tyres.warehouse_id: a NULL owner means the tyre has never entered stock, R51), retread_orders, tyre_receipts and tyre_counts (and on tyre_min_levels if P1 REQ-TYR-015 is built later). 0026 touches no tyre table (R52).
-- stock_adjustment_spk_guard() (trigger on stock_adjustments; TASK-328's migration, after TASK-321's 0026; §9.13.4): route coherence and the SPK-route lifecycle below.
-- stock_adjustment_item_spk_guard() (trigger on stock_adjustment_items; TASK-328's migration; §9.13.4): selected-SKU rows, reveal/freeze and reason rules of an SPK-route opname below.
-- warehouse_user_guard() (trigger on warehouse_users): the user is an active Warehouse_Manager account and the warehouse is an active Warehouse target (23514/400 at service); each change is audited by the service.
-- stock_transfer_guard() (trigger on stock_transfers, installed by TASK-322's migration 0027): BEFORE INSERT OR UPDATE: source_warehouse_id equals the SPK's target_id and the SPK's target_type = 'Warehouse' and never changes; destination_warehouse_id is an active Warehouse target, differs from the source, equals the step's step_config.destination_warehouse_id on insert and may change only while OLD.status = 'Draft' and NEW.status = 'Draft' (a Draft SPK re-save), otherwise never; at INSERT status = 'Draft', assignment_id is the Stock_Transfer assignment of that SPK (or NULL only inside the Draft save before the rebind), both dispatched/received stamps are NULL; transfer_no and spk_id never change; status moves only along SM-XT: Draft→Sent (approval T3, assignment_id non-null), Draft→Cancelled, Sent→In_Transit (dispatch), Sent→Cancelled, In_Transit→Received, Received→Closed, with Received→Received carrying no transfer change (the step Return is engine state); Closed and Cancelled are final and no other UPDATE is accepted. assignment_id is mutable only while OLD.status = 'Draft' and NEW.status = 'Draft' (rebind from the transient NULL or a change of Draft slot); the Draft→Cancelled removal UPDATE may set it NULL in the same statement; once OLD.status is not Draft, assignment_id is non-null and frozen (a Sent cancellation keeps it). The transfer's note may change while the transfer is not final. The per-transition guards (only Sent dispatches, only In_Transit receives, only Submitted verifies, receipts set every line received in full) are enforced by TransferService in the same transaction and by the checks and the commit trigger above and below.
-- stock_transfer_item_guard() (trigger on stock_transfer_items; the base rules are installed by TASK-322's migration 0027, the tyre rules by TASK-507 after TASK-501 creates tyres): rows may be INSERTed or DELETEd only while the parent transfer is Draft, and a Draft save replaces the whole selection (update of transfer_id is never allowed; sku, qty, lot_id, tyre_id and line_note are content fields editable only while parent status = 'Draft'). After Draft: (a) source_cost may change only once, from NULL to a non-null value, only while the parent transfer is still 'Sent' (dispatch stamps each line before it sets the transfer to In_Transit), and is then immutable (a tyre with purchase_cost NULL keeps NULL); (b) received_qty may change only once, from NULL to a non-null value, only while the parent transfer is still 'In_Transit' (receipt stamps each line before it sets the transfer to Received), and is then immutable and equals qty; (c) line_note is immutable (frozen when the SPK is approved and the transfer becomes Sent); (d) every other UPDATE or DELETE is refused. No other column changes in a permitted stamp update. Item inserts/updates while Draft: a lot_id names a stock_lots row with warehouse_id = source_warehouse_id and sku = the line's sku and qty_remaining >= qty; a tyre line has qty = 1 and sku NULL, and the tyre is In_Stock in the source warehouse and not In Transit on another transfer in 'In_Transit' (the same tyre MAY be named on other Sent transfers: a Sent claim is not a lock, R50); a second line for the same tyre in the same transfer is refused by uq_stock_transfer_items_transfer_tyre. Tyre branches: at dispatch (source_cost stamp) the tyre must not be In Transit on another In_Transit transfer and the tyre row is locked, so the first dispatch wins; the other Sent claim refuses TRANSFER_TYRE_INVALID. Dispatch/receipt run under an Idempotency-Key (idempotency_keys) and lock the transfer row.
-- per-warehouse commit trigger (replaces the single-stock trigger on parts_catalog): DEFERRABLE INITIALLY DEFERRED constraint trigger on warehouse_parts and stock_cards: for every changed (warehouse_id, sku), warehouse_parts.stock_qty and average_cost must equal balance_after and average_after of the last stock_cards row of that (warehouse_id, sku) in id order, or 0 and 0 when it has none; a direct change of warehouse_parts without its card is refused (BR-06, REQ-INV-016, REQ-INV-021). stock_cards is append-only (BR-10).
-- Inventory invariant (checked daily job and tests): for every (warehouse_id, sku) the sum of stock_lots.qty_remaining in that warehouse equals warehouse_parts.stock_qty; the in-transit quantity of a warehouse W and SKU = SUM(sti.qty - COALESCE(sti.received_qty,0)) over stock_transfer_items sti JOIN stock_transfers st of status 'In_Transit' with st.source_warehouse_id = W; it is never part of any warehouse_parts.stock_qty or stock_lots.qty_remaining.
-- Destination lots: a transfer receipt inserts one stock_lots row per source lot taken (stock_transfer_item_lots) with warehouse_id = destination, source = 'Transfer', vendor_id and received_at copied from the source lot, unit_price = source_cost, qty_received = qty_remaining = that lot's taken quantity and stock_transfer_item_id = the transfer line; the source lot keeps its row with qty_remaining reduced by the dispatched quantity. A source lot with 0 remaining is kept.
-- Tyres: dispatch and receipt keep the tyre's status; the tyre row is locked FOR UPDATE at dispatch. A tyre is In Transit while a line of a transfer in 'In_Transit' names it and is excluded from every In Stock count, status card, tyre count and picker; the receipt sets tyres.warehouse_id = destination_warehouse_id and writes tyre_events 'Transferred_In' (dispatch wrote 'Transferred_Out', document_ref = transfer_no). A tyre created by Part Purchase on a Vehicle-target SPK starts with warehouse_id NULL and status Issued. ANY demount of it to an in-warehouse status — Back to stock (In_Stock), Needs_Retread or Worn_Out — and any cancellation/completion release of its still-Issued status requires the actor to choose an active Warehouse target and sets warehouse_id to it in the same action (R51, R53); it never ends Needs_Retread, Worn_Out or In_Stock with NULL. An owned tyre keeps its owning warehouse for every condition and returns to it when Back to stock (R51, R53). tyre_events.event therefore allows Received, Issued, Released, Mounted, Rotated, Demounted, Returned_To_Stock, Retread_Sent, Retread_Accepted, Retread_Rejected, Worn_Out, Scrapped, Missing, Lost, Transferred_Out, Transferred_In. The inventory invariant also holds for a tyre: its warehouse_id is set iff it has an owning warehouse (In_Stock tyres always have one; NULL is allowed only before the tyre first enters stock, while Issued to the purchasing SPK).
```

## 9.9 Tyres, tyre documents and retread

```sql
CREATE TABLE tyre_statuses (                  -- master data (REQ-TYR-003)
  code VARCHAR(20) NOT NULL UNIQUE,           -- seed: In_Stock, Issued, Mounted, Needs_Retread, Worn_Out, On_Retread, Scrapped, Lost
  name VARCHAR(60) NOT NULL,
  in_warehouse BOOLEAN NOT NULL DEFAULT false, -- true for In_Stock, Needs_Retread, Worn_Out (counted in a tyre count)
  is_final BOOLEAN NOT NULL DEFAULT false,     -- Scrapped, Lost
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort_order INT NOT NULL DEFAULT 0
);
CREATE SEQUENCE tyre_code_seq;                -- running part of TY-yymmddNNNN, never reset, never reused (DEC-110)
CREATE SEQUENCE rd_number_seq;                 -- running part of RD-yymmddNNNN (DEC-110)
CREATE TABLE retread_orders (                 -- retread dispatch
  rd_number VARCHAR(30) NOT NULL UNIQUE,      -- RD-yymmddNNNN
  warehouse_id BIGINT NOT NULL REFERENCES spk_targets(id),   -- the warehouse whose tyres are dispatched (REQ-TYR-008, REQ-INV-018, I1); kind Warehouse and active (warehouse_target_guard); immutable once Sent
  vendor_name VARCHAR(150) NOT NULL,
  delivery_note_number VARCHAR(60),
  dispatch_date DATE NOT NULL,
  expected_return_date DATE,
  status VARCHAR(12) NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft','Sent','Partial','Closed')),
  created_by BIGINT NOT NULL REFERENCES users(id)
);
CREATE SEQUENCE tr_number_seq;                 -- running part of TR-yymmddNNNN (DEC-110)
CREATE TABLE tyre_receipts (                  -- SD; Receive tyres, no approval
  receipt_number VARCHAR(30) NOT NULL UNIQUE, -- TR-yymmddNNNN
  warehouse_id BIGINT NOT NULL REFERENCES spk_targets(id),   -- the warehouse the tyres enter or return to (REQ-TYR-006, REQ-TYR-009, REQ-INV-018, I1); kind Warehouse and active (warehouse_target_guard); for Retread_Return equals the retread order's warehouse; immutable once Confirmed
  receipt_type VARCHAR(15) NOT NULL CHECK (receipt_type IN ('New','Retread_Return')),
  source VARCHAR(20) CHECK (source IN ('Supplier','Existing')),   -- New only
  supplier_name VARCHAR(150),
  retread_order_id BIGINT REFERENCES retread_orders(id),          -- Retread_Return only
  invoice_number VARCHAR(60),
  received_date DATE NOT NULL,
  status VARCHAR(10) NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft','Confirmed')),
  received_by BIGINT NOT NULL REFERENCES users(id),
  CHECK ((receipt_type = 'New' AND source IS NOT NULL AND retread_order_id IS NULL)
      OR (receipt_type = 'Retread_Return' AND retread_order_id IS NOT NULL AND invoice_number IS NOT NULL)),
  CHECK (source IS DISTINCT FROM 'Supplier' OR invoice_number IS NOT NULL)
);
CREATE TABLE tyres (                          -- SD; individual assets, never in parts_catalog
  tyre_code VARCHAR(30) NOT NULL UNIQUE,      -- TY-yymmddNNNN: WIB date the tyre record is created + tyre_code_seq; kept for life
  serial_number VARCHAR(40) NOT NULL,         -- printed on the tyre
  brand VARCHAR(50) NOT NULL,
  model VARCHAR(50),
  size VARCHAR(30) NOT NULL,
  tyre_type tyre_type_t NOT NULL,
  status_id BIGINT NOT NULL REFERENCES tyre_statuses(id),
  warehouse_id BIGINT REFERENCES spk_targets(id),   -- the owning warehouse (R51): NULL only while the tyre has never entered stock (a tyre created by Part Purchase on a Vehicle-target SPK starts Issued with warehouse_id NULL); set by Receive tyres, by the destination receipt of a Stock Transfer, or by ANY demount to an in-warehouse status (Back to stock = In_Stock, Needs_Retread or Worn_Out) and by a release of its still-Issued status on SPK cancellation/completion, each of which REQUIRES the actor to choose an active Warehouse target when it is NULL and sets it in the same action (R53); it never ends Needs_Retread, Worn_Out or In_Stock with NULL. An owned tyre keeps its owning warehouse for every demount condition and returns to it on Back to stock. Kept while Issued, Mounted or On_Retread when owned; restored on Back to stock and retread acceptance; changed only by a full Stock Transfer receipt otherwise (DEC-186, DEC-187, REQ-INV-024). When non-null: kind Warehouse and active at insert/change (warehouse_target_guard checks only non-null values; a warehouse's deactivation blockers count only tyres whose warehouse_id names it)
  source VARCHAR(20) NOT NULL CHECK (source IN ('Supplier','Existing','External_Workshop')),
  tyre_receipt_id BIGINT REFERENCES tyre_receipts(id),   -- the receipt that created it
  supplier_name VARCHAR(150),
  purchase_invoice_number VARCHAR(60),
  purchase_cost NUMERIC(14,2),
  received_date DATE,
  received_by BIGINT REFERENCES users(id),
  initial_tread_depth NUMERIC(4,1) NOT NULL,
  current_tread_depth NUMERIC(4,1),           -- cache of the latest tyre_inspections row, written in the same transaction (DEC-80)
  current_pressure_psi NUMERIC(5,1),          -- same cache
  rack_location VARCHAR(30),                  -- while in the warehouse
  retread_count INT NOT NULL DEFAULT 0,
  last_retread_vendor VARCHAR(150),
  issued_spk_id BIGINT REFERENCES spks(id),   -- set only while status is Issued, and only by a Vehicle-target SPK: tyres exist only on Vehicle targets (REQ-SPK-027)
  shared_step_id BIGINT REFERENCES shared_steps(id),   -- Plan D (DEC-189, REQ-STK-014, R-28): the shared Stock step (or shared Part Purchase step) through which this tyre was chosen/issued or created for issued_spk_id; NULL for an ordinary issue/purchase. The tyre is chosen per SPK (never shared between SPKs), stays an individual per-SPK record (issued_spk_id = that SPK) and keeps its owning warehouse_id; no column is added to tyre_events, whose document_ref remains the SPK
  UNIQUE (brand, serial_number)               -- [A] unique per brand
);
CREATE INDEX ix_tyres_shared_step ON tyres (shared_step_id) WHERE shared_step_id IS NOT NULL;   -- created by TASK-501 with the tyres table (phase 5, R52)
CREATE INDEX ix_tyres_warehouse_status ON tyres (warehouse_id, status_id);   -- owned tyres per warehouse and status; created by TASK-501, not by 0026 (R52)
-- TASK-501 (phase 5) adds the deferred FK for the transfer line column created by TASK-321's 0026: ALTER TABLE stock_transfer_items ADD CONSTRAINT fk_stock_transfer_items_tyre FOREIGN KEY (tyre_id) REFERENCES tyres(id);
CREATE TABLE tyre_events (                    -- AO history
  tyre_id BIGINT NOT NULL REFERENCES tyres(id),
  event VARCHAR(30) NOT NULL,                 -- Received, Issued, Released, Mounted, Rotated, Demounted, Returned_To_Stock, Retread_Sent, Retread_Accepted, Retread_Rejected, Worn_Out, Scrapped, Missing, Lost, Transferred_Out, Transferred_In (the last two: Stock Transfer dispatch and receipt; document_ref = the transfer number, REQ-INV-024)
  from_status_id BIGINT REFERENCES tyre_statuses(id),
  to_status_id BIGINT REFERENCES tyre_statuses(id),
  document_ref VARCHAR(30) NOT NULL,          -- SPK, TR, RD, ST (Stock Transfer transfer_no for Transferred_Out/Transferred_In) or tyre count number; BASELINE for the parts baseline
  vehicle_id BIGINT REFERENCES vehicles(id),
  position_id BIGINT REFERENCES part_positions(id),
  odometer INT,
  reason TEXT,
  user_id BIGINT NOT NULL REFERENCES users(id),
  at TIMESTAMP NOT NULL DEFAULT now()
);
CREATE TABLE tyre_attachments (
  tyre_id BIGINT NOT NULL REFERENCES tyres(id),
  attachment_type VARCHAR(15) NOT NULL CHECK (attachment_type IN ('Invoice')),
  file_url VARCHAR(500) NOT NULL,
  uploaded_by BIGINT NOT NULL REFERENCES users(id)
);
CREATE TABLE retread_order_items (
  retread_order_id BIGINT NOT NULL REFERENCES retread_orders(id),
  tyre_id BIGINT NOT NULL REFERENCES tyres(id),
  tyre_receipt_id BIGINT REFERENCES tyre_receipts(id),   -- the Retread_Return that settled it
  result VARCHAR(10) CHECK (result IN ('Accepted','Rejected')),   -- NULL = not returned yet
  cost NUMERIC(14,2) CHECK (cost >= 0),
  new_tread_depth NUMERIC(4,1),
  reject_reason TEXT,
  received_date DATE,
  UNIQUE (retread_order_id, tyre_id),
  CHECK (result IS DISTINCT FROM 'Rejected' OR reject_reason IS NOT NULL)
);
CREATE TABLE retread_attachments (
  retread_order_id BIGINT NOT NULL REFERENCES retread_orders(id),
  attachment_type VARCHAR(15) NOT NULL CHECK (attachment_type IN ('Delivery_Note','Invoice')),
  file_url VARCHAR(500) NOT NULL,
  uploaded_by BIGINT NOT NULL REFERENCES users(id)
);
CREATE SEQUENCE tc_number_seq;                 -- running part of TC-yymmddNNNN (DEC-110)
CREATE TABLE tyre_counts (
  count_number VARCHAR(30) NOT NULL UNIQUE,   -- TC-yymmddNNNN
  warehouse_id BIGINT NOT NULL REFERENCES spk_targets(id),   -- the one warehouse counted (REQ-TYR-011, REQ-INV-018, I1); active Warehouse target (warehouse_target_guard); immutable once submitted; its tyres exclude those In Transit on an In_Transit Stock Transfer
  count_date DATE NOT NULL,
  rack_filter VARCHAR(30),
  status VARCHAR(16) NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft','Pending_Approval','Approved')),
  returned_reason TEXT,
  counted_by BIGINT NOT NULL REFERENCES users(id),
  approved_by BIGINT REFERENCES users(id),    -- Supervisor, GM or System Admin; not counted_by unless System Admin
  self_approved BOOLEAN NOT NULL DEFAULT false
);
CREATE TABLE tyre_count_items (
  tyre_count_id BIGINT NOT NULL REFERENCES tyre_counts(id),
  tyre_id BIGINT NOT NULL REFERENCES tyres(id),
  result VARCHAR(8) NOT NULL CHECK (result IN ('Found','Missing')),
  reason VARCHAR(20),
  note TEXT,
  UNIQUE (tyre_count_id, tyre_id),
  CHECK (result = 'Found' OR (reason IS NOT NULL AND note IS NOT NULL))
);
CREATE TABLE tyre_min_levels (                -- P1, low stock per size and warehouse [A]; REQ-TYR-015, deferred (not built in R1; documented only; a future P1 owner creates it, TASK-501 does not)
  warehouse_id BIGINT NOT NULL REFERENCES spk_targets(id),   -- the warehouse whose minimum applies; active Warehouse target (warehouse_target_guard), installed when P1 is built
  size VARCHAR(30) NOT NULL,
  min_qty INT NOT NULL CHECK (min_qty >= 0),
  PRIMARY KEY (warehouse_id, size)
);
CREATE TABLE tyre_inspections (               -- tread and pressure recorded in an SPK step
  tyre_id BIGINT NOT NULL REFERENCES tyres(id),
  spk_id BIGINT NOT NULL REFERENCES spks(id),   -- guard
  assignment_id BIGINT NOT NULL REFERENCES spk_assignments(id),
  tread_depth_mm NUMERIC(4,1) NOT NULL CHECK (tread_depth_mm >= 0),
  pressure_psi NUMERIC(5,1),
  odometer INT,
  inspected_by BIGINT NOT NULL REFERENCES users(id)
);
```

## 9.10 Placements and the map

```sql
CREATE TABLE part_placements (                -- OL; the current tyre at each position
  vehicle_id BIGINT NOT NULL REFERENCES vehicles(id),
  position_id BIGINT NOT NULL REFERENCES part_positions(id),   -- must belong to the vehicle's chassis_layout_id (trigger)
  tyre_id BIGINT NOT NULL REFERENCES tyres(id),
  status VARCHAR(10) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active','Removed')),
  is_baseline BOOLEAN NOT NULL DEFAULT false,
  installed_spk_id BIGINT REFERENCES spks(id),
  installed_assignment_id BIGINT REFERENCES spk_assignments(id),
  installed_odometer INT NOT NULL,
  installed_at TIMESTAMP NOT NULL,
  removed_spk_id BIGINT REFERENCES spks(id),
  removed_at TIMESTAMP,
  version INT NOT NULL DEFAULT 1,
  CHECK (is_baseline OR installed_spk_id IS NOT NULL)        -- BR-01
);
CREATE UNIQUE INDEX uq_active_slot ON part_placements (position_id, vehicle_id) WHERE status = 'Active';
CREATE UNIQUE INDEX uq_active_tyre ON part_placements (tyre_id) WHERE status = 'Active';
CREATE TABLE part_placement_logs (            -- AO
  spk_id BIGINT REFERENCES spks(id),
  assignment_id BIGINT REFERENCES spk_assignments(id),
  vehicle_id BIGINT NOT NULL REFERENCES vehicles(id),
  action_type placement_act_t NOT NULL,
  tyre_id BIGINT NOT NULL REFERENCES tyres(id),
  old_position_id BIGINT REFERENCES part_positions(id),
  new_position_id BIGINT REFERENCES part_positions(id),
  odometer_at_action INT NOT NULL,
  accumulated_km INT NOT NULL DEFAULT 0,
  logged_by BIGINT NOT NULL REFERENCES users(id),
  CHECK (action_type = 'Baseline' OR spk_id IS NOT NULL)   -- BR-01
);
CREATE TABLE placement_map_snapshots (        -- [A] saved when a Part Replacement step is submitted
  spk_id BIGINT NOT NULL REFERENCES spks(id),
  assignment_id BIGINT NOT NULL UNIQUE REFERENCES spk_assignments(id),
  snapshot JSONB NOT NULL
);
```

## 9.11 Maintenance schedule

```sql
CREATE TABLE spk_schedule (                    -- a plan only; never changes an SPK (BR-13)
  spk_id BIGINT NOT NULL UNIQUE REFERENCES spks(id),
  planned_date DATE NOT NULL,                 -- the daily job rolls this forward to the next day each time the card is missed, with no limit, until the SPK is Completed or Cancelled (REQ-SCH-003, DEC-92)
  placed_by BIGINT NOT NULL REFERENCES users(id),
  is_missed BOOLEAN NOT NULL DEFAULT false,   -- set by the daily job
  is_rolled_over BOOLEAN NOT NULL DEFAULT false   -- the card has been auto-moved forward at least once (rolled-over / late); shown on the Planner card and the Mechanic mobile list (REQ-SCH-003, REQ-MOB-010, DEC-92)
);
CREATE TABLE spk_schedule_log (                -- AO
  spk_id BIGINT NOT NULL REFERENCES spks(id),
  old_date DATE,
  new_date DATE,
  action VARCHAR(10) NOT NULL CHECK (action IN ('Placed','Moved','Removed','Missed')),
  user_id BIGINT REFERENCES users(id),
  at TIMESTAMP NOT NULL DEFAULT now()
);
CREATE TABLE schedule_alerts (                -- shown to the Field Coordinator; also raises a notification
  spk_id BIGINT NOT NULL REFERENCES spks(id),
  alert_type VARCHAR(10) NOT NULL CHECK (alert_type IN ('Placed','Moved','Missed','Today')),
  recipient_id BIGINT NOT NULL REFERENCES users(id),
  read_at TIMESTAMP
);
```

## 9.12 Platform: settings, notifications, preferences and AI

```sql
CREATE TABLE app_settings (
  setting_key VARCHAR(60) NOT NULL UNIQUE,   -- dead_stock_days = 180, odometer_jump_km_per_day = 1500, storage_budget_gb = 50, storage_alert_pct = 80, storage_ia_after_months = 12, planner_approval_until = null, planner_approval_kinds = [] (REQ-IAM-008, DEC-93), system_mode = 'Setup' then 'Live', switchable both ways (REQ-IAM-010, DEC-132), went_live_at (the latest Go live), tyre_early_failure_pct = 80, numbering_formats (NFR-15, DEC-111: one format per code, seeded with NUMBERING_CONFIG of @bmi/shared and checked with NumberingConfigSchema), invoice_tax_pct = 11, invoice_part_markup_pct = 50, inventory_main_warehouse_id = the id of the one active Warehouse target that is the main warehouse (DEC-186, REQ-INV-015: one row, setting_value a JSON number, changed only by the System Admin, audited, moves no stock; the migration writes it), off_unit_daily_rate = 0 (a single global daily rate for the Off_Unit invoice line, maintained by the System Admin in Settings like the other rates; global, not per vehicle_class, to match invoice_tax_pct / invoice_part_markup_pct, REQ-BIL-003, DEC-92), invoice_bank_details
  setting_value JSONB NOT NULL               -- triggers that draft SPKs are in alert_rules, document warning days on document_types (DEC-86)
);
CREATE TABLE stored_files (                   -- every uploaded file (8.1); file columns elsewhere hold its storage_key. DEC-192 adds the discussion-only Video and Voice profiles and the purge states; existing rows keep their values
  storage_key VARCHAR(300) NOT NULL UNIQUE,   -- {env}/{yyyy}/{mm}/{entity}/{uuid}.jpg or .pdf, private bucket; on a Purged discussion row it remains only as non-public metadata and the object is deleted
  thumb_key VARCHAR(300),                     -- 320 px JPEG thumbnail or Video poster frame; NULL for a Voice note; the object is deleted on purge
  profile VARCHAR(10) NOT NULL CHECK (profile IN ('Photo','Document','PDF','Video','Voice')),   -- Video and Voice are discussion-only (REQ-DSC-005, DEC-192)
  mime_type VARCHAR(30) NOT NULL,             -- stored output type: image/jpeg or application/pdf; discussion-only Video video/mp4 or video/webm; discussion-only Voice audio/webm, audio/ogg or audio/mp4
  original_name VARCHAR(255),
  original_bytes INT,                         -- before compression
  stored_bytes INT,
  width INT, height INT, page_count INT,
  duration_ms INT,                            -- Video 1..60000, Voice 1..300000; NULL for Photo, Document and PDF and for every pre-DEC-192 row
  sha256 CHAR(64),                            -- set when Ready and kept through PurgePending/Purged
  captured_at TIMESTAMP,                      -- from EXIF, the only EXIF field kept
  capture_source VARCHAR(8) CHECK (capture_source IN ('Camera','Gallery','File')),
  status VARCHAR(12) NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending','Ready','Rejected','Expired','PurgePending','Purged')),
  reject_reason TEXT,
  uploaded_by BIGINT NOT NULL REFERENCES users(id),
  attached_at TIMESTAMP,                      -- set when a record references it; then never changed or deleted
  purge_requested_at TIMESTAMP,               -- set with status PurgePending when a terminal discussion closure requests the purge
  purged_at TIMESTAMP,                        -- set with status Purged after the worker deleted the original, thumbnail/poster and derivatives
  purge_attempts INT NOT NULL DEFAULT 0,      -- number of purge attempts; 0 for every non-discussion row
  CHECK (status <> 'Ready' OR sha256 IS NOT NULL),
  CONSTRAINT ck_stored_files_profile_mime CHECK ((profile IN ('Photo','Document','PDF') AND mime_type IN ('image/jpeg','application/pdf')) OR (profile = 'Video' AND mime_type IN ('video/mp4','video/webm')) OR (profile = 'Voice' AND mime_type IN ('audio/webm','audio/ogg','audio/mp4'))),   -- existing slots keep the old accepted types; video/audio only with the discussion-only profiles
  CONSTRAINT ck_stored_files_duration CHECK ((profile IN ('Photo','Document','PDF') AND duration_ms IS NULL) OR (profile = 'Video' AND duration_ms BETWEEN 1 AND 60000) OR (profile = 'Voice' AND duration_ms BETWEEN 1 AND 300000)),
  CONSTRAINT ck_stored_files_discussion_limits CHECK (profile NOT IN ('Video','Voice') OR status <> 'Ready' OR (stored_bytes IS NOT NULL AND ((profile = 'Video' AND stored_bytes <= 52428800 AND duration_ms BETWEEN 1 AND 60000) OR (profile = 'Voice' AND stored_bytes <= 10485760 AND duration_ms BETWEEN 1 AND 300000)))),
  CONSTRAINT ck_stored_files_purge_state CHECK ((status IN ('Pending','Ready','Rejected','Expired') AND purge_requested_at IS NULL AND purged_at IS NULL AND purge_attempts = 0) OR (status = 'PurgePending' AND purge_requested_at IS NOT NULL AND purged_at IS NULL) OR (status = 'Purged' AND purge_requested_at IS NOT NULL AND purged_at IS NOT NULL AND purge_attempts >= 1)),
  CONSTRAINT ck_stored_files_purge_profile CHECK (status NOT IN ('PurgePending','Purged') OR profile IN ('Photo','Video','Voice'))   -- Document and PDF are never purged; the trigger also requires a discussion attachment of a Closed thread
);
CREATE TABLE idempotency_keys (             -- NFR-01, TX-22: one row per mutating request, written in the transaction of the action
  user_id BIGINT NOT NULL REFERENCES users(id),
  idem_key VARCHAR(100) NOT NULL,             -- the Idempotency-Key header
  request_hash CHAR(64) NOT NULL,             -- sha256 of method, path and body; the same key with another request is refused
  response_status SMALLINT,                   -- set before the transaction commits
  response_body JSONB,
  UNIQUE (user_id, idem_key)
);
CREATE TABLE notifications (                  -- the only notifications table; in-app from release 1
  user_id BIGINT NOT NULL REFERENCES users(id),
  kind VARCHAR(20) NOT NULL CHECK (kind IN ('Approval','Step','Alert','Schedule','Change_Request')),
  title VARCHAR(200) NOT NULL,
  body TEXT,
  link_record VARCHAR(60),                    -- the SPK, step, document or vehicle it opens
  dedupe_key VARCHAR(120),                    -- the event that made it; one notice per user and key (outbox, DEC-125)
  created_at TIMESTAMP NOT NULL DEFAULT now(),
  read_at TIMESTAMP,
  UNIQUE (user_id, dedupe_key)
);
CREATE TABLE push_devices (                   -- P1: phones where a user is signed in
  user_id BIGINT NOT NULL REFERENCES users(id),
  push_token TEXT NOT NULL UNIQUE,
  platform VARCHAR(10) NOT NULL CHECK (platform IN ('Android','iOS')),
  last_seen_at TIMESTAMP
);
CREATE TABLE notification_deliveries (        -- one row per channel and device
  notification_id BIGINT NOT NULL REFERENCES notifications(id),
  channel VARCHAR(10) NOT NULL CHECK (channel IN ('InApp','Push')),   -- Email, WhatsApp added in P2
  device_id BIGINT REFERENCES push_devices(id),
  status VARCHAR(10) NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending','Sent','Failed')),
  sent_at TIMESTAMP
);
CREATE TABLE notification_mutes (             -- P1: push muted per kind; in-app stays
  user_id BIGINT NOT NULL REFERENCES users(id),
  kind VARCHAR(20) NOT NULL,
  UNIQUE (user_id, kind)
);
CREATE TABLE user_table_preferences (         -- column chooser and Parts or Tyres mode
  user_id BIGINT NOT NULL REFERENCES users(id),
  table_key VARCHAR(60) NOT NULL,             -- for example tyres_list, inventory_mode
  columns JSONB NOT NULL,
  PRIMARY KEY (user_id, table_key)
);
CREATE TABLE import_batches (                 -- REQ-IAM-011, Setup mode only
  entity VARCHAR(40) NOT NULL,                -- customers, vendors, services, stooring_rates, parts_catalog, vehicles, vehicle_documents, tyres, baseline, opening_balance
  file_key VARCHAR(300) NOT NULL,             -- the uploaded file in object storage
  rows_total INT NOT NULL,
  rows_failed INT NOT NULL DEFAULT 0,
  status VARCHAR(10) NOT NULL DEFAULT 'Validated' CHECK (status IN ('Validated','Imported','Discarded')),
  errors JSONB,                               -- row number and message per failed row
  imported_by BIGINT NOT NULL REFERENCES users(id),
  imported_at TIMESTAMP,
  CHECK (status <> 'Imported' OR rows_failed = 0)
);
CREATE TABLE export_logs (                    -- AO
  user_id BIGINT NOT NULL REFERENCES users(id),
  export_type VARCHAR(40) NOT NULL,           -- stock_card, report, audit_log
  parameters JSONB NOT NULL,
  file_format VARCHAR(5) NOT NULL CHECK (file_format IN ('xlsx','csv','pdf')),
  at TIMESTAMP NOT NULL DEFAULT now()
);
CREATE TABLE ai_configurations (              -- P1
  provider ai_provider_t NOT NULL UNIQUE,
  api_key_encrypted TEXT NOT NULL,
  active_model VARCHAR(60) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT false,
  updated_by BIGINT NOT NULL REFERENCES users(id)
);
CREATE TABLE ai_query_logs (                  -- P1, AO
  user_id BIGINT NOT NULL REFERENCES users(id),
  raw_prompt TEXT NOT NULL,
  skill_used VARCHAR(40),
  executed_sql_context TEXT,
  tokens_used INT
);
```

## 9.13 Integrity rules and key transactions

| ID | Rule or transaction | Steps, all in one database transaction unless stated |
| --- | --- | --- |
| TX-01 | Creation order | Create enums, then tables in the order of 9.2 to 9.12, then 9.14 (customers before the foreign key vehicles.customer\_id). Add the circular foreign keys last: `vehicle_part_items` → `parts_catalog`, `spks`; `maintenance_alerts` → `tyres`, `spks`; `dvir_logs`, `breakdown_reports` → `spks`; `spk_attachments` → `spk_parts`, `spk_services`; `spk_parts` → `tyres`, `goods_issue_items`; `tyres.issued_spk_id`; the forward key `spk_targets.vendor_id` → `vendors` (added after `vendors` in 9.8; not circular); create the function `target_kinds_valid` (9.1) before `assignment_modules`. |
| TX-02 | Approve creation (T3) | Lock the SPK; check status Pending\_Approval, BR-03, the target checks of §5.45 and the step checks of REQ-REG-004; the target columns (`target_type`, `target_id`, `vehicle_id`) are frozen with the SPK content at approval and do not change afterwards; freeze the SPK's workflow plan — `spk_assignments` (module, order, `step_config`, roles, `title`, `instructions`, `next_unlock`, `join_mode`, `split_mode`, `split_decider_role`, `split_default_branch_key`), `spk_gateways` (kind, split config) and `spk_workflow_edges` (endpoints, `branch_key`, `condition`, `is_default`) — then open every start step (an assignment step with no incoming edge) and leave the rest Locked; write `spk_approvals` (`self_approved` when the System Admin approves its own SPK) and `audit_logs`; notify the assignee, or else the executor roles, of every start step — EXCEPT a `Stock_Transfer` step, whose generic engine step-opened notice is suppressed so no manager assigned only to the destination or to another warehouse is told (I6). For a `Stock_Transfer` step of the SPK, move its `stock_transfers` row `Draft` → `Sent` in the same transaction (X2 of SM-XT; the `Draft` row is written with the step when the SPK is edited), freezing its lines and the assignment_id, and notify ONLY the active Warehouse Managers assigned to the source warehouse with the module's ready notice, deduped by `stock-transfer:ready:<transfer id>:<user id>` (the single notice for that user and event; it is deduped with, and replaces, the engine's step-opened notice); no stock moves. |
| TX-03 | Stock step submit | Lock the SPK and the step; check the SPK is Active or In\_Progress, the step is Open or In\_Progress and each SKU and tyre size is on the SPK list (tyre lines exist only on a Vehicle-target SPK); read the one source warehouse from `step_config.source_warehouse_id` (active Warehouse target, assigned to the actor or System Admin; DEC-186); lock that warehouse's `warehouse_parts` rows last (`SELECT … FOR NO KEY UPDATE`, in SKU order); check `stock_qty` of that warehouse only; insert `goods_issues` with `warehouse_id` = the source and the SPK's target (`target_type`, `target_id` and `vehicle_id` copied from the SPK: `vehicle_id` only for a Vehicle SPK, `target_id` only for a non-vehicle SPK; trigger `trg_goods_issues_target_guard` checks it) and `goods_issue_items`; decrease only that warehouse's `warehouse_parts.stock_qty`; insert `stock_cards` (GI; `warehouse_id` = the source; `spk_id` set and `vehicle_id` only for a Vehicle-target SPK, NULL for a non-vehicle target); write `spk_parts` at that warehouse's moving average cost; for each chosen tyre In\_Stock in that source warehouse and not In Transit on an `In_Transit` Stock Transfer (Vehicle-target SPK only) set Issued, `issued_spk_id`, write a `spk_parts` row at its purchase cost and a `tyre_events` row (Issued); set the step Submitted and run the workflow advance of §5.43 (outgoing gate, split activation, join readiness and gateways; inactive branches are not taken); write `audit_logs`; run the source warehouse's low-stock rule. Any failure rolls back everything. Take each line from that warehouse's lots, oldest first or as chosen, and write `goods_issue_item_lots` (TX-25). |
| TX-05 | Issue reversal | On submit write the reversing `goods_issues` row with reason, the same target as the original issue and its SPK, the same `warehouse_id` as the original issue (the source warehouse) and its reversal `target_type`/`target_id` (no vehicle for a non-vehicle SPK), and no stock change; on verification increase that original source warehouse's `warehouse_parts.stock_qty` at the cost the issue in that warehouse would have had with the receipt lines as corrected since, recompute that warehouse's `average_cost` as for a receipt at that cost (DEC-177), insert `stock_cards` (GIR; `warehouse_id` = that warehouse; `vehicle_id` only when the SPK is a Vehicle target), write the reversing `spk_parts` line at the cost saved on the original line, and set any Issued tyre back to In\_Stock in the original issue's source warehouse (`tyres.warehouse_id` = `goods_issues.warehouse_id`; event Released; an owned tyre there). On verification return the quantity to the lots of that warehouse from the original issue (TX-25). |
| TX-06 | Post a Goods Receipt | The receipt names one active Warehouse target in `warehouse_id` (assigned to the actor or System Admin; DEC-186). Set Posted; a changed rack of a line becomes that warehouse's `warehouse_parts.rack_location` (DEC-179); for each line increase only that warehouse's `warehouse_parts.stock_qty` and recompute its `average_cost = (old warehouse qty × old warehouse avg + qty × unit_price) / (old warehouse qty + qty)`, insert `stock_cards` (GR; `warehouse_id` = the receipt's warehouse). A GR correction writes GRC in the receipt's warehouse with its signed change and recomputes that warehouse's `average_cost` as if the line had held the corrected quantity and price from the start, with every later movement of that warehouse and SKU applied again (DEC-177); a document of another warehouse neither blocks nor changes. Create one `stock_lots` row per line in the receipt's warehouse (TX-25). |
| TX-07 | Approve a stock opname (standalone, or SPK-route at completion) | **Standalone route** (`approval_route = 'Standalone'`, the Warehouse-tab approval): for each row with a variance add it to the `stock_qty` of the statement's one warehouse (`stock_adjustments.warehouse_id`) as it is now, refused below zero or for a surplus of a part with no cost yet in that warehouse (DEC-177), and insert `stock_cards` (SA; `warehouse_id` = the sheet's warehouse), that warehouse's average cost unchanged; set Approved, `approved_by`, `approved_at`, `self_approved`; write `audit_logs`. Saving an opening balance of one warehouse does the same without approval, sets that warehouse's `average_cost` to the entered unit cost and writes OB (REQ-INV-013, DEC-176). Take a shortage from the oldest lots of that warehouse and put a surplus in a new lot of that warehouse (TX-25). **SPK route** (`approval_route = 'SPK'`, DEC-191, REQ-INV-029, §9.13.4): the same posting runs only inside the T13 completion approval transaction of the SPK, only from `status = 'Pending_SPK_Completion'`, and only for rows `is_counted = true` with `variance <> 0`; `stock_cards` SA rows carry `reference_doc_id = sa_number`, `spk_id` = the SPK, `warehouse_id` = the SPK's target warehouse (`stock_adjustments.warehouse_id`) and `vehicle_id` NULL; `Not_Counted` and zero-variance rows write no card; the opname becomes `Approved` (`approved_by` = the completion approver, `approved_at`, `self_approved` per DEC-133; the counter cannot approve while Live, BR-03); a negative SA card raises the per-warehouse Low Stock alert under §5.42; an approval retry posts nothing more; T15 cancellation or a step removal/skip posts nothing and the opname becomes `Cancelled`; a step Return reopens the opname as Draft without posting. |
| TX-08 | Confirm Receive tyres | The receipt names one active Warehouse target in `tyre_receipts.warehouse_id` (assigned to the actor or System Admin; `WAREHOUSE_REQUIRED`/`WAREHOUSE_INVALID`/`WAREHOUSE_INACTIVE`/`WAREHOUSE_NOT_ASSIGNED`). New: one `tyres` row per tyre with `tyre_code` from `tyre_code_seq`, status In\_Stock, `warehouse_id` = the receipt's warehouse, a `tyre_events` row (Received) and the invoice in `tyre_attachments`. Retread return: the receipt's `warehouse_id` equals its `retread_order_id` dispatch's `warehouse_id`; per tyre update `retread_order_items`, set In\_Stock in that warehouse (`warehouse_id` = it, +1 `retread_count`, cost added, `last_retread_vendor`) or Scrapped, write `tyre_events`; set the dispatch Partial or Closed. Never writes `goods_receipts`, `parts_catalog` or `stock_cards`. |
| TX-09 | Mount, demount, rotate | Mount only a tyre with status Issued and `issued_spk_id` = this SPK, not Active in `part_placements`, at a position of the vehicle's layout; mount sets Mounted and clears `issued_spk_id`. Demount sets the chosen condition: Back to stock (In\_Stock), Needs\_Retread or Worn\_Out. Each writes `part_placements`, `part_placement_logs` and `tyre_events`. For an owned tyre (`tyres.warehouse_id` set) every condition keeps that owning `warehouse_id`: Back to stock sets In\_Stock there, Needs\_Retread and Worn\_Out keep it in that warehouse with that status, and no other warehouse is offered or accepted. For a tyre with `warehouse_id` NULL (created by Part Purchase on a Vehicle-target SPK) ANY of the three conditions — Back to stock, Needs\_Retread or Worn\_Out — is an in-warehouse status: the actor SHALL choose an active Warehouse target and the same action SHALL set `warehouse_id` to it, together with the chosen status; a missing choice is refused `WAREHOUSE_REQUIRED` and a non-Warehouse or inactive choice `WAREHOUSE_INVALID`/`WAREHOUSE_INACTIVE`, nothing written; the tyre SHALL never end Needs\_Retread, Worn\_Out or In\_Stock with NULL (R51, R53). After the choice that warehouse's Tyres tab, status cards, tyre counts and pickers resolve it by `warehouse_id` and status. A tyre In Transit on an `In_Transit` transfer is not In\_Stock and cannot be chosen or acted on by tyre actions (REQ-INV-024). |
| TX-10 | Approve a tyre count | The count names one active Warehouse target in `tyre_counts.warehouse_id`; its items list only tyres with `tyres.warehouse_id` = that warehouse and status In\_Stock, Needs\_Retread or Worn\_Out, excluding any tyre In Transit on an `In_Transit` Stock Transfer (I2); approval acts only on that warehouse's tyres. For each Missing row, for a tyre of that warehouse only, write `tyre_events` (Missing, then Lost) and set status Lost; set Approved; write `audit_logs`. A tyre of another warehouse or In Transit is never changed. |
| TX-11 | Baseline save | Write `vehicle_part_items`, set the chosen tyres Mounted, write `part_placements` (`is_baseline = true`), `part_placement_logs` (Baseline), `tyre_events` (document\_ref BASELINE) and `audit_logs`; no SPK. |
| TX-12 | Change request decision | Approve: apply `revision` to the SPK content, increment `amendment_no`, restore `status_before_amendment`, write the previous content to `audit_logs`. Reject: discard `revision`, restore the status only. |
| TX-13 | Completion request and approval | `completion_requested_at` is set only if every active assignment step is Verified or Skipped, every active gateway is `Done` and every step-node `XOR`/`OR` split is decided (inactive branches are excluded; REQ-ENG-024, §5.43). Approval sets Completed and writes the completion approval for every target. The common effects run for every target: status and stamps, cost totals, and the `spk_documents` snapshot (model, template version, checksum, frozen\_at; DEC-172) whose target header is frozen as `{ kind, code, name }` for a Warehouse, Pool or Workshop target and the vehicle plate and class for a Vehicle target (template version 4, TASK-320; §5.45). The vehicle-only effects run only when `target_type = 'Vehicle'`: vehicle status recalculation, reset of linked `vehicle_part_items` \[A\], release of still-Issued tyres to In\_Stock (event Released; an owned tyre returns to its owning warehouse; a Part Purchase-created tyre with `warehouse_id` NULL makes the completion approval require a chosen active Warehouse target for that tyre — supplied in the completion request / `CompletionReview`, the same chosen-warehouse rule as R53 — and the same transaction sets `warehouse_id` to it and In\_Stock, so it never ends In\_Stock with NULL, R51/R53), part-item life, downtime/OFF effects and the billing effect of TX-19 (invoices are Vehicle-only in R1, ruling R36). A Warehouse, Pool or Workshop SPK changes no vehicle status, part item or tyre and generates no invoice. A failure rolls the whole completion back. DEC-192: before commit also close the SPK's group-discussion thread with `closure_reason = 'SPK_Completed'` and request its media purge (`TX-31`, `closeDiscussion(trx, spkId, 'SPK_Completed')`); a report-origin SPK keeps both thread links and uses `SPK_Completed`; a failure of the closure rolls the whole completion back. |
| TX-14 | Cancel | Reverse posted goods issues (TX-05 without verification \[A\]) for the SPK's target, release Issued tyres (Vehicle targets only; a non-vehicle SPK has none) to In\_Stock in their owning warehouse, or — for a Part Purchase-created tyre with `warehouse_id` NULL — to the active Warehouse target chosen in the cancel request, which is required for each such tyre (R51/R53, the same chosen-warehouse rule as an unowned demount; `WAREHOUSE_REQUIRED` when none, `WAREHOUSE_INVALID`/`WAREHOUSE_INACTIVE` for a bad choice, nothing written); the same action sets In\_Stock (event Released) and `warehouse_id`, never In\_Stock with NULL, set Cancelled with reason, remove the card from the open schedule lists, write `audit_logs`. For a `Stock_Transfer` of the SPK (SM-XT X7–X9, DEC-187): a transfer still `Draft` or `Sent` becomes `Cancelled` with `stock_transfer.cancel` and no stock card (its `assignment_id` stays non-null: the assignment row still exists; only removal from a Draft SPK sets it NULL with `reason = step_removed`, see §9.13.1); a transfer `In_Transit` refuses the whole cancel with `TRANSFER_IN_TRANSIT` (409) and nothing is written; a `Received` transfer becomes `Closed` with `stock_transfer.close` (reason SPK cancelled) without reversing the receipt, so the goods stay in the destination warehouse. DEC-192: in the same cancellation transaction run the group-discussion hook — an SPK that is not linked to a report closes its thread with `closure_reason = 'SPK_Cancelled'` and requests the media purge (`TX-31`); a report-linked SPK cancelled other than through the report rejection of TX-24 returns its report to New under REQ-BRK-007 and unlinks the thread while keeping it Open with its messages and media (`TX-30`, `discussionOnSpkCancelled` → `unlinkDiscussionFromSpk`, no purge). |
| TX-15 | Document first entry and renewal | First entry inserts `vehicle_documents` and `audit_logs` with no SPK and no `document_renewals` row. Correct entry writes `document_corrections`, refused once a `document_renewals` row exists. On a Vehicle-target SPK, a verified Document step (vehicle-document renewal) writes `document_renewals` (with `spk_id`), updates `vehicle_documents`, recalculates status and vehicle status, and adds the cost to `spks.document_cost`. On a Warehouse, Pool or Workshop SPK, a verified Document step is the target-evidence upload (ruling R34): it verifies the step's `spk_attachments` rows (`requirement_key` set, `attachment_type` 'Document_Scan') and writes no `document_renewals`, `vehicle_documents`, `document_types`, `spks.document_cost` or vehicle status and no SM-DOC transition. For a Vehicle-target Document step, a required type with no row counts as Missing and blocks trips. |
| TX-16 | Daily job (NFR-12) | Document statuses and one Document SPK per Warning document; PM, part item and tyre alerts (one pending per subject); schedule Missed marks, the roll-forward of each Missed card to the next day with `spk_schedule.is_rolled_over` and a Moved row in `spk_schedule_log` (REQ-SCH-003), late alerts (REQ-SCH-007) and Today alerts; `spks.off_days` +1 once per WIB day for each Vehicle-target SPK whose vehicle is OFF, guarded by `off_last_counted_date` (DEC-92); a Warehouse, Pool or Workshop SPK stays 0; vehicle status recalculation. Each part is idempotent (NFR-12). Removes idempotency keys older than 30 days (TX-22). |
| TX-17 | Shared map data | The Vehicles tab and the Part Replacement step both read `part_positions` of the vehicle's layout and the Active `part_placements`; there is no second copy of a layout. |
| TX-18 | Soft delete | Unique indexes on soft-deleted tables ignore rows where `deleted_at` is set. The one exception is a unique column that foreign keys refer to (`parts_catalog.sku`): its value is never reused (DEC-176). |
| TX-19 | Bill a completed SPK | Inside TX-13 for a Vehicle-target SPK only (R1: a Warehouse, Pool or Workshop SPK generates no invoice, ruling R36; non-vehicle billing is an open deferred decision, see the SPK targets note): find the Draft invoice of the vehicle for the completion date or create it (customer from vehicles.customer\_id); insert an invoice\_wos row and one invoice\_lines row per part, tyre and service line of the SPK (parts and tyres at cost × (1 + invoice\_part\_markup\_pct), services at their price), never merged; recompute subtotal, tax and total. No customer: insert the invoice\_wos row with invoice\_id NULL (Not billable) and no lines until a customer is set. Write audit\_logs. |
| TX-20 | Planner approval switch | Set app\_settings.planner\_approval\_until (or null to switch off), write audit\_logs with the reason, notify Supervisors and GMs. Every approval by a Planner checks the switch and BR-03 at decision time. |
| TX-21 | Part Purchase step submit | Write `spk_purchases` and its lines with the calculated total, create a `tyres` row for each Tyre line with status Issued, `issued_spk_id` = the SPK and `warehouse_id` NULL (it has never entered stock; the Part Purchase is warehouse-independent, R51), attach the receipt photos, add the total to `spks.parts_cost`; never touch `parts_catalog`, `goods_issues` or `stock_cards` (DEC-60, DEC-186). |
| TX-22 | Idempotent request (NFR-01) | Inside the transaction of the action: insert the `idempotency_keys` row first. A concurrent request with the same key waits for the first to finish. A row that already exists returns its stored response and the action does not run; the same key with another request hash is refused. The response is stored before the commit. A rollback removes the row with the action, so a retry runs again. Rows older than 30 days [A] are removed by the daily job (DEC-108). |
| TX-23 | Send a Report Breakdown | Take the number from `report_number_seq`; insert `breakdown_reports` and its photos; for an Urgent report of kind Breakdown also insert the Draft SPK (number from `spk_number_seq`, source `Breakdown_Report`, priority Urgent, `finding_note`, `target_type` 'Vehicle', `vehicle_id` the report's vehicle, `target_id` NULL) and its one Mobilisasi `spk_assignments` row with the captured location, and set the report Converted; write `audit_logs` and the notifications. An inspection Fail inserts `dvir_logs` and its report in the same transaction. DEC-192: every report send also inserts its one group-discussion thread (`TX-27`) with `breakdown_report_id = report id` and no SPK link; for the Urgent Breakdown report that also creates the Draft SPK here, the single thread is created once with BOTH `breakdown_report_id` and `spk_id` already set (no second thread, no copy; `TX-28` is not needed for this path). |
| TX-24 | Reject a Report Breakdown | Lock the report; refuse when its SPK has left Draft; with a linked Draft, Cancel it (T6) with the same reason; set the report Rejected with `rejected_by`, `rejected_at`, `rejected_reason`; write `audit_logs`; notify the reporter. Cancelling an SPK in any other way (T6, TX-14) sets its report back to New. DEC-192: in the same rejection transaction close the report's group-discussion thread with `closure_reason = 'Report_Rejected'` and request its media purge (`TX-31`, `closeDiscussionForReport(trx, reportId, 'Report_Rejected')`), whether or not a Draft SPK link is present (a linked Draft SPK is cancelled here and its `spk_id` stays on the Closed thread for history); the return-to-New path of TX-14 unlinks the thread without closing it (`TX-30`). |
| TX-25 | Stock lots | Every change of a `(warehouse_id, sku)` `warehouse_parts.stock_qty` changes `stock_lots.qty_remaining` of that warehouse and SKU by the same amount in the same transaction, so the remaining quantities of a warehouse's lots always add up to its `warehouse_parts.stock_qty` (REQ-PTR-001): a Goods Receipt or opening balance line creates a lot in its warehouse, a GR correction changes its own lot of that warehouse and takes what that lot no longer holds from the oldest other lots of that warehouse (DEC-177), an issue takes lots of its source warehouse oldest first or as chosen, a reversal returns to the same lots, at most up to their corrected received quantity, and the rest to the lots that covered that correction (DEC-177), a stock opname shortage takes the oldest lots of the sheet's warehouse and a surplus creates a lot there. A Stock Transfer dispatch reduces the source lot(s) taken (named `lot_id` or oldest first; `stock_transfer_item_lots`) and its receipt creates one destination lot per source lot taken, at the carried `source_cost` with the source lot's vendor and `received_at` (`source = 'Transfer'`, `stock_transfer_item_id`); the dispatched quantity is in no lot between dispatch and receipt. A lot never goes below zero and a lot of another warehouse is never used; the moving average is computed as before (TX-06) per warehouse. |
| TX-26 | Part history at completion and verification | Inside TX-13, for a Vehicle-target SPK only, for each part item the SPK resets: close the open `part_installations` row (removed date, odometer, km and days used, end reason, early-failure event) and insert the new one with brand, vendor and cost from the lots of its issue lines or its Part Purchase line. On verification of a Mechanic Action step of a Vehicle-target SPK, write one `part_repairs` row per service line with a part item or a tyre (a non-vehicle target has no `vehicle_part_item_id` or `tyre_id`). |

**Workflow graph: constraints, locking and audit (DEC-183, DEC-184; semantics in `specs/design.md` §5.43/§5.44).**

- **Defaults and domains.** `spk_assignments.next_unlock` is `next_unlock_t NOT NULL DEFAULT 'On_Submit'`; `join_mode` and `split_mode` are `junction_mode_t NOT NULL DEFAULT 'AND'`; `spk_gateways.status` is `gateway_status_t NOT NULL DEFAULT 'Locked'`; `spk_workflow_edges.is_default` defaults to `false`, and `branch_key`, `condition`, `active` and `condition_result` default to NULL; `spk_junction_decisions.superseded_at` defaults to NULL (NULL = live row); `assignment_modules.condition_fields` is `JSONB NOT NULL DEFAULT '[]'`. A gateway is a control node only: it has no executor, assignee, `next_unlock`, work time or step status. A sink step keeps `next_unlock = 'On_Submit'` and ignores it (being a sink is not itself a save violation; §5.43).
- **Validation at save (service layer; the DB checks and unique indexes above are the second line of defence).** These checks run at plan save, Send revision and Submit for approval; the gateway editor's `Save gateway` validates only the gateway's node-local fields and may hold an unconnected draft gateway that is never persisted and never evaluated (controller ruling R21). `validateDag` and `validateCondition` (§5.43) run in the same save/revision transaction as the plan write and refuse: a cycle (`CYCLE`), self-edge or duplicate edge (`SELF_EDGE`, `DUPLICATE_EDGE`), unknown or mismatched endpoint or a node of another SPK (`UNKNOWN_NODE`, `KIND_MISMATCH`), wrong gateway arity (`GATEWAY_ARITY`), a mode where it does not apply (`INVALID_MODE`), a missing or duplicate `branch_key` on a split branch (`BRANCH_KEY_MISSING`, `DUPLICATE_BRANCH_KEY`), a condition or `is_default` on an edge that is not a branch of an `XOR`/`OR` split (`CONDITION_NOT_ALLOWED`, `DEFAULT_NOT_ALLOWED`), more than one default on a split (`MULTIPLE_DEFAULTS`), an invalid, wrongly typed or unregistered condition (`CONDITION_INVALID`), an `AND` join that can receive a potentially inactive incoming edge (`AND_JOIN_CONDITIONAL_INPUT`) and a plan with no start step (`NO_START`, `EMPTY_GRAPH`). An `AND` split has no condition and no default on any branch (`condition IS NULL`, `is_default = false`), no decider and no default branch: the save clears `split_decider_role` and `split_default_branch_key` when a node is not an `XOR`/`OR` split (the table CHECKs also refuse them on `join_mode`/`split_mode = 'AND'` and on `And_Split`/join gateways). On an `XOR`/`OR` split the composer writes `split_decider_role` (default `'Planner'`, shown as `Planner or System Admin`; System Admin always passes the role rule, RL-3) and, when one branch is marked, `split_default_branch_key` = the `branch_key` of the one outgoing edge with `is_default = true`; otherwise it is NULL. `validateDag` is the only cycle check: a cycle cannot be expressed as a row CHECK, so it is enforced in every save path and tested (AC-ENG-011).
- **Polymorphic references and deletes.** `(from_kind, from_id)`, `(to_kind, to_id)`, `(owner_kind, owner_id)` and the event node references are polymorphic: `Step` names `spk_assignments.id` and `Gateway` names `spk_gateways.id`, and every referenced node must belong to the same `spk_id` as the row. No foreign key is declared on those polymorphic columns; the service (`-- guard`) and `validateDag` enforce them. Edges, gateways and split configuration are written only by the plan save and an approved plan revision (`REQ-CR-003`, `REQ-CR-008`); a node removed by an approved revision removes its connected edges in the same transaction, and only while the plan is editable and the affected steps are not yet submitted. Gateways and edges of a frozen plan never change otherwise. A node or edge may be removed by an approved revision only while it has no recorded decision; a decided `spk_junction_decisions` row is final and is never updated or deleted, and `spk_workflow_events` rows are never updated or deleted. An undecided split's open `spk_junction_decisions` row is never deleted: an approved revision that changes or removes that undecided split marks the open row `Superseded` (`superseded_at` set) and keeps it as history, and a new live row is recorded by the fresh evaluation when the revised node is still an `XOR`/`OR` split (controller ruling R12; below).
- **Split evaluation, decisions and concurrency.** A split is evaluated once per configuration, in the transaction of the action that reaches it, under the fixed lock order of §5.43: `spks` row, `spk_assignments` in `id` order, files, `spk_gateways` in `id` order, `spk_workflow_edges` in `id` order, `spk_junction_decisions` in `id` order, then module rows. The partial unique index `uq_spk_junction_decisions_owner` on `(spk_id, owner_kind, owner_id) WHERE superseded_at IS NULL` guarantees one live row per evaluated split owner (open or decided), so there is at most one open decision per split node; a `Superseded` row is history only and frees the split for the fresh evaluation under the revised configuration. An open (held) row has `decision_source`, `decided_by`, `decided_at` and `active_branch_keys` NULL and its snapshot set; the first accepted `decideSplit` closes it once (sets `decided_by`, `decided_at`, `decision_source` `Manual` or `Default` and `active_branch_keys`). An `Auto` row is inserted decided (`decision_source = 'Auto'`, `decided_at` = evaluation time, `decided_by` NULL, `active_branch_keys` set); a manual/default decision has `decided_by` = the decider. The `decider_role` and `default_branch_key` of the row are copies of the owning node's plan-time `split_decider_role`/`split_default_branch_key` at evaluation. The SPK row lock serializes concurrent triggers and deciders: the loser re-reads the decision and either does nothing (already evaluated) or gets 409 "This split is already decided."; a replay with the same Idempotency-Key returns the stored result (TX-22). The snapshot, `decider_role`, `default_branch_key` and `active_branch_keys` of a live row are written once; later source-value changes do not re-open the split (R-70). A decided row is never re-evaluated; the only re-evaluation of an undecided split is the approved-revision transition of controller ruling R12 (next bullet), which supersedes the open row and records a new live row on a fresh snapshot.
- **Plan-time configuration vs runtime records.** `split_decider_role` and `split_default_branch_key` on `spk_assignments`/`spk_gateways` are plan configuration written by the composer (save, Submit for approval, revision) while the split is undecided and the plan editable. The composer never writes `spk_junction_decisions`, `spk_workflow_events`, a gateway `status`, or an edge `active`/`condition_result`; those are engine-owned runtime fields (§5.43, §5.44). The revision-approval path is the one plan write that also runs the engine: in the same transaction, under the SPK row lock, after the revised plan columns and branch attributes are written it performs the controller-ruling-R12 transition on a changed undecided split (supersede the open row, clear the held state and old edge results, fresh evaluation on a new snapshot, new live row and events).
- **Approved revision of an undecided split (controller ruling R12).** A decided split is final: its `spk_junction_decisions` row has `decision_source` `Auto`, `Manual` or `Default`, `superseded_at` NULL, and no approved revision may change it; a revision that would change it is refused (`REQ-CR-008`). A revision approval and a `decideSplit` serialize on the `spks` row lock: if the decider commits first the open row is closed and the revision that would change that split is refused with nothing written; if the revision commits first the old open row is superseded and the decider can act only on the new live state (a new open row when the fresh outcome holds the split; an `Auto` row is already decided). An approved revision that changes an undecided split — its Split mode or gateway kind, outgoing branches/edges, a branch `branch_key`/`condition`/`is_default`, `split_decider_role` or `split_default_branch_key` — invalidates the open evaluation and causes a fresh one. In the revision-approval transaction under the SPK row lock, after the revised plan columns and branch attributes are written: (1) the existing open row (`superseded_at` NULL, `decision_source` NULL) is marked `Superseded` with `superseded_at = now`; it stays undecided (`decision_source`, `decided_by`, `decided_at`, `active_branch_keys` NULL), can never be decided or activated, and its `condition_snapshot` is retained only as the record of the superseded evaluation; no row is deleted. (2) The split's outgoing edge results from the superseded evaluation are cleared (`condition_result = NULL`, `active = NULL`); a gateway owner's `Needs_Decision` status is cleared and recomputed by the same advance (a fresh `XOR`/`OR` evaluation sets `Done` or `Needs_Decision`; a gateway no longer an `XOR`/`OR` split follows its new kind's normal readiness). (3) A `split_superseded` `spk_workflow_events` row and its `audit_logs` record are written, naming the old decision id and the revision; existing events are retained. (4) Because an open row means the node was already ready, the split is evaluated once, immediately, on a fresh snapshot of the revised conditions from the read-only providers, and a new live `spk_junction_decisions` row is inserted: `Active` → an `Auto` decided row with chosen edges `Active` and the rest `Inactive` (gateway `Done`); `Needs_Decision`/`Ambiguous` → a new open row with the fresh snapshot and edges `NULL` (gateway `Needs_Decision`); the fresh row copies the revised `split_decider_role`/`split_default_branch_key`. If the revised node is not ready, the fresh evaluation happens once when it next becomes ready; if the revision removes the node or it is no longer an `XOR`/`OR` split, no new decision row is created (the normal advance handles the node). The supersede, the revised plan, the cleared old results, the new row, the edge selections and the events commit atomically in the revision transaction. A decision request for a superseded row is refused because it is not the live open row. The fresh evaluation reads the revised configuration written in that transaction and commits atomically with it; no caller can observe a superseded row without its replacement, so there is no separate post-commit evaluation window.
- **Timeline, document and decision form (controller rulings R22, R30, R31).** The `SPKDetail`/`SPKDetailVerify` timeline reads `spk_workflow_events` and `spk_junction_decisions` and shows each gateway/split event with actor (decider or `System`), time (WIB), source `Auto`/`Manual`/`Default` and branch outcome (active, not-taken); an inactive branch is never shown as required work and no extra PII is read. The frozen `spk_documents.snapshot` (template version 3 for a new completion in TASK-318, then template version 4 from TASK-320, DEC-193) carries the step Titles, the Workflow decisions section (node/gateway title, junction kind AND/XOR/OR split/join, status, active branches, not-taken branches, decider, decided at WIB, source) and the target header (§5.45); `template_version` 1, 2 and 3 stay readable. A reached split gateway is `Done` or `Needs_Decision` in the same transaction it is reached and is never stored as `Pending`; `Pending` is stored only for a join gateway waiting for an active incoming branch. The held-split `Decide…` form calls `decideSplit`, which receives the split's mode, valid branch keys and default branch key and enforces membership, distinctness and arity; Confirm on an already decided or superseded split is refused with 409 (“already decided or superseded — reload”) and changes nothing. No table or column is added for these.
- **Audit and events.** Every evaluation, decision, `split_superseded`, join-readiness change and node/gateway event inserts one `spk_workflow_events` row and one `audit_logs` record in the same transaction (entity types `spk_workflow_edge`, `spk_gateway`, `spk_junction_decision`, `spk_assignment`; actor `System` for automatic events and the decider for manual ones). `spk_workflow_events` is append-only (`-- AO`, BR-10): a trigger refuses every UPDATE and DELETE. `detail` and `condition_snapshot` hold log/snapshot data only, never executable code.

**Workflow-graph implementation clarifications (TASK-318, DEC-198).** The workflow graph schema is delivered by migration `0026_workflow_graph.sql` (no enum creation; `0025_redesign_enums.sql` stays untouched): tables and columns are added, the linear edges of existing plans are backfilled, and the final freeze triggers are installed after that backfill. `spk_workflow_events.detail` freezes at write time the source, mode, per-branch condition outcomes and active/not-taken branch keys an event describes. A database trigger enforces decision finality: an open row may close once or be superseded once, and its snapshot, decider role/default, decided fields and active branch keys never change afterwards; deleting a decided row is refused. DEC-205 (forward migration, 0027 at review time): the freeze triggers resolve the status of both OLD and NEW `spk_id` on UPDATE (a Draft/Rejected row cannot be moved into a frozen SPK), and the decision-finality trigger also refuses changing `id` or `created_at` in the allowed close or supersede update. `gateways` and `edges` are sent together (both present, arrays may be empty) or both absent for the legacy ordered input. Future task scopes and design notes that still say `0026_multi_warehouse_stock.sql` or `0027_stock_transfer_module.sql` are indicative only: TASK-318 claims `0026`, so those tasks re-check `next-numbers.mjs` and their migration files are renumbered when written.

**SPK targets: data-model notes, vehicle-id audit and migration `0025_spk_targets.sql` (DEC-185, ADR-0005, REQ-SPK-024 to REQ-SPK-029, REQ-REG-009; Plan B Task 3 — documentation only, no SQL file or code is written by Plan B).**

- **Objects.** `target_kind_t` has exactly `Vehicle`, `Warehouse`, `Pool`, `Workshop` (no `Other`). `spk_targets` (9.6) holds the Warehouse, Pool and Workshop targets; `vehicles` stays the Vehicle master and no vehicle is copied into `spk_targets`. `spks.target_type` (default `'Vehicle'`), `spks.target_id` and nullable `spks.vehicle_id` give each SPK exactly one target. `goods_issues` carries the same three target columns; `assignment_modules.allowed_target_types` declares a module's kinds; `spk_attachments.requirement_key` and `spk_attachments.note` carry the target-evidence upload of a non-vehicle DocStep. Function `target_kinds_valid(target_kind_t[])` (9.1) guards `allowed_target_types`.

- **Target master invariants (`spk_targets`).** `kind` is one of `Warehouse`, `Pool`, `Workshop` and never `Vehicle`. `code` and `name` are required and non-blank; `code` is unique in `spk_targets` (a duplicate is refused 409 `TARGET_CODE_TAKEN`). `address` is optional for Warehouse and Pool; a Workshop requires a non-blank `address` and both `lat` and `lng`. `lat` and `lng` are both set or both NULL and in range (`lat` −90..90, `lng` −180..180). `pic_user_id` is optional and names a user (an active user at save, service guard). New targets start Active (`is_active = true`). Rows are never physically deleted (`BR-10`); deactivation sets `is_active = false`. Only an active target is selectable for a new SPK (service `TARGET_INACTIVE`); every existing SPK keeps resolving and labelling a deactivated target, and a request that keeps the stored target reference unchanged is not refused by the active check. Deactivation is allowed with open SPKs: it lists the open SPKs (`spks` with that `(target_type, target_id)` and a status other than Completed or Cancelled) by number in the confirmation and in the audit record, changes no SPK row and writes one `audit_logs` record; activation sets `is_active = true` again and is audited too. The database constraints are `ck_spk_targets_kind` (`kind IN ('Warehouse','Pool','Workshop')`), `ck_spk_targets_code_name` (code and name non-blank), `ck_spk_targets_workshop_required`, `ck_spk_targets_geo` and `ck_spk_targets_vendor`; `uq_spk_targets_code` and `uq_spk_targets_kind_id` are the unique constraints (names as in the migration below).

- **External Workshop (ruling M-2).** A Workshop target is **external** exactly when it is linked to a vendor row: `kind = 'Workshop' AND vendor_id IS NOT NULL` (`vendor_id` references `vendors(id)`). A Workshop target with `vendor_id IS NULL` is an **internal** Workshop. There is no separate external flag and no second rule. `ck_spk_targets_vendor` refuses any `vendor_id` on a Warehouse or Pool row; the service refuses `vendor_id` for any kind other than Workshop and refuses a non-existent vendor (FK). A vendor link is never required: a Workshop saved without `vendor_id` is a valid internal Workshop; editing an external Workshop to internal sets `vendor_id` NULL. Testable rule: a Workshop created with a linked vendor reads as external, one without reads as internal, a Warehouse or Pool with a vendor is refused by both the service and the CHECK.

- **Target master permissions (`role_permissions` rows; no new table).** The two codes come from PRD §2.2/§2.4 and are the only new pair (DEC-185). Every role gets one `role_permissions` row per code (allow true/false as below); TASK-320 writes these rows from the 2.2 matrix (seed/capability matrix, not part of migration 0025). Server guards read the effective capability set / `allowedActions`, never a role name (DEC-93).

  | Role (`role_t`) | `targets.read` | `targets.manage` |
  | --- | --- | --- |
  | Planner | allow | allow |
  | Mechanic | allow | deny |
  | Warehouse_Manager | allow | deny |
  | Supervisor | allow | deny |
  | GM | allow | deny |
  | System_Admin | allow | allow |
  | Access_Manager | deny | deny |
  | Driver | deny | deny |
  | Field_Coordinator | allow | deny |
  | Accounting | deny | deny |

  `targets.manage` covers create, edit, deactivate and activate of `spk_targets` only; it never edits `vehicles` (`vehicle.manage` stays). `targets.read` reads the master and supplies the target picker; a target label inside an SPK travels with `spk.view`. Audit: `audit_logs` (9.2) is the existing generic table — each create, edit, deactivate or activate writes one row with `entity = 'spk_targets'`, `entity_id = spk_targets.id`, `action` `Create`, `Update`, `Deactivate` or `Activate`, `before`/`after` JSONB of the saved fields (for a deactivation also the open SPK list), and the acting `user_id`/`user_role`. No new audit table and no new permission code is added.

- **Target invariants (`spks`).** `target_type target_kind_t NOT NULL DEFAULT 'Vehicle'`, `target_id BIGINT NULL`, `vehicle_id BIGINT NULL REFERENCES vehicles(id)`. `ck_spks_target` accepts exactly: `(target_type = 'Vehicle' AND vehicle_id IS NOT NULL AND target_id IS NULL) OR (target_type IN ('Warehouse','Pool','Workshop') AND target_id IS NOT NULL AND vehicle_id IS NULL)`. `fk_spks_target (target_type, target_id) → spk_targets (kind, id)` (with `uq_spk_targets_kind_id UNIQUE (kind, id)`) is the target FK and the kind guard: a non-vehicle `target_id` must name a `spk_targets` row whose `kind` equals `target_type`; a Vehicle row has `target_id` NULL and the MATCH SIMPLE FK is not checked. Two targets, neither, a Vehicle with a `target_id`, a non-vehicle with a `vehicle_id` and a kind mismatch are refused by the database and by the service (`TARGET_COMBINATION_INVALID`, `TARGET_KIND_MISMATCH`, `TARGET_INACTIVE`; §5.45). `ck_spks_requires_downtime` (`target_type = 'Vehicle' OR requires_downtime = false`) keeps the workshop flag Vehicle-only (ruling R35); `off_days` stays 0 and `vehicle_document_id` stays NULL for a non-vehicle target (service guard). Existing SPKs take `target_type = 'Vehicle'` and keep `vehicle_id`; `target_id` is NULL. The target columns are frozen with the SPK content at approval (TX-02): after approval they do not change; `CreateSPKRevision` refuses a target change (`REQ-CR-003`, cancel and recreate); a Draft or a Rejected SPK may change its target only under the existing edit rules and must then name exactly one active target of the new kind, with module eligibility re-checked (`allowed_target_types`). `ix_spks_target (target_type, target_id)` serves the target filter, target resolution and `openSpksForTarget`.

- **`goods_issues` and `stock_cards` (BR-02, REQ-SPK-026, AC-SPK-025).** `goods_issues` carries `target_type target_kind_t NOT NULL DEFAULT 'Vehicle'`, `target_id BIGINT NULL` and nullable `vehicle_id BIGINT REFERENCES vehicles(id)`, with `ck_goods_issues_target` (the same combination as `spks`) and `fk_goods_issues_target (target_type, target_id) → spk_targets (kind, id)`. Trigger `trg_goods_issues_target_guard` (BEFORE INSERT OR UPDATE OF `spk_id`, `target_type`, `target_id`, `vehicle_id`, function `goods_issues_target_guard()`) requires the row's `target_type`, `target_id` and `vehicle_id` to equal the `spks` row's (`IS NOT DISTINCT FROM`); otherwise the write is refused (SQLSTATE 23514, "goods issue target must equal the SPK target (BR-02)"). A Vehicle SPK's goods issue keeps `vehicle_id` equal to its vehicle; a Warehouse, Pool or Workshop SPK's goods issue has `target_type` equal to the SPK's kind, its `target_id` and `vehicle_id` NULL, and the guard never checks a vehicle for it. The reversal row (GIR) carries the same target as the original issue and its SPK. `stock_cards.vehicle_id` is already nullable and no column change is needed: it is set only on a GI or GIR of a Vehicle-target SPK and is NULL on every stock card of a Warehouse, Pool or Workshop SPK and on GR, GRC, SA and OB. The stock card's consumer target is read through `stock_cards.spk_id` → `spks.target_type`/`target_id`, so its display (REQ-INV-007) shows the target type, code and name for a non-vehicle target and never a vehicle; a non-vehicle stock card, low-stock alert or inventory document names no vehicle (service guard; `stock_cards` is append-only).

- **`spk_parts`, `spk_services` and other SPK content (REQ-SPK-026, REQ-SPK-027).** `spk_parts`, `spk_purchases`/`spk_purchase_lines` and `spk_services` identify the subject of the SPK work only through `spk_id`; no vehicle column is added to them and none is set for a non-vehicle target. Their vehicle-only links stay for Vehicle targets: `spk_parts.tyre_size`/`tyre_id`, `spk_purchase_lines.kind = 'Tyre'`/`tyre_id`, `spk_services.vehicle_part_item_id`/`tyre_id`, `tyres.issued_spk_id`; the service guard refuses a tyre line, a tyre purchase, a tyre service or a `vehicle_part_item_id` on a Warehouse, Pool or Workshop SPK (those SPKs carry parts only). Vehicle-only completion effects (vehicle status SM-VEH, part-item reset and life, tyre release, OFF/downtime days, per-vehicle cost and invoice generation) run only when `target_type = 'Vehicle'` (TX-13, TX-26). `document_renewals`, `vehicle_documents`, `document_types` and `spks.document_cost` belong to a Vehicle-target Document step only; a non-vehicle DocStep writes only `spk_attachments` rows and a verification (TX-15, ruling R34). `placement_map_snapshots`, `tyre_inspections`, `part_placements`, `part_placement_logs`, `tyre_events`, `vehicle_part_items`, `part_installations`, `early_failure_events` stay Vehicle-only (their modules are Vehicle-only or their subject is a vehicle part item or tyre).

- **Target-evidence DocStep fields (ruling R34; REQ-SPK-026, AC-SPK-030).** On a Document step of a Warehouse, Pool or Workshop SPK, `spk_assignments.step_config` holds `{ "required_documents": [ { "key": "delivery_note", "name": "Delivery note", "instructions": "Upload the signed delivery note." }, ... ] }`: `required_documents` is a non-empty array of one or more items (one item is the single required-item case), each item has `key`, `name` and `instructions` as non-empty strings, `key` is unique within the step and at most 60 characters. `ck_spk_assignments_required_documents CHECK (NOT (step_config ? 'required_documents') OR module = 'Document')` keeps that key on a Document step only; `ck_spk_preset_steps_required_documents` is the same CHECK on `spk_preset_steps`. A preset saved from a Warehouse, Pool or Workshop plan stores the same evidence shape in `spk_preset_steps.step_config`; a Vehicle-target DocStep keeps its vehicle-document renewal step config (no `required_documents`) and writes `document_renewals` as before. `spk_attachments` gains `requirement_key VARCHAR(60) NULL` and `note TEXT NULL`: each uploaded evidence file is an ordinary attachment row of that step and SPK with `attachment_type = 'Document_Scan'` (an existing enum label, not a new type), `requirement_key` equal to the `key` of the required item it satisfies (CHECK `ck_spk_attachments_requirement`), its file columns and `uploaded_by`, and the executor's optional `note` (CHECK `ck_spk_attachments_note`: a `note` only when `requirement_key` is set; NULL for every other attachment). Partial unique index `uq_spk_attachment_requirement` on `(assignment_id, requirement_key) WHERE requirement_key IS NOT NULL` allows one uploaded file per required item. Service guard: a non-NULL `requirement_key` is written only on a Document step of a Warehouse, Pool or Workshop SPK and must match one `required_documents[].key` of that step; before Submit every required `key` of the step has its attachment row (refused at the missing item otherwise), except a skipped Optional step under REQ-ENG-009. No new document master or table exists for non-vehicle targets: no `vehicle_documents`/`document_types` row, no `document_renewals`, no `spks.vehicle_document_id`, no `spks.document_cost`, no SM-DOC transition and no vehicle Blocked status. A Document step's stored config is target-kind-specific (ruling R46): `required_documents` is the evidence config for a Warehouse, Pool or Workshop target and the vehicle-renewal config (no `required_documents`) is the Vehicle config. Applying a preset that contains a Document step whose stored config does not match the SPK's target kind — evidence config for a Vehicle target, or vehicle-renewal config for a Warehouse, Pool or Workshop target — is refused with `PRESET_TARGET_CONFIG_MISMATCH`, nothing applied and no step created; a matching config applies normally. No new table, column or CHECK is added for this rule.

- **Vehicle-id audit (grep of `vehicle_id` in this file and `docs/prd/areas/*.md`; DEC-185, Plan B Task 3 Step 1).** Classification: Vehicle-only = vehicle technical data or a vehicle-only module, stays as it is; target-neutral = the SPK subject or its rules, must say target / follow the SPK's target; stock subject = the consumer of a stock movement, must be the SPK's target.

  | Location (`vehicle_id` / vehicle-subject column) | Identifies | Classification | Action in Plan B |
  | --- | --- | --- | --- |
  | `drivers.assigned_vehicle_id` | the vehicle assigned to a driver | Vehicle-only | keep |
  | `odometer_logs.vehicle_id` | the vehicle of an odometer reading | Vehicle-only | keep |
  | `vehicle_documents.vehicle_id`, `uq_vehicle_doc` | the vehicle of a document | Vehicle-only | keep |
  | `vehicle_pm_schedule.vehicle_id`, `UNIQUE (vehicle_id, package_id)` | the vehicle of a PM schedule | Vehicle-only | keep |
  | `vehicle_part_items.vehicle_id`, `UNIQUE (vehicle_id, part_item_type_id)` | the vehicle of a part item | Vehicle-only | keep |
  | `part_installations.vehicle_id` | the vehicle a part item is fitted to | Vehicle-only | keep |
  | `early_failure_events.vehicle_id` | the vehicle of an early failure | Vehicle-only | keep |
  | `maintenance_alerts.vehicle_id`, `uq_open_pm_alert` | the vehicle of an alert | Vehicle-only | keep |
  | `dvir_logs.vehicle_id` | the vehicle of a driver inspection | Vehicle-only | keep |
  | `breakdown_reports.vehicle_id` | the vehicle reported broken down (its SPK is a Vehicle-target SPK) | Vehicle-only | keep |
  | `tyre_events.vehicle_id` | the vehicle a tyre event concerns | Vehicle-only | keep |
  | `part_placements.vehicle_id`, `uq_active_slot` | the vehicle a tyre is mounted on | Vehicle-only | keep |
  | `part_placement_logs.vehicle_id` | the vehicle of a Part Replacement action | Vehicle-only | keep |
  | `invoices.vehicle_id`, `uq_one_draft_per_vehicle_day` | the vehicle an invoice is grouped by (DEC-43) | target-neutral (billing) | **not changed — ruling R36:** invoices stay Vehicle-only in R1; open deferred billing/customer-ownership decision (below) |
  | `spks.vehicle_id` | the target of a Vehicle SPK | target-neutral (SPK subject) | **changed:** nullable, Vehicle only; `target_type`/`target_id` added; CHECK, composite FK kind guard, index |
  | `goods_issues.vehicle_id` | the consumer vehicle of a goods issue | stock subject | **changed:** nullable, Vehicle only; `target_type`/`target_id` added; same CHECK, target FK and trigger guard |
  | `stock_cards.vehicle_id` | the consumer vehicle of a GI/GIR stock card | stock subject | **changed (rule only; already nullable):** set only for a GI/GIR of a Vehicle-target SPK; target read through `spk_id` |
  | `docs/prd/areas/4.1-spk.md` REQ-SPK-024, REQ-SPK-026, REQ-SPK-029, AC-SPK-020..022, AC-SPK-025, AC-SPK-029 | the SPK target columns in requirements | target-neutral | consistent with this schema; REQ-SPK-026/AC-SPK-025 amended for ruling R36 (no non-vehicle invoice in R1); REQ-SPK-025 defines the external Workshop |
  | `docs/prd/areas/4.13-inv.md` Target scope (REQ-INV-007, REQ-SPK-026); `docs/prd/areas/4.4-stk.md` REQ-STK-003 | Goods Issue target and stock card consumer | stock subject | consistent with `goods_issues` / `stock_cards` above; no further change |

  Vehicle-subject columns without the name `vehicle_id` in target-neutral places, checked by the same audit: `spk_parts.tyre_size`/`tyre_id` (Vehicle-only lines; parts only otherwise), `spk_purchase_lines.kind = 'Tyre'`/`tyre_id` (Vehicle-only), `spk_services.vehicle_part_item_id`/`tyre_id` (Vehicle-only; NULL otherwise), `spks.vehicle_document_id` (Vehicle-target Document SPK only), `spks.requires_downtime` (`true` only for a Vehicle target, CHECK `ck_spks_requires_downtime`), `spks.off_days` (0 for a non-vehicle target), `spk_presets.requires_downtime` (template attribute applied only to a Vehicle target, ruling R35), `tyres.issued_spk_id` (Vehicle SPKs only), `document_renewals.spk_id` (Vehicle-target Document step only), `placement_map_snapshots` and `tyre_inspections` (Vehicle-only modules Part Replacement and tyres). The SPK link `spk_id` carries the target for every other table (`spk_assignments`, `spk_purchases`, `spk_approvals`, `spk_change_requests`, `spk_workflow_*`, `invoice_wos`, `spk_schedule`, attachments and notifications): no vehicle column is added there.

- **"Vehicle" word audit of the requirements (ruling R37; fix round 1; grep of `vehicle` in `| REQ-… |` / `| AC-… |` rows of `docs/prd/areas/*.md` at `3ff80db`).** Task 3 Step 1's second grep is completed here: every requirement or acceptance-criterion row of every area file whose text contains "vehicle" (case-insensitive) is classified — **128 rows / 410 word occurrences in 24 files**, each listed once below. Legend: **V = Vehicle-only** (vehicle master or vehicle master data, a vehicle-only module, or a vehicle-only field/effect that stays Vehicle-only); **T = target-neutral** (the rule of the SPK subject; for a Vehicle target unchanged; target-aware after Task 2 or wording carried to Task 6 below); **S = stock subject** (the consumer of a stock movement or the stock card's target display). Residuals (T rows that still carry vehicle-only wording, plus adjacent residuals found by a semantic scan) are listed after the table; they are **not** rewritten by Plan B Task 3 (ruling R37) and are carried to Task 6 for targeted wording fixes. **Task 6 update (2026-12-20, ruling R43):** the residuals were rewritten in the area files (Task 6 cleanup note after the residual table); the classification and counts above are the pre-cleanup audit at `3ff80db` and are kept as recorded.

  | Area file | Vehicle-only (V) | Target-neutral (T) | Stock subject (S) |
  | --- | --- | --- | --- |
  | `4.1-spk.md` | REQ-SPK-009, REQ-SPK-012, REQ-SPK-013, REQ-SPK-027, AC-SPK-026 | REQ-SPK-001, REQ-SPK-010, REQ-SPK-011, REQ-SPK-017, REQ-SPK-024, REQ-SPK-025, REQ-SPK-026, REQ-SPK-028, REQ-SPK-029, AC-SPK-020, AC-SPK-021, AC-SPK-022, AC-SPK-025, AC-SPK-028, AC-SPK-029, AC-SPK-030 | — |
  | `4.10-veh.md` | REQ-VEH-001, REQ-VEH-002, REQ-VEH-003, REQ-VEH-004, REQ-VEH-005, REQ-VEH-006, REQ-VEH-007, REQ-VEH-008, REQ-VEH-010, AC-VEH-002, AC-VEH-003 | — | — |
  | `4.11-pm.md` | REQ-PM-001, REQ-PM-003, REQ-PM-004, REQ-PM-009, AC-PM-001 | — | — |
  | `4.11a-brk.md` | REQ-BRK-001, REQ-BRK-004, REQ-BRK-005, REQ-BRK-006, REQ-BRK-008 | — | — |
  | `4.12-bsl.md` | REQ-BSL-001, REQ-BSL-003, REQ-BSL-004, REQ-BSL-005, REQ-BSL-006, AC-BSL-002 | — | — |
  | `4.12a-ptr.md` | REQ-PTR-003, REQ-PTR-004, REQ-PTR-005, REQ-PTR-006 | — | — |
  | `4.13-inv.md` | — | — | REQ-INV-007 |
  | `4.15-apr.md` | REQ-APR-011 | — | — |
  | `4.16-dsh.md` | REQ-DSH-003, REQ-DSH-005, REQ-DSH-006, REQ-DSH-007, REQ-DSH-009 | — | — |
  | `4.17-sch.md` | REQ-SCH-005 | — | — |
  | `4.18-iam.md` | REQ-IAM-010, REQ-IAM-011, AC-IAM-007, AC-IAM-009 | — | — |
  | `4.2-eng.md` | — | REQ-ENG-008, REQ-ENG-013, REQ-ENG-016, REQ-ENG-025, AC-ENG-016, AC-ENG-017, AC-ENG-031 | — |
  | `4.20-mob.md` | REQ-MOB-003, REQ-MOB-005 | — | — |
  | `4.21-rpt.md` | REQ-RPT-001, REQ-RPT-002, REQ-RPT-005 | — | — |
  | `4.22-ai.md` | REQ-AI-003 | — | — |
  | `4.23-bil.md` | REQ-BIL-001, REQ-BIL-002, REQ-BIL-003, REQ-BIL-006, REQ-BIL-007, REQ-BIL-008, REQ-BIL-009, AC-BIL-004 | — | — |
  | `4.3-reg.md` | REQ-REG-007 | REQ-REG-003, REQ-REG-009, AC-REG-007, AC-REG-008, AC-REG-009, AC-REG-010 | — |
  | `4.4-stk.md` | REQ-STK-006 | — | REQ-STK-003 |
  | `4.4a-pur.md` | — | AC-PUR-004 | — |
  | `4.5-mec.md` | REQ-CHK-003, REQ-CHK-005 | — | — |
  | `4.6-plc.md` | REQ-PLC-001, REQ-PLC-006, REQ-PLC-008, REQ-PLC-010, REQ-PLC-011, REQ-PLC-012, REQ-PLC-013, REQ-PLC-015, REQ-PLC-017, REQ-PLC-018, REQ-PLC-019, REQ-PLC-020, AC-PLC-002, AC-PLC-006, AC-PLC-010 | — | — |
  | `4.7-doc.md` | REQ-DOC-001, REQ-DOC-002, REQ-DOC-003, REQ-DOC-005, REQ-DOC-006, REQ-DOC-008, REQ-DOC-011, REQ-DOC-012, REQ-DOC-013, AC-DOC-002, AC-DOC-003, AC-DOC-004 | REQ-DOC-010 | — |
  | `4.8-cr.md` | — | REQ-CR-003, AC-CR-004 | — |
  | `4.9-spkd.md` | — | REQ-SPKD-002 | — |

  **Residual wording in target-neutral rows — as audited at `3ff80db`; carried to Task 6 (ruling R37; not rewritten in Plan B Task 3) and resolved there (ruling R43; see the Task 6 cleanup note below):**

  | Location | Row | Class | Residual and Task 6 action |
  | --- | --- | --- | --- |
  | `docs/prd/areas/4.2-eng.md:29` | REQ-ENG-016 | T | External-workshop handover says "when the vehicle is handed over ... when it is collected"; Mechanic Action is allowed on Warehouse, Pool and Workshop targets too. Reword to the SPK's target (or name the Vehicle-target case). |
  | `docs/prd/areas/4.4a-pur.md:18` | REQ-PUR-009 | T | Any completing SPK "resets the linked part items ... and computes life used and the early failure flag"; part-item reset/life is a vehicle-only completion effect (`REQ-SPK-027`, TX-26). Scope the reset and life calculation to a Vehicle-target SPK. (No literal word "vehicle": semantic residual found by the adjacent scan.) |
  | `docs/prd/areas/4.4a-pur.md:25` | AC-PUR-004 | T | "WHEN an SPK with a submitted Part Purchase line ... completes ... resets the vehicle's ... part item"; scope the acceptance example to a Vehicle-target SPK. |
  | `docs/prd/areas/4.8-cr.md:24` | AC-CR-004 | T | "IF a change request asks to switch the vehicle"; `REQ-CR-003` now refuses a change of the SPK's target (vehicle or Warehouse/Pool/Workshop target type/target row). Say "the SPK's target". |

  **Adjacent residuals from the semantic scan of the target-neutral module areas (no literal "vehicle" in the row) — also carried to Task 6, not rewritten here:** `4.4a-pur.md:14` **REQ-PUR-005** (a Tyre purchase line creates an Issued tyre for any SPK; tyre purchase lines are Vehicle-target only per `REQ-SPK-027` and data-model §9.7 — scope to a Vehicle-target SPK); `4.4-stk.md:12,13,17,25` **REQ-STK-001, REQ-STK-002, REQ-STK-008, AC-STK-004** (mention parts and tyres unconditionally; the area Target scope note at `4.4-stk.md:8` and REQ-STK-006 already limit tyre lines to Vehicle targets — optional wording alignment); `4.3-reg.md:45,46` **Part Purchase / Mechanic Action classification rows** say "no vehicle-only action in the module" (the module is allowed on all four targets, but the existing Tyre purchase line and the `spk_services.vehicle_part_item_id`/`tyre_id` sub-links are Vehicle-only per `REQ-SPK-027` and data-model §9.7 — wording nuance for Task 6). The governing rules are already recorded (`REQ-SPK-027`, `REQ-CR-003`, design §5.45, data-model §9.6–§9.13); the affected area files are not edited by this fix.

  **Task 6 cleanup (2026-12-20, ruling R43; wording only, no semantic change).** The residuals above were rewritten in place: `REQ-ENG-016` now says the SPK's target is handed over to and collected from the external workshop; `REQ-PUR-005` scopes a Tyre purchase line to a Vehicle-target SPK (parts only otherwise); `REQ-PUR-009` and `AC-PUR-004` scope the part-item reset and life calculation to a Vehicle-target SPK; `AC-CR-004` says the SPK's target; `REQ-STK-001`, `REQ-STK-002`, `REQ-STK-008` and `AC-STK-004` scope tyre lines, choices and returns to a Vehicle-target SPK (parts only otherwise); and the `4.3-reg` Part Purchase / Mechanic Action rows now name the Vehicle-only Tyre purchase line and the `spk_services.vehicle_part_item_id`/`tyre_id` sub-links while both modules stay allowed on all four targets. No REQ or AC ID was added, removed or renumbered by that cleanup; the counts above remain the `3ff80db` baseline. Task 6 also aligned the UI component rows and the `Activate` (reactivate) label in `docs/prd/ui.md`, `docs/prd/ui-action-map.md`, `specs/design.md` and `4.1-spk.md` (ruling R43; see the Task 6 report). Fix round 1 (ruling R45) corrected the first Task 6 edit of the ApprovalReview/CompletionReview Evidence-card row: uploaded step invoice images (`REQ-APR-009`, `REQ-STK-009`, `REQ-MEC-003`) are evidence on every target and were restored as unconditional; only the placement snapshot and vehicle-only facts are Vehicle-only. The R36/R41 billing-invoice rule is unchanged.

  **Non-row prose/table lines (40 lines / 128 word occurrences in 16 files) — also classified; descriptive text repeats the rules above:** V (16): `4.10-veh.md:1`, `4.12-bsl.md:6`, `4.12a-ptr.md:5`, `4.14-tyr.md:8`, `4.19-ntf.md:37`, `4.23-bil.md:6`, `4.3-reg.md:48`, `4.3-reg.md:49`, `4.3-reg.md:50`, `4.3-reg.md:51`, `4.5a-mbl.md:6`, `4.6-plc.md:8`, `4.7-doc.md:1`, `4.7-doc.md:6`, `4.7-doc.md:43`, `4.9-spkd.md:23` (the last is the original Vehicle-target document layout, superseded for non-vehicle targets by the Target header paragraph at `4.9-spkd.md:25`). T (22): `4.1-spk.md:10`, `4.15-apr.md:5`, `4.3-reg.md:8`, `4.3-reg.md:28`, `4.3-reg.md:30`, `4.3-reg.md:32`, `4.3-reg.md:34`, `4.3-reg.md:35`, `4.3-reg.md:38`, `4.3-reg.md:40`, `4.3-reg.md:44`, `4.3-reg.md:45`, `4.3-reg.md:46`, `4.3-reg.md:47`, `4.3-reg.md:55`, `4.5-mec.md:8`, `4.7-doc.md:8`, `4.7-doc.md:35`, `4.7-doc.md:37`, `4.7-doc.md:41`, `4.7-doc.md:42`, `4.9-spkd.md:25`. S (2): `4.13-inv.md:8`, `4.4-stk.md:8`.

  **Planned module rows.** `Driver_Call`, `Stock_Opname` and `Stock_Transfer` are not rows of `assignment_modules` at Plan B; migration 0025 does not backfill them. Their `allowed_target_types` (`{Vehicle}`, `{Warehouse}`, `{Warehouse}`) is written by their own plan's module migration (4.3 REG classification table; the three planned rows are recorded there, and the writing stays with those plans — Task 6 confirms no Plan B module row for them).

- **Open point — invoices (ruling R36).** `invoices.vehicle_id` stays `NOT NULL REFERENCES vehicles(id)`, `uq_one_draft_per_vehicle_day` and the DEC-43 grouping (one Draft invoice per vehicle per day) stay unchanged, `invoice_wos` and `invoice_lines` are unchanged; `docs/prd/areas/4.23-bil.md`, `REQ-BIL-*` and DEC-43 are not edited, and DEC-185 is unchanged except for the Task 6 R1 invoice clarification (ruling R41). In R1 an invoice is generated only for a Vehicle-target SPK (TX-19 applies to a Vehicle SPK only). A Warehouse, Pool or Workshop SPK generates **no invoice** in R1; this schema defines no non-vehicle invoice header, customer or grouping rule. Non-vehicle invoicing is an open, deferred product decision (customer ownership and grouping); REQ-SPK-026, AC-SPK-025, design §5.45 and the Task 2 UI/flows/journeys text were corrected accordingly. This is the one target-neutral occurrence above deliberately left as vehicle-bound. Task 6 (ruling R41) records this R1 limitation as an explicit clarification in the DEC-185 row and in ADR-0005's Documents and reports decision and consequences; the decision's substance and the DEC-43/4.23 rules are unchanged.

- **Migration `0025_spk_targets.sql` (forward; documentation only).** One forward migration; the final schema above is the result. It creates the enum, the guard function, `spk_targets`, the `spks` target columns/CHECKs/FK/index, adds and backfills `assignment_modules.allowed_target_types` (Stock, Part_Purchase, Mechanic_Action and Document → all four kinds; Part_Replacement, Mobilisasi and Part_Check → `{Vehicle}`; any other existing row stays NULL and fails `SET NOT NULL` rather than being guessed), adds the `goods_issues` target columns/CHECK/FK/trigger, and adds the `spk_attachments` `requirement_key`/`note` columns, CHECKs `ck_spk_attachments_note` and `ck_spk_attachments_requirement` and partial unique index `uq_spk_attachment_requirement`, and adds `ck_spk_assignments_required_documents` and `ck_spk_preset_steps_required_documents` (the `required_documents` key only on a Document step). `stock_cards.vehicle_id` is already nullable and needs no DDL. No existing column value changes: every existing SPK and goods issue becomes `target_type = 'Vehicle'` with its `vehicle_id` kept and `target_id` NULL; every existing module row gets an `allowed_target_types`; no `spk_targets` row is created. No table, column or CHECK is added for the preset Document-step config match of ruling R46: it is a service refusal at preset apply (see `spk_preset_steps.step_config` and the target-evidence DocStep fields above).

  ```sql
  BEGIN;
  CREATE TYPE target_kind_t AS ENUM ('Vehicle','Warehouse','Pool','Workshop');
  CREATE FUNCTION target_kinds_valid(ks target_kind_t[]) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
    SELECT ks IS NOT NULL
       AND cardinality(ks) > 0
       AND NOT EXISTS (SELECT 1 FROM unnest(ks) AS k WHERE k IS NULL)
       AND ks <@ ARRAY['Vehicle','Warehouse','Pool','Workshop']::target_kind_t[]
       AND (SELECT count(*) FROM unnest(ks) AS k) = (SELECT count(DISTINCT k) FROM unnest(ks) AS k)
  $$;
  CREATE TABLE spk_targets (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kind target_kind_t NOT NULL,
    code VARCHAR(40) NOT NULL,
    name VARCHAR(150) NOT NULL,
    address TEXT,
    lat NUMERIC(9,6),
    lng NUMERIC(9,6),
    pic_user_id BIGINT REFERENCES users(id),
    is_active BOOLEAN NOT NULL DEFAULT true,
    vendor_id BIGINT REFERENCES vendors(id),
    created_at TIMESTAMP NOT NULL DEFAULT now(),
    updated_at TIMESTAMP,
    CONSTRAINT uq_spk_targets_code UNIQUE (code),
    CONSTRAINT uq_spk_targets_kind_id UNIQUE (kind, id),
    CONSTRAINT ck_spk_targets_kind CHECK (kind IN ('Warehouse','Pool','Workshop')),
    CONSTRAINT ck_spk_targets_code_name CHECK (btrim(code) <> '' AND btrim(name) <> ''),
    CONSTRAINT ck_spk_targets_workshop_required CHECK (kind <> 'Workshop' OR (address IS NOT NULL AND btrim(address) <> '' AND lat IS NOT NULL AND lng IS NOT NULL)),
    CONSTRAINT ck_spk_targets_geo CHECK ((lat IS NULL) = (lng IS NULL) AND (lat IS NULL OR lat BETWEEN -90 AND 90) AND (lng IS NULL OR lng BETWEEN -180 AND 180)),
    CONSTRAINT ck_spk_targets_vendor CHECK (vendor_id IS NULL OR kind = 'Workshop')
  );
  ALTER TABLE spks
    ADD COLUMN target_type target_kind_t NOT NULL DEFAULT 'Vehicle',
    ADD COLUMN target_id BIGINT,
    ALTER COLUMN vehicle_id DROP NOT NULL;
  ALTER TABLE spks
    ADD CONSTRAINT ck_spks_target CHECK ((target_type = 'Vehicle' AND vehicle_id IS NOT NULL AND target_id IS NULL) OR (target_type IN ('Warehouse','Pool','Workshop') AND target_id IS NOT NULL AND vehicle_id IS NULL)),
    ADD CONSTRAINT ck_spks_requires_downtime CHECK (target_type = 'Vehicle' OR requires_downtime = false),
    ADD CONSTRAINT fk_spks_target FOREIGN KEY (target_type, target_id) REFERENCES spk_targets (kind, id);
  CREATE INDEX ix_spks_target ON spks (target_type, target_id);
  ALTER TABLE assignment_modules ADD COLUMN allowed_target_types target_kind_t[];
  UPDATE assignment_modules SET allowed_target_types = CASE code
    WHEN 'Stock' THEN ARRAY['Vehicle','Warehouse','Pool','Workshop']::target_kind_t[]
    WHEN 'Part_Purchase' THEN ARRAY['Vehicle','Warehouse','Pool','Workshop']::target_kind_t[]
    WHEN 'Mechanic_Action' THEN ARRAY['Vehicle','Warehouse','Pool','Workshop']::target_kind_t[]
    WHEN 'Document' THEN ARRAY['Vehicle','Warehouse','Pool','Workshop']::target_kind_t[]
    WHEN 'Part_Replacement' THEN ARRAY['Vehicle']::target_kind_t[]
    WHEN 'Mobilisasi' THEN ARRAY['Vehicle']::target_kind_t[]
    WHEN 'Part_Check' THEN ARRAY['Vehicle']::target_kind_t[]
  END;
  ALTER TABLE assignment_modules ALTER COLUMN allowed_target_types SET NOT NULL;
  ALTER TABLE assignment_modules ADD CONSTRAINT ck_assignment_modules_allowed_target_types CHECK (target_kinds_valid(allowed_target_types));
  ALTER TABLE goods_issues
    ADD COLUMN target_type target_kind_t NOT NULL DEFAULT 'Vehicle',
    ADD COLUMN target_id BIGINT,
    ALTER COLUMN vehicle_id DROP NOT NULL;
  ALTER TABLE goods_issues
    ADD CONSTRAINT ck_goods_issues_target CHECK ((target_type = 'Vehicle' AND vehicle_id IS NOT NULL AND target_id IS NULL) OR (target_type IN ('Warehouse','Pool','Workshop') AND target_id IS NOT NULL AND vehicle_id IS NULL)),
    ADD CONSTRAINT fk_goods_issues_target FOREIGN KEY (target_type, target_id) REFERENCES spk_targets (kind, id);
  CREATE FUNCTION goods_issues_target_guard() RETURNS trigger LANGUAGE plpgsql AS $$
  DECLARE s spks%ROWTYPE;
  BEGIN
    SELECT * INTO s FROM spks WHERE id = NEW.spk_id;
    IF NOT FOUND OR NEW.target_type IS DISTINCT FROM s.target_type OR NEW.target_id IS DISTINCT FROM s.target_id OR NEW.vehicle_id IS DISTINCT FROM s.vehicle_id THEN
      RAISE EXCEPTION 'goods issue target must equal the SPK target (BR-02)' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END $$;
  CREATE TRIGGER trg_goods_issues_target_guard BEFORE INSERT OR UPDATE OF spk_id, target_type, target_id, vehicle_id ON goods_issues FOR EACH ROW EXECUTE FUNCTION goods_issues_target_guard();
  ALTER TABLE spk_attachments
    ADD COLUMN requirement_key VARCHAR(60),
    ADD COLUMN note TEXT;
  ALTER TABLE spk_attachments ADD CONSTRAINT ck_spk_attachments_note CHECK (note IS NULL OR requirement_key IS NOT NULL);
  ALTER TABLE spk_attachments ADD CONSTRAINT ck_spk_attachments_requirement CHECK (requirement_key IS NULL OR attachment_type = 'Document_Scan');
  CREATE UNIQUE INDEX uq_spk_attachment_requirement ON spk_attachments (assignment_id, requirement_key) WHERE requirement_key IS NOT NULL;
  ALTER TABLE spk_assignments ADD CONSTRAINT ck_spk_assignments_required_documents CHECK (NOT (step_config ? 'required_documents') OR module = 'Document');
  ALTER TABLE spk_preset_steps ADD CONSTRAINT ck_spk_preset_steps_required_documents CHECK (NOT (step_config ? 'required_documents') OR module = 'Document');
  COMMIT;
  ```

- **Rollback of `0025_spk_targets.sql` (reverse DDL only while no non-vehicle target data exists).** The DO guard refuses the rollback when any non-vehicle SPK or goods issue, any `spk_targets` row or any target-evidence attachment exists; the reverse DDL then restores every pre-0025 column and value (an `allowed_target_types` declaration written after the migration is dropped with its column, so code that reads it rolls back with this migration). Roll back the TASK-320 code before this reverse DDL.

  ```sql
  BEGIN;
  DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM spks WHERE target_type <> 'Vehicle')
       OR EXISTS (SELECT 1 FROM goods_issues WHERE target_type <> 'Vehicle')
       OR EXISTS (SELECT 1 FROM spk_targets)
       OR EXISTS (SELECT 1 FROM spk_attachments WHERE requirement_key IS NOT NULL) THEN
      RAISE EXCEPTION 'rollback 0025 refused: non-vehicle target data exists';
    END IF;
  END $$;
  DROP TRIGGER trg_goods_issues_target_guard ON goods_issues;
  DROP FUNCTION goods_issues_target_guard();
  ALTER TABLE goods_issues
    DROP CONSTRAINT fk_goods_issues_target,
    DROP CONSTRAINT ck_goods_issues_target,
    DROP COLUMN target_id,
    DROP COLUMN target_type;
  ALTER TABLE goods_issues ALTER COLUMN vehicle_id SET NOT NULL;
  DROP INDEX ix_spks_target;
  ALTER TABLE spks
    DROP CONSTRAINT fk_spks_target,
    DROP CONSTRAINT ck_spks_requires_downtime,
    DROP CONSTRAINT ck_spks_target,
    DROP COLUMN target_id,
    DROP COLUMN target_type;
  ALTER TABLE spks ALTER COLUMN vehicle_id SET NOT NULL;
  DROP INDEX uq_spk_attachment_requirement;
  ALTER TABLE spk_attachments
    DROP CONSTRAINT ck_spk_attachments_requirement,
    DROP CONSTRAINT ck_spk_attachments_note,
    DROP COLUMN note,
    DROP COLUMN requirement_key;
  ALTER TABLE spk_preset_steps DROP CONSTRAINT ck_spk_preset_steps_required_documents;
  ALTER TABLE spk_assignments DROP CONSTRAINT ck_spk_assignments_required_documents;
  ALTER TABLE assignment_modules
    DROP CONSTRAINT ck_assignment_modules_allowed_target_types,
    DROP COLUMN allowed_target_types;
  DROP TABLE spk_targets;
  DROP FUNCTION target_kinds_valid(target_kind_t[]);
  DROP TYPE target_kind_t;
  COMMIT;
  ```

| TX-27 | Create a group-discussion thread | In the same transaction as the event: (a) report sent (TX-23, including an Inspection Fail report) — insert one `spk_discussions` row with `breakdown_report_id = report id`, `spk_id = NULL`, `status = 'Open'`; for the automatic Urgent Breakdown SPK that TX-23 also creates, insert the single row once with BOTH links after the report and Draft SPK rows exist; (b) first save of a directly created SPK (`breakdown_report_id IS NULL`) — insert one row with `spk_id` only and status Open. The unique indexes `uq_spk_discussions_report`/`uq_spk_discussions_spk` and `spk_discussion_guard()` refuse a second thread or an invalid link; a retry returns the existing row and writes nothing. No message or attachment is created here. Write `audit_logs` `discussion.created` (origin, report/spk ids). `spk_discussion_guard()` checks that a thread with both links has `spks.breakdown_report_id = spk_discussions.breakdown_report_id`, and a direct SPK thread's SPK has no report link. |
| TX-28 | Link the report thread to its SPK on conversion | Inside the transaction that first saves an SPK with `breakdown_report_id` set (Create SPK from Report Breakdown and any other conversion route that did not create both links within TX-23): lock the report's thread `FOR UPDATE`; require `status = 'Open'` and `spk_id IS NULL` (or `spk_id = the SPK` on an idempotent retry); require `spks.breakdown_report_id = spk_discussions.breakdown_report_id`; set `spk_id = the SPK`, `updated_at = now()`; write `audit_logs` `discussion.linked`. No new thread, no message copy, no attachment or media change. A later retry returns the same thread. If the report's thread is Closed or already linked to another SPK the whole save is refused with nothing written. |
| TX-29 | Post a group-discussion message with its optional attachment | `POST .../messages` inside one transaction with the idempotency key of TX-22: lock the thread row `FOR SHARE` (serialises against closure `FOR UPDATE`); require `status = 'Open'` and `discussion.post` from `discussionActions`; require `body` (when present) at most 4,000 characters and at least non-blank text or an attachment: a non-blank body is kept byte-for-byte unchanged, while a whitespace-only body that accompanies an attachment is stored as NULL (never as a non-blank body). Insert `spk_discussion_messages` (`author_id`, `body`, `created_at = now()`). When `attachmentFileId` is given, lock its `stored_files` row `FOR UPDATE` and require `Ready`, `attached_at IS NULL`, `uploaded_by = actor.id`, a profile equal to the requested kind (`Photo`, `Video` or `Voice`), a matching MIME, `stored_bytes = bytes`, the same `duration_ms` and no existing attachment row for the message; the upload-link service had offered the Video/Voice profiles only for a discussion message attachment on an Open thread with `discussion.post` at service time, and R1 persists no upload-slot column (accepting that as a follow-up — the attachment guard is the database check), then insert one `spk_discussion_attachments` (`message_id`, `kind`, `stored_file_id`, `mime_type`, `bytes`, `duration_ms`, `status = 'Active'`) and set `stored_files.attached_at = now()`. Write `audit_logs` `discussion.message_posted` with the attachment kind when present, never media bytes or URLs. On any refusal nothing is written (no orphan message); an empty body without an attachment is refused `DISCUSSION_MESSAGE_EMPTY` before the insert and again at commit by the deferred content guard. `spk_discussion_message_guard()` refuses any update or delete; `spk_discussion_attachment_guard()` re-checks the Ready file, profile/kind/MIME, limits and uploader. Lock order: thread row → new message row → `stored_files` row (locked `FOR UPDATE`; the Ready/uploader/profile/MIME/bytes/duration checks run on the locked row) → new attachment row. |
| TX-30 | Cancel a report-linked SPK that returns its report to New — unlink and keep the thread Open | Inside T15/TX-14 when the Cancelled SPK has `breakdown_report_id IS NOT NULL` and the cancellation is not the TX-24 report rejection: after the existing REQ-BRK-007 path has set the report to `New`, lock the SPK's thread `FOR UPDATE`; require it is `Open` and `spk_id = the SPK` (or already NULL on a retry); set `spk_id = NULL`, `updated_at = now()`; write `audit_logs` `discussion.unlinked`. Status stays `Open`, `closure_reason`/`closed_at` stay NULL, `breakdown_report_id` stays, every message and attachment stays, attachments stay `Active` and `stored_files` rows stay `Ready` with their objects; no purge is requested. The thread is governed again by the report-phase rule (REQ-DSC-002). A later SPK created from that report reuses the same thread through TX-28; no duplicate thread or copied message exists. An SPK with no report link does not take this path: it closes through TX-31. |
| TX-31 | Terminal close of a discussion thread and media purge request | Inside the same transaction as the terminal status: SPK Completed in T13/TX-13 (`closure_reason = 'SPK_Completed'`; a report-origin SPK keeps both links), SPK Cancelled with no report link in T15/TX-14 (`closure_reason = 'SPK_Cancelled'`; `breakdown_report_id` must be NULL), or Report Rejected in TX-24 (`closure_reason = 'Report_Rejected'`; the report link is required and a linked Draft SPK's `spk_id` stays for history). After the terminal SPK/report status is written, lock the thread `FOR UPDATE`; if already `Closed` with the same reason return without writing (idempotent retry); if `Closed` with another reason or not Open, refuse. Require the matching terminal fact (`spks.status = 'Completed'`, `spks.status = 'Cancelled'` with no report link, or `breakdown_reports.status = 'Rejected'`), set `status = 'Closed'`, `closure_reason`, `closed_at = now()`, `updated_at = now()`; write `audit_logs` `discussion.closed` and `discussion.purge_requested`. The AFTER UPDATE trigger `spk_discussion_close_guard()` (the second line of defence; the service performs the same fan-out) updates every `spk_discussion_attachments` row of the thread `Active` → `PurgePending` with `purge_requested_at = now()` and every referenced `stored_files` row `Ready` → `PurgePending` with `purge_requested_at = now()`; no object is deleted in this transaction. Discussion media is served only through the API (an authenticated proxy or range stream), never via a pre-signed object-store URL or redirect, with a per-request check of the participant, thread `Open`, attachment `Active` and stored file `Ready` (R70); from commit every media read or stream for the thread is refused (`DISCUSSION_MEDIA_UNAVAILABLE`, HTTP 410). Any failure rolls back the SPK/report terminal change, the thread, the attachments and the stored rows together. Closed never reopens. |
| TX-32 | Purge worker and retry for terminal discussion media | Background BullMQ job `discussion.purge` (repeatable and on demand; idempotent, logged, NFR-12 operations), not part of the user transaction: select `spk_discussion_attachments a` joined to `spk_discussion_messages m`, `spk_discussions d` (`d.status = 'Closed'`) and `stored_files s` where `a.status = 'PurgePending'`, ordered by `purge_requested_at, a.id`, batches with `FOR UPDATE SKIP LOCKED`; claim a row by setting `a.purge_attempted_at = now()`, `a.purge_attempts = a.purge_attempts + 1`, `s.purge_attempts = s.purge_attempts + 1` (commit the claim), then delete from private storage the original (`s.storage_key`), the thumbnail/poster (`s.thumb_key`) and every recorded derivative key; a missing object counts as already deleted. In a short final transaction re-check `d.status = 'Closed'` and `a.status = 'PurgePending'`, set `a.status = 'Purged'`, `a.purged_at = now()`, `a.updated_at = now()`, and `s.status = 'Purged'`, `s.purged_at = now()`; write `audit_logs` `discussion.purged` (actor System, attempt) for that row. A storage error leaves both rows `PurgePending` (never `Purged`), records the attempt and writes `discussion.purge_failed` with the error class and no object URL; the next run selects the same row. `Purged` is final; no metadata is changed except the purge fields/status, no message is deleted and no `stored_files` row without a discussion attachment of a Closed thread is ever selected. `stored_files_purge_guard()` refuses `PurgePending`/`Purged` on a row not referenced by a discussion attachment of a Closed thread. |

### 9.13.1 Multi-warehouse stock ledger and Stock Transfer: tables, invariants and migration (DEC-186, DEC-187, ADR-0006; documentation only)

Plan C Task 4 records the final schema above in prose; **no application code, SQL migration, seed or test is written by Plan C**. The future **TASK-321** migration implements the multi-warehouse part-stock tables, guards, triggers and backfill, **TASK-322** adds the `Stock_Transfer` module row and the part-line transfer code and guards, **TASK-501** creates the tyres and tyre-document tables with their warehouse columns and the deferred transfer-line FK, and **TASK-507** delivers the tyre-line half of the transfer (R49, R52; amendments of the 2026-12-20 final-review fix wave). Where this subsection and an earlier summary (ADR-0006, DEC-186/187, design §5.46/§5.47) differ in detail, this subsection and the SQL of §9.8/§9.9/§9.12 win.

- **Objects added or changed (names shared with `specs/design.md` §5.46/§5.47 and the requirements).**

  | Object | Kind | Change |
  | --- | --- | --- |
  | `warehouse_parts` | new table | `(warehouse_id, sku)` position: `stock_qty NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (stock_qty >= 0)`, `average_cost NUMERIC(14,4) NOT NULL DEFAULT 0`, `reorder_point NUMERIC(10,2) NOT NULL DEFAULT 0` (0 = none is set), `rack_location VARCHAR(30) NULL`, `updated_at`; PK `(warehouse_id, sku)`; FKs to `spk_targets(id)` and `parts_catalog(sku)`. Quantities keep the DEC-177 precision (two decimals; whole for pcs and set) and costs the 4-decimal NFR-16 precision; the plan's generic `numeric(18,3)`/`numeric(18,4)` illustrations are read with that precision and with `reorder_point` 0 = none, as §5.46 and REQ-INV-016 state. |
  | `warehouse_users` | new table | `(user_id, warehouse_id)` PK; FKs to `users(id)` and `spk_targets(id)`; only active Warehouse Managers and active Warehouse targets; one audit record per change; the `warehouse_users` data scope of REQ-INV-015. |
  | `stock_transfers` | new table | `id`, `transfer_no` unique (`ST-yymmddNNNN`, immutable), `spk_id` (immutable), `assignment_id BIGINT NULL UNIQUE REFERENCES spk_assignments(id) ON DELETE SET NULL` (the Stock_Transfer step while the transfer is Draft or later; assignment_id is mutable only while Draft, committed NULL only when Cancelled after removal from a Draft SPK; R49), `source_warehouse_id` (never changes), `destination_warehouse_id` (step_config.destination_warehouse_id; may change only while Draft, frozen from Sent), `status` (`stock_transfer_status_t`: `Draft`, `Sent`, `In_Transit`, `Received`, `Closed`, `Cancelled`), `dispatched_by`, `dispatched_at`, `received_by`, `received_at`, `note`, `created_at`, `updated_at`; CHECKs of §9.8 including `ck_stock_transfers_assignment` (`assignment_id IS NOT NULL OR status IN ('Draft','Cancelled')`), `source_warehouse_id <> destination_warehouse_id` and the stamp/status checks and pairs; deferred constraint trigger `trg_stock_transfers_assignment_commit` enforces at COMMIT that a NULL `assignment_id` has status `Cancelled` (no committed Draft with NULL is possible); `stock_transfer_guard()` trigger (source = the SPK's Warehouse target, destination an active Warehouse target equal to the step config, SM-XT transitions only, transfer_no/spk_id/source immutable, destination and assignment_id mutable only while Draft, assignment non-null and frozen from Sent). |
  | `stock_transfer_items` | new table | `id`, `transfer_id`, `sku NULL` (part line), `qty CHECK (qty > 0)`, `source_cost` (NULL until dispatch; written once at dispatch while the transfer is `Sent`; part line = source average cost, never NULL; tyre line = the tyre's `purchase_cost` and may stay NULL when that is not recorded, M7), `lot_id NULL`, `tyre_id BIGINT NULL` (NO foreign key in 0026: TASK-501 creates `tyres` in phase 5 and adds `fk_stock_transfer_items_tyre`; R52), `received_qty NULL until receipt` (written once while the transfer is `In_Transit`; equals qty), `line_note` (frozen from Sent); CHECK exactly one of `sku`/`tyre_id`, a lot only on a part line, a tyre line `qty = 1`, and `received_qty IS NULL OR received_qty = qty` (no partial receipt in R1); `UNIQUE (transfer_id, tyre_id)` (`uq_stock_transfer_items_transfer_tyre`: a tyre appears on at most one line of one transfer, R50). A tyre line has `sku` NULL because tyres are never `parts_catalog` rows; `qty` is `NUMERIC(10,2)` per DEC-177. |
  | `stock_transfer_item_lots` | new table | `(transfer_item_id, stock_lot_id, qty > 0)`: one row per source lot a part line consumed at dispatch (oldest first when no `lot_id` is named), inserted once while the transfer is `Sent` and never updated or deleted; the counterpart of `goods_issue_item_lots`. |
  | `stock_transfers` enums | enum changes | `stock_tx_t` gains `Transfer_Out` and `Transfer_In` in a separate earlier migration/transaction that commits before the main migration uses them (I8); new `stock_transfer_status_t` created by the main migration. No other enum changes. |
  | `stock_cards` | changed | `warehouse_id BIGINT NOT NULL REFERENCES spk_targets(id)`; `stock_transfer_item_id BIGINT NULL REFERENCES stock_transfer_items(id)`; CHECKs tying `Transfer_Out`/`Transfer_In` to that link, to `spk_id NOT NULL`, `vehicle_id IS NULL`, and to `qty_out > 0` / `qty_in > 0`; partial unique indexes one Transfer card per line and side. `reference_doc_id` may be a `transfer_no`. |
  | `goods_receipts`, `goods_issues`, `stock_adjustments`, `stock_adjustment_items` | changed | `warehouse_id BIGINT NOT NULL REFERENCES spk_targets(id)` on each; `stock_adjustment_items.warehouse_id` must equal its sheet's (trigger); `goods_issues.warehouse_id` is the Stock step's `step_config.source_warehouse_id` and is copied to a reversal row; the warehouse of a posted or confirmed document is immutable. |
  | `stock_lots` | changed | `warehouse_id BIGINT NOT NULL REFERENCES spk_targets(id)`; `source` adds `Transfer`; `stock_transfer_item_id BIGINT NULL REFERENCES stock_transfer_items(id)` set for a `Transfer` lot; CHECK `(source = 'Transfer') = (stock_transfer_item_id IS NOT NULL)`; a Transfer lot copies the source lot's `vendor_id` and `received_at` and takes `unit_price = source_cost`. |
  | `tyres`, `tyre_events`, tyre documents | created by TASK-501 in phase 5 | `tyres` is created for the first time by TASK-501 with `warehouse_id BIGINT NULL REFERENCES spk_targets(id)` (the owning warehouse; NULL only while a Part Purchase-created tyre has never entered stock, R51) and `ix_tyres_warehouse_status`; `retread_orders.warehouse_id`, `tyre_receipts.warehouse_id` and `tyre_counts.warehouse_id` are `BIGINT NOT NULL REFERENCES spk_targets(id)` from the start (I1); `warehouse_target_guard` applies to them and to tyres only when `tyres.warehouse_id` is non-null. `tyre_events.event` (VARCHAR, no enum change) allows `Transferred_Out` and `Transferred_In` (`document_ref` = the transfer number); TASK-501 adds `fk_stock_transfer_items_tyre` on the column 0026 created; `tyre_min_levels` becomes `(warehouse_id, size)` PK and is P1/REQ-TYR-015, deferred (not built in R1, M8). 0026 does not create, alter or backfill any of these tables (R52). |
  | `app_settings` | changed row | `setting_key = 'inventory_main_warehouse_id'`, `setting_value` = the JSON number of the one active Warehouse target that is the main warehouse; only the System Admin changes it, with one audit record, and a change moves no stock. |
  | `parts_catalog` | changed | loses `stock_qty`, `average_cost`, `reorder_point`, `rack_location` and `last_movement_at` after the backfill; the global part master only, never read or written for stock. |
  | `assignment_modules` | new row | `Stock_Transfer` (TASK-322's migration): `code = 'Stock_Transfer'`, `name = 'Stock Transfer'`, `ui_component = 'StockTransfer'`, `executor_roles = '{Warehouse_Manager}'`, `allowed_target_types = '{Warehouse}'`, `cost_kind = 'None'`, `tracks_work_time = false`, `is_active = true`, `icon = 'transfer'`, `condition_fields = '[]'`, `config_schema` requiring `destination_warehouse_id`, `creation_schema` NULL, `scope_rules` limiting the step to its own transfer lines; `completion_section` rows for the transfer number, source, destination and lines as TASK-322 writes them. The module contract declares `executeCapability = 'inventory.manage'` (an existing capability; it is not a new column or capability). |

- **Ledger invariants (each is enforced by the service in the transaction of the action and, where the table says so, by the database).**
  1. **Quantity conservation.** For every dispatched part line of quantity D: the source warehouse `stock_qty` after dispatch = before − D, and the destination warehouse after receipt = before + R with R = D in R1; the transfer's In Transit quantity = Σ(`qty` − COALESCE(`received_qty`, 0)) over its lines while `In_Transit` = D − R, 0 after receipt. No row of `warehouse_parts`, `stock_lots.qty_remaining` or an In Stock tyre count contains a dispatched-not-received quantity (REQ-INV-016, AC-INV-009, AC-INV-023).
  2. **In Transit is derived, never stored.** `in_transit(source_warehouse_id, sku)` = Σ(`sti.qty` − COALESCE(`sti.received_qty`, 0)) over `stock_transfer_items sti` join `stock_transfers st` on `st.id = sti.transfer_id` where `st.status = 'In_Transit'` and `st.source_warehouse_id` = that warehouse and `sti.sku` = that SKU. A tyre is In Transit while a line of an `In_Transit` transfer names its `tyre_id` (REQ-INV-024, REQ-INV-026).
  3. **One transfer per assignment while it has an assignment; unique transfer number.** `stock_transfers.assignment_id` is UNIQUE and nullable, `transfer_no` is UNIQUE; a non-null assignment has at most one transfer row in any status (REQ-INV-022). While the transfer is Draft, Plan A's `steps.replace` (delete and reinsert the SPK's assignments; §5.26 unchanged) makes the FK action set `assignment_id` NULL; `TransferService` rebinds the draft transfer in the same transaction to the new assignment id of the surviving `Stock_Transfer` step (the k-th draft transfer in the old step order to the k-th `Stock_Transfer` step of the saved list), and where no such step survives it sets `Cancelled` with `assignment_id = NULL` and `stock_transfer.cancel` (`reason = step_removed`). `transfer_no` and `spk_id` never change. `assignment_id` is mutable only while Draft (it may go from NULL to the new id, or from the old id to the new id after the FK action); once Sent or later it is non-null and frozen, and no SPK action removes or replaces its step outside Draft (Plan A freezes the step list at approval and a change request never edits it); an SPK cancellation of a Sent/Draft transfer keeps the non-null assignment_id. The commit-time trigger `trg_stock_transfers_assignment_commit` refuses any committed row whose `assignment_id` is NULL and status is not `Cancelled`, so a committed Draft always has an assignment (R49).
  4. **Warehouse targets.** Source and destination are active Warehouse targets at save, approval, dispatch and receipt, and differ; the source equals the SPK's `target_id` and `spks.target_type = 'Warehouse'` (`stock_transfer_guard()`); a Warehouse target named by a transfer that is `Draft`, `Sent`, `In_Transit` or `Received` blocks deactivation (`WAREHOUSE_DEACTIVATE_BLOCKED`), while `Closed` and `Cancelled` do not (REQ-INV-015, REQ-INV-022).
  5. **No negative on-hand.** `CHECK (stock_qty >= 0)` on `warehouse_parts`, `CHECK (balance_after >= 0)` on `stock_cards`, the dispatch's available-quantity check (`TRANSFER_STOCK_SHORT`) and the ledger lock in SKU order are the four guards (REQ-INV-024, REQ-INV-026, AC-INV-008, AC-INV-026).
  6. **Full receipt only.** `stock_transfer_items.received_qty` is either NULL or equal to `qty` (`ck_stock_transfer_items_full_receive`); the receipt sets it on every line in the same transaction as the cards, otherwise it is refused `TRANSFER_PARTIAL_RECEIPT` and nothing is written. `Received` and `Closed` require `received_by`/`received_at` and every line received; `In_Transit` has every `received_qty` NULL (REQ-INV-023, REQ-INV-026).
  7. **Average cost changes only at a received receipt.** The source average is unchanged by dispatch; `Transfer_In` is the only movement that may change the destination average besides the existing GR, GRC, GIR and OB rules; its unit cost is the carried `stock_transfer_items.source_cost` saved at dispatch, never the source's current average or a destination-supplied cost. Destination average = (old destination qty × old destination average + received qty × source_cost) / (old destination qty + received qty), rounded half up to 4 decimals; an empty destination takes `source_cost`. The per-warehouse commit trigger compares `(warehouse_id, sku)` positions with that warehouse's last card (REQ-INV-016, REQ-INV-024, NFR-16).
  8. **Lots reconcile per warehouse.** At dispatch the source lots taken lose the dispatched quantity (`stock_transfer_item_lots` records which); at receipt one destination lot per source lot taken is created at the carried cost with the source vendor and received date, and the sum of `stock_lots.qty_remaining` of a `(warehouse_id, sku)` equals `warehouse_parts.stock_qty`; TX-25 is read per warehouse (REQ-PTR-001, REQ-INV-018, REQ-INV-024).
  9. **Tyres move only on a full receipt; claims are not locks.** A tyre appears on at most one line of one transfer (`uq_stock_transfer_items_transfer_tyre`); the same tyre MAY be named on lines of several `Sent` transfers, because `Sent` is only a claim. A tyre named on a transfer line stays In_Stock with the source `warehouse_id` while `Sent`/`In_Transit`, and while In Transit (a line of an `In_Transit` transfer names it) it is excluded from the In Stock count, all status cards, tyre counts and every picker of every warehouse. At dispatch the tyre row is locked and dispatch is refused `TRANSFER_TYRE_INVALID` only when the tyre is already In Transit on another transfer; the first dispatch wins and the other `Sent` transfer stays `Sent` and may be Cancelled. The tyre moves its `tyres.warehouse_id` to the destination only when the transfer is received in full; `Transferred_Out` and `Transferred_In` record the two events. A tyre line writes no `warehouse_parts` or `stock_cards` row (REQ-INV-024, BR-11, R50).
  10. **Idempotent, audited and immutable history.** Dispatch and receipt are `runIdempotent` actions under the Idempotency-Key; one card per part line and side (partial unique indexes), one `audit_logs` row each (`stock_transfer.dispatch`, `stock_transfer.receive`) plus `stock_transfer.close`/`stock_transfer.cancel`; cards, lots and audit rows are append-only. Only while `Draft` may the selection change: a Draft SPK save replaces destination and lines, rebinds `assignment_id` or cancels on removal. A `Sent`, `In_Transit`, `Received`, `Closed` or `Cancelled` transfer never changes its source, destination, lines or assignment; `line_note` is frozen from Sent; `source_cost` is written once at dispatch and `received_qty` once at receipt; no transition reverses a receipt (REQ-INV-025, REQ-INV-026, BR-10, NFR-01, NFR-02).
  11. **Part deactivation.** A part is deactivated only when its `warehouse_parts.stock_qty` is 0 in every warehouse and no dispatched line naming it is in transit (plus the other REQ-INV-003 blockers); a `warehouse_parts` row of an inactive part still blocks while its quantity is non-zero (REQ-INV-003, REQ-INV-020). A warehouse's deactivation blockers count only tyres whose `warehouse_id` names it: a Part Purchase-created tyre with `warehouse_id` NULL belongs to no warehouse and blocks none (R51).
  12. **Tyre ownership is nullable only before the tyre enters warehouse stock.** `tyres.warehouse_id` is NULL only for a tyre that has never entered stock (a tyre created by Part Purchase on a Vehicle-target SPK, status Issued with `issued_spk_id` set). Any action that places it in a warehouse — demount to ANY in-warehouse status (Back to stock = In_Stock, Needs_Retread or Worn_Out), release of still-Issued tyres on SPK cancellation or completion, or a destination receipt of a Stock Transfer — requires choosing an active Warehouse target when it is NULL and sets `warehouse_id` to it in the same action (for the transfer receipt it is the destination); it SHALL never end Needs_Retread, Worn_Out or In_Stock with NULL. A tyre that already has an owning warehouse keeps it on every demount condition, returns to it on Back to stock, and the choice is not offered for it. `warehouse_target_guard()` validates only a non-null `warehouse_id`; an in-warehouse tyre always has one (R51, R53, REQ-TYR-007, TX-09/TX-13/TX-14/TX-21).

- **Guards and triggers and their owning tasks (names shared with §5.46/§5.47).** TASK-321's 0026 installs `warehouse_target_guard()` only on the tables it creates or alters (`stock_cards`, `goods_receipts`, `goods_issues`, `stock_adjustments`, `stock_adjustment_items`, `stock_lots`, `warehouse_parts`, `warehouse_users` and the two `stock_transfers` warehouse columns), `warehouse_user_guard()` on `warehouse_users`, the per-warehouse commit trigger on `warehouse_parts` and `stock_cards` (last card of the same `(warehouse_id, sku)` or zero), the `stock_adjustment_items` equal-warehouse trigger, the `goods_issues` warehouse-copied-to-reversal and target triggers, and the `app_settings` trigger for `inventory_main_warehouse_id` (an active Warehouse target; no delete while stock exists). TASK-322's 0027 installs `stock_transfer_guard()`, the base `stock_transfer_item_guard()` of §9.8 and the deferred `trg_stock_transfers_assignment_commit`. TASK-501 (phase 5) installs `warehouse_target_guard()` on `tyres` (non-null `warehouse_id` only), `retread_orders`, `tyre_receipts` and `tyre_counts`, creates their warehouse columns and indexes, and adds the FK `fk_stock_transfer_items_tyre`. TASK-507 adds the tyre branch of `stock_transfer_item_guard()` once `tyres` exists. The service is the first line of defence and returns the codes and sentences of §5.46/§5.47; the database checks are the second. Direct SQL that violates a trigger raises SQLSTATE 23514 with the guard's message.

- **Migrations and delivery order (TASK-321, TASK-322, TASK-501, TASK-507; documentation only).** Numbers are indicative and assigned when written. **(A) Enum step, its own earlier migration and transaction (I8):** `0026a_stock_tx_enum.sql` (indicative) contains exactly `ALTER TYPE stock_tx_t ADD VALUE 'Transfer_Out';` and `ALTER TYPE stock_tx_t ADD VALUE 'Transfer_In';` in that order and COMMITS before the main migration starts. PostgreSQL does not let a transaction use an enum label added by `ALTER TYPE ... ADD VALUE` in that same transaction; the two statements are therefore NOT inside the main migration's transaction. **(B) Main migration `0026_multi_warehouse_stock.sql` (TASK-321)**, in one later transaction after the enum transaction has committed: (1) create `stock_transfer_status_t` (a new type is usable in its own transaction; only an added label of an existing type needs the earlier commit); (2) create `warehouse_parts`, `warehouse_users`, `stock_transfers` (nullable UNIQUE `assignment_id REFERENCES spk_assignments(id) ON DELETE SET NULL`, `ck_stock_transfers_assignment` and the stamp CHECKs), `stock_transfer_items` (`tyre_id BIGINT` with NO foreign key yet; `uq_stock_transfer_items_transfer_tyre`), `stock_transfer_item_lots` and `st_number_seq`; the transfer tables stay empty until TASK-322 writes a transfer; (3) read `app_settings.inventory_main_warehouse_id`; when it is absent create one active `spk_targets` row of kind `Warehouse` with `code = 'WH-MAIN'` and `name = 'Main Warehouse'` (other fields NULL; a clash on that code with an existing target stops the migration for manual resolution) and write the setting as the new id; (4) copy every `parts_catalog` row's `stock_qty`, `average_cost`, `reorder_point` and `rack_location` into `warehouse_parts` for the main warehouse (one row per part, including all-zero rows; `updated_at = now()`); (5) add `warehouse_id` as NULL only to `stock_cards`, `goods_receipts`, `goods_issues`, `stock_adjustments`, `stock_adjustment_items` and `stock_lots`, and backfill every existing row with the main warehouse id. **No tyre table is created, altered or backfilled by 0026:** `tyres`, `tyre_events`, `tyre_attachments`, `tyre_receipts`, `retread_orders`, `retread_order_items`, `retread_attachments`, `tyre_counts`, `tyre_count_items` and `tyre_inspections` are created later, in phase 5, by TASK-501 (R52); (6) verify before tightening: for every SKU the main warehouse's `stock_lots.qty_remaining` sum equals its `warehouse_parts.stock_qty`, and its last `stock_cards` row (`balance_after`, `average_after`) equals the position (or both zero when it has none); a mismatch aborts the migration; (7) set those `warehouse_id` columns NOT NULL, add the foreign keys, CHECKs and indexes of §9.8,`warehouse_target_guard` on exactly those tables, the `stock_adjustment_items` equal-warehouse trigger and the per-warehouse commit trigger; 0026 installs no guard, trigger or index on a tyre table; (8) drop `stock_qty`, `reorder_point`, `average_cost`, `rack_location` and `last_movement_at` from `parts_catalog`. After it every part-stock write names one active Warehouse target and no global stock column exists; an old client that sends no warehouse is refused `WAREHOUSE_REQUIRED` (no compatibility default). A correction or reversal of a pre-migration document posts to the main warehouse, the warehouse of the document it corrects or reverses (REQ-INV-021, AC-INV-019, AC-INV-020). Existing documents, cards and history remain readable. **Forward/rollback test plan:** commit the enum migration on its own and assert both labels are visible before the main migration runs; prove that using `Transfer_Out` in the same transaction as its `ADD VALUE` fails, and that a single transaction containing both migrations is rejected (the regression the split prevents); run the main migration forward on a pre-existing part-stock fixture (no tyre table exists), assert every card, receipt, issue, adjustment, opening line, lot and `warehouse_parts` row is backfilled to the main warehouse, and assert no statement in 0026 creates or alters a tyre table; assert the main migration's rollback (down) restores the former `parts_catalog` columns from the main warehouse's `warehouse_parts` rows, the single-stock commit trigger and drops the new tables, and note that the enum step is forward-only (PostgreSQL cannot drop an enum label; a down script recreates the enum type only when no row uses the new labels). TASK-322's own migration `0027_stock_transfer_module.sql` (indicative) adds the `Stock_Transfer` row to `assignment_modules`, `stock_transfer_guard()`, the base `stock_transfer_item_guard()` and `trg_stock_transfers_assignment_commit`; it changes no existing module row and touches no tyre table. **Tyre schema owner (TASK-501, phase 5; R52):** TASK-501 creates `tyres` with `warehouse_id BIGINT NULL REFERENCES spk_targets(id)` from the start, creates `retread_orders.warehouse_id`, `tyre_receipts.warehouse_id` and `tyre_counts.warehouse_id` as `NOT NULL` from the start with `warehouse_target_guard`, `ix_tyres_warehouse_status` and the deferred FK `fk_stock_transfer_items_tyre` on the `stock_transfer_items.tyre_id` column that 0026 already created; there is no tyre backfill (no tyre row exists before TASK-501). `tyre_min_levels` is P1/REQ-TYR-015 and deferred. **Phase-5 TASK-507** then adds the tyre branches of `stock_transfer_item_guard()` and the tyre half of `TransferService.dispatch`/`receive` (dispatch/receipt of tyre lines, `Transferred_Out`/`Transferred_In`, In Transit exclusion in pickers/counts) and owns AC-INV-024; TASK-322 stays the phase-3 part-line core. No seed, OpenAPI file or application test is written by Plan C.

### 9.13.2 Shared steps: tables, guards, invariants and migration (DEC-188, DEC-189, ADR-0007; Plan D Task 4; documentation only)

Plan D writes documentation only: no SQL migration, trigger function or application test is created here. The future TASK-323 (phase 3) migration adds `assignment_modules.shareable`, `shared_steps`, `shared_step_requirements`, `shared_step_files`, `shared_step_events`, `spk_assignments.shared_step_id` and the shared-step guard triggers; the future TASK-324 (phase 3) migration adds `shared_step_entries`, `shared_step_allocations`, `goods_issues.shared_step_id`, `goods_receipts.shared_step_id`, `goods_receipt_items.shared_step_allocation_id`, their indexes and triggers; the phase-5 tyres schema of TASK-501 (R52) creates `tyres` with `shared_step_id` and `ix_tyres_shared_step` from the start and wires the per-SPK tyre picker branches of the shared Stock run, as TASK-507 does for Stock Transfer tyre lines. TASK-325 (phase 6) adds no table: it uses `spk_services`, `spk_attachments`, `document_renewals`, `vehicle_documents`, `spks.document_cost` and the shared tables as they exist. Every change is additive.

**Migration note (existing ordinary steps).** Existing `spk_assignments` rows get `shared_step_id NULL`, existing modules get `shareable = false` except the four shareable codes (`Part_Purchase`, `Stock`, `Mechanic_Action`, `Document`) which the TASK-323 migration sets true, and existing `goods_issues`, `goods_receipts`, `goods_receipt_items` rows keep `shared_step_id`/`shared_step_allocation_id` NULL. No existing row is rewritten, no existing behaviour or check changes when the new columns are NULL, and there is no backfill and no data loss; a rollback drops the new tables/columns/indexes only after no shared step exists. Pre-existing ordinary Stock, Part Purchase, Mechanic Action and DocStep steps remain single-SPK steps. The previous schema already contains every later decision, so no ALTER replay is added to the body above; this note is the forward migration contract for the future tasks.

**Invariants (service layer first, database guard second).**

1. **Shareable modules only.** `shared_steps.module` is one of the four R1 codes (`ck_shared_steps_module`) and the module's `assignment_modules.shareable` is true; trigger `trg_shared_steps_module_guard` (BEFORE INSERT OR UPDATE OF module) refuses anything else with `MODULE_NOT_SHAREABLE` (SQLSTATE 23514). Settings → Modules never writes `shareable`. `trg_shared_step_slice_guard` (BEFORE INSERT OR UPDATE ON `spk_assignments` when `shared_step_id` is not null) requires `module`, `title`, `executor_roles`, `verifier_role` and `instructions` equal to the header's, `assigned_to` equal to the header's `assignee_id` (NULL when unassigned; the claim lives only in `shared_steps.claimed_by`), `is_optional = false` (`SHARED_NOT_OPTIONAL`), and refuses a non-null `started_at`, `start_entered`, `worked_seconds` or `paused_seconds` on a slice (`trg_shared_slice_time_guard`: the one run clock is on the header). A slice's `step_config` for a shared Stock slice, when it carries `source_warehouse_id`, must equal `shared_steps.source_warehouse_id` (else `SHARED_SOURCE_WAREHOUSE_LOCKED`).
2. **Two or more live SPKs; one slice per SPK.** `UNIQUE (spk_assignments.shared_step_id, spk_id)` (`uq_spk_assignments_shared_slice`) gives one slice per connected SPK (`SHARED_DUPLICATE_SPK`). A slice may be inserted only for an SPK whose `spks.status` is not `Cancelled` and not `Completed` (`SHARED_SPK_NOT_ELIGIBLE`, trigger `trg_shared_step_slice_guard`). A deferred constraint trigger `trg_shared_step_min_spks` on `shared_steps` (checked at commit and whenever `status` leaves `Draft`) refuses a shared header with fewer than two connected slices (`SHARED_MIN_SPKS`); a Draft save that would leave fewer than two live slices is refused the same way. `shared_steps` rows are never deleted (BR-10): removal of the whole step before the run sets `status = 'Cancelled'`, `cancelled_at`, `cancel_reason`; a withdrawn connection deletes only a `Locked`/`Open` slice with no work (trigger `trg_shared_slice_delete_guard`: DELETE allowed only while header `Draft`/`In_Progress` and slice `Locked`/`Open`; no `In_Progress`, `Submitted` or `Verified` slice is deleted).
3. **One graph per SPK; no cross-SPK edge.** `spk_workflow_edges.spk_id` is the SPK of both nodes; the existing same-SPK node check of §9.13 applies to a slice exactly as to any step. A trigger `trg_shared_step_edges_guard` on `spk_workflow_edges` refuses an edge whose `from_id`/`to_id` node belongs to another SPK than the row's `spk_id` and refuses a slice as a target of a cross-SPK rewrite; the service's shared composer offers only nodes of the same SPK. Each slice's `next_unlock`, `join_mode`, `split_mode` and step-node split config are its own; no header-level gate exists.
4. **One run clock; slice timestamps are its own.** `shared_steps.started_at`, `paused_at`, `pause_reason`, `worked_seconds`, `paused_seconds`, `submitted_at`, `closed_at`, `cancelled_at`, `claimed_by` are the only run clock; `shared_step_events` is the append-only log of `run_started`, `run_paused`, `run_resumed`, `run_submitted`. A slice's `opened_at`, `submitted_at` (its fulfilment), `verified_at`/`verified_by`, `attempt_no`, `return_note` and `status` are per slice; `sharedTimeRecordedOnce(sharedStep)` sums the active intervals of the header's events, and no write copies them into `step_time_events` or a slice's `worked_seconds`. Slice states never overwrite another slice: every slice write is keyed by its own `assignment_id`; only the header's derived `status` (and cached stamps) aggregates — `sharedHeaderStatus(slices, runStarted, requirementsSettled)` returns `Draft`, `In_Progress`, `Submitted` or `Closed` (R61/M6: `runStarted` is the header fact `shared_steps.started_at IS NOT NULL`, passed explicitly so a run that starts while no slice is `Open` is `In_Progress`, never `Draft`; `requirementsSettled` is true only when every `shared_step_requirements` row of the header is `Fulfilled` or `Replaced`, residual closed — a declaration `Unable` alone does not settle it): `Draft` when `runStarted` is false; `Closed` when `runStarted`, `requirementsSettled` and every connected slice is `Verified` or the slice list is empty because each slice was closed/withdrawn through a residual; `Submitted` when `runStarted`, `requirementsSettled`, every connected slice is `Submitted` or `Verified` and at least one is `Submitted` (so a slice or requirement still `Unable` keeps the header `In_Progress`); otherwise `In_Progress`. `trg_shared_step_status_guard` refuses a change out of `Closed` or `Cancelled`, a `Submitted` header with any slice not `Submitted`/`Verified`/closed or with an unsettled requirement, and a `Closed` header with any slice not `Verified` or closed through a residual or with an unsettled requirement (`slice_closed_no_work`); `Submitted` → `In_Progress` is allowed only as the verifier's Return of one slice, and that slice alone becomes `Open` shown Returned.
5. **One source warehouse, one Goods Issue per SPK.** A shared Stock header has `source_warehouse_id` non-null and an active Warehouse target before the run starts (`WAREHOUSE_REQUIRED`/`WAREHOUSE_INVALID`/`WAREHOUSE_INACTIVE`); it is frozen once `started_at` is set. `trg_shared_issue_guard` (BEFORE INSERT on `goods_issues` where `shared_step_id` is not null) requires: the header's module is `Stock` and not `Cancelled`; `warehouse_id = shared_steps.source_warehouse_id`; `assignment_id` is a slice of that header with the same `spk_id`; the acting user is allowed by the service (Warehouse Manager assigned to that warehouse in `warehouse_users` or System Admin; `WAREHOUSE_NOT_ASSIGNED`). `uq_goods_issues_shared_slice` allows at most one live non-reversal Goods Issue per slice; each SPK therefore has its own `gi_number`, its own `spk_id`/target columns/stock cards/`spk_parts`/tyres and its own cost. A reversal row (`reverses_gi_id` not null) keeps `shared_step_id NULL` and follows the ordinary reversal rules. `trg_shared_step_tyre_link` (added with the tyres schema in phase 5) allows `tyres.shared_step_id` only for a tyre Issued to that header's connected SPK slice (or created for it by a shared Part Purchase slice) and never moves a picked tyre to another SPK.
6. **Requirements and allocations never exceed their targets.** `target_qty > 0`; one requirement per `(header, SPK, SKU)` and per `(header, SKU)` for the stock destination (the two partial unique indexes). `shared_step_allocations.requirement_id` is NOT NULL in R1; trigger `trg_shared_step_allocation_guard` (deferred constraint trigger at commit, plus the service's `allocateActual`) requires: the allocation's entry and requirement belong to the same `shared_steps` row; `entry.kind = 'Purchase'`; `entry.sku = requirement.sku`; for `SPK_Slice`: `spk_id = requirement.spk_id` and `warehouse_id IS NULL`; for `Stock`: `spk_id IS NULL` and `warehouse_id` is an active Warehouse target; the header is not `Submitted`/`Closed`; the requirement is `Pending` (not `Fulfilled`/`Replaced`) and its slice is not `Submitted`/`Verified` (a Fulfilled slice is locked, `SHARED_SLICE_LOCKED`); and at commit `Σ allocations.qty` of the requirement is at most its `target_qty` and `Σ allocations.qty` of the entry is at most `entry.qty` (`ALLOCATION_EXCEEDS_TARGET`, `ENTRY_QTY_EXCEEDED`). The buyer's chosen over-target quantity is never stored: the service caps it at the remaining target and reports the excess as the derived `unallocated = entry.qty − Σ allocations.qty` (flagged for the Planner, added to no SPK cost and no receipt line). An `SPK_Slice` requirement is `Fulfilled` when `Σ allocations.qty = target_qty`; a `Stock` requirement only when `Σ posted goods_receipt_items.qty` of its allocations reaches `target_qty` (a Draft receipt leaves it `Pending`). `unable_qty` is the declared unfilled remainder (partial allowed) and requires a note; `Replaced` requires `replaced_by_kind`/`replaced_by_step_id` (or NULL for a withdrawn connection); a `Fulfilled` or `Replaced` requirement's target is immutable (trigger `trg_shared_requirement_lock_guard`). `trg_shared_step_files_guard` refuses file writes on a `Submitted`/`Closed`/`Cancelled` header and a delete of a `shared_step_files` row after the header is `Submitted`.
7. **Warehouse receipt only.** `trg_shared_receipt_item_guard` (BEFORE INSERT OR UPDATE on `goods_receipt_items` with `shared_step_allocation_id` not null) requires the receipt to be `Draft` at insertion with `goods_receipts.shared_step_id` = the allocation's header and `goods_receipts.warehouse_id` = the allocation's `warehouse_id`, and `sku`, `qty`, `unit_price` equal to the allocation's entry/requirement values; `uq_goods_receipt_items_shared_allocation` keeps one line per allocation. Only the ordinary Goods Receipt posting writes the `GR` stock card, the receiving warehouse's `warehouse_parts` and its lot (R-75); the posting of the line fulfils the Stock requirement once, and deleting a Draft receipt removes its lines and leaves the allocation awaiting receipt. A receipt with `shared_step_id` set has only shared lines and a non-shared receipt has none.
8. **Edits after Submit are fixed; audit is append-only.** `trg_shared_step_lock_guard` on `shared_step_requirements`, `shared_step_entries`, `shared_step_allocations`, `shared_step_files` refuses INSERT/UPDATE/DELETE while the header is `Submitted` or `Closed` (the verifier's Return reopens only the returned slice's correction through the service, which writes the audit; it never unlocks the header's other slices or another SPK's requirement). A `Fulfilled`/`Submitted` or `Verified` slice is locked; only a verifier's Return reopens it. `shared_step_events` is append-only (`trg_shared_step_events_append_only` refuses UPDATE/DELETE) and every accepted service action appends one row with actor, time, event and `detail` before/after; the affected SPK's `spk_workflow_events`/`audit_logs` rows are written in the same transaction. Every refusal above raises SQLSTATE 23514/23505/23503 with the matching message and the transaction rolls back — nothing is written. Lock order for every shared mutation: `shared_steps` row `FOR UPDATE`, then the slices in `spk_id` order, then requirements/entries/allocations in id order, then the ordinary module rows (stock positions in the §5.46 order for a Goods Issue or Goods Receipt posting).
9. **Module-specific guards.** A Vehicle-target DocStep slice renewal writes `document_renewals.spk_id` equal to the slice's SPK and `vehicle_document_id` of that SPK's vehicle only; a non-vehicle DocStep slice writes no `document_renewals`, `vehicle_documents` or `document_types` row and no `spks.document_cost` (existing R34 guards). `spk_services.assignment_id` and `spk_attachments.assignment_id` of a shared Mechanic Action slice equal a slice of the module's header and `spk_id` equals that slice's SPK. `spk_purchase_lines`/`spk_parts` actual lines of a shared Part Purchase slice are written only from allocations to requirements of that SPK and at the entry's binding price; Warehouse allocations write `goods_receipt_items` only. No new role, capability, approval or status enum other than `shared_step_status_t` is added.

**Shared-step executor facts for the group discussion (DEC-192, design §5.52).** A shared-step header with a slice in an SPK contributes its assigned executor `shared_steps.assignee_id` and the executor who claimed/ran it `shared_steps.claimed_by` to the SPK-phase participant rule of `REQ-DSC-003`; the slice's `assigned_to` mirrors `assignee_id` (already the rule of invariant 1) and is also read as a current assignment fact. The one run executor fact of a shared run is `claimed_by` (not a per-slice `executed_by`), and it is never cleared by reassignment or verification; the discussion resolver therefore reads the header for shared slices and reads `step_time_events` Start/Submit actors for ordinary steps and slices where `executed_by` only remembers the last submitter. This adds no column, table, status, clock or permission to the shared-step schema and changes none of the rules above.

### 9.13.3 Driver Call: tables, guards, invariants and migration (DEC-190, ADR-0008; Plan E Task 3; documentation only)

Plan E writes documentation only: no SQL migration, trigger function or application test is created here. The future TASK-326 (phase 6) migration adds `spk_targets.geofence_radius_m` with `ck_spk_targets_geofence_radius`, the `driver_call_details` table with its CHECKs and two indexes, the trail index `ix_mobilisation_location_trail_assignment`, the guard triggers below and the `assignment_modules` row `Driver_Call` (`name` Driver Call, `executor_roles = {Driver}`, `allowed_target_types = {Vehicle}`, `shareable = false`, `tracks_work_time = true`, `cost_kind` None, `condition_fields '[]'`, `ui_component` the Driver Call step screen); its `role_permissions` row `drivercall.execute` is seeded from the 2.2 matrix for the Driver (X) and the System Admin (X, RL-3). No new role, no capability other than `drivercall.execute`, and no new approval, number sequence, enum type or status value is added (`notifications.kind` and `asg_status_t` keep their existing values). TASK-327 (phase 7) adds no table: it builds the Driver mobile screens on these server actions.

**Migration note (additive; existing SPKs and targets are unaffected).**
- `ALTER TABLE spk_targets ADD COLUMN geofence_radius_m INTEGER NOT NULL DEFAULT 100, ADD CONSTRAINT ck_spk_targets_geofence_radius CHECK (geofence_radius_m BETWEEN 50 AND 1000);` — existing Warehouse, Pool and Workshop targets receive the default 100; only a Workshop target's value is used (it prefills `step_config.geofenceRadiusM`); no other column is rewritten and no target becomes inactive.
- No existing `spk_assignments` row becomes a `Driver_Call` step; `driver_call_details` starts empty; existing `mobilisation_location_trail` rows (Mobilisasi) are untouched; `ix_mobilisation_location_trail_assignment` and the new indexes are additive. The module row, its `role_permissions` grant and the `Driver_Call` registry contract are new rows only.
- Rollback (only after no Driver_Call step exists): drop the guard triggers and functions, drop `driver_call_details` (and its indexes), drop `ix_mobilisation_location_trail_assignment`, drop `ck_spk_targets_geofence_radius` and the column, delete the `Driver_Call` module row and its `drivercall.execute` grants. No Mobilisasi or other step data is lost. As with every documentation plan, this text is the forward contract for TASK-326; Plan E writes no SQL.

**Invariants (service layer first, database guard second).**

1. **Only a `Driver_Call` assignment has details.** `driver_call_detail_guard()` (BEFORE INSERT OR UPDATE ON `driver_call_details`): the assignment exists with `module = 'Driver_Call'` and `shared_step_id IS NULL` (`DRIVER_CALL_INVALID_ASSIGNMENT`); `workshop_id` names an `spk_targets` row of kind `Workshop` with a non-blank Address and both `lat`/`lng` set and in range (`DRIVER_CALL_WORKSHOP_INVALID`). Active is not required here, so an existing step keeps resolving a deactivated Workshop target; the service allows choosing or moving to only an active Workshop target. The row is created in the same transaction as the first Accept or Reject (or a config edit before them); no row is created for another module, and a DELETE is refused (history stays in `audit_logs`; BR-10).
2. **Radius and destination are snapshotted at Start and frozen while the attempt runs.** `geofence_radius_m` is NULL before the first Start and 50..1000 once set (`ck_dcd_radius`, `ck_dcd_radius_at_start`). At every Start `driver_call_start_guard()` requires `workshop_id` = `step_config.workshopTargetId` and `geofence_radius_m` = the integer `step_config.geofenceRadiusM` (50..1000; `DRIVER_CALL_CONFIG_INVALID` otherwise), so the evaluation of an attempt never changes when the Workshop target or the step config is edited later. `driver_call_detail_guard()` refuses an UPDATE of `workshop_id` or `geofence_radius_m` while the assignment status is `In_Progress`, `Submitted` or `Verified`/`Skipped` (`DRIVER_CALL_CONFIG_LOCKED`); the service allows a config edit only while the step is `Open`, not accepted and never started, clears a live decline and audits it (`driver_call.config_changed`). A later attempt after a Return may snapshot a new radius from the edited config at its own Start.
3. **Acceptance and decline facts are paired and exclusive.** `ck_dcd_accept` and `ck_dcd_decline` keep each triple all-or-nothing, `ck_dcd_decline_reason` requires a non-blank reason, `ck_dcd_reschedule` allows a preferred day/note only with a live decline, and `ck_dcd_one_answer` forbids a live acceptance and a live decline at once. The service writes a reset that clears both groups (with the reschedule request) in ONE UPDATE, then a new Accept or Reject; Accept while a decline stands is refused `DRIVER_CALL_DECLINED`, Reject or a second Accept while a live acceptance exists is refused `DRIVER_CALL_ALREADY_ACCEPTED`, and both are refused with no `spk_schedule` row (`DRIVER_CALL_WAITING_SCHEDULE`). `accepted_for_day` is set to the current `spk_schedule.planned_date` at Accept (never to a typed date); a pair is live only while `accepted_for_day = spk_schedule.planned_date`, and a stale pair (for example read before a lazy cleanup) is treated as not accepted. Accept, Reject, reset, Pause and Resume all work with `geofence_radius_m` and `started_at` NULL, which the CHECKs permit.
4. **Start work guard.** `driver_call_start_guard()` (BEFORE UPDATE ON `driver_call_details` WHEN `NEW.started_at IS DISTINCT FROM OLD.started_at`): a non-null `NEW.started_at` requires `NEW.started_by IS NOT NULL`, `NEW.accepted_at IS NOT NULL` and `NEW.accepted_for_day IS NOT NULL` (`DRIVER_CALL_NOT_ACCEPTED`), `EXISTS (SELECT 1 FROM spk_schedule s JOIN spk_assignments a ON a.spk_id = s.spk_id WHERE a.id = NEW.assignment_id AND s.planned_date = NEW.accepted_for_day)` (`DRIVER_CALL_DAY_CHANGED`), and the destination/radius match of invariant 2. It deliberately does **not** require `spk_schedule.is_missed = false`: a card that was missed and rolled forward starts on its new day after a fresh acceptance (R-51), otherwise the rolled-over driver could never start. The service checks, before that write: assignment status `Open` (`DRIVER_CALL_INVALID_STATE` otherwise), the actor holds `drivercall.execute` and is the assignee when set or an eligible Driver (or the System Admin under RL-3) (`DRIVER_CALL_NOT_ASSIGNEE`), `todayWib()` — the server's date in Asia/Jakarta — equals `spk_schedule.planned_date` (`DRIVER_CALL_NOT_PLANNED_DAY`), a schedule row exists (`DRIVER_CALL_WAITING_SCHEDULE`) and no live decline exists. Transaction order: lock the schedule row `FOR SHARE`, lock the assignment, update `driver_call_details` (`started_by`, `started_at = now()`, `workshop_id`, `geofence_radius_m`, `paused_total_seconds = 0` for the new attempt), append the `step_time_events` Start and `audit_logs` `driver_call.start`, then set `spk_assignments.started_at`, `executed_by` and `status = 'In_Progress'`. Accepting alone writes none of this: status stays `Open`, `started_at` NULL, no time event, no trail point.
5. **Submit guard and the two methods.** `driver_call_submit_guard()` (BEFORE UPDATE ON `driver_call_details` WHEN `NEW.arrived_at IS DISTINCT FROM OLD.arrived_at`): a non-null `NEW.arrived_at` requires `NEW.started_at IS NOT NULL` (`ck_dcd_submit_needs_start`) and the assignment status `In_Progress` (`DRIVER_CALL_INVALID_STATE`); the service writes the details, the `step_time_events` Submit and the audit row before moving `spk_assignments.status` to `Submitted`, and a retry or second submit finds the assignment already `Submitted`/`Verified` and returns the recorded method without writing. Auto (`submitted_method = 'Auto_Geofence'`) requires `auto_submitted = true`, `arrived_at`, `arrival_lat` and `arrival_lng` present (`ck_dcd_auto_submit`); Manual has `auto_submitted = false` and the arrival lat/lng optional (`ck_dcd_arrival_pair`, position NULL without GPS). `ck_dcd_method_pair`, `ck_dcd_method_auto` and `ck_dcd_submit_needs_start` keep method/time/auto consistent. The server computes the distance: only when the step is `In Progress` and not paused and `distance_m <= driver_call_details.geofence_radius_m` does it set `Auto_Geofence` with the validated point and `arrived_at = now()`; a manual submit is always allowed while In Progress and not paused, outside the geofence or with no position, with `arrived_at = now()`. `paused_total_seconds` is updated on each Pause/Resume and at Submit equals the paused seconds of the current attempt in `step_time_events`; the clock events stay in `step_time_events`, not in the details row.
6. **Submitted facts are fixed; acceptance reset works in every status.** `driver_call_detail_guard()` refuses any UPDATE of `arrived_at`, `arrival_lat`, `arrival_lng`, `arrival_accuracy_m`, `auto_submitted` or `submitted_method` while the assignment is `Submitted`, `Verified` or `Skipped`; a verifier's Return first reopens the assignment (`status = 'Open'`, SM-STEP) in the same transaction, and the prior submit facts stay until the next attempt's submission overwrites them (history: `audit_logs` and `step_time_events`). A schedule move/Missed reset IS allowed on an `In Progress` row: it updates only the acceptance/decline/reschedule fields, leaves `started_at`, `geofence_radius_m`, `paused_total_seconds`, the submit facts, `status` and every trail row untouched, so the running attempt finishes normally. Reassignment clears only the acceptance/decline fields. A new Start after a Return sets a new `started_at`, `started_by` and `paused_total_seconds = 0` and refreshes the radius snapshot; `ck_dcd_radius_at_start`, `ck_dcd_start_pair` and `ck_dcd_submit_needs_start` still hold.
7. **Trail only while In Progress and not paused.** `trg_step_trail_guard()` (BEFORE INSERT ON `mobilisation_location_trail`) requires the referenced assignment's status to be `In_Progress`, `NEW.attempt_no = spk_assignments.attempt_no`, and the last clock event of that attempt not `Pause` (`DRIVER_CALL_TRAIL_NOT_IN_PROGRESS`); for a `Driver_Call` step it also requires a `driver_call_details` row with `started_at IS NOT NULL`. For Mobilisasi this only puts into the database the rule `REQ-MBL-005` already states (the trail is accepted only between Start and Submit, and Pause stops it); no Mobilisasi requirement changes. `mobilisation_location_trail` stays append-only (the existing `refuse_change_of_append_only()`), and Submit stops the points because the status leaves In Progress. **Access log and privacy:** every read of the trail or the arrival position by a Planner or System Admin writes one append-only `audit_logs` row (entity `spk_assignment`, entity_id the assignment, action `driver_call.trail_viewed`, `user_id` the viewer, `at` the time, `after` JSONB `{ "attemptNo": n }` only). No `audit_logs` row — including `driver_call.arrival_geofence`, `driver_call.auto_submit` and `driver_call.manual_submit` — stores `lat`, `lng` or a trail point in `before`/`after`; those rows carry the method, server time, distance and result only, because `audit_logs` is readable by more roles than the Planner/System Admin trail rule allows (RSK-09, R-77). The SPK document, invoice and report writers never read `mobilisation_location_trail`, `driver_call_details.arrival_lat`, `arrival_lng` or the arrival distance.
8. **Reset on a schedule change and on reassignment.** The schedule move, the daily Missed roll-forward and the step reassign each call one service function `resetDriverCallAcceptance(assignmentId, actor, oldDay, newDay, reason)` in their own transaction: lock the `spk_schedule` row (the mover already holds it `FOR UPDATE`), lock the SPK's Driver Call assignments in `sequence_no` order and their details rows, clear `accepted_by`, `accepted_at`, `accepted_for_day`, `declined_by`, `declined_at`, `declined_for_day`, `decline_reason`, `reschedule_preferred_date` and `reschedule_note` in ONE UPDATE per row, write one `audit_logs` row `driver_call.acceptance_reset` with actor (the Planner user, or NULL/System for the daily job), old and new day and `reason` (`moved` | `missed` | `reassigned`), and enqueue at most one `Schedule` notice per eligible Driver recipient with the dedupe key for the new planned day — none while the step is not `Open` and none when there is no schedule row. A reset never changes `spk_assignments.status`, `started_at`, `worked_seconds`, `paused_seconds`, a clock event or a trail row (BR-13). After the transaction commits no `accepted_for_day` points at an old day; a stale pair is also treated as not accepted on read. Reassignment (`step.assign`) also notifies the new Driver under the existing assignment notice.
9. **Notifications, audit, locking and refusals.** Driver Call notices use the existing `notifications` table and kinds (`Schedule` for placement/move/Missed; `Step` for reject/assign/submit; the `kind` CHECK is unchanged); `UNIQUE (user_id, dedupe_key)` with the keys of `specs/design.md` §5.50 gives one notice per recipient and event. Every driver action appends one `audit_logs` row (`driver_call.accept`, `.reject`, `.acceptance_reset`, `.config_changed`, `.start`, `.pause`, `.resume`, `.arrival_geofence` or `.auto_submit`, `.manual_submit`, `.return`, `.verify`, `.trail_viewed`) with the actor, role, time and JSONB before/after that holds state fields, method, distance and timings but never coordinates or trail points; `step_time_events` keeps the clock events (`Start`, `Pause`, `Resume`, `Submit`, `Return`, `Verify`). A System Admin on-behalf action records `user_id` = the System Admin with an `onBehalfOf` flag in the audit; it creates no new role and still cannot verify its own submission while Live (BR-03). Lock order for every Driver Call action and for the schedule/reset call: `spk_schedule` row (`FOR SHARE` by Accept, Reject, Start, Pause, Resume, location and manual submit; `FOR UPDATE` by the move and the daily job) → `spk_assignments` row → `driver_call_details` row → `spk_targets` read for the Workshop geopoint → append events and notifications. Two concurrent submits (auto against manual, or two taps) yield one Submit event, one method, one audit row; the loser reads the recorded result and writes nothing. Every refusal of this section (`DRIVER_CALL_*`, `DECLINE_REASON_REQUIRED`, `MODULE_TARGET_NOT_ALLOWED`, `MODULE_NOT_SHAREABLE`) raises its SQLSTATE/message and rolls back; nothing is written.

### 9.13.4 Stock Opname via SPK: tables, guards, invariants and migration (DEC-191, ADR-0009; Plan F Task 3; documentation only)

Plan F writes documentation only: no SQL migration, trigger function or application test is created here. This subsection is the forward contract for TASK-328's own migration (its number is assigned when it is written; it runs after TASK-321's `0026` and TASK-322's `0027` and depends on their `warehouse_id` columns). It adds the enum `approval_route_t`, the route columns, CHECKs and indexes on `stock_adjustments` and `stock_adjustment_items` (canonical DDL in §9.8 above), the guard triggers below (including the R58 route-aware `stock_adjustment_variance_guard()` pair that replaces the unconditional variance CHECK) and the `assignment_modules` row `Stock_Opname` (`name` Stock Opname, `executor_roles = {Warehouse_Manager}`, `allowed_target_types = {Warehouse}`, `shareable = false`, `tracks_work_time = false`, `cost_kind` None, `condition_fields '[]'`, `ui_component` `StockOpnameSPK`). No new role, no new capability code and no `role_permissions` row: the executor uses the existing `inventory.manage` (and the `warehouse_users` data scope), the verifier `step.verify` and the approver the existing SPK completion decision. No new opname line table is created: `stock_adjustment_items` is the only line table and no second stock-opname entity exists.

**Migration note (additive; the standalone route, opening balances and existing rows are unaffected).**
- `CREATE TYPE approval_route_t AS ENUM ('Standalone','SPK');`
- `stock_adjustments`: add `approval_route approval_route_t NOT NULL DEFAULT 'Standalone'`, `spk_id BIGINT REFERENCES spks(id)`, `assignment_id BIGINT REFERENCES spk_assignments(id) ON DELETE SET NULL`, `counted_at TIMESTAMP`; `ALTER COLUMN counted_by DROP NOT NULL`; widen `status` from `VARCHAR(16)` to `VARCHAR(24)` and replace its CHECK with `('Draft','Pending_Approval','Approved','Pending_SPK_Completion','Cancelled')`; add the four constraints `ck_stock_adjustments_route`, `ck_stock_adjustments_counted_by`, `ck_stock_adjustments_spk_state`, `ck_stock_adjustments_spk_approved_by` and keep `CHECK (status <> 'Approved' OR approved_at IS NOT NULL)`.
- `stock_adjustment_items`: `ALTER COLUMN physical_qty DROP NOT NULL`; add `is_counted BOOLEAN NOT NULL DEFAULT true`; add `ck_sai_counted_qty` and `ck_sai_uncounted_blank`; keep the generated `variance`. **R58: drop the existing unconditional variance CHECK** (the pre-DEC-191 table constraint that required `reason_code` and a non-blank `explanation` whenever `unit_cost IS NULL` and `physical_qty <> system_qty`; every SPK-route row has `unit_cost NULL`, so that constraint would reject every non-zero blind save and every reveal before the reasons are entered) and replace it with the route-aware trigger function `stock_adjustment_variance_guard()`: `trg_stock_adjustment_items_variance` (BEFORE INSERT OR UPDATE ON `stock_adjustment_items`) and `trg_stock_adjustments_variance` (BEFORE UPDATE OF status ON `stock_adjustments`, for the finish and approval transitions). The constraint is located and dropped by its PostgreSQL-generated name resolved from `pg_constraint` for `stock_adjustment_items` (the single pre-DEC-191 variance CHECK; no other CHECK is dropped). Standalone and Opening rows keep the old rule unchanged through the trigger; the rule and its tests are in invariants 2 and 4 below.
- Indexes `uq_stock_adjustments_spk_assignment (assignment_id) WHERE approval_route = 'SPK' AND assignment_id IS NOT NULL`, `ix_stock_adjustments_spk (spk_id) WHERE spk_id IS NOT NULL`, `ix_stock_adjustments_route_status (approval_route, status)`; triggers and functions `stock_adjustment_spk_guard()`, `stock_adjustment_item_spk_guard()` and `stock_adjustment_variance_guard()` (with `trg_stock_adjustment_items_variance` on `stock_adjustment_items` and `trg_stock_adjustments_variance` on `stock_adjustments`); the `Stock_Opname` module row above.
- **Existing rows:** every existing `stock_adjustments` row (standalone stock opnames and opening balances) receives `approval_route = 'Standalone'`, `spk_id` NULL, `assignment_id` NULL, `counted_at` NULL and keeps its status, `counted_by`, `approved_by`, `approved_at`, `self_approved`, `returned_reason`; every existing `stock_adjustment_items` row keeps its values with `is_counted = true` and its non-null `physical_qty`; every existing `tyre_counts` row is untouched. No existing row can become SPK route (no SPK-route step existed). No existing requirement or behaviour of the standalone route changes.
- **Rollback** (only when no SPK-route `stock_adjustments` row exists): drop the four triggers and their functions (`stock_adjustment_spk_guard`, `stock_adjustment_item_spk_guard`, `stock_adjustment_variance_guard` with its two triggers) and the three indexes, delete the `Stock_Opname` module row, drop the added constraints and columns, restore `status VARCHAR(16)` and its three-value CHECK, restore `physical_qty NOT NULL` and `counted_by NOT NULL`, and restore the pre-DEC-191 unconditional variance CHECK on `stock_adjustment_items` (all existing rows satisfy it again). Plan F executes no SQL.

**Invariants (service layer first, database guard second).**

1. **One route per opname; the SPK route is linked to exactly one Stock_Opname assignment.** `ck_stock_adjustments_route`: `approval_route = 'Standalone'` → `spk_id`, `assignment_id`, `counted_at` NULL and `kind = 'Opening'` or `status IN ('Draft','Pending_Approval','Approved')`; `approval_route = 'SPK'` → `kind = 'Opname'`, `spk_id` NOT NULL, `status IN ('Draft','Pending_SPK_Completion','Approved','Cancelled')` and `assignment_id` NOT NULL except on a `Cancelled` row whose step was removed (`assignment_id` becomes NULL through `ON DELETE SET NULL` after the service has cancelled the row with reason `step_removed`; `spk_id` and the audit keep the history) — `Pending_Approval` is never an SPK-route status. `stock_adjustment_spk_guard()` (BEFORE INSERT OR UPDATE ON `stock_adjustments`) on an SPK-route row also requires: `spks.target_type = 'Warehouse'` and `warehouse_id = spks.target_id` (`STOCK_OPNAME_WAREHOUSE_INVALID`); the assignment exists with `module = 'Stock_Opname'`, `shared_step_id IS NULL` and `assignment.spk_id = NEW.spk_id` (`STOCK_OPNAME_INVALID_ASSIGNMENT`); `status` is a declared route status; and `counted_by`, when present, is a user holding the Warehouse Manager role assigned to that warehouse in `warehouse_users` or the System Admin (on-behalf). `warehouse_target_guard()` (TASK-321) keeps `warehouse_id` a Warehouse target and active at insert. `uq_stock_adjustments_spk_assignment` (partial: `assignment_id IS NOT NULL`) enforces one SPK-route opname per assignment; `approval_route`, `kind`, `sa_number`, `spk_id`, `warehouse_id`, `adjustment_date` and `rack_filter` never change after INSERT on the SPK route, and `assignment_id` changes only from non-null to NULL on the `Draft` → `Cancelled` step-removal transition (it is never given another assignment id: a new Stock_Opname step gets a new opname row). A standalone row is never given `spk_id`/`assignment_id`/`counted_at`, and an SPK-route row never loses its link.
2. **The route status machine (SM-SA SPK branch; §5.51).** `stock_adjustment_spk_guard()` allows an SPK-route row only through these transitions and refuses every other UPDATE:

   | From | To | Permitted only when |
   | --- | --- | --- |
   | (INSERT) | `Draft` | `counted_by`, `counted_at`, `approved_by`, `approved_at`, `returned_reason` all NULL and `self_approved = false`; created when the `Stock_Opname` step opens |
   | `Draft` | `Draft` | the reveal only: `counted_at` and `counted_by` go NULL → non-null TOGETHER, both set to the acting revealer (R59); a blind count save while `counted_at IS NULL` claims/enters the step and writes nothing on the opname row (`counted_by` stays NULL), and a revealed Draft awaiting reasons changes only through item updates; no other column changes on the parent |
   | `Draft` | `Pending_SPK_Completion` | the finish, by the same user as `counted_by` (R59: the service refuses any other actor `STOCK_OPNAME_NOT_REVEALER` before the write; the trigger requires `NEW.counted_by IS NOT DISTINCT FROM OLD.counted_by`): `counted_at` and `counted_by` stay non-null and `counted_by` is NOT overwritten, `returned_reason` set to NULL, `approved_by`/`approved_at` NULL, `self_approved = false`, and no counted non-zero-variance item lacks its reason code or non-blank note (`stock_adjustment_variance_guard`) |
   | `Pending_SPK_Completion` | `Draft` | the verifier's Return: `counted_at` AND `counted_by` become NULL (the fresh reveal sets the new revealer, R59), `returned_reason` becomes a non-blank note, `approved_by`/`approved_at` stay NULL; in the same transaction the parent row is updated first and then every item's `reason_code`/`explanation` is cleared while the parent is Draft (saved counts kept); no posting |
   | `Pending_SPK_Completion` | `Approved` | the T13 posting: `approved_by` NOT NULL (the completion approver), `approved_at` NOT NULL, `self_approved` set by the DEC-133 rule, `returned_reason` NULL, `counted_at`/`counted_by` unchanged; only inside the successful T13 transaction after the ledger writes |
   | `Draft` or `Pending_SPK_Completion` | `Cancelled` | SPK cancellation (T15), step removal while `Draft` with `counted_at` NULL, or Optional skip while unrevealed; `approved_by`/`approved_at` stay NULL; the row is final, posts no stock and is exempt from the variance rule (a revealed Draft cancelled before its reasons were entered is allowed) |
   | `Approved` or `Cancelled` | any | refused (both are final; an approval retry reads the recorded result and writes nothing) |

   Any other status change, a change of a frozen column, or an UPDATE/DELETE of an `Approved` or `Cancelled` row is refused (SQLSTATE 23514 with the `STOCK_OPNAME_*` message of §5.51). The service performs the same checks before the write; the trigger is the last line of defence.
3. **Revealer, same-user finish and anti-self-approval (R59).** `counted_by` is NULL on an SPK-route Draft row until the reveal; a blind save/claim does not set it. The reveal (`submitStockOpnameCount`) locks the assignment and opname, locks the target warehouse's `warehouse_parts` rows in SKU order, writes `system_qty = warehouse_parts.stock_qty` (0 when absent), sets `counted_at` and `counted_by = actor` together, and freezes the item quantities from that moment. `counted_by` is the revealer of the current revealed count and the finish never overwrites it (the `Draft` → `Pending_SPK_Completion` trigger requires `counted_by` unchanged). `recordStockOpnameReasons` and `finishStockOpnameCount` SHALL be performed by that same revealer: the service refuses any other actor with `STOCK_OPNAME_NOT_REVEALER` (403) and writes nothing — there is no handoff of a revealed count. A verifier's Return clears `counted_at` and `counted_by` together with the status change; the fresh reveal sets `counted_by` to the new revealer, who alone may record its reasons and finish. `stock_opname.spk_posted` and `approved_by` carry the completion approver; the service check `stockOpnameSelfApproval(approver, countedBy, revealerIds, mode)` refuses in Live when the approver is the current `counted_by` OR any earlier revealer of that opname (the actors of its append-only `stock_opname.spk_count_submitted` rows), with `STOCK_OPNAME_SELF_APPROVAL` (403, System Admin included), and sets `self_approved = true` only for a revealer's own approval in Setup mode (DEC-133 — the existing exception unchanged). The `ck_stock_adjustments_spk_state` CHECK keeps `Pending_SPK_Completion`/`Approved` paired with non-null `counted_at` and `counted_by`, and `ck_stock_adjustments_spk_approved_by` requires `approved_by` on an SPK-route `Approved` row; `ck_stock_adjustments_counted_by` keeps `counted_by` NOT NULL on the standalone route. A GR correction's quantity-change lock (DEC-177 (9)) and the part deactivation lock (REQ-INV-003) read the SPK-route opname as pending while its status is `Draft` or `Pending_SPK_Completion` (every selected item row counts), and treat `Approved`/`Cancelled` as no longer pending.
4. **The line rows are the selected parts; `Not_Counted` is never zero.** When the step opens the service inserts exactly one `stock_adjustment_items` row per SKU in `step_config.partSkus` (unique SKU through `UNIQUE (stock_adjustment_id, sku)`), with `warehouse_id = stock_adjustments.warehouse_id`, `system_qty` a placeholder snapshot, `physical_qty` NULL, `is_counted = false`, `reason_code`/`explanation`/`unit_cost`/`rack_location` NULL. `stock_adjustment_item_spk_guard()` (BEFORE INSERT OR UPDATE OR DELETE ON `stock_adjustment_items`; for `NEW.stock_adjustment_id`/`OLD.stock_adjustment_id` an SPK-route parent): an INSERT is allowed only while the parent is `Draft` with `counted_at IS NULL`, only for a SKU in that assignment's `step_config.partSkus`, as a `Not_Counted` row with `physical_qty`/`variance`/`reason_code`/`explanation`/`unit_cost`/`rack_location` NULL and `warehouse_id` = the parent's `warehouse_id`; a DELETE is allowed only while the parent is `Draft` with `counted_at IS NULL` (an approved revision that removes a SKU); `stock_adjustment_id`, `warehouse_id`, `sku`, `unit_cost`, `rack_location` never change. While the parent is `Draft` and `counted_at IS NULL` (blind): an UPDATE may set `physical_qty` (≥ 0; whole for `pcs`/`set`) on a counted row (`is_counted = true`) and may set `is_counted` true/false with its physical value, but `reason_code`/`explanation` MUST be NULL after the update (a non-zero variance against the placeholder `system_qty` is allowed here, which is why the old unconditional CHECK is gone, R58); the Return's clearing update (reasons non-null → NULL after the parent has become Draft with `counted_at` NULL, every other item column unchanged) passes this same NEW-row rule. While the parent is `Draft` and `counted_at IS NOT NULL` (revealed): `system_qty`, `physical_qty` and `is_counted` are frozen; only `reason_code` and `explanation` may change, and only on a counted row with `variance <> 0`; a recorded reason is always paired with a non-blank note (both set together by `recordStockOpnameReasons`), but a counted non-zero-variance row MAY still have both NULL while the parent is Draft — the reveal creates exactly that state (R58) — and the finish refuses `STOCK_OPNAME_REASON_REQUIRED` until both are present; a counted row with variance 0 must have `reason_code` and `explanation` NULL (`STOCK_OPNAME_ZERO_VARIANCE_REASON`), and a `Not_Counted` row always has `physical_qty`, `variance`, `reason_code` and `explanation` NULL (`STOCK_OPNAME_NOT_COUNTED_ENTRY`). While the parent is `Pending_SPK_Completion`, `Approved` or `Cancelled`: no INSERT, UPDATE or DELETE is permitted. On the Return (`Pending_SPK_Completion` → `Draft`, `counted_at` → NULL) the service clears every item's `reason_code` and `explanation` in the same transaction and keeps `physical_qty`/`is_counted` for correction; the next reveal overwrites `system_qty` and lets `variance` recompute. The table CHECKs enforce only the route-blind shape: `ck_sai_counted_qty` (`is_counted = true` ⇔ `physical_qty IS NOT NULL`) and `ck_sai_uncounted_blank` (a `Not_Counted` row has no reason, note, unit cost or rack). **The variance rule (R58) is the route-aware trigger pair `stock_adjustment_variance_guard()`** (DDL comment in §9.8; it replaces the dropped unconditional variance CHECK): for a Standalone/Opening parent it applies the pre-DEC-191 rule `unit_cost IS NOT NULL OR physical_qty = system_qty OR (reason_code IS NOT NULL AND length(trim(coalesce(explanation, ''))) > 0)` unchanged (a NULL physical passes it, and a Not_Counted row is governed by `ck_sai_uncounted_blank`); for an SPK-route parent a `Not_Counted`/NULL-physical row is exempt, a counted non-zero variance MAY have `reason_code`/`explanation` NULL while the parent is `Draft` (blind saves after a non-zero physical entry, the reveal that writes `system_qty`/`variance` while reasons are still absent, and reasons entry), and in `Pending_SPK_Completion` or `Approved` it MUST have `reason_code` NOT NULL and a non-blank `explanation` — else SQLSTATE 23514 with message `STOCK_OPNAME_REASON_REQUIRED` naming the SKU; a `Cancelled` SPK-route opname posts nothing and is exempt. The parent-side `trg_stock_adjustments_variance` runs the same check BEFORE UPDATE OF status whenever the new status is `Pending_SPK_Completion` or `Approved`, so the finish (Draft → Pending_SPK_Completion) and the T13 approval cannot commit while any counted non-zero-variance row is unexplained; the service performs the same finish check first and returns 422 with the row errors. The item triggers are BEFORE INSERT OR UPDATE; on a Return the parent status/Draft write happens before the item reasons are cleared (invariant 7). The standalone route keeps its existing rows (always `is_counted = true`), its reason rule and behaviour unchanged; an SPK-route row can never hold `unit_cost` or `rack_location` (opening only).
5. **Blind-count exposure rule (service/query level; no column reaches the executor's DTO before `counted_at`).** Before `stock_adjustments.counted_at` is set, the executor's reads and writes use `BlindCountView` only: step/SPK ids and title, instructions, the selected rows' `sku`, part name, unit, the executor's own saved `physical_qty`/`is_counted` and status. No query feeding that view selects `stock_adjustment_items.system_qty`, `variance`, any `warehouse_parts` stock/average/reorder column or any computed difference; `stock_adjustments`/`stock_adjustment_items` rows are never returned raw to the executor before the reveal. Validation error responses carry field messages, never a system quantity or variance. After `counted_at` the executor's own read returns the revealed view (`system_qty`, `variance`, reason state, counted/uncounted summary); the Planner/System Admin verify read returns the same full result; before the reveal their read shows configuration and progress only. The Warehouse Manager's ordinary Inventory views (stock balances, cards) are outside this rule and unchanged. The audit events written before the reveal (`spk_created`, `spk_count_saved`, `spk_count_submitted`) carry no system quantity or variance text.
6. **Posting happens only in the T13 completion approval transaction, once, at the SPK's target warehouse.** `stockOpnamePostOnCompletion(trx, spkId, approver, mode)` is called inside `approveCompletion` (T13, §5.34) after the existing completion guards and before the completion commit, in this lock order (extends §5.46): `spks` row `FOR UPDATE` → the `spk_approvals` completion decision → the SPK's `spk_assignments` in `id` order → each `Stock_Opname` assignment's `stock_adjustments` row `FOR UPDATE` → its `stock_adjustment_items` in `sku` order → the target warehouse's `warehouse_parts` rows in `sku` order → that warehouse's `stock_lots` in `(sku, id)` order → `app_settings` (`system_mode` `FOR SHARE` for the low-stock rule) → `notifications`/`notification_deliveries`. The opname must be `Pending_SPK_Completion` with `warehouse_id` = `spks.target_id` and `spks.target_type = 'Warehouse'`. In Live mode an approver who is the current `counted_by` or any earlier revealer of the opname (an actor of its append-only `stock_opname.spk_count_submitted` rows, R59) refuses the whole T13 (`STOCK_OPNAME_SELF_APPROVAL`, 403) with nothing written; in Setup mode a revealer's approval is allowed and `self_approved = true`. The opname becomes `Approved` (`approved_by`, `approved_at`); for each item row with `is_counted = true` and `variance <> 0`, in SKU order, the existing opname posting of TX-07 runs: add the variance to that warehouse's `warehouse_parts.stock_qty` as it is now (not the counted physical quantity), refuse below zero or a surplus of a part with no cost in that warehouse (whole T13 rolls back, opname stays `Pending_SPK_Completion`, SPK stays `Pending_Verification`), write one `stock_cards` row per adjusted line with `transaction_type = 'SA'`, `reference_doc_id = sa_number`, `spk_id` = the SPK, `warehouse_id` = that warehouse, `vehicle_id` NULL, the current unit cost and average cost, `qty_in = variance` when positive or `qty_out = −variance` when negative, `balance_after`; take a shortage from that warehouse's oldest lots and put a surplus in a new lot of that warehouse with `stock_adjustment_item_id` = the line (TX-25). A zero-variance counted row and a `Not_Counted` row write no card and no lot movement. Each negative `SA` card runs the existing per-warehouse Low Stock rule (§5.42, §9.13 / TX-25 text in §5.46): one notice per negative card keyed `low-stock:card:<stock card id>` when the warehouse/SKU is at or below its reorder point (active part and in Live mode only). No other warehouse is read for stock or changed. `stock_opname.spk_posted` is appended with the approver, `self_approved`, the SA card ids and the counted/uncounted summary. A retry of T13 with the same Idempotency-Key returns the stored answer; a second completion decision on the Completed SPK finds the opname `Approved` and writes no card, lot, notice or audit row; an opname `Cancelled` posts nothing; a `Draft` opname on an active step refuses completion `STOCK_OPNAME_NOT_SUBMITTED` (409) before any stamp. Approving a standalone opname (TX-07, Warehouse tab) never reads an SPK-route row and T13 never reads a standalone row.
7. **Cancellation, rejection, Return, removal and skip.** T15 `cancelSpk` calls `stockOpnameOnSpkCancelled(trx, spkId, actor)`: each SPK-route opname of the SPK still `Draft` or `Pending_SPK_Completion` becomes `Cancelled` (`stock_opname.spk_cancelled`, reason `spk_cancelled`), the item rows freeze, no card, lot or notice is written; `Approved` and already `Cancelled` rows stay as they are. T14 completion rejection writes nothing to the opname (it stays `Pending_SPK_Completion`, SPK stays `Pending_Verification`, a later T13 may still post once). A verifier's Return with a note moves `Pending_SPK_Completion` → `Draft`, clears `counted_at` and `counted_by` (R59), sets `returned_reason` to the note, and then clears the item reasons in the same transaction (parent row first, then its items, as invariant 4 requires): it posts nothing and the next reveal — by whichever eligible Warehouse Manager performs it — sets `counted_at`/`counted_by` to that new revealer and the finish is by that same user, who sets `Pending_SPK_Completion` again. **Removal of the step** is allowed only while its opname is `Draft` with `counted_at IS NULL` (a Draft-SPK edit or an approved revision of an Open, unrevealed step; removing a revealed or submitted/verified step is refused by the ordinary revision rules, REQ-CR-008): the handler `stockOpnameOnStepRemoved(trx, assignmentId, actor)` sets the opname `Cancelled` with reason `step_removed` and writes the audit row before the assignment row is deleted; the FK `ON DELETE SET NULL` then makes `assignment_id` NULL on that Cancelled row (the only case where `assignment_id` is NULL on the SPK route; `spk_id`, `sa_number`, the item rows and the audit keep the history and the row is outside the partial unique index). An SPK cancellation or an Optional skip keeps the non-null `assignment_id`. **Optional skip** (`REQ-ENG-009`) calls `stockOpnameOnStepSkipped`: a `Draft` opname with `counted_at IS NULL` becomes `Cancelled` with reason `step_skipped`; a revealed or submitted opname cannot be skipped (the ordinary skip rule refuses a started step). T4 creation rejection happens before any step opens, so no opname row exists. No path other than a successful T13 writes a `stock_cards` or `stock_lots` row for an SPK-route opname.
8. **The standalone queue, its decisions and T13 read disjoint routes.** The standalone queue queries — the Approvals Warehouse tab list, its tab count/badge, the dashboard "Needs my action" count and the History of count decisions — add `AND approval_route = 'Standalone'` (with tyre counts as before), so an SPK-route row (`approval_route = 'SPK'`, any status) never appears in them or in `StockOpnameApproval`. The standalone approve, reject and submit-for-approval services refuse a row whose `approval_route <> 'Standalone'` or whose `kind <> 'Opname'` with `STOCK_OPNAME_NOT_STANDALONE` (409) and write nothing, whatever the caller's `count.approve`; a standalone row has `spk_id`, `assignment_id`, `counted_at` NULL and is never read by `stockOpnamePostOnCompletion`, which selects only `stock_adjustments` rows with `approval_route = 'SPK'` and `assignment_id` equal to a `Stock_Opname` assignment of the SPK being completed. `count.approve` does not guard the T13 completion approval (the existing SPK completion capability does) and holding it alone gives no right to approve an SPK-route opname. One row belongs to exactly one route and one approval path, so no variance can be approved or posted by both; the unique partial index plus the guard `ck_stock_adjustments_route` make the route immutable. Existing standalone behaviour (`Draft` → `Pending_Approval` → `Approved`, reject → `Draft` with `returned_reason`) is untouched.
9. **Audit, notifications and name checks.** Every SPK-route transition appends one `audit_logs` row with entity `stock_adjustment`, entity_id the opname id, actor, server time and before/after status: `stock_opname.spk_created` (row created when the step opens; sa_number, warehouse), `stock_opname.spk_count_saved` (first save/claim and a blind save that changes a count; counted count only), `stock_opname.spk_count_submitted` (reveal; counted/uncounted counts, actor), `stock_opname.spk_reason_recorded` (rows and reason codes, no system quantity needed in the text), `stock_opname.spk_submitted` (finish; step Submitted), `stock_opname.spk_returned` (verifier Return; note in the audit and `returned_reason`), `stock_opname.spk_verified` (verify; posts nothing), `stock_opname.spk_posted` (completion approval; approver, `self_approved`, opname `Approved`, SA card ids, counted/uncounted summary, low-stock notice ids), `stock_opname.spk_cancelled` (reason `spk_cancelled`, `step_removed` or `step_skipped`, actor, status before). Audit rows are append-only (BR-10) and never store stock quantities, averages or the removed assignment's details beyond its id. No `notifications.kind` is added: the existing step-opened, step-submitted, returned and completion-request notices apply (the Low Stock alert is the existing kind `Alert`, §5.42), and no count-approval notice reaches a standalone Approver for an SPK-route opname. The names in this subsection were checked against the canonical schema: `stock_adjustments` and `stock_adjustment_items` each exist once as the opname document and line table (no second opname table or duplicate line entity), the `stock_lots.stock_adjustment_item_id` reference is unchanged (a surplus lot names its line; a stock card links only through `reference_doc_id = sa_number` plus `spk_id`; `stock_cards` has no new column), and `stock_adjustments` / `stock_adjustment_items` keep their existing columns, FKs and standalone rules.

### 9.13.5 SPK and Report Breakdown group discussion: tables, guards, invariants and migration (DEC-192, ADR-0010; Plan G Task 3; documentation only)

Plan G writes documentation only: no SQL migration, trigger function or application test is created here. This subsection is the forward contract for **TASK-330's (phase 6)** own migration. Canonical DDL is above: `spk_discussions`, `spk_discussion_messages` and `spk_discussion_attachments` in §9.6, and the extended `stored_files` in §9.12. TASK-331 (phase 7) adds no table: it builds the phone screen and capture on the API of TASK-330. No new enum type, role (`role_t`), permission code or `role_permissions` row, notification kind, approval stage or assignment module is added: `status`, `closure_reason`, attachment `kind`/`status` are VARCHAR with CHECK constraints, and `discussion.read`/`discussion.post` exist only as thread-level `allowedActions` computed by the policy of `specs/design.md` §5.52. The plan's indicative migration numbers are **0028/0029**: the exact number is assigned when TASK-330 writes its migration (it runs after TASK-321/322's `0026`/`0027` and any intervening task migration, and after the existing `stored_files`, `spks`, `breakdown_reports`, `spk_assignments`, `shared_steps` and `step_time_events` tables exist). One forward migration `0028_spk_group_discussion.sql` suffices for schema, backfill and guards — in that order (R67): extend `stored_files` and create the three tables and indexes, backfill the final rows while the final triggers are not yet enabled, then install/enable the final guard functions/triggers; if the implementation splits these phases into files they run in that same order. The final triggers are strict from installation onward and the backfill never runs under them. Nothing in Plan G executes SQL.

**Migration note (additive; existing files, SPKs, reports and messages are unaffected).**
- **Extend `stored_files`.** Drop the three generated inline CHECK constraints on `stored_files.profile`, `stored_files.mime_type` and `stored_files.status` (resolved from `pg_constraint`; keep the `status <> 'Ready' OR sha256 IS NOT NULL` check), then: `ALTER COLUMN status TYPE VARCHAR(12)`; add `duration_ms INT`, `purge_requested_at TIMESTAMP`, `purged_at TIMESTAMP`, `purge_attempts INT NOT NULL DEFAULT 0`; add the named CHECKs `ck_stored_files_profile_mime`, `ck_stored_files_duration`, `ck_stored_files_discussion_limits`, `ck_stored_files_purge_state`, `ck_stored_files_purge_profile` exactly as in §9.12. `profile VARCHAR(10)` and `mime_type VARCHAR(30)` already hold the new values; their old value lists are replaced only by the new CHECKs. Existing rows receive `duration_ms NULL`, `purge_requested_at NULL`, `purged_at NULL`, `purge_attempts 0` and keep their `profile`, `mime_type`, `status`, keys, bytes, hashes and `attached_at`; every old Photo/Document/PDF + image/jpeg or application/pdf row satisfies the new `ck_stored_files_profile_mime`, `duration_ms NULL` satisfies `ck_stored_files_duration`, and every old status (`Pending`, `Ready`, `Rejected`, `Expired`) with null purge fields and 0 attempts satisfies `ck_stored_files_purge_state`. No existing row becomes `Video` or `Voice`, and no existing row is moved to `PurgePending`/`Purged`.
- **Create the three tables and indexes** in the order `spk_discussions` → `spk_discussion_messages` → `spk_discussion_attachments` after `stored_files` exists (`spk_discussion_attachments.stored_file_id` references it), plus `uq_spk_discussions_report`, `uq_spk_discussions_spk`, `ix_spk_discussions_status`, `ix_spk_discussion_messages_discussion`, `ix_spk_discussion_attachments_purge`; the `UNIQUE` constraints on `spk_discussion_attachments.message_id` and `stored_file_id` create their unique indexes (`uq_spk_discussion_attachments_message`, `uq_spk_discussion_attachments_file`). Create the trigger functions now if convenient, but do **not** install/enable the final triggers yet: per R67 they are installed after the backfill (next bullet), so the backfill never runs under them. No existing table other than `stored_files` changes shape.
- **Backfill one thread per existing Report Breakdown and SPK (no messages, no attachments), before the final triggers are enabled (R67).** Order: extend `stored_files` → create the three tables and indexes → backfill the final thread rows (this bullet) → install/enable the final trigger functions/guards of the next paragraph. The final `spk_discussion_*` triggers and `stored_files_purge_guard()` are therefore not active while rows are written, and a backfilled row is written in its final state (never an invalid intermediate row). The backfill writes: (a) **Report threads** — for every existing `breakdown_reports` row, one `spk_discussions` row with `breakdown_report_id = report.id`, `created_at = report.created_at`: `Open` for a `New` or `Converted` report; `Closed` with `closure_reason = 'Report_Rejected'` and `closed_at = now()` for a `Rejected` report (no thread existed while it was rejected; the original rejection time stays in `breakdown_reports.rejected_at` and the audit). (b) **Direct SPK threads** — for every existing SPK with `breakdown_report_id IS NULL`, one SPK-only thread (`spk_id = spk.id`): `Open` for every status except `Completed` and `Cancelled` (`Draft`, `Pending_Approval`, `Rejected`, `Active`, `In_Progress`, `Pending_Verification`, `Pending_Amendment`); `Closed` with `closure_reason = 'SPK_Completed'` and `closed_at = now()` for `Completed`; `Closed` with `closure_reason = 'SPK_Cancelled'` and `closed_at = now()` for `Cancelled`. (c) **Report-linked SPKs get the same report thread with `spk_id` set** — for each report with a linked non-Cancelled SPK (at most one, by `uq_spk_breakdown`): a live/Draft/Pending/Rejected/Active/In_Progress/Pending_Verification/Pending_Amendment SPK leaves the report thread `Open` with both links; a `Completed` SPK results in the report thread `Closed` with `closure_reason = 'SPK_Completed'`, `closed_at = now()`, keeping both `breakdown_report_id` and `spk_id`. `Completed` is written as **link-then-close**: first the Open report thread receives `spk_id` (the Open→Open `spk_id` transition), then it is closed with `SPK_Completed` (the Open→Closed transition) — or the equivalent final Closed row with both links is inserted directly; both are permitted because the final triggers are installed only after the backfill, and a single Open→Closed UPDATE that also sets `spk_id` from NULL is never used. A `Cancelled` SPK with a `Rejected` report keeps the report thread `Closed` with `Report_Rejected` and sets `spk_id` to the rejection-cancelled SPK for history (both links stay). A `Cancelled` SPK whose report is `New` (the REQ-BRK-007 return-to-New state) leaves the report thread `Open` with `spk_id` NULL and creates no SPK-only thread for that Cancelled SPK. (d) **Multiple `Cancelled` SPKs for one report (M9 tie-break)** — `uq_spk_breakdown` allows several Cancelled SPKs per report. For a `Rejected` report the thread's `spk_id` is set only to the **rejection-cancelled** SPK: the highest-id Cancelled SPK of that report whose `cancelled_by = breakdown_reports.rejected_by` and whose `cancel_reason` is not distinct from `breakdown_reports.rejected_reason`. If no Cancelled SPK matches, `spk_id` stays NULL on the Closed `Report_Rejected` thread and the report with all its Cancelled SPK ids is emitted in the migration's reconciliation list for manual linking. Earlier Cancelled SPKs from previous return-to-New cycles are never chosen as the rejection cancellation; when more than one candidate matches, only the highest-id one is linked and all pairs are emitted in the reconciliation list for review. For a live (non-Cancelled) linked SPK the thread links that SPK as in (c); earlier Cancelled SPKs remain unlinked history. (e) **Reconciliation list** — any legacy pair not covered by these rules (for example a `Cancelled` report-linked SPK whose report is neither `New` nor `Rejected`, a `Rejected` report whose rejection-cancelled SPK is ambiguous or missing, or a report status that contradicts its linked SPK status) leaves the report thread in its report-derived state (Open for New/Converted, Closed/`Report_Rejected` for Rejected) with `spk_id` NULL, and is listed by the migration's reconciliation query for manual correction; it never receives an invalid `closure_reason` or an arbitrary SPK link. (f) **Final state only** — the backfill obeys `ck_spk_discussions_closure`, `ck_spk_discussions_reason_link`, `ck_spk_discussions_origin`, `uq_spk_discussions_report` and `uq_spk_discussions_spk`; after the rows are written the migration installs/enables the final triggers and guard functions of the next paragraph, which from then on are strict for every INSERT/UPDATE. The migration's assertion queries and the TASK-330 pre-existing-database fixture confirm that the backfilled rows already satisfy the final invariants (valid origin and closure/link combination, Closed threads terminal, no legacy `stored_files` row in a purge state). No message or attachment is invented for old records; their archived text is simply empty until a participant posts in a future Open thread.
- **Rollback** (only on an unused database or after an owner-approved export/backup; messages and attachment metadata are audit data retained forever, so a rollback after real discussions would destroy audit records and is not automatic): drop the triggers and functions below, drop the new indexes and the three tables in reverse order, drop the five new `stored_files` CHECKs and the columns `duration_ms`, `purge_requested_at`, `purged_at`, `purge_attempts`, shorten `status` back to `VARCHAR(10)` with its four-value CHECK and restore the old profile/MIME CHECKs (only possible while no `Video`/`Voice`/purge row exists — the migration guard stops otherwise). Existing `stored_files` rows keep their original values through a rollback. Plan G executes no SQL.

**Trigger functions and guards (service first, database second).**

1. **`spk_discussion_guard()` — BEFORE INSERT OR UPDATE OR DELETE ON `spk_discussions`.** DELETE is always refused (`DISCUSSION_IMMUTABLE`). INSERT requires `status = 'Open'`, `closure_reason`/`closed_at` NULL, at least one link (`ck_spk_discussions_origin`), and when `spk_id` is set, the SPK's `breakdown_report_id` IS NOT DISTINCT FROM `NEW.breakdown_report_id` (`DISCUSSION_SPK_ORIGIN_MISMATCH`; a direct SPK thread has both report columns NULL, a report thread links only the SPK made from that report). UPDATE freezes `created_at` and `breakdown_report_id`; a row whose `OLD.status = 'Closed'` refuses every change (`DISCUSSION_CLOSED`). From Open to Open only `updated_at` and `spk_id` may change: NULL → `spkId` is allowed only for a report-linked thread and an SPK whose `breakdown_report_id` equals the thread's report; `spkId` → NULL is allowed only for a report-linked thread when the old SPK is `Cancelled` and its report is already `New` (TX-30 return-to-New); a different non-null SPK, an unlink in any other state or a change of the report link is refused; closure fields stay NULL. From Open to Closed require the closure fields, `spk_id` unchanged from OLD, and the matching terminal fact already written in the same transaction: `SPK_Completed` → the linked SPK exists with `status = 'Completed'`; `Report_Rejected` → the report exists with `status = 'Rejected'`; `SPK_Cancelled` → the linked SPK exists with `status = 'Cancelled'` AND `breakdown_report_id IS NULL` (`ck_spk_discussions_reason_link`). Any other status transition, a Closed → Open reopen, a second closure update or a changed `closure_reason`/`closed_at` is refused. The trigger raises SQLSTATE 23514 with `DISCUSSION_*`; the service raises its equivalent code and writes nothing on refusal.

2. **`spk_discussion_close_guard()` — AFTER UPDATE OF status ON `spk_discussions` FOR EACH ROW WHEN (OLD.status = 'Open' AND NEW.status = 'Closed').** The closure fan-out in the same transaction: for every attachment `a` of this thread via `spk_discussion_messages` with `a.status = 'Active'`, set `a.status = 'PurgePending'`, `a.purge_requested_at = COALESCE(a.purge_requested_at, now())`, `a.updated_at = now()`; for every referenced `stored_files` row `s` with `s.status = 'Ready'`, set `s.status = 'PurgePending'`, `s.purge_requested_at = COALESCE(s.purge_requested_at, now())` (leave `s.purge_attempts` = 0 and `s.purged_at` NULL). The trigger is the second line of defence; the service `closeDiscussion` performs the same updates in TX-31 before commit. It does not delete objects. `spk_discussion_attachment_guard()` and `stored_files_purge_guard()` allow these updates because the parent thread is now closed; the API checks thread/attachment/stored-file state and refuses service immediately from commit. `discussion.purge_requested` audit row is written by TX-31 with the count. If any part fails the whole transaction rolls back (SPK/report terminal status included).

3. **`spk_discussion_message_guard()` — BEFORE INSERT OR UPDATE OR DELETE ON `spk_discussion_messages`.** UPDATE and DELETE are always refused (`DISCUSSION_MESSAGE_IMMUTABLE`), for author, another user and the System Admin alike. INSERT requires the parent thread `status = 'Open'` (`DISCUSSION_CLOSED` otherwise); it forces `created_at = now()` and `updated_at = now()` (server time; a supplied back-date is ignored) and relies on `ck_spk_discussion_messages_body` for `body` (NULL, or non-blank text up to 4,000 characters, stored byte-for-byte unchanged — the column CHECK only tests `btrim(body)` for emptiness, it does not trim the stored value). The service stores NULL for an attachment-only message and for a whitespace-only body sent with an attachment; a non-blank body is never trimmed. A NULL body is allowed provisionally until commit. `spk_discussion_message_content_guard()` is a `CREATE CONSTRAINT TRIGGER ... AFTER INSERT ON spk_discussion_messages DEFERRABLE INITIALLY DEFERRED FOR EACH ROW`: at commit it requires `btrim(NEW.body)` non-empty OR an `spk_discussion_attachments` row for `NEW.id`, else raises `DISCUSSION_MESSAGE_EMPTY` (SQLSTATE 23514) and the transaction rolls back. The service also refuses an empty/whitespace-only message without an attachment before the insert. An attachment-only message, or one whose whitespace-only body was normalised to NULL, therefore inserts the message (body NULL) then its attachment in the same transaction (TX-29); if the attachment insert fails the message is rolled back with it.

4. **`spk_discussion_attachment_guard()` — BEFORE INSERT OR UPDATE OR DELETE ON `spk_discussion_attachments`.** INSERT requires `spk_discussion_messages.discussion_id` to belong to an `Open` thread (`DISCUSSION_CLOSED`), the referenced `stored_files` row `s` to be `Ready`, `s.attached_at IS NULL`, `s.uploaded_by = message.author_id`, `s.profile = NEW.kind` (the profile names are exactly `Photo`, `Video`, `Voice`), `s.mime_type = NEW.mime_type`, `s.stored_bytes = NEW.bytes`, `s.duration_ms IS NOT DISTINCT FROM NEW.duration_ms`; the table CHECKs then enforce the kind/MIME pair (`ck_sda_kind_mime`), duration range (`ck_sda_duration`: NULL for Photo, 1..60000 Video, 1..300000 Voice), byte limit (`ck_sda_limit`: 30 MB Photo, 50 MB Video, 10 MB Voice) and `status` Active with all purge fields NULL and 0 attempts. The unique `message_id` refuses a second attachment for one message. DELETE is always refused. UPDATE may change only the purge fields/status, never `message_id`, `kind`, `stored_file_id`, `mime_type`, `bytes`, `duration_ms`, `created_at`; allowed transitions: `Active` → `PurgePending` only while the parent thread is Closed and `purge_requested_at` is set (closure fan-out; done by `spk_discussion_close_guard()`); `PurgePending` → `PurgePending` only for a worker attempt (setting `purge_attempted_at`, incrementing `purge_attempts`, updating `updated_at`); `PurgePending` → `Purged` only while the parent thread is Closed, with `purge_attempted_at` NOT NULL, `purged_at` NOT NULL and `purge_attempts >= 1`; `Purged` → any is refused; `Active` → `Purged` directly is refused. Every refusal raises SQLSTATE 23514 with a `DISCUSSION_*` message; the service performs the same checks first. The trigger accepts an update that leaves the row unchanged (idempotent retry) only on a Closed parent and still refuses metadata changes. The guard cannot verify an upload slot because R1 persists no slot column: the upload-link service restricts Video/Voice issuance to an Open discussion target at service time, and the attachment guard enforces Ready/profile/uploader/MIME/bytes/duration; a direct SQL-inserted Video/Voice row is never attributed to another upload slot (every other slot refuses video/audio on device and server), and a persisted slot column is an accepted follow-up (M2).

5. **`stored_files_purge_guard()` — BEFORE INSERT OR UPDATE ON `stored_files`.** On INSERT it requires `NEW.status NOT IN ('PurgePending','Purged')`, `NEW.purge_requested_at IS NULL`, `NEW.purged_at IS NULL` and `NEW.purge_attempts = 0`, else raises `DISCUSSION_PURGE_FORBIDDEN` (SQLSTATE 23514): a new row can never start in or with a purge state. The normal upload insert path (a new `Pending` row with the column defaults, purge fields NULL and 0 attempts) and every ordinary non-purge update (upload Pending→Ready/Rejected, Expired cleanup, setting `attached_at` on a Ready file) are unaffected and left to the existing rules; a row inserted as `Pending` can only enter a purge state through the UPDATE path after its attachment is on a Closed thread. On UPDATE the guard applies only when `OLD.status` or `NEW.status` is `PurgePending` or `Purged`. A purge-state row requires `OLD.profile IN ('Photo','Video','Voice')` and `EXISTS` a `spk_discussion_attachments` row `a` joined through `spk_discussion_messages m` to `spk_discussions d` with `a.stored_file_id = OLD.id`, `d.status = 'Closed'`; otherwise the update is refused `DISCUSSION_PURGE_FORBIDDEN` (SQLSTATE 23514). This is what makes the automatic purge **discussion-only**: an existing photo of a Mechanic step, a Report Breakdown photo, an invoice, receipt or scan, a Document/PDF row, or any row without a closed discussion attachment can never enter `PurgePending`/`Purged`, and the worker's selection joins the same tables. Allowed transitions on UPDATE: `Ready` → `PurgePending` (closure fan-out; `NEW.purge_requested_at NOT NULL`, `NEW.purged_at IS NULL`, attempts unchanged), `PurgePending` → `PurgePending` (worker attempt: only purge metadata/attempts change), `PurgePending` → `Purged` (`NEW.purged_at NOT NULL`, `NEW.purge_requested_at NOT NULL`, `NEW.purge_attempts >= 1`); `Purged` → any is refused, `Ready` → `Purged`, `PurgePending` → `Ready` and any other transition is refused. On a purge-state update the metadata columns `storage_key`, `thumb_key`, `profile`, `mime_type`, `original_name`, `original_bytes`, `stored_bytes`, `width`, `height`, `page_count`, `duration_ms`, `sha256`, `captured_at`, `capture_source`, `uploaded_by`, `attached_at` are frozen (only `status`, `purge_requested_at`, `purged_at`, `purge_attempts` may change). `ck_stored_files_purge_state`, `ck_stored_files_purge_profile` and the `status` CHECK hold on every row; no existing non-discussion row can reach a purge state, so the migration leaves all of them untouched.

6. **Invariants at the service layer.** The participant resolver `discussionActions(actor, thread, facts)` of `specs/design.md` §5.52 is the only source of read/post decisions and of the thread's `allowedActions`; it reads the effective capabilities (`breakdown.view`, `spk.create`, `spk.approve`, `spk.view`), the derived reporter fact `breakdown_reports.entered_by` (the user who submitted/entered the report, including a System Admin acting for a named driver and the inspecting Mechanic for an inspection-fail report; never the subject driver's user id), current `spk_assignments.assigned_to`, durable execution facts (`spk_assignments.executed_by`, Start/Submit `step_time_events.actor_id`, `shared_steps.claimed_by`) and the shared header's `assignee_id`/`claimed_by` (with a slice in this SPK). It is applied to the thread reached through the requested SPK or report; another SPK's thread is never reachable with a guessed id. No role name is read. No permission-code row, role or new capability exists. A participant on an Open thread gets `['discussion.read','discussion.post']`; a Closed thread gets only `['discussion.read']` for its archive audience (effective `spk.view` for `SPK_Completed`/`SPK_Cancelled`; reporter or effective `breakdown.view` for `Report_Rejected`); everyone else gets `[]` (403, no messages). `POST` to a Closed thread is refused before any write; reading a Closed thread writes `discussion.archive_read`. Discussion media is served only by the API stream/proxy route after the same resolver check plus thread `Open`, attachment `Active` and stored file `Ready` — never by a pre-signed object-store URL or redirect (R70); a closed thread's media request returns HTTP 410 `DISCUSSION_MEDIA_UNAVAILABLE`. Lock order: for a message post `spk_discussions` row (`FOR SHARE` for TX-29) → new message row → `stored_files` row (locked `FOR UPDATE`, checks run on the locked row) → new attachment row; for closure/unlink `spk_discussions` row (`FOR UPDATE` for TX-28/TX-30/TX-31) → existing attachment rows (the closure fan-out) → `stored_files` row(s) (TX-28 and TX-30 lock only the thread row). The purge worker locks only `PurgePending` attachment/stored rows in id order with `SKIP LOCKED` and does not hold a database lock across an object-storage call. Full service details, endpoints and tests are in `specs/design.md` §5.52.

7. **Audit (`NFR-02`).** Append-only `audit_logs` rows: `discussion.created` (thread id, origin, report/SPK ids), `discussion.linked` and `discussion.unlinked` (thread id, report/SPK ids, actor), `discussion.message_posted` (message id, attachment kind if any, never bytes/URLs/body in application logs), `discussion.closed` (thread id, `closure_reason`, `closed_at`), `discussion.purge_requested` (thread id, attachment count), `discussion.purged` (thread id, attachment id, attempt, actor System), `discussion.purge_failed` (thread id, attachment id, attempt, error class, actor System), `discussion.archive_read` (thread id, actor). Nothing in an audit row is a public URL, media URL, stream token or media byte. Every refusal of this section raises its SQLSTATE/message and rolls back; nothing is written.

8. **Existing behaviour unchanged.** `stored_files` semantics for every non-discussion upload slot stay as they are (Photo, Document image and PDF; Pending → Ready/Rejected/Expired; 24-hour expiry of unattached Pending/Rejected rows; attached Ready files never changed or deleted), now with Video/Voice accepted only as discussion message attachments. Existing SPKs, reports, steps, shared steps, assignments, `executed_by` semantics (the submitter of the last submitted attempt, §5.31), `shared_steps.claimed_by`, `SM-SPK`, `SM-STEP`, gates, documents, invoices and reports are unchanged. No new notification kind or matrix row is added. The thread is not a step, does not hold an approval and has no clock. All Plan A–F decisions remain as accepted.
9. **Accepted R1 debt and follow-ups (M2, M10).** Two items are recorded as accepted debt rather than built in R1: (a) R1 persists no upload-slot column, so the upload-link service restricts Video/Voice issuance to an Open discussion target at service time and the attachment guard enforces the Ready file, uploader, profile, MIME, bytes and duration; a future slot column would let the database attribute a Pending/Ready Video/Voice row to a slot (M2). (b) A discussion `stored_files` row that is uploaded (Ready) but never attached does not expire — REQ-FUP-009 only expires unattached `Pending`/`Rejected` rows after 24 hours — so it remains stored until attached or cleaned up; a later cleanup job may expire an unattached Ready discussion-profile row after 24 h (M10). Neither debt allows media to be served outside the API stream route or purged outside a Closed discussion attachment.

## 9.14 Customers and invoices

```sql
CREATE TABLE customers (                      -- SD, REQ-BIL-001
  code VARCHAR(20) NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL,
  billing_address TEXT NOT NULL,
  tax_number VARCHAR(30),                     -- NPWP
  contact_name VARCHAR(100), phone VARCHAR(30), email VARCHAR(150),
  payment_terms_days SMALLINT NOT NULL DEFAULT 30 CHECK (payment_terms_days >= 0),
  is_active BOOLEAN NOT NULL DEFAULT true
);
CREATE SEQUENCE invoice_no_seq;               -- running number, never reset (DEC-50)
CREATE TABLE invoices (                       -- OL, one per vehicle per day (DEC-43)
  invoice_no VARCHAR(30) UNIQUE,              -- {NNNN}/BMI/{dd-mm-yy of issue}, set on Issue, never reused (DEC-46)
  customer_id BIGINT NOT NULL REFERENCES customers(id),
  vehicle_id BIGINT NOT NULL REFERENCES vehicles(id),
  service_date DATE NOT NULL,                 -- completion date of its SPKs
  status invoice_status_t NOT NULL DEFAULT 'Draft',
  subtotal NUMERIC(14,2) NOT NULL DEFAULT 0,
  tax_pct NUMERIC(5,2) NOT NULL,              -- copied from app_settings.invoice_tax_pct (11)
  tax_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  total NUMERIC(14,2) NOT NULL DEFAULT 0,
  issued_by BIGINT REFERENCES users(id), issued_at TIMESTAMP, due_date DATE,
  void_reason TEXT, voided_by BIGINT REFERENCES users(id), voided_at TIMESTAMP,
  version INT NOT NULL DEFAULT 1,
  CHECK (status IN ('Draft','Void') OR invoice_no IS NOT NULL),
  CHECK (status <> 'Void' OR void_reason IS NOT NULL)
);
CREATE UNIQUE INDEX uq_one_draft_per_vehicle_day ON invoices (vehicle_id, service_date) WHERE status = 'Draft';
CREATE TABLE invoice_wos (                    -- which completed SPKs an invoice bills (BR-15)
  invoice_id BIGINT REFERENCES invoices(id),  -- NULL = Not billable (vehicle without a customer)
  spk_id BIGINT NOT NULL REFERENCES spks(id),
  is_void BOOLEAN NOT NULL DEFAULT false      -- set when its invoice is voided
);
CREATE UNIQUE INDEX uq_spk_billed_once ON invoice_wos (spk_id) WHERE NOT is_void;   -- BR-15
CREATE TABLE invoice_lines (                  -- parts, tyres and services used, never one line per SPK (DEC-44)
  invoice_id BIGINT NOT NULL REFERENCES invoices(id),
  kind VARCHAR(10) NOT NULL CHECK (kind IN ('Part','Tyre','Service','Document','Stooring','Off_Unit','Adjustment')),   -- Off_Unit = off_days × off_unit_daily_rate, at cost, no markup (REQ-BIL-003, DEC-92)
  description VARCHAR(200) NOT NULL,          -- printed; no cost, markup or SPK number on the PDF
  sku VARCHAR(40), service_id BIGINT REFERENCES service_catalog(id),
  qty NUMERIC(10,2) NOT NULL DEFAULT 1,
  unit_cost NUMERIC(14,4),                    -- internal: cost on the SPK line
  markup_pct NUMERIC(5,2) NOT NULL DEFAULT 0, -- 50 for Part and Tyre, 0 otherwise; internal only
  unit_price NUMERIC(14,2) NOT NULL,          -- printed; = unit_cost × (1 + markup_pct / 100), snapshot (BR-07)
  amount NUMERIC(14,2) NOT NULL,              -- qty × unit_price; negative for a discount
  adjustment_reason TEXT,
  CHECK (kind <> 'Adjustment' OR adjustment_reason IS NOT NULL)
);
CREATE TABLE invoice_line_sources (           -- traceability: which SPK lines make up an invoice line
  invoice_line_id BIGINT NOT NULL REFERENCES invoice_lines(id),
  spk_id BIGINT NOT NULL REFERENCES spks(id),
  spk_part_id BIGINT REFERENCES spk_parts(id),
  spk_service_id BIGINT REFERENCES spk_services(id)
);
CREATE TABLE invoice_payments (               -- AO
  invoice_id BIGINT NOT NULL REFERENCES invoices(id),
  paid_on DATE NOT NULL,
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),   -- equal to the total in R1 (DEC-50)
  method VARCHAR(20) NOT NULL,                -- Transfer, Cash, Giro
  reference VARCHAR(60),
  recorded_by BIGINT NOT NULL REFERENCES users(id)
);
```
