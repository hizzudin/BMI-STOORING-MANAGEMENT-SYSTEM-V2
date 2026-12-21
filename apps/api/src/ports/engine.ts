import type {
  AsgStatus,
  AttachmentType,
  JunctionMode,
  NextUnlock,
  PauseReason,
  PermissionCode,
  Role,
  SpkStatus,
  TimeEventKind,
} from '@bmi/shared';
import type { AuditGateway } from './accounts.js';
import type { FileStatus } from './files.js';
import type { IdempotencyGateway } from './idempotency.js';
import type { NotificationGateway } from './notifications.js';
import type { TxHandle } from './unit-of-work.js';
import type { ConditionCatalog } from './conditions.js';
import type { WorkflowDataGateway } from './workflow-data.js';

/** §9.6 spks: what the engine reads of the SPK it holds. */
export interface EngineSpkRow {
  id: number;
  spkNumber: string;
  status: SpkStatus;
  version: number;
  title: string;
  licensePlate: string;
}

/** §9.6 spk_assignments: one step as the engine moves it. */
export interface EngineStepRow extends StepTimeFacts {
  id: number;
  sequenceNo: number;
  module: string;
  /** assignment_modules.name, for the notices. */
  moduleName: string;
  /** DEC-170: assignment_modules.icon, for the step banner and card. */
  moduleIcon: string | null;
  status: AsgStatus;
  executorRoles: Role[];
  assignedTo: number | null;
  /** users.name of the assignee (DEC-153: "This step is assigned to <name>."). */
  assigneeName: string | null;
  assigneeRole: Role | null;
  attemptNo: number;
  /** The frozen step options, handed to the module's hooks (DEC-149). */
  stepConfig: unknown;
  /** DEC-95: assignment_modules.tracks_work_time of the step's module. */
  tracksWorkTime: boolean;
  openedAt: Date | null;
  startedAt: Date | null;
  startEntered: boolean;
  submittedAt: Date | null;
  executedBy: number | null;
  /** TASK-205 (§9.6): the note of the last Return, and the role that verifies (information only). */
  returnNote: string | null;
  verifierRole: Role;
  /** TASK-318: the per-step general settings and plan-time split configuration. */
  title: string | null;
  nextUnlock: NextUnlock;
  joinMode: JunctionMode;
  splitMode: JunctionMode;
  splitDeciderRole: Role | null;
  splitDefaultBranchKey: string | null;
}

/** TASK-204: what the step time log says of a step now (specs/design.md 5.28). */
export interface StepTimeFacts {
  /** The last Pause or Resume of the current attempt, by id, is a Pause (DEC-153 review 15). */
  paused: boolean;
  pausedAt: Date | null;
  pauseReason: PauseReason | null;
  pauseNote: string | null;
  /** At least one Start, Pause, Resume or Submit event, of any attempt. */
  hasTimeEvents: boolean;
}

/** A person as the step time log names them. */
export interface TimePerson {
  name: string;
  role: Role | null;
}

/** §9.6 step_time_corrections: one correction of an event (append-only). */
export interface StoredCorrection {
  id: number;
  oldAt: Date;
  newAt: Date;
  reason: string;
  correctedBy: TimePerson;
  correctedAt: Date;
}

/** §9.6 step_time_events: one event with its effective time (the latest correction wins). */
export interface StoredTimeEvent {
  id: number;
  stepId: number;
  attemptNo: number;
  event: TimeEventKind;
  /** The effective time. */
  at: Date;
  /** The time the event was recorded with. */
  eventAt: Date;
  recordedAt: Date;
  pauseReason: PauseReason | null;
  note: string | null;
  enteredLate: boolean;
  clockFlag: boolean;
  actorId: number | null;
  actor: TimePerson | null;
  onBehalfOf: string | null;
  corrections: StoredCorrection[];
}

/** A row the engine appends to step_time_events. */
export interface NewTimeEvent {
  stepId: number;
  attemptNo: number;
  event: TimeEventKind;
  at: Date;
  recordedAt: Date;
  pauseReason?: PauseReason;
  note?: string;
  enteredLate?: boolean;
  clockFlag?: boolean;
  /** Null for a System event (a change request pause or resume, an Open). */
  actorId: number | null;
  onBehalfOf?: string;
}

/** An unassigned step is claimed by the actor that starts or first acts on it (REQ-ENG-011). */
export type Claim = { userId: number; at: Date } | null;

/** TASK-206: a user an assign may name, read FOR SHARE so it is not deactivated meanwhile. */
export interface AssigneeRow {
  id: number;
  name: string;
  role: Role;
  /** `is_active` and not soft-deleted. */
  active: boolean;
  /** DEC-157 [3]: the role holds the step module's execute capability (true when it has none). */
  holdsCapability: boolean;
}

/** §9.12 stored_files: what a submit checks of each file (8.1, DEC-139). */
export interface EngineFileRow {
  id: number;
  status: FileStatus;
  uploadedBy: number;
  attachedAt: Date | null;
  originalName: string | null;
  rejectReason: string | null;
}

/**
 * TASK-202 (specs/design.md 5.25): the rows a step submit locks, always in the order SPK, steps,
 * files, so two submits, an approval or a cancel on the same SPK queue instead of deadlocking.
 */
export interface StepGateway {
  /** The SPK held for update; null when absent or soft-deleted. */
  lockSpk(spkId: number): Promise<EngineSpkRow | null>;
  /** The SPK's steps held for update, by `sequence_no`. */
  lockSteps(spkId: number): Promise<EngineStepRow[]>;
  /** TASK-204: the same rows without a lock, for the step page (a read never queues a writer). */
  readSpk(spkId: number): Promise<EngineSpkRow | null>;
  readSteps(spkId: number): Promise<EngineStepRow[]>;
  /** These files held for update, by id; an unknown id is left out. */
  lockFiles(fileIds: readonly number[]): Promise<EngineFileRow[]>;
  /** Submitted with its effective time, its executor, the cached times (DEC-87) and the claim. */
  markSubmitted(
    stepId: number,
    submitted: { at: Date; by: number; worked: number | null; paused: number | null; claim: Claim },
  ): Promise<void>;
  /** Locked to Open with `opened_at`, and its Open event (DEC-87, DEC-153). */
  open(stepId: number, at: Date): Promise<void>;
  /** TASK-204: every event of the step, by attempt then id, at its effective time. */
  stepEvents(stepId: number): Promise<StoredTimeEvent[]>;
  /** Appends one event; returns its id. */
  appendTimeEvent(row: NewTimeEvent): Promise<number>;
  /** Open to In_Progress by Start (REQ-ENG-012), with `started_at` and `start_entered`. */
  markStarted(stepId: number, started: { at: Date; entered: boolean; claim: Claim }): Promise<void>;
  /** Open to In_Progress by a first action, without `started_at` (REQ-ENG-017). */
  markInProgress(stepId: number, claim: Claim): Promise<void>;
  appendCorrection(row: {
    eventId: number;
    oldAt: Date;
    newAt: Date;
    reason: string;
    correctedBy: number;
    correctedAt: Date;
  }): Promise<void>;
  setStartedAt(stepId: number, at: Date): Promise<void>;
  setSubmittedAt(stepId: number, at: Date): Promise<void>;
  cacheTimes(stepId: number, worked: number, paused: number): Promise<void>;
  /** REQ-FUP-009: attached files are never expired. */
  attachFiles(fileIds: readonly number[], at: Date): Promise<void>;
  /** REQ-ENG-005: Submitted to Verified with the verifier and the Setup-mode mark (BR-03). */
  markVerified(
    stepId: number,
    verified: { by: number; at: Date; selfVerified: boolean },
  ): Promise<void>;
  /**
   * REQ-ENG-005, REQ-ENG-015: Submitted to Open in a new attempt with the return note; the next
   * attempt needs Start again. Returns the new attempt number.
   */
  markReturned(stepId: number, returned: { note: string }): Promise<number>;
  /** REQ-ENG-010: the step's attached files by slot (§9.1 attachment_t order), then id. */
  attachments(spkId: number, stepId: number): Promise<{ slot: AttachmentType; fileId: number }[]>;
  /** DEC-157 [6]: an unassigned step is claimed by a Pause or Resume (assigned_to, claimed_at). */
  claim(stepId: number, claim: { userId: number; at: Date }): Promise<void>;
  /** TASK-206: assign, reassign (a holder) or release (null); also `updated_at`, nothing else. */
  setAssignee(stepId: number, holder: { userId: number; at: Date } | null): Promise<void>;
  /** TASK-206: the user an assign names, FOR SHARE; null when absent. */
  assignee(userId: number, capability: PermissionCode | null): Promise<AssigneeRow | null>;
  /** TASK-206: the active users of these roles whose role holds the capability (null: any). */
  assignees(
    roles: readonly Role[],
    capability: PermissionCode | null,
  ): Promise<{ id: number; name: string; role: Role }[]>;
  /** NFR-03 on the version read under the lock; `startedAt` with T7. */
  moveSpk(spkId: number, version: number, status: SpkStatus, startedAt?: Date): Promise<void>;
  /** DEC-167 [S12]: a Return withdraws a waiting completion request (defensive, T12). */
  clearCompletionRequest(spkId: number): Promise<void>;
}

export interface EngineGateways {
  /** DEC-149: the transaction itself, opaque, on which a module's own gateways are built. */
  tx: TxHandle;
  steps: StepGateway;
  audit: AuditGateway;
  notifications: NotificationGateway;
  idempotency: IdempotencyGateway;
  workflow: WorkflowDataGateway;
  conditions: ConditionCatalog;
}
