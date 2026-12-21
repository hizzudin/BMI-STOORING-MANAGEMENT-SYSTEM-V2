import {
  formatTimeWib,
  PAUSE_REASON_LABELS,
  type StepTimeEventView,
  type AsgStatus,
  type Role,
  type SpkPriority,
  type SpkStatus,
  type WorkflowEventView,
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
const stepOf = (event: StepTimeEventView) =>
  `step ${event.label ?? event.sequenceNo} ${event.title?.trim() || event.stepName}`;

/**
 * TASK-204, DEC-153: the History tab's What of one step time event. TASK-205: a Verify reads
 * "Self-verified" when the step was self-verified (DEC-155 [15]); Verify and Return carry their note.
 */
export function timeEventText(event: StepTimeEventView, selfVerified = false): string {
  const verb =
    event.event === 'Verify' && selfVerified ? 'Self-verified' : EVENT_VERBS[event.event];
  let text = `${verb} ${stepOf(event)}`;
  if ((event.event === 'Verify' || event.event === 'Return') && event.note) {
    text += `: ${event.note}`;
  }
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

/** An attachment slot as people read it: Repair_Photo reads "Repair photo", DVIR_Photo "DVIR photo". */
export const slotText = (slot: string) => {
  const [first = '', ...rest] = slot.split('_');
  return [first, ...rest.map((word) => word.toLowerCase())].join(' ');
};

/** TASK-318: History reads one frozen workflow event with actor/time/source and branch outcome. */
export function workflowEventText(event: WorkflowEventView): string {
  const node = event.label ? `${event.nodeTitle} · ${event.label}` : event.nodeTitle;
  const branches = [
    event.activeBranchKeys.length > 0 ? `taken ${event.activeBranchKeys.join(', ')}` : '',
    event.notTakenBranchKeys.length > 0 ? `not taken ${event.notTakenBranchKeys.join(', ')}` : '',
  ].filter(Boolean);
  const meta = [
    event.outcome ? event.outcome : '',
    event.source ? `source ${event.source}` : '',
    ...branches,
  ].filter(Boolean);
  const suffix = meta.length > 0 ? ` · ${meta.join(' · ')}` : '';
  switch (event.event) {
    case 'step_opened':
      return `Step ${event.label ?? event.nodeTitle} opened${event.label ? ` · ${event.nodeTitle}` : ''}`;
    case 'split_evaluated':
      return `${node} evaluated${suffix}`;
    case 'decision_recorded':
      return `${node} decided${suffix}`;
    case 'gateway_done':
      return `${node} done${suffix}`;
    case 'gateway_needs_decision':
      return `${node} needs a decision`;
    case 'gateway_pending':
      return `${node} pending${suffix}`;
    case 'join_readiness':
      return `${node} ${event.outcome?.toLowerCase() ?? 'readiness'}${suffix}`;
    case 'split_superseded':
      return `${node} superseded${suffix}`;
    default:
      return `${event.event.replaceAll('_', ' ')}: ${node}${suffix}`;
  }
}
