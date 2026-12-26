import {
  type ApprovalAction,
  type ApprovalStage,
  type AsgStatus,
  CreationSchemaSchema,
  formatQuantity,
  type JunctionMode,
  type NextUnlock,
  type PauseReason,
  parseDecimal,
  requiredNodeKeys,
  type Role,
  stepLabels,
} from '@bmi/shared';
import { and, asc, eq, gt, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type {
  DocumentApprovalSource,
  DocumentCreationField,
  DocumentPerson,
  DocumentSource,
  DocumentStepSource,
  DocumentWorkflowDecisionSource,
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
import { DrizzleWorkflowGateway } from './workflow-gateways.js';

function gatewayLabel(kind: string): string {
  const mode = kind.startsWith('And_') ? 'AND' : kind.startsWith('Xor_') ? 'XOR' : 'OR';
  const direction = kind.endsWith('_Join') ? 'join' : 'split';
  return `${mode} ${direction}`;
}

/**
 * TASK-212 (DEC-172 [S2], [S12]): the reads the SPK document model is built from, in one
 * transaction. The placement snapshot stays null on every step until TASK-508/509 (DEC-171), the
 * report reference is null until TASK-501 (REQ-BRK-006), and the services and document cost lines are
 * `—` until their tasks (DEC-172 [S2]).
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
        title: spkAssignments.title,
        splitMode: spkAssignments.splitMode,
        joinMode: spkAssignments.joinMode,
        nextUnlock: spkAssignments.nextUnlock,
        status: spkAssignments.status,
        tracksWorkTime: assignmentModules.tracksWorkTime,
        creationSchema: assignmentModules.creationSchema,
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
    const [events, attachmentRows, partsRows, partLineRows] = await Promise.all([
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
      this.tx
        .select({
          assignmentId: spkParts.assignmentId,
          name: spkParts.partName,
          tyreSize: spkParts.tyreSize,
          qty: spkParts.qty,
          createdAt: spkParts.createdAt,
        })
        .from(spkParts)
        .where(
          and(eq(spkParts.spkId, spkId), isNotNull(spkParts.assignmentId), gt(spkParts.qty, '0')),
        )
        .orderBy(asc(spkParts.id)),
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
    const partLinesByStep = new Map<number, DocumentStepSource['partLines'][number][]>();
    const partTimesByStep = new Map<number, Date[]>();
    for (const row of partLineRows) {
      if (row.assignmentId === null) continue;
      const name = row.name ?? row.tyreSize ?? 'Part';
      partLinesByStep.set(row.assignmentId, [
        ...(partLinesByStep.get(row.assignmentId) ?? []),
        { name, qty: formatQuantity(row.qty) },
      ]);
      partTimesByStep.set(row.assignmentId, [
        ...(partTimesByStep.get(row.assignmentId) ?? []),
        row.createdAt,
      ]);
    }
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

    const firstActionOf = (id: number): Date | null => {
      const times = [
        ...(eventsByStep.get(id) ?? [])
          .filter((event) => event.event !== 'Open')
          .map((event) => event.at),
        ...(filesByStep.get(id) ?? []).map((file) => file.at),
        ...(partTimesByStep.get(id) ?? []),
      ];
      return times.length > 0 ? new Date(Math.min(...times.map((at) => at.getTime()))) : null;
    };

    const graph = await new DrizzleWorkflowGateway(this.tx).readGraph(spkId);
    const required = requiredNodeKeys({
      steps: stepRows.map((row) => ({
        id: row.id,
        status: row.status as AsgStatus,
        nextUnlock: row.nextUnlock as NextUnlock,
        joinMode: row.joinMode as JunctionMode,
        splitMode: row.splitMode as JunctionMode,
      })),
      gateways: graph.gateways,
      edges: graph.edges,
    });
    const steps: DocumentStepSource[] = stepRows
      .filter((row) => required.has(`Step:${row.id}`))
      .map((row) => ({
        id: row.id,
        sequenceNo: row.sequenceNo,
        module: row.module,
        name: row.name,
        title: row.title,
        status: row.status as AsgStatus,
        tracksWorkTime: row.tracksWorkTime,
        stepConfig: row.stepConfig,
        creationSchema: creationFields(row.creationSchema),
        partLines: partLinesByStep.get(row.id) ?? [],
        firstActionAt: firstActionOf(row.id),
        stooringArea: null,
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
        // DEC-174 [S2]: the placement is a generic per-step read; it stays null until TASK-508/509.
        placement: null,
        partsCost: partsByStep.get(row.id) ?? null,
        // DEC-172 [S2]: a zero fee is no line; the column stores 0 rather than NULL.
        stooringFee:
          row.stooringFee === null || parseDecimal(row.stooringFee).eq(0) ? null : row.stooringFee,
      }));

    const labels = stepLabels({
      steps: stepRows.map((row) => ({ id: row.id, sequenceNo: row.sequenceNo })),
      edges: graph.edges.map((edge) => ({
        fromKey: `${edge.fromKind}:${edge.fromId}`,
        toKey: `${edge.toKind}:${edge.toId}`,
      })),
    });
    const decisionPeople = await this.people(graph.decisions.map((decision) => decision.decidedBy));
    const outgoing = (kind: 'Step' | 'Gateway', id: number) =>
      graph.edges.filter((edge) => edge.fromKind === kind && edge.fromId === id);
    const branchKeys = (edges: typeof graph.edges, active: boolean): string[] =>
      edges
        .filter((edge) => edge.active === active && edge.branchKey !== null)
        .map((edge) => edge.branchKey as string);
    const deciderOf = (
      decision: (typeof graph.decisions)[number] | undefined,
    ): DocumentWorkflowDecisionSource['decider'] => {
      if (!decision || decision.decidedBy === null) return null;
      const person = decisionPeople.get(decision.decidedBy);
      return person
        ? { name: person.name, role: person.role }
        : { name: `User ${decision.decidedBy}`, role: decision.deciderRole };
    };
    const workflowDecisions: DocumentWorkflowDecisionSource[] = [
      ...graph.gateways.map((gateway) => {
        const decision = graph.decisions.find(
          (one) => one.ownerKind === 'Gateway' && one.ownerId === gateway.id,
        );
        const edges = outgoing('Gateway', gateway.id);
        return {
          key: `Gateway:${gateway.id}`,
          title: gatewayLabel(gateway.kind),
          mode: gateway.kind.startsWith('And_')
            ? ('AND' as const)
            : gateway.kind.startsWith('Xor_')
              ? ('XOR' as const)
              : ('OR' as const),
          direction: gateway.kind.endsWith('_Join') ? ('Join' as const) : ('Split' as const),
          status: gateway.status as DocumentWorkflowDecisionSource['status'],
          activeBranchKeys: branchKeys(edges, true),
          notTakenBranchKeys: branchKeys(edges, false),
          decider: deciderOf(decision),
          decidedAt: decision?.decidedAt ?? null,
          source: decision?.decisionSource ?? null,
        };
      }),
      ...graph.decisions.flatMap((decision) => {
        if (decision.ownerKind !== 'Step') return [];
        const step = stepRows.find((row) => row.id === decision.ownerId);
        if (!step) return [];
        const edges = outgoing('Step', step.id);
        const title = step.title?.trim() || step.name;
        const status: DocumentWorkflowDecisionSource['status'] =
          decision.decisionSource === null ? 'Needs_Decision' : 'Done';
        return [
          {
            key: `Step:${step.id}`,
            title,
            mode: step.splitMode as 'AND' | 'XOR' | 'OR',
            direction: 'Split' as const,
            status,
            activeBranchKeys: branchKeys(edges, true),
            notTakenBranchKeys: branchKeys(edges, false),
            decider: deciderOf(decision),
            decidedAt: decision.decidedAt,
            source: decision.decisionSource,
          },
        ];
      }),
    ];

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
      stepLabels: labels,
      workflowDecisions,
      costs: {
        parts: header.partsCost,
        services: header.laborCost,
        document: header.documentCost,
        stooring: header.stooringCost,
      },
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

const creationFields = (raw: unknown): DocumentCreationField[] | null => {
  const parsed = CreationSchemaSchema.safeParse(raw);
  return parsed.success
    ? parsed.data.fields.map((field) => ({ key: field.key, label: field.label }))
    : null;
};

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
