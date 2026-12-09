import {
  PAUSE_REASON_LABELS,
  formatDateWib,
  formatTimeWib,
  type SpkDetailStep,
  type StepTimeEventView,
} from '@bmi/shared';
import { describe, expect, it } from 'vitest';
import {
  DISPLAY_TONES,
  displayStatusOf,
  displayStatusText,
  logOf,
  stepCardLine,
} from './step-card-times';

const NOW = new Date('2026-11-04T10:00:00+07:00');
const at = (time: string) => new Date(`2026-11-04T${time}+07:00`);

/** One step time event with the fields the card log reads. */
const event = (
  over: Pick<StepTimeEventView, 'id' | 'attemptNo' | 'event' | 'at'> & Partial<StepTimeEventView>,
): StepTimeEventView => ({
  stepId: 1,
  sequenceNo: 1,
  stepName: 'Stock',
  recordedAt: over.at,
  originalAt: null,
  pauseReason: null,
  note: null,
  enteredLate: false,
  clockFlag: false,
  recordedLate: false,
  actor: null,
  onBehalfOf: null,
  corrections: [],
  correctable: false,
  ...over,
});

/** One SPK detail step; the tests set only the fields a phase line reads. */
const step = (over: Partial<SpkDetailStep> = {}): SpkDetailStep => ({
  id: 1,
  sequenceNo: 1,
  name: 'Stock',
  status: 'Open',
  executorRoles: ['Warehouse_Manager'],
  assignee: null,
  openedAt: at('08:00:00').toISOString(),
  submittedAt: null,
  verifiedAt: null,
  verifiedBy: null,
  selfVerified: false,
  returnCount: 0,
  returned: false,
  icon: null,
  allowedActions: [],
  ...over,
});

const log = (events: StepTimeEventView[]) => logOf(events, 1);

describe('DEC-170 the display status of a step', () => {
  it('DEC-170 a returned step is Returned only while Open', () => {
    expect(displayStatusOf({ status: 'Open', returned: true })).toBe('Returned');
    expect(displayStatusOf({ status: 'In_Progress', returned: true })).toBe('In_Progress');
    expect(displayStatusOf({ status: 'Open', returned: false })).toBe('Open');
    expect(displayStatusText('Returned')).toBe('Returned');
    expect(displayStatusText('In_Progress')).toBe('In progress');
    expect(DISPLAY_TONES.Returned).toBe('danger');
    expect(DISPLAY_TONES.In_Progress).toBe('info');
  });
});

describe('DEC-170 the step card log and its phase line', () => {
  it('DEC-170 the last event is chosen by attempt, then id, not by a corrected time', () => {
    const facts = log([
      event({ id: 9, attemptNo: 1, event: 'Start', at: at('09:00:00').toISOString() }),
      // Attempt 2's Start was corrected to an earlier time than attempt 1's Start.
      event({ id: 3, attemptNo: 2, event: 'Return', at: at('09:30:00').toISOString() }),
      event({ id: 4, attemptNo: 2, event: 'Start', at: at('08:00:00').toISOString() }),
    ]);
    expect(facts.workingSince).toBe(at('08:00:00').toISOString());
    expect(facts.returnedAt).toBe(at('09:30:00').toISOString());
  });

  it('DEC-170 a paused step reads Paused with its reason; the latest Resume wins', () => {
    const paused = log([
      event({ id: 1, attemptNo: 1, event: 'Start', at: at('08:00:00').toISOString() }),
      event({
        id: 2,
        attemptNo: 1,
        event: 'Pause',
        at: at('08:30:00').toISOString(),
        pauseReason: 'Waiting_Parts',
      }),
    ]);
    expect(paused.pausedAt).toBe(at('08:30:00').toISOString());
    expect(paused.pauseReason).toBe('Waiting_Parts');
    expect(stepCardLine(step({ status: 'In_Progress' }), paused, null, NOW)).toBe(
      `Paused 08:30:00 · ${PAUSE_REASON_LABELS.Waiting_Parts}`,
    );

    const resumed = log([
      event({ id: 1, attemptNo: 1, event: 'Start', at: at('08:00:00').toISOString() }),
      event({
        id: 2,
        attemptNo: 1,
        event: 'Pause',
        at: at('08:30:00').toISOString(),
        pauseReason: 'Waiting_Parts',
      }),
      event({ id: 3, attemptNo: 1, event: 'Resume', at: at('09:00:00').toISOString() }),
    ]);
    expect(resumed.pausedAt).toBeNull();
    expect(stepCardLine(step({ status: 'In_Progress' }), resumed, null, NOW)).toBe(
      'Working since 09:00:00',
    );
  });

  it('DEC-170 a step with no Start or Resume event reads In progress without a time', () => {
    const noStart = log([
      event({ id: 1, attemptNo: 1, event: 'Open', at: at('08:00:00').toISOString() }),
    ]);
    expect(noStart.workingSince).toBeNull();
    expect(stepCardLine(step({ status: 'In_Progress' }), noStart, null, NOW)).toBe('In progress');
  });

  it('DEC-170 an Open step after a Return reads Returned; an In Progress one reads Working since', () => {
    const returned = log([
      event({ id: 1, attemptNo: 1, event: 'Open', at: at('08:00:00').toISOString() }),
      event({ id: 2, attemptNo: 1, event: 'Start', at: at('08:05:00').toISOString() }),
      event({ id: 3, attemptNo: 1, event: 'Submit', at: at('09:00:00').toISOString() }),
      event({ id: 4, attemptNo: 2, event: 'Return', at: at('09:30:00').toISOString() }),
    ]);
    expect(
      stepCardLine(step({ status: 'Open', returned: true, returnCount: 1 }), returned, null, NOW),
    ).toBe('Returned · waiting to start since 09:30:00');

    const restarted = log([
      ...returnedEvents(),
      event({ id: 5, attemptNo: 2, event: 'Start', at: at('09:40:00').toISOString() }),
    ]);
    expect(
      stepCardLine(
        step({ status: 'In_Progress', returned: true, returnCount: 1 }),
        restarted,
        null,
        NOW,
      ),
    ).toBe('Working since 09:40:00');
  });

  it('REQ-ENG-008 every phase line, with the WIB clock', () => {
    expect(stepCardLine(step(), log([]), null, NOW)).toBe('Waiting to start since 08:00:00');

    const submitted = log([
      event({
        id: 1,
        attemptNo: 1,
        event: 'Submit',
        at: at('09:10:05').toISOString(),
        actor: { name: 'Joko', role: 'Mechanic' },
      }),
    ]);
    expect(
      stepCardLine(
        step({ status: 'Submitted', submittedAt: at('09:10:05').toISOString() }),
        submitted,
        null,
        NOW,
      ),
    ).toBe('Submitted by Joko 09:10:05');

    const verified = step({
      status: 'Verified',
      verifiedAt: at('09:20:40').toISOString(),
      verifiedBy: { name: 'Sari', role: 'Planner' },
    });
    expect(stepCardLine(verified, log([]), null, NOW)).toBe('Verified by Sari 09:20:40');
    expect(stepCardLine({ ...verified, selfVerified: true }, log([]), null, NOW)).toBe(
      'Self-verified by Sari 09:20:40',
    );

    const locked = step({ sequenceNo: 3, status: 'Locked' });
    expect(stepCardLine(locked, log([]), 'Part Purchase', NOW)).toBe(
      'Opens when step 2 Part Purchase is submitted',
    );
    expect(stepCardLine(step({ sequenceNo: 1, status: 'Locked' }), log([]), null, NOW)).toBe(
      'Opens when the SPK is approved',
    );
    expect(stepCardLine(step({ status: 'Skipped' }), log([]), null, NOW)).toBe('Skipped');
  });

  it('DEC-170 Submitted without a submitter falls back to the assignee, then to no name', () => {
    const submitted = step({ status: 'Submitted', submittedAt: at('09:10:05').toISOString() });
    expect(
      stepCardLine(
        { ...submitted, assignee: { name: 'Agus', role: 'Mechanic' } },
        log([]),
        null,
        NOW,
      ),
    ).toBe('Submitted by Agus 09:10:05');
    expect(stepCardLine(submitted, log([]), null, NOW)).toBe('Submitted 09:10:05');
  });

  it('NFR-14 a WIB midnight value takes the date; a same-day value does not', () => {
    const now = new Date('2026-11-04T17:05:00Z'); // 2026-11-05 00:05 WIB
    const previousDay = new Date('2026-11-04T16:55:00Z'); // 2026-11-04 23:55 WIB
    const sameDay = new Date('2026-11-04T17:02:00Z'); // 2026-11-05 00:02 WIB
    expect(formatDateWib(previousDay)).toBe('2026-11-04');
    expect(formatTimeWib(previousDay)).toBe('23:55:00');
    expect(
      stepCardLine(
        step({ status: 'Submitted', submittedAt: previousDay.toISOString() }),
        log([]),
        null,
        now,
      ),
    ).toBe('Submitted 2026-11-04 23:55:00');
    expect(
      stepCardLine(
        step({ status: 'Submitted', submittedAt: sameDay.toISOString() }),
        log([]),
        null,
        now,
      ),
    ).toBe('Submitted 00:02:00');
  });
});

/** The events before a Return, so a later Start is attempt 2. */
function returnedEvents(): StepTimeEventView[] {
  return [
    event({ id: 1, attemptNo: 1, event: 'Open', at: at('08:00:00').toISOString() }),
    event({ id: 2, attemptNo: 1, event: 'Start', at: at('08:05:00').toISOString() }),
    event({ id: 3, attemptNo: 1, event: 'Submit', at: at('09:00:00').toISOString() }),
    event({ id: 4, attemptNo: 2, event: 'Return', at: at('09:30:00').toISOString() }),
  ];
}
