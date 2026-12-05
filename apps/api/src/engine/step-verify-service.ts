import {
  ATTACHMENT_TYPES,
  SPK_MACHINE,
  STEP_MACHINE,
  transition,
  type AsgStatus,
  type PauseReason,
  type SpkDetailStep,
  type SpkStatus,
  type StepDecisionResponse,
  type StepReturnRequest,
  type StepVerification,
  type StepVerifyRequest,
} from '@bmi/shared';
import {
  ActionRefusedError,
  allowedActions,
  assertAllowed,
  isSelfDecision,
  NOT_ALLOWED,
  refusalOf,
  type Actor,
} from '../core/iam/actions.js';
import { runIdempotent, type IdempotentResponse } from '../core/idempotency/run-idempotent.js';
import { STEP_MESSAGES, stepPolicies, verifyConflict } from '../core/steps/step-policies.js';
import { stepDurations } from '../core/steps/step-time.js';
import type { ClockPort } from '../ports/clock.js';
import type {
  EngineGateways,
  EngineSpkRow,
  EngineStepRow,
  StoredTimeEvent,
} from '../ports/engine.js';
import type { FileViews } from '../ports/files.js';
import type { IdempotentRequest } from '../ports/idempotency.js';
import type { ModuleCatalog } from '../ports/registry.js';
import type { UnitOfWork } from '../ports/unit-of-work.js';
import {
  assertModuleAvailable,
  asTimeEvents,
  lockStep,
  StepConflictError,
  stepItemOf,
  StepNotFoundError,
  stepOf,
} from './step-context.js';

type Key = Omit<IdempotentRequest, 'userId'>;
type Outcome = Promise<{ status: number; body: StepDecisionResponse }>;

/** SM-SPK T12 (DEC-154): a Return while the SPK waits for verification. */
const T12 = 'StepReturned';

/**
 * TASK-205, specs/design.md 5.29 (REQ-ENG-005, REQ-ENG-007, REQ-ENG-010, REQ-ENG-015, BR-03, T12,
 * DEC-154, DEC-155): Verify and Return of a submitted step and the evidence a verifier reads. Each
 * decision is one transaction under an Idempotency-Key with the SPK, then its steps, locked; its
 * state conflict answers 409 before the policy (DEC-93).
 */
export class StepVerifyService {
  private readonly policies: ReturnType<typeof stepPolicies>;

  constructor(
    private readonly unitOfWork: UnitOfWork<EngineGateways>,
    private readonly clock: ClockPort,
    private readonly catalog: ModuleCatalog,
    private readonly files: FileViews,
  ) {
    this.policies = stepPolicies(catalog.executeCapabilities());
  }

  verify(
    actor: Actor,
    spkId: number,
    stepId: number,
    body: StepVerifyRequest,
    key: Key,
  ): Promise<IdempotentResponse> {
    return runIdempotent(this.unitOfWork, { ...key, userId: actor.user.id }, (gateways) =>
      this.verifyIn(gateways, actor, spkId, stepId, body),
    );
  }

  returnStep(
    actor: Actor,
    spkId: number,
    stepId: number,
    body: StepReturnRequest,
    key: Key,
  ): Promise<IdempotentResponse> {
    return runIdempotent(this.unitOfWork, { ...key, userId: actor.user.id }, (gateways) =>
      this.returnIn(gateways, actor, spkId, stepId, body),
    );
  }

  /** StepVerify (REQ-ENG-010): read without a lock; the route asks for spk.view (DEC-33). */
  async verification(actor: Actor, spkId: number, stepId: number): Promise<StepVerification> {
    // Final review: the files are read after the unit of work ends, so one read never holds two
    // pool connections (FileViews opens its own).
    const { view, attached } = await this.unitOfWork.run(async (gateways) => {
      const spk = await gateways.steps.readSpk(spkId);
      if (!spk) throw new StepNotFoundError();
      const steps = await gateways.steps.readSteps(spkId);
      const step = stepOf(steps, stepId);
      const stored = await gateways.steps.stepEvents(step.id);
      const lastSubmit = stored.filter((e) => e.event === 'Submit').at(-1);
      const item = stepItemOf(spk.status, step, this.catalog);
      const actions = allowedActions(this.policies, actor, item);
      // DEC-155 [10]: the reason only for someone who holds step.verify (L1 passes).
      const verifyRefusal =
        !actions.includes('verify') && actor.capabilities.has('step.verify')
          ? refusalOf(this.policies, actor, item, 'verify')
          : null;
      const view: Omit<StepVerification, 'slots'> = {
        spk: {
          id: spk.id,
          spkNumber: spk.spkNumber,
          licensePlate: spk.licensePlate,
          title: spk.title,
          status: spk.status,
        },
        step: {
          id: step.id,
          sequenceNo: step.sequenceNo,
          stepCount: steps.length,
          name: step.moduleName,
          status: step.status,
          attemptNo: step.attemptNo,
          tracksWorkTime: step.tracksWorkTime,
        },
        submitted: lastSubmit
          ? {
              by: lastSubmit.actor ?? { name: '', role: null },
              at: lastSubmit.at.toISOString(),
              onBehalfOf: lastSubmit.onBehalfOf,
            }
          : null,
        times:
          step.tracksWorkTime && lastSubmit ? this.timesOf(stored, lastSubmit.attemptNo) : null,
        allowedActions: actions,
        verifyRefusal,
      };
      return { view, attached: await gateways.steps.attachments(spk.id, step.id) };
    });
    return { ...view, slots: await this.slotsOf(attached) };
  }

  private async verifyIn(
    gateways: EngineGateways,
    actor: Actor,
    spkId: number,
    stepId: number,
    body: StepVerifyRequest,
  ): Outcome {
    const { spk, step } = await lockStep(gateways, spkId, stepId);
    const item = stepItemOf(spk.status, step, this.catalog);
    // DEC-155 [1]: the module's verify hook must exist in code, as for submit (403).
    assertModuleAvailable(item, 'verify');
    const conflict = verifyConflict(item);
    if (conflict) throw new StepConflictError(conflict);
    assertAllowed(this.policies, actor, item, 'verify');
    const role = actor.user.role;
    if (!role) throw new ActionRefusedError('verify', NOT_ALLOWED);

    const now = this.clock.now();
    const to = transition(STEP_MACHINE, step.status, 'Verify').to as AsgStatus;
    const selfVerified = isSelfDecision(actor, step.executedBy);
    const note = body.note ?? null;
    await gateways.steps.markVerified(step.id, { by: actor.user.id, at: now, selfVerified });
    await gateways.steps.appendTimeEvent({
      stepId: step.id,
      attemptNo: step.attemptNo,
      event: 'Verify',
      at: now,
      recordedAt: now,
      actorId: actor.user.id,
      ...(note ? { note } : {}),
    });

    // DEC-155 [1]: the module's own verify work, on this transaction; a throw rolls it all back.
    const bind = this.catalog.hooksOf(step.module);
    if (!bind) throw new ActionRefusedError('verify', STEP_MESSAGES.moduleNotAvailable);
    const attached = await gateways.steps.attachments(spk.id, step.id);
    await bind(gateways.tx).verify({
      spkId: spk.id,
      stepId: step.id,
      sequenceNo: step.sequenceNo,
      stepConfig: step.stepConfig,
      actor,
      fileIds: attached.map((a) => a.fileId),
      now,
      verifiedBy: actor.user.id,
      selfVerified,
      note,
    });

    await gateways.audit.write({
      entity: 'spk_assignment',
      entityId: step.id,
      action: 'step_verify',
      before: { status: step.status },
      after: { status: to, selfVerified, note },
      userId: actor.user.id,
      userRole: role,
    });

    const after: EngineStepRow = { ...step, status: to };
    return {
      status: 200,
      body: {
        spk: { id: spk.id, status: spk.status, version: spk.version },
        step: this.decisionStep(actor, spk.status, after, {
          submittedAt: step.submittedAt,
          verifiedAt: now,
          verifiedBy: { name: actor.user.name, role },
          selfVerified,
        }),
      },
    };
  }

  private async returnIn(
    gateways: EngineGateways,
    actor: Actor,
    spkId: number,
    stepId: number,
    body: StepReturnRequest,
  ): Outcome {
    const { spk, step } = await lockStep(gateways, spkId, stepId);
    const item = stepItemOf(spk.status, step, this.catalog);
    const conflict = verifyConflict(item);
    if (conflict) throw new StepConflictError(conflict);
    assertAllowed(this.policies, actor, item, 'return');
    const role = actor.user.role;
    if (!role) throw new ActionRefusedError('return', NOT_ALLOWED);

    // REQ-ENG-005, REQ-ENG-015: Open in a new attempt; later steps stay as they are.
    const now = this.clock.now();
    const to = transition(STEP_MACHINE, step.status, 'Return').to as AsgStatus;
    const attemptNo = await gateways.steps.markReturned(step.id, { note: body.note });
    await gateways.steps.appendTimeEvent({
      stepId: step.id,
      attemptNo,
      event: 'Return',
      at: now,
      recordedAt: now,
      note: body.note,
      actorId: actor.user.id,
    });

    // T12 (DEC-154): the SPK goes back to In_Progress when it was waiting for verification.
    let status: SpkStatus = spk.status;
    let version = spk.version;
    if (spk.status === 'Pending_Verification') {
      status = transition(SPK_MACHINE, spk.status, T12).to;
      await gateways.steps.moveSpk(spk.id, version, status);
      await gateways.audit.write({
        entity: 'spk',
        entityId: spk.id,
        action: 'step_returned',
        before: { status: spk.status },
        after: { status, stepId: step.id },
        userId: actor.user.id,
        userRole: role,
      });
      version += 1;
    }

    await this.notifyReturned(gateways, spk, step, attemptNo, body.note);
    await gateways.audit.write({
      entity: 'spk_assignment',
      entityId: step.id,
      action: 'step_return',
      before: { status: step.status, attempt: step.attemptNo },
      after: { status: to, attempt: attemptNo, note: body.note },
      userId: actor.user.id,
      userRole: role,
    });

    const after: EngineStepRow = {
      ...step,
      status: to,
      attemptNo,
      returnNote: body.note,
      startedAt: null,
      startEntered: false,
      submittedAt: null,
      paused: false,
    };
    return {
      status: 200,
      body: {
        spk: { id: spk.id, status, version },
        step: this.decisionStep(actor, status, after, {
          submittedAt: null,
          verifiedAt: null,
          verifiedBy: null,
          selfVerified: false,
        }),
      },
    };
  }

  /** The SPK detail's step list item after a decision (DEC-155 [8]). */
  private decisionStep(
    actor: Actor,
    spkStatus: SpkStatus,
    step: EngineStepRow,
    stamps: Pick<SpkDetailStep, 'verifiedBy' | 'selfVerified'> & {
      submittedAt: Date | null;
      verifiedAt: Date | null;
    },
  ): SpkDetailStep {
    const item = stepItemOf(spkStatus, step, this.catalog);
    return {
      id: step.id,
      sequenceNo: step.sequenceNo,
      name: step.moduleName,
      status: step.status,
      executorRoles: step.executorRoles,
      assignee:
        step.assignedTo === null
          ? null
          : { name: step.assigneeName ?? '', role: step.assigneeRole },
      openedAt: step.openedAt?.toISOString() ?? null,
      submittedAt: stamps.submittedAt?.toISOString() ?? null,
      verifiedAt: stamps.verifiedAt?.toISOString() ?? null,
      verifiedBy: stamps.verifiedBy,
      selfVerified: stamps.selfVerified,
      returnCount: step.attemptNo - 1,
      returned: step.attemptNo > 1 && (step.status === 'Open' || step.status === 'In_Progress'),
      allowedActions: allowedActions(this.policies, actor, item),
    };
  }

  /** DEC-155 [7]: the submitted attempt and every attempt, from effective times. */
  private timesOf(
    stored: readonly StoredTimeEvent[],
    attemptNo: number,
  ): NonNullable<StepVerification['times']> {
    const durations = stepDurations(asTimeEvents(stored), this.clock.now());
    const attempt = durations.attempts.find((a) => a.attemptNo === attemptNo);
    const pauseReasons = [
      ...new Set(
        stored.flatMap((e) =>
          e.attemptNo === attemptNo && e.event === 'Pause' && e.pauseReason
            ? [e.pauseReason as PauseReason]
            : [],
        ),
      ),
    ];
    return {
      attemptNo,
      workedSeconds: attempt?.workedSeconds ?? 0,
      pausedSeconds: attempt?.pausedSeconds ?? 0,
      pauseReasons,
      totalWorkedSeconds: durations.workedSeconds,
      totalPausedSeconds: durations.pausedSeconds,
    };
  }

  /** REQ-ENG-010, DEC-155 [5]: the step's attached files by slot, in the §9.1 order. */
  private async slotsOf(
    attached: Awaited<ReturnType<EngineGateways['steps']['attachments']>>,
  ): Promise<StepVerification['slots']> {
    const views = await this.files.views(attached.map((a) => a.fileId));
    return ATTACHMENT_TYPES.flatMap((slot) => {
      const files = attached
        .filter((a) => a.slot === slot)
        .flatMap((a) => views.filter((v) => v.id === a.fileId));
      return files.length > 0 ? [{ slot, files }] : [];
    });
  }

  /** REQ-NTF-005 "Step returned": the assignee and the submitter, one notice each (DEC-155 [2]). */
  private async notifyReturned(
    gateways: EngineGateways,
    spk: EngineSpkRow,
    step: EngineStepRow,
    attemptNo: number,
    note: string,
  ): Promise<void> {
    const recipients = [
      ...new Set([step.assignedTo, step.executedBy].filter((id): id is number => id !== null)),
    ];
    if (recipients.length === 0) return;
    await gateways.notifications.send(recipients, {
      kind: 'Step',
      title: `${spk.spkNumber} step ${step.sequenceNo} was returned`,
      body: `${step.moduleName}: ${note}`,
      linkRecord: `/spk/${spk.id}/steps/${step.id}`,
      dedupeKey: `spk:${spk.id}:step:${step.id}:returned:a${attemptNo}`,
    });
  }
}
