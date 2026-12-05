import { describe, expect, it } from 'vitest';
import type { StoredTimeEvent } from '../../ports/engine.js';
import { timeEventView } from './step-time-view.js';

const at = new Date('2026-11-04T04:10:00Z');
const thirtyMinutesLater = new Date('2026-11-04T04:40:00Z');

const event = (change: Partial<StoredTimeEvent>): StoredTimeEvent => ({
  id: 1,
  stepId: 3,
  attemptNo: 1,
  event: 'Start',
  at,
  eventAt: at,
  recordedAt: thirtyMinutesLater,
  pauseReason: null,
  note: null,
  enteredLate: false,
  clockFlag: false,
  actorId: 7,
  actor: { name: 'Agus', role: 'Mechanic' },
  onBehalfOf: null,
  corrections: [],
  ...change,
});

const step = { sequenceNo: 3, name: 'Mechanic Action' };

describe('TASK-204 the step time event view (DEC-153)', () => {
  it('DEC-153 an offline action received 30 minutes later shows as recorded later', () => {
    expect(timeEventView(event({}), step, false).recordedLate).toBe(true);
  });

  it('REQ-ENG-014 an entered start is back-dated on purpose and is not recorded later', () => {
    const entered = event({ enteredLate: true, note: 'Forgot to press Start' });
    expect(timeEventView(entered, step, false).recordedLate).toBe(false);
  });

  it('DEC-152 only a Start, Pause, Resume or Submit of a correctable step is correctable', () => {
    expect(timeEventView(event({}), step, true).correctable).toBe(true);
    expect(timeEventView(event({ event: 'Open' }), step, true).correctable).toBe(false);
    expect(timeEventView(event({}), step, false).correctable).toBe(false);
  });
});
