import { SPK_MACHINE, transition, type SpkDetailStep, type SpkStatus } from '@bmi/shared';
import { ActionRefusedError, allowedActions, type Actor } from '../core/iam/actions.js';
import { STEP_MESSAGES, stepPolicies, type StepItem } from '../core/steps/step-policies.js';
import { clockFlag, STEP_TIME_MESSAGES, type TimeEvent } from '../core/steps/step-time.js';
import type {
  EngineFileRow,
  EngineGateways,
  EngineSpkRow,
  EngineStepRow,
  StoredTimeEvent,
} from '../ports/engine.js';
import type { ModuleCatalog } from '../ports/registry.js';

/**
 * TASK-202 and TASK-204 (specs/design.md 5.25, 5.28): what every step action shares: the errors,
 * the one lock order (SPK, then its steps), the step as its policies judge it, the effective time
 * of an action and T7.
 */

/** HTTP 404. */
export class StepNotFoundError extends Error {
  constructor(message: string = STEP_MESSAGES.stepNotFound) {
    super(message);
    this.name = 'StepNotFoundError';
  }
}

/** HTTP 409: the state of the SPK, the step or a file does not allow the action now. */
export class StepConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StepConflictError';
  }
}

/** HTTP 400: the action names a file or a time it may not use. */
export class StepInvalidError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StepInvalidError';
  }
}

/** DEC-139: a file that failed for good; its uploader is told after the rollback. */
export class FailedFileError extends StepInvalidError {
  constructor(
    readonly file: EngineFileRow,
    sentence: string,
  ) {
    super(sentence);
    this.name = 'FailedFileError';
  }
}

export interface LockedStep {
  spk: EngineSpkRow;
  steps: EngineStepRow[];
  step: EngineStepRow;
}

/** The SPK, then its steps, held for update (DEC-153 review 4: every time log writer does this). */
export async function lockStep(
  gateways: EngineGateways,
  spkId: number,
  stepId: number,
): Promise<LockedStep> {
  const spk = await gateways.steps.lockSpk(spkId);
  if (!spk) throw new StepNotFoundError();
  const steps = await gateways.steps.lockSteps(spkId);
  return { spk, steps, step: stepOf(steps, stepId) };
}

export function stepOf(steps: readonly EngineStepRow[], stepId: number): EngineStepRow {
  const step = steps.find((candidate) => candidate.id === stepId);
  if (!step) throw new StepNotFoundError();
  return step;
}

/** The step as the policy table of core/steps judges it (DEC-93). */
export function stepItemOf(
  spkStatus: SpkStatus,
  step: EngineStepRow,
  catalog: ModuleCatalog,
): StepItem {
  return {
    spkStatus,
    module: step.module,
    status: step.status,
    executorRoles: step.executorRoles,
    executeCapability: catalog.executeCapabilityOf(step.module),
    tracksWorkTime: step.tracksWorkTime,
    paused: step.paused,
    hasTimeEvents: step.hasTimeEvents,
    assignedTo: step.assignedTo,
    assigneeName: step.assigneeName,
    executedBy: step.executedBy,
  };
}

/**
 * DEC-157 [6]: the claim an action makes of an unassigned step, for the `after` of its audit
 * record; nothing when the step already had an assignee.
 */
export function claimAudit(
  step: EngineStepRow,
  actor: Actor,
): { assignedTo?: { before: null; after: { id: number; name: string } } } {
  if (step.assignedTo !== null) return {};
  return { assignedTo: { before: null, after: { id: actor.user.id, name: actor.user.name } } };
}

/** The SPK detail's step list item after a step action (DEC-155 [8], DEC-157 [14]). */
export function spkDetailStepOf(
  policies: ReturnType<typeof stepPolicies>,
  catalog: ModuleCatalog,
  actor: Actor,
  spkStatus: SpkStatus,
  step: EngineStepRow,
  stamps: Pick<SpkDetailStep, 'verifiedBy' | 'selfVerified'> & {
    submittedAt: Date | null;
    verifiedAt: Date | null;
  },
): SpkDetailStep {
  const item = stepItemOf(spkStatus, step, catalog);
  return {
    id: step.id,
    sequenceNo: step.sequenceNo,
    name: step.moduleName,
    status: step.status,
    executorRoles: step.executorRoles,
    assignee:
      step.assignedTo === null ? null : { name: step.assigneeName ?? '', role: step.assigneeRole },
    openedAt: step.openedAt?.toISOString() ?? null,
    submittedAt: stamps.submittedAt?.toISOString() ?? null,
    verifiedAt: stamps.verifiedAt?.toISOString() ?? null,
    verifiedBy: stamps.verifiedBy,
    selfVerified: stamps.selfVerified,
    returnCount: step.attemptNo - 1,
    returned: step.attemptNo > 1 && (step.status === 'Open' || step.status === 'In_Progress'),
    icon: step.moduleIcon,
    allowedActions: allowedActions(policies, actor, item),
  };
}

/** DEC-148: a step whose module has no code is refused before any state check (HTTP 403). */
export function assertModuleAvailable(item: StepItem, action: string): void {
  if (!item.executeCapability)
    throw new ActionRefusedError(action, STEP_MESSAGES.moduleNotAvailable);
}

export const asTimeEvents = (events: readonly StoredTimeEvent[]): TimeEvent[] =>
  events.map((e) => ({ id: e.id, attemptNo: e.attemptNo, event: e.event, at: e.at }));

export interface ActionTime {
  /** The effective time: server now, or the phone time of an offline action, never after now. */
  at: Date;
  clockFlag: boolean;
  deviceNow: Date | null;
}

/**
 * REQ-ENG-016, DEC-153 (review 1, 2): an offline action keeps its phone time; a time in the future
 * is stored as now and flagged; the flag compares the phone clock with the server's.
 */
export function actionTime(
  body: { at?: string | undefined; deviceNow?: string | undefined },
  now: Date,
): ActionTime {
  if (body.at === undefined || body.deviceNow === undefined) {
    return { at: now, clockFlag: false, deviceNow: null };
  }
  const at = new Date(body.at);
  const deviceNow = new Date(body.deviceNow);
  const future = at.getTime() > now.getTime();
  return { at: future ? now : at, clockFlag: future || clockFlag(deviceNow, now), deviceNow };
}

/** An action never goes before the step's last event (by id) or its attempt start (HTTP 400). */
export function assertAfterLastEvent(events: readonly StoredTimeEvent[], at: Date): void {
  const last = events.reduce<StoredTimeEvent | null>(
    (latest, e) => (!latest || e.id > latest.id ? e : latest),
    null,
  );
  if (last && at.getTime() < last.at.getTime()) {
    throw new StepInvalidError(STEP_TIME_MESSAGES.beforeLastEvent);
  }
}

/**
 * T7 in one place (DEC-152, DEC-153 review 14): an Active SPK becomes In_Progress with
 * `started_at` at the first Start, first action or untracked submit, with its version and audit.
 */
export async function startSpkIfActive(
  gateways: EngineGateways,
  spk: EngineSpkRow,
  actor: Actor,
  at: Date,
): Promise<{ status: SpkStatus; version: number }> {
  if (spk.status !== 'Active') return { status: spk.status, version: spk.version };
  const to = transition(SPK_MACHINE, spk.status, 'FirstStepStarted').to;
  await gateways.steps.moveSpk(spk.id, spk.version, to, at);
  await gateways.audit.write({
    entity: 'spk',
    entityId: spk.id,
    action: 'start',
    before: { status: spk.status },
    after: { status: to },
    userId: actor.user.id,
    userRole: actor.user.role,
  });
  return { status: to, version: spk.version + 1 };
}
