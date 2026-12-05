import { currentStepOf, formatTimeWib, type SpkDetailStep } from '@bmi/shared';
import { Button } from '../kit/Button';
import { StatusPill } from '../kit/StatusPill';
import { personText, roleText, STEP_TONES, statusText } from './spk-format';

const DONE = ['Verified', 'Skipped'];
const time = (iso: string) => formatTimeWib(new Date(iso));

/** ui.md 7.5 StepTracker: every step in order; the current one (DEC-147) is marked. */
export function StepTracker({ steps }: { steps: SpkDetailStep[] }) {
  const current = currentStepOf(steps);
  return (
    <ol className="steps" aria-label="Steps">
      {steps.map((step) => {
        const done = DONE.includes(step.status);
        const now = step === current && step.status !== 'Locked';
        return (
          <li
            key={step.id}
            className={done ? 's done' : now ? 's now' : 's'}
            aria-current={now ? 'step' : undefined}
          >
            <span className="n">{done ? <span aria-hidden="true">✓</span> : step.sequenceNo}</span>
            {step.name}
            <small>{statusText(step.status)}</small>
          </li>
        );
      })}
    </ol>
  );
}

/** What the step's time log adds to its card: the latest Return and the latest submitter. */
export interface StepCardLog {
  returnedAt: string | null;
  submittedBy: string | null;
}
const NO_LOG: StepCardLog = { returnedAt: null, submittedBy: null };

/** What has happened to the step so far, from its times (REQ-SPK-011). */
function stepLine(step: SpkDetailStep, log: StepCardLog): string {
  switch (step.status) {
    case 'Verified': {
      const submitted = step.submittedAt ? `Submitted ${time(step.submittedAt)} · ` : '';
      const by = step.verifiedBy ? ` by ${step.verifiedBy.name}` : '';
      // REQ-ENG-007: the System Admin's own step verified in Setup mode.
      const verb = step.selfVerified ? 'self-verified' : 'verified';
      return `${submitted}${verb}${by}${step.verifiedAt ? ` ${time(step.verifiedAt)}` : ''}`;
    }
    case 'Submitted':
      return step.submittedAt ? `Submitted ${time(step.submittedAt)}` : 'Submitted';
    case 'Open': {
      // REQ-ENG-015: a returned step waits since the Return; opened_at keeps the first opening.
      const since = step.returned ? (log.returnedAt ?? step.openedAt) : step.openedAt;
      const waiting = since ? `waiting to start since ${time(since)}` : 'waiting to start';
      return step.returned
        ? `Returned · ${waiting}`
        : waiting.charAt(0).toUpperCase() + waiting.slice(1);
    }
    case 'In_Progress':
      return 'In progress';
    case 'Skipped':
      return 'Skipped';
    default:
      return step.sequenceNo > 1
        ? `Opens when step ${step.sequenceNo - 1} is submitted`
        : 'Opens when the SPK is approved';
  }
}

const EXECUTE: readonly SpkDetailStep['allowedActions'][number][] = [
  'start',
  'startEarlier',
  'pause',
  'resume',
  'submit',
];

/** SPKDetailVerify (ui.md 7.4): who submitted the step and when, or who verified it. */
function verifyLine(step: SpkDetailStep, log: StepCardLog): string {
  if (step.status === 'Verified') {
    const verb = step.selfVerified ? 'Self-verified' : 'Verified';
    return step.verifiedBy ? `${verb} by ${step.verifiedBy.name}` : verb;
  }
  if (step.status === 'Submitted') {
    // BR-03: the submitter is the actor of the latest Submit event, not the assignee.
    const name = log.submittedBy ?? step.assignee?.name;
    const by = name ? ` by ${name}` : '';
    return `Submitted${by}${step.submittedAt ? ` ${time(step.submittedAt)}` : ''}`;
  }
  return stepLine(step, log);
}

/**
 * ui.md 7.5 StepCard: one card per step with who does it and its status. TASK-204 (DEC-152): Open
 * step leads to the shared step page when the step lists an execute action (DEC-93). TASK-205
 * (DEC-154): Verify and Return when the step lists them, View step on every card without Open step,
 * the pill Returned on a returned Open step (SM-STEP), and the SPKDetailVerify style. TASK-206
 * (DEC-156): Assign, or Reassign on an assigned step, when the step lists assign.
 */
export function StepCard({
  step,
  spkId,
  variant = 'detail',
  log = NO_LOG,
  onAssign,
}: {
  step: SpkDetailStep;
  spkId: number;
  variant?: 'detail' | 'verify';
  log?: StepCardLog;
  onAssign?: () => void;
}) {
  const href = `/spk/${spkId}/steps/${step.id}`;
  const open = step.allowedActions.some((action) => EXECUTE.includes(action));
  const who = step.assignee
    ? personText(step.assignee)
    : step.executorRoles.map(roleText).join(', ');
  const returned = step.returned && step.status === 'Open';
  return (
    <div className={step.status === 'Locked' ? 'stepcard locked' : 'stepcard'}>
      <span className="num">{step.sequenceNo}</span>
      <div className="grow">
        <b>{variant === 'verify' ? step.name : `${step.name} · ${who}`}</b>
        <div className="small muted">
          {variant === 'verify' ? verifyLine(step, log) : stepLine(step, log)}
        </div>
      </div>
      <StatusPill tone={returned ? 'danger' : STEP_TONES[step.status]}>
        {returned ? 'Returned' : statusText(step.status)}
      </StatusPill>
      {onAssign && step.allowedActions.includes('assign') && (
        <Button onClick={onAssign}>{step.assignee ? 'Reassign' : 'Assign'}</Button>
      )}
      {step.allowedActions.includes('verify') && (
        <a className="btn btn-secondary" href={`${href}/verify`}>
          Verify
        </a>
      )}
      {step.allowedActions.includes('return') && (
        <a className="btn btn-secondary" href={`${href}/verify?focus=note`}>
          Return
        </a>
      )}
      {open ? (
        <a className="btn btn-primary" href={href}>
          Open step
        </a>
      ) : (
        <a className="btn btn-ghost" href={href}>
          View step
        </a>
      )}
    </div>
  );
}
