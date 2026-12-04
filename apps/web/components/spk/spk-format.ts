import {
  formatTimeWib,
  PAUSE_REASON_LABELS,
  type StepTimeEventView,
  type AsgStatus,
  type Role,
  type SpkPriority,
  type SpkStatus,
} from '@bmi/shared';
import type { Tone } from '../kit/StatusPill';

/** REQ-SPK-015, DEC-92: Urgent red, High amber, Normal info, Low neutral; always with its text. */
export const PRIORITY_TONES: Record<SpkPriority, Tone> = {
  Urgent: 'danger',
  High: 'warning',
  Normal: 'info',
  Low: 'neutral',
};

export const STATUS_TONES: Record<SpkStatus, Tone> = {
  Draft: 'neutral',
  Pending_Approval: 'info',
  Rejected: 'danger',
  Active: 'success',
  // DESIGN.md: In Progress pills are petrol (info).
  In_Progress: 'info',
  Pending_Verification: 'info',
  Pending_Amendment: 'warning',
  Completed: 'success',
  Cancelled: 'neutral',
};

/** Pending_Approval reads "Pending approval". */
export const statusText = (status: SpkStatus | AsgStatus) => {
  const words = status.replaceAll('_', ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** ui.md 7.5 StepCard: Verified green, Submitted amber, Open and In progress info, Locked and Skipped neutral. */
export const STEP_TONES: Record<AsgStatus, Tone> = {
  Locked: 'neutral',
  Open: 'info',
  In_Progress: 'info',
  Submitted: 'warning',
  Verified: 'success',
  Skipped: 'neutral',
};

/** "Planner Sari"; a role reads with spaces ("Warehouse Manager"). */
export const roleText = (role: Role) => role.replaceAll('_', ' ');
export const personText = (person: { name: string; role: Role | null }) =>
  person.role ? `${roleText(person.role)} ${person.name}` : person.name;

const EVENT_VERBS: Record<StepTimeEventView['event'], string> = {
  Open: 'Opened',
  Start: 'Started',
  Pause: 'Paused',
  Resume: 'Resumed',
  Submit: 'Submitted',
  Return: 'Returned',
  Verify: 'Verified',
  Skip: 'Skipped',
};

const clock = (iso: string) => formatTimeWib(new Date(iso));
const stepOf = (event: StepTimeEventView) => `step ${event.sequenceNo} ${event.stepName}`;

/** TASK-204, DEC-153: the History tab's What of one step time event. */
export function timeEventText(event: StepTimeEventView): string {
  let text = `${EVENT_VERBS[event.event]} ${stepOf(event)}`;
  if (event.event === 'Start' && event.enteredLate) {
    text += ` from ${clock(event.at)}${event.note ? `: ${event.note}` : ''}`;
  }
  if (event.event === 'Pause' && event.pauseReason) {
    text += `: ${PAUSE_REASON_LABELS[event.pauseReason]}${event.note ? ` (${event.note})` : ''}`;
  }
  if (event.onBehalfOf) text += ` for ${event.onBehalfOf}`;
  if (event.recordedLate) text += ' · recorded later (offline)';
  if (event.clockFlag) text += ' · phone clock off by more than 10 minutes';
  return text;
}

/** REQ-ENG-014: the History tab's What of one System Admin correction. */
export function correctionText(
  event: StepTimeEventView,
  correction: StepTimeEventView['corrections'][number],
): string {
  return `Corrected the ${event.event} of ${stepOf(event)} from ${clock(correction.oldAt)} to ${clock(correction.newAt)}: ${correction.reason}`;
}
