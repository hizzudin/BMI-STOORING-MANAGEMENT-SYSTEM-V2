import type { PermissionCode, Role, SessionUser } from '@bmi/shared';
import { describe, expect, it } from 'vitest';
import { allowedActions, refusalOf, type Actor } from '../iam/actions.js';
import {
  assignConflict,
  pauseConflict,
  releaseConflict,
  resumeConflict,
  startConflict,
  STEP_MESSAGES,
  stepPolicies,
  submitConflict,
  verifyConflict,
  type StepItem,
} from './step-policies.js';

const actor = (codes: PermissionCode[], role: Role = 'Mechanic', id = 7): Actor => ({
  user: { id, role } as SessionUser,
  capabilities: new Set(codes),
  systemMode: 'Live',
});

const step = (change: Partial<StepItem> = {}): StepItem => ({
  spkStatus: 'Active',
  module: 'Any_Module',
  status: 'Open',
  executorRoles: ['Mechanic'],
  executeCapability: 'mechanic.execute',
  tracksWorkTime: true,
  paused: false,
  hasTimeEvents: false,
  assignedTo: null,
  assigneeName: null,
  executedBy: null,
  ...change,
});

const policies = stepPolicies(['mechanic.execute']);
const mechanic = actor(['mechanic.execute']);
const listed = (item: StepItem, who: Actor = mechanic) => allowedActions(policies, who, item);

describe('TASK-203 step policies from the module catalog (REQ-REG-006, REQ-ENG-003, DEC-148)', () => {
  it('REQ-REG-006 a step whose module has no code is refused "The module of this step is not available yet."', () => {
    expect(refusalOf(policies, mechanic, step({ executeCapability: null }), 'start')).toBe(
      'The module of this step is not available yet.',
    );
  });

  it('REQ-ENG-003 the policy takes its L1 codes from the catalog', () => {
    expect(policies.submit.anyOf).toEqual(['mechanic.execute']);
    expect(refusalOf(policies, actor(['stock.issue']), step(), 'start')).toBe(
      'You do not have permission to do this.',
    );
    expect(refusalOf(policies, mechanic, step(), 'start')).toBeNull();
  });
});

describe('TASK-204 step time policies (REQ-ENG-012 to REQ-ENG-017, DEC-152, DEC-153)', () => {
  it('REQ-ENG-012 an Open tracked step offers Start and Start earlier, not Submit', () => {
    expect(listed(step())).toEqual(['start', 'startEarlier']);
    expect(submitConflict(step())).toBe('Press Start before you submit this step.');
  });

  it('REQ-ENG-013 a running step offers Pause and Submit; a paused one only Resume', () => {
    expect(listed(step({ status: 'In_Progress' }))).toEqual(['submit', 'pause']);
    expect(listed(step({ status: 'In_Progress', paused: true }))).toEqual(['resume']);
    expect(submitConflict(step({ status: 'In_Progress', paused: true }))).toBe(
      'Resume the step before you submit it.',
    );
  });

  it('REQ-ENG-013 the conflict sentences of start, pause and resume', () => {
    expect(startConflict(step({ status: 'In_Progress' }))).toBe('This step is already started.');
    expect(pauseConflict(step({ status: 'In_Progress', paused: true }))).toBe(
      'This step is already paused.',
    );
    expect(pauseConflict(step())).toBe(STEP_MESSAGES.notStarted);
    expect(resumeConflict(step({ status: 'In_Progress' }))).toBe('This step is not paused.');
    expect(startConflict(step({ status: 'Locked' }))).toBe(STEP_MESSAGES.notOpen);
    expect(resumeConflict(step({ status: 'In_Progress', paused: true }))).toBeNull();
  });

  it('REQ-ENG-017 a module without work time offers no start or pause and submits from Open', () => {
    const untracked = step({ tracksWorkTime: false });
    expect(listed(untracked)).toEqual(['submit']);
    expect(startConflict(untracked)).toBe(STEP_MESSAGES.noWorkTime);
    expect(pauseConflict(untracked)).toBe(STEP_MESSAGES.noWorkTime);
    expect(listed(step({ tracksWorkTime: false, status: 'In_Progress' }))).toEqual(['submit']);
  });

  it('T8 Pending_Amendment refuses start, pause and resume', () => {
    expect(listed(step({ spkStatus: 'Pending_Amendment' }))).toEqual([]);
    expect(startConflict(step({ spkStatus: 'Pending_Amendment' }))).toBe(
      STEP_MESSAGES.spkNotRunning,
    );
    expect(
      listed(step({ spkStatus: 'Pending_Amendment', status: 'In_Progress', paused: true })),
    ).toEqual([]);
  });

  it('DEC-153 another executor is refused on an assigned step, the assignee and the System Admin pass', () => {
    const assigned = step({ assignedTo: 3, assigneeName: 'Agus' });
    expect(refusalOf(policies, mechanic, assigned, 'start')).toBe('This step is assigned to Agus.');
    expect(listed(assigned)).toEqual([]);
    expect(listed(assigned, actor(['mechanic.execute'], 'Mechanic', 3))).toEqual([
      'start',
      'startEarlier',
      'release',
    ]);
    expect(listed(assigned, actor(['mechanic.execute'], 'System_Admin', 1))).toEqual([
      'start',
      'startEarlier',
      'release',
    ]);
  });

  it('DEC-152 correctTime needs step.correct_time and a recorded time', () => {
    const timed = step({ status: 'Submitted', hasTimeEvents: true });
    const admin = actor(['mechanic.execute', 'step.correct_time'], 'System_Admin', 1);
    expect(listed(timed, admin)).toEqual(['correctTime']);
    expect(listed(timed, actor(['mechanic.execute', 'step.verify'], 'Planner'))).toEqual([]);
    expect(refusalOf(policies, admin, step({ hasTimeEvents: false }), 'correctTime')).toBe(
      STEP_MESSAGES.noTime,
    );
    expect(
      listed(step({ spkStatus: 'Completed', status: 'Verified', hasTimeEvents: true }), admin),
    ).toEqual(['correctTime']);
  });
});

describe('TASK-205 verify and return policies (REQ-ENG-005, REQ-ENG-007, BR-03, DEC-154)', () => {
  const planner = actor(['step.verify'], 'Planner', 3);
  const submitted = (change: Partial<StepItem> = {}) =>
    step({ spkStatus: 'In_Progress', status: 'Submitted', executedBy: 7, ...change });

  it('REQ-ENG-005 verify and return refuse with 409 in Draft, Active, Pending_Amendment, Completed', () => {
    for (const spkStatus of ['Draft', 'Active', 'Pending_Amendment', 'Completed'] as const) {
      expect(verifyConflict(submitted({ spkStatus }))).toBe(
        'The steps of this SPK cannot be verified now.',
      );
      expect(listed(submitted({ spkStatus }), planner)).toEqual([]);
    }
    expect(verifyConflict(submitted({ spkStatus: 'Pending_Verification' }))).toBeNull();
  });

  it('REQ-ENG-005 a Locked, Open, In_Progress or Skipped step is not submitted', () => {
    for (const status of ['Locked', 'Open', 'In_Progress', 'Skipped'] as const) {
      expect(verifyConflict(submitted({ status }))).toBe('This step is not submitted.');
    }
  });

  it('REQ-ENG-005 a Verified step is already verified', () => {
    expect(verifyConflict(submitted({ status: 'Verified' }))).toBe(
      'This step is already verified.',
    );
  });

  it('REQ-ENG-005 a verifier may verify and return a submitted step', () => {
    expect(listed(submitted(), planner)).toEqual(['verify', 'return']);
  });

  it('REQ-ENG-007 the last submitter is refused verify while Live', () => {
    const self = actor(['step.verify'], 'System_Admin', 7);
    expect(refusalOf(policies, self, submitted(), 'verify')).toBe(
      'You submitted this step, so you cannot verify it.',
    );
    expect(listed(submitted(), self)).toEqual(['return']);
  });

  it('REQ-ENG-007 the last submitter may verify in Setup mode', () => {
    const self: Actor = { ...actor(['step.verify'], 'System_Admin', 7), systemMode: 'Setup' };
    expect(refusalOf(policies, self, submitted(), 'verify')).toBeNull();
  });

  it('REQ-ENG-005 the executor may return its own step', () => {
    const own = actor(['step.verify', 'mechanic.execute'], 'Mechanic', 7);
    expect(refusalOf(policies, own, submitted(), 'return')).toBeNull();
  });

  it('REQ-ENG-005 without step.verify both are refused', () => {
    expect(refusalOf(policies, mechanic, submitted(), 'verify')).toBe(
      'You do not have permission to do this.',
    );
    expect(refusalOf(policies, mechanic, submitted(), 'return')).toBe(
      'You do not have permission to do this.',
    );
  });
});

describe('TASK-206 assign and release policies (REQ-ENG-011, DEC-156, DEC-157)', () => {
  const planner = actor(['step.assign'], 'Planner', 2);
  const admin = actor(['step.assign', 'mechanic.execute'], 'System_Admin', 1);
  const held = (change: Partial<StepItem> = {}) =>
    step({ assignedTo: 7, assigneeName: 'Agus', ...change });

  it('DEC-156 a Locked, Open or In_Progress step may be assigned while the SPK runs', () => {
    for (const status of ['Locked', 'Open', 'In_Progress'] as const) {
      for (const spkStatus of ['Active', 'In_Progress'] as const) {
        expect(assignConflict(step({ status, spkStatus }))).toBeNull();
        expect(listed(step({ status, spkStatus }), planner)).toContain('assign');
      }
    }
  });

  it('DEC-156 assign refuses 409 in any other SPK state, Pending_Amendment included', () => {
    for (const spkStatus of [
      'Draft',
      'Pending_Approval',
      'Rejected',
      'Pending_Amendment',
      'Pending_Verification',
      'Completed',
      'Cancelled',
    ] as const) {
      expect(assignConflict(step({ spkStatus }))).toBe(
        'The steps of this SPK cannot be assigned now.',
      );
    }
  });

  it('DEC-156 a Submitted, Verified or Skipped step can no longer be assigned', () => {
    for (const status of ['Submitted', 'Verified', 'Skipped'] as const) {
      expect(assignConflict(step({ spkStatus: 'In_Progress', status }))).toBe(
        'This step can no longer be assigned.',
      );
    }
  });

  it('DEC-156 assign needs step.assign; a step whose module has no code may still be assigned', () => {
    expect(refusalOf(policies, mechanic, step(), 'assign')).toBe(
      'You do not have permission to do this.',
    );
    expect(refusalOf(policies, planner, step({ executeCapability: null }), 'assign')).toBeNull();
  });

  it('DEC-156 the holder releases an Open step or a paused one', () => {
    expect(refusalOf(policies, mechanic, held(), 'release')).toBeNull();
    expect(
      refusalOf(policies, mechanic, held({ status: 'In_Progress', paused: true }), 'release'),
    ).toBeNull();
  });

  it('DEC-156 a running tracked step is paused before it is released', () => {
    expect(releaseConflict(held({ status: 'In_Progress' }))).toBe(
      'Pause the step before you release it.',
    );
    expect(listed(held({ status: 'In_Progress' }))).not.toContain('release');
  });

  it('DEC-157 [1] a running step of a module without work time may be released', () => {
    expect(releaseConflict(held({ status: 'In_Progress', tracksWorkTime: false }))).toBeNull();
  });

  it('DEC-156 an unassigned step is not released', () => {
    expect(releaseConflict(step())).toBe('This step is not assigned.');
  });

  it('DEC-156 a done step can no longer be released; Pending_Amendment refuses with its sentence', () => {
    expect(releaseConflict(held({ spkStatus: 'In_Progress', status: 'Submitted' }))).toBe(
      'This step can no longer be released.',
    );
    expect(releaseConflict(held({ status: 'Locked' }))).toBe(
      'This step can no longer be released.',
    );
    expect(releaseConflict(held({ spkStatus: 'Pending_Amendment' }))).toBe(
      'The steps of this SPK cannot be released now.',
    );
  });

  it('DEC-156 another executor is refused 403; the System Admin releases any held step', () => {
    expect(refusalOf(policies, actor(['mechanic.execute'], 'Mechanic', 8), held(), 'release')).toBe(
      'Only the assignee of this step may release it.',
    );
    expect(refusalOf(policies, admin, held(), 'release')).toBeNull();
  });
});
