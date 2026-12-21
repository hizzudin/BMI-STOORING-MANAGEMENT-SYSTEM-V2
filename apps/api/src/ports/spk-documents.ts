import type {
  AsgStatus,
  AttachmentType,
  DocumentPlacement,
  PauseReason,
  Role,
  SpkCategory,
  SpkDocument,
  SpkDocumentV2,
  SpkDocumentV3,
  SpkSource,
  SpkStatus,
  TimeEventKind,
} from '@bmi/shared';
import type { TxHandle } from './unit-of-work.js';

/**
 * TASK-212 (DEC-171, DEC-172, §9.6 `spk_documents`): the frozen document row. The snapshot is the
 * Completed artifact; the three PDF columns are set together exactly once by the worker.
 */
export interface StoredDocument {
  spkId: number;
  /** DEC-174 [B1]: the stored snapshot carries the shape of its own `templateVersion`. */
  snapshot: SpkDocument | SpkDocumentV2 | SpkDocumentV3;
  templateVersion: number;
  /** The full SHA-256 of the canonical snapshot (the footer prints its first 8 uppercase hex). */
  checksum: string;
  frozenAt: Date;
  /** Set with the completed PDF, once; null until then. */
  pdf: { key: string; sha256: string; writtenAt: Date } | null;
}

export interface SpkDocumentGateway {
  /**
   * One row per SPK: the completion replay and a parallel decision keep the first row. The trigger
   * refuses every later change of the frozen columns.
   */
  insert(row: {
    spkId: number;
    snapshot: SpkDocument | SpkDocumentV2 | SpkDocumentV3;
    templateVersion: number;
    checksum: string;
    frozenAt: Date;
  }): Promise<void>;
  read(spkId: number): Promise<StoredDocument | null>;
  /**
   * DEC-172: the completed PDF, set once. A second call with the same key/sha is a no-op (a retried
   * worker); anything else is refused by the trigger.
   */
  setPdf(spkId: number, pdf: { key: string; sha256: string; writtenAt: Date }): Promise<void>;
}

/** A person of the document, with the cap identity: name, role and NIP (DEC-172 [S3]). */
export interface DocumentPerson {
  id: number;
  name: string;
  role: Role | null;
  nip: string | null;
}

/** The creation or completion approval stamp (§9.6 `spk_approvals`). */
export interface DocumentApprovalSource {
  stage: 'Creation' | 'Completion';
  action: 'Approve';
  by: DocumentPerson;
  approverRole: Role;
  at: Date;
  selfApproved: boolean;
}

/** One step time event as the document reads it: the effective time, the pause reason and the marks. */
export interface DocumentTimeEvent {
  attemptNo: number;
  event: TimeEventKind;
  at: Date;
  enteredLate: boolean;
  reason?: PauseReason;
  note?: string | null;
}

/** REQ-SPKD-007, DEC-33: an attachment printed as text only (name, type, uploader, time). */
export interface DocumentFileRow {
  name: string;
  type: AttachmentType;
  uploadedBy: string;
  at: Date;
}

/** One creation-section field label the document prints for the step's work content (DEC-174 [B3]). */
export interface DocumentCreationField {
  key: string;
  label: string;
}

/** The actual part line of a step: a name and a quantity, never a price (DEC-173, DEC-174 [B3]). */
export interface DocumentPartLineSource {
  name: string;
  qty: string;
}

/** DEC-172 [S2]: the per-step money; null prints "—" (the line is not known yet). */
export interface DocumentStepSource {
  id: number;
  sequenceNo: number;
  module: string;
  name: string;
  /** TASK-318: the saved step Title; the model falls back to the module name. */
  title: string | null;
  status: AsgStatus;
  tracksWorkTime: boolean;
  /** DEC-172 [B1]: the frozen options the module's documentRows parses. */
  stepConfig: unknown;
  /** DEC-174 [B3]: the module's creation-schema field labels; only `step_config.details` values print. */
  creationSchema: DocumentCreationField[] | null;
  /** DEC-173: the actual part lines of the step (name and quantity, never a price). */
  partLines: DocumentPartLineSource[];
  /** DEC-174 [B4]: the first save/action of a module without work time; null never becomes a start. */
  firstActionAt: Date | null;
  /** DEC-174 [S1]: the stooring area of a Mobilisasi step (TASK-405); null prints "—". */
  stooringArea: string | null;
  executedBy: DocumentPerson | null;
  verifiedBy: DocumentPerson | null;
  selfVerified: boolean;
  events: readonly DocumentTimeEvent[];
  files: readonly DocumentFileRow[];
  /** DEC-174 [S2]: the placement snapshot of this step, only while it has rows; never global. */
  placement: DocumentPlacement | null;
  /** The actual Stock lines of the step, summed; null when it has none. */
  partsCost: string | null;
  /** DEC-171: the stooring/mobilisasi fee of the step; null when it has none. */
  stooringFee: string | null;
}

/** TASK-318: one gateway or evaluated split row of the v3 Workflow decisions section. */
export interface DocumentWorkflowDecisionSource {
  key: string;
  title: string;
  mode: 'AND' | 'XOR' | 'OR';
  direction: 'Split' | 'Join';
  status: 'Locked' | 'Pending' | 'Needs_Decision' | 'Done';
  activeBranchKeys: string[];
  notTakenBranchKeys: string[];
  decider: { name: string; role: Role | null } | null;
  decidedAt: Date | null;
  source: 'Auto' | 'Manual' | 'Default' | null;
}

/** The SPK header the document prints. */
export interface DocumentSpk {
  id: number;
  spkNumber: string;
  title: string;
  category: SpkCategory;
  priority: string;
  source: SpkSource;
  status: SpkStatus;
  description: string;
  /** REQ-BRK-006: the breakdown report reference; null until TASK-501. */
  reportReference: string | null;
  createdAt: Date;
  /** NFR-03: the SPK row version the PDF request sends back. */
  version: number;
  vehicle: { licensePlate: string; className: string };
}

/**
 * Everything the frozen model is built from, read in one transaction. DEC-172 [S2]: the cost sources
 * today are `spk_parts` (actual Stock lines), `spk_assignments.stooring_fee` and the four cached
 * `spks.*_cost` totals. DEC-174 [S2]: the placement is a per-step read; it stays null until
 * TASK-508/509 supplies the snapshot on the step that has one.
 */
export interface DocumentSource {
  spk: DocumentSpk;
  creator: DocumentPerson;
  creationApproval: DocumentApprovalSource | null;
  completionApproval: DocumentApprovalSource | null;
  /** DEC-171: the last Completion/Request_Completion time, the start of the completion wait. */
  completionRequestedAt: Date | null;
  steps: DocumentStepSource[];
  /** TASK-318: derived start labels (1a/1b) or ordinary sequence numbers, by step id. */
  stepLabels: ReadonlyMap<number, string>;
  workflowDecisions: DocumentWorkflowDecisionSource[];
  costs: { parts: string; services: string; document: string; stooring: string };
}

/** The document reads of one SPK; null when the SPK does not exist (soft-deleted). */
export interface SpkDocumentSourceGateway {
  read(spkId: number): Promise<DocumentSource | null>;
}

/** The transaction and the document rows, for a service that needs the module document hooks. */
export interface SpkDocumentGateways {
  /** DEC-172 [B1]: the module document hooks are bound to this transaction. */
  tx: TxHandle;
  documents: SpkDocumentGateway;
}
