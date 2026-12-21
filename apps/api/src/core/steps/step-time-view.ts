import type { StepTimeEventView, TimeEventKind } from '@bmi/shared';
import type { StoredTimeEvent } from '../../ports/engine.js';
import { recordedLate } from './step-time.js';

const CORRECTABLE: readonly TimeEventKind[] = ['Start', 'Pause', 'Resume', 'Submit'];

/**
 * TASK-204, specs/design.md 5.28: one event of the step time log as SPKDetail and the correction
 * route return it. `stepCorrectable` is the step's `correctTime` action (DEC-152).
 */
export function timeEventView(
  event: StoredTimeEvent,
  step: { sequenceNo: number; name: string },
  stepCorrectable: boolean,
  label?: string,
  title?: string,
): StepTimeEventView {
  return {
    id: event.id,
    stepId: event.stepId,
    sequenceNo: step.sequenceNo,
    stepName: step.name,
    ...(label === undefined ? {} : { label }),
    ...(title === undefined ? {} : { title }),
    attemptNo: event.attemptNo,
    event: event.event,
    at: event.at.toISOString(),
    recordedAt: event.recordedAt.toISOString(),
    originalAt: event.corrections.length > 0 ? event.eventAt.toISOString() : null,
    pauseReason: event.pauseReason,
    note: event.note,
    enteredLate: event.enteredLate,
    clockFlag: event.clockFlag,
    // An entered start is back-dated on purpose (REQ-ENG-014); only an offline action is "late".
    recordedLate: !event.enteredLate && recordedLate(event.eventAt, event.recordedAt),
    actor: event.actor,
    onBehalfOf: event.onBehalfOf,
    corrections: event.corrections.map((c) => ({
      oldAt: c.oldAt.toISOString(),
      newAt: c.newAt.toISOString(),
      reason: c.reason,
      by: c.correctedBy,
      correctedAt: c.correctedAt.toISOString(),
    })),
    correctable: stepCorrectable && CORRECTABLE.includes(event.event),
  };
}
