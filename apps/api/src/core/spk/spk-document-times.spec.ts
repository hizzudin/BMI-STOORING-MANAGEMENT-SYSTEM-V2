import { describe, expect, it } from 'vitest';
import type { DocumentTimeEvent } from '../../ports/spk-documents.js';
import { documentStepTimes } from './spk-document-times.js';

/** TASK-212 (DEC-171, DEC-172 [S1], REQ-SPKD-008, AC-SPKD-008): the pure execution-time rules. */

const at = (value: string): Date => new Date(value);

const event = (
  attemptNo: number,
  kind: DocumentTimeEvent['event'],
  value: string,
  change: Partial<DocumentTimeEvent> = {},
): DocumentTimeEvent => ({ attemptNo, event: kind, at: at(value), enteredLate: false, ...change });

describe('TASK-212 SPK document execution time (REQ-SPKD-008, DEC-172)', () => {
  it('AC-SPKD-008 the 18 h 11 min waiting for verification is the longest phase of step 2', () => {
    const times = documentStepTimes(
      {
        tracksWorkTime: true,
        status: 'Verified',
        events: [
          event(1, 'Open', '2026-11-04T08:00:00+07:00'),
          event(1, 'Start', '2026-11-04T08:05:00+07:00'),
          event(1, 'Submit', '2026-11-04T09:00:00+07:00'),
          event(1, 'Verify', '2026-11-05T03:11:00+07:00'),
        ],
      },
      at('2026-11-06T00:00:00+07:00'),
    );
    expect(times.waitingVerificationSeconds).toBe(18 * 3600 + 11 * 60);
    expect(times.longestPhase).toBe('waitingVerification');
    expect(times.workingSeconds).toBe(55 * 60);
    expect(times.waitingToStartSeconds).toBe(5 * 60);
    expect(times.leadSeconds).toBe(19 * 3600 + 11 * 60);
  });

  it('REQ-SPKD-008 waited to start, worked, paused and a returned attempt are counted per attempt', () => {
    const times = documentStepTimes(
      {
        tracksWorkTime: true,
        status: 'Verified',
        events: [
          event(1, 'Open', '2026-11-04T08:00:00Z'),
          event(1, 'Start', '2026-11-04T08:10:00Z'),
          event(1, 'Pause', '2026-11-04T08:20:00Z', { reason: 'Waiting_Parts' }),
          event(1, 'Resume', '2026-11-04T08:30:00Z'),
          event(1, 'Submit', '2026-11-04T09:00:00Z'),
          event(2, 'Return', '2026-11-04T09:10:00Z', { note: 'Redo' }),
          event(2, 'Start', '2026-11-04T09:20:00Z'),
          event(2, 'Submit', '2026-11-04T09:40:00Z'),
          event(2, 'Verify', '2026-11-04T10:00:00Z'),
        ],
      },
      at('2026-11-04T12:00:00Z'),
    );
    expect(times.waitingToStartSeconds).toBe(10 * 60 + 10 * 60);
    expect(times.workingSeconds).toBe(40 * 60 + 20 * 60);
    expect(times.pausedSeconds).toBe(10 * 60);
    expect(times.waitingVerificationSeconds).toBe(10 * 60 + 20 * 60);
    expect(times.returns).toBe(1);
    expect(times.attemptNo).toBe(2);
    expect(times.paused.map((pause) => pause.reason)).toEqual(['Waiting_Parts']);
    expect(times.longestPhase).toBe('working');
  });

  it('REQ-ENG-017 a module without work time only contributes its open-to-submit time', () => {
    const times = documentStepTimes(
      {
        tracksWorkTime: false,
        status: 'Verified',
        events: [
          event(1, 'Open', '2026-11-04T13:00:00Z'),
          event(1, 'Submit', '2026-11-04T13:45:00Z'),
          event(1, 'Verify', '2026-11-04T14:00:00Z'),
        ],
      },
      at('2026-11-04T15:00:00Z'),
    );
    expect(times.workingSeconds).toBe(0);
    expect(times.pausedSeconds).toBe(0);
    expect(times.waitingToStartSeconds).toBe(45 * 60);
    expect(times.waitingVerificationSeconds).toBe(15 * 60);
    expect(times.startedAt).toBeNull();
    expect(times.firstActionAt).toBeNull();
  });

  it('DEC-174 [B4] a module without work time waits to its first action when one exists', () => {
    const firstAction = at('2026-11-04T13:05:00Z');
    const times = documentStepTimes(
      {
        tracksWorkTime: false,
        status: 'Verified',
        firstActionAt: firstAction,
        events: [
          event(1, 'Open', '2026-11-04T13:00:00Z'),
          event(1, 'Submit', '2026-11-04T13:45:00Z'),
          event(1, 'Verify', '2026-11-04T14:00:00Z'),
        ],
      },
      at('2026-11-04T15:00:00Z'),
    );
    expect(times.firstActionAt).toEqual(firstAction);
    expect(times.waitingToStartSeconds).toBe(5 * 60);
    expect(times.waitingVerificationSeconds).toBe(15 * 60);
    expect(times.startedAt).toBeNull();
  });

  it('DEC-172 an entered start and the open phase are marked; an open step leads to now', () => {
    const now = at('2026-11-04T11:00:00Z');
    const times = documentStepTimes(
      {
        tracksWorkTime: true,
        status: 'In_Progress',
        events: [
          event(1, 'Open', '2026-11-04T08:00:00Z'),
          event(1, 'Start', '2026-11-04T08:30:00Z', { enteredLate: true }),
        ],
      },
      now,
    );
    expect(times.enteredLate).toBe(true);
    expect(times.inProgress).toBe(true);
    expect(times.workingSeconds).toBe(150 * 60);
    expect(times.leadSeconds).toBe(180 * 60);
    expect(times.longestPhase).toBe('working');
  });

  it('NFR-14 a step with no events prints no times at all', () => {
    const times = documentStepTimes(
      { tracksWorkTime: true, status: 'Locked', events: [] },
      at('2026-11-04T11:00:00Z'),
    );
    expect(times).toMatchObject({
      workingSeconds: 0,
      waitingToStartSeconds: 0,
      pausedSeconds: 0,
      waitingVerificationSeconds: 0,
      leadSeconds: null,
      returns: 0,
      longestPhase: null,
      openedAt: null,
      enteredLate: false,
      inProgress: false,
    });
  });
});
