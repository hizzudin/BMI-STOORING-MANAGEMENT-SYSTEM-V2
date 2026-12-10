import type { ApprovalAction, ApprovalStage, AsgStatus, PauseReason, Role } from '@bmi/shared';
import { parseDecimal } from '@bmi/shared';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type {
  DocumentApprovalSource,
  DocumentPerson,
  DocumentSource,
  DocumentStepSource,
  SpkDocumentSourceGateway,
} from '../../ports/spk-documents.js';
import {
  assignmentModules,
  spkApprovals,
  spkAssignments,
  spkAttachments,
  spkParts,
  spks,
  userRoles,
  users,
  vehicleClasses,
  vehicles,
} from './schema/index.js';
import { readStepEvents } from './step-time-events.js';
import type { DbTransaction } from './unit-of-work.js';

/**
 * TASK-212 (DEC-172 [S2], [S12]): the reads the SPK document model is built from, in one
 * transaction. The placement snapshot is empty until TASK-508/509 (DEC-171), the report reference is
 * null until TASK-501 (REQ-BRK-006), and the services and document cost lines are `—` until their
 * tasks (DEC-172 [S2]).
 */
export class DrizzleSpkDocumentSource implements SpkDocumentSourceGateway {
  constructor(private readonly tx: DbTransaction) {}

  async read(spkId: number): Promise<DocumentSource | null> {
    const [header] = await this.tx
      .select({
        id: spks.id,
        spkNumber: spks.spkNumber,
        title: spks.title,
        category: spks.category,
        priority: spks.priority,
        source: spks.requestSource,
        status: spks.status,
        description: spks.description,
        createdAt: spks.createdAt,
        version: spks.version,
        createdBy: spks.createdBy,
        licensePlate: vehicles.licensePlate,
        className: vehicleClasses.name,
        laborCost: spks.laborCost,
        partsCost: spks.partsCost,
        documentCost: spks.documentCost,
        stooringCost: spks.stooringCost,
      })
      .from(spks)
      .innerJoin(vehicles, eq(vehicles.id, spks.vehicleId))
      .innerJoin(vehicleClasses, eq(vehicleClasses.id, vehicles.vehicleClassId))
      .where(and(eq(spks.id, spkId), isNull(spks.deletedAt)));
    if (!header) return null;

    const stepRows = await this.tx
      .select({
        id: spkAssignments.id,
        sequenceNo: spkAssignments.sequenceNo,
        module: spkAssignments.module,
        name: assignmentModules.name,
        status: spkAssignments.status,
        tracksWorkTime: assignmentModules.tracksWorkTime,
        stepConfig: spkAssignments.stepConfig,
        executedBy: spkAssignments.executedBy,
        verifiedBy: spkAssignments.verifiedBy,
        selfVerified: spkAssignments.selfVerified,
        stooringFee: spkAssignments.stooringFee,
      })
      .from(spkAssignments)
      .innerJoin(assignmentModules, eq(assignmentModules.code, spkAssignments.module))
      .where(eq(spkAssignments.spkId, spkId))
      .orderBy(asc(spkAssignments.sequenceNo));

    const approvalRows = await this.tx
      .select({
        stage: spkApprovals.stage,
        action: spkApprovals.action,
        actedBy: spkApprovals.actedBy,
        approverRole: spkApprovals.approverRole,
        actedAt: spkApprovals.actedAt,
        selfApproved: spkApprovals.selfApproved,
      })
      .from(spkApprovals)
      .where(eq(spkApprovals.spkId, spkId))
      .orderBy(asc(spkApprovals.actedAt), asc(spkApprovals.id));

    const stepIds = stepRows.map((row) => row.id);
    const [events, attachmentRows, partsRows] = await Promise.all([
      readStepEvents(this.tx, stepIds),
      stepIds.length === 0
        ? Promise.resolve([])
        : this.tx
            .select({
              assignmentId: spkAttachments.assignmentId,
              name: spkAttachments.fileName,
              label: spkAttachments.label,
              type: spkAttachments.attachmentType,
              uploadedBy: spkAttachments.uploadedBy,
              at: spkAttachments.createdAt,
            })
            .from(spkAttachments)
            .where(eq(spkAttachments.spkId, spkId))
            .orderBy(asc(spkAttachments.id)),
      this.tx.execute<{ assignment_id: string; amount: string }>(sql`
        SELECT assignment_id::text AS assignment_id, sum(qty * unit_price)::numeric(14, 2)::text AS amount
        FROM ${spkParts}
        WHERE spk_id = ${spkId} AND assignment_id IS NOT NULL AND qty > 0
        GROUP BY assignment_id`),
    ]);

    const people = await this.people([
      header.createdBy,
      ...approvalRows.map((row) => row.actedBy),
      ...stepRows.flatMap((row) => [row.executedBy, row.verifiedBy]),
      ...attachmentRows.map((row) => row.uploadedBy),
    ]);
    const person = (id: number | null): DocumentPerson | null =>
      id === null ? null : (people.get(id) ?? null);

    const creation = lastOf(approvalRows, 'Creation', 'Approve');
    const completion = lastOf(approvalRows, 'Completion', 'Approve');
    const completionRequest = lastOf(approvalRows, 'Completion', 'Request_Completion');
    const approvalOf = (
      row: (typeof approvalRows)[number] | null,
      stage: DocumentApprovalSource['stage'],
    ): DocumentApprovalSource | null => {
      if (!row) return null;
      const by = person(row.actedBy);
      if (!by) return null;
      return {
        stage,
        action: 'Approve',
        by,
        approverRole: row.approverRole as Role,
        at: row.actedAt,
        selfApproved: row.selfApproved,
      };
    };

    const partsByStep = new Map(
      partsRows.rows.map((row) => [Number(row.assignment_id), row.amount]),
    );
    const filesByStep = new Map<number, DocumentStepSource['files'][number][]>();
    for (const row of attachmentRows) {
      const uploader = people.get(row.uploadedBy);
      filesByStep.set(row.assignmentId, [
        ...(filesByStep.get(row.assignmentId) ?? []),
        {
          name: row.name ?? row.label ?? 'Unnamed file',
          type: row.type,
          uploadedBy: uploader?.name ?? 'Unknown',
          at: row.at,
        },
      ]);
    }
    const eventsByStep = new Map<number, (typeof events)[number][]>();
    for (const event of events) {
      eventsByStep.set(event.stepId, [...(eventsByStep.get(event.stepId) ?? []), event]);
    }

    const steps: DocumentStepSource[] = stepRows.map((row) => ({
      id: row.id,
      sequenceNo: row.sequenceNo,
      module: row.module,
      name: row.name,
      status: row.status as AsgStatus,
      tracksWorkTime: row.tracksWorkTime,
      stepConfig: row.stepConfig,
      executedBy: person(row.executedBy),
      verifiedBy: person(row.verifiedBy),
      selfVerified: row.selfVerified,
      events: (eventsByStep.get(row.id) ?? []).map((event) => ({
        attemptNo: event.attemptNo,
        event: event.event,
        at: event.at,
        enteredLate: event.enteredLate,
        reason: (event.pauseReason ?? undefined) as PauseReason | undefined,
        note: event.note,
      })),
      files: filesByStep.get(row.id) ?? [],
      partsCost: partsByStep.get(row.id) ?? null,
      // DEC-172 [S2]: a zero fee is no line; the column stores 0 rather than NULL.
      stooringFee:
        row.stooringFee === null || parseDecimal(row.stooringFee).eq(0) ? null : row.stooringFee,
    }));

    return {
      spk: {
        id: header.id,
        spkNumber: header.spkNumber,
        title: header.title,
        category: header.category,
        priority: header.priority,
        source: header.source,
        status: header.status,
        description: header.description,
        reportReference: null,
        createdAt: header.createdAt,
        version: header.version,
        vehicle: { licensePlate: header.licensePlate, className: header.className },
      },
      creator: person(header.createdBy) ?? { id: 0, name: 'Unknown', role: null, nip: null },
      creationApproval: approvalOf(creation, 'Creation'),
      completionApproval: approvalOf(completion, 'Completion'),
      steps,
      costs: {
        parts: header.partsCost,
        services: header.laborCost,
        document: header.documentCost,
        stooring: header.stooringCost,
      },
      placement: { rows: [], drawing: false },
      completionRequestedAt: completionRequest?.actedAt ?? null,
    };
  }

  private async people(ids: readonly (number | null)[]): Promise<Map<number, DocumentPerson>> {
    const unique = [...new Set(ids.filter((id): id is number => id !== null))];
    if (unique.length === 0) return new Map();
    const rows = await this.tx
      .select({ id: users.id, name: users.name, nip: users.nip, role: userRoles.role })
      .from(users)
      .leftJoin(userRoles, eq(userRoles.userId, users.id))
      .where(inArray(users.id, unique));
    return new Map(
      rows.map((row) => [
        row.id,
        {
          id: row.id,
          name: row.name,
          nip: row.nip,
          role: (row.role as Role | null) ?? null,
        },
      ]),
    );
  }
}

type ApprovalRow = {
  stage: ApprovalStage;
  action: ApprovalAction;
  actedBy: number;
  approverRole: Role;
  actedAt: Date;
  selfApproved: boolean;
};

const lastOf = (
  rows: readonly ApprovalRow[],
  stage: ApprovalStage,
  action: ApprovalAction,
): ApprovalRow | null =>
  rows.findLast((row) => row.stage === stage && row.action === action) ?? null;
