import {
  passesAssigneeCheck,
  passesExecutorCheck,
  type AsgStatus,
  type PermissionCode,
  type Role,
  type SpkStatus,
  type StepAction,
} from '@bmi/shared';
import { NOT_ALLOWED, notOwnWork, type Policies, type Rule } from '../iam/actions.js';

/** One step of an SPK, as the step policies judge it. */
export interface StepItem {
  spkStatus: SpkStatus;
  module: string;
  status: AsgStatus;
  executorRoles: readonly Role[];
  /** DEC-148: from the module catalog; null when the row has no module in code. */
  executeCapability: PermissionCode | null;
  /** DEC-95: the step's `assignment_modules.tracks_work_time`. */
  tracksWorkTime: boolean;
  /** DEC-87: the last Pause or Resume of the current attempt is a Pause. */
  paused: boolean;
  /** At least one Start, Pause, Resume or Submit event, so there is a time to correct. */
  hasTimeEvents: boolean;
  /** REQ-ENG-011, DEC-153: the claimed or named executor. */
  assignedTo: number | null;
  assigneeName: string | null;
  /** BR-03, DEC-154: the submitter of the last submitted attempt. */
  executedBy: number | null;
}

export const STEP_MESSAGES = {
  notExecutor: 'Only an executor of this step may submit it.',
  alreadySubmitted: 'This step is already submitted.',
  notOpen: 'This step is not open yet.',
  spkNotRunning: 'The steps of this SPK cannot be submitted now.',
  pendingFile: 'Wait until every file is ready.',
  fileNotUsable: 'A file of this step cannot be used here.',
  stepNotFound: 'This step was not found.',
  moduleNotAvailable: 'The module of this step is not available yet.',
  startFirst: 'Press Start before you submit this step.',
  resumeFirst: 'Resume the step before you submit it.',
  alreadyStarted: 'This step is already started.',
  alreadyPaused: 'This step is already paused.',
  notPaused: 'This step is not paused.',
  notStarted: 'This step is not started yet.',
  noWorkTime: 'This step does not track work time.',
  noTime: 'This step has no recorded time to correct.',
  notVerifiable: 'The steps of this SPK cannot be verified now.',
  alreadyVerified: 'This step is already verified.',
  notSubmitted: 'This step is not submitted.',
  ownSubmit: 'You submitted this step, so you cannot verify it.',
} as const;

/** T7 to T11, T8: steps are acted on only while the SPK runs; Pending_Amendment freezes them. */
export const SUBMITTABLE_SPK: readonly SpkStatus[] = ['Active', 'In_Progress'];
/** SM-STEP, DEC-146: the stored states a step may be submitted from (the policy narrows Open). */
export const SUBMITTABLE_STEP: readonly AsgStatus[] = ['Open', 'In_Progress'];

const DONE: readonly AsgStatus[] = ['Submitted', 'Verified', 'Skipped'];

/**
 * The state conflicts (HTTP 409, DEC-153 review 5): each is checked before `assertAllowed` and is
 * also the first rule of its action, so `allowedActions` equals what the server accepts.
 */
export function submitConflict(item: StepItem): string | null {
  if (!SUBMITTABLE_SPK.includes(item.spkStatus)) return STEP_MESSAGES.spkNotRunning;
  if (item.status === 'Submitted' || item.status === 'Verified')
    return STEP_MESSAGES.alreadySubmitted;
  if (!SUBMITTABLE_STEP.includes(item.status)) return STEP_MESSAGES.notOpen;
  // DEC-152: a step that tracks work time is submitted only after Start, and never while paused.
  if (item.status === 'Open' && item.tracksWorkTime) return STEP_MESSAGES.startFirst;
  if (item.paused) return STEP_MESSAGES.resumeFirst;
  return null;
}

export function startConflict(item: StepItem): string | null {
  if (!SUBMITTABLE_SPK.includes(item.spkStatus)) return STEP_MESSAGES.spkNotRunning;
  if (!item.tracksWorkTime) return STEP_MESSAGES.noWorkTime;
  if (item.status === 'In_Progress' || DONE.includes(item.status))
    return STEP_MESSAGES.alreadyStarted;
  if (item.status !== 'Open') return STEP_MESSAGES.notOpen;
  return null;
}

export function pauseConflict(item: StepItem): string | null {
  if (!SUBMITTABLE_SPK.includes(item.spkStatus)) return STEP_MESSAGES.spkNotRunning;
  if (!item.tracksWorkTime) return STEP_MESSAGES.noWorkTime;
  if (item.status !== 'In_Progress') return STEP_MESSAGES.notStarted;
  if (item.paused) return STEP_MESSAGES.alreadyPaused;
  return null;
}

export function resumeConflict(item: StepItem): string | null {
  if (!SUBMITTABLE_SPK.includes(item.spkStatus)) return STEP_MESSAGES.spkNotRunning;
  if (item.status !== 'In_Progress' || !item.paused) return STEP_MESSAGES.notPaused;
  return null;
}

/** DEC-154: a submitted step is verified or returned while the SPK runs or awaits verification. */
export const VERIFIABLE_SPK: readonly SpkStatus[] = ['In_Progress', 'Pending_Verification'];

/** REQ-ENG-005, DEC-154: the conflict of verify and return (409). */
export function verifyConflict(item: StepItem): string | null {
  if (!VERIFIABLE_SPK.includes(item.spkStatus)) return STEP_MESSAGES.notVerifiable;
  if (item.status === 'Verified') return STEP_MESSAGES.alreadyVerified;
  if (item.status !== 'Submitted') return STEP_MESSAGES.notSubmitted;
  return null;
}

/** The conflict of each execute action, for the service to answer 409. */
export const STEP_CONFLICTS = {
  submit: submitConflict,
  start: startConflict,
  startEarlier: startConflict,
  pause: pauseConflict,
  resume: resumeConflict,
  verify: verifyConflict,
  return: verifyConflict,
} as const satisfies Partial<Record<StepAction, (item: StepItem) => string | null>>;

/** L1 of REQ-ENG-003: the execute capability the step's own module declares (DEC-148). */
const holdsModuleCapability: Rule<StepItem> = (actor, item) => {
  if (!item.executeCapability) return STEP_MESSAGES.moduleNotAvailable;
  return actor.capabilities.has(item.executeCapability) ? null : NOT_ALLOWED;
};

/** L2 of REQ-ENG-003: one of the step's executor roles, or the System Admin (RL-3, DEC-08). */
const isExecutor: Rule<StepItem> = (actor, item) =>
  passesExecutorCheck(actor.user.role, item.executorRoles) ? null : STEP_MESSAGES.notExecutor;

/** DEC-153: a claimed or assigned step is acted on by its assignee (the System Admin passes). */
const isAssignee: Rule<StepItem> = (actor, item) =>
  passesAssigneeCheck(actor.user.role, actor.user.id, item.assignedTo)
    ? null
    : `This step is assigned to ${item.assigneeName ?? 'another user'}.`;

const hasTime: Rule<StepItem> = (_actor, item) =>
  item.hasTimeEvents ? null : STEP_MESSAGES.noTime;

const asRule =
  (conflict: (item: StepItem) => string | null): Rule<StepItem> =>
  (_actor, item) =>
    conflict(item);

/**
 * DEC-93: the step actions; the same table builds SPKDetail's and the step page's `allowedActions`
 * and checks the routes. `executeCodes` is the union of the registered modules' execute
 * capabilities (DEC-149), the same codes the routes' guard asks for.
 */
export function stepPolicies(
  executeCodes: readonly PermissionCode[],
): Policies<StepItem, StepAction> {
  const execute = (conflict: (item: StepItem) => string | null) => ({
    anyOf: executeCodes,
    rules: [asRule(conflict), holdsModuleCapability, isExecutor, isAssignee],
  });
  return {
    submit: execute(submitConflict),
    start: execute(startConflict),
    startEarlier: execute(startConflict),
    pause: execute(pauseConflict),
    resume: execute(resumeConflict),
    correctTime: { anyOf: ['step.correct_time'], rules: [hasTime] },
    // BR-03, REQ-ENG-007, DEC-154: never the last submitter, except in Setup mode.
    verify: {
      anyOf: ['step.verify'],
      rules: [
        asRule(verifyConflict),
        notOwnWork((item) => item.executedBy, STEP_MESSAGES.ownSubmit),
      ],
    },
    // DEC-154: the executor may return its own step.
    return: { anyOf: ['step.verify'], rules: [asRule(verifyConflict)] },
  };
}
