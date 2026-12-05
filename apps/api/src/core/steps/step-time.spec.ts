import { describe, expect, it } from 'vitest';
import {
  attemptStartOf,
  clockFlag,
  correctionRefusal,
  effectiveAt,
  recordedLate,
  startEarlierRefusal,
  stepDurations,
  STEP_TIME_MESSAGES,
  type TimeEvent,
} from './step-time.js';

/** The value a test needs; a missing one is a test failure. */
const fail = (): never => {
  throw new Error('A value the test needs is missing.');
};

/** A WIB clock time on 2026-11-04 (UTC+7). */
const wib = (hhmm: string, seconds = 0) => {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(Date.UTC(2026, 10, 4, (h ?? fail()) - 7, m ?? fail(), seconds));
};

let nextId = 0;
const ev = (event: TimeEvent['event'], at: Date, attemptNo = 1): TimeEvent => ({
  id: ++nextId,
  attemptNo,
  event,
  at,
});

describe('TASK-204 step time rules (core/steps/step-time.ts)', () => {
  it('AC-ENG-007 waited to start is 45 min from the open to the Start', () => {
    const events = [ev('Open', wib('10:40')), ev('Start', wib('11:25'))];
    const result = stepDurations(events, wib('11:30'));
    expect(result.attempts).toEqual([
      { attemptNo: 1, waitedSeconds: 2700, workedSeconds: 300, pausedSeconds: 0 },
    ]);
  });

  it('AC-ENG-007 a step not started yet has no waited time and no work', () => {
    const result = stepDurations([ev('Open', wib('10:40'))], wib('11:00'));
    expect(result).toEqual({
      attempts: [{ attemptNo: 1, waitedSeconds: null, workedSeconds: 0, pausedSeconds: 0 }],
      workedSeconds: 0,
      pausedSeconds: 0,
    });
  });

  it('AC-ENG-008 worked 1 h 55 min and paused 1 h 00 min', () => {
    const events = [
      ev('Open', wib('10:40')),
      ev('Start', wib('11:25')),
      ev('Pause', wib('12:00')),
      ev('Resume', wib('13:00')),
      ev('Submit', wib('14:20')),
    ];
    const result = stepDurations(events, wib('16:00'));
    expect(result.workedSeconds).toBe(6900);
    expect(result.pausedSeconds).toBe(3600);
  });

  it('REQ-ENG-013 an open pause runs to now and stops the work time', () => {
    const events = [ev('Open', wib('10:00')), ev('Start', wib('10:00')), ev('Pause', wib('11:00'))];
    const result = stepDurations(events, wib('11:30'));
    expect(result.workedSeconds).toBe(3600);
    expect(result.pausedSeconds).toBe(1800);
  });

  it('REQ-ENG-015 two attempts are summed and the second waits from the Return', () => {
    const events = [
      ev('Open', wib('08:00')),
      ev('Start', wib('08:10')),
      ev('Submit', wib('09:10')),
      ev('Return', wib('10:00'), 2),
      ev('Start', wib('10:30'), 2),
      ev('Submit', wib('11:00'), 2),
    ];
    const result = stepDurations(events, wib('12:00'));
    expect(result.attempts).toEqual([
      { attemptNo: 1, waitedSeconds: 600, workedSeconds: 3600, pausedSeconds: 0 },
      { attemptNo: 2, waitedSeconds: 1800, workedSeconds: 1800, pausedSeconds: 0 },
    ]);
    expect(result.workedSeconds).toBe(5400);
    expect(attemptStartOf(events, 2)?.toISOString()).toBe(wib('10:00').toISOString());
    expect(attemptStartOf(events, 1)?.toISOString()).toBe(wib('08:00').toISOString());
    expect(attemptStartOf(events, 3)).toBeNull();
  });

  it('REQ-ENG-014 the effective time is the newest of several corrections', () => {
    const recorded = wib('09:10');
    expect(effectiveAt(recorded, [])).toBe(recorded);
    const corrected = effectiveAt(recorded, [
      { id: 1, newAt: wib('09:00'), correctedAt: wib('12:00') },
      { id: 3, newAt: wib('09:05'), correctedAt: wib('13:00') },
      { id: 2, newAt: wib('08:55'), correctedAt: wib('13:00') },
    ]);
    expect(corrected.toISOString()).toBe(wib('09:05').toISOString());
  });

  describe('AC-ENG-009 start from an earlier time', () => {
    const opened = wib('14:20');
    const now = wib('14:40');
    it('AC-ENG-009 accepts 14:22 with the step opened at 14:20', () => {
      expect(startEarlierRefusal(wib('14:22'), opened, now)).toBeNull();
    });
    it('AC-ENG-009 refuses a time before the step opened', () => {
      expect(startEarlierRefusal(wib('14:19'), opened, now)).toBe(STEP_TIME_MESSAGES.beforeOpen);
      expect(STEP_TIME_MESSAGES.beforeOpen).toBe(
        'A step cannot start before it opened or was returned.',
      );
    });
    it('AC-ENG-009 refuses 3 hours back and accepts exactly 2 hours, with 60 seconds of grace', () => {
      const early = wib('08:00');
      expect(startEarlierRefusal(wib('11:40'), early, now)).toBe(STEP_TIME_MESSAGES.tooFarBack);
      expect(STEP_TIME_MESSAGES.tooFarBack).toBe('You can start at most 2 hours back.');
      expect(startEarlierRefusal(wib('12:40'), early, now)).toBeNull();
      expect(startEarlierRefusal(new Date(wib('12:40').getTime() - 60_000), early, now)).toBeNull();
      expect(startEarlierRefusal(new Date(wib('12:40').getTime() - 61_000), early, now)).toBe(
        STEP_TIME_MESSAGES.tooFarBack,
      );
    });
    it('AC-ENG-009 refuses a time in the future', () => {
      expect(startEarlierRefusal(wib('14:41'), opened, now)).toBe(STEP_TIME_MESSAGES.inFuture);
    });
  });

  describe('REQ-ENG-014 correction neighbours', () => {
    const sequence = [
      ev('Open', wib('08:00')),
      ev('Start', wib('08:10')),
      ev('Submit', wib('09:10')),
      ev('Return', wib('10:00'), 2),
      ev('Start', wib('10:30'), 2),
    ];
    const [open, start, submit, , start2] = sequence;
    const now = wib('12:00');

    it('REQ-ENG-014 a Submit of attempt 1 cannot pass the Return of attempt 2', () => {
      expect(correctionRefusal(submit ?? fail(), wib('10:05'), sequence, now)).toBe(
        STEP_TIME_MESSAGES.outOfOrder,
      );
    });
    it('REQ-ENG-014 a time equal to a neighbour is allowed', () => {
      expect(correctionRefusal(start ?? fail(), wib('08:00'), sequence, now)).toBeNull();
      expect(correctionRefusal(submit ?? fail(), wib('10:00'), sequence, now)).toBeNull();
    });
    it('REQ-ENG-014 a time before the previous event is refused', () => {
      expect(correctionRefusal(start ?? fail(), wib('07:59'), sequence, now)).toBe(
        STEP_TIME_MESSAGES.outOfOrder,
      );
    });
    it('REQ-ENG-014 the last event may move up to now but not after it', () => {
      expect(correctionRefusal(start2 ?? fail(), wib('11:59'), sequence, now)).toBeNull();
      expect(correctionRefusal(start2 ?? fail(), wib('12:01'), sequence, now)).toBe(
        STEP_TIME_MESSAGES.inFuture,
      );
    });
    it('REQ-ENG-014 an unchanged time is refused', () => {
      expect(correctionRefusal(start ?? fail(), wib('08:10'), sequence, now)).toBe(
        'Enter a different time.',
      );
    });
    it('REQ-ENG-014 only Start, Pause, Resume and Submit may be corrected', () => {
      expect(correctionRefusal(open ?? fail(), wib('07:50'), sequence, now)).toBe(
        STEP_TIME_MESSAGES.notCorrectable,
      );
    });
  });

  describe('REQ-ENG-016 the phone clock', () => {
    const received = wib('12:00');
    it('REQ-ENG-016 a correct clock queued two hours raises no flag and shows recorded later', () => {
      expect(clockFlag(wib('12:00', 5), received)).toBe(false);
      expect(recordedLate(wib('10:00'), received)).toBe(true);
    });
    it('REQ-ENG-016 a clock 15 minutes off sent at once is flagged', () => {
      expect(clockFlag(wib('11:45'), received)).toBe(true);
      expect(recordedLate(wib('11:45'), received)).toBe(true);
    });
    it('REQ-ENG-016 ten minutes exactly is not flagged', () => {
      expect(clockFlag(wib('11:50'), received)).toBe(false);
      expect(recordedLate(wib('11:50'), received)).toBe(false);
    });
  });
});
