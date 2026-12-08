import type {
  ApprovalDecisionAction,
  ApprovalStage,
  AttachmentType,
  CompletionLine,
} from '@bmi/shared';
import type { PersonRow, SpkDetailRow, SpkGateways, SpkRow, SpkStepRow } from './spks.js';

/** REQ-APR-002, DEC-128: an SPK waiting for creation approval, with its last Submit. */
export interface WaitingSpkRow extends SpkRow {
  requestedBy: PersonRow;
  /** DEC-167 [S2]: the requester's id, for the "you requested this" rule. */
  requestedById: number;
  submittedAt: Date;
  steps: SpkStepRow[];
}

/** REQ-APR-007, DEC-03: one Approve or Reject row of spk_approvals with its SPK. */
export interface DecisionRow {
  spkId: number;
  spkNumber: string;
  vehicle: { id: number; licensePlate: string; className: string };
  stage: ApprovalStage;
  action: ApprovalDecisionAction;
  /** The person, in the role the decision was taken in. */
  by: PersonRow;
  at: Date;
  selfApproved: boolean;
  reason: string | null;
  requestedBy: PersonRow;
}

/** DEC-167 [B1]: one attachment of a completion review step, before its file is read. */
export interface CompletionAttachmentRow {
  sequenceNo: number;
  name: string;
  slot: AttachmentType;
  fileId: number;
}

/** Plain filters (no SQL here: the gateway turns them into a query). */
export interface ApprovalGateway {
  /**
   * SPKs in Pending_Approval, not soft-deleted; search: contains, any case, in number, title or plate.
   * With `spkId`: that SPK in any status, for the review page of a decided item.
   */
  waitingCreation(filter: { search?: string; spkId?: number }): Promise<WaitingSpkRow[]>;
  /** DEC-166: the SPKs in Pending_Verification that wait for a completion decision. */
  waitingCompletion(filter: { search?: string; spkId?: number }): Promise<WaitingSpkRow[]>;
  /**
   * DEC-167 [B3, N8]: the completion review's head, the SPK in any status so a decided completion
   * still opens; null when there is no such SPK.
   */
  completionReview(spkId: number): Promise<SpkDetailRow | null>;
  /** DEC-167 [B1]: the part lines of the SPK (services join when TASK-401 creates its table). */
  completionLines(spkId: number): Promise<CompletionLine[]>;
  /** DEC-167 [N3]: the attachments of every step, by step and slot; empty steps are left out. */
  completionEvidence(spkId: number): Promise<CompletionAttachmentRow[]>;
  /** The decisions, newest first. */
  decisions(filter: { action?: ApprovalDecisionAction; spkId?: number }): Promise<DecisionRow[]>;
}

export interface ApprovalGateways extends SpkGateways {
  approvals: ApprovalGateway;
}
