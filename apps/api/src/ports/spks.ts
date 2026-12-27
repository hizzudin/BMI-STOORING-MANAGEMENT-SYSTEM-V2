import type {
  ApprovalAction,
  ComposerStep,
  ApprovalStage,
  AsgStatus,
  ConditionExpr,
  ConditionFieldRegistry,
  GatewayStatus,
  JunctionKind,
  JunctionMode,
  NextUnlock,
  Role,
  SpkCategory,
  SpkSource,
  SpkStatus,
  UnitKind,
  VehicleStatus,
  WorkflowRuntimeState,
} from '@bmi/shared';
import type { AuditGateway } from './accounts.js';
import type { CompletionEffects } from './completion-effects.js';
import type { StepTimeFacts, StoredTimeEvent } from './engine.js';
import type { IdempotencyGateway } from './idempotency.js';
import type { NotificationGateway } from './notifications.js';
import type { DocumentNumberGateway } from './numbering.js';
import type { PlannerApprovalState } from './planner-approval.js';
import type { ModuleUseGateway } from './registry.js';
import type { PresetUseGateway } from './spk-presets.js';
import type { SpkCancelSteps } from './spk-cancel-steps.js';
import type { SpkDocumentSourceGateway } from './spk-documents.js';
import type { TxHandle } from './unit-of-work.js';
import type {
  EngineDecisionRow,
  EngineEdgeRow,
  EngineGatewayRow,
  StoredWorkflowEventRow,
  WorkflowRuntime,
} from './workflow.js';

/** TASK-318: the full detail read source; it remains assignable to the obligations runtime state. */
export interface WorkflowDetailState extends WorkflowRuntimeState {
  gateways: EngineGatewayRow[];
  edges: EngineEdgeRow[];
  decisions: EngineDecisionRow[];
}

/** The fields a new SPK row is written with (§9.6); later tasks add the steps, parts and sources. */
export interface NewSpk {
  vehicleId: number;
  title: string;
  category: SpkCategory;
  requestSource: SpkSource;
  description: string;
  createdBy: number;
  requiresDowntime?: boolean;
  priority?: string;
  presetId?: number | null;
  breakdownReportId?: number | null;
  findingNote?: string | null;
}

/** The common fields Create SPK edits while the SPK is Draft or Rejected (REQ-SPK-001, DEC-126). */
export interface SpkFields {
  vehicleId: number;
  title: string;
  category: SpkCategory;
  priority: string;
  requiresDowntime: boolean;
  description: string;
  /** REQ-ENG-004, DEC-163: the preset version the SPK started from. */
  presetId: number | null;
}

/** §9.6 spks: the header of one SPK, with its vehicle and the number of its steps. */
export interface SpkRow {
  id: number;
  spkNumber: string;
  vehicleId: number;
  vehicle: { id: number; licensePlate: string; className: string };
  title: string;
  category: SpkCategory;
  requiresDowntime: boolean;
  requestSource: SpkSource;
  priority: string;
  description: string;
  status: SpkStatus;
  createdBy: number;
  /** TASK-212 [S12]: the creator's created_at, the start of the creation approval wait. */
  createdAt: Date;
  stepCount: number;
  /** REQ-ENG-004, DEC-163: the preset version the SPK started from; never followed. */
  presetId: number | null;
  /** DEC-166: when a Planner requested completion; null when no request waits. */
  completionRequestedAt: Date | null;
  version: number;
}

/** A vehicle Create SPK may offer, with its status (REQ-SPK-013). */
export interface SpkVehicleRow {
  id: number;
  licensePlate: string;
  className: string;
  status: VehicleStatus;
}

export interface SpkGateway {
  /** A Draft SPK with a number already taken from the sequence (TX-01 adds its steps). */
  insert(spk: NewSpk & { spkNumber: string }): Promise<number>;
  /** Not soft-deleted; `forUpdate` holds the SPK until the transaction ends. */
  findById(id: number, options?: { forUpdate?: boolean }): Promise<SpkRow | null>;
  /** REQ-SCH-001: the numbers of the open SPKs of each vehicle, oldest first; no entry when none. */
  openNumbersByVehicle(vehicleIds: readonly number[]): Promise<Map<number, string[]>>;
  /** NFR-03: refused with ConcurrentUpdateError when `version` is no longer current. */
  update(id: number, version: number, fields: SpkFields): Promise<void>;
  setStatus(id: number, version: number, status: SpkStatus): Promise<void>;
  /** spk_approvals is append-only: one row per decision or submit. */
  insertApproval(row: {
    spkId: number;
    stage: ApprovalStage;
    action: ApprovalAction;
    actedBy: number;
    approverRole: Role;
    note?: string | null;
    /** BR-03: the System Admin deciding its own work. */
    selfApproved?: boolean;
    /** Defaults to now; a decision takes the clock of the service. */
    actedAt?: Date;
  }): Promise<void>;
  /** T6, DEC-129: Cancelled with who and why, at the version on screen (NFR-03). */
  cancel(id: number, version: number, cancelled: { reason: string; by: number }): Promise<void>;

  /**
   * DEC-166, DEC-167: the completion writes. Each carries the version (NFR-03) and, as the second
   * line of defence, requires the SPK still Pending_Verification [N9]. `clearCompletionRequest` is
   * called inside the Return's or the cancel's transaction; that transaction owns the version.
   */
  requestCompletion(id: number, version: number, at: Date): Promise<void>;
  complete(id: number, version: number, done: { by: number; at: Date }): Promise<void>;
  rejectCompletion(id: number, version: number): Promise<void>;
  clearCompletionRequest(spkId: number): Promise<void>;
  vehicle(id: number): Promise<SpkVehicleRow | null>;
  /** Not Inactive and not soft-deleted, by plate. */
  vehiclesForNewSpk(): Promise<SpkVehicleRow[]>;

  /** REQ-SPK-010, REQ-SPK-015, DEC-127: one page, Urgent and High first, then newest first. */
  listPage(filter: SpkListFilter, page: { offset: number; limit: number }): Promise<SpkListRow[]>;
  countMatching(filter: SpkListFilter): Promise<number>;
  /** The vehicles that have an SPK that is not soft-deleted: the vehicle filter. */
  vehiclesWithSpks(): Promise<{ id: number; licensePlate: string }[]>;
  /** REQ-SPK-011: the steps, approval rows, vehicle and creator of one SPK. */
  detail(id: number): Promise<SpkDetailRow | null>;
  /**
   * DEC-140, DEC-156, DEC-157 [8]: the distinct active users that hold a step of the SPK or last
   * submitted one (`assigned_to`, `executed_by`), by id.
   */
  stepPeople(spkId: number): Promise<number[]>;
  /** TASK-319: active named users and role for the optional step assignee selector. */
  activeAssignees(): Promise<{ id: number; name: string; role: Role }[]>;
}

/** Plain filters for SPKList (no SQL here: the gateway turns them into a query). */
export interface SpkListFilter {
  /** The statuses of the tab; absent for All and My steps. */
  statuses?: readonly SpkStatus[];
  /** My steps: an Open or In_Progress step assigned to the user, or unassigned for one of its roles. */
  mineOf?: { userId: number; roles: readonly Role[] };
  /** Contains, any case, in the SPK number, the title or the plate. */
  search?: string;
  category?: SpkCategory;
  vehicleId?: number;
}

/** A person as the SPK pages name them (users.name, the role of user_roles and the NIP, DEC-172). */
export interface PersonRow {
  name: string;
  role: Role | null;
  nip: string | null;
}

/** One step as SPKList and SPKDetail need it. */
export interface SpkStepRow extends StepTimeFacts {
  id: number;
  sequenceNo: number;
  /** assignment_modules.code: decides the step's execute capability (DEC-146). */
  module: string;
  name: string;
  /** DEC-170: assignment_modules.icon, for the step card's module icon. */
  icon: string | null;
  status: AsgStatus;
  executorRoles: Role[];
  verifierRole: Role;
  assignee: PersonRow | null;
  openedAt: Date | null;
  submittedAt: Date | null;
  verifiedAt: Date | null;
  verifiedBy: PersonRow | null;
  /** TASK-204 (DEC-95, DEC-153): what the step policies read. */
  assignedTo: number | null;
  tracksWorkTime: boolean;
  /** TASK-205 (BR-03, REQ-ENG-015): the last submitter, the Setup-mode mark and the attempt. */
  executedBy: number | null;
  /** DEC-167 [B2]: the same person as a name, for the completion review. */
  executedByPerson: PersonRow | null;
  selfVerified: boolean;
  attemptNo: number;
  /** TASK-318: the per-step general settings and the plan-time split configuration. */
  title: string | null;
  nextUnlock: NextUnlock;
  joinMode: JunctionMode;
  splitMode: JunctionMode;
  splitDeciderRole: Role | null;
  splitDefaultBranchKey: string | null;
}

/** SPKList: the SPK, its creator and its current step (DEC-147, `currentStepOf`). */
export interface SpkListRow extends SpkRow {
  creator: PersonRow;
  currentStep: SpkStepRow | null;
  /** TASK-318: derived start labels by step id, when the gateway read the graph. */
  stepLabels?: Map<number, string>;
}

export interface SpkApprovalRow {
  stage: ApprovalStage;
  action: ApprovalAction;
  actedById: number;
  by: PersonRow;
  actedAt: Date;
  note: string | null;
  selfApproved: boolean;
}

/** SPKDetail: the SPK with everything phase 1 shows (DEC-127). */
export interface SpkDetailRow extends SpkRow {
  vehicleUnitKind: UnitKind;
  vehicleOdometer: number;
  creator: PersonRow;
  steps: SpkStepRow[];
  approvals: SpkApprovalRow[];
  /** TASK-204: every step's time log, by step, attempt and id, at its effective time. */
  timeEvents: StoredTimeEvent[];
  /** NUMERIC(14,2) as decimal strings. */
  costs: { labor: string; parts: string; document: string; stooring: string };
  /** TASK-318: the live workflow rows the completion guards read. */
  workflow: WorkflowDetailState;
  workflowEvents: StoredWorkflowEventRow[];
  workflowPeople: Map<number, PersonRow>;
}

/**
 * TASK-207 (REQ-SPK-017): a step as stored, with its row id and place. The verifier is any role:
 * the composer writes Planner or System Admin, but a stored row is read as it is.
 */
export type SavedStep = Omit<ComposerStep, 'verifierRole'> & {
  id: number;
  /** Canonical node key `Step:<id>`. */
  key: string;
  sequenceNo: number;
  verifierRole: Role;
  title: string | null;
  instructions: string | null;
  nextUnlock: NextUnlock;
  joinMode: JunctionMode;
  splitMode: JunctionMode;
  splitDeciderRole: Role | null;
  splitDefaultBranchKey: string | null;
  assignedTo?: number | null;
};

export interface SavedGateway {
  id: number;
  key: string;
  kind: JunctionKind;
  status: GatewayStatus;
  splitDeciderRole: Role | null;
  splitDefaultBranchKey: string | null;
}

export interface SavedEdge {
  id: number;
  fromKey: string;
  toKey: string;
  branchKey: string | null;
  condition: ConditionExpr | null;
  isDefault: boolean;
  active: boolean | null;
  conditionResult: boolean | null;
}

export interface SpkPlanRead {
  steps: SavedStep[];
  gateways: SavedGateway[];
  edges: SavedEdge[];
}

export interface SpkPlanStepWrite extends ComposerStep {
  key: string;
  title: string | null;
  instructions: string | null;
  nextUnlock: NextUnlock;
  joinMode: JunctionMode;
  splitMode: JunctionMode;
  splitDeciderRole: Role | null;
  splitDefaultBranchKey: string | null;
  assignedTo?: number | null;
}

export interface SpkGatewayWrite {
  key: string;
  kind: JunctionKind;
  splitDeciderRole: Role | null;
  splitDefaultBranchKey: string | null;
}

export interface SpkEdgeWrite {
  from: string;
  to: string;
  branchKey: string | null;
  condition: ConditionExpr | null;
  isDefault: boolean;
}

export interface SpkPlanWrite {
  steps: SpkPlanStepWrite[];
  gateways: SpkGatewayWrite[];
  edges: SpkEdgeWrite[];
}

/**
 * DEC-160: a replace met a step that carries data the composer does not write (a team, a location,
 * a rate, an assignee, an open time, time events, attachments or parts). A defect, never a user
 * error: such a step exists only past Draft, and the freeze trigger keeps steps of those SPKs.
 */
export class StepReplaceDefectError extends Error {
  constructor(spkId: number) {
    super(`SPK ${spkId} has a step with data the composer does not write; its steps were kept.`);
    this.name = 'StepReplaceDefectError';
  }
}

/** §9.6 spk_assignments as the composer writes them (DEC-159: the whole list on each save). */
export interface SpkStepGateway {
  /** By sequence_no; a step_config without options or details reads them as empty. */
  list(spkId: number): Promise<SavedStep[]>;
  /** Deletes the steps and writes these as 1..n with step_config { options, details }. */
  replace(spkId: number, steps: readonly ComposerStep[]): Promise<void>;
  /** DEC-167 [B4]: the step statuses the completion request checks, without the composer read. */
  statuses(spkId: number): Promise<{ sequenceNo: number; status: AsgStatus }[]>;
  /** TASK-318: the steps plus their saved gateways and edges. */
  readPlan(spkId: number): Promise<SpkPlanRead>;
  /** TASK-318: replace steps, gateways and edges together inside the caller's transaction. */
  replacePlan(spkId: number, plan: SpkPlanWrite): Promise<void>;
}

export interface SpkGateways {
  /** DEC-172 [B1]: the transaction of this unit of work, for the module document hooks. */
  tx: TxHandle;
  spks: SpkGateway;
  numbers: DocumentNumberGateway;
  audit: AuditGateway;
  notifications: NotificationGateway;
  /** REQ-NTF-005: Planners hear of a submitted SPK only while the switch covers its kind. */
  plannerApproval: { read(): Promise<PlannerApprovalState> };
  /** NFR-01, TX-22: a retried cancel replays its answer. */
  idempotency: IdempotencyGateway;
  /** TX-14, DEC-140: the approver cancel's steps before Cancelled. */
  cancelSteps: SpkCancelSteps;
  /** TASK-207: the composer's steps and the module rows they use. */
  steps: SpkStepGateway;
  modules: ModuleUseGateway;
  /** TASK-208, DEC-163: the preset an SPK names (lock order: SPK, presets, modules). */
  presets: PresetUseGateway;
  /** TX-13, DEC-166: the effects of T13 after the SPK is Completed, still inside the transaction. */
  completionEffects: CompletionEffects;
  /** TASK-212: the SPK document reads (creator/approver NIPs, attachments, costs, placement). */
  document: SpkDocumentSourceGateway;
  /** TASK-318: core condition catalogue merged with the registered modules' declarations. */
  conditionsRegistry: ConditionFieldRegistry;
  /** TASK-318: the tx-scoped workflow engine used by T3/T13 and completion requests. */
  workflow: WorkflowRuntime;
}
