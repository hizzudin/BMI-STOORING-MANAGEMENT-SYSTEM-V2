import {
  currentStepOf,
  stepLabels,
  StepConfigSchema,
  type ComposerStep,
  formatDocumentNumber,
  NumberingConfigSchema,
  OPEN_SPK_STATUSES,
  type ApprovalAction,
  type ApprovalStage,
  type AsgStatus,
  type Role,
  type SpkCategory,
  type SpkSource,
  type SpkStatus,
  type UnitKind,
  type VehicleStatus,
} from '@bmi/shared';
import {
  and,
  arrayOverlaps,
  asc,
  desc,
  eq,
  exists,
  ilike,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { ConcurrentUpdateError } from '../../ports/errors.js';
import type { ModuleCatalog } from '../../ports/registry.js';
import {
  NumberingConfigError,
  type DocumentNumberGateway,
  type NumberedKind,
} from '../../ports/numbering.js';
import type {
  NewSpk,
  PersonRow,
  SpkApprovalRow,
  SpkDetailRow,
  SpkFields,
  SpkGateway,
  SpkGateways,
  SpkListFilter,
  SpkPlanRead,
  SpkPlanWrite,
  SavedEdge,
  SavedGateway,
  SavedStep,
  SpkListRow,
  SpkRow,
  SpkStepGateway,
  SpkStepRow,
  SpkVehicleRow,
} from '../../ports/spks.js';
import { StepReplaceDefectError } from '../../ports/spks.js';
import { DrizzleSpkPresetGateway } from './spk-preset-gateways.js';
import { DrizzleSpkDocumentSource } from './spk-document-source.js';
import { DrizzleAuditGateway } from './account-gateways.js';
import { DrizzleIdempotencyGateway } from './idempotency-gateway.js';
import { DrizzleNotificationGateway } from './notification-gateways.js';
import { updateWithVersion } from './optimistic-lock.js';
import { DrizzlePlannerApprovalGateway } from './planner-approval-gateways.js';
import { DrizzleRegistryGateway } from './registry-gateways.js';
import {
  appSettings,
  assignmentModules,
  spkApprovals,
  spkAssignments,
  spkAttachments,
  spkParts,
  spkGateways as spkGatewayRows,
  spks,
  spkWorkflowEdges,
  spkWorkflowEvents,
  stepTimeEvents,
  userRoles,
  users,
  vehicleClasses,
  vehicles,
} from './schema/index.js';
import { NoCancelStepsYet } from './spk-cancel-steps.js';
import { DrizzleCompletionEffects } from './completion-effects.js';
import { CORE_CONDITION_REGISTRY } from './condition-providers.js';
import { engineGateways } from './engine-gateways.js';
import { readStepEvents, readStepTimeFacts } from './step-time-events.js';
import { DrizzleWorkflowGateway } from './workflow-gateways.js';
import { WorkflowEngine } from '../../engine/workflow/workflow-engine.js';
import type { StoredWorkflowEventRow } from '../../ports/workflow.js';
import type { DbTransaction } from './unit-of-work.js';

type Db = NodePgDatabase | DbTransaction;

/** NFR-15, DEC-111: each code has its own sequence (§9); a later code adds its line here. */
const SEQUENCES: Record<NumberedKind, string> = {
  SPK: 'spk_number_seq',
  GR: 'gr_number_seq',
  GRC: 'grc_number_seq',
};

/** Numbers from the stored formats and the code's sequence, inside the caller's transaction. */
export class DrizzleDocumentNumbers implements DocumentNumberGateway {
  constructor(private readonly db: Db) {}

  async next(kind: NumberedKind, createdAt: Date): Promise<string> {
    const [setting] = await this.db
      .select({ value: appSettings.settingValue })
      .from(appSettings)
      .where(eq(appSettings.settingKey, 'numbering_formats'));
    if (!setting) throw new NumberingConfigError('the setting numbering_formats is missing');
    const config = NumberingConfigSchema.safeParse(setting.value);
    if (!config.success) {
      throw new NumberingConfigError(config.error.issues[0]?.message ?? 'invalid formats');
    }
    const { rows } = await this.db.execute<{ value: string }>(
      sql`SELECT nextval(${SEQUENCES[kind]}::regclass)::text AS value`,
    );
    const value = rows[0]?.value;
    if (!value) throw new Error(`${SEQUENCES[kind]} returned no value`);
    return formatDocumentNumber(kind, BigInt(value), createdAt, config.data);
  }
}

/** REQ-SPK-015: Urgent, then High, Normal and Low. */
const URGENCY_ORDER = sql`CASE ${spks.priority} WHEN 'Urgent' THEN 0 WHEN 'High' THEN 1 WHEN 'Normal' THEN 2 ELSE 3 END`;
export const UNKNOWN_PERSON: PersonRow = { name: 'Unknown', role: null, nip: null };

/** The SpkRow part of a header row. */
export function toSpkRow(row: {
  id: number;
  spkNumber: string;
  vehicleId: number;
  licensePlate: string;
  className: string;
  title: string;
  category: string;
  requiresDowntime: boolean;
  requestSource: string;
  priority: string;
  description: string;
  status: string;
  createdBy: number;
  createdAt: Date;
  stepCount: number;
  presetId: number | null;
  completionRequestedAt: Date | null;
  version: number;
}): SpkRow {
  return {
    id: row.id,
    spkNumber: row.spkNumber,
    vehicleId: row.vehicleId,
    vehicle: { id: row.vehicleId, licensePlate: row.licensePlate, className: row.className },
    title: row.title,
    category: row.category as SpkCategory,
    requiresDowntime: row.requiresDowntime,
    requestSource: row.requestSource as SpkSource,
    priority: row.priority,
    description: row.description,
    status: row.status as SpkStatus,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    stepCount: row.stepCount,
    presetId: row.presetId,
    completionRequestedAt: row.completionRequestedAt,
    version: row.version,
  };
}

export class DrizzleSpkGateway implements SpkGateway {
  constructor(private readonly db: Db) {}

  async insert(spk: NewSpk & { spkNumber: string }): Promise<number> {
    const [row] = await this.db
      .insert(spks)
      .values({
        spkNumber: spk.spkNumber,
        vehicleId: spk.vehicleId,
        title: spk.title,
        category: spk.category,
        requestSource: spk.requestSource,
        description: spk.description,
        createdBy: spk.createdBy,
        ...(spk.requiresDowntime === undefined ? {} : { requiresDowntime: spk.requiresDowntime }),
        ...(spk.priority === undefined ? {} : { priority: spk.priority }),
        presetId: spk.presetId ?? null,
        breakdownReportId: spk.breakdownReportId ?? null,
        findingNote: spk.findingNote ?? null,
      })
      .returning({ id: spks.id });
    if (!row) throw new Error('spks insert returned no row');
    return row.id;
  }

  async findById(id: number, options: { forUpdate?: boolean } = {}): Promise<SpkRow | null> {
    if (options.forUpdate) {
      await this.db.select({ id: spks.id }).from(spks).where(eq(spks.id, id)).for('update');
    }
    const [row] = await this.headers(and(eq(spks.id, id), isNull(spks.deletedAt)));
    return row ? toSpkRow(row) : null;
  }

  update(id: number, version: number, fields: SpkFields): Promise<void> {
    return updateWithVersion(this.db, spks, id, version, fields);
  }

  setStatus(id: number, version: number, status: SpkStatus): Promise<void> {
    return updateWithVersion(this.db, spks, id, version, { status });
  }

  async insertApproval(row: Parameters<SpkGateway['insertApproval']>[0]): Promise<void> {
    await this.db.insert(spkApprovals).values({
      spkId: row.spkId,
      stage: row.stage,
      action: row.action,
      actedBy: row.actedBy,
      approverRole: row.approverRole,
      note: row.note ?? null,
      selfApproved: row.selfApproved ?? false,
      ...(row.actedAt ? { actedAt: row.actedAt } : {}),
    });
  }

  cancel(id: number, version: number, cancelled: { reason: string; by: number }): Promise<void> {
    return updateWithVersion(this.db, spks, id, version, {
      status: 'Cancelled',
      cancelReason: cancelled.reason,
      cancelledBy: cancelled.by,
      // DEC-167 [S12]: a Cancelled SPK never reads as waiting for completion approval.
      completionRequestedAt: null,
    });
  }

  async requestCompletion(id: number, version: number, at: Date): Promise<void> {
    await this.updateWhenPending(id, version, { completionRequestedAt: at });
  }

  async complete(id: number, version: number, done: { by: number; at: Date }): Promise<void> {
    await this.updateWhenPending(id, version, {
      status: 'Completed',
      completionApprovedBy: done.by,
      completedAt: done.at,
    });
  }

  async rejectCompletion(id: number, version: number): Promise<void> {
    await this.updateWhenPending(id, version, { completionRequestedAt: null });
  }

  async clearCompletionRequest(spkId: number): Promise<void> {
    // Inside the Return's or the cancel's transaction; that write owns the version (DEC-167 [N9]).
    await this.db
      .update(spks)
      .set({ completionRequestedAt: null })
      .where(and(eq(spks.id, spkId), isNotNull(spks.completionRequestedAt)));
  }

  /** DEC-167 [N9]: the optimistic lock plus its second line of defence, the Pending_Verification status. */
  private async updateWhenPending(
    id: number,
    version: number,
    values: Partial<typeof spks.$inferInsert>,
  ): Promise<void> {
    const updated = await this.db
      .update(spks)
      .set({ ...values, version: sql`${spks.version} + 1`, updatedAt: sql`now()` })
      .where(
        and(eq(spks.id, id), eq(spks.version, version), eq(spks.status, 'Pending_Verification')),
      )
      .returning({ id: spks.id });
    if (updated.length === 0) throw new ConcurrentUpdateError();
  }

  async vehicle(id: number): Promise<SpkVehicleRow | null> {
    const [row] = await this.vehicleRows(and(eq(vehicles.id, id), isNull(vehicles.deletedAt)));
    return row ?? null;
  }

  vehiclesForNewSpk(): Promise<SpkVehicleRow[]> {
    return this.vehicleRows(and(ne(vehicles.status, 'Inactive'), isNull(vehicles.deletedAt)));
  }

  private async vehicleRows(condition: SQL | undefined): Promise<SpkVehicleRow[]> {
    const rows = await this.db
      .select({
        id: vehicles.id,
        licensePlate: vehicles.licensePlate,
        className: vehicleClasses.name,
        status: vehicles.status,
      })
      .from(vehicles)
      .innerJoin(vehicleClasses, eq(vehicleClasses.id, vehicles.vehicleClassId))
      .where(condition)
      .orderBy(asc(vehicles.licensePlate), asc(vehicles.id));
    return rows.map((row) => ({ ...row, status: row.status as VehicleStatus }));
  }

  async openNumbersByVehicle(vehicleIds: readonly number[]): Promise<Map<number, string[]>> {
    const open = new Map<number, string[]>();
    if (vehicleIds.length === 0) return open;
    const rows = await this.db
      .select({ vehicleId: spks.vehicleId, spkNumber: spks.spkNumber })
      .from(spks)
      .where(
        and(
          inArray(spks.vehicleId, [...vehicleIds]),
          inArray(spks.status, [...OPEN_SPK_STATUSES]),
          isNull(spks.deletedAt),
        ),
      )
      .orderBy(asc(spks.id));
    for (const row of rows) {
      open.set(row.vehicleId, [...(open.get(row.vehicleId) ?? []), row.spkNumber]);
    }
    return open;
  }

  async listPage(
    filter: SpkListFilter,
    page: { offset: number; limit: number },
  ): Promise<SpkListRow[]> {
    const rows = await this.headers(this.listCondition(filter))
      .orderBy(URGENCY_ORDER, desc(spks.createdAt), desc(spks.id))
      .limit(page.limit)
      .offset(page.offset);
    const steps = await this.stepsOf(rows.map((row) => row.id));
    const creators = await this.people(rows.map((row) => row.createdBy));
    const pageIds = rows.map((row) => row.id);
    const edgeRows =
      pageIds.length === 0
        ? []
        : await this.db
            .select({
              spkId: spkWorkflowEdges.spkId,
              fromKind: spkWorkflowEdges.fromKind,
              fromId: spkWorkflowEdges.fromId,
              toKind: spkWorkflowEdges.toKind,
              toId: spkWorkflowEdges.toId,
            })
            .from(spkWorkflowEdges)
            .where(inArray(spkWorkflowEdges.spkId, pageIds));
    const edgesBySpk = new Map<number, typeof edgeRows>();
    for (const edge of edgeRows) {
      edgesBySpk.set(edge.spkId, [...(edgesBySpk.get(edge.spkId) ?? []), edge]);
    }
    return rows.map((row) => {
      const rowSteps = steps.get(row.id) ?? [];
      const labels = stepLabels({
        steps: rowSteps,
        edges: (edgesBySpk.get(row.id) ?? []).map((edge) => ({
          fromKey: `${edge.fromKind}:${edge.fromId}`,
          toKey: `${edge.toKind}:${edge.toId}`,
        })),
      });
      return {
        ...toSpkRow(row),
        creator: creators.get(row.createdBy) ?? UNKNOWN_PERSON,
        currentStep: currentStepOf(rowSteps) ?? null,
        stepLabels: labels,
      };
    });
  }

  async countMatching(filter: SpkListFilter): Promise<number> {
    const [row] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(spks)
      .innerJoin(vehicles, eq(vehicles.id, spks.vehicleId))
      .where(this.listCondition(filter));
    return row?.count ?? 0;
  }

  vehiclesWithSpks(): Promise<{ id: number; licensePlate: string }[]> {
    return this.db
      .selectDistinct({ id: vehicles.id, licensePlate: vehicles.licensePlate })
      .from(vehicles)
      .innerJoin(spks, eq(spks.vehicleId, vehicles.id))
      .where(isNull(spks.deletedAt))
      .orderBy(asc(vehicles.licensePlate), asc(vehicles.id));
  }

  async stepPeople(spkId: number): Promise<number[]> {
    const rows = await this.db
      .select({ assignedTo: spkAssignments.assignedTo, executedBy: spkAssignments.executedBy })
      .from(spkAssignments)
      .where(eq(spkAssignments.spkId, spkId));
    const ids = [...new Set(rows.flatMap((row) => [row.assignedTo, row.executedBy]))].filter(
      (userId): userId is number => userId !== null,
    );
    if (ids.length === 0) return [];
    const active = await this.db
      .select({ id: users.id })
      .from(users)
      .where(and(inArray(users.id, ids), eq(users.isActive, true), isNull(users.deletedAt)))
      .orderBy(asc(users.id));
    return active.map((row) => row.id);
  }

  async detail(id: number): Promise<SpkDetailRow | null> {
    const [row] = await this.headers(and(eq(spks.id, id), isNull(spks.deletedAt)));
    if (!row) return null;
    const steps = await this.stepsOf([id]);
    const approvalRows = await this.db
      .select({
        stage: spkApprovals.stage,
        action: spkApprovals.action,
        actedBy: spkApprovals.actedBy,
        approverRole: spkApprovals.approverRole,
        actedAt: spkApprovals.actedAt,
        note: spkApprovals.note,
        selfApproved: spkApprovals.selfApproved,
      })
      .from(spkApprovals)
      .where(eq(spkApprovals.spkId, id))
      .orderBy(asc(spkApprovals.actedAt), asc(spkApprovals.id));
    const people = await this.people([row.createdBy, ...approvalRows.map((a) => a.actedBy)]);
    const approvals: SpkApprovalRow[] = approvalRows.map((approval) => ({
      stage: approval.stage as ApprovalStage,
      action: approval.action as ApprovalAction,
      // DEC-167 [N1]: the requester of a completion request is read from the row.
      actedById: approval.actedBy,
      // The role the decision was taken in, as the approval stamp shows it.
      by: {
        name: people.get(approval.actedBy)?.name ?? UNKNOWN_PERSON.name,
        role: approval.approverRole as Role,
        nip: people.get(approval.actedBy)?.nip ?? null,
      },
      actedAt: approval.actedAt,
      note: approval.note,
      selfApproved: approval.selfApproved,
    }));
    const workflowSteps = (steps.get(id) ?? []).map((step) => ({
      id: step.id,
      sequenceNo: step.sequenceNo,
      status: step.status,
      nextUnlock: step.nextUnlock,
      joinMode: step.joinMode,
      splitMode: step.splitMode,
    }));
    const graph = await new DrizzleWorkflowGateway(this.db as DbTransaction).readGraph(id);
    const eventRows = await this.db
      .select()
      .from(spkWorkflowEvents)
      .where(eq(spkWorkflowEvents.spkId, id))
      .orderBy(asc(spkWorkflowEvents.at), asc(spkWorkflowEvents.id));
    const workflowEvents: StoredWorkflowEventRow[] = eventRows.map((event) => ({
      id: event.id,
      spkId: event.spkId,
      event: event.event,
      nodeKind: event.nodeKind,
      nodeId: event.nodeId,
      edgeId: event.edgeId,
      decisionId: event.decisionId,
      outcome: event.outcome,
      detail: (event.detail ?? {}) as Record<string, unknown>,
      actorId: event.actorId,
      at: event.at,
    }));
    const workflowPeople = await this.people([
      ...new Set([
        ...workflowEvents.flatMap((event) => (event.actorId === null ? [] : [event.actorId])),
        ...graph.decisions.flatMap((decision) =>
          decision.decidedBy === null ? [] : [decision.decidedBy],
        ),
      ]),
    ]);
    return {
      ...toSpkRow(row),
      vehicleUnitKind: row.unitKind as UnitKind,
      vehicleOdometer: row.currentOdometer,
      creator: people.get(row.createdBy) ?? UNKNOWN_PERSON,
      timeEvents: await readStepEvents(
        this.db,
        (steps.get(id) ?? []).map((step) => step.id),
      ),
      steps: steps.get(id) ?? [],
      approvals,
      workflow: { steps: workflowSteps, ...graph },
      workflowEvents,
      workflowPeople,
      costs: {
        labor: row.laborCost,
        parts: row.partsCost,
        document: row.documentCost,
        stooring: row.stooringCost,
      },
    };
  }

  /** The header columns of SPKList and SPKDetail, with the vehicle and its class. */
  /** Also read by the approval gateway (not part of the port). */
  headers(condition: SQL | undefined) {
    return this.db
      .select({
        id: spks.id,
        spkNumber: spks.spkNumber,
        vehicleId: spks.vehicleId,
        licensePlate: vehicles.licensePlate,
        className: vehicleClasses.name,
        unitKind: vehicleClasses.unitKind,
        currentOdometer: vehicles.currentOdometer,
        title: spks.title,
        category: spks.category,
        requiresDowntime: spks.requiresDowntime,
        requestSource: spks.requestSource,
        priority: spks.priority,
        description: spks.description,
        status: spks.status,
        createdBy: spks.createdBy,
        createdAt: spks.createdAt,
        // Written out in full: a subquery inside this select would leave its columns unqualified.
        stepCount: sql<number>`(SELECT count(*)::int FROM spk_assignments a WHERE a.spk_id = spks.id)`,
        laborCost: spks.laborCost,
        partsCost: spks.partsCost,
        documentCost: spks.documentCost,
        stooringCost: spks.stooringCost,
        presetId: spks.presetId,
        completionRequestedAt: spks.completionRequestedAt,
        version: spks.version,
      })
      .from(spks)
      .innerJoin(vehicles, eq(vehicles.id, spks.vehicleId))
      .innerJoin(vehicleClasses, eq(vehicleClasses.id, vehicles.vehicleClassId))
      .where(condition)
      .$dynamic();
  }

  /** REQ-SPK-010: the tab, My steps, search, type and vehicle, among SPKs not soft-deleted. */
  private listCondition(filter: SpkListFilter): SQL | undefined {
    const conditions: (SQL | undefined)[] = [isNull(spks.deletedAt)];
    if (filter.statuses) conditions.push(inArray(spks.status, [...filter.statuses]));
    if (filter.category) conditions.push(eq(spks.category, filter.category));
    if (filter.vehicleId !== undefined) conditions.push(eq(spks.vehicleId, filter.vehicleId));
    if (filter.search) {
      const pattern = `%${filter.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      conditions.push(
        or(
          ilike(spks.spkNumber, pattern),
          ilike(spks.title, pattern),
          ilike(vehicles.licensePlate, pattern),
        ),
      );
    }
    if (filter.mineOf) {
      const { userId, roles } = filter.mineOf;
      conditions.push(
        exists(
          this.db
            .select({ one: sql`1` })
            .from(spkAssignments)
            .where(
              and(
                eq(spkAssignments.spkId, spks.id),
                inArray(spkAssignments.status, ['Open', 'In_Progress']),
                or(
                  eq(spkAssignments.assignedTo, userId),
                  roles.length === 0
                    ? undefined
                    : and(
                        isNull(spkAssignments.assignedTo),
                        arrayOverlaps(spkAssignments.executorRoles, [...roles]),
                      ),
                ),
              ),
            ),
        ),
      );
    }
    return and(...conditions);
  }

  /** The steps of these SPKs in order, with their module name and the people on them. */
  async stepsOf(spkIds: readonly number[]): Promise<Map<number, SpkStepRow[]>> {
    const bySpk = new Map<number, SpkStepRow[]>();
    if (spkIds.length === 0) return bySpk;
    const rows = await this.db
      .select({
        id: spkAssignments.id,
        spkId: spkAssignments.spkId,
        sequenceNo: spkAssignments.sequenceNo,
        module: spkAssignments.module,
        name: assignmentModules.name,
        icon: assignmentModules.icon,
        status: spkAssignments.status,
        executorRoles: spkAssignments.executorRoles,
        verifierRole: spkAssignments.verifierRole,
        assignedTo: spkAssignments.assignedTo,
        openedAt: spkAssignments.openedAt,
        submittedAt: spkAssignments.submittedAt,
        verifiedAt: spkAssignments.verifiedAt,
        verifiedBy: spkAssignments.verifiedBy,
        tracksWorkTime: assignmentModules.tracksWorkTime,
        executedBy: spkAssignments.executedBy,
        selfVerified: spkAssignments.selfVerified,
        attemptNo: spkAssignments.attemptNo,
        title: spkAssignments.title,
        nextUnlock: spkAssignments.nextUnlock,
        joinMode: spkAssignments.joinMode,
        splitMode: spkAssignments.splitMode,
        splitDeciderRole: spkAssignments.splitDeciderRole,
        splitDefaultBranchKey: spkAssignments.splitDefaultBranchKey,
      })
      .from(spkAssignments)
      .innerJoin(assignmentModules, eq(assignmentModules.code, spkAssignments.module))
      .where(inArray(spkAssignments.spkId, [...spkIds]))
      .orderBy(asc(spkAssignments.spkId), asc(spkAssignments.sequenceNo));
    const people = await this.people(
      rows
        .flatMap((row) => [row.assignedTo, row.verifiedBy, row.executedBy])
        .filter((id) => id !== null),
    );
    const facts = await readStepTimeFacts(
      this.db,
      rows.map((row) => row.id),
    );
    for (const row of rows) {
      const step: SpkStepRow = {
        id: row.id,
        sequenceNo: row.sequenceNo,
        module: row.module,
        name: row.name,
        icon: row.icon,
        status: row.status as AsgStatus,
        executorRoles: row.executorRoles as Role[],
        verifierRole: row.verifierRole as Role,
        assignee: row.assignedTo === null ? null : (people.get(row.assignedTo) ?? null),
        openedAt: row.openedAt,
        submittedAt: row.submittedAt,
        verifiedAt: row.verifiedAt,
        verifiedBy: row.verifiedBy === null ? null : (people.get(row.verifiedBy) ?? null),
        assignedTo: row.assignedTo,
        tracksWorkTime: row.tracksWorkTime,
        executedBy: row.executedBy,
        executedByPerson: row.executedBy === null ? null : (people.get(row.executedBy) ?? null),
        selfVerified: row.selfVerified,
        attemptNo: row.attemptNo,
        title: row.title,
        nextUnlock: row.nextUnlock as SpkStepRow['nextUnlock'],
        joinMode: row.joinMode as SpkStepRow['joinMode'],
        splitMode: row.splitMode as SpkStepRow['splitMode'],
        splitDeciderRole: (row.splitDeciderRole as Role | null) ?? null,
        splitDefaultBranchKey: row.splitDefaultBranchKey,
        ...(facts.get(row.id) ?? {
          paused: false,
          pausedAt: null,
          pauseReason: null,
          pauseNote: null,
          hasTimeEvents: false,
        }),
      };
      bySpk.set(row.spkId, [...(bySpk.get(row.spkId) ?? []), step]);
    }
    return bySpk;
  }

  /** Names, roles and NIPs of these users (RL-1: one role each; DEC-172: the cap identity). */
  async people(userIds: readonly number[]): Promise<Map<number, PersonRow>> {
    const unique = [...new Set(userIds)];
    if (unique.length === 0) return new Map();
    const rows = await this.db
      .select({ id: users.id, name: users.name, nip: users.nip, role: userRoles.role })
      .from(users)
      .leftJoin(userRoles, eq(userRoles.userId, users.id))
      .where(inArray(users.id, unique));
    return new Map(
      rows.map((row) => [row.id, { name: row.name, role: row.role as Role | null, nip: row.nip }]),
    );
  }

  async activeAssignees(): Promise<{ id: number; name: string; role: Role }[]> {
    return this.db
      .select({ id: users.id, name: users.name, role: userRoles.role })
      .from(users)
      .innerJoin(userRoles, eq(userRoles.userId, users.id))
      .where(and(eq(users.isActive, true), isNull(users.deletedAt)))
      .orderBy(asc(users.name), asc(users.id));
  }
}

/**
 * TASK-207 (REQ-SPK-017, DEC-159, DEC-160): the composer's steps. A save replaces the whole list;
 * the freeze trigger (migration 0015) refuses it unless the SPK is Draft or Rejected.
 */
export class DrizzleSpkStepGateway implements SpkStepGateway {
  constructor(private readonly db: Db) {}

  async list(spkId: number): Promise<SavedStep[]> {
    const rows = await this.db
      .select({
        id: spkAssignments.id,
        sequenceNo: spkAssignments.sequenceNo,
        module: spkAssignments.module,
        executorRoles: spkAssignments.executorRoles,
        verifierRole: spkAssignments.verifierRole,
        isOptional: spkAssignments.isOptional,
        stepConfig: spkAssignments.stepConfig,
        title: spkAssignments.title,
        instructions: spkAssignments.instructions,
        nextUnlock: spkAssignments.nextUnlock,
        joinMode: spkAssignments.joinMode,
        splitMode: spkAssignments.splitMode,
        splitDeciderRole: spkAssignments.splitDeciderRole,
        splitDefaultBranchKey: spkAssignments.splitDefaultBranchKey,
      })
      .from(spkAssignments)
      .where(eq(spkAssignments.spkId, spkId))
      .orderBy(asc(spkAssignments.sequenceNo));
    return rows.map(({ stepConfig, ...row }) => {
      const { options, details } = StepConfigSchema.parse(stepConfig);
      return {
        ...row,
        key: `Step:${row.id}`,
        executorRoles: row.executorRoles as Role[],
        verifierRole: row.verifierRole as Role,
        nextUnlock: row.nextUnlock as SavedStep['nextUnlock'],
        joinMode: row.joinMode as SavedStep['joinMode'],
        splitMode: row.splitMode as SavedStep['splitMode'],
        splitDeciderRole: (row.splitDeciderRole as Role | null | undefined) ?? null,
        options,
        details,
      };
    });
  }

  async readPlan(spkId: number): Promise<SpkPlanRead> {
    const steps = await this.list(spkId);
    const gateways = await this.db
      .select()
      .from(spkGatewayRows)
      .where(eq(spkGatewayRows.spkId, spkId))
      .orderBy(asc(spkGatewayRows.id));
    const edges = await this.db
      .select()
      .from(spkWorkflowEdges)
      .where(eq(spkWorkflowEdges.spkId, spkId))
      .orderBy(asc(spkWorkflowEdges.id));
    return {
      steps,
      gateways: gateways.map((row) => ({
        id: row.id,
        key: `Gateway:${row.id}`,
        kind: row.kind as SavedGateway['kind'],
        status: row.status as SavedGateway['status'],
        splitDeciderRole: (row.splitDeciderRole as Role | null) ?? null,
        splitDefaultBranchKey: row.splitDefaultBranchKey,
      })),
      edges: edges.map((row) => ({
        id: row.id,
        fromKey: `${row.fromKind}:${row.fromId}`,
        toKey: `${row.toKind}:${row.toId}`,
        branchKey: row.branchKey,
        condition: row.condition as SavedEdge['condition'],
        isDefault: row.isDefault,
        active: row.active,
        conditionResult: row.conditionResult,
      })),
    };
  }

  async replacePlan(spkId: number, plan: SpkPlanWrite): Promise<void> {
    if (await this.carriesData(spkId)) throw new StepReplaceDefectError(spkId);
    await this.db.delete(spkWorkflowEdges).where(eq(spkWorkflowEdges.spkId, spkId));
    await this.db.delete(spkGatewayRows).where(eq(spkGatewayRows.spkId, spkId));
    await this.db.delete(spkAssignments).where(eq(spkAssignments.spkId, spkId));
    const stepIds = new Map<string, number>();
    if (plan.steps.length > 0) {
      const inserted = await this.db
        .insert(spkAssignments)
        .values(
          plan.steps.map((step, index) => ({
            spkId,
            sequenceNo: index + 1,
            module: step.module,
            title: step.title,
            instructions: step.instructions,
            nextUnlock: step.nextUnlock,
            joinMode: step.joinMode,
            splitMode: step.splitMode,
            splitDeciderRole: step.splitDeciderRole,
            splitDefaultBranchKey: step.splitDefaultBranchKey,
            executorRoles: [...step.executorRoles],
            verifierRole: step.verifierRole,
            isOptional: step.isOptional,
            assignedTo: step.assignedTo ?? null,
            stepConfig: { options: step.options, details: step.details },
          })),
        )
        .returning({ id: spkAssignments.id, sequenceNo: spkAssignments.sequenceNo });
      for (const row of inserted) {
        const input = plan.steps[row.sequenceNo - 1];
        if (input) stepIds.set(`Step:${input.key}`, row.id);
      }
    }
    const gatewayIds = new Map<string, number>();
    if (plan.gateways.length > 0) {
      const inserted = await this.db
        .insert(spkGatewayRows)
        .values(
          plan.gateways.map((gateway) => ({
            spkId,
            kind: gateway.kind,
            splitDeciderRole: gateway.splitDeciderRole,
            splitDefaultBranchKey: gateway.splitDefaultBranchKey,
          })),
        )
        .returning({ id: spkGatewayRows.id });
      const ordered = [...inserted].sort((a, b) => a.id - b.id);
      plan.gateways.forEach((gateway, index) => {
        const row = ordered[index];
        if (row) gatewayIds.set(`Gateway:${gateway.key}`, row.id);
      });
    }
    const nodeId = (key: string): number => {
      const [kind, ...rest] = key.split(':');
      const id = kind === 'Step' ? stepIds.get(key) : gatewayIds.get(key);
      if (id === undefined)
        throw new Error(`The plan edge target ${rest.join(':')} was not saved.`);
      return id;
    };
    if (plan.edges.length > 0) {
      await this.db.insert(spkWorkflowEdges).values(
        plan.edges.map((edge) => ({
          spkId,
          fromKind: edge.from.startsWith('Step:') ? ('Step' as const) : ('Gateway' as const),
          fromId: nodeId(edge.from),
          toKind: edge.to.startsWith('Step:') ? ('Step' as const) : ('Gateway' as const),
          toId: nodeId(edge.to),
          branchKey: edge.branchKey,
          condition: edge.condition,
          isDefault: edge.isDefault,
          active: null,
          conditionResult: null,
        })),
      );
    }
  }

  async replace(spkId: number, steps: readonly ComposerStep[]): Promise<void> {
    if (await this.carriesData(spkId)) throw new StepReplaceDefectError(spkId);
    // A Draft may already carry graph rows from a DAG save. The legacy ordered composer replaces
    // its plan as a new linear chain; the full graph save adds gateways/edges back itself.
    await this.db.delete(spkWorkflowEdges).where(eq(spkWorkflowEdges.spkId, spkId));
    await this.db.delete(spkGatewayRows).where(eq(spkGatewayRows.spkId, spkId));
    await this.db.delete(spkAssignments).where(eq(spkAssignments.spkId, spkId));
    if (steps.length === 0) return;
    const inserted = await this.db
      .insert(spkAssignments)
      .values(
        steps.map((step, index) => ({
          spkId,
          sequenceNo: index + 1,
          module: step.module,
          executorRoles: [...step.executorRoles],
          verifierRole: step.verifierRole,
          isOptional: step.isOptional,
          stepConfig: { options: step.options, details: step.details },
        })),
      )
      .returning({ id: spkAssignments.id, sequenceNo: spkAssignments.sequenceNo });
    const ordered = [...inserted].sort((a, b) => a.sequenceNo - b.sequenceNo);
    if (ordered.length > 1) {
      await this.db.insert(spkWorkflowEdges).values(
        ordered.slice(0, -1).map((from, index) => ({
          spkId,
          fromKind: 'Step' as const,
          fromId: from.id,
          toKind: 'Step' as const,
          toId: ordered[index + 1]?.id ?? 0,
          branchKey: null,
          condition: null,
          isDefault: false,
          active: null,
          conditionResult: null,
        })),
      );
    }
  }

  /** DEC-167 [B4]: the statuses the completion request checks, 1..n. */
  async statuses(spkId: number): Promise<{ sequenceNo: number; status: AsgStatus }[]> {
    const rows = await this.db
      .select({ sequenceNo: spkAssignments.sequenceNo, status: spkAssignments.status })
      .from(spkAssignments)
      .where(eq(spkAssignments.spkId, spkId))
      .orderBy(asc(spkAssignments.sequenceNo));
    return rows.map((row) => ({ sequenceNo: row.sequenceNo, status: row.status as AsgStatus }));
  }

  /** DEC-160: a step with data the composer never writes, or rows that reference one. */
  private async carriesData(spkId: number): Promise<boolean> {
    const own = eq(spkAssignments.spkId, spkId);
    const [row] = await this.db
      .select({ id: spkAssignments.id })
      .from(spkAssignments)
      .where(
        and(
          own,
          or(
            sql`${spkAssignments.team} IS NOT NULL`,
            sql`${spkAssignments.locationLat} IS NOT NULL`,
            sql`${spkAssignments.stooringRateId} IS NOT NULL`,
            sql`${spkAssignments.assignedTo} IS NOT NULL`,
            sql`${spkAssignments.openedAt} IS NOT NULL`,
            exists(
              this.db
                .select({ one: sql`1` })
                .from(stepTimeEvents)
                .where(eq(stepTimeEvents.assignmentId, spkAssignments.id)),
            ),
            exists(
              this.db
                .select({ one: sql`1` })
                .from(spkAttachments)
                .where(eq(spkAttachments.assignmentId, spkAssignments.id)),
            ),
            exists(
              this.db
                .select({ one: sql`1` })
                .from(spkParts)
                .where(eq(spkParts.assignmentId, spkAssignments.id)),
            ),
          ),
        ),
      )
      .limit(1);
    return row !== undefined;
  }
}

export const spkGateways = (tx: DbTransaction, catalog?: ModuleCatalog): SpkGateways => ({
  tx: tx as unknown as SpkGateways['tx'],
  spks: new DrizzleSpkGateway(tx),
  numbers: new DrizzleDocumentNumbers(tx),
  audit: new DrizzleAuditGateway(tx),
  notifications: new DrizzleNotificationGateway(tx),
  plannerApproval: new DrizzlePlannerApprovalGateway(tx),
  idempotency: new DrizzleIdempotencyGateway(tx),
  cancelSteps: new NoCancelStepsYet(),
  steps: new DrizzleSpkStepGateway(tx),
  modules: new DrizzleRegistryGateway(tx),
  presets: new DrizzleSpkPresetGateway(tx),
  completionEffects: new DrizzleCompletionEffects(tx, catalog),
  document: new DrizzleSpkDocumentSource(tx),
  conditionsRegistry: CORE_CONDITION_REGISTRY,
  workflow: new WorkflowEngine(engineGateways(tx)),
});
