import {
  APPROVER_CANCEL_STATUSES,
  composerChecks,
  sameSteps,
  stepValuesProblem,
  unavailableModule,
  type ComposerStep,
  type StepValue,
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
import {
  ModuleUnavailableError,
  type ModuleCatalog,
  type StoredModuleRow,
} from '../../ports/registry.js';
import type { SavedStep, SpkGateways, SpkRow } from '../../ports/spks.js';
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

export const SPK_MESSAGES = {
  notFound: 'This SPK does not exist.',
  inactiveVehicle: 'This vehicle is Inactive: no new SPK can be made for it.',
  unknownVehicle: 'Choose the vehicle from the list.',
  notDraft: 'This SPK is no longer a draft.',
  onlyCreator: 'Only the creator of this SPK can change or submit it.',
  /** AC-REG-001: the composer's own sentence for an SPK without steps (DEC-160 S3). */
  noStep: 'Add at least one step before submitting.',
  /** DEC-160 S2: a step of a code that has no registry row. */
  unknownModule: 'Choose the module from the palette.',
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

/** 400: a vehicle that does not exist or is Inactive (REQ-SPK-013). */
export class SpkInvalidError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SpkInvalidError';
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
}

/** DEC-160 nit 5: a blank string is no value, so it is neither stored nor compared. */
const filled = (values: Readonly<Record<string, StepValue>>): Record<string, StepValue> =>
  Object.fromEntries(
    Object.entries(values).filter(([, value]) => typeof value !== 'string' || value.trim() !== ''),
  );

/** A saved step as the composer compares it; a stored verifier is read as it is. */
const composed = ({ id: _id, sequenceNo: _no, ...step }: SavedStep): ComposerStep =>
  step as ComposerStep;

const fieldsOf = (request: SpkRequest) => ({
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
    return this.unitOfWork.run(async ({ spks, modules }) => ({
      vehicles: await spks.vehiclesForNewSpk(),
      modules: (await modules.rows()).map((row) => ({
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
      allowedActions: ['create'],
    }));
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
      const { steps } = await this.composeSteps(gateways, request.steps, []);
      const spkNumber = await gateways.numbers.next('SPK', this.clock.now());
      const id = await gateways.spks.insert({
        ...fieldsOf(request),
        requestSource: actor.user.role === 'Planner' ? 'Manual_Planner' : 'Manual_Admin',
        createdBy: actor.user.id,
        spkNumber,
      });
      if (steps.length > 0) await gateways.steps.replace(id, steps);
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
    const saved = before.steps.map(composed);
    const result = await this.composeSteps(gateways, request.steps, saved);
    await gateways.spks.update(before.row.id, request.version, fieldsOf(request));
    if (!sameSteps(saved, result.steps)) await gateways.steps.replace(before.row.id, result.steps);
    return result;
  }

  /**
   * REQ-SPK-017, DEC-160: each step's module exists (400), its executor roles are the module's
   * (400), its values fit the module's fields (400); a module that gets more steps than it had is
   * a new use, refused when inactive or not in code (409, REQ-REG-005). The rows are held FOR SHARE
   * so a deactivation waits (DEC-151). Returns the steps as stored: roles in the module's order,
   * blank values dropped.
   */
  private async composeSteps(
    gateways: SpkGateways,
    steps: readonly ComposerStep[],
    saved: readonly ComposerStep[],
  ): Promise<{ steps: ComposerStep[]; rows: StoredModuleRow[] }> {
    const codes = steps.map((step) => step.module);
    const rows = await gateways.modules.holdForUse(codes);
    const stored = steps.map((step, index) => {
      const row = rows.find((found) => found.code === step.module);
      if (!row) throw new SpkInvalidError(SPK_MESSAGES.unknownModule);
      const stepNo = index + 1;
      const outside = step.executorRoles.filter((role) => !row.executorRoles.includes(role));
      if (outside.length > 0) {
        throw new SpkInvalidError(
          `Step ${stepNo} can be done only by ${row.executorRoles.join(', ').replaceAll('_', ' ')}.`,
        );
      }
      const problem =
        stepValuesProblem(row.configSchema?.fields ?? [], step.options) ??
        stepValuesProblem(row.creationSchema?.fields ?? [], step.details);
      if (problem) throw new SpkInvalidError(problem);
      return {
        ...step,
        executorRoles: row.executorRoles.filter((role) => step.executorRoles.includes(role)),
        options: filled(step.options),
        details: filled(step.details),
      };
    });
    const count = (list: readonly ComposerStep[], code: string) =>
      list.filter((step) => step.module === code).length;
    const newUse = codes.filter((code) => count(steps, code) > count(saved, code));
    if (unavailableModule(rows, newUse, (code) => this.catalog.isImplemented(code))) {
      throw new ModuleUnavailableError();
    }
    return { steps: stored, rows };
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
        body: { spk: this.view(actor, { row: after, steps: await gateways.steps.list(id) }) },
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
        body: { spk: this.view(actor, { row: after, steps: await gateways.steps.list(id) }) },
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

  private view(actor: Actor, { row, steps }: Snapshot): Spk {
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
      version: row.version,
      allowedActions: allowedActions(SPK_POLICIES, actor, row),
    };
  }

  private async snapshot(gateways: SpkGateways, id: number, forUpdate = false): Promise<Snapshot> {
    const row = await this.load(gateways, id, forUpdate);
    return { row, steps: await gateways.steps.list(id) };
  }

  private async load(gateways: SpkGateways, id: number, forUpdate = false): Promise<SpkRow> {
    const row = await gateways.spks.findById(id, { forUpdate });
    if (!row) throw new SpkNotFoundError();
    return row;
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
