import {
  APPROVAL_ACTIONS,
  APPROVAL_ROUTES,
  APPROVAL_STAGES,
  ASG_STATUSES,
  ATTACHMENT_TYPES,
  CR_STATUSES,
  GATEWAY_STATUSES,
  JUNCTION_DECISION_SOURCES,
  JUNCTION_KINDS,
  JUNCTION_MODES,
  LOCATION_CAPTURES,
  NEXT_UNLOCK_OPTIONS,
  PART_SOURCES,
  type PartUnit,
  REASONS,
  ROLES,
  SHARED_STEP_STATUSES,
  SPK_CATEGORIES,
  SPK_SOURCES,
  SPK_STATUSES,
  STOCK_TRANSFER_STATUSES,
  STOCK_TX_TYPES,
  TARGET_KINDS,
  TEAMS,
  VEHICLE_STATUSES,
  WORKFLOW_NODE_KINDS,
} from '@bmi/shared';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  char,
  date,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  varchar,
  type PgTable,
} from 'drizzle-orm/pg-core';

export const roleEnum = pgEnum('role_t', ROLES);

const id = () => bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity();
const createdAt = () => timestamp('created_at').notNull().defaultNow();
const updatedAt = () => timestamp('updated_at');

// §9.2 Identity, access and audit
export const users = pgTable('users', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  deletedAt: timestamp('deleted_at'),
  name: varchar('name', { length: 100 }).notNull(),
  nip: varchar('nip', { length: 20 }),
  email: varchar('email', { length: 150 }).notNull(),
  passwordHash: varchar('password_hash', { length: 255 }).notNull(),
  isActive: boolean('is_active').notNull().default(true),
  failedLogins: smallint('failed_logins').notNull().default(0),
  mustChangePassword: boolean('must_change_password').notNull().default(true),
  lockedUntil: timestamp('locked_until'),
});

// DEC-114: sign-in sessions and reset links; tokens only as SHA-256 hashes.
export const authSessions = pgTable('auth_sessions', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  userId: bigint('user_id', { mode: 'number' }).notNull(),
  client: varchar('client', { length: 10 }).notNull(),
  refreshTokenHash: varchar('refresh_token_hash', { length: 64 }).notNull().unique(),
  lastSeenAt: timestamp('last_seen_at').notNull().defaultNow(),
  expiresAt: timestamp('expires_at').notNull(),
  revokedAt: timestamp('revoked_at'),
});

export const passwordResetTokens = pgTable('password_reset_tokens', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  userId: bigint('user_id', { mode: 'number' }).notNull(),
  tokenHash: varchar('token_hash', { length: 64 }).notNull().unique(),
  expiresAt: timestamp('expires_at').notNull(),
  usedAt: timestamp('used_at'),
});

export const userRoles = pgTable(
  'user_roles',
  {
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    userId: bigint('user_id', { mode: 'number' }).notNull(),
    role: roleEnum('role').notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.role] })],
);

export const rolePermissions = pgTable(
  'role_permissions',
  {
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    role: roleEnum('role').notNull(),
    permissionCode: varchar('permission_code', { length: 60 }).notNull(),
    allowed: boolean('allowed').notNull(),
    isLocked: boolean('is_locked').notNull().default(false),
  },
  (table) => [primaryKey({ columns: [table.role, table.permissionCode] })],
);

export const auditLogs = pgTable('audit_logs', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  entity: varchar('entity', { length: 60 }).notNull(),
  entityId: bigint('entity_id', { mode: 'number' }).notNull(),
  action: varchar('action', { length: 40 }).notNull(),
  before: jsonb('before'),
  after: jsonb('after'),
  reason: text('reason'),
  userId: bigint('user_id', { mode: 'number' }),
  userRole: roleEnum('user_role'),
  selfDecision: boolean('self_decision').notNull().default(false),
  at: timestamp('at').notNull().defaultNow(),
});

// §9.12 Platform tables used in R1 step 1
export const exportLogs = pgTable('export_logs', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  userId: bigint('user_id', { mode: 'number' }).notNull(),
  exportType: varchar('export_type', { length: 40 }).notNull(),
  parameters: jsonb('parameters').notNull(),
  fileFormat: varchar('file_format', { length: 5 }).notNull(),
  at: timestamp('at').notNull().defaultNow(),
});

export const appSettings = pgTable('app_settings', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  settingKey: varchar('setting_key', { length: 60 }).notNull().unique(),
  settingValue: jsonb('setting_value').notNull(),
});

export const storedFiles = pgTable('stored_files', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  storageKey: varchar('storage_key', { length: 300 }).notNull().unique(),
  thumbKey: varchar('thumb_key', { length: 300 }),
  profile: varchar('profile', { length: 10 }).notNull(),
  mimeType: varchar('mime_type', { length: 30 }).notNull(),
  originalName: varchar('original_name', { length: 255 }),
  originalBytes: integer('original_bytes'),
  storedBytes: integer('stored_bytes'),
  width: integer('width'),
  height: integer('height'),
  pageCount: integer('page_count'),
  sha256: char('sha256', { length: 64 }),
  capturedAt: timestamp('captured_at'),
  captureSource: varchar('capture_source', { length: 8 }),
  status: varchar('status', { length: 10 }).notNull().default('Pending'),
  rejectReason: text('reject_reason'),
  uploadedBy: bigint('uploaded_by', { mode: 'number' }).notNull(),
  attachedAt: timestamp('attached_at'),
});

export const userTablePreferences = pgTable(
  'user_table_preferences',
  {
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    userId: bigint('user_id', { mode: 'number' }).notNull(),
    tableKey: varchar('table_key', { length: 60 }).notNull(),
    columns: jsonb('columns').notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.tableKey] })],
);

export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at'),
    userId: bigint('user_id', { mode: 'number' }).notNull(),
    idemKey: varchar('idem_key', { length: 100 }).notNull(),
    requestHash: char('request_hash', { length: 64 }).notNull(),
    responseStatus: smallint('response_status'),
    responseBody: jsonb('response_body'),
  },
  (table) => [unique().on(table.userId, table.idemKey)],
);

// §9.3 vehicle classes and chassis layouts (DEC-120)
export const chassisLayouts = pgTable(
  'chassis_layouts',
  {
    id: id(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    code: varchar('code', { length: 40 }).notNull(),
    name: varchar('name', { length: 100 }).notNull(),
    version: integer('version').notNull().default(1),
    definition: jsonb('definition').notNull(),
    axleCount: smallint('axle_count').notNull(),
    tyreCount: smallint('tyre_count').notNull(),
    isActive: boolean('is_active').notNull().default(true),
  },
  (table) => [unique().on(table.code, table.version)],
);

export const vehicleClasses = pgTable('vehicle_classes', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  code: varchar('code', { length: 30 }).notNull().unique(),
  unitKind: varchar('unit_kind', { length: 7 }).notNull().default('Powered'),
  name: varchar('name', { length: 100 }).notNull(),
  defaultChassisLayoutId: bigint('default_chassis_layout_id', { mode: 'number' }).notNull(),
  isActive: boolean('is_active').notNull().default(true),
});

export const partPositions = pgTable(
  'part_positions',
  {
    id: id(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    chassisLayoutId: bigint('chassis_layout_id', { mode: 'number' }).notNull(),
    code: varchar('code', { length: 40 }).notNull(),
    positionKind: varchar('position_kind', { length: 5 }).notNull().default('Wheel'),
    axleIndex: smallint('axle_index'),
    side: varchar('side', { length: 5 }),
    ordinal: smallint('ordinal').notNull(),
    label: varchar('label', { length: 80 }).notNull(),
  },
  (table) => [unique().on(table.chassisLayoutId, table.code)],
);

// §9.4 document types (DEC-121); preset_id comes with the SPK presets in TASK-208.
// §9.7 the vendor master (REQ-INV-014, DEC-134)
export const vendors = pgTable('vendors', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  deletedAt: timestamp('deleted_at'),
  code: varchar('code', { length: 20 }).notNull(),
  name: varchar('name', { length: 150 }).notNull(),
  vendorType: varchar('vendor_type', { length: 10 }).notNull(),
  phone: varchar('phone', { length: 30 }),
  address: text('address'),
  isActive: boolean('is_active').notNull().default(true),
});

export const documentTypes = pgTable('document_types', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  code: varchar('code', { length: 30 }).notNull().unique(),
  name: varchar('name', { length: 100 }).notNull(),
  usualValidityMonths: smallint('usual_validity_months'),
  warningDays: smallint('warning_days').notNull().default(30),
  receiptRequired: boolean('receipt_required').notNull().default(true),
  isActive: boolean('is_active').notNull().default(true),
  /** DEC-86, DEC-162 (7): the SPK preset it drafts from, kept on the newest version (0019). */
  presetId: bigint('preset_id', { mode: 'number' }),
});

export const documentTypeClasses = pgTable(
  'document_type_classes',
  {
    documentTypeId: bigint('document_type_id', { mode: 'number' }).notNull(),
    vehicleClassId: bigint('vehicle_class_id', { mode: 'number' }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.documentTypeId, table.vehicleClassId] })],
);

// §9.5 PM packages (TASK-209, DEC-164): the preset reference is a plain column, as document_types.
export const pmPackages = pgTable('pm_packages', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  version: integer('version').notNull().default(1),
  vehicleClassId: bigint('vehicle_class_id', { mode: 'number' }).notNull(),
  code: varchar('package_code', { length: 20 }).notNull(),
  name: varchar('package_name', { length: 100 }).notNull(),
  intervalKm: integer('interval_km'),
  intervalDays: integer('interval_days').notNull(),
  presetId: bigint('preset_id', { mode: 'number' }),
  isActive: boolean('is_active').notNull().default(true),
});

export const pmTasks = pgTable('pm_tasks', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  packageId: bigint('package_id', { mode: 'number' }).notNull(),
  description: text('task_description').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
});

export const vehiclePmSchedule = pgTable(
  'vehicle_pm_schedule',
  {
    id: id(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    vehicleId: bigint('vehicle_id', { mode: 'number' }).notNull(),
    packageId: bigint('package_id', { mode: 'number' }).notNull(),
    lastDoneOdometer: integer('last_done_odometer').notNull().default(0),
    lastDoneDate: date('last_done_date').notNull(),
    nextDueKm: integer('next_due_km').notNull(),
    nextDueDate: date('next_due_date').notNull(),
  },
  (table) => [unique().on(table.vehicleId, table.packageId)],
);

// §9.3 vehicles (DEC-122): customer_id gets its reference with the customers in TASK-701.
export const vehicleStatusEnum = pgEnum('vehicle_status_t', VEHICLE_STATUSES);

export const vehicles = pgTable('vehicles', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  deletedAt: timestamp('deleted_at'),
  licensePlate: varchar('license_plate', { length: 20 }).notNull(),
  vin: varchar('vin', { length: 30 }),
  engineNumber: varchar('engine_number', { length: 30 }),
  vehicleClassId: bigint('vehicle_class_id', { mode: 'number' }).notNull(),
  chassisLayoutId: bigint('chassis_layout_id', { mode: 'number' }).notNull(),
  brand: varchar('brand', { length: 50 }),
  model: varchar('model', { length: 50 }),
  year: smallint('year'),
  fuelType: varchar('fuel_type', { length: 20 }),
  customerId: bigint('customer_id', { mode: 'number' }),
  currentOdometer: integer('current_odometer').notNull().default(0),
  status: vehicleStatusEnum('status').notNull().default('Active'),
  deactivatedAt: timestamp('deactivated_at'),
  deactivateReason: text('deactivate_reason'),
  version: integer('version').notNull().default(1),
});

// §9.6, §9.7 SPKs (DEC-124): references to tables of later tasks are plain columns until then.
export const spkStatusEnum = pgEnum('spk_status_t', SPK_STATUSES);
export const spkSourceEnum = pgEnum('spk_source_t', SPK_SOURCES);
export const spkCategoryEnum = pgEnum('spk_category_t', SPK_CATEGORIES);
export const asgStatusEnum = pgEnum('asg_status_t', ASG_STATUSES);
export const teamEnum = pgEnum('team_t', TEAMS);
export const locationCaptureEnum = pgEnum('location_capture_t', LOCATION_CAPTURES);
export const approvalStageEnum = pgEnum('approval_stage_t', APPROVAL_STAGES);
export const approvalActionEnum = pgEnum('approval_action_t', APPROVAL_ACTIONS);
export const partSourceEnum = pgEnum('part_source_t', PART_SOURCES);
export const attachmentEnum = pgEnum('attachment_t', ATTACHMENT_TYPES);

// §9.1 enums the workflow redesign added ahead of their tables (DEC-183..DEC-192).
export const targetKindEnum = pgEnum('target_kind_t', TARGET_KINDS);
export const nextUnlockEnum = pgEnum('next_unlock_t', NEXT_UNLOCK_OPTIONS);
export const junctionModeEnum = pgEnum('junction_mode_t', JUNCTION_MODES);
export const junctionKindEnum = pgEnum('junction_kind_t', JUNCTION_KINDS);
export const gatewayStatusEnum = pgEnum('gateway_status_t', GATEWAY_STATUSES);
export const workflowNodeKindEnum = pgEnum('workflow_node_kind_t', WORKFLOW_NODE_KINDS);
export const junctionDecisionSourceEnum = pgEnum(
  'junction_decision_source_t',
  JUNCTION_DECISION_SOURCES,
);
export const stockTransferStatusEnum = pgEnum('stock_transfer_status_t', STOCK_TRANSFER_STATUSES);
export const sharedStepStatusEnum = pgEnum('shared_step_status_t', SHARED_STEP_STATUSES);
export const approvalRouteEnum = pgEnum('approval_route_t', APPROVAL_ROUTES);

/** A part quantity (DEC-177). */
const quantity = (name: string) => numeric(name, { precision: 10, scale: 2 });
const money = (name: string) => numeric(name, { precision: 14, scale: 2 }).notNull().default('0');

export const assignmentModules = pgTable('assignment_modules', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  code: varchar('code', { length: 40 }).notNull().unique(),
  name: varchar('name', { length: 100 }).notNull(),
  description: text('description'),
  uiComponent: varchar('ui_component', { length: 80 }).notNull(),
  configSchema: jsonb('config_schema'),
  creationSchema: jsonb('creation_schema'),
  executorRoles: roleEnum('executor_roles').array().notNull(),
  scopeRules: jsonb('scope_rules').notNull(),
  completionSection: jsonb('completion_section').notNull(),
  costKind: varchar('cost_kind', { length: 10 }).notNull(),
  tracksWorkTime: boolean('tracks_work_time').notNull().default(true),
  isActive: boolean('is_active').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  icon: varchar('icon', { length: 40 }),
  conditionFields: jsonb('condition_fields').notNull().default([]),
  version: integer('version').notNull().default(1),
});

export const spks = pgTable('spks', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  deletedAt: timestamp('deleted_at'),
  spkNumber: varchar('spk_number', { length: 30 }).notNull(),
  vehicleId: bigint('vehicle_id', { mode: 'number' }).notNull(),
  title: varchar('title', { length: 150 }).notNull(),
  category: spkCategoryEnum('category').notNull(),
  requiresDowntime: boolean('requires_downtime').notNull().default(true),
  presetId: bigint('preset_id', { mode: 'number' }),
  requestSource: spkSourceEnum('request_source').notNull(),
  alertId: bigint('alert_id', { mode: 'number' }),
  breakdownReportId: bigint('breakdown_report_id', { mode: 'number' }),
  vehicleDocumentId: bigint('vehicle_document_id', { mode: 'number' }),
  sourceAssignmentId: bigint('source_assignment_id', { mode: 'number' }),
  priority: varchar('priority', { length: 10 }).notNull().default('Normal'),
  description: text('description').notNull(),
  findingNote: text('finding_note'),
  status: spkStatusEnum('status').notNull().default('Draft'),
  statusBeforeAmendment: spkStatusEnum('status_before_amendment'),
  amendmentNo: integer('amendment_no').notNull().default(0),
  createdBy: bigint('created_by', { mode: 'number' }).notNull(),
  approvedBy: bigint('approved_by', { mode: 'number' }),
  approvedAt: timestamp('approved_at'),
  activatedAt: timestamp('activated_at'),
  startedAt: timestamp('started_at'),
  completionRequestedAt: timestamp('completion_requested_at'),
  completionApprovedBy: bigint('completion_approved_by', { mode: 'number' }),
  completedAt: timestamp('completed_at'),
  cancelledBy: bigint('cancelled_by', { mode: 'number' }),
  cancelReason: text('cancel_reason'),
  laborCost: money('labor_cost'),
  partsCost: money('parts_cost'),
  documentCost: money('document_cost'),
  stooringCost: money('stooring_cost'),
  offDays: integer('off_days').notNull().default(0),
  offLastCountedDate: date('off_last_counted_date'),
  version: integer('version').notNull().default(1),
});

export const spkAssignments = pgTable(
  'spk_assignments',
  {
    id: id(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    spkId: bigint('spk_id', { mode: 'number' }).notNull(),
    sequenceNo: integer('sequence_no').notNull(),
    module: varchar('module', { length: 40 }).notNull(),
    stepConfig: jsonb('step_config').notNull().default({}),
    isOptional: boolean('is_optional').notNull().default(false),
    executorRoles: roleEnum('executor_roles').array().notNull(),
    verifierRole: roleEnum('verifier_role').notNull(),
    status: asgStatusEnum('status').notNull().default('Locked'),
    team: teamEnum('team'),
    locationLat: numeric('location_lat', { precision: 9, scale: 6 }),
    locationLng: numeric('location_lng', { precision: 9, scale: 6 }),
    locationAccuracyM: integer('location_accuracy_m'),
    locationCapturedAt: timestamp('location_captured_at'),
    locationCapture: locationCaptureEnum('location_capture'),
    stooringRateId: bigint('stooring_rate_id', { mode: 'number' }),
    stooringFee: money('stooring_fee'),
    assignedTo: bigint('assigned_to', { mode: 'number' }),
    claimedAt: timestamp('claimed_at'),
    openedAt: timestamp('opened_at'),
    executedBy: bigint('executed_by', { mode: 'number' }),
    startedAt: timestamp('started_at'),
    startEntered: boolean('start_entered').notNull().default(false),
    attemptNo: smallint('attempt_no').notNull().default(1),
    workedSeconds: integer('worked_seconds'),
    pausedSeconds: integer('paused_seconds'),
    submittedAt: timestamp('submitted_at'),
    verifiedBy: bigint('verified_by', { mode: 'number' }),
    verifiedAt: timestamp('verified_at'),
    selfVerified: boolean('self_verified').notNull().default(false),
    returnNote: text('return_note'),
    skipReason: text('skip_reason'),
    title: varchar('title', { length: 150 }),
    instructions: text('instructions'),
    nextUnlock: nextUnlockEnum('next_unlock').notNull().default('On_Submit'),
    joinMode: junctionModeEnum('join_mode').notNull().default('AND'),
    splitMode: junctionModeEnum('split_mode').notNull().default('AND'),
    splitDeciderRole: roleEnum('split_decider_role'),
    splitDefaultBranchKey: varchar('split_default_branch_key', { length: 40 }),
  },
  (table) => [unique().on(table.spkId, table.sequenceNo)],
);

export const spkApprovals = pgTable('spk_approvals', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  spkId: bigint('spk_id', { mode: 'number' }).notNull(),
  changeRequestId: bigint('change_request_id', { mode: 'number' }),
  stage: approvalStageEnum('stage').notNull(),
  action: approvalActionEnum('action').notNull(),
  actedBy: bigint('acted_by', { mode: 'number' }).notNull(),
  approverRole: roleEnum('approver_role').notNull(),
  actedAt: timestamp('acted_at').notNull().defaultNow(),
  note: text('note'),
  selfApproved: boolean('self_approved').notNull().default(false),
});

export const spkParts = pgTable('spk_parts', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  spkId: bigint('spk_id', { mode: 'number' }).notNull(),
  assignmentId: bigint('assignment_id', { mode: 'number' }),
  sku: varchar('sku', { length: 40 }),
  tyreSize: varchar('tyre_size', { length: 30 }),
  tyreId: bigint('tyre_id', { mode: 'number' }),
  partName: varchar('part_name', { length: 150 }).notNull(),
  forStep: varchar('for_step', { length: 13 }).notNull().default('Stock'),
  plannedQty: quantity('planned_qty').notNull().default('0'),
  qty: quantity('qty').notNull().default('0'),
  unitPrice: numeric('unit_price', { precision: 14, scale: 4 }).notNull().default('0'),
  source: partSourceEnum('source'),
  goodsIssueItemId: bigint('goods_issue_item_id', { mode: 'number' }),
  reversesLineId: bigint('reverses_line_id', { mode: 'number' }),
});

export const spkAttachments = pgTable('spk_attachments', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  spkId: bigint('spk_id', { mode: 'number' }).notNull(),
  assignmentId: bigint('assignment_id', { mode: 'number' }).notNull(),
  spkPartId: bigint('spk_part_id', { mode: 'number' }),
  spkServiceId: bigint('spk_service_id', { mode: 'number' }),
  checkItemId: bigint('check_item_id', { mode: 'number' }),
  attachmentType: attachmentEnum('attachment_type').notNull(),
  label: varchar('label', { length: 10 }),
  fileUrl: varchar('file_url', { length: 500 }).notNull(),
  fileName: varchar('file_name', { length: 255 }),
  mimeType: varchar('mime_type', { length: 100 }),
  sizeBytes: integer('size_bytes'),
  uploadedBy: bigint('uploaded_by', { mode: 'number' }).notNull(),
});

// §9.12 in-app notifications (DEC-125); device_id gets its reference with push_devices.
export const notifications = pgTable(
  'notifications',
  {
    id: id(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    userId: bigint('user_id', { mode: 'number' }).notNull(),
    kind: varchar('kind', { length: 20 }).notNull(),
    title: varchar('title', { length: 200 }).notNull(),
    body: text('body'),
    linkRecord: varchar('link_record', { length: 60 }),
    dedupeKey: varchar('dedupe_key', { length: 120 }),
    readAt: timestamp('read_at'),
  },
  (table) => [unique().on(table.userId, table.dedupeKey)],
);

export const notificationDeliveries = pgTable('notification_deliveries', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  notificationId: bigint('notification_id', { mode: 'number' }).notNull(),
  channel: varchar('channel', { length: 10 }).notNull(),
  deviceId: bigint('device_id', { mode: 'number' }),
  status: varchar('status', { length: 10 }).notNull().default('Pending'),
  sentAt: timestamp('sent_at'),
});

// One entry per table of §9 as its migration arrives. The drift test reads this list.
// §9.6 engine tables (TASK-201, DEC-144); no foreign keys here, as above: the SQL migrations hold them.
export const crStatusEnum = pgEnum('cr_status_t', CR_STATUSES);

export const spkPresets = pgTable('spk_presets', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  deletedAt: timestamp('deleted_at'),
  name: varchar('name', { length: 100 }).notNull(),
  category: spkCategoryEnum('category').notNull(),
  requiresDowntime: boolean('requires_downtime').notNull().default(true),
  version: integer('version').notNull().default(1),
  createdBy: bigint('created_by', { mode: 'number' }).notNull(),
  isActive: boolean('is_active').notNull().default(true),
});

export const spkPresetSteps = pgTable(
  'spk_preset_steps',
  {
    id: id(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    presetId: bigint('preset_id', { mode: 'number' }).notNull(),
    sequenceNo: integer('sequence_no').notNull(),
    module: varchar('module', { length: 40 }).notNull(),
    stepConfig: jsonb('step_config').notNull().default({}),
    isOptional: boolean('is_optional').notNull().default(false),
    executorRoles: roleEnum('executor_roles').array().notNull(),
    verifierRole: roleEnum('verifier_role').notNull(),
  },
  (table) => [unique().on(table.presetId, table.sequenceNo)],
);

export const stepTimeEvents = pgTable('step_time_events', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  assignmentId: bigint('assignment_id', { mode: 'number' }).notNull(),
  attemptNo: smallint('attempt_no').notNull(),
  event: varchar('event', { length: 8 }).notNull(),
  at: timestamp('at').notNull(),
  recordedAt: timestamp('recorded_at').notNull().defaultNow(),
  pauseReason: varchar('pause_reason', { length: 22 }),
  note: text('note'),
  enteredLate: boolean('entered_late').notNull().default(false),
  clockFlag: boolean('clock_flag').notNull().default(false),
  actorId: bigint('actor_id', { mode: 'number' }),
  onBehalfOf: varchar('on_behalf_of', { length: 150 }),
});

export const stepTimeCorrections = pgTable('step_time_corrections', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  eventId: bigint('event_id', { mode: 'number' }).notNull(),
  oldAt: timestamp('old_at').notNull(),
  newAt: timestamp('new_at').notNull(),
  reason: text('reason').notNull(),
  correctedBy: bigint('corrected_by', { mode: 'number' }).notNull(),
  correctedAt: timestamp('corrected_at').notNull().defaultNow(),
});

export const mobilisationLocationTrail = pgTable('mobilisation_location_trail', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  assignmentId: bigint('assignment_id', { mode: 'number' }).notNull(),
  attemptNo: smallint('attempt_no').notNull(),
  lat: numeric('lat', { precision: 9, scale: 6 }).notNull(),
  lng: numeric('lng', { precision: 9, scale: 6 }).notNull(),
  accuracyM: integer('accuracy_m'),
  recordedAt: timestamp('recorded_at').notNull(),
  receivedAt: timestamp('received_at').notNull().defaultNow(),
});

export const spkChangeRequests = pgTable('spk_change_requests', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  crNumber: varchar('cr_number', { length: 30 }).notNull().unique(),
  spkId: bigint('spk_id', { mode: 'number' }).notNull(),
  assignmentId: bigint('assignment_id', { mode: 'number' }).notNull(),
  requestedBy: bigint('requested_by', { mode: 'number' }).notNull(),
  reason: text('reason').notNull(),
  requestedChange: jsonb('requested_change').notNull(),
  revision: jsonb('revision'),
  revisedBy: bigint('revised_by', { mode: 'number' }),
  status: crStatusEnum('status').notNull().default('Submitted'),
  decidedBy: bigint('decided_by', { mode: 'number' }),
  decidedAt: timestamp('decided_at'),
  decisionNote: text('decision_note'),
  amendmentNoApplied: integer('amendment_no_applied'),
});

export const spkCheckItems = pgTable(
  'spk_check_items',
  {
    id: id(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    assignmentId: bigint('assignment_id', { mode: 'number' }).notNull(),
    lineNo: integer('line_no').notNull(),
    sku: varchar('sku', { length: 40 }),
    partItemTypeId: bigint('part_item_type_id', { mode: 'number' }),
    tyrePosition: varchar('tyre_position', { length: 10 }),
    label: varchar('label', { length: 150 }).notNull(),
    whatToCheck: text('what_to_check'),
    addedByExecutor: boolean('added_by_executor').notNull().default(false),
    conditionNote: text('condition_note'),
    decision: varchar('decision', { length: 7 }),
    unsafeToDrive: boolean('unsafe_to_drive').notNull().default(false),
    decidedBy: bigint('decided_by', { mode: 'number' }),
  },
  (table) => [unique().on(table.assignmentId, table.lineNo)],
);

// §9.6 workflow graph (TASK-318, DEC-183, DEC-198). Migration 0026 is the schema source.
export const spkGateways = pgTable('spk_gateways', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  spkId: bigint('spk_id', { mode: 'number' }).notNull(),
  kind: junctionKindEnum('kind').notNull(),
  status: gatewayStatusEnum('status').notNull().default('Locked'),
  splitDeciderRole: roleEnum('split_decider_role'),
  splitDefaultBranchKey: varchar('split_default_branch_key', { length: 40 }),
});

export const spkWorkflowEdges = pgTable('spk_workflow_edges', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  spkId: bigint('spk_id', { mode: 'number' }).notNull(),
  fromKind: workflowNodeKindEnum('from_kind').notNull(),
  fromId: bigint('from_id', { mode: 'number' }).notNull(),
  toKind: workflowNodeKindEnum('to_kind').notNull(),
  toId: bigint('to_id', { mode: 'number' }).notNull(),
  branchKey: varchar('branch_key', { length: 40 }),
  condition: jsonb('condition'),
  isDefault: boolean('is_default').notNull().default(false),
  active: boolean('active'),
  conditionResult: boolean('condition_result'),
});

export const spkJunctionDecisions = pgTable('spk_junction_decisions', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  spkId: bigint('spk_id', { mode: 'number' }).notNull(),
  ownerKind: workflowNodeKindEnum('owner_kind').notNull(),
  ownerId: bigint('owner_id', { mode: 'number' }).notNull(),
  deciderRole: roleEnum('decider_role').notNull(),
  defaultBranchKey: varchar('default_branch_key', { length: 40 }),
  decidedBy: bigint('decided_by', { mode: 'number' }),
  decidedAt: timestamp('decided_at'),
  decisionSource: junctionDecisionSourceEnum('decision_source'),
  conditionSnapshot: jsonb('condition_snapshot').notNull(),
  activeBranchKeys: text('active_branch_keys').array(),
  supersededAt: timestamp('superseded_at'),
});

export const spkWorkflowEvents = pgTable('spk_workflow_events', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  spkId: bigint('spk_id', { mode: 'number' }).notNull(),
  event: varchar('event', { length: 40 }).notNull(),
  nodeKind: workflowNodeKindEnum('node_kind').notNull(),
  nodeId: bigint('node_id', { mode: 'number' }).notNull(),
  edgeId: bigint('edge_id', { mode: 'number' }),
  decisionId: bigint('decision_id', { mode: 'number' }),
  outcome: varchar('outcome', { length: 16 }),
  detail: jsonb('detail').notNull().default({}),
  actorId: bigint('actor_id', { mode: 'number' }),
  at: timestamp('at').notNull().defaultNow(),
});

export const spkDocuments = pgTable('spk_documents', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  spkId: bigint('spk_id', { mode: 'number' })
    .notNull()
    .unique()
    .references(() => spks.id),
  snapshot: jsonb('snapshot').notNull(),
  templateVersion: integer('template_version').notNull(),
  checksum: char('checksum', { length: 64 }).notNull(),
  frozenAt: timestamp('frozen_at').notNull(),
  pdfKey: varchar('pdf_key', { length: 300 }),
  pdfSha256: char('pdf_sha256', { length: 64 }),
  pdfWrittenAt: timestamp('pdf_written_at'),
});

// §9.7, §9.8 parts inventory and the stock ledger (TASK-301, DEC-176); stock lots come with TASK-315.
export const stockTxEnum = pgEnum('stock_tx_t', STOCK_TX_TYPES);
export const reasonEnum = pgEnum('reason_t', REASONS);

/** `stockQty`, `averageCost` and `lastMovementAt` are written by the stock ledger only (BR-06). */
export const partsCatalog = pgTable('parts_catalog', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  deletedAt: timestamp('deleted_at'),
  sku: varchar('sku', { length: 40 }).notNull().unique(),
  partName: varchar('part_name', { length: 150 }).notNull(),
  category: varchar('category', { length: 60 }),
  unit: varchar('unit', { length: 10 }).$type<PartUnit>().notNull().default('pcs'),
  brand: varchar('brand', { length: 80 }),
  description: text('description'),
  stockQty: quantity('stock_qty').notNull().default('0'),
  reorderPoint: quantity('reorder_point').notNull().default('0'),
  averageCost: numeric('average_cost', { precision: 14, scale: 4 }).notNull().default('0'),
  rackLocation: varchar('rack_location', { length: 30 }),
  partItemTypeId: bigint('part_item_type_id', { mode: 'number' }),
  lastMovementAt: timestamp('last_movement_at'),
  isActive: boolean('is_active').notNull().default(true),
  version: integer('version').notNull().default(1),
});

export const goodsReceipts = pgTable('goods_receipts', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  deletedAt: timestamp('deleted_at'),
  grNumber: varchar('gr_number', { length: 30 }).notNull(),
  poNumber: varchar('po_number', { length: 40 }),
  vendorId: bigint('vendor_id', { mode: 'number' }),
  sourceSpkId: bigint('source_spk_id', { mode: 'number' }),
  invoiceNumber: varchar('invoice_number', { length: 60 }),
  receivedDate: date('received_date').notNull(),
  status: varchar('status', { length: 10 }).notNull().default('Draft'),
  createdBy: bigint('created_by', { mode: 'number' }).notNull(),
  postedBy: bigint('posted_by', { mode: 'number' }),
  postedAt: timestamp('posted_at'),
  version: integer('version').notNull().default(1),
});

export const goodsReceiptItems = pgTable(
  'goods_receipt_items',
  {
    id: id(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    goodsReceiptId: bigint('goods_receipt_id', { mode: 'number' }).notNull(),
    sku: varchar('sku', { length: 40 }).notNull(),
    qty: quantity('qty'),
    unitPrice: numeric('unit_price', { precision: 14, scale: 4 }),
    expiryDate: date('expiry_date'),
    rackLocation: varchar('rack_location', { length: 30 }),
  },
  (table) => [unique().on(table.id, table.sku)],
);

export const grCorrections = pgTable('gr_corrections', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  correctionNumber: varchar('correction_number', { length: 30 }).notNull().unique(),
  goodsReceiptItemId: bigint('goods_receipt_item_id', { mode: 'number' }).notNull(),
  qtyChange: quantity('qty_change').notNull().default('0'),
  newUnitPrice: numeric('new_unit_price', { precision: 14, scale: 4 }),
  reason: text('reason').notNull(),
  postedBy: bigint('posted_by', { mode: 'number' }).notNull(),
  postedAt: timestamp('posted_at').notNull().defaultNow(),
  invoiceFileUrl: varchar('invoice_file_url', { length: 500 }),
});

export const goodsIssues = pgTable('goods_issues', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  giNumber: varchar('gi_number', { length: 30 }).notNull().unique(),
  spkId: bigint('spk_id', { mode: 'number' }).notNull(),
  assignmentId: bigint('assignment_id', { mode: 'number' }).notNull(),
  vehicleId: bigint('vehicle_id', { mode: 'number' }).notNull(),
  issuedDate: date('issued_date').notNull(),
  issuedBy: bigint('issued_by', { mode: 'number' }).notNull(),
  reversesGiId: bigint('reverses_gi_id', { mode: 'number' }),
  reversalReason: text('reversal_reason'),
  reversalVerifiedBy: bigint('reversal_verified_by', { mode: 'number' }),
});

export const goodsIssueItems = pgTable('goods_issue_items', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  goodsIssueId: bigint('goods_issue_id', { mode: 'number' }).notNull(),
  sku: varchar('sku', { length: 40 }).notNull(),
  qty: quantity('qty').notNull(),
  unitCost: numeric('unit_cost', { precision: 14, scale: 4 }).notNull(),
});

export const stockAdjustments = pgTable('stock_adjustments', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  kind: varchar('kind', { length: 8 }).notNull().default('Opname'),
  saNumber: varchar('sa_number', { length: 30 }).notNull().unique(),
  adjustmentDate: date('adjustment_date').notNull(),
  rackFilter: varchar('rack_filter', { length: 30 }),
  status: varchar('status', { length: 16 }).notNull().default('Draft'),
  returnedReason: text('returned_reason'),
  countedBy: bigint('counted_by', { mode: 'number' }).notNull(),
  approvedBy: bigint('approved_by', { mode: 'number' }),
  selfApproved: boolean('self_approved').notNull().default(false),
  approvedAt: timestamp('approved_at'),
});

export const stockAdjustmentItems = pgTable(
  'stock_adjustment_items',
  {
    id: id(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    stockAdjustmentId: bigint('stock_adjustment_id', { mode: 'number' }).notNull(),
    sku: varchar('sku', { length: 40 }).notNull(),
    systemQty: quantity('system_qty').notNull(),
    physicalQty: quantity('physical_qty').notNull(),
    variance: quantity('variance').generatedAlwaysAs(sql`physical_qty - system_qty`),
    reasonCode: reasonEnum('reason_code'),
    explanation: text('explanation'),
    unitCost: numeric('unit_cost', { precision: 14, scale: 4 }),
    rackLocation: varchar('rack_location', { length: 30 }),
  },
  (table) => [unique().on(table.stockAdjustmentId, table.sku)],
);

export const stockCards = pgTable('stock_cards', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  sku: varchar('sku', { length: 40 }).notNull(),
  transactionType: stockTxEnum('transaction_type').notNull(),
  referenceDocId: varchar('reference_doc_id', { length: 30 }).notNull(),
  spkId: bigint('spk_id', { mode: 'number' }),
  vehicleId: bigint('vehicle_id', { mode: 'number' }),
  qtyIn: quantity('qty_in').notNull().default('0'),
  qtyOut: quantity('qty_out').notNull().default('0'),
  balanceAfter: quantity('balance_after').notNull(),
  unitCost: numeric('unit_cost', { precision: 14, scale: 4 }).notNull(),
  averageAfter: numeric('average_after', { precision: 14, scale: 4 }).notNull(),
  userId: bigint('user_id', { mode: 'number' }).notNull(),
  txAt: timestamp('tx_at').notNull().defaultNow(),
  goodsReceiptItemId: bigint('goods_receipt_item_id', { mode: 'number' }),
  goodsIssueItemId: bigint('goods_issue_item_id', { mode: 'number' }),
});

export const spkPurchases = pgTable('spk_purchases', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  spkId: bigint('spk_id', { mode: 'number' }).notNull(),
  assignmentId: bigint('assignment_id', { mode: 'number' }).notNull(),
  vendorId: bigint('vendor_id', { mode: 'number' }),
  vendorOther: varchar('vendor_other', { length: 150 }),
  receiptNumber: varchar('receipt_number', { length: 60 }),
  receiptDate: date('receipt_date').notNull(),
  calculatedTotal: money('calculated_total'),
  nothingBoughtReason: text('nothing_bought_reason'),
  boughtBy: bigint('bought_by', { mode: 'number' }).notNull(),
});

export const spkPurchaseLines = pgTable('spk_purchase_lines', {
  id: id(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  purchaseId: bigint('purchase_id', { mode: 'number' }).notNull(),
  spkPartId: bigint('spk_part_id', { mode: 'number' }).notNull(),
  kind: varchar('kind', { length: 5 }).notNull().default('Part'),
  sku: varchar('sku', { length: 40 }),
  itemName: varchar('item_name', { length: 150 }).notNull(),
  quantity: numeric('quantity', { precision: 10, scale: 2 }).notNull(),
  unit: varchar('unit', { length: 10 }).notNull().default('pcs'),
  unitPrice: numeric('unit_price', { precision: 14, scale: 2 }).notNull(),
  lineTotal: numeric('line_total', { precision: 14, scale: 2 }).notNull(),
  tyreId: bigint('tyre_id', { mode: 'number' }),
});

export const allTables: readonly PgTable[] = [
  idempotencyKeys,
  users,
  authSessions,
  passwordResetTokens,
  userRoles,
  rolePermissions,
  auditLogs,
  exportLogs,
  appSettings,
  storedFiles,
  userTablePreferences,
  chassisLayouts,
  vehicleClasses,
  partPositions,
  documentTypes,
  documentTypeClasses,
  pmPackages,
  pmTasks,
  vehiclePmSchedule,
  vendors,
  vehicles,
  assignmentModules,
  spks,
  spkDocuments,
  spkAssignments,
  spkApprovals,
  spkParts,
  spkAttachments,
  notifications,
  notificationDeliveries,
  spkPresets,
  spkPresetSteps,
  stepTimeEvents,
  stepTimeCorrections,
  mobilisationLocationTrail,
  spkChangeRequests,
  spkCheckItems,
  spkGateways,
  spkWorkflowEdges,
  spkJunctionDecisions,
  spkWorkflowEvents,
  partsCatalog,
  goodsReceipts,
  goodsReceiptItems,
  grCorrections,
  goodsIssues,
  goodsIssueItems,
  stockAdjustments,
  stockAdjustmentItems,
  stockCards,
  spkPurchases,
  spkPurchaseLines,
];
