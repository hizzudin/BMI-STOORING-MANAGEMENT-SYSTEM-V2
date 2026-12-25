import {
  APPROVER_CANCEL_STATUSES,
  composerChecks,
  sameSteps,
  type ConditionField,
  type ConditionFieldRegistry,
  type ComposerStep,
  type SpkPlanStep,
} from '@bmi/shared';
import type {
  ApprovalStage,
  Role,
  Spk,
  SpkAction,
  SpkApproverCancelRequest,
  SpkStatus,
  SpkCancelRequest,
  SpkFormOptionsResponse,
  SpkPriority,
  SpkRequest,
  SpkSubmitRequest,
  SpkUpdateRequest,
} from '@bmi/shared';
import type { ClockPort } from '../../ports/clock.js';
import type { IdempotentRequest } from '../../ports/idempotency.js';
import { runIdempotent, type IdempotentResponse } from '../idempotency/run-idempotent.js';
import { ConcurrentUpdateError } from '../../ports/errors.js';
import type { ModuleCatalog, StoredModuleRow } from '../../ports/registry.js';
import { composeSteps, SpkInvalidError, UNKNOWN_MODULE } from './compose-steps.js';

export { SpkInvalidError } from './compose-steps.js';
import type {
  SavedEdge,
  SavedGateway,
  SavedStep,
  SpkGateways,
  SpkPlanWrite,
  SpkRow,
} from '../../ports/spks.js';
import { PresetNotOfferedError, PresetUnknownError } from '../../ports/spk-presets.js';
import type { UnitOfWork } from '../../ports/unit-of-work.js';
import {
  ActionRefusedError,
  allowedActions,
  assertAllowed,
  inState,
  NOT_ALLOWED,
  onlyOwner,
  type Actor,
  type Policies,
} from '../iam/actions.js';

export { allowedActions, type Actor } from '../iam/actions.js';
import { plannerApprovalOn } from '../iam/capabilities.js';
import { buildWorkflowPlan } from './workflow-plan.js';

export const SPK_MESSAGES = {
  notFound: 'This SPK does not exist.',
  inactiveVehicle: 'This vehicle is Inactive: no new SPK can be made for it.',
  unknownVehicle: 'Choose the vehicle from the list.',
  notDraft: 'This SPK is no longer a draft.',
  onlyCreator: 'Only the creator of this SPK can change or submit it.',
  /** AC-REG-001: the composer's own sentence for an SPK without steps (DEC-160 S3). */
  noStep: 'Add at least one step before submitting.',
  /** DEC-160 S2: a step of a code that has no registry row. */
  unknownModule: UNKNOWN_MODULE,
  /** T6, DEC-129. */
  notCancellable: 'Only a Draft or Rejected SPK can be cancelled by its creator.',
  onlyCreatorCancels: 'Only the creator of this SPK can cancel it.',
  /** T15, DEC-140. */
  alreadyFinal: 'This SPK is already Completed or Cancelled.',
} as const;

/** 404: no SPK with this id. */
export class SpkNotFoundError extends Error {
  constructor() {
    super(SPK_MESSAGES.notFound);
    this.name = 'SpkNotFoundError';
  }
}

/**
 * T2, T5: the creator edits and submits a Draft or Rejected SPK (DEC-126); T6: it cancels one with a
 * reason (DEC-101, DEC-129). The rejector holds no spk.create, so it cannot revert a rejection (DQ-06).
 */
export const SPK_POLICIES: Policies<SpkRow, SpkAction> = {
  edit: {
    anyOf: ['spk.create'],
    rules: [
      inState((spk: SpkRow) => spk.status, ['Draft', 'Rejected'], SPK_MESSAGES.notDraft),
      onlyOwner((spk: SpkRow) => spk.createdBy, SPK_MESSAGES.onlyCreator),
    ],
  },
  submit: {
    anyOf: ['spk.create'],
    rules: [
      inState((spk: SpkRow) => spk.status, ['Draft', 'Rejected'], SPK_MESSAGES.notDraft),
      onlyOwner((spk: SpkRow) => spk.createdBy, SPK_MESSAGES.onlyCreator),
    ],
  },
  cancel: {
    anyOf: ['spk.create'],
    rules: [
      inState((spk: SpkRow) => spk.status, ['Draft', 'Rejected'], SPK_MESSAGES.notCancellable),
      onlyOwner((spk: SpkRow) => spk.createdBy, SPK_MESSAGES.onlyCreatorCancels),
    ],
  },
  /** T15, DEC-140: an Approver cancels in any open state; BR-03 covers approvals, not this. */
  approverCancel: {
    anyOf: ['spk.cancel'],
    rules: [
      inState((spk: SpkRow) => spk.status, APPROVER_CANCEL_STATUSES, SPK_MESSAGES.alreadyFinal),
    ],
  },
};

/**
 * DEC-140: the stage of the Cancel approval row, where the SPK stands when it is cancelled: before
 * Active it is still at creation; in Pending_Amendment at its amendment; otherwise on the way to
 * completion.
 */
export function cancelStageOf(status: SpkStatus): ApprovalStage {
  if (status === 'Draft' || status === 'Pending_Approval' || status === 'Rejected') {
    return 'Creation';
  }
  return status === 'Pending_Amendment' ? 'Amendment' : 'Completion';
}

/** REQ-NTF-005: an SPK submitted for approval goes to these roles. */
const APPROVER_ROLES: readonly Role[] = ['Supervisor', 'GM', 'System_Admin'];

type Key = Omit<IdempotentRequest, 'userId'>;

/** An SPK with its saved steps, as the responses and the audit record carry it. */
interface Snapshot {
  row: SpkRow;
  steps: SavedStep[];
  gateways: SavedGateway[];
  edges: SavedEdge[];
}

/** A saved step as the composer compares it; a stored verifier is read as it is. */
const composed = ({ id: _id, sequenceNo: _no, key: _key, ...step }: SavedStep): ComposerStep =>
  step as ComposerStep;

const legacyGraphUnchanged = (before: Snapshot): boolean => {
  if (before.gateways.length > 0) return false;
  if (before.edges.length !== Math.max(0, before.steps.length - 1)) return false;
  return before.steps.slice(0, -1).every((from, index) => {
    const to = before.steps[index + 1];
    const edge = before.edges[index];
    return (
      to !== undefined &&
      edge !== undefined &&
      edge.fromKey === `Step:${from.id}` &&
      edge.toKey === `Step:${to.id}` &&
      edge.branchKey === null &&
      edge.condition === null &&
      !edge.isDefault
    );
  });
};

const sameStepSettings = (before: readonly SavedStep[], next: SpkPlanWrite['steps']): boolean =>
  before.length === next.length &&
  before.every((old, index) => {
    const changed = next[index];
    return (
      changed !== undefined &&
      (old.title ?? null) === (changed.title ?? null) &&
      (old.instructions ?? null) === (changed.instructions ?? null) &&
      old.nextUnlock === changed.nextUnlock &&
      old.joinMode === changed.joinMode &&
      old.splitMode === changed.splitMode &&
      old.splitDeciderRole === changed.splitDeciderRole &&
      old.splitDefaultBranchKey === changed.splitDefaultBranchKey
    );
  });

const fieldsOf = (
  request: Pick<
    SpkRequest,
    'vehicleId' | 'title' | 'category' | 'priority' | 'requiresDowntime' | 'description'
  >,
) => ({
  vehicleId: request.vehicleId,
  title: request.title,
  category: request.category,
  priority: request.priority,
  requiresDowntime: request.requiresDowntime,
  description: request.description,
});

/** REQ-SPK-001, REQ-SPK-002, REQ-SPK-013, REQ-SPK-015, T1, T2, T5, DEC-126: Create SPK. */
export class SpkService {
  constructor(
    private readonly unitOfWork: UnitOfWork<SpkGateways>,
    private readonly clock: ClockPort,
    private readonly catalog: ModuleCatalog,
  ) {}

  /**
   * The vehicles Create SPK offers (never an Inactive one), every module row in palette order with
   * whether it is offered for a new step (REQ-REG-005, DEC-159), and the page action.
   */
  options(actor: Actor): Promise<SpkFormOptionsResponse> {
    this.requireCreate(actor);
    return this.unitOfWork.run(async ({ spks, modules, conditionsRegistry }) => {
      const rows = await modules.rows();
      const declared = new Map<string, ConditionField>();
      for (const row of rows) {
        const fields = row.conditionFields ?? this.catalog.conditionFieldsOf?.(row.code) ?? [];
        for (const field of fields) {
          if (!declared.has(field.key)) declared.set(field.key, { ...field, provider: 'step' });
        }
      }
      const conditionFields = [...conditionsRegistry.list(), ...declared.values()].map(
        (field) => ({
          key: field.key,
          label: field.label,
          type: field.type,
          ...(field.unit === undefined ? {} : { unit: field.unit }),
          ...(field.enumValues === undefined ? {} : { enumValues: [...field.enumValues] }),
          provider: field.provider,
        }),
      );
      return {
        vehicles: await spks.vehiclesForNewSpk(),
        modules: rows.map((row) => ({
        code: row.code,
        name: row.name,
        uiComponent: row.uiComponent,
        configSchema: row.configSchema,
        creationSchema: row.creationSchema,
        executorRoles: row.executorRoles,
        costKind: row.costKind,
        tracksWorkTime: row.tracksWorkTime,
        isActive: row.isActive,
        sortOrder: row.sortOrder,
        icon: row.icon,
        offered: row.isActive && this.catalog.isImplemented(row.code),
        })),
        conditionFields,
        allowedActions: ['create'],
      };
    });
  }

  get(actor: Actor, id: number): Promise<Spk> {
    if (!actor.capabilities.has('spk.view') && !actor.capabilities.has('spk.create')) {
      throw new ActionRefusedError('view', NOT_ALLOWED);
    }
    return this.unitOfWork.run(async (gateways) =>
      this.view(actor, await this.snapshot(gateways, id)),
    );
  }

  /**
   * T1: a Draft with its number and its steps (REQ-SPK-017); the source follows the creator
   * (REQ-SPK-002). NFR-01: replayed by its Idempotency-Key.
   */
  create(actor: Actor, request: SpkRequest, key: Key): Promise<IdempotentResponse> {
    this.requireCreate(actor);
    return runIdempotent(this.unitOfWork, { ...key, userId: actor.user.id }, async (gateways) => {
      await this.checkVehicle(gateways, request.vehicleId);
      const presetId = await this.presetFor(gateways, request.presetId, null);
      const { steps } = await composeSteps(gateways.modules, this.catalog, request.steps, []);
      const plan = this.planFor(gateways, steps, request);
      const spkNumber = await gateways.numbers.next('SPK', this.clock.now());
      const id = await gateways.spks.insert({
        ...fieldsOf(request),
        presetId,
        requestSource: actor.user.role === 'Planner' ? 'Manual_Planner' : 'Manual_Admin',
        createdBy: actor.user.id,
        spkNumber,
      });
      await gateways.steps.replacePlan(id, plan.write);
      const after = await this.snapshot(gateways, id);
      await this.audit(gateways, actor, id, 'create', null, after);
      return { status: 201, body: { spk: this.view(actor, after) } };
    });
  }

  /** C-15 Save draft: the fields and the whole step list, at the version on screen (NFR-03). */
  update(
    actor: Actor,
    id: number,
    request: SpkUpdateRequest,
    key: Key,
  ): Promise<IdempotentResponse> {
    return runIdempotent(this.unitOfWork, { ...key, userId: actor.user.id }, async (gateways) => {
      const before = await this.snapshot(gateways, id, true);
      assertAllowed(SPK_POLICIES, actor, before.row, 'edit');
      await this.save(gateways, before, request);
      const after = await this.snapshot(gateways, id);
      await this.audit(gateways, actor, id, 'update', before, after);
      return { status: 200, body: { spk: this.view(actor, after) } };
    });
  }

  /**
   * T2 (Draft) and T5 (Rejected), DEC-160: the fields and steps on screen are saved, the checks of
   * REQ-REG-004 run on them, then Pending approval, one Submit row and the Approvers notified, all
   * in one transaction; a refused check keeps the draft as it was last saved.
   */
  submit(
    actor: Actor,
    id: number,
    request: SpkSubmitRequest,
    key: Key,
  ): Promise<IdempotentResponse> {
    return runIdempotent(this.unitOfWork, { ...key, userId: actor.user.id }, async (gateways) => {
      const before = await this.snapshot(gateways, id, true);
      assertAllowed(SPK_POLICIES, actor, before.row, 'submit');
      const role = actor.user.role;
      if (!role) throw new ActionRefusedError('submit', NOT_ALLOWED);
      const { steps, rows } = await this.save(gateways, before, request);
      // DEC-160 S3: the vehicle was checked above with its own sentences.
      const refusal = composerChecks({ vehicleInactive: false, steps, modules: rows }).find(
        (check) => check.level === 'error',
      );
      if (refusal) throw new ActionRefusedError('submit', refusal.sentence);
      const saved = await this.load(gateways, id);
      await gateways.spks.setStatus(id, saved.version, 'Pending_Approval');
      await gateways.spks.insertApproval({
        spkId: id,
        stage: 'Creation',
        action: 'Submit',
        actedBy: actor.user.id,
        approverRole: role,
      });
      const after = await this.snapshot(gateways, id);
      await this.audit(gateways, actor, id, 'submit', before, after);
      await this.notifyApprovers(gateways, after.row, request.version);
      return { status: 200, body: { spk: this.view(actor, after) } };
    });
  }

  /**
   * The common part of Save draft and Submit, in the order of specs/design.md 5.31: the version
   * (409), the vehicle, the steps and their module rows (lock order: SPK, then modules), the
   * fields, then the steps only when they changed, so a fields-only save keeps the step ids.
   */
  private async save(
    gateways: SpkGateways,
    before: Snapshot,
    request: SpkUpdateRequest,
  ): Promise<{ steps: ComposerStep[]; rows: StoredModuleRow[] }> {
    if (before.row.version !== request.version) throw new ConcurrentUpdateError();
    await this.checkVehicle(gateways, request.vehicleId);
    const presetId = await this.presetFor(gateways, request.presetId, before.row.presetId);
    await gateways.workflow.lockState(before.row.id);
    const saved = before.steps.map(composed);
    const result = await composeSteps(gateways.modules, this.catalog, request.steps, saved);
    const plan = this.planFor(gateways, result.steps, request, before.steps);
    await gateways.spks.update(before.row.id, request.version, {
      ...fieldsOf(request),
      presetId,
    });
    const explicit = request.gateways !== undefined || request.edges !== undefined;
    if (
      explicit ||
      !sameSteps(saved, result.steps) ||
      !sameStepSettings(before.steps, plan.write.steps) ||
      !legacyGraphUnchanged(before)
    ) {
      await gateways.steps.replacePlan(before.row.id, plan.write);
    }
    return result;
  }

  private planFor(
    gateways: SpkGateways,
    steps: readonly ComposerStep[],
    request: Pick<SpkRequest, 'gateways' | 'edges'>,
    saved: readonly SavedStep[] = [],
  ) {
    const declared = new Map<string, ConditionField>();
    for (const step of steps) {
      for (const field of this.catalog.conditionFieldsOf?.(step.module) ?? []) {
        declared.set(field.key, { ...field, provider: 'step' });
      }
    }
    const base = gateways.conditionsRegistry;
    const registry: ConditionFieldRegistry = {
      list: () => [...base.list(), ...declared.values()],
      resolve: (key) => base.resolve(key) ?? declared.get(key),
    };
    const explicit = request.gateways !== undefined || request.edges !== undefined;
    const planned = (steps as readonly SpkPlanStep[]).map((step, index) => {
      const old = explicit ? undefined : saved[index];
      if (!old) return step;
      return {
        ...step,
        title: step.title === undefined ? old.title : step.title,
        instructions: step.instructions === undefined ? old.instructions : step.instructions,
        nextUnlock: step.nextUnlock ?? old.nextUnlock,
        joinMode: step.joinMode ?? old.joinMode,
        splitMode: step.splitMode ?? old.splitMode,
        splitDeciderRole:
          step.splitDeciderRole === undefined ? old.splitDeciderRole : step.splitDeciderRole,
        splitDefaultBranchKey:
          step.splitDefaultBranchKey === undefined
            ? old.splitDefaultBranchKey
            : step.splitDefaultBranchKey,
      };
    });
    return buildWorkflowPlan({
      steps: planned,
      gateways: request.gateways,
      edges: request.edges,
      registry,
    });
  }

  /** T6, DEC-129: Cancelled with the reason and one audit record; nobody is notified. */
  cancel(
    actor: Actor,
    id: number,
    request: SpkCancelRequest,
    key: Omit<IdempotentRequest, 'userId'>,
  ): Promise<IdempotentResponse> {
    return runIdempotent(this.unitOfWork, { ...key, userId: actor.user.id }, async (gateways) => {
      const before = await this.load(gateways, id, true);
      assertAllowed(SPK_POLICIES, actor, before, 'cancel');
      await gateways.spks.cancel(id, request.version, {
        reason: request.reason,
        by: actor.user.id,
      });
      const after = await this.load(gateways, id);
      await gateways.audit.write({
        entity: 'spk',
        entityId: id,
        action: 'cancel',
        before,
        after,
        reason: request.reason,
        userId: actor.user.id,
        userRole: actor.user.role,
      });
      return {
        status: 200,
        body: { spk: this.view(actor, await this.snapshot(gateways, id)) },
      };
    });
  }

  /**
   * T15, TX-14, DEC-140: an Approver cancels an open SPK with a reason. In one transaction, in this
   * order: the steps of `cancelSteps`, Cancelled with who and why, a Cancel approval row with the
   * reason, one audit record, then a notice to the creator unless the creator cancels.
   */
  approverCancel(
    actor: Actor,
    id: number,
    request: SpkApproverCancelRequest,
    key: Omit<IdempotentRequest, 'userId'>,
  ): Promise<IdempotentResponse> {
    return runIdempotent(this.unitOfWork, { ...key, userId: actor.user.id }, async (gateways) => {
      const before = await this.load(gateways, id, true);
      assertAllowed(SPK_POLICIES, actor, before, 'approverCancel');
      const role = actor.user.role;
      if (!role) throw new ActionRefusedError('approverCancel', NOT_ALLOWED);
      const { cancelSteps } = gateways;
      await cancelSteps.reversePostedIssues(id, actor.user.id);
      await cancelSteps.releaseIssuedTyres(id, actor.user.id);
      await cancelSteps.listPurchasedItems(id);
      await cancelSteps.leaveOpenSchedule(id);
      await cancelSteps.reopenReportBreakdown(id);
      await gateways.spks.cancel(id, request.version, {
        reason: request.reason,
        by: actor.user.id,
      });
      await gateways.spks.insertApproval({
        spkId: id,
        stage: cancelStageOf(before.status),
        action: 'Cancel',
        actedBy: actor.user.id,
        approverRole: role,
        note: request.reason,
      });
      const after = await this.load(gateways, id);
      await gateways.audit.write({
        entity: 'spk',
        entityId: id,
        action: 'approver_cancel',
        before,
        after,
        reason: request.reason,
        userId: actor.user.id,
        userRole: role,
      });
      // DEC-140, DEC-156: the creator, every step holder and last submitter, each once; never
      // the actor; an inactive step person is left out (DEC-157 [8]).
      const recipients = [
        ...new Set([before.createdBy, ...(await gateways.spks.stepPeople(id))]),
      ].filter((userId) => userId !== actor.user.id);
      if (recipients.length > 0) {
        await gateways.notifications.send(recipients, {
          kind: 'Approval',
          title: `${before.spkNumber} was cancelled`,
          body: request.reason,
          linkRecord: `/spk/${id}`,
          dedupeKey: `spk:${id}:cancel`,
        });
      }
      return {
        status: 200,
        body: { spk: this.view(actor, await this.snapshot(gateways, id)) },
      };
    });
  }

  private async notifyApprovers(gateways: SpkGateways, spk: SpkRow, version: number) {
    const roles = [...APPROVER_ROLES];
    const switchState = await gateways.plannerApproval.read();
    if (
      plannerApprovalOn(switchState, this.clock.now()) &&
      switchState.kinds.includes('spk_creation')
    ) {
      roles.push('Planner');
    }
    const recipients = await gateways.notifications.activeUsersWithRoles(roles);
    await gateways.notifications.send(recipients, {
      kind: 'Approval',
      title: `${spk.spkNumber} waits for your approval`,
      body: `${spk.priority === 'Normal' ? '' : `${spk.priority} · `}Creation approval · ${spk.vehicle.licensePlate} · ${spk.title}`,
      linkRecord: `/spk/${spk.id}`,
      // One notice per submission: a resubmit after a rejection (T5) is a new event.
      dedupeKey: `spk:${spk.id}:creation-submit:v${version}`,
    });
  }

  private view(actor: Actor, { row, steps, gateways, edges }: Snapshot): Spk {
    return {
      id: row.id,
      spkNumber: row.spkNumber,
      vehicle: { ...row.vehicle },
      title: row.title,
      category: row.category,
      priority: row.priority as SpkPriority,
      requiresDowntime: row.requiresDowntime,
      description: row.description,
      requestSource: row.requestSource,
      status: row.status,
      stepCount: row.stepCount,
      steps: steps.map(({ id: _id, ...step }) => step),
      workflow: { gateways, edges },
      presetId: row.presetId,
      version: row.version,
      allowedActions: allowedActions(SPK_POLICIES, actor, row),
    };
  }

  private async snapshot(gateways: SpkGateways, id: number, forUpdate = false): Promise<Snapshot> {
    const row = await this.load(gateways, id, forUpdate);
    const plan = await gateways.steps.readPlan(id);
    return {
      row,
      steps: plan.steps,
      gateways: plan.gateways,
      edges: plan.edges,
    };
  }

  private async load(gateways: SpkGateways, id: number, forUpdate = false): Promise<SpkRow> {
    const row = await gateways.spks.findById(id, { forUpdate });
    if (!row) throw new SpkNotFoundError();
    return row;
  }

  /**
   * REQ-ENG-004, REQ-REG-005, DEC-163: the preset the SPK started from. Absent keeps the stored
   * value and null clears it; a version of the stored preset's family is kept as stored; any other
   * must name a version of a preset whose newest version is active, and is stored as given, since
   * the steps were copied from that version. Held FOR SHARE after the SPK (lock order: SPK,
   * presets, modules).
   */
  private async presetFor(
    gateways: SpkGateways,
    requested: number | null | undefined,
    stored: number | null,
  ): Promise<number | null> {
    if (requested === undefined || requested === stored) return stored;
    if (requested === null) return null;
    const held = await gateways.presets.holdForReference(requested);
    if (!held) throw new PresetUnknownError();
    if (stored !== null && (await gateways.presets.newestOf(stored))?.id === held.newest.id) {
      return stored;
    }
    if (!held.newest.isActive) throw new PresetNotOfferedError();
    return requested;
  }

  /** REQ-SPK-013, T1: never for an Inactive vehicle. */
  private async checkVehicle(gateways: SpkGateways, vehicleId: number): Promise<void> {
    const vehicle = await gateways.spks.vehicle(vehicleId);
    if (!vehicle) throw new SpkInvalidError(SPK_MESSAGES.unknownVehicle);
    if (vehicle.status === 'Inactive') throw new SpkInvalidError(SPK_MESSAGES.inactiveVehicle);
  }

  private audit(
    gateways: SpkGateways,
    actor: Actor,
    id: number,
    action: string,
    before: Snapshot | null,
    after: Snapshot,
  ): Promise<number> {
    // REQ-SPK-017: the record carries the steps before and after, without their row ids.
    const record = ({ row, steps }: Snapshot) => ({
      ...row,
      steps: steps.map(({ id: _id, ...step }) => step),
    });
    return gateways.audit.write({
      entity: 'spk',
      entityId: id,
      action,
      ...(before ? { before: record(before) } : {}),
      after: record(after),
      userId: actor.user.id,
      userRole: actor.user.role,
    });
  }

  private requireCreate(actor: Actor): void {
    if (!actor.capabilities.has('spk.create')) {
      throw new ActionRefusedError('create', NOT_ALLOWED);
    }
  }
}
