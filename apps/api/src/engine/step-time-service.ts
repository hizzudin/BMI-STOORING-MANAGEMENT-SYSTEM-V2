import {
  START_EARLIER_LABELS,
  STEP_MACHINE,
  stepState,
  transition,
  type StepAction,
  type StepPauseRequest,
  type StepResumeRequest,
  type StepStartEarlierRequest,
  type StepStartRequest,
  type StepTimeCorrectionRequest,
  type StepTimeEventsResponse,
  type StepWorkspace,
  type StepWorkspaceResponse,
} from '@bmi/shared';
import {
  ActionRefusedError,
  allowedActions,
  assertAllowed,
  NOT_ALLOWED,
  type Actor,
} from '../core/iam/actions.js';
import { runIdempotent, type IdempotentResponse } from '../core/idempotency/run-idempotent.js';
import {
  pauseConflict,
  resumeConflict,
  startConflict,
  STEP_MESSAGES,
  stepPolicies,
} from '../core/steps/step-policies.js';
import {
  attemptStartOf,
  correctionRefusal,
  startEarlierRefusal,
  stepDurations,
} from '../core/steps/step-time.js';
import { timeEventView } from '../core/steps/step-time-view.js';
import type { ClockPort } from '../ports/clock.js';
import type { EngineGateways, EngineSpkRow, EngineStepRow } from '../ports/engine.js';
import type { IdempotentRequest } from '../ports/idempotency.js';
import type { ModuleCatalog } from '../ports/registry.js';
import type { UnitOfWork } from '../ports/unit-of-work.js';
import {
  actionTime,
  assertAfterLastEvent,
  assertModuleAvailable,
  claimAudit,
  asTimeEvents,
  lockStep,
  startSpkIfActive,
  StepConflictError,
  stepItemOf,
  StepInvalidError,
  StepNotFoundError,
  stepOf,
} from './step-context.js';

type Key = Omit<IdempotentRequest, 'userId'>;
type Outcome<Body> = Promise<{ status: number; body: Body }>;

const EVENT_NOT_FOUND = 'This time event was not found.';

/**
 * TASK-204, specs/design.md 5.28: Start, Start earlier, Pause, Resume, the System Admin correction,
 * the change request pause and resume, and the first action of a module without work time
 * (REQ-ENG-012 to REQ-ENG-017, DEC-87, DEC-95, DEC-152, DEC-153). Each route action is one
 * transaction under an Idempotency-Key, with the SPK and then its steps locked; the `…In` functions
 * run on a caller's transaction, on rows it has already locked.
 */
export class StepTimeService {
  private readonly policies: ReturnType<typeof stepPolicies>;

  constructor(
    private readonly unitOfWork: UnitOfWork<EngineGateways>,
    private readonly clock: ClockPort,
    private readonly catalog: ModuleCatalog,
  ) {
    this.policies = stepPolicies(catalog.executeCapabilities());
  }

  /** The step page (DEC-152): read without a lock. */
  workspace(actor: Actor, spkId: number, stepId: number): Promise<StepWorkspace> {
    return this.unitOfWork.run(async (gateways) => {
      const spk = await gateways.steps.readSpk(spkId);
      if (!spk) throw new StepNotFoundError();
      const steps = await gateways.steps.readSteps(spkId);
      return this.workspaceOf(gateways, actor, spk, steps, stepOf(steps, stepId));
    });
  }

  start(actor: Actor, spkId: number, stepId: number, body: StepStartRequest, key: Key) {
    return this.idempotent(actor, key, (g) => this.startIn(g, actor, spkId, stepId, body, null));
  }

  startEarlier(
    actor: Actor,
    spkId: number,
    stepId: number,
    body: StepStartEarlierRequest,
    key: Key,
  ) {
    return this.idempotent(actor, key, (g) => this.startIn(g, actor, spkId, stepId, {}, body));
  }

  pause(actor: Actor, spkId: number, stepId: number, body: StepPauseRequest, key: Key) {
    return this.idempotent(actor, key, (g) =>
      this.pauseOrResumeIn(g, actor, spkId, stepId, 'pause', body),
    );
  }

  resume(actor: Actor, spkId: number, stepId: number, body: StepResumeRequest, key: Key) {
    return this.idempotent(actor, key, (g) =>
      this.pauseOrResumeIn(g, actor, spkId, stepId, 'resume', body),
    );
  }

  correct(actor: Actor, spkId: number, stepId: number, body: StepTimeCorrectionRequest, key: Key) {
    return this.idempotent(actor, key, (g) => this.correctIn(g, actor, spkId, stepId, body));
  }

  /**
   * REQ-ENG-013 (TASK-611 calls it in T8): the running step of a module that tracks work time,
   * not already paused, is paused with reason Change_Request by the System.
   */
  async pauseForChangeRequestIn(
    gateways: EngineGateways,
    spk: EngineSpkRow,
    steps: readonly EngineStepRow[],
  ): Promise<void> {
    const now = this.clock.now();
    for (const step of steps) {
      if (step.status !== 'In_Progress' || !step.tracksWorkTime || step.paused) continue;
      transition(STEP_MACHINE, stepState(step), 'Pause');
      await gateways.steps.appendTimeEvent({
        stepId: step.id,
        attemptNo: step.attemptNo,
        event: 'Pause',
        at: now,
        recordedAt: now,
        pauseReason: 'Change_Request',
        actorId: null,
      });
      await this.auditSystem(gateways, step, 'step_pause', {
        spkId: spk.id,
        reason: 'Change_Request',
      });
    }
  }

  /**
   * REQ-ENG-013 (TASK-611 calls it in T9 and T10): resumes a step only when its last event is the
   * Change_Request pause, so an executor's own pause stays.
   */
  async resumeAfterDecisionIn(
    gateways: EngineGateways,
    spk: EngineSpkRow,
    steps: readonly EngineStepRow[],
  ): Promise<void> {
    const now = this.clock.now();
    for (const step of steps) {
      if (step.status !== 'In_Progress' || !step.paused || step.pauseReason !== 'Change_Request')
        continue;
      transition(STEP_MACHINE, stepState(step), 'Resume');
      await gateways.steps.appendTimeEvent({
        stepId: step.id,
        attemptNo: step.attemptNo,
        event: 'Resume',
        at: now,
        recordedAt: now,
        actorId: null,
      });
      await this.auditSystem(gateways, step, 'step_resume', { spkId: spk.id });
    }
  }

  /**
   * REQ-ENG-017: the first save or action of a module without work time claims the step and sets
   * it In_Progress, with no Start event; a step already In_Progress is left as it is (every save
   * calls it). TASK-508 reaches it through the engine's save route (DEC-153).
   */
  async firstActionIn(
    gateways: EngineGateways,
    actor: Actor,
    spk: EngineSpkRow,
    steps: readonly EngineStepRow[],
    stepId: number,
  ): Promise<void> {
    const step = stepOf(steps, stepId);
    if (step.tracksWorkTime) throw new StepConflictError(STEP_MESSAGES.startFirst);
    if (step.status === 'In_Progress') return;
    const item = stepItemOf(spk.status, step, this.catalog);
    // The submit policy covers an Open step of such a module: state, capability, executor, assignee.
    assertAllowed(this.policies, actor, item, 'submit');
    const at = this.clock.now();
    transition(STEP_MACHINE, stepState(step), 'FirstAction');
    await gateways.steps.markInProgress(
      step.id,
      step.assignedTo === null ? { userId: actor.user.id, at } : null,
    );
    await startSpkIfActive(gateways, spk, actor, at);
    await gateways.audit.write({
      entity: 'spk_assignment',
      entityId: step.id,
      action: 'step_first_action',
      before: { status: step.status },
      after: { status: 'In_Progress', ...claimAudit(step, actor) },
      userId: actor.user.id,
      userRole: actor.user.role,
    });
  }

  private idempotent<Body>(
    actor: Actor,
    key: Key,
    work: (gateways: EngineGateways) => Outcome<Body>,
  ): Promise<IdempotentResponse> {
    return runIdempotent(this.unitOfWork, { ...key, userId: actor.user.id }, work);
  }

  private role(actor: Actor, action: StepAction) {
    const role = actor.user.role;
    if (!role) throw new ActionRefusedError(action, NOT_ALLOWED);
    return role;
  }

  /** REQ-ENG-012 Start, REQ-ENG-014 Start earlier (`earlier` set), REQ-ENG-016 offline and workshop. */
  private async startIn(
    gateways: EngineGateways,
    actor: Actor,
    spkId: number,
    stepId: number,
    body: StepStartRequest,
    earlier: StepStartEarlierRequest | null,
  ): Outcome<StepWorkspaceResponse> {
    const action: StepAction = earlier ? 'startEarlier' : 'start';
    const { spk, step } = await lockStep(gateways, spkId, stepId);
    const item = stepItemOf(spk.status, step, this.catalog);
    assertModuleAvailable(item, action);
    const conflict = startConflict(item);
    if (conflict) throw new StepConflictError(conflict);
    assertAllowed(this.policies, actor, item, action);
    const role = this.role(actor, action);

    const now = this.clock.now();
    const events = await gateways.steps.stepEvents(step.id);
    const attemptStart =
      attemptStartOf(asTimeEvents(events), step.attemptNo) ?? step.openedAt ?? now;
    const onBehalfOf = earlier?.onBehalfOf ?? body.onBehalfOf;
    let time = actionTime(body, now);
    if (earlier) {
      const startedAt = new Date(earlier.startedAt);
      const refusal = startEarlierRefusal(startedAt, attemptStart, now);
      if (refusal) throw new StepInvalidError(refusal);
      time = { at: startedAt, clockFlag: false, deviceNow: null };
    } else {
      assertAfterLastEvent(events, time.at);
    }

    transition(STEP_MACHINE, stepState(step), earlier ? 'StartEarlier' : 'Start');
    await gateways.steps.markStarted(step.id, {
      at: time.at,
      entered: earlier !== null,
      claim: step.assignedTo === null ? { userId: actor.user.id, at: time.at } : null,
    });
    await gateways.steps.appendTimeEvent({
      stepId: step.id,
      attemptNo: step.attemptNo,
      event: 'Start',
      at: time.at,
      recordedAt: now,
      enteredLate: earlier !== null,
      clockFlag: time.clockFlag,
      actorId: actor.user.id,
      ...(earlier ? { note: START_EARLIER_LABELS[earlier.reason] } : {}),
      ...(onBehalfOf ? { onBehalfOf } : {}),
    });
    await startSpkIfActive(gateways, spk, actor, time.at);
    await gateways.audit.write({
      entity: 'spk_assignment',
      entityId: step.id,
      action: earlier ? 'step_start_earlier' : 'step_start',
      before: { status: step.status },
      after: {
        status: 'In_Progress',
        ...this.timeAudit(time, now, onBehalfOf),
        ...claimAudit(step, actor),
      },
      ...(earlier ? { reason: START_EARLIER_LABELS[earlier.reason] } : {}),
      userId: actor.user.id,
      userRole: role,
    });
    return this.respondIn(gateways, actor, spkId, stepId);
  }

  /** REQ-ENG-013: Pause with a reason, or Resume; the stored status stays In_Progress. */
  private async pauseOrResumeIn(
    gateways: EngineGateways,
    actor: Actor,
    spkId: number,
    stepId: number,
    action: 'pause' | 'resume',
    body: StepPauseRequest | StepResumeRequest,
  ): Outcome<StepWorkspaceResponse> {
    const { spk, step } = await lockStep(gateways, spkId, stepId);
    const item = stepItemOf(spk.status, step, this.catalog);
    assertModuleAvailable(item, action);
    const conflict = action === 'pause' ? pauseConflict(item) : resumeConflict(item);
    if (conflict) throw new StepConflictError(conflict);
    assertAllowed(this.policies, actor, item, action);
    const role = this.role(actor, action);

    const now = this.clock.now();
    const time = actionTime(body, now);
    assertAfterLastEvent(await gateways.steps.stepEvents(step.id), time.at);
    transition(STEP_MACHINE, stepState(step), action === 'pause' ? 'Pause' : 'Resume');
    // DEC-157 [6]: a Pause or Resume of an unassigned step claims it at the action's time.
    if (step.assignedTo === null) {
      await gateways.steps.claim(step.id, { userId: actor.user.id, at: time.at });
    }
    const pause = action === 'pause' ? (body as StepPauseRequest) : null;
    const note = pause?.note?.trim();
    await gateways.steps.appendTimeEvent({
      stepId: step.id,
      attemptNo: step.attemptNo,
      event: action === 'pause' ? 'Pause' : 'Resume',
      at: time.at,
      recordedAt: now,
      clockFlag: time.clockFlag,
      actorId: actor.user.id,
      ...(pause ? { pauseReason: pause.reason } : {}),
      ...(note ? { note } : {}),
      ...(body.onBehalfOf ? { onBehalfOf: body.onBehalfOf } : {}),
    });
    await gateways.audit.write({
      entity: 'spk_assignment',
      entityId: step.id,
      action: action === 'pause' ? 'step_pause' : 'step_resume',
      before: { paused: action !== 'pause' },
      after: {
        paused: action === 'pause',
        ...(pause ? { pauseReason: pause.reason, note: note ?? null } : {}),
        ...this.timeAudit(time, now, body.onBehalfOf),
        ...claimAudit(step, actor),
      },
      userId: actor.user.id,
      userRole: role,
    });
    return this.respondIn(gateways, actor, spkId, stepId);
  }

  /** REQ-ENG-014, DEC-152, DEC-153: one correction row; the event itself never changes. */
  private async correctIn(
    gateways: EngineGateways,
    actor: Actor,
    spkId: number,
    stepId: number,
    body: StepTimeCorrectionRequest,
  ): Outcome<StepTimeEventsResponse> {
    const { spk, step } = await lockStep(gateways, spkId, stepId);
    const item = stepItemOf(spk.status, step, this.catalog);
    assertAllowed(this.policies, actor, item, 'correctTime');
    const role = this.role(actor, 'correctTime');

    const now = this.clock.now();
    const events = await gateways.steps.stepEvents(step.id);
    const event = events.find((candidate) => candidate.id === body.eventId);
    if (!event) throw new StepNotFoundError(EVENT_NOT_FOUND);
    const newAt = new Date(body.newAt);
    const sequence = asTimeEvents(events);
    const refusal = correctionRefusal(
      { id: event.id, attemptNo: event.attemptNo, event: event.event, at: event.at },
      newAt,
      sequence,
      now,
    );
    if (refusal) throw new StepInvalidError(refusal);

    await gateways.steps.appendCorrection({
      eventId: event.id,
      oldAt: event.at,
      newAt,
      reason: body.reason,
      correctedBy: actor.user.id,
      correctedAt: now,
    });
    // DEC-153: the step's own columns follow; spks.started_at and the next step's opening never do.
    if (event.attemptNo === step.attemptNo && event.event === 'Start') {
      await gateways.steps.setStartedAt(step.id, newAt);
    }
    if (event.attemptNo === step.attemptNo && event.event === 'Submit') {
      await gateways.steps.setSubmittedAt(step.id, newAt);
    }
    const corrected = sequence.map((e) => (e.id === event.id ? { ...e, at: newAt } : e));
    // Review: only a submitted current attempt is counted, never a running figure; a running
    // attempt is counted at its own Submit.
    const submitted = corrected.some((e) => e.event === 'Submit' && e.attemptNo === step.attemptNo);
    if (step.tracksWorkTime && submitted) {
      const durations = stepDurations(corrected, now);
      await gateways.steps.cacheTimes(step.id, durations.workedSeconds, durations.pausedSeconds);
    }
    await gateways.audit.write({
      entity: 'spk_assignment',
      entityId: step.id,
      action: 'step_time_correct',
      before: { event: event.event, attempt: event.attemptNo, at: event.at.toISOString() },
      after: { event: event.event, attempt: event.attemptNo, at: newAt.toISOString() },
      reason: body.reason,
      userId: actor.user.id,
      userRole: role,
    });

    const after = await gateways.steps.stepEvents(step.id);
    const stepCorrectable = allowedActions(this.policies, actor, item).includes('correctTime');
    return {
      status: 200,
      body: {
        timeEvents: after.map((e) =>
          timeEventView(e, { sequenceNo: step.sequenceNo, name: step.moduleName }, stepCorrectable),
        ),
      },
    };
  }

  /** The step page after an action, on the caller's transaction (TASK-206 release reuses it). */
  async respondIn(
    gateways: EngineGateways,
    actor: Actor,
    spkId: number,
    stepId: number,
  ): Outcome<StepWorkspaceResponse> {
    // The rows are already locked by this transaction; read them again after the writes.
    const spk = await gateways.steps.lockSpk(spkId);
    if (!spk) throw new StepNotFoundError();
    const steps = await gateways.steps.lockSteps(spkId);
    const workspace = await this.workspaceOf(gateways, actor, spk, steps, stepOf(steps, stepId));
    return { status: 200, body: { workspace } };
  }

  private async workspaceOf(
    gateways: EngineGateways,
    actor: Actor,
    spk: EngineSpkRow,
    steps: readonly EngineStepRow[],
    step: EngineStepRow,
  ): Promise<StepWorkspace> {
    const stored = await gateways.steps.stepEvents(step.id);
    const events = asTimeEvents(stored);
    const item = stepItemOf(spk.status, step, this.catalog);
    const previous = steps.find((s) => s.sequenceNo === step.sequenceNo - 1);
    // StepReturned (DEC-154): the Return that began the current attempt, until it is submitted.
    const returnEvent =
      step.status === 'Open' || step.status === 'In_Progress'
        ? stored.find((e) => e.event === 'Return' && e.attemptNo === step.attemptNo)
        : undefined;
    return {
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
        executorRoles: step.executorRoles,
        assignee:
          step.assignedTo === null
            ? null
            : { name: step.assigneeName ?? '', role: step.assigneeRole },
        tracksWorkTime: step.tracksWorkTime,
        icon: step.moduleIcon,
        attemptNo: step.attemptNo,
        attemptStart:
          (attemptStartOf(events, step.attemptNo) ?? step.openedAt)?.toISOString() ?? null,
        startedAt: step.startedAt?.toISOString() ?? null,
        startEntered: step.startEntered,
        paused:
          step.paused && step.pausedAt && step.pauseReason
            ? { at: step.pausedAt.toISOString(), reason: step.pauseReason, note: step.pauseNote }
            : null,
        verifierRole: step.verifierRole,
        previous: previous ? { sequenceNo: previous.sequenceNo, name: previous.moduleName } : null,
        returned: returnEvent
          ? {
              by: returnEvent.actor ?? { name: '', role: null },
              at: returnEvent.at.toISOString(),
              note: returnEvent.note ?? '',
            }
          : null,
      },
      serverNow: this.clock.now().toISOString(),
      allowedActions: allowedActions(this.policies, actor, item),
    };
  }

  /** REQ-ENG-016, DEC-153 review 19: the times of the action in its audit record. */
  private timeAudit(time: ReturnType<typeof actionTime>, now: Date, onBehalfOf?: string) {
    return {
      at: time.at.toISOString(),
      recordedAt: now.toISOString(),
      deviceNow: time.deviceNow?.toISOString() ?? null,
      clockFlag: time.clockFlag,
      onBehalfOf: onBehalfOf ?? null,
    };
  }

  private auditSystem(
    gateways: EngineGateways,
    step: EngineStepRow,
    action: 'step_pause' | 'step_resume',
    after: Record<string, unknown>,
  ): Promise<number> {
    return gateways.audit.write({
      entity: 'spk_assignment',
      entityId: step.id,
      action,
      before: { paused: action === 'step_resume' },
      after: { paused: action === 'step_pause', ...after },
      userId: null,
      userRole: null,
    });
  }
}
