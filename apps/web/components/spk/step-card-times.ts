import {
  formatDateWib,
  formatTimeWib,
  PAUSE_REASON_LABELS,
  type AsgStatus,
  type PauseReason,
  type SpkDetailStep,
  type StepTimeEventView,
  type TimeEventKind,
} from '@bmi/shared';
import type { Tone } from '../kit/StatusPill';
import { STEP_TONES, statusText } from './spk-format';

/**
 * TASK-211 (specs/design.md 5.35, DEC-169, DEC-170): the one display status and the one phase line
 * of a step card, computed from the step and its existing time events. Pure, so the banner, the card
 * and the tests read the same rule.
 */

export type DisplayStatus = AsgStatus | 'Returned';

/** DEC-170: "Returned" is a display state of an Open step after a Return, never a status of its own. */
export const displayStatusOf = (step: Pick<SpkDetailStep, 'status' | 'returned'>): DisplayStatus =>
  step.status === 'Open' && step.returned ? 'Returned' : step.status;

export const displayStatusText = (status: DisplayStatus): string =>
  status === 'Returned' ? 'Returned' : statusText(status);

export const DISPLAY_TONES: Record<DisplayStatus, Tone> = { ...STEP_TONES, Returned: 'danger' };

/** What the step's time log says for the card: the last events by attempt, then id (DEC-170 / S3). */
export interface StepCardLog {
  returnedAt: string | null;
  submittedBy: string | null;
  workingSince: string | null;
  pausedAt: string | null;
  pauseReason: PauseReason | null;
}

/** The blank log, shared by the card's default and by an empty step (one source, final review M5). */
export const EMPTY_STEP_CARD_LOG: StepCardLog = {
  returnedAt: null,
  submittedBy: null,
  workingSince: null,
  pausedAt: null,
  pauseReason: null,
};

export function logOf(events: readonly StepTimeEventView[], stepId: number): StepCardLog {
  const own = events
    .filter((event) => event.stepId === stepId)
    .sort((a, b) => a.attemptNo - b.attemptNo || a.id - b.id);
  const lastOf = (kinds: readonly TimeEventKind[]) =>
    [...own].reverse().find((event) => kinds.includes(event.event)) ?? null;
  const returned = lastOf(['Return']);
  const submitted = lastOf(['Submit']);
  const started = lastOf(['Start', 'Resume']);
  const paused = lastOf(['Pause', 'Resume']);
  const isPause = paused?.event === 'Pause';
  if (own.length === 0) return EMPTY_STEP_CARD_LOG;
  return {
    returnedAt: returned?.at ?? null,
    submittedBy: submitted?.actor?.name ?? null,
    workingSince: started?.at ?? null,
    pausedAt: isPause ? (paused?.at ?? null) : null,
    pauseReason: isPause ? (paused?.pauseReason ?? null) : null,
  };
}

/** WIB HH:MM:SS; the date joins it when the value is on another WIB day than now (NFR-14, S10). */
function stamp(iso: string, now: Date): string {
  const date = new Date(iso);
  const day = formatDateWib(date);
  const time = formatTimeWib(date);
  return day === formatDateWib(now) ? time : `${day} ${time}`;
}

/**
 * The single line under a step card. No durations: the SPK document and the Step time report carry
 * them (DEC-87, DEC-170). A step with no Start or Resume event reads "In progress" without a time
 * (B3/S1), and "Returned" only shows on an Open step after a Return (B1/B2).
 */
export function stepCardLine(
  step: SpkDetailStep,
  log: StepCardLog,
  previousName: string | null,
  now: Date,
): string {
  switch (step.status) {
    case 'Locked':
      if (step.sequenceNo === 1) return 'Opens when the SPK is approved';
      return previousName
        ? `Opens when step ${step.sequenceNo - 1} ${previousName} is submitted`
        : `Opens when step ${step.sequenceNo - 1} is submitted`;
    case 'Open': {
      const since = step.returned ? (log.returnedAt ?? step.openedAt) : step.openedAt;
      if (!since) return step.returned ? 'Returned · waiting to start' : 'Waiting to start';
      return step.returned
        ? `Returned · waiting to start since ${stamp(since, now)}`
        : `Waiting to start since ${stamp(since, now)}`;
    }
    case 'In_Progress': {
      if (log.pausedAt) {
        const reason = log.pauseReason ? ` · ${PAUSE_REASON_LABELS[log.pauseReason]}` : '';
        return `Paused ${stamp(log.pausedAt, now)}${reason}`;
      }
      return log.workingSince ? `Working since ${stamp(log.workingSince, now)}` : 'In progress';
    }
    case 'Submitted': {
      const name = log.submittedBy ?? step.assignee?.name ?? null;
      const by = name ? ` by ${name}` : '';
      const when = step.submittedAt ? ` ${stamp(step.submittedAt, now)}` : '';
      return `Submitted${by}${when}`;
    }
    case 'Verified': {
      const verb = step.selfVerified ? 'Self-verified' : 'Verified';
      const by = step.verifiedBy ? ` by ${step.verifiedBy.name}` : '';
      const when = step.verifiedAt ? ` ${stamp(step.verifiedAt, now)}` : '';
      return `${verb}${by}${when}`;
    }
    case 'Skipped':
      return 'Skipped';
    default:
      return statusText(step.status);
  }
}
