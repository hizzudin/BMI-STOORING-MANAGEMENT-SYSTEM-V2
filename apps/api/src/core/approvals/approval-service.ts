import {
  composerChecks,
  SPK_MACHINE,
  transition,
  workflowBlockers,
  type AttachmentType,
  type ComposerStep,
} from '@bmi/shared';
import type {
  ApprovalCountResponse,
  ApprovalDecision,
  ApprovalDecisionRequest,
  ApprovalHistoryQuery,
  ApprovalHistoryResponse,
  ApprovalInboxItem,
  ApprovalInboxQuery,
  ApprovalInboxResponse,
  ApprovalKind,
  ApprovalReview,
  ApprovalReviewResponse,
  CompletionReview,
  CompletionReviewResponse,
  SpkPriority,
  StoredFile,
} from '@bmi/shared';
import type {
  CompletionAttachmentRow,
  ApprovalGateways,
  DecisionRow,
  WaitingSpkRow,
} from '../../ports/approvals.js';
import type { ClockPort } from '../../ports/clock.js';
import type { FileViews } from '../../ports/files.js';
import type { IdempotentRequest } from '../../ports/idempotency.js';
import type { PersonRow, SpkApprovalRow, SpkDetailRow, SpkStepRow } from '../../ports/spks.js';
import type { UnitOfWork } from '../../ports/unit-of-work.js';
import { runIdempotent, type IdempotentResponse } from '../idempotency/run-idempotent.js';
import {
  ActionRefusedError,
  allowedActions,
  assertAllowed,
  isSelfDecision,
  NOT_ALLOWED,
  refusalOf,
  type Actor,
} from '../iam/actions.js';
import { plannerApprovalOn } from '../iam/capabilities.js';
import { CompletionConflictError } from '../spk/completion-policies.js';
import { SpkInvalidError, SpkNotFoundError } from '../spk/spk-service.js';
import {
  APPROVAL_MESSAGES,
  APPROVAL_POLICIES,
  approvalEligibilityRefusal,
  inInbox,
  type ApprovalItem,
} from './can-approve.js';

/**
 * HTTP 409 (TX-02, DEC-160 S4): a step of the waiting SPK no longer passes the checks of
 * REQ-REG-004, because a module row changed after the submit. The sentence is the check's.
 */
export class ApprovalStepCheckError extends Error {
  constructor(sentence: string) {
    super(sentence);
    this.name = 'ApprovalStepCheckError';
  }
}

/** DEC-127, DEC-128: Urgent and High first. */
const URGENCY_RANK: Readonly<Record<string, number>> = { Urgent: 0, High: 1, Normal: 2 };
const rankOf = (priority: string) => URGENCY_RANK[priority] ?? 3;

const person = (row: PersonRow) => ({ name: row.name, role: row.role });
const iso = (date: Date | null) => (date ? date.toISOString() : null);
const cents = (amount: string) => Math.round(Number(amount) * 100);
const totalOf = (costs: { labor: string; parts: string; document: string; stooring: string }) =>
  (
    [costs.parts, costs.labor, costs.document, costs.stooring].reduce(
      (sum, amount) => sum + cents(amount),
      0,
    ) / 100
  ).toFixed(2);

const creationItem = (row: WaitingSpkRow, plannerKinds: readonly ApprovalKind[]): ApprovalItem => ({
  kind: 'spk_creation',
  ownerId: row.createdBy,
  requestedById: row.requestedById,
  waiting: row.status === 'Pending_Approval',
  plannerKinds,
});

const completionItem = (
  row: WaitingSpkRow,
  plannerKinds: readonly ApprovalKind[],
): ApprovalItem => ({
  kind: 'spk_completion',
  ownerId: row.createdBy,
  requestedById: row.requestedById,
  waiting: row.status === 'Pending_Verification' && row.completionRequestedAt !== null,
  plannerKinds,
});

const completionItemOf = (
  row: SpkDetailRow,
  requestedById: number | null,
  plannerKinds: readonly ApprovalKind[],
  waiting: boolean,
): ApprovalItem => ({
  kind: 'spk_completion',
  ownerId: row.createdBy,
  requestedById,
  waiting,
  plannerKinds,
});

/**
 * DEC-167 [C1]: a completion waits when its last request is newer than the last completion
 * decision; after Request, Reject, Request the second request waits and the old rejection is past.
 */
const isWaiting = (
  row: SpkDetailRow,
  asked: SpkApprovalRow | null,
  decision: SpkApprovalRow | null,
): boolean => {
  if (row.status !== 'Pending_Verification' || row.completionRequestedAt === null) return false;
  if (asked === null) return false;
  if (decision === null) return true;
  return row.approvals.indexOf(asked) > row.approvals.indexOf(decision);
};

/** DEC-166: the last completion request and the last completion decision of an SPK. */
const lastRequest = (approvals: readonly SpkApprovalRow[]) =>
  approvals.findLast((row) => row.stage === 'Completion' && row.action === 'Request_Completion') ??
  null;

const lastDecision = (approvals: readonly SpkApprovalRow[]) =>
  approvals.findLast(
    (row) => row.stage === 'Completion' && (row.action === 'Approve' || row.action === 'Reject'),
  ) ?? null;

function decisionOf(row: DecisionRow): ApprovalDecision {
  return {
    action: row.action,
    by: person(row.by),
    at: row.at.toISOString(),
    selfApproved: row.selfApproved,
    reason: row.reason,
  };
}

function approvalOf(row: SpkApprovalRow): ApprovalDecision {
  return {
    action: row.action === 'Reject' ? 'Reject' : 'Approve',
    by: person(row.by),
    at: row.actedAt.toISOString(),
    selfApproved: row.selfApproved,
    reason: row.note,
  };
}

/** DEC-167 [N3]: the evidence of one step, by slot, only for steps that have files. */
/** DEC-167 [I5]: the evidence slots read inside the transaction, the files resolved after it. */
type CompletionReviewData = {
  review: Omit<CompletionReview, 'evidence'> & {
    evidence: {
      sequenceNo: number;
      name: string;
      slots: { slot: AttachmentType; fileIds: number[] }[];
    }[];
  };
  fileIds: number[];
};

function evidenceSlots(
  rows: readonly CompletionAttachmentRow[],
): CompletionReviewData['review']['evidence'] {
  const byStep = new Map<number, { name: string; slots: Map<AttachmentType, number[]> }>();
  for (const row of rows) {
    const step = byStep.get(row.sequenceNo) ?? { name: row.name, slots: new Map() };
    step.slots.set(row.slot, [...(step.slots.get(row.slot) ?? []), row.fileId]);
    byStep.set(row.sequenceNo, step);
  }
  return [...byStep.entries()]
    .sort(([a], [b]) => a - b)
    .map(([sequenceNo, step]) => ({
      sequenceNo,
      name: step.name,
      slots: [...step.slots.entries()].map(([slot, fileIds]) => ({ slot, fileIds })),
    }));
}

/** DEC-167 [N3]: the files of each step by slot; a step without a readable file leaves no row. */
function assembleReview(
  data: CompletionReviewData,
  files: readonly StoredFile[],
): CompletionReview {
  const fileOf = new Map(files.map((file) => [file.id, file]));
  return {
    ...data.review,
    evidence: data.review.evidence.flatMap((step) => {
      const slots = step.slots
        .map(({ slot, fileIds }) => ({
          slot,
          files: fileIds
            .map((id) => fileOf.get(id))
            .filter((file): file is StoredFile => file !== undefined),
        }))
        .filter((group) => group.files.length > 0);
      return slots.length === 0 ? [] : [{ sequenceNo: step.sequenceNo, name: step.name, slots }];
    }),
  };
}

/**
 * REQ-SPK-005 to REQ-SPK-007, REQ-APR-001 to REQ-APR-007, T3, T4, TX-02, DEC-128, DEC-166,
 * DEC-167: the Approvals inbox, the review and its decision (creation and completion), History and
 * the completion review. One canApprove table decides both kinds (§8.3).
 */
export class ApprovalService {
  constructor(
    private readonly unitOfWork: UnitOfWork<ApprovalGateways>,
    private readonly clock: ClockPort,
    private readonly files: FileViews,
  ) {}

  inbox(actor: Actor, query: ApprovalInboxQuery): Promise<ApprovalInboxResponse> {
    return this.unitOfWork.run(async (gateways) => ({
      items: await this.waitingItems(gateways, actor, { search: query.search, kind: query.kind }),
    }));
  }

  /** REQ-APR-001: the badge counts what the inbox lists. */
  count(actor: Actor): Promise<ApprovalCountResponse> {
    return this.unitOfWork.run(async (gateways) => ({
      count: actor.capabilities.has('spk.approve')
        ? (await this.waitingItems(gateways, actor)).length
        : 0,
    }));
  }

  review(actor: Actor, spkId: number): Promise<ApprovalReviewResponse> {
    return this.unitOfWork.run(async (gateways) => ({
      review: await this.reviewOf(gateways, actor, spkId),
    }));
  }

  /** T3, TX-02, C-24: Active, step 1 Open, the stamp; a retry with the same key replays (NFR-01). */
  approve(
    actor: Actor,
    spkId: number,
    request: ApprovalDecisionRequest,
    key: Omit<IdempotentRequest, 'userId'>,
  ): Promise<IdempotentResponse> {
    return runIdempotent(this.unitOfWork, { ...key, userId: actor.user.id }, async (gateways) => {
      const { row, item } = await this.decidable(gateways, spkId);
      assertAllowed(APPROVAL_POLICIES, actor, item, 'approve');
      const role = actor.user.role;
      if (!role) throw new ActionRefusedError('approve', NOT_ALLOWED);
      // DEC-206 (N1/S1 lock order): graph rows (steps, gateways, edges, decisions) are locked
      // before the module rows held by checkSteps, in the fixed order SPK → steps → graph → modules.
      await gateways.workflow.lockState(spkId);
      await this.checkSteps(gateways, spkId);
      const now = this.clock.now();
      const selfApproved = isSelfDecision(actor, row.createdBy);
      await gateways.spks.setStatus(spkId, request.version, 'Active');
      await gateways.workflow.openStartSteps(spkId, now);
      await gateways.spks.insertApproval({
        spkId,
        stage: 'Creation',
        action: 'Approve',
        actedBy: actor.user.id,
        approverRole: role,
        selfApproved,
        actedAt: now,
      });
      await gateways.audit.write({
        entity: 'spk',
        entityId: spkId,
        action: 'approve',
        before: { status: row.status },
        after: { status: 'Active' },
        selfDecision: selfApproved,
        userId: actor.user.id,
        userRole: role,
      });
      return { status: 200, body: { review: await this.reviewOf(gateways, actor, spkId) } };
    });
  }

  /**
   * TX-02, DEC-160 S4: the frozen steps against the current module rows (held FOR SHARE, after the
   * SPK); the first error refuses, warnings never block. The vehicle is checked elsewhere.
   */
  private async checkSteps(gateways: ApprovalGateways, spkId: number): Promise<void> {
    const steps = await gateways.steps.list(spkId);
    const modules = await gateways.modules.holdForUse(steps.map((step) => step.module));
    const refusal = composerChecks({
      vehicleInactive: false,
      // A stored verifier is any role; the checks do not read it.
      steps: steps as unknown as ComposerStep[],
      modules,
    }).find((check) => check.level === 'error');
    if (refusal) throw new ApprovalStepCheckError(refusal.sentence);
  }

  /** T4, C-25: Rejected with the reason; the creator is notified (REQ-SPK-007). */
  reject(
    actor: Actor,
    spkId: number,
    request: ApprovalDecisionRequest,
    key: Omit<IdempotentRequest, 'userId'>,
  ): Promise<IdempotentResponse> {
    return runIdempotent(this.unitOfWork, { ...key, userId: actor.user.id }, async (gateways) => {
      const { row, item } = await this.decidable(gateways, spkId);
      assertAllowed(APPROVAL_POLICIES, actor, item, 'reject');
      const reason = request.reason;
      if (!reason) throw new SpkInvalidError(APPROVAL_MESSAGES.reasonRequired);
      const role = actor.user.role;
      if (!role) throw new ActionRefusedError('reject', NOT_ALLOWED);
      await gateways.spks.setStatus(spkId, request.version, 'Rejected');
      await gateways.spks.insertApproval({
        spkId,
        stage: 'Creation',
        action: 'Reject',
        actedBy: actor.user.id,
        approverRole: role,
        note: reason,
        selfApproved: isSelfDecision(actor, row.createdBy),
        actedAt: this.clock.now(),
      });
      await gateways.audit.write({
        entity: 'spk',
        entityId: spkId,
        action: 'reject',
        before: { status: row.status },
        after: { status: 'Rejected' },
        reason,
        selfDecision: isSelfDecision(actor, row.createdBy),
        userId: actor.user.id,
        userRole: role,
      });
      await gateways.notifications.send([row.createdBy], {
        kind: 'Approval',
        title: `${row.spkNumber} was rejected`,
        body: `Reason: ${reason}`,
        linkRecord: `/spk/${spkId}`,
        dedupeKey: `spk:${spkId}:creation-reject:v${request.version}`,
      });
      return { status: 200, body: { review: await this.reviewOf(gateways, actor, spkId) } };
    });
  }

  /** DEC-166, DEC-167: the completion review, the SPK in any status so a decided one still opens. */
  completionReview(actor: Actor, spkId: number): Promise<CompletionReviewResponse> {
    return this.unitOfWork
      .run((gateways) => this.completionReviewData(gateways, actor, spkId))
      .then(async (data) => {
        // DEC-167 [I5]: the file views run after the unit of work, never on a second connection
        // inside its transaction (as StepVerifyService does).
        const files = await this.files.views(data.fileIds);
        return { review: assembleReview(data, files) };
      });
  }

  /** T13, TX-13, C-24: Completed with the stamp and the effects; a retry replays (NFR-01). */
  async approveCompletion(
    actor: Actor,
    spkId: number,
    request: ApprovalDecisionRequest,
    key: Omit<IdempotentRequest, 'userId'>,
  ): Promise<IdempotentResponse> {
    const outcome = await runIdempotent(
      this.unitOfWork,
      { ...key, userId: actor.user.id },
      async (gateways) => {
        const {
          spk,
          request: asked,
          role,
        } = await this.decidableCompletion(gateways, actor, spkId, 'approve');
        // N9: the SPK machine names the target; the write below stores it.
        transition(SPK_MACHINE, spk.status, 'CompletionApproved');
        const now = this.clock.now();
        const selfApproved =
          isSelfDecision(actor, spk.createdBy) ||
          (asked !== null && isSelfDecision(actor, asked.actedById));
        await gateways.spks.complete(spkId, request.version, { by: actor.user.id, at: now });
        await gateways.spks.insertApproval({
          spkId,
          stage: 'Completion',
          action: 'Approve',
          actedBy: actor.user.id,
          approverRole: role,
          selfApproved,
          actedAt: now,
        });
        await gateways.audit.write({
          entity: 'spk',
          entityId: spkId,
          action: 'completion_approve',
          before: { status: spk.status },
          after: { status: 'Completed' },
          selfDecision: selfApproved,
          userId: actor.user.id,
          userRole: role,
        });
        // TX-13: the effects run in this order, inside the completion transaction, after the stamp.
        const effects = gateways.completionEffects;
        // TASK-318 (DEC-191, DEC-198): the Stock Opname hook is the first effect after the stamp.
        await effects.postStockOpnameOnCompletion(spkId, actor, now);
        await effects.recalculateVehicleStatus(spk.vehicleId, now);
        await effects.resetPartItems(spkId, now);
        await effects.releaseIssuedTyres(spkId, now);
        await effects.markPurchasedPartsAsIssued(spkId, now);
        await effects.billCompletedSpk(spkId, now);
        // TASK-212 (DEC-172 [B2]): the frozen document snapshot, after the billing, still in TX-13.
        await effects.freezeSpkDocument(spkId, now);
        const recipients = [
          ...new Set([spk.createdBy, asked?.actedById].filter((id): id is number => id !== null)),
        ];
        await gateways.notifications.send(recipients, {
          kind: 'Approval',
          title: `${spk.spkNumber} is completed`,
          body: `Completion approved · ${spk.vehicle.licensePlate} · ${spk.title}`,
          linkRecord: `/spk/${spkId}`,
          dedupeKey: `spk:${spkId}:completion-approve:v${request.version}`,
        });
        const data = await this.completionReviewData(gateways, actor, spkId);
        return { status: 200, body: { review: assembleReview(data, []) } };
      },
    );
    // DEC-167 [I5]: the decided review is read after the transaction, so the files resolve on the
    // caller's connection and the response carries the real evidence (also on a replay).
    const { review } = await this.completionReview(actor, spkId);
    return { ...outcome, body: { review } };
  }

  /** T14, C-25: still Pending_Verification, the request cleared, the requester notified. */
  async rejectCompletion(
    actor: Actor,
    spkId: number,
    request: ApprovalDecisionRequest,
    key: Omit<IdempotentRequest, 'userId'>,
  ): Promise<IdempotentResponse> {
    const outcome = await runIdempotent(
      this.unitOfWork,
      { ...key, userId: actor.user.id },
      async (gateways) => {
        const {
          spk,
          request: asked,
          role,
        } = await this.decidableCompletion(gateways, actor, spkId, 'reject');
        // DEC-167 [N16]: the reason is checked after the lock and the policy, so a refused actor
        // learns the policy's sentence, not a 400 about a reason it was never allowed to give.
        const reason = request.reason;
        if (!reason) throw new SpkInvalidError(APPROVAL_MESSAGES.reasonRequired);
        // N9: the SPK machine names the target; the SPK stays Pending_Verification.
        transition(SPK_MACHINE, spk.status, 'CompletionRejected');
        const now = this.clock.now();
        const selfApproved =
          isSelfDecision(actor, spk.createdBy) ||
          (asked !== null && isSelfDecision(actor, asked.actedById));
        await gateways.spks.rejectCompletion(spkId, request.version);
        await gateways.spks.insertApproval({
          spkId,
          stage: 'Completion',
          action: 'Reject',
          actedBy: actor.user.id,
          approverRole: role,
          note: reason,
          selfApproved,
          actedAt: now,
        });
        await gateways.audit.write({
          entity: 'spk',
          entityId: spkId,
          action: 'completion_reject',
          before: { status: spk.status, completionRequestedAt: spk.completionRequestedAt },
          after: { status: spk.status, completionRequestedAt: null },
          reason,
          selfDecision: selfApproved,
          userId: actor.user.id,
          userRole: role,
        });
        const recipients = [
          ...new Set([asked?.actedById, spk.createdBy].filter((id): id is number => id !== null)),
        ];
        await gateways.notifications.send(recipients, {
          kind: 'Approval',
          title: `Completion of ${spk.spkNumber} was rejected`,
          body: `Reason: ${reason}`,
          linkRecord: `/spk/${spkId}`,
          dedupeKey: `spk:${spkId}:completion-reject:v${request.version}`,
        });
        const data = await this.completionReviewData(gateways, actor, spkId);
        return { status: 200, body: { review: assembleReview(data, []) } };
      },
    );
    const { review } = await this.completionReview(actor, spkId);
    return { ...outcome, body: { review } };
  }

  /** REQ-APR-007, DEC-128, DEC-167 [S5]: every Approver's creation and completion decisions. */
  history(_actor: Actor, query: ApprovalHistoryQuery): Promise<ApprovalHistoryResponse> {
    return this.unitOfWork.run(async (gateways) => {
      const rows = await gateways.approvals.decisions(
        query.decision ? { action: query.decision } : {},
      );
      return {
        items: rows
          .filter((row) => row.stage === 'Creation' || row.stage === 'Completion')
          .map((row) => ({
            spkId: row.spkId,
            spkNumber: row.spkNumber,
            vehicle: row.vehicle,
            kind: row.stage as 'Creation' | 'Completion',
            decision: decisionOf(row),
            requestedBy: person(row.requestedBy),
          })),
      };
    });
  }

  private async waitingItems(
    gateways: ApprovalGateways,
    actor: Actor,
    query: { search?: string; kind?: 'Creation' | 'Completion' } = {},
  ): Promise<ApprovalInboxItem[]> {
    const plannerKinds = await this.plannerKinds(gateways);
    const now = this.clock.now();
    const filter = query.search ? { search: query.search } : {};
    // DEC-166 [I3]: the chip filters on the server; only the asked kind is read.
    const wantCreation = query.kind === undefined || query.kind === 'Creation';
    const wantCompletion = query.kind === undefined || query.kind === 'Completion';
    const [creation, completion] = await Promise.all([
      wantCreation ? gateways.approvals.waitingCreation(filter) : Promise.resolve([]),
      wantCompletion ? gateways.approvals.waitingCompletion(filter) : Promise.resolve([]),
    ]);
    const items = [
      ...creation.map((row) => ({
        row,
        item: creationItem(row, plannerKinds),
        kind: 'Creation' as const,
      })),
      ...completion.map((row) => ({
        row,
        item: completionItem(row, plannerKinds),
        kind: 'Completion' as const,
      })),
    ].filter(({ item }) => inInbox(actor, item));
    return items
      .sort(
        (a, b) =>
          rankOf(a.row.priority) - rankOf(b.row.priority) ||
          a.row.submittedAt.getTime() - b.row.submittedAt.getTime() ||
          a.row.id - b.row.id,
      )
      .map(({ row, kind }) => this.itemView(actor, row, now, kind));
  }

  private async reviewOf(
    gateways: ApprovalGateways,
    actor: Actor,
    spkId: number,
  ): Promise<ApprovalReview> {
    const [row] = await gateways.approvals.waitingCreation({ spkId });
    if (!row) throw new SpkNotFoundError();
    const item = creationItem(row, await this.plannerKinds(gateways));
    const [latest] = item.waiting ? [] : await gateways.approvals.decisions({ spkId });
    return {
      ...this.itemView(actor, row, this.clock.now(), 'Creation'),
      status: row.status,
      version: row.version,
      decision: latest && latest.stage === 'Creation' ? decisionOf(latest) : null,
      allowedActions: allowedActions(APPROVAL_POLICIES, actor, item),
    };
  }

  /**
   * DEC-167 [B3, C1]: the review head, the lines and the evidence slots, one read each, inside the
   * transaction. `waiting` compares the last request with the last decision, so a re-request is not
   * read as decided; a waiting review carries no decision. [I5] no file view runs here.
   */
  private async completionReviewData(
    gateways: ApprovalGateways,
    actor: Actor,
    spkId: number,
  ): Promise<CompletionReviewData> {
    const row = await gateways.approvals.completionReview(spkId);
    if (!row) throw new SpkNotFoundError();
    const asked = lastRequest(row.approvals);
    const decision = lastDecision(row.approvals);
    const waiting = isWaiting(row, asked, decision);
    const item = completionItemOf(
      row,
      asked?.actedById ?? null,
      await this.plannerKinds(gateways),
      waiting,
    );
    const attachments = await gateways.approvals.completionEvidence(spkId);
    const requestedAt = asked?.actedAt ?? row.completionRequestedAt ?? new Date(0);
    const now = this.clock.now();
    return {
      review: {
        spkId: row.id,
        spkNumber: row.spkNumber,
        priority: row.priority as SpkPriority,
        title: row.title,
        category: row.category,
        description: row.description,
        vehicle: {
          id: row.vehicle.id,
          licensePlate: row.vehicle.licensePlate,
          className: row.vehicle.className,
          currentOdometer: row.vehicleOdometer,
        },
        createdBy: person(row.creator),
        status: row.status,
        version: row.version,
        waiting,
        requestedBy: person(asked?.by ?? row.creator),
        requestedAt: requestedAt.toISOString(),
        waitingSeconds: Math.max(0, Math.floor((now.getTime() - requestedAt.getTime()) / 1000)),
        steps: row.steps.map((step: SpkStepRow) => ({
          sequenceNo: step.sequenceNo,
          name: step.name,
          status: step.status,
          executedBy: step.executedByPerson,
          submittedAt: iso(step.submittedAt),
          verifiedBy: step.verifiedBy,
          verifiedAt: iso(step.verifiedAt),
        })),
        lines: await gateways.approvals.completionLines(spkId),
        costs: {
          parts: row.costs.parts,
          services: row.costs.labor,
          document: row.costs.document,
          stooring: row.costs.stooring,
          total: totalOf(row.costs),
        },
        evidence: evidenceSlots(attachments),
        decision: waiting ? null : decision ? approvalOf(decision) : null,
        refusal: this.completionRefusal(actor, item, row),
        allowedActions: allowedActions(APPROVAL_POLICIES, actor, item),
      },
      fileIds: attachments.map((one) => one.fileId),
    };
  }

  /** DEC-167 [N4]: the approve conflict sentence, or null when the actor may not decide at all. */
  private completionRefusal(actor: Actor, item: ApprovalItem, row: SpkDetailRow): string | null {
    if (!actor.capabilities.has('spk.approve')) return null;
    const eligibility = approvalEligibilityRefusal(actor, item);
    if (eligibility) return eligibility;
    if (workflowBlockers(row.workflow, 'T13').length > 0) {
      return APPROVAL_MESSAGES.completionIncomplete;
    }
    if (!item.waiting) return APPROVAL_MESSAGES.completionNotWaiting;
    const refusal = refusalOf(APPROVAL_POLICIES, actor, item, 'approve');
    return refusal === APPROVAL_MESSAGES.ownWork || refusal === APPROVAL_MESSAGES.ownRequest
      ? null
      : refusal;
  }

  /** The SPK held for the decision, as one approval item. */
  private async decidable(gateways: ApprovalGateways, spkId: number) {
    const held = await gateways.spks.findById(spkId, { forUpdate: true });
    if (!held) throw new SpkNotFoundError();
    const [row] = await gateways.approvals.waitingCreation({ spkId });
    if (!row) throw new SpkNotFoundError();
    return { row, item: creationItem(row, await this.plannerKinds(gateways)) };
  }

  /** DEC-167 [B5]: lock, read the item, the 409 conflicts, then the policy (403). */
  private async decidableCompletion(
    gateways: ApprovalGateways,
    actor: Actor,
    spkId: number,
    action: 'approve' | 'reject',
  ) {
    const spk = await gateways.spks.findById(spkId, { forUpdate: true });
    if (!spk) throw new SpkNotFoundError();
    const workflow = await gateways.workflow.lockState(spkId);
    const row = await gateways.approvals.completionReview(spkId);
    if (!row) throw new SpkNotFoundError();
    const asked = lastRequest(row.approvals);
    const decision = lastDecision(row.approvals);
    const plannerKinds = await this.plannerKinds(gateways);
    const waiting = asked !== null && isWaiting(row, asked, decision);
    if (action === 'approve') {
      // DEC-205 (4)/DEC-206 (S1): capability and kind/planner eligibility are the 403 gate, then
      // the graph-aware sentence is the 409 before waiting/own-work/own-request. Reject is unchanged.
      if (!actor.capabilities.has('spk.approve')) {
        throw new ActionRefusedError(action, APPROVAL_MESSAGES.noKindCapability);
      }
      if (actor.user.role === 'Planner' && !plannerKinds.includes('spk_completion')) {
        throw new ActionRefusedError(action, APPROVAL_MESSAGES.plannerKind);
      }
      if (workflowBlockers(workflow, 'T13').length > 0) {
        throw new CompletionConflictError(APPROVAL_MESSAGES.completionIncomplete);
      }
    }
    // DEC-167 [I4]: a completion that was never requested is the 409 conflict; a request that was
    // already decided (the loser of two parallel decisions) falls to the policy's 403.
    if (asked === null) throw new CompletionConflictError(APPROVAL_MESSAGES.completionNotWaiting);
    const item = completionItemOf(row, asked.actedById, plannerKinds, waiting);
    assertAllowed(APPROVAL_POLICIES, actor, item, action);
    const role = actor.user.role;
    if (!role) throw new ActionRefusedError(action, NOT_ALLOWED);
    return { spk, row, request: asked, role };
  }

  /** BR-04: read inside the transaction, so a switch that ends meanwhile counts as off. */
  private async plannerKinds(gateways: ApprovalGateways): Promise<readonly ApprovalKind[]> {
    const state = await gateways.plannerApproval.read();
    return plannerApprovalOn(state, this.clock.now()) ? state.kinds : [];
  }

  private itemView(
    actor: Actor,
    row: WaitingSpkRow,
    now: Date,
    kind: 'Creation' | 'Completion',
  ): ApprovalInboxItem {
    return {
      spkId: row.id,
      spkNumber: row.spkNumber,
      priority: row.priority as SpkPriority,
      vehicle: { ...row.vehicle },
      title: row.title,
      category: row.category,
      description: row.description,
      kind,
      requestedBy: person(row.requestedBy),
      submittedAt: row.submittedAt.toISOString(),
      waitingSeconds: Math.max(0, Math.floor((now.getTime() - row.submittedAt.getTime()) / 1000)),
      yours: row.createdBy === actor.user.id,
      steps: row.steps.map((step) => ({
        sequenceNo: step.sequenceNo,
        name: step.name,
        executorRoles: step.executorRoles,
      })),
    };
  }
}
