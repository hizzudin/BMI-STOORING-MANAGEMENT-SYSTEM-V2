import type {
  Role,
  StepAssignees,
  StepAssignRequest,
  StepDecisionResponse,
  StepReleaseRequest,
  StepWorkspaceResponse,
} from '@bmi/shared';
import { ActionRefusedError, assertAllowed, NOT_ALLOWED, type Actor } from '../core/iam/actions.js';
import { runIdempotent, type IdempotentResponse } from '../core/idempotency/run-idempotent.js';
import { assignConflict, releaseConflict, stepPolicies } from '../core/steps/step-policies.js';
import type { ClockPort } from '../ports/clock.js';
import type { EngineGateways, EngineSpkRow, EngineStepRow } from '../ports/engine.js';
import type { IdempotentRequest } from '../ports/idempotency.js';
import type { ModuleCatalog } from '../ports/registry.js';
import type { UnitOfWork } from '../ports/unit-of-work.js';
import {
  assertModuleAvailable,
  lockStep,
  spkDetailStepOf,
  StepConflictError,
  StepInvalidError,
  stepItemOf,
  StepNotFoundError,
  stepOf,
} from './step-context.js';
import type { StepTimeService } from './step-time-service.js';

type Key = Omit<IdempotentRequest, 'userId'>;

export const ASSIGN_MESSAGES = {
  stale: 'This step was assigned to someone else meanwhile. Reload the SPK.',
  target: 'Pick an active user who can execute this step.',
  reason: 'Write a reason to reassign the step.',
  same: (name: string) => `This step is already assigned to ${name}.`,
} as const;

/**
 * TASK-206, specs/design.md 5.30 (REQ-ENG-011, AC-ENG-006, DEC-59, DEC-156, DEC-157): who may be
 * named, assign and reassign by a holder of step.assign, and release by the holder or the System
 * Admin. Each action is one transaction under an Idempotency-Key with the SPK, then its steps
 * locked; its state conflict answers 409 before the policy (DEC-93). Only `assigned_to`,
 * `claimed_at` and `updated_at` change: the draft and the time log stay with the step (DEC-59).
 */
export class StepAssignService {
  private readonly policies: ReturnType<typeof stepPolicies>;

  constructor(
    private readonly unitOfWork: UnitOfWork<EngineGateways>,
    private readonly clock: ClockPort,
    private readonly catalog: ModuleCatalog,
    private readonly times: StepTimeService,
  ) {
    this.policies = stepPolicies(catalog.executeCapabilities());
  }

  /**
   * The active users of the step's executor roles and the System Admin whose role holds the step's
   * execute capability (DEC-157 [3]), without the current assignee; by role in `executor_roles`
   * order, the System Admin last, then name. Read without a lock.
   */
  assignees(actor: Actor, spkId: number, stepId: number): Promise<StepAssignees> {
    return this.unitOfWork.run(async (gateways) => {
      const spk = await gateways.steps.readSpk(spkId);
      if (!spk) throw new StepNotFoundError();
      const step = stepOf(await gateways.steps.readSteps(spkId), stepId);
      const item = stepItemOf(spk.status, step, this.catalog);
      const conflict = assignConflict(item);
      if (conflict) throw new StepConflictError(conflict);
      assertAllowed(this.policies, actor, item, 'assign');
      const rank = (role: Role) =>
        role === 'System_Admin' ? Number.MAX_SAFE_INTEGER : step.executorRoles.indexOf(role);
      const users = await gateways.steps.assignees(candidateRoles(step), item.executeCapability);
      return {
        users: users
          .filter((user) => user.id !== step.assignedTo)
          .sort((a, b) => rank(a.role) - rank(b.role) || a.name.localeCompare(b.name)),
        // DEC-158: the holder as read with the list; the dialog sends its id back.
        assignee:
          step.assignedTo === null || step.assigneeRole === null
            ? null
            : { id: step.assignedTo, name: step.assigneeName ?? '', role: step.assigneeRole },
      };
    });
  }

  assign(
    actor: Actor,
    spkId: number,
    stepId: number,
    body: StepAssignRequest,
    key: Key,
  ): Promise<IdempotentResponse> {
    return runIdempotent(this.unitOfWork, { ...key, userId: actor.user.id }, (gateways) =>
      this.assignIn(gateways, actor, spkId, stepId, body),
    );
  }

  release(
    actor: Actor,
    spkId: number,
    stepId: number,
    body: StepReleaseRequest,
    key: Key,
  ): Promise<IdempotentResponse> {
    return runIdempotent(this.unitOfWork, { ...key, userId: actor.user.id }, (gateways) =>
      this.releaseIn(gateways, actor, spkId, stepId, body),
    );
  }

  private async assignIn(
    gateways: EngineGateways,
    actor: Actor,
    spkId: number,
    stepId: number,
    body: StepAssignRequest,
  ): Promise<{ status: number; body: StepDecisionResponse }> {
    const { spk, step } = await lockStep(gateways, spkId, stepId);
    const item = stepItemOf(spk.status, step, this.catalog);
    const conflict = assignConflict(item);
    if (conflict) throw new StepConflictError(conflict);
    assertAllowed(this.policies, actor, item, 'assign');
    const role = roleOf(actor, 'assign');
    if (step.assignedTo !== body.expectedAssigneeId) {
      throw new StepConflictError(ASSIGN_MESSAGES.stale);
    }
    // DEC-157 [12]: the target row is read FOR SHARE after the SPK and its steps.
    const target = await gateways.steps.assignee(body.userId, item.executeCapability);
    if (!target?.active || !target.holdsCapability || !candidateRoles(step).includes(target.role)) {
      throw new StepInvalidError(ASSIGN_MESSAGES.target);
    }
    if (target.id === step.assignedTo) {
      throw new StepInvalidError(ASSIGN_MESSAGES.same(step.assigneeName ?? target.name));
    }
    const previous =
      step.assignedTo === null ? null : { id: step.assignedTo, name: step.assigneeName ?? '' };
    if (previous && !body.reason) throw new StepInvalidError(ASSIGN_MESSAGES.reason);

    await gateways.steps.setAssignee(step.id, { userId: target.id, at: this.clock.now() });
    const auditId = await gateways.audit.write({
      entity: 'spk_assignment',
      entityId: step.id,
      action: previous ? 'step_reassign' : 'step_assign',
      before: { assignedTo: previous },
      after: { assignedTo: { id: target.id, name: target.name } },
      ...(body.reason ? { reason: body.reason } : {}),
      userId: actor.user.id,
      userRole: role,
    });
    await this.notifyAssigned(gateways, actor, spk, step, auditId, {
      target,
      previous,
      reason: body.reason,
    });

    const after: EngineStepRow = {
      ...step,
      assignedTo: target.id,
      assigneeName: target.name,
      assigneeRole: target.role,
    };
    return {
      status: 200,
      body: {
        spk: { id: spk.id, status: spk.status, version: spk.version },
        step: spkDetailStepOf(this.policies, this.catalog, actor, spk.status, after, {
          submittedAt: null,
          verifiedAt: null,
          verifiedBy: null,
          selfVerified: false,
        }),
      },
    };
  }

  private async releaseIn(
    gateways: EngineGateways,
    actor: Actor,
    spkId: number,
    stepId: number,
    body: StepReleaseRequest,
  ): Promise<{ status: number; body: StepWorkspaceResponse }> {
    const { spk, step } = await lockStep(gateways, spkId, stepId);
    const item = stepItemOf(spk.status, step, this.catalog);
    // DEC-157 [5]: module, then state (409), then the policy, as Start, Pause and Resume.
    assertModuleAvailable(item, 'release');
    const conflict = releaseConflict(item);
    if (conflict) throw new StepConflictError(conflict);
    assertAllowed(this.policies, actor, item, 'release');
    const role = roleOf(actor, 'release');

    await gateways.steps.setAssignee(step.id, null);
    const auditId = await gateways.audit.write({
      entity: 'spk_assignment',
      entityId: step.id,
      action: 'step_release',
      // DEC-157 [13]: the holder stays in `before`, also when the System Admin releases.
      before: { assignedTo: { id: step.assignedTo, name: step.assigneeName ?? '' } },
      after: { assignedTo: null },
      reason: body.reason,
      userId: actor.user.id,
      userRole: role,
    });
    // REQ-NTF-005: the active Planners, never the releaser (DEC-59, DEC-157 [13]).
    const planners = (await gateways.notifications.activeUsersWithRoles(['Planner'])).filter(
      (userId) => userId !== actor.user.id,
    );
    await gateways.notifications.send(planners, {
      kind: 'Step',
      title: `${stepTitle(spk, step)} was released`,
      body: `${actor.user.name}: ${body.reason}`,
      linkRecord: `/spk/${spk.id}`,
      dedupeKey: `spk:${spk.id}:step:${step.id}:release:${auditId}`,
    });
    return this.times.respondIn(gateways, actor, spkId, stepId);
  }

  /**
   * REQ-NTF-005 "Step assigned": the new assignee, and on a reassign the previous one when still
   * active; never the actor (DEC-157 [2], [8]). One key per audit record, so A, B, A, B tells B
   * twice.
   */
  private async notifyAssigned(
    gateways: EngineGateways,
    actor: Actor,
    spk: EngineSpkRow,
    step: EngineStepRow,
    auditId: number,
    change: {
      target: { id: number; name: string };
      previous: { id: number; name: string } | null;
      reason: string | undefined;
    },
  ): Promise<void> {
    const dedupeKey = `spk:${spk.id}:step:${step.id}:assign:${auditId}`;
    if (change.target.id !== actor.user.id) {
      await gateways.notifications.send([change.target.id], {
        kind: 'Step',
        title: `${stepTitle(spk, step)} is assigned to you`,
        body: change.reason ?? `${spk.licensePlate} · ${spk.title}`,
        linkRecord: `/spk/${spk.id}/steps/${step.id}`,
        dedupeKey,
      });
    }
    const previous = change.previous;
    if (!previous || previous.id === actor.user.id) return;
    const row = await gateways.steps.assignee(previous.id, null);
    if (!row?.active) return;
    await gateways.notifications.send([previous.id], {
      kind: 'Step',
      title: `${stepTitle(spk, step)} is now assigned to ${change.target.name}`,
      body: change.reason ?? '',
      linkRecord: `/spk/${spk.id}`,
      dedupeKey,
    });
  }
}

/** DEC-156, RL-3: the step's executor roles and the System Admin. */
const candidateRoles = (step: EngineStepRow): Role[] => [
  ...new Set<Role>([...step.executorRoles, 'System_Admin']),
];

const stepTitle = (spk: EngineSpkRow, step: EngineStepRow) =>
  `${spk.spkNumber} step ${step.sequenceNo} ${step.moduleName}`;

function roleOf(actor: Actor, action: 'assign' | 'release'): Role {
  const role = actor.user.role;
  if (!role) throw new ActionRefusedError(action, NOT_ALLOWED);
  return role;
}
