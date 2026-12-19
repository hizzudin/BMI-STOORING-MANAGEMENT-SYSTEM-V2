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
CREATE TYPE stock_tx_t        AS ENUM ('OB','GR','GRC','GI','GIR','SA');   -- opening balance, receipt, receipt correction, issue, issue reversal, stock opname
CREATE TYPE reason_t          AS ENUM ('Damaged','Entry_Error','Lost','Found');
CREATE TYPE ai_provider_t     AS ENUM ('OpenAI','Anthropic');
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
  condition_fields JSONB NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(condition_fields) = 'array')   -- module-declared typed condition fields (REQ-ENG-025, R-05, controller ruling R11): an array of ConditionFieldDeclaration objects { key, label, type, unit?, enumValues? } (design §5.44), every key under the module's own step.<Code>. prefix; read-only metadata, no query, script or code. The module's own migration writes it from declaresConditionFields() (DEC-148); a module without condition fields has '[]'
);
CREATE UNIQUE INDEX uq_assignment_modules_name ON assignment_modules (lower(name));   -- a name is unique regardless of case (DEC-150)
CREATE TABLE spk_presets (                     -- SD; saved step sequences, a starting point only (DEC-85)
  name VARCHAR(100) NOT NULL,
  category spk_category_t NOT NULL,
  requires_downtime BOOLEAN NOT NULL DEFAULT true,
  version INT NOT NULL DEFAULT 1,             -- Save as preset with an existing name adds a version (REQ-REG-003)
  created_by BIGINT NOT NULL REFERENCES users(id),
  is_active BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (name, version)
);
CREATE TABLE spk_preset_steps (                -- one row per step per preset version
  preset_id BIGINT NOT NULL REFERENCES spk_presets(id),
  sequence_no INT NOT NULL CHECK (sequence_no > 0),
  module VARCHAR(40) NOT NULL REFERENCES assignment_modules(code),
  step_config JSONB NOT NULL DEFAULT '{}',
  is_optional BOOLEAN NOT NULL DEFAULT false,
  executor_roles role_t[] NOT NULL,           -- one or more; a Stock step: Warehouse_Manager, Field_Coordinator, System_Admin
  verifier_role role_t NOT NULL CHECK (verifier_role IN ('Planner','System_Admin')),
  UNIQUE (preset_id, sequence_no)             -- the same module may repeat; step_config holds the saved step details
);
CREATE SEQUENCE spk_number_seq;                -- running part of SPK-yymmddNNNN, never reset, never reused (NFR-15, DEC-104)
CREATE TABLE spks (                    -- SD, OL
  spk_number VARCHAR(30) NOT NULL UNIQUE,      -- SPK-yymmddNNNN: WIB creation date + spk_number_seq, at least 4 digits
  vehicle_id BIGINT NOT NULL REFERENCES vehicles(id),
  title VARCHAR(150) NOT NULL,                -- prefilled from the preset name, editable
  category spk_category_t NOT NULL,            -- lists, filters and reports
  requires_downtime BOOLEAN NOT NULL DEFAULT true,   -- Vehicle goes to the workshop (REQ-SPK-009)
  preset_id BIGINT REFERENCES spk_presets(id), -- where the steps started from; NULL = built from blank; never followed later
  request_source spk_source_t NOT NULL,
  alert_id BIGINT REFERENCES maintenance_alerts(id),
  breakdown_report_id BIGINT REFERENCES breakdown_reports(id),
  vehicle_document_id BIGINT REFERENCES vehicle_documents(id),   -- Document SPK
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
  off_days INT NOT NULL DEFAULT 0 CHECK (off_days >= 0),   -- number of WIB days this SPK's vehicle has been OFF because this SPK ran past its scheduled day (SM-VEH OFF, REQ-SCH-003); billed as the Off_Unit invoice line = off_days × the OFF-unit daily rate (REQ-BIL-003, DEC-92)
  off_last_counted_date DATE,                       -- the last WIB day already counted into off_days; the idempotent daily job (00:30 WIB, NFR-14) increments off_days once per day only when off_last_counted_date < today, so a re-run never double-counts; cleared of effect once the SPK is Completed or Cancelled (counting stops)
  version INT NOT NULL DEFAULT 1,
  CHECK (status <> 'Cancelled' OR cancel_reason IS NOT NULL),
  CHECK (request_source <> 'Breakdown_Report' OR (breakdown_report_id IS NOT NULL AND finding_note IS NOT NULL))   -- an SPK from a report carries its note (DEC-91, REQ-BRK-006)
);
-- one live SPK per source; the source finds its SPK through these keys (DEC-80)
CREATE UNIQUE INDEX uq_spk_alert     ON spks (alert_id)            WHERE alert_id IS NOT NULL AND status <> 'Cancelled';
CREATE UNIQUE INDEX uq_spk_breakdown ON spks (breakdown_report_id) WHERE breakdown_report_id IS NOT NULL AND status <> 'Cancelled';
-- approver <> creator is a service-layer rule (BR-03) because the System Admin may self-approve
CREATE UNIQUE INDEX uq_open_document_spk ON spks (vehicle_document_id)
  WHERE vehicle_document_id IS NOT NULL AND status NOT IN ('Completed','Cancelled');
CREATE UNIQUE INDEX uq_spk_check ON spks (source_assignment_id) WHERE source_assignment_id IS NOT NULL;   -- one follow-up draft per Part Check step, kept even when discarded
CREATE TABLE spk_assignments (         -- the SPK's steps, one row per step; edited in Create SPK while Draft or Rejected, frozen at approval (TX-02)
  spk_id BIGINT NOT NULL REFERENCES spks(id),
  sequence_no INT NOT NULL,
  title VARCHAR(150),                         -- per-step Title: display name COALESCE(title, module name) shown on the node, banner and SPK document (frozen in the template v3 snapshot); NULL or blank = the module name (REQ-ENG-023, REQ-SPK-019, R-14, R-28)
  module VARCHAR(40) NOT NULL REFERENCES assignment_modules(code),
  step_config JSONB NOT NULL DEFAULT '{}',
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
  UNIQUE (spk_id, sequence_no)
);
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
CREATE TABLE mobilisation_location_trail (    -- AO; the mechanic's location trail while a Mobilisasi step is In_Progress (REQ-MBL-005, RSK-09)
  assignment_id BIGINT NOT NULL REFERENCES spk_assignments(id),   -- a Mobilisasi step
  attempt_no SMALLINT NOT NULL,
  lat NUMERIC(9,6) NOT NULL, lng NUMERIC(9,6) NOT NULL,
  accuracy_m INT,
  recorded_at TIMESTAMP NOT NULL,             -- only between Start and Submit of the step; recording stops at Submit
  received_at TIMESTAMP NOT NULL DEFAULT now()
);   -- visible to Planner and System Admin only; every read is written to an access log (RSK-09, NFR-04)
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
  snapshot JSONB NOT NULL,             -- the document data frozen at completion: template v3 carries each step's Title/display name COALESCE(title, module name) and workflowDecisions (node/gateway title, junction kind AND/XOR/OR split/join, status, active branches, not-taken branches, decider, decided at WIB, source Auto/Manual/Default) (REQ-ENG-024, §5.36, R-28, R-31)
  template_version INT NOT NULL,       -- the approved document template version: 3 for a new completion with step Titles and the Workflow decisions section; stored 1 and 2 stay readable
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
  file_url VARCHAR(500) NOT NULL,
  file_name VARCHAR(255), mime_type VARCHAR(100), size_bytes INT,
  uploaded_by BIGINT NOT NULL REFERENCES users(id)
);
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
  tyre_size VARCHAR(30),                      -- planned tyre line: size and quantity, for example 11R22.5 x 2
  tyre_id BIGINT REFERENCES tyres(id),        -- actual tyre line: one row per chosen tyre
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
  kind VARCHAR(5) NOT NULL DEFAULT 'Part' CHECK (kind IN ('Part','Tyre')),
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
  vehicle_part_item_id BIGINT REFERENCES vehicle_part_items(id),   -- the part item this service repairs (REQ-PTR-004)
  tyre_id BIGINT REFERENCES tyres(id),        -- the tyre a tyre service repairs; mounted on the SPK's vehicle
  CHECK (vehicle_part_item_id IS NULL OR tyre_id IS NULL),
  CHECK ((team = 'Internal' AND service_id IS NOT NULL AND vendor_name IS NULL)
      OR (team = 'External' AND service_id IS NULL AND vendor_name IS NOT NULL))
);
-- Part_Check has cost_kind Labor and uses spk_services for its check service; at least one line is required (REQ-CHK-007).
-- Evidence on submit: Internal needs at least one Repair_Photo (for Part_Check: a Check_Photo per checked part); External services and Part Purchase steps need at least one Invoice or receipt in spk_attachments.
```

## 9.8 Parts inventory and stock ledger

```sql
CREATE TABLE parts_catalog (                  -- SD, OL; parts only, never tyres
  sku VARCHAR(40) NOT NULL UNIQUE,            -- never reused: foreign keys refer to it, so deleted rows count (DEC-176, TX-18); capitals, digits and hyphens, locked once a line names it (DEC-178, guard)
  part_name VARCHAR(150) NOT NULL,
  category VARCHAR(60),
  unit VARCHAR(10) NOT NULL DEFAULT 'pcs' CHECK (unit IN ('pcs','set','L','mL','kg','g','m','cm','mm','m2','cm2')),   -- locked with the SKU (DEC-178); pcs and set: whole quantities only (DEC-177, guard)
  brand VARCHAR(80),
  description TEXT,
  stock_qty NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),
  reorder_point NUMERIC(10,2) NOT NULL DEFAULT 0,   -- 0: none is set (DEC-178)
  average_cost NUMERIC(14,4) NOT NULL DEFAULT 0,   -- moving average
  rack_location VARCHAR(30),
  part_item_type_id BIGINT REFERENCES part_item_types(id),
  last_movement_at TIMESTAMP,                 -- dead stock after 180 days (P1)
  is_active BOOLEAN NOT NULL DEFAULT true,    -- deactivate only when stock_qty = 0 and no open SPK, draft receipt or open opname names it (REQ-INV-003)
  version INT NOT NULL DEFAULT 1
);
CREATE TABLE vendors (                        -- SD, REQ-INV-014; every vendor_name column below becomes vendor_id REFERENCES vendors(id)
  code VARCHAR(20) NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL,
  vendor_type VARCHAR(10) NOT NULL CHECK (vendor_type IN ('Supplier','Workshop','Retread','Shop')),
  phone VARCHAR(30), address TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true
);
CREATE SEQUENCE gr_number_seq;                 -- running part of GR-yymmddNNNN (DEC-110)
CREATE TABLE goods_receipts (                 -- SD, OL; posted without approval (BR-12)
  gr_number VARCHAR(30) NOT NULL UNIQUE,      -- GR-yymmddNNNN (NFR-15, DEC-110)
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
  CHECK (status = 'Draft' OR source_spk_id IS NOT NULL OR (vendor_id IS NOT NULL AND invoice_number IS NOT NULL AND vendor_other IS NULL))
);
CREATE TABLE stock_lots (                     -- REQ-PTR-001; the remaining quantities of a SKU add up to parts_catalog.stock_qty (TX-25)
  sku VARCHAR(40) NOT NULL REFERENCES parts_catalog(sku),
  source VARCHAR(10) NOT NULL CHECK (source IN ('GR','Opening','Opname')),
  goods_receipt_item_id BIGINT REFERENCES goods_receipt_items(id),   -- source GR
  stock_adjustment_item_id BIGINT REFERENCES stock_adjustment_items(id),   -- source Opening or an Opname surplus
  vendor_id BIGINT REFERENCES vendors(id),    -- NULL for Opening and Opname
  unit_price NUMERIC(14,4) NOT NULL CHECK (unit_price >= 0),
  qty_received NUMERIC(10,2) NOT NULL CHECK (qty_received >= 0),
  qty_remaining NUMERIC(10,2) NOT NULL CHECK (qty_remaining >= 0),
  received_at TIMESTAMP NOT NULL,              -- the oldest lot is issued first
  CHECK (qty_remaining <= qty_received),
  CHECK ((source = 'GR') = (goods_receipt_item_id IS NOT NULL))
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
  rack_location VARCHAR(30),                  -- becomes the rack of the part when posted; empty changes nothing (DEC-179)
  UNIQUE (id, sku)                            -- so a stock card can only name a line of its own part
);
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
  spk_id BIGINT NOT NULL REFERENCES spks(id),          -- guard (BR-01)
  assignment_id BIGINT NOT NULL REFERENCES spk_assignments(id),
  vehicle_id BIGINT NOT NULL REFERENCES vehicles(id),               -- guard: equals the SPK vehicle (BR-02)
  issued_date DATE NOT NULL,
  issued_by BIGINT NOT NULL REFERENCES users(id),
  reverses_gi_id BIGINT REFERENCES goods_issues(id),                -- a reversal
  reversal_reason TEXT,
  reversal_verified_by BIGINT REFERENCES users(id),                 -- stock returns only after verification
  CHECK (reverses_gi_id IS NULL OR reversal_reason IS NOT NULL)
);
CREATE TABLE goods_issue_items (
  goods_issue_id BIGINT NOT NULL REFERENCES goods_issues(id),
  sku VARCHAR(40) NOT NULL REFERENCES parts_catalog(sku),           -- guard: on the SPK part list
  qty NUMERIC(10,2) NOT NULL CHECK (qty > 0),
  unit_cost NUMERIC(14,4) NOT NULL                                  -- average cost at issue time
);
CREATE SEQUENCE sa_number_seq;                 -- running part of SA-yymmddNNNN (DEC-110)
CREATE SEQUENCE ob_number_seq;                 -- running part of OB-yymmddNNNN (DEC-110)
CREATE TABLE stock_adjustments (              -- stock opname document, or the opening balance
  kind VARCHAR(8) NOT NULL DEFAULT 'Opname' CHECK (kind IN ('Opname','Opening')),   -- Opening: REQ-INV-013, Setup mode only, saved without approval
  sa_number VARCHAR(30) NOT NULL UNIQUE,      -- SA-yymmddNNNN; OB-yymmddNNNN when kind is Opening (DEC-111)
  adjustment_date DATE NOT NULL,
  rack_filter VARCHAR(30),
  status VARCHAR(16) NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft','Pending_Approval','Approved')),
  returned_reason TEXT,                       -- set by a reject; shown as Returned
  counted_by BIGINT NOT NULL REFERENCES users(id),
  approved_by BIGINT REFERENCES users(id),    -- Supervisor, GM or System Admin; not counted_by unless System Admin
  approved_at TIMESTAMP,                      -- when it was approved, or when an opening balance was saved; compared with goods_receipts.posted_at (DEC-177, DEC-179)
  self_approved BOOLEAN NOT NULL DEFAULT false,
  CHECK (status <> 'Approved' OR approved_at IS NOT NULL)
);
CREATE TABLE stock_adjustment_items (
  stock_adjustment_id BIGINT NOT NULL REFERENCES stock_adjustments(id),
  sku VARCHAR(40) NOT NULL REFERENCES parts_catalog(sku),
  system_qty NUMERIC(10,2) NOT NULL,
  physical_qty NUMERIC(10,2) NOT NULL CHECK (physical_qty >= 0),
  variance NUMERIC(10,2) GENERATED ALWAYS AS (physical_qty - system_qty) STORED,
  reason_code reason_t,
  explanation TEXT,
  unit_cost NUMERIC(14,4) CHECK (unit_cost >= 0),   -- Opening only, and required there (DEC-176); guard
  rack_location VARCHAR(30),                  -- Opening only (REQ-INV-013)
  UNIQUE (stock_adjustment_id, sku),
  CHECK (unit_cost IS NOT NULL OR physical_qty = system_qty
      OR (reason_code IS NOT NULL AND length(trim(coalesce(explanation, ''))) > 0))   -- a variance reason is for an Opname line
);
CREATE TABLE stock_cards (                    -- AO ledger
  sku VARCHAR(40) NOT NULL REFERENCES parts_catalog(sku),
  transaction_type stock_tx_t NOT NULL,
  reference_doc_id VARCHAR(30) NOT NULL,      -- OB, GR, GRC, GI or SA number: no movement without a document (BR-06)
  spk_id BIGINT REFERENCES spks(id),
  vehicle_id BIGINT REFERENCES vehicles(id),  -- for GI and GIR
  goods_receipt_item_id BIGINT REFERENCES goods_receipt_items(id),   -- GR and GRC: the receipt line (DEC-177)
  goods_issue_item_id BIGINT REFERENCES goods_issue_items(id),       -- GI: its line; GIR: the line of the original issue (DEC-177)
  qty_in NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (qty_in >= 0),
  qty_out NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (qty_out >= 0),
  balance_after NUMERIC(10,2) NOT NULL CHECK (balance_after >= 0),
  unit_cost NUMERIC(14,4) NOT NULL CHECK (unit_cost >= 0),          -- cost of this movement (DEC-176)
  average_after NUMERIC(14,4) NOT NULL CHECK (average_after >= 0),  -- average cost of the SKU after it (DEC-176)
  user_id BIGINT NOT NULL REFERENCES users(id),
  tx_at TIMESTAMP NOT NULL DEFAULT now(),
  FOREIGN KEY (goods_receipt_item_id, sku) REFERENCES goods_receipt_items (id, sku),   -- the line is of the same part
  CHECK ((transaction_type IN ('GR','GRC')) = (goods_receipt_item_id IS NOT NULL)),
  CHECK ((transaction_type IN ('GI','GIR')) = (goods_issue_item_id IS NOT NULL)),
  CHECK (qty_in = 0 OR qty_out = 0)           -- both are 0 only when a correction or opening balance changes the cost alone
);
-- One GR card per receipt line and one GI card per issue line: partial unique indexes (DEC-177).
-- At commit, stock_qty and average_cost of a part equal balance_after and average_after of its last stock_cards row, or 0 when it has none (BR-06).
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
  issued_spk_id BIGINT REFERENCES spks(id),   -- set only while status is Issued
  UNIQUE (brand, serial_number)               -- [A] unique per brand
);
CREATE TABLE tyre_events (                    -- AO history
  tyre_id BIGINT NOT NULL REFERENCES tyres(id),
  event VARCHAR(30) NOT NULL,                 -- Received, Issued, Released, Mounted, Rotated, Demounted, Returned_To_Stock, Retread_Sent, Retread_Accepted, Retread_Rejected, Worn_Out, Scrapped, Missing, Lost
  from_status_id BIGINT REFERENCES tyre_statuses(id),
  to_status_id BIGINT REFERENCES tyre_statuses(id),
  document_ref VARCHAR(30) NOT NULL,          -- SPK, TR, RD or tyre count number; BASELINE for the parts baseline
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
CREATE TABLE tyre_min_levels (                -- P1, low stock per size [A]
  size VARCHAR(30) NOT NULL UNIQUE,
  min_qty INT NOT NULL CHECK (min_qty >= 0)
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
  setting_key VARCHAR(60) NOT NULL UNIQUE,   -- dead_stock_days = 180, odometer_jump_km_per_day = 1500, storage_budget_gb = 50, storage_alert_pct = 80, storage_ia_after_months = 12, planner_approval_until = null, planner_approval_kinds = [] (REQ-IAM-008, DEC-93), system_mode = 'Setup' then 'Live', switchable both ways (REQ-IAM-010, DEC-132), went_live_at (the latest Go live), tyre_early_failure_pct = 80, numbering_formats (NFR-15, DEC-111: one format per code, seeded with NUMBERING_CONFIG of @bmi/shared and checked with NumberingConfigSchema), invoice_tax_pct = 11, invoice_part_markup_pct = 50, off_unit_daily_rate = 0 (a single global daily rate for the Off_Unit invoice line, maintained by the System Admin in Settings like the other rates; global, not per vehicle_class, to match invoice_tax_pct / invoice_part_markup_pct, REQ-BIL-003, DEC-92), invoice_bank_details
  setting_value JSONB NOT NULL               -- triggers that draft SPKs are in alert_rules, document warning days on document_types (DEC-86)
);
CREATE TABLE stored_files (                   -- every uploaded file (8.1); file columns elsewhere hold its storage_key
  storage_key VARCHAR(300) NOT NULL UNIQUE,   -- {env}/{yyyy}/{mm}/{entity}/{uuid}.jpg or .pdf, private bucket
  thumb_key VARCHAR(300),                     -- 320 px JPEG
  profile VARCHAR(10) NOT NULL CHECK (profile IN ('Photo','Document','PDF')),
  mime_type VARCHAR(30) NOT NULL CHECK (mime_type IN ('image/jpeg','application/pdf')),   -- stored output type
  original_name VARCHAR(255),
  original_bytes INT,                         -- before compression
  stored_bytes INT,
  width INT, height INT, page_count INT,
  sha256 CHAR(64),                            -- set when Ready
  captured_at TIMESTAMP,                      -- from EXIF, the only EXIF field kept
  capture_source VARCHAR(8) CHECK (capture_source IN ('Camera','Gallery','File')),
  status VARCHAR(10) NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending','Ready','Rejected','Expired')),
  reject_reason TEXT,
  uploaded_by BIGINT NOT NULL REFERENCES users(id),
  attached_at TIMESTAMP,                      -- set when a record references it; then never changed or deleted
  CHECK (status <> 'Ready' OR sha256 IS NOT NULL)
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
| TX-01 | Creation order | Create enums, then tables in the order of 9.2 to 9.12, then 9.14 (customers before the foreign key vehicles.customer\_id). Add the circular foreign keys last: `vehicle_part_items` → `parts_catalog`, `spks`; `maintenance_alerts` → `tyres`, `spks`; `dvir_logs`, `breakdown_reports` → `spks`; `spk_attachments` → `spk_parts`, `spk_services`; `spk_parts` → `tyres`, `goods_issue_items`; `tyres.issued_spk_id`. |
| TX-02 | Approve creation (T3) | Lock the SPK; check status Pending\_Approval, BR-03 and the step checks of REQ-REG-004; freeze the SPK's workflow plan — `spk_assignments` (module, order, `step_config`, roles, `title`, `instructions`, `next_unlock`, `join_mode`, `split_mode`, `split_decider_role`, `split_default_branch_key`), `spk_gateways` (kind, split config) and `spk_workflow_edges` (endpoints, `branch_key`, `condition`, `is_default`) — then open every start step (an assignment step with no incoming edge) and leave the rest Locked; write `spk_approvals` (`self_approved` when the System Admin approves its own SPK) and `audit_logs`; notify the assignee, or else the executor roles, of every start step. |
| TX-03 | Stock step submit | Lock the SPK and the step; check the SPK is Active or In\_Progress, the step is Open or In\_Progress and each SKU and tyre size is on the SPK list; lock the part rows last (`SELECT … FOR NO KEY UPDATE`, in SKU order); check stock; insert `goods_issues` and `goods_issue_items`; decrease `parts_catalog.stock_qty`; insert `stock_cards` (GI); write `spk_parts` at the average cost; for each chosen tyre set Issued, `issued_spk_id`, write a `spk_parts` row at its purchase cost and a `tyre_events` row (Issued); set the step Submitted and run the workflow advance of §5.43 (outgoing gate, split activation, join readiness and gateways; inactive branches are not taken); write `audit_logs`. Any failure rolls back everything. Take each line from its lots, oldest first or as chosen, and write `goods_issue_item_lots` (TX-25). |
| TX-05 | Issue reversal | On submit write the reversing `goods_issues` row with reason and no stock change; on verification increase `stock_qty` at the cost the issue would have had with the receipt lines as corrected since, recompute `average_cost` as for a receipt at that cost (DEC-177), insert `stock_cards` (GIR), write the reversing `spk_parts` line at the cost saved on the original line, and set any Issued tyre back to In\_Stock (event Released). On verification return the quantity to the lots of the original issue (TX-25). |
| TX-06 | Post a Goods Receipt | Set Posted; a changed rack of a line becomes the rack of its part (DEC-179); for each line increase `stock_qty`, recompute `average_cost = (old_qty × old_cost + qty × unit_price) / (old_qty + qty)`, insert `stock_cards` (GR). A GR correction writes GRC with its signed change and recomputes `average_cost` as if the line had held the corrected quantity and price from the start, with every later movement of the SKU applied again (DEC-177). Create one `stock_lots` row per line (TX-25). |
| TX-07 | Approve a stock opname | For each row with a variance add it to `stock_qty` as it is now, refused below zero or for a surplus of a part with no cost yet (DEC-177), and insert `stock_cards` (SA), the average cost unchanged; set Approved, `approved_by`, `approved_at`, `self_approved`; write `audit_logs`. Saving an opening balance does the same without approval, sets `average_cost` to the entered unit cost and writes OB (REQ-INV-013, DEC-176). Take a shortage from the oldest lots and put a surplus in a new lot (TX-25). |
| TX-08 | Confirm Receive tyres | New: one `tyres` row per tyre with `tyre_code` from `tyre_code_seq`, status In\_Stock, a `tyre_events` row (Received) and the invoice in `tyre_attachments`. Retread return: per tyre update `retread_order_items`, set In\_Stock (+1 `retread_count`, cost added, `last_retread_vendor`) or Scrapped, write `tyre_events`; set the dispatch Partial or Closed. Never writes `goods_receipts`, `parts_catalog` or `stock_cards`. |
| TX-09 | Mount, demount, rotate | Mount only a tyre with status Issued and `issued_spk_id` = this SPK, not Active in `part_placements`, at a position of the vehicle's layout; mount sets Mounted and clears `issued_spk_id`. Demount sets the chosen status. Each writes `part_placements`, `part_placement_logs` and `tyre_events`. |
| TX-10 | Approve a tyre count | For each Missing row write `tyre_events` (Missing, then Lost) and set status Lost; set Approved; write `audit_logs`. |
| TX-11 | Baseline save | Write `vehicle_part_items`, set the chosen tyres Mounted, write `part_placements` (`is_baseline = true`), `part_placement_logs` (Baseline), `tyre_events` (document\_ref BASELINE) and `audit_logs`; no SPK. |
| TX-12 | Change request decision | Approve: apply `revision` to the SPK content, increment `amendment_no`, restore `status_before_amendment`, write the previous content to `audit_logs`. Reject: discard `revision`, restore the status only. |
| TX-13 | Completion request and approval | `completion_requested_at` is set only if every active assignment step is Verified or Skipped, every active gateway is `Done` and every step-node `XOR`/`OR` split is decided (inactive branches are excluded; REQ-ENG-024, §5.43). Approval sets Completed, writes the completion approval, recalculates the vehicle status, resets linked `vehicle_part_items` \[A\], releases still-Issued tyres to In\_Stock (event Released), and, after the vehicle, part-item, tyre and billing effects, writes the `spk_documents` snapshot (model, template version, checksum, frozen\_at; DEC-172); a failure rolls the whole completion back. |
| TX-14 | Cancel | Reverse posted goods issues (TX-05 without verification \[A\]), release Issued tyres, set Cancelled with reason, remove the card from the open schedule lists, write `audit_logs`. |
| TX-15 | Document first entry and renewal | First entry inserts `vehicle_documents` and `audit_logs` with no SPK and no `document_renewals` row. Correct entry writes `document_corrections`, refused once a `document_renewals` row exists. A verified Document step writes `document_renewals` (with `spk_id`), updates `vehicle_documents`, recalculates status and vehicle status, and adds the cost to `spks.document_cost`. A required type with no row counts as Missing and blocks trips. |
| TX-16 | Daily job (NFR-12) | Document statuses and one Document SPK per Warning document; PM, part item and tyre alerts (one pending per subject); schedule Missed marks, the roll-forward of each Missed card to the next day with `spk_schedule.is_rolled_over` and a Moved row in `spk_schedule_log` (REQ-SCH-003), late alerts (REQ-SCH-007) and Today alerts; `spks.off_days` +1 once per WIB day for each SPK whose vehicle is OFF, guarded by `off_last_counted_date` (DEC-92); vehicle status recalculation. Each part is idempotent (NFR-12). Removes idempotency keys older than 30 days (TX-22). |
| TX-17 | Shared map data | The Vehicles tab and the Part Replacement step both read `part_positions` of the vehicle's layout and the Active `part_placements`; there is no second copy of a layout. |
| TX-18 | Soft delete | Unique indexes on soft-deleted tables ignore rows where `deleted_at` is set. The one exception is a unique column that foreign keys refer to (`parts_catalog.sku`): its value is never reused (DEC-176). |
| TX-19 | Bill a completed SPK | Inside TX-13: find the Draft invoice of the vehicle for the completion date or create it (customer from vehicles.customer\_id); insert an invoice\_wos row and one invoice\_lines row per part, tyre and service line of the SPK (parts and tyres at cost × (1 + invoice\_part\_markup\_pct), services at their price), never merged; recompute subtotal, tax and total. No customer: insert the invoice\_wos row with invoice\_id NULL (Not billable) and no lines until a customer is set. Write audit\_logs. |
| TX-20 | Planner approval switch | Set app\_settings.planner\_approval\_until (or null to switch off), write audit\_logs with the reason, notify Supervisors and GMs. Every approval by a Planner checks the switch and BR-03 at decision time. |
| TX-21 | Part Purchase step submit | Write spk\_purchases and its lines with the calculated total, create a tyres row (status Issued, issued\_spk\_id) for each Tyre line, attach the receipt photos, add the total to spks.parts\_cost; never touch parts\_catalog, goods\_issues or stock\_cards (DEC-60). |
| TX-22 | Idempotent request (NFR-01) | Inside the transaction of the action: insert the `idempotency_keys` row first. A concurrent request with the same key waits for the first to finish. A row that already exists returns its stored response and the action does not run; the same key with another request hash is refused. The response is stored before the commit. A rollback removes the row with the action, so a retry runs again. Rows older than 30 days [A] are removed by the daily job (DEC-108). |
| TX-23 | Send a Report Breakdown | Take the number from `report_number_seq`; insert `breakdown_reports` and its photos; for an Urgent report of kind Breakdown also insert the Draft SPK (number from `spk_number_seq`, source `Breakdown_Report`, priority Urgent, `finding_note`) and its one Mobilisasi `spk_assignments` row with the captured location, and set the report Converted; write `audit_logs` and the notifications. An inspection Fail inserts `dvir_logs` and its report in the same transaction. |
| TX-24 | Reject a Report Breakdown | Lock the report; refuse when its SPK has left Draft; with a linked Draft, Cancel it (T6) with the same reason; set the report Rejected with `rejected_by`, `rejected_at`, `rejected_reason`; write `audit_logs`; notify the reporter. Cancelling an SPK in any other way (T6, TX-14) sets its report back to New. |
| TX-25 | Stock lots | Every change of `parts_catalog.stock_qty` changes `stock_lots.qty_remaining` by the same amount in the same transaction: a Goods Receipt or opening balance line creates a lot, a GR correction changes its own lot and takes what that lot no longer holds from the oldest other lots (DEC-177), an issue takes lots oldest first or as chosen, a reversal returns to the same lots, at most up to their corrected received quantity, and the rest to the lots that covered that correction (DEC-177), a stock opname shortage takes the oldest lots and a surplus creates a lot. A lot never goes below zero; the moving average is computed as before (TX-06). |
| TX-26 | Part history at completion and verification | Inside TX-13, for each part item the SPK resets: close the open `part_installations` row (removed date, odometer, km and days used, end reason, early-failure event) and insert the new one with brand, vendor and cost from the lots of its issue lines or its Part Purchase line. On verification of a Mechanic Action step, write one `part_repairs` row per service line with a part item or a tyre. |

**Workflow graph: constraints, locking and audit (DEC-183, DEC-184; semantics in `specs/design.md` §5.43/§5.44).**

- **Defaults and domains.** `spk_assignments.next_unlock` is `next_unlock_t NOT NULL DEFAULT 'On_Submit'`; `join_mode` and `split_mode` are `junction_mode_t NOT NULL DEFAULT 'AND'`; `spk_gateways.status` is `gateway_status_t NOT NULL DEFAULT 'Locked'`; `spk_workflow_edges.is_default` defaults to `false`, and `branch_key`, `condition`, `active` and `condition_result` default to NULL; `spk_junction_decisions.superseded_at` defaults to NULL (NULL = live row); `assignment_modules.condition_fields` is `JSONB NOT NULL DEFAULT '[]'`. A gateway is a control node only: it has no executor, assignee, `next_unlock`, work time or step status. A sink step keeps `next_unlock = 'On_Submit'` and ignores it (being a sink is not itself a save violation; §5.43).
- **Validation at save (service layer; the DB checks and unique indexes above are the second line of defence).** These checks run at plan save, Send revision and Submit for approval; the gateway editor's `Save gateway` validates only the gateway's node-local fields and may hold an unconnected draft gateway that is never persisted and never evaluated (controller ruling R21). `validateDag` and `validateCondition` (§5.43) run in the same save/revision transaction as the plan write and refuse: a cycle (`CYCLE`), self-edge or duplicate edge (`SELF_EDGE`, `DUPLICATE_EDGE`), unknown or mismatched endpoint or a node of another SPK (`UNKNOWN_NODE`, `KIND_MISMATCH`), wrong gateway arity (`GATEWAY_ARITY`), a mode where it does not apply (`INVALID_MODE`), a missing or duplicate `branch_key` on a split branch (`BRANCH_KEY_MISSING`, `DUPLICATE_BRANCH_KEY`), a condition or `is_default` on an edge that is not a branch of an `XOR`/`OR` split (`CONDITION_NOT_ALLOWED`, `DEFAULT_NOT_ALLOWED`), more than one default on a split (`MULTIPLE_DEFAULTS`), an invalid, wrongly typed or unregistered condition (`CONDITION_INVALID`), an `AND` join that can receive a potentially inactive incoming edge (`AND_JOIN_CONDITIONAL_INPUT`) and a plan with no start step (`NO_START`, `EMPTY_GRAPH`). An `AND` split has no condition and no default on any branch (`condition IS NULL`, `is_default = false`), no decider and no default branch: the save clears `split_decider_role` and `split_default_branch_key` when a node is not an `XOR`/`OR` split (the table CHECKs also refuse them on `join_mode`/`split_mode = 'AND'` and on `And_Split`/join gateways). On an `XOR`/`OR` split the composer writes `split_decider_role` (default `'Planner'`, shown as `Planner or System Admin`; System Admin always passes the role rule, RL-3) and, when one branch is marked, `split_default_branch_key` = the `branch_key` of the one outgoing edge with `is_default = true`; otherwise it is NULL. `validateDag` is the only cycle check: a cycle cannot be expressed as a row CHECK, so it is enforced in every save path and tested (AC-ENG-011).
- **Polymorphic references and deletes.** `(from_kind, from_id)`, `(to_kind, to_id)`, `(owner_kind, owner_id)` and the event node references are polymorphic: `Step` names `spk_assignments.id` and `Gateway` names `spk_gateways.id`, and every referenced node must belong to the same `spk_id` as the row. No foreign key is declared on those polymorphic columns; the service (`-- guard`) and `validateDag` enforce them. Edges, gateways and split configuration are written only by the plan save and an approved plan revision (`REQ-CR-003`, `REQ-CR-008`); a node removed by an approved revision removes its connected edges in the same transaction, and only while the plan is editable and the affected steps are not yet submitted. Gateways and edges of a frozen plan never change otherwise. A node or edge may be removed by an approved revision only while it has no recorded decision; a decided `spk_junction_decisions` row is final and is never updated or deleted, and `spk_workflow_events` rows are never updated or deleted. An undecided split's open `spk_junction_decisions` row is never deleted: an approved revision that changes or removes that undecided split marks the open row `Superseded` (`superseded_at` set) and keeps it as history, and a new live row is recorded by the fresh evaluation when the revised node is still an `XOR`/`OR` split (controller ruling R12; below).
- **Split evaluation, decisions and concurrency.** A split is evaluated once per configuration, in the transaction of the action that reaches it, under the fixed lock order of §5.43: `spks` row, `spk_assignments` in `id` order, files, `spk_gateways` in `id` order, `spk_workflow_edges` in `id` order, `spk_junction_decisions` in `id` order, then module rows. The partial unique index `uq_spk_junction_decisions_owner` on `(spk_id, owner_kind, owner_id) WHERE superseded_at IS NULL` guarantees one live row per evaluated split owner (open or decided), so there is at most one open decision per split node; a `Superseded` row is history only and frees the split for the fresh evaluation under the revised configuration. An open (held) row has `decision_source`, `decided_by`, `decided_at` and `active_branch_keys` NULL and its snapshot set; the first accepted `decideSplit` closes it once (sets `decided_by`, `decided_at`, `decision_source` `Manual` or `Default` and `active_branch_keys`). An `Auto` row is inserted decided (`decision_source = 'Auto'`, `decided_at` = evaluation time, `decided_by` NULL, `active_branch_keys` set); a manual/default decision has `decided_by` = the decider. The `decider_role` and `default_branch_key` of the row are copies of the owning node's plan-time `split_decider_role`/`split_default_branch_key` at evaluation. The SPK row lock serializes concurrent triggers and deciders: the loser re-reads the decision and either does nothing (already evaluated) or gets 409 "This split is already decided."; a replay with the same Idempotency-Key returns the stored result (TX-22). The snapshot, `decider_role`, `default_branch_key` and `active_branch_keys` of a live row are written once; later source-value changes do not re-open the split (R-70). A decided row is never re-evaluated; the only re-evaluation of an undecided split is the approved-revision transition of controller ruling R12 (next bullet), which supersedes the open row and records a new live row on a fresh snapshot.
- **Plan-time configuration vs runtime records.** `split_decider_role` and `split_default_branch_key` on `spk_assignments`/`spk_gateways` are plan configuration written by the composer (save, Submit for approval, revision) while the split is undecided and the plan editable. The composer never writes `spk_junction_decisions`, `spk_workflow_events`, a gateway `status`, or an edge `active`/`condition_result`; those are engine-owned runtime fields (§5.43, §5.44). The revision-approval path is the one plan write that also runs the engine: in the same transaction, under the SPK row lock, after the revised plan columns and branch attributes are written it performs the controller-ruling-R12 transition on a changed undecided split (supersede the open row, clear the held state and old edge results, fresh evaluation on a new snapshot, new live row and events).
- **Approved revision of an undecided split (controller ruling R12).** A decided split is final: its `spk_junction_decisions` row has `decision_source` `Auto`, `Manual` or `Default`, `superseded_at` NULL, and no approved revision may change it; a revision that would change it is refused (`REQ-CR-008`). A revision approval and a `decideSplit` serialize on the `spks` row lock: if the decider commits first the open row is closed and the revision that would change that split is refused with nothing written; if the revision commits first the old open row is superseded and the decider can act only on the new live state (a new open row when the fresh outcome holds the split; an `Auto` row is already decided). An approved revision that changes an undecided split — its Split mode or gateway kind, outgoing branches/edges, a branch `branch_key`/`condition`/`is_default`, `split_decider_role` or `split_default_branch_key` — invalidates the open evaluation and causes a fresh one. In the revision-approval transaction under the SPK row lock, after the revised plan columns and branch attributes are written: (1) the existing open row (`superseded_at` NULL, `decision_source` NULL) is marked `Superseded` with `superseded_at = now`; it stays undecided (`decision_source`, `decided_by`, `decided_at`, `active_branch_keys` NULL), can never be decided or activated, and its `condition_snapshot` is retained only as the record of the superseded evaluation; no row is deleted. (2) The split's outgoing edge results from the superseded evaluation are cleared (`condition_result = NULL`, `active = NULL`); a gateway owner's `Needs_Decision` status is cleared and recomputed by the same advance (a fresh `XOR`/`OR` evaluation sets `Done` or `Needs_Decision`; a gateway no longer an `XOR`/`OR` split follows its new kind's normal readiness). (3) A `split_superseded` `spk_workflow_events` row and its `audit_logs` record are written, naming the old decision id and the revision; existing events are retained. (4) Because an open row means the node was already ready, the split is evaluated once, immediately, on a fresh snapshot of the revised conditions from the read-only providers, and a new live `spk_junction_decisions` row is inserted: `Active` → an `Auto` decided row with chosen edges `Active` and the rest `Inactive` (gateway `Done`); `Needs_Decision`/`Ambiguous` → a new open row with the fresh snapshot and edges `NULL` (gateway `Needs_Decision`); the fresh row copies the revised `split_decider_role`/`split_default_branch_key`. If the revised node is not ready, the fresh evaluation happens once when it next becomes ready; if the revision removes the node or it is no longer an `XOR`/`OR` split, no new decision row is created (the normal advance handles the node). The supersede, the revised plan, the cleared old results, the new row, the edge selections and the events commit atomically in the revision transaction. A decision request for a superseded row is refused because it is not the live open row. The fresh evaluation reads the revised configuration written in that transaction and commits atomically with it; no caller can observe a superseded row without its replacement, so there is no separate post-commit evaluation window.
- **Timeline, document and decision form (controller rulings R22, R30, R31).** The `SPKDetail`/`SPKDetailVerify` timeline reads `spk_workflow_events` and `spk_junction_decisions` and shows each gateway/split event with actor (decider or `System`), time (WIB), source `Auto`/`Manual`/`Default` and branch outcome (active, not-taken); an inactive branch is never shown as required work and no extra PII is read. The frozen `spk_documents.snapshot` (template version 3) carries the step Titles and the Workflow decisions section (node/gateway title, junction kind AND/XOR/OR split/join, status, active branches, not-taken branches, decider, decided at WIB, source); `template_version` 1 and 2 stay readable. A reached split gateway is `Done` or `Needs_Decision` in the same transaction it is reached and is never stored as `Pending`; `Pending` is stored only for a join gateway waiting for an active incoming branch. The held-split `Decide…` form calls `decideSplit`, which receives the split's mode, valid branch keys and default branch key and enforces membership, distinctness and arity; Confirm on an already decided or superseded split is refused with 409 (“already decided or superseded — reload”) and changes nothing. No table or column is added for these.
- **Audit and events.** Every evaluation, decision, `split_superseded`, join-readiness change and node/gateway event inserts one `spk_workflow_events` row and one `audit_logs` record in the same transaction (entity types `spk_workflow_edge`, `spk_gateway`, `spk_junction_decision`, `spk_assignment`; actor `System` for automatic events and the decider for manual ones). `spk_workflow_events` is append-only (`-- AO`, BR-10): a trigger refuses every UPDATE and DELETE. `detail` and `condition_snapshot` hold log/snapshot data only, never executable code.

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
