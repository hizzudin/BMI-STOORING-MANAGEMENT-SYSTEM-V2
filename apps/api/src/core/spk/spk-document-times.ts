import type { AsgStatus, DocumentStepTimes, PauseReason } from '@bmi/shared';
import type { DocumentTimeEvent } from '../../ports/spk-documents.js';

/**
 * TASK-212 (DEC-171, DEC-172 [S1], REQ-SPKD-008): the pure execution-time rules of the SPK document.
 * They count the step time log one way, reuse the same event order as `core/steps/step-time.ts`
 * (attempt, then insertion), and never invent a time.
 */

export interface DocumentTimingInput {
  tracksWorkTime: boolean;
  status: AsgStatus;
  events: readonly DocumentTimeEvent[];
  /** DEC-174 [B4]: the first save/action of a module without work time; never a fabricated start. */
  firstActionAt?: Date | null;
}

const SECOND = 1000;

const seconds = (ms: number): number => Math.max(0, Math.round(ms / SECOND));

const ordered = (events: readonly DocumentTimeEvent[]): DocumentTimeEvent[] =>
  [...events].sort((a, b) => a.attemptNo - b.attemptNo);

const ofKind = (
  events: readonly DocumentTimeEvent[],
  attemptNo: number,
  event: DocumentTimeEvent['event'],
): DocumentTimeEvent[] =>
  events.filter((one) => one.attemptNo === attemptNo && one.event === event);

const first = (
  events: readonly DocumentTimeEvent[],
  attemptNo: number,
  event: DocumentTimeEvent['event'],
): Date | null => ofKind(events, attemptNo, event)[0]?.at ?? null;

const last = (
  events: readonly DocumentTimeEvent[],
  attemptNo: number,
  event: DocumentTimeEvent['event'],
): Date | null => ofKind(events, attemptNo, event).at(-1)?.at ?? null;

/** The opened, started, submitted and verified times plus the step's pause list. */
export interface DocumentStepClock {
  openedAt: Date | null;
  startedAt: Date | null;
  submittedAt: Date | null;
  verifiedAt: Date | null;
  attemptNo: number;
  paused: { at: Date; reason: PauseReason; note: string | null }[];
  enteredLate: boolean;
  inProgress: boolean;
  /** The first save/action of a no-work-time step; null when none exists (DEC-174 [B4]). */
  firstActionAt: Date | null;
}

/**
 * DEC-172 [S1]: each attempt runs from its Open (attempt 1) or Return (a later attempt) to its
 * last Submit; waited-to-start, worked and paused are per attempt, and the attempt's waiting for
 * verification runs from its last Submit to its Verify, to the Return that opened the next attempt,
 * or to `now`. A module without work time only contributes its open-to-submit time.
 */
export function documentStepTimes(
  input: DocumentTimingInput,
  now: Date,
): DocumentStepTimes & DocumentStepClock {
  const events = ordered(input.events);
  const attemptNos = [...new Set(events.map((event) => event.attemptNo))].sort((a, b) => a - b);
  const finalAttempt = attemptNos.at(-1) ?? 1;
  let waitingToStartMs = 0;
  let workingMs = 0;
  let pausedMs = 0;
  let waitingVerificationMs = 0;
  let returns = 0;

  for (const attemptNo of attemptNos) {
    const opened = attemptNo === 1 ? first(events, 1, 'Open') : first(events, attemptNo, 'Return');
    const submitted = last(events, attemptNo, 'Submit');
    const verified = last(events, attemptNo, 'Verify');
    const nextReturn = attemptNos.includes(attemptNo + 1)
      ? first(events, attemptNo + 1, 'Return')
      : null;

    if (input.tracksWorkTime) {
      const started = first(events, attemptNo, 'Start');
      if (opened) {
        const waitedTo = started ?? submitted ?? now;
        waitingToStartMs += Math.max(0, waitedTo.getTime() - opened.getTime());
      }
      const end = submitted ?? now;
      // Pause to Resume (or to the submit/now), the same rule as `stepDurations`.
      let pausedAt: Date | null = null;
      let attemptPausedMs = 0;
      for (const event of events.filter((one) => one.attemptNo === attemptNo)) {
        if (event.event === 'Pause' && !pausedAt) pausedAt = event.at;
        if (event.event === 'Resume' && pausedAt) {
          attemptPausedMs += Math.max(
            0,
            Math.min(event.at.getTime(), end.getTime()) - pausedAt.getTime(),
          );
          pausedAt = null;
        }
      }
      if (pausedAt) attemptPausedMs += Math.max(0, end.getTime() - pausedAt.getTime());
      pausedMs += attemptPausedMs;
      if (started) {
        workingMs += Math.max(0, end.getTime() - started.getTime() - attemptPausedMs);
      }
    } else if (opened) {
      // DEC-95/REQ-ENG-017/DEC-174 [B4]: a module without work time waits to its first action;
      // with no first action the honest fallback is its submit/verify (or now), never a start.
      const ended = input.firstActionAt ?? submitted ?? verified ?? now;
      waitingToStartMs += Math.max(0, ended.getTime() - opened.getTime());
    }

    if (submitted) {
      const waitingEnd = verified ?? nextReturn ?? now;
      waitingVerificationMs += Math.max(0, waitingEnd.getTime() - submitted.getTime());
    }
    returns += ofKind(events, attemptNo, 'Return').length;
  }

  const phases = {
    working: seconds(workingMs),
    waitingToStart: seconds(waitingToStartMs),
    paused: seconds(pausedMs),
    waitingVerification: seconds(waitingVerificationMs),
  };
  const longestPhase = (Object.entries(phases) as [keyof typeof phases, number][]).reduce<
    keyof typeof phases | null
  >((longest, [phase, value]) => {
    if (value <= 0) return longest;
    return longest === null || value > phases[longest] ? phase : longest;
  }, null);

  const openedAt = first(events, 1, 'Open');
  const verifiedAt = finalAttempt > 0 ? last(events, finalAttempt, 'Verify') : null;
  const submittedAt = finalAttempt > 0 ? last(events, finalAttempt, 'Submit') : null;
  const startedAt = finalAttempt > 0 ? first(events, finalAttempt, 'Start') : null;
  const pauses = events
    .filter((event) => event.event === 'Pause')
    .map((event) => ({
      at: event.at,
      reason: event.reason ?? ('Other' as PauseReason),
      note: event.note ?? null,
    }));
  const lastEvent = events.at(-1) ?? null;
  const inProgress =
    lastEvent !== null &&
    startedAt !== null &&
    submittedAt === null &&
    !['Submit', 'Verify', 'Return', 'Open'].includes(lastEvent.event);
  const leadEnd = verifiedAt ?? (events.length > 0 ? now : null);
  return {
    workingSeconds: phases.working,
    waitingToStartSeconds: phases.waitingToStart,
    pausedSeconds: phases.paused,
    waitingVerificationSeconds: phases.waitingVerification,
    leadSeconds: openedAt && leadEnd ? seconds(leadEnd.getTime() - openedAt.getTime()) : null,
    returns,
    longestPhase,
    openedAt,
    startedAt,
    submittedAt,
    verifiedAt,
    attemptNo: finalAttempt,
    paused: pauses,
    enteredLate: events.some((event) => event.event === 'Start' && event.enteredLate === true),
    inProgress,
    firstActionAt: input.firstActionAt ?? null,
  };
}
