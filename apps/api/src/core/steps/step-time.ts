import type { TimeEventKind } from '@bmi/shared';

/**
 * TASK-204, specs/design.md 5.28: the pure rules of the step time log (DEC-87, DEC-153). They import
 * only `@bmi/shared`, so the engine, the SPK detail, the step cards (TASK-211) and the SPK document
 * (TASK-212) count time one way.
 */

/** One event of a step at its effective time (the latest correction, else the recorded time). */
export interface TimeEvent {
  id: number;
  attemptNo: number;
  event: TimeEventKind;
  at: Date;
}

export const STEP_TIME_MESSAGES = {
  beforeOpen: 'A step cannot start before it opened or was returned.',
  tooFarBack: 'You can start at most 2 hours back.',
  inFuture: 'The time cannot be in the future.',
  beforeLastEvent: "This time is before the step's last event.",
  outOfOrder: 'The new time must stay between the events before and after it.',
  unchanged: 'Enter a different time.',
  notCorrectable: 'Only a Start, Pause, Resume or Submit time can be corrected.',
} as const;

const SECOND = 1000;
const MINUTE = 60 * SECOND;
/** REQ-ENG-014: 2 hours back, plus 60 seconds for the time the request takes (DEC-153, review 8). */
const START_EARLIER_LIMIT_MS = 2 * 60 * MINUTE + 60 * SECOND;
/** REQ-ENG-016: the 10 minutes of the clock flag and of "recorded later". */
const CLOCK_LIMIT_MS = 10 * MINUTE;

const CORRECTABLE: readonly TimeEventKind[] = ['Start', 'Pause', 'Resume', 'Submit'];

/** Attempt, then insertion order (DEC-153, review 15). */
const inSequence = (events: readonly TimeEvent[]) =>
  [...events].sort((a, b) => a.attemptNo - b.attemptNo || a.id - b.id);

const seconds = (ms: number) => Math.max(0, Math.round(ms / SECOND));

/** The attempt start: the Open of attempt 1, or the Return that began a later attempt. */
export function attemptStartOf(events: readonly TimeEvent[], attemptNo: number): Date | null {
  const kind: TimeEventKind = attemptNo === 1 ? 'Open' : 'Return';
  return inSequence(events).find((e) => e.attemptNo === attemptNo && e.event === kind)?.at ?? null;
}

export interface AttemptDurations {
  attemptNo: number;
  /** Start minus the attempt start; null until Start (or without an attempt start). */
  waitedSeconds: number | null;
  workedSeconds: number;
  pausedSeconds: number;
}

/** DEC-87: waited, worked and paused per attempt, and worked and paused over every attempt. */
export function stepDurations(
  events: readonly TimeEvent[],
  now: Date,
): { attempts: AttemptDurations[]; workedSeconds: number; pausedSeconds: number } {
  const ordered = inSequence(events);
  const attemptNos = [...new Set(ordered.map((e) => e.attemptNo))];
  const attempts = attemptNos.map((attemptNo) => {
    const own = ordered.filter((e) => e.attemptNo === attemptNo);
    const start = own.find((e) => e.event === 'Start')?.at ?? null;
    const opened = attemptStartOf(ordered, attemptNo);
    const end = own.find((e) => e.event === 'Submit')?.at ?? now;
    let pausedMs = 0;
    let pausedAt: Date | null = null;
    for (const e of own) {
      if (e.event === 'Pause' && !pausedAt) pausedAt = e.at;
      if (e.event === 'Resume' && pausedAt) {
        pausedMs += Math.min(e.at.getTime(), end.getTime()) - pausedAt.getTime();
        pausedAt = null;
      }
    }
    if (pausedAt) pausedMs += end.getTime() - pausedAt.getTime();
    return {
      attemptNo,
      waitedSeconds: start && opened ? seconds(start.getTime() - opened.getTime()) : null,
      workedSeconds: start ? seconds(end.getTime() - start.getTime() - pausedMs) : 0,
      pausedSeconds: seconds(pausedMs),
    };
  });
  return {
    attempts,
    workedSeconds: attempts.reduce((sum, a) => sum + a.workedSeconds, 0),
    pausedSeconds: attempts.reduce((sum, a) => sum + a.pausedSeconds, 0),
  };
}

/** REQ-ENG-014: a forgotten Start, at most 2 hours back and never before the attempt start. */
export function startEarlierRefusal(startedAt: Date, attemptStart: Date, now: Date): string | null {
  if (startedAt.getTime() > now.getTime()) return STEP_TIME_MESSAGES.inFuture;
  if (startedAt.getTime() < attemptStart.getTime()) return STEP_TIME_MESSAGES.beforeOpen;
  if (now.getTime() - startedAt.getTime() > START_EARLIER_LIMIT_MS)
    return STEP_TIME_MESSAGES.tooFarBack;
  return null;
}

/**
 * REQ-ENG-014, DEC-153 (review 6): a System Admin correction keeps the event between the events
 * before and after it in the step's whole sequence, whatever the attempt, and never after now.
 */
export function correctionRefusal(
  event: TimeEvent,
  newAt: Date,
  sequence: readonly TimeEvent[],
  now: Date,
): string | null {
  if (!CORRECTABLE.includes(event.event)) return STEP_TIME_MESSAGES.notCorrectable;
  if (newAt.getTime() === event.at.getTime()) return STEP_TIME_MESSAGES.unchanged;
  if (newAt.getTime() > now.getTime()) return STEP_TIME_MESSAGES.inFuture;
  const ordered = inSequence(sequence);
  const index = ordered.findIndex((e) => e.id === event.id);
  const before = index > 0 ? ordered[index - 1] : undefined;
  const after = index >= 0 ? ordered[index + 1] : undefined;
  if (before && newAt.getTime() < before.at.getTime()) return STEP_TIME_MESSAGES.outOfOrder;
  if (after && newAt.getTime() > after.at.getTime()) return STEP_TIME_MESSAGES.outOfOrder;
  return null;
}

/** REQ-ENG-016, DEC-153: the phone clock more than 10 minutes from the server's. */
export function clockFlag(deviceNow: Date, recordedAt: Date): boolean {
  return Math.abs(recordedAt.getTime() - deviceNow.getTime()) > CLOCK_LIMIT_MS;
}

/** DEC-153: an event the server received more than 10 minutes after it happened (offline). */
export function recordedLate(at: Date, recordedAt: Date): boolean {
  return recordedAt.getTime() - at.getTime() > CLOCK_LIMIT_MS;
}

/** The latest correction of an event wins: the newest `corrected_at`, then the highest id. */
export function effectiveAt(
  at: Date,
  corrections: readonly { id: number; newAt: Date; correctedAt: Date }[],
): Date {
  const latest = [...corrections].sort(
    (a, b) => b.correctedAt.getTime() - a.correctedAt.getTime() || b.id - a.id,
  )[0];
  return latest?.newAt ?? at;
}
