import {
  workflowBlockers,
  type AsgStatus,
  type SpkStatus,
  type WorkflowRuntimeState,
} from '@bmi/shared';
import type { Actor, Policies } from '../iam/actions.js';

/** 409: the SPK or a step does not allow the request or the decision now (DEC-166, AC-ENG-002). */
export class CompletionConflictError extends Error {
  constructor(sentence: string) {
    super(sentence);
    this.name = 'CompletionConflictError';
  }
}

/**
 * DEC-166, DEC-167: what a completion request checks. The record carries the SPK status, the
 * request time and the steps' statuses; the service reads it under the SPK lock.
 */
export interface CompletionRecord {
  status: SpkStatus;
  completionRequestedAt: Date | null;
  steps: readonly { status: AsgStatus }[];
  /** TASK-318: the live graph rows the completion guard reads under the lock. */
  workflow: WorkflowRuntimeState;
}

export const COMPLETION_MESSAGES = {
  requestNotNow: 'Completion can be requested only while the SPK is pending verification.',
  alreadyWaiting: 'This SPK is already waiting for completion approval.',
  incomplete:
    'Every required step, gateway and split decision must be complete before completion approval can be requested or approved.',
} as const;

/** AC-ENG-002, DEC-166: the one sentence that refuses the request, or null. */
export function completionConflict(record: CompletionRecord): string | null {
  // DEC-205 (4) / DEC-206 (S1): after the capability gate, the graph-aware sentence wins.
  if (workflowBlockers(record.workflow, 'T13').length > 0) {
    return COMPLETION_MESSAGES.incomplete;
  }
  if (record.status !== 'Pending_Verification') return COMPLETION_MESSAGES.requestNotNow;
  if (record.completionRequestedAt !== null) return COMPLETION_MESSAGES.alreadyWaiting;
  return null;
}

/** L1 the capability, L2 the conflict, so `allowedActions` and the sent action answer alike. */
export const COMPLETION_REQUEST_POLICY: Policies<CompletionRecord, 'request'> = {
  request: {
    anyOf: ['step.request_completion'],
    rules: [(_actor, record) => completionConflict(record)],
  },
};

/** DEC-167 [N4]: the disabled reason, set only when the actor holds `step.request_completion`. */
export function completionRefusal(actor: Actor, record: CompletionRecord): string | null {
  return actor.capabilities.has('step.request_completion') ? completionConflict(record) : null;
}
