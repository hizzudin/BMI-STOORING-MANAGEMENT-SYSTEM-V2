import { currentStepOf, formatTimeWib, type SpkDetailStep } from '@bmi/shared';
import { Button } from '../kit/Button';
import { ModuleIcon } from '../kit/ModuleIcon';
import { StatusPill } from '../kit/StatusPill';
import { personText, roleText } from './spk-format';
import {
  DISPLAY_TONES,
  EMPTY_STEP_CARD_LOG,
  displayStatusOf,
  displayStatusText,
  stepCardLine,
  type StepCardLog,
} from './step-card-times';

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
        const label = step.label ?? String(step.sequenceNo);
        const title = step.title?.trim() || step.name;
        return (
          <li
            key={step.id}
            className={done ? 's done' : now ? 's now' : 's'}
            aria-current={now ? 'step' : undefined}
          >
            <span className="n">{done ? <span aria-hidden="true">✓</span> : label}</span>
            {title}
            <small>{displayStatusText(displayStatusOf(step))}</small>
          </li>
        );
      })}
    </ol>
  );
}

const EXECUTE: readonly SpkDetailStep['allowedActions'][number][] = [
  'start',
  'startEarlier',
  'pause',
  'resume',
  'submit',
];

/** SPKDetailVerify (ui.md 7.4): who submitted the step and when, or who verified it. */
function verifyLine(
  step: SpkDetailStep,
  log: StepCardLog,
  previousName: string | null,
  now: Date,
): string {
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
  return stepCardLine(step, log, previousName, now);
}

/**
 * ui.md 7.5 StepCard (TASK-211, DEC-169, DEC-170): one card per step with its module icon, the
 * executor/assignee on SPKDetail, the status, one line of the current phase and the module icon.
 * A step the user can open carries `.mine` (the artboard's red outline and twice pulse); the
 * Verify variant keeps its own line and has no outline. TASK-204 (DEC-152): Open step leads to the
 * shared step page when the step lists an execute action (DEC-93). TASK-205 (DEC-154): Verify and
 * Return when the step lists them, View step on every card without Open step, the Returned pill on
 * a returned Open step. TASK-206 (DEC-156): Assign, or Reassign on an assigned step.
 */
export function StepCard({
  step,
  spkId,
  variant = 'detail',
  log = EMPTY_STEP_CARD_LOG,
  previousName = null,
  now = new Date(),
  onAssign,
}: {
  step: SpkDetailStep;
  spkId: number;
  variant?: 'detail' | 'verify';
  log?: StepCardLog;
  previousName?: string | null;
  now?: Date;
  onAssign?: () => void;
}) {
  const href = `/spk/${spkId}/steps/${step.id}`;
  const open = step.allowedActions.some((action) => EXECUTE.includes(action));
  const who = step.assignee
    ? personText(step.assignee)
    : step.executorRoles.map(roleText).join(', ');
  const display = displayStatusOf(step);
  const line =
    variant === 'verify'
      ? verifyLine(step, log, previousName, now)
      : stepCardLine(step, log, previousName, now);
  return (
    <div
      className={['stepcard', step.status === 'Locked' && 'locked', open && 'mine']
        .filter(Boolean)
        .join(' ')}
    >
      <span className="num">{step.label ?? step.sequenceNo}</span>
      <ModuleIcon icon={step.icon} />
      <div className="grow">
        <b>
          {variant === 'verify'
            ? step.title?.trim() || step.name
            : `${step.title?.trim() || step.name} · ${who}`}
        </b>
        <div className="small muted">{line}</div>
      </div>
      <StatusPill tone={DISPLAY_TONES[display]}>{displayStatusText(display)}</StatusPill>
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
