import type {
  ApprovalDecisionAction,
  ApprovalStage,
  AttachmentType,
  CompletionLine,
  Role,
} from '@bmi/shared';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  isNotNull,
  isNull,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type {
  ApprovalGateway,
  ApprovalGateways,
  CompletionAttachmentRow,
  DecisionRow,
  WaitingSpkRow,
} from '../../ports/approvals.js';
import type { SpkDetailRow } from '../../ports/spks.js';
import { DrizzleSpkGateway, spkGateways, toSpkRow, UNKNOWN_PERSON } from './spk-gateways.js';
import type { ModuleCatalog } from '../../ports/registry.js';
import {
  assignmentModules,
  spkApprovals,
  spkAssignments,
  spkAttachments,
  spkParts,
  spks,
  storedFiles,
  vehicleClasses,
  vehicles,
} from './schema/index.js';
import type { DbTransaction } from './unit-of-work.js';

const DECISIONS: readonly ApprovalDecisionAction[] = ['Approve', 'Reject'];

/** One SPK's search filter: number, title or plate, contains, any case. */
function searchCondition(search: string): SQL {
  const pattern = `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  return or(
    ilike(spks.spkNumber, pattern),
    ilike(spks.title, pattern),
    ilike(vehicles.licensePlate, pattern),
  ) as SQL;
}

/** REQ-APR-002, REQ-APR-007, DEC-166, DEC-167: the Approvals inbox, History and completion reads. */
export class DrizzleApprovalGateway implements ApprovalGateway {
  private readonly spkRows: DrizzleSpkGateway;

  constructor(private readonly db: DbTransaction) {
    this.spkRows = new DrizzleSpkGateway(db);
  }

  async waitingCreation(filter: { search?: string; spkId?: number }): Promise<WaitingSpkRow[]> {
    // One SPK by id in any status (the review page of a decided item); the inbox: the waiting ones.
    const conditions: (SQL | undefined)[] = [
      isNull(spks.deletedAt),
      filter.spkId === undefined ? eq(spks.status, 'Pending_Approval') : eq(spks.id, filter.spkId),
    ];
    if (filter.search) conditions.push(searchCondition(filter.search));
    const headers = (await this.spkRows.headers(and(...conditions))).map(toSpkRow);
    if (headers.length === 0) return [];
    const ids = headers.map((row) => row.id);
    // The last Submit of each SPK: who asked, and since when it waits.
    const submits = await this.db
      .selectDistinctOn([spkApprovals.spkId], {
        spkId: spkApprovals.spkId,
        actedBy: spkApprovals.actedBy,
        actedAt: spkApprovals.actedAt,
      })
      .from(spkApprovals)
      .where(
        and(
          inArray(spkApprovals.spkId, ids),
          eq(spkApprovals.stage, 'Creation'),
          eq(spkApprovals.action, 'Submit'),
        ),
      )
      .orderBy(spkApprovals.spkId, desc(spkApprovals.actedAt), desc(spkApprovals.id));
    const submitOf = new Map(submits.map((row) => [row.spkId, row]));
    const people = await this.spkRows.people([
      ...headers.map((row) => row.createdBy),
      ...submits.map((row) => row.actedBy),
    ]);
    const steps = await this.spkRows.stepsOf(ids);
    return headers.map((row) => {
      const submit = submitOf.get(row.id);
      const requester = submit?.actedBy ?? row.createdBy;
      return {
        ...row,
        requestedBy: people.get(requester) ?? UNKNOWN_PERSON,
        requestedById: requester,
        submittedAt: submit?.actedAt ?? new Date(0),
        steps: steps.get(row.id) ?? [],
      };
    });
  }

  /** DEC-166: the SPKs in Pending_Verification whose completion waits, with the requester. */
  async waitingCompletion(filter: { search?: string; spkId?: number }): Promise<WaitingSpkRow[]> {
    const conditions: (SQL | undefined)[] = [
      isNull(spks.deletedAt),
      filter.spkId === undefined
        ? and(eq(spks.status, 'Pending_Verification'), isNotNull(spks.completionRequestedAt))
        : eq(spks.id, filter.spkId),
    ];
    if (filter.search) conditions.push(searchCondition(filter.search));
    const headers = (await this.spkRows.headers(and(...conditions))).map(toSpkRow);
    if (headers.length === 0) return [];
    const ids = headers.map((row) => row.id);
    const requests = await this.db
      .selectDistinctOn([spkApprovals.spkId], {
        spkId: spkApprovals.spkId,
        actedBy: spkApprovals.actedBy,
        actedAt: spkApprovals.actedAt,
      })
      .from(spkApprovals)
      .where(
        and(
          inArray(spkApprovals.spkId, ids),
          eq(spkApprovals.stage, 'Completion'),
          eq(spkApprovals.action, 'Request_Completion'),
        ),
      )
      .orderBy(spkApprovals.spkId, desc(spkApprovals.actedAt), desc(spkApprovals.id));
    const requestOf = new Map(requests.map((row) => [row.spkId, row]));
    const people = await this.spkRows.people([
      ...headers.map((row) => row.createdBy),
      ...requests.map((row) => row.actedBy),
    ]);
    const steps = await this.spkRows.stepsOf(ids);
    return headers.map((row) => {
      const request = requestOf.get(row.id);
      const requester = request?.actedBy ?? row.createdBy;
      return {
        ...row,
        requestedBy: people.get(requester) ?? UNKNOWN_PERSON,
        requestedById: requester,
        submittedAt: request?.actedAt ?? row.completionRequestedAt ?? new Date(0),
        steps: steps.get(row.id) ?? [],
      };
    });
  }

  /** DEC-167 [B3, N8]: the completion review's head in any status; one read per caller. */
  async completionReview(spkId: number): Promise<SpkDetailRow | null> {
    return this.spkRows.detail(spkId);
  }

  /**
   * DEC-167 [B1]: the parts actually used (`qty > 0`) of the SPK, with their step. The service
   * lines and the bought prices join this read when TASK-401 and TASK-307 create their tables.
   */
  async completionLines(spkId: number): Promise<CompletionLine[]> {
    const rows = await this.db
      .select({
        item: spkParts.partName,
        forStep: spkParts.forStep,
        quantity: sql<string>`(CASE WHEN ${spkParts.qty} > 0 THEN ${spkParts.qty} ELSE ${spkParts.plannedQty} END)::text`,
        price: sql<string>`${spkParts.unitPrice}::text`,
        total: sql<string>`(${spkParts.qty} * ${spkParts.unitPrice})::numeric(14,2)::text`,
        step: assignmentModules.name,
      })
      .from(spkParts)
      .innerJoin(spkAssignments, eq(spkAssignments.id, spkParts.assignmentId))
      .innerJoin(assignmentModules, eq(assignmentModules.code, spkAssignments.module))
      .where(and(eq(spkParts.spkId, spkId), gt(spkParts.qty, 0)))
      .orderBy(asc(spkAssignments.sequenceNo), asc(spkParts.id));
    return rows.map((row) => ({
      item: row.item,
      // A label, not the module code (REQ-REG-006): the planned Part Purchase line reads with a space.
      source: row.forStep === 'Stock' ? 'Warehouse' : 'Part Purchase',
      quantity: row.quantity,
      // A part line has no unit; the purchase and service lines bring theirs later.
      unit: null,
      price: row.price,
      total: row.total,
      step: row.step,
    }));
  }

  /** DEC-167 [N3]: the attachments of the SPK's steps, by step and slot, with their files. */
  async completionEvidence(spkId: number): Promise<CompletionAttachmentRow[]> {
    const rows = await this.db
      .select({
        sequenceNo: spkAssignments.sequenceNo,
        name: assignmentModules.name,
        slot: spkAttachments.attachmentType,
        fileId: storedFiles.id,
      })
      .from(spkAttachments)
      .innerJoin(spkAssignments, eq(spkAssignments.id, spkAttachments.assignmentId))
      .innerJoin(assignmentModules, eq(assignmentModules.code, spkAssignments.module))
      .innerJoin(storedFiles, eq(storedFiles.storageKey, spkAttachments.fileUrl))
      .where(and(eq(spkAttachments.spkId, spkId), isNotNull(storedFiles.attachedAt)))
      .orderBy(
        asc(spkAssignments.sequenceNo),
        asc(spkAttachments.attachmentType),
        asc(spkAttachments.id),
      );
    return rows.map((row) => ({
      sequenceNo: row.sequenceNo,
      name: row.name,
      slot: row.slot as AttachmentType,
      fileId: row.fileId,
    }));
  }

  async decisions(filter: {
    action?: ApprovalDecisionAction;
    spkId?: number;
  }): Promise<DecisionRow[]> {
    const rows = await this.db
      .select({
        spkId: spks.id,
        spkNumber: spks.spkNumber,
        vehicleId: vehicles.id,
        licensePlate: vehicles.licensePlate,
        className: vehicleClasses.name,
        createdBy: spks.createdBy,
        stage: spkApprovals.stage,
        action: spkApprovals.action,
        actedBy: spkApprovals.actedBy,
        approverRole: spkApprovals.approverRole,
        actedAt: spkApprovals.actedAt,
        selfApproved: spkApprovals.selfApproved,
        note: spkApprovals.note,
      })
      .from(spkApprovals)
      .innerJoin(spks, eq(spks.id, spkApprovals.spkId))
      .innerJoin(vehicles, eq(vehicles.id, spks.vehicleId))
      .innerJoin(vehicleClasses, eq(vehicleClasses.id, vehicles.vehicleClassId))
      .where(
        and(
          isNull(spks.deletedAt),
          inArray(spkApprovals.action, filter.action ? [filter.action] : [...DECISIONS]),
          filter.spkId === undefined ? undefined : eq(spks.id, filter.spkId),
        ),
      )
      .orderBy(desc(spkApprovals.actedAt), desc(spkApprovals.id));
    // DEC-167 [S5]: the requester of a completion decision is the last Request_Completion.
    const spkIds = [...new Set(rows.map((row) => row.spkId))];
    const requests =
      spkIds.length === 0
        ? []
        : await this.db
            .selectDistinctOn([spkApprovals.spkId], {
              spkId: spkApprovals.spkId,
              actedBy: spkApprovals.actedBy,
            })
            .from(spkApprovals)
            .where(
              and(
                inArray(spkApprovals.spkId, spkIds),
                eq(spkApprovals.stage, 'Completion'),
                eq(spkApprovals.action, 'Request_Completion'),
              ),
            )
            .orderBy(spkApprovals.spkId, desc(spkApprovals.actedAt), desc(spkApprovals.id));
    const requesterOf = new Map(requests.map((row) => [row.spkId, row.actedBy]));
    const people = await this.spkRows.people([
      ...rows.flatMap((row) => [row.actedBy, row.createdBy]),
      ...requests.map((row) => row.actedBy),
    ]);
    return rows.map((row) => ({
      spkId: row.spkId,
      spkNumber: row.spkNumber,
      vehicle: { id: row.vehicleId, licensePlate: row.licensePlate, className: row.className },
      stage: row.stage as ApprovalStage,
      action: row.action as ApprovalDecisionAction,
      // The role the decision was taken in, as the stamp shows it (DEC-03).
      by: {
        name: people.get(row.actedBy)?.name ?? UNKNOWN_PERSON.name,
        role: row.approverRole as Role,
        nip: people.get(row.actedBy)?.nip ?? null,
      },
      at: row.actedAt,
      selfApproved: row.selfApproved,
      reason: row.note,
      // DEC-167 [N14]: a creation row names its creator; a completion row names the Planner who
      // asked (the last Request_Completion), which may differ from the creator.
      requestedBy:
        people.get(
          row.stage === 'Completion'
            ? (requesterOf.get(row.spkId) ?? row.createdBy)
            : row.createdBy,
        ) ?? UNKNOWN_PERSON,
    }));
  }
}

export const approvalGateways = (tx: DbTransaction, catalog?: ModuleCatalog): ApprovalGateways => ({
  ...spkGateways(tx, catalog),
  approvals: new DrizzleApprovalGateway(tx),
});
