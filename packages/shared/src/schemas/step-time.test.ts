import { describe, expect, it } from 'vitest';
import {
  PAUSE_REASON_LABELS,
  START_EARLIER_MINUTES,
  StepPauseRequestSchema,
  StepStartEarlierRequestSchema,
  StepStartRequestSchema,
  StepSubmitRequestSchema,
  StepTimeCorrectionRequestSchema,
  USER_PAUSE_REASONS,
} from './step-time.js';
import { STEP_ACTIONS } from './spks.js';

const at = '2026-11-04T11:25:00+07:00';

describe('TASK-204 step time contract', () => {
  it('DEC-152 the step actions include the step time actions', () => {
    expect(STEP_ACTIONS).toEqual([
      'submit',
      'start',
      'startEarlier',
      'pause',
      'resume',
      'correctTime',
      'verify',
      'return',
      'assign',
      'release',
    ]);
  });

  it('C-21 the user pause reasons and their labels, without Change_Request', () => {
    expect(USER_PAUSE_REASONS).toEqual([
      'Waiting_Parts',
      'Waiting_Vehicle',
      'Waiting_Vendor_Agency',
      'Break_Shift_End',
      'Other',
    ]);
    expect(PAUSE_REASON_LABELS.Break_Shift_End).toBe('Break or shift ended');
    expect(PAUSE_REASON_LABELS.Change_Request).toBe('Change request');
  });

  it('C-21 Change_Request is refused as a user pause reason', () => {
    expect(StepPauseRequestSchema.safeParse({ reason: 'Change_Request' }).success).toBe(false);
    expect(StepPauseRequestSchema.safeParse({ reason: 'Break_Shift_End' }).success).toBe(true);
  });

  it('C-21 Other needs a note', () => {
    expect(StepPauseRequestSchema.safeParse({ reason: 'Other' }).success).toBe(false);
    expect(StepPauseRequestSchema.safeParse({ reason: 'Other', note: '  ' }).success).toBe(false);
    expect(StepPauseRequestSchema.safeParse({ reason: 'Other', note: 'Hujan' }).success).toBe(true);
  });

  it('C-20 start earlier offers 15, 30, 60 and 120 minutes and the three reasons', () => {
    expect(START_EARLIER_MINUTES).toEqual([15, 30, 60, 120]);
    expect(
      StepStartEarlierRequestSchema.safeParse({ startedAt: at, reason: 'Forgot_Start' }).success,
    ).toBe(true);
    expect(
      StepStartEarlierRequestSchema.safeParse({ startedAt: at, reason: 'Bored' }).success,
    ).toBe(false);
  });

  it('REQ-ENG-016 at without deviceNow is refused, and deviceNow without at', () => {
    expect(StepStartRequestSchema.safeParse({ at }).success).toBe(false);
    expect(StepStartRequestSchema.safeParse({ deviceNow: at }).success).toBe(false);
    expect(StepStartRequestSchema.safeParse({ at, deviceNow: at }).success).toBe(true);
    expect(StepSubmitRequestSchema.safeParse({ fileIds: [], at }).success).toBe(false);
    expect(StepSubmitRequestSchema.safeParse({ fileIds: [], at, deviceNow: at }).success).toBe(
      true,
    );
  });

  it('REQ-ENG-016 the workshop name is 1 to 150 characters', () => {
    expect(StepStartRequestSchema.safeParse({ onBehalfOf: '' }).success).toBe(false);
    expect(StepStartRequestSchema.safeParse({ onBehalfOf: 'x'.repeat(151) }).success).toBe(false);
    expect(StepStartRequestSchema.safeParse({ onBehalfOf: 'Bengkel Maju' }).success).toBe(true);
  });

  it('DEC-153 a time without offset is refused and unknown fields are refused', () => {
    expect(
      StepStartEarlierRequestSchema.safeParse({
        startedAt: '2026-11-04 11:25:00',
        reason: 'Forgot_Start',
      }).success,
    ).toBe(false);
    expect(
      StepStartEarlierRequestSchema.safeParse({ startedAt: at, reason: 'Forgot_Start', at })
        .success,
    ).toBe(false);
  });

  it('REQ-ENG-014 a correction needs a reason of 1 to 500 characters', () => {
    const base = { eventId: 7, newAt: at };
    expect(StepTimeCorrectionRequestSchema.safeParse({ ...base, reason: '' }).success).toBe(false);
    expect(
      StepTimeCorrectionRequestSchema.safeParse({ ...base, reason: 'x'.repeat(501) }).success,
    ).toBe(false);
    expect(
      StepTimeCorrectionRequestSchema.safeParse({ ...base, reason: 'Salah tekan' }).success,
    ).toBe(true);
  });
});
