import type {
  AsgStatus,
  AttachmentType,
  JunctionMode,
  NextUnlock,
  PermissionCode,
  Role,
  SpkStatus,
} from '@bmi/shared';
import { Logger } from '@nestjs/common';
import { and, asc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type {
  AssigneeRow,
  Claim,
  EngineFileRow,
  EngineGateways,
  EngineSpkRow,
  EngineStepRow,
  NewTimeEvent,
  StepGateway,
  StoredTimeEvent,
} from '../../ports/engine.js';
import type { FileStatus } from '../../ports/files.js';
import type { TxHandle } from '../../ports/unit-of-work.js';
import { DrizzleAuditGateway } from './account-gateways.js';
import { CORE_CONDITION_REGISTRY, DrizzleConditionProvider } from './condition-providers.js';
import { DrizzleIdempotencyGateway } from './idempotency-gateway.js';
import { DrizzleNotificationGateway } from './notification-gateways.js';
import { updateWithVersion } from './optimistic-lock.js';
import { DrizzleWorkflowGateway } from './workflow-gateways.js';
import {
  assignmentModules,
  rolePermissions,
  spkAssignments,
  spkAttachments,
  spks,
  stepTimeCorrections,
  stepTimeEvents,
  storedFiles,
  userRoles,
  users,
  vehicles,
} from './schema/index.js';
import { insertOpenEvents, readStepEvents, readStepTimeFacts } from './step-time-events.js';
import type { DbTransaction } from './unit-of-work.js';

/**
 * TASK-202: the engine's rows, locked in one order (the SPK, its steps, the files) as approve and
 * cancel lock the SPK first (specs/design.md 5.25).
 */
export class DrizzleStepGateway implements StepGateway {
  constructor(private readonly db: DbTransaction) {}

  lockSpk(spkId: number): Promise<EngineSpkRow | null> {
    return this.spkRow(spkId, true);
  }

  readSpk(spkId: number): Promise<EngineSpkRow | null> {
    return this.spkRow(spkId, false);
  }

  lockSteps(spkId: number): Promise<EngineStepRow[]> {
    return this.stepRows(spkId, true);
  }

  readSteps(spkId: number): Promise<EngineStepRow[]> {
    return this.stepRows(spkId, false);
  }

  private async spkRow(spkId: number, lock: boolean): Promise<EngineSpkRow | null> {
    const query = this.db
      .select({
        id: spks.id,
        spkNumber: spks.spkNumber,
        status: spks.status,
        version: spks.version,
        title: spks.title,
        licensePlate: vehicles.licensePlate,
      })
      .from(spks)
      .innerJoin(vehicles, eq(vehicles.id, spks.vehicleId))
      .where(and(eq(spks.id, spkId), isNull(spks.deletedAt)));
    const [row] = await (lock ? query.for('update', { of: spks }) : query);
    return row ? { ...row, status: row.status as SpkStatus } : null;
  }

  private async stepRows(spkId: number, lock: boolean): Promise<EngineStepRow[]> {
    const query = this.db
      .select({
        id: spkAssignments.id,
        sequenceNo: spkAssignments.sequenceNo,
        module: spkAssignments.module,
        moduleName: assignmentModules.name,
        moduleIcon: assignmentModules.icon,
        status: spkAssignments.status,
        executorRoles: spkAssignments.executorRoles,
        assignedTo: spkAssignments.assignedTo,
        attemptNo: spkAssignments.attemptNo,
        stepConfig: spkAssignments.stepConfig,
        tracksWorkTime: assignmentModules.tracksWorkTime,
        openedAt: spkAssignments.openedAt,
        startedAt: spkAssignments.startedAt,
        startEntered: spkAssignments.startEntered,
        submittedAt: spkAssignments.submittedAt,
        executedBy: spkAssignments.executedBy,
        returnNote: spkAssignments.returnNote,
        verifierRole: spkAssignments.verifierRole,
        title: spkAssignments.title,
        nextUnlock: spkAssignments.nextUnlock,
        joinMode: spkAssignments.joinMode,
        splitMode: spkAssignments.splitMode,
        splitDeciderRole: spkAssignments.splitDeciderRole,
        splitDefaultBranchKey: spkAssignments.splitDefaultBranchKey,
      })
      .from(spkAssignments)
      .innerJoin(assignmentModules, eq(assignmentModules.code, spkAssignments.module))
      .where(eq(spkAssignments.spkId, spkId))
      .orderBy(asc(spkAssignments.sequenceNo));
    const rows = await (lock ? query.for('update', { of: spkAssignments }) : query);
    // TASK-204: read after the lock, so every committed Pause and Resume is seen (DEC-153 review 4).
    const ids = rows.map((row) => row.id);
    const facts = await readStepTimeFacts(this.db, ids);
    const assigned = rows.flatMap((row) => (row.assignedTo === null ? [] : [row.assignedTo]));
    const people =
      assigned.length === 0
        ? []
        : await this.db
            .select({ id: users.id, name: users.name, role: userRoles.role })
            .from(users)
            .leftJoin(userRoles, eq(userRoles.userId, users.id))
            .where(inArray(users.id, assigned));
    return rows.map((row) => {
      const person = people.find((p) => p.id === row.assignedTo);
      return {
        ...row,
        status: row.status as AsgStatus,
        executorRoles: row.executorRoles as Role[],
        verifierRole: row.verifierRole as Role,
        nextUnlock: row.nextUnlock as NextUnlock,
        joinMode: row.joinMode as JunctionMode,
        splitMode: row.splitMode as JunctionMode,
        splitDeciderRole: (row.splitDeciderRole as Role | null | undefined) ?? null,
        assigneeName: person?.name ?? null,
        assigneeRole: (person?.role as Role | null | undefined) ?? null,
        ...(facts.get(row.id) ?? {
          paused: false,
          pausedAt: null,
          pauseReason: null,
          pauseNote: null,
          hasTimeEvents: false,
        }),
      };
    });
  }

  async lockFiles(fileIds: readonly number[]): Promise<EngineFileRow[]> {
    if (fileIds.length === 0) return [];
    const rows = await this.db
      .select({
        id: storedFiles.id,
        status: storedFiles.status,
        uploadedBy: storedFiles.uploadedBy,
        attachedAt: storedFiles.attachedAt,
        originalName: storedFiles.originalName,
        rejectReason: storedFiles.rejectReason,
      })
      .from(storedFiles)
      .where(inArray(storedFiles.id, [...fileIds]))
      .orderBy(asc(storedFiles.id))
      .for('update');
    return rows.map((row) => ({ ...row, status: row.status as FileStatus }));
  }

  async markSubmitted(
    stepId: number,
    submitted: { at: Date; by: number; worked: number | null; paused: number | null; claim: Claim },
  ): Promise<void> {
    await this.db
      .update(spkAssignments)
      .set({
        status: 'Submitted',
        submittedAt: submitted.at,
        executedBy: submitted.by,
        workedSeconds: submitted.worked,
        pausedSeconds: submitted.paused,
        ...claimColumns(submitted.claim),
        updatedAt: new Date(),
      })
      .where(eq(spkAssignments.id, stepId));
  }

  async open(stepId: number, at: Date): Promise<void> {
    await this.db
      .update(spkAssignments)
      .set({ status: 'Open', openedAt: at, updatedAt: new Date() })
      .where(eq(spkAssignments.id, stepId));
    await insertOpenEvents(this.db, [stepId], at);
  }

  stepEvents(stepId: number): Promise<StoredTimeEvent[]> {
    return readStepEvents(this.db, [stepId]);
  }

  async appendTimeEvent(row: NewTimeEvent): Promise<number> {
    const [inserted] = await this.db
      .insert(stepTimeEvents)
      .values({
        assignmentId: row.stepId,
        attemptNo: row.attemptNo,
        event: row.event,
        at: row.at,
        recordedAt: row.recordedAt,
        pauseReason: row.pauseReason ?? null,
        note: row.note ?? null,
        enteredLate: row.enteredLate ?? false,
        clockFlag: row.clockFlag ?? false,
        actorId: row.actorId,
        onBehalfOf: row.onBehalfOf ?? null,
      })
      .returning({ id: stepTimeEvents.id });
    return Number(inserted?.id);
  }

  async markStarted(
    stepId: number,
    started: { at: Date; entered: boolean; claim: Claim },
  ): Promise<void> {
    await this.db
      .update(spkAssignments)
      .set({
        status: 'In_Progress',
        startedAt: started.at,
        startEntered: started.entered,
        ...claimColumns(started.claim),
        updatedAt: new Date(),
      })
      .where(eq(spkAssignments.id, stepId));
  }

  async markInProgress(stepId: number, claim: Claim): Promise<void> {
    await this.db
      .update(spkAssignments)
      .set({ status: 'In_Progress', ...claimColumns(claim), updatedAt: new Date() })
      .where(eq(spkAssignments.id, stepId));
  }

  async appendCorrection(row: {
    eventId: number;
    oldAt: Date;
    newAt: Date;
    reason: string;
    correctedBy: number;
    correctedAt: Date;
  }): Promise<void> {
    await this.db.insert(stepTimeCorrections).values(row);
  }

  async setStartedAt(stepId: number, at: Date): Promise<void> {
    await this.db
      .update(spkAssignments)
      .set({ startedAt: at, updatedAt: new Date() })
      .where(eq(spkAssignments.id, stepId));
  }

  async setSubmittedAt(stepId: number, at: Date): Promise<void> {
    await this.db
      .update(spkAssignments)
      .set({ submittedAt: at, updatedAt: new Date() })
      .where(eq(spkAssignments.id, stepId));
  }

  async cacheTimes(stepId: number, worked: number, paused: number): Promise<void> {
    await this.db
      .update(spkAssignments)
      .set({ workedSeconds: worked, pausedSeconds: paused, updatedAt: new Date() })
      .where(eq(spkAssignments.id, stepId));
  }

  async attachFiles(fileIds: readonly number[], at: Date): Promise<void> {
    await this.db
      .update(storedFiles)
      .set({ attachedAt: at, updatedAt: at })
      .where(inArray(storedFiles.id, [...fileIds]));
  }

  async markVerified(
    stepId: number,
    verified: { by: number; at: Date; selfVerified: boolean },
  ): Promise<void> {
    await this.db
      .update(spkAssignments)
      .set({
        status: 'Verified',
        verifiedBy: verified.by,
        verifiedAt: verified.at,
        selfVerified: verified.selfVerified,
        updatedAt: new Date(),
      })
      .where(eq(spkAssignments.id, stepId));
  }

  async markReturned(stepId: number, returned: { note: string }): Promise<number> {
    // REQ-ENG-015, DEC-155 [3]: executed_by, the assignee and the cached times stay.
    const [row] = await this.db
      .update(spkAssignments)
      .set({
        status: 'Open',
        attemptNo: sql`${spkAssignments.attemptNo} + 1`,
        returnNote: returned.note,
        startedAt: null,
        startEntered: false,
        submittedAt: null,
        updatedAt: new Date(),
      })
      .where(eq(spkAssignments.id, stepId))
      .returning({ attemptNo: spkAssignments.attemptNo });
    return Number(row?.attemptNo);
  }

  async attachments(
    spkId: number,
    stepId: number,
  ): Promise<{ slot: AttachmentType; fileId: number }[]> {
    // DEC-155 [6]: spk_attachments has no soft delete; the enum sorts in its §9.1 order.
    const rows = await this.db
      .select({
        id: spkAttachments.id,
        slot: spkAttachments.attachmentType,
        fileId: storedFiles.id,
      })
      .from(spkAttachments)
      .leftJoin(storedFiles, eq(storedFiles.storageKey, spkAttachments.fileUrl))
      .where(and(eq(spkAttachments.spkId, spkId), eq(spkAttachments.assignmentId, stepId)))
      .orderBy(asc(spkAttachments.attachmentType), asc(spkAttachments.id));
    return rows.flatMap((row) => {
      if (row.fileId === null) {
        logger.warn(`spk_attachments ${row.id} has no stored file; it is not shown.`);
        return [];
      }
      return [{ slot: row.slot, fileId: row.fileId }];
    });
  }

  async claim(stepId: number, claim: { userId: number; at: Date }): Promise<void> {
    await this.db
      .update(spkAssignments)
      .set({ ...claimColumns(claim), updatedAt: new Date() })
      .where(eq(spkAssignments.id, stepId));
  }

  async setAssignee(stepId: number, holder: { userId: number; at: Date } | null): Promise<void> {
    await this.db
      .update(spkAssignments)
      .set({
        assignedTo: holder?.userId ?? null,
        claimedAt: holder?.at ?? null,
        updatedAt: new Date(),
      })
      .where(eq(spkAssignments.id, stepId));
  }

  async assignee(userId: number, capability: PermissionCode | null): Promise<AssigneeRow | null> {
    const [row] = await this.db
      .select({
        id: users.id,
        name: users.name,
        role: userRoles.role,
        isActive: users.isActive,
        deletedAt: users.deletedAt,
        holdsCapability: holdsCapability(capability),
      })
      .from(users)
      .innerJoin(userRoles, eq(userRoles.userId, users.id))
      .where(eq(users.id, userId))
      .for('share', { of: users });
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      role: row.role,
      active: row.isActive && row.deletedAt === null,
      holdsCapability: row.holdsCapability,
    };
  }

  async assignees(
    roles: readonly Role[],
    capability: PermissionCode | null,
  ): Promise<{ id: number; name: string; role: Role }[]> {
    if (roles.length === 0) return [];
    return this.db
      .select({ id: users.id, name: users.name, role: userRoles.role })
      .from(users)
      .innerJoin(userRoles, eq(userRoles.userId, users.id))
      .where(
        and(
          inArray(userRoles.role, [...roles]),
          eq(users.isActive, true),
          isNull(users.deletedAt),
          holdsCapability(capability),
        ),
      )
      .orderBy(asc(users.name), asc(users.id));
  }

  moveSpk(spkId: number, version: number, status: SpkStatus, startedAt?: Date): Promise<void> {
    return updateWithVersion(this.db, spks, spkId, version, {
      status,
      ...(startedAt ? { startedAt } : {}),
    });
  }

  /** DEC-167 [S12]: the Return's transaction clears a waiting completion request. */
  async clearCompletionRequest(spkId: number): Promise<void> {
    await this.db
      .update(spks)
      .set({ completionRequestedAt: null })
      .where(and(eq(spks.id, spkId), isNotNull(spks.completionRequestedAt)));
  }
}

const logger = new Logger('DrizzleStepGateway');

/** REQ-ENG-011: an unassigned step's claim, at the time of the action. */
const claimColumns = (claim: Claim) =>
  claim ? { assignedTo: claim.userId, claimedAt: claim.at } : {};

/** DEC-157 [3]: the user's role holds the module's execute capability; a module without one: true. */
const holdsCapability = (capability: PermissionCode | null) =>
  capability === null
    ? sql<boolean>`true`
    : sql<boolean>`exists (select 1 from ${rolePermissions} where ${rolePermissions.role} = ${userRoles.role} and ${rolePermissions.permissionCode} = ${capability} and ${rolePermissions.allowed})`;

export const engineGateways = (tx: DbTransaction): EngineGateways => ({
  // DEC-149: only infra turns its transaction into the opaque handle and back.
  tx: tx as unknown as TxHandle,
  steps: new DrizzleStepGateway(tx),
  audit: new DrizzleAuditGateway(tx),
  notifications: new DrizzleNotificationGateway(tx),
  idempotency: new DrizzleIdempotencyGateway(tx),
  workflow: new DrizzleWorkflowGateway(tx),
  conditions: {
    registry: CORE_CONDITION_REGISTRY,
    provider: new DrizzleConditionProvider(tx),
  },
});
