import type { SpkDetail as Detail, StepTimeEventView } from '@bmi/shared';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SpksApi } from '../../lib/spks-api';
import { SpkDetail } from './SpkDetail';

afterEach(cleanup);

const detail: Detail = {
  spk: {
    id: 9,
    spkNumber: 'SPK-2611040139',
    vehicle: { id: 7, licensePlate: 'B 9012 KX', className: 'Tractor head' },
    title: 'PM 20.000 km',
    category: 'PM',
    priority: 'High',
    requiresDowntime: true,
    description: 'Service.',
    requestSource: 'Manual_Planner',
    status: 'In_Progress',
    stepCount: 3,
    version: 3,
    allowedActions: [],
  },
  vehicle: {
    id: 7,
    licensePlate: 'B 9012 KX',
    className: 'Tractor head',
    unitKind: 'Powered',
    currentOdometer: 48210,
  },
  createdBy: { name: 'Sari', role: 'Planner' },
  steps: [
    {
      id: 1,
      sequenceNo: 1,
      name: 'Stock',
      status: 'Verified',
      executorRoles: ['Warehouse_Manager'],
      assignee: { name: 'Andi', role: 'Warehouse_Manager' },
      openedAt: '2026-11-03T00:00:00Z',
      submittedAt: '2026-11-03T01:02:11Z',
      verifiedAt: '2026-11-03T01:20:40Z',
      verifiedBy: { name: 'Sari', role: 'Planner' },
      selfVerified: false,
      returnCount: 0,
      returned: false,
      icon: 'box',
      allowedActions: [],
    },
    {
      id: 2,
      sequenceNo: 2,
      name: 'Part Purchase',
      status: 'Open',
      executorRoles: ['Field_Coordinator'],
      assignee: null,
      openedAt: '2026-11-03T01:02:11Z',
      submittedAt: null,
      verifiedAt: null,
      verifiedBy: null,
      selfVerified: false,
      returnCount: 0,
      returned: false,
      icon: 'cart',
      allowedActions: [],
    },
    {
      id: 3,
      sequenceNo: 3,
      name: 'Mechanic Action',
      status: 'Locked',
      executorRoles: ['Mechanic'],
      assignee: null,
      openedAt: null,
      submittedAt: null,
      verifiedAt: null,
      verifiedBy: null,
      selfVerified: false,
      returnCount: 0,
      returned: false,
      icon: 'wrench',
      allowedActions: [],
    },
  ],
  approvals: [
    {
      stage: 'Creation',
      action: 'Submit',
      by: { name: 'Sari', role: 'Planner' },
      actedAt: '2026-11-02T08:12:03Z',
      note: null,
      selfApproved: false,
    },
    {
      stage: 'Creation',
      action: 'Approve',
      by: { name: 'Budi S.', role: 'Supervisor' },
      actedAt: '2026-11-02T09:40:12Z',
      note: null,
      selfApproved: false,
    },
  ],
  timeEvents: [],
  costs: {
    labor: '0.00',
    parts: '1240000.00',
    document: '0.00',
    stooring: '0.00',
    total: '1240000.00',
  },
  // DEC-166, DEC-167: the server answers the completion card's actions and disabled reason.
  completion: { refusal: null, allowedActions: [] },
  workflow: { gateways: [], edges: [], decisions: [], events: [] },
};

const ok = <T,>(data: T) => Promise.resolve({ ok: true as const, data });

/** One step time event of step 2 (TASK-204), as SPKDetail receives it. */
const timeEvent = (change: Partial<StepTimeEventView> = {}): StepTimeEventView => ({
  id: 9,
  stepId: 2,
  sequenceNo: 2,
  stepName: 'Part Purchase',
  attemptNo: 1,
  event: 'Start',
  at: '2026-11-03T02:30:00Z',
  recordedAt: '2026-11-03T02:30:00Z',
  originalAt: null,
  pauseReason: null,
  note: null,
  enteredLate: false,
  clockFlag: false,
  recordedLate: false,
  actor: { name: 'Agus', role: 'Field_Coordinator' },
  onBehalfOf: null,
  corrections: [],
  correctable: false,
  ...change,
});

describe('TASK-318 workflow decision History', () => {
  it('REQ-ENG-021/REQ-ENG-024 merges read-only workflow events newest first with WIB time, source and branch outcome', async () => {
    const workflow = {
      gateways: [],
      edges: [],
      decisions: [],
      events: [
        {
          id: 2,
          event: 'decision_recorded',
          nodeKind: 'Step' as const,
          nodeId: 2,
          nodeTitle: 'Pick parts',
          edgeId: null,
          decisionId: 7,
          actor: { name: 'Sari', role: 'Planner' as const },
          at: '2026-11-03T03:00:00Z',
          outcome: 'Manual',
          source: 'Manual',
          activeBranchKeys: ['parts'],
          notTakenBranchKeys: ['skip'],
          detail: {},
        },
        {
          id: 1,
          event: 'split_evaluated',
          nodeKind: 'Step' as const,
          nodeId: 2,
          nodeTitle: 'Pick parts',
          edgeId: null,
          decisionId: 7,
          actor: null,
          at: '2026-11-03T02:00:00Z',
          outcome: 'Needs_Decision',
          source: null,
          activeBranchKeys: [],
          notTakenBranchKeys: [],
          detail: {},
        },
        {
          id: 3,
          event: 'gateway_done',
          nodeKind: 'Gateway' as const,
          nodeId: 1,
          nodeTitle: 'AND split',
          edgeId: null,
          decisionId: null,
          actor: null,
          at: '2026-11-03T01:00:00Z',
          outcome: 'Done',
          source: 'Auto',
          activeBranchKeys: ['a'],
          notTakenBranchKeys: ['b'],
          detail: {},
        },
      ],
    };
    await show(vi.fn(() => ok({ detail: { ...detail, workflow } })));
    await act(async () => {
      fireEvent.click(screen.getByRole('tab', { name: 'History' }));
    });
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows[0]?.textContent).toBe(
      '2026-11-03 10:00:00Planner SariPick parts decided · Manual · source Manual · taken parts · not taken skip',
    );
    expect(rows[1]?.textContent).toBe(
      '2026-11-03 09:00:00SystemPick parts evaluated · Needs_Decision',
    );
    expect(rows[2]?.textContent).toBe(
      '2026-11-03 08:00:00SystemAND split done · Done · source Auto · taken a · not taken b',
    );
    expect(screen.queryByRole('button', { name: /Decide/i })).toBeNull();
  });
});

/** 12:00 WIB on 2026-11-03, the day of the fixtures; the card dates stay off that day. */
const NOW = new Date('2026-11-03T05:00:00Z');

async function show(getDetail = vi.fn(() => ok({ detail })), now = NOW) {
  await act(async () => {
    render(
      <SpkDetail api={{ getDetail } as unknown as SpksApi} id={9} navigate={vi.fn()} now={now} />,
    );
  });
  return getDetail;
}

describe('SPKDetail (REQ-SPK-011, DEC-127)', () => {
  it('REQ-SPK-011 the header, subline, step tracker and step cards', async () => {
    const getDetail = await show();
    expect(getDetail).toHaveBeenCalledWith(9);
    expect(screen.getByText('Surat Perintah Kerja / SPK-2611040139')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'PM 20.000 km' })).toBeTruthy();
    expect(screen.getByText('High')).toBeTruthy();
    expect(screen.getByText(/created by Planner Sari/).textContent).toContain(
      'approved by Supervisor Budi S.',
    );
    expect(screen.getByText('Stock · Warehouse Manager Andi')).toBeTruthy();
    expect(screen.getByText('Verified by Sari 08:20:40')).toBeTruthy();
    expect(screen.getByText('Part Purchase · Field Coordinator')).toBeTruthy();
    expect(screen.getByText('Opens when step 2 Part Purchase is submitted')).toBeTruthy();
    expect(screen.getByRole('listitem', { current: 'step' }).textContent).toContain(
      'Part Purchase',
    );
    expect(screen.getByText('Rp 1.240.000')).toBeTruthy();
  });

  it('ui.md 7.5 ApprovalBlock: the creation stamp is set, completion waits', async () => {
    await show();
    expect(screen.getByText('Supervisor Budi S.')).toBeTruthy();
    expect(screen.getByText('Not requested yet')).toBeTruthy();
  });

  it('REQ-SPK-011 History lists the approval rows, newest first', async () => {
    await show();
    await act(async () => {
      fireEvent.click(screen.getByRole('tab', { name: 'History' }));
    });
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows.map((row) => row.textContent)).toEqual([
      '2026-11-02 16:40:12Supervisor Budi S.Approved creation',
      '2026-11-02 15:12:03Planner SariSubmitted for approval',
    ]);
  });

  it('REQ-SPK-011 DEC-145 after a step submit SPKDetail shows Submitted and the opened step, with no submit button', async () => {
    const submitted: Detail = {
      ...detail,
      steps: detail.steps.map((step) =>
        step.sequenceNo === 2
          ? { ...step, status: 'Submitted', submittedAt: '2026-11-03T02:10:00Z' }
          : step.sequenceNo === 3
            ? {
                ...step,
                status: 'Open',
                openedAt: '2026-11-03T02:10:00Z',
                allowedActions: ['submit'],
              }
            : step,
      ),
      timeEvents: [
        timeEvent({
          id: 8,
          event: 'Submit',
          at: '2026-11-03T02:10:00Z',
          actor: { name: 'Agus', role: 'Field_Coordinator' },
        }),
      ],
    };
    await show(vi.fn(() => ok({ detail: submitted })));
    expect(screen.getByText('Submitted by Agus 09:10:00')).toBeTruthy();
    expect(screen.getByText('Waiting to start since 09:10:00')).toBeTruthy();
    expect(screen.queryByText('Opens when step 2 Part Purchase is submitted')).toBeNull();
    expect(screen.queryByRole('button', { name: /submit/i })).toBeNull();
    // DEC-147: the opened step is the current one, not the step waiting for verification.
    expect(screen.getByRole('listitem', { current: 'step' }).textContent).toContain(
      'Mechanic Action',
    );
  });

  it('DESIGN.md an In Progress SPK wears the petrol (info) pill', async () => {
    await show();
    expect(screen.getByText('In progress').className).toContain('pill-info');
  });

  it('DEC-127 what later tasks build is not shown', async () => {
    await show();
    for (const name of ['Parts and services', 'Cost', 'Change requests']) {
      expect(screen.queryByRole('tab', { name })).toBeNull();
    }
    for (const name of [
      'Raise change request',
      'Cancel SPK',
      'Reverse issue',
      'Assign step',
      'Reassign',
      'Correct time',
      'Open step',
    ]) {
      expect(screen.queryByRole('button', { name })).toBeNull();
      expect(screen.queryByRole('link', { name })).toBeNull();
    }
    expect(screen.queryByText(/Report reference/)).toBeNull();
    expect(screen.queryByText('Planned day')).toBeNull();
    expect(screen.queryByText('Work location')).toBeNull();
    // TASK-212 (DEC-171): the one-page document is built now, for every spk.view holder.
    expect(screen.getByRole('link', { name: 'SPK document' }).getAttribute('href')).toBe(
      '/spk/9/document',
    );
  });

  it('REQ-ENG-012 DEC-152 Open step shows when the step lists an execute action', async () => {
    const startable: Detail = {
      ...detail,
      steps: detail.steps.map((step) =>
        step.sequenceNo === 2 ? { ...step, allowedActions: ['start', 'startEarlier'] } : step,
      ),
    };
    await show(vi.fn(() => ok({ detail: startable })));
    const links = screen.getAllByRole('link', { name: 'Open step' });
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/spk/9/steps/2']);
  });

  it('REQ-ENG-014 DEC-152 Correct time shows only when a time event is correctable, and opens the dialog', async () => {
    const corrected: Detail = { ...detail, timeEvents: [timeEvent({ correctable: true })] };
    await act(async () => {
      render(
        <SpkDetail
          api={{ getDetail: vi.fn(() => ok({ detail: corrected })) } as unknown as SpksApi}
          steps={{ correctTime: vi.fn() }}
          id={9}
          navigate={vi.fn()}
        />,
      );
    });
    fireEvent.click(screen.getByRole('button', { name: 'Correct time' }));
    expect(screen.getByRole('dialog', { name: 'Correct step time' })).toBeTruthy();
    cleanup();
    await show(
      vi.fn(() => ok({ detail: { ...detail, timeEvents: [timeEvent({ correctable: false })] } })),
    );
    expect(screen.queryByRole('button', { name: 'Correct time' })).toBeNull();
  });

  it('REQ-SPK-011 DEC-153 History merges approvals, step time events and corrections, newest first', async () => {
    const withTimes: Detail = {
      ...detail,
      timeEvents: [
        timeEvent({
          id: 1,
          event: 'Open',
          at: '2026-11-03T01:02:11Z',
          actor: null,
        }),
        timeEvent({
          id: 2,
          event: 'Start',
          at: '2026-11-03T02:22:00Z',
          enteredLate: true,
          note: 'Forgot to press Start',
          onBehalfOf: 'Bengkel Maju',
          corrections: [
            {
              oldAt: '2026-11-03T02:30:00Z',
              newAt: '2026-11-03T02:22:00Z',
              reason: 'Started on the hour',
              by: { name: 'Yusuf', role: 'System_Admin' },
              correctedAt: '2026-11-03T05:00:00Z',
            },
          ],
        }),
        timeEvent({
          id: 3,
          event: 'Pause',
          at: '2026-11-03T03:00:00Z',
          pauseReason: 'Break_Shift_End',
          recordedLate: true,
          clockFlag: true,
        }),
      ],
    };
    await show(vi.fn(() => ok({ detail: withTimes })));
    await act(async () => {
      fireEvent.click(screen.getByRole('tab', { name: 'History' }));
    });
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows.map((row) => row.textContent)).toEqual([
      '2026-11-03 12:00:00System Admin YusufCorrected the Start of step 2 Part Purchase from 09:30:00 to 09:22:00: Started on the hour',
      '2026-11-03 10:00:00Field Coordinator AgusPaused step 2 Part Purchase: Break or shift ended · recorded later (offline) · phone clock off by more than 10 minutes',
      '2026-11-03 09:22:00Field Coordinator AgusStarted step 2 Part Purchase from 09:22:00: Forgot to press Start for Bengkel Maju',
      '2026-11-03 08:02:11SystemOpened step 2 Part Purchase',
      '2026-11-02 16:40:12Supervisor Budi S.Approved creation',
      '2026-11-02 15:12:03Planner SariSubmitted for approval',
    ]);
  });

  it('REQ-SPK-011 an SPK that does not exist shows the sentence', async () => {
    await show(
      vi.fn(() =>
        Promise.resolve({ ok: false as const, status: 404, message: 'This SPK does not exist.' }),
      ) as never,
    );
    expect(screen.getByRole('alert').textContent).toBe('This SPK does not exist.');
  });
});

describe('SPKDetail Cancel SPK for an Approver (REQ-SPK-011, T15, DEC-140)', () => {
  const approverDetail: Detail = {
    ...detail,
    spk: { ...detail.spk, allowedActions: ['approverCancel'] },
  };
  const cancelledDetail: Detail = {
    ...detail,
    spk: { ...detail.spk, status: 'Cancelled', version: 4, allowedActions: [] },
    approvals: [
      ...detail.approvals,
      {
        stage: 'Completion',
        action: 'Cancel',
        by: { name: 'Budi S.', role: 'Supervisor' },
        actedAt: '2026-11-03T03:00:00Z',
        note: 'Vehicle sold',
        selfApproved: false,
      },
    ],
  };

  it('REQ-SPK-011 DEC-93 Cancel SPK shows only when allowedActions holds approverCancel', async () => {
    await show(vi.fn(() => ok({ detail: approverDetail })));
    expect(screen.getByRole('button', { name: 'Cancel SPK' })).toBeTruthy();
  });

  it('REQ-SPK-008 Cancel SPK opens CancelSPK; after the cancel SPKDetail shows Cancelled and the History row', async () => {
    const getDetail = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, data: { detail: approverDetail } })
      .mockResolvedValueOnce({ ok: true, data: { detail: cancelledDetail } });
    const approverCancel = vi.fn(() => ok({ spk: cancelledDetail.spk }));
    await act(async () => {
      render(
        <SpkDetail
          api={{ getDetail, approverCancel } as unknown as SpksApi}
          id={9}
          navigate={vi.fn()}
        />,
      );
    });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel SPK' }));
    const dialog = screen.getByRole('dialog', { name: 'Cancel SPK-2611040139?' });
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Vehicle sold' } });
    const confirm = [...dialog.querySelectorAll('button')].find(
      (button) => button.textContent === 'Cancel SPK',
    );
    await act(async () => {
      if (confirm) fireEvent.click(confirm);
    });
    expect(approverCancel).toHaveBeenCalledWith(
      9,
      { version: 3, reason: 'Vehicle sold' },
      expect.any(String),
    );
    expect(getDetail).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Cancelled')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cancel SPK' })).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole('tab', { name: 'History' }));
    });
    expect(screen.getByText('Cancelled the SPK: Vehicle sold')).toBeTruthy();
  });
});

describe('TASK-205 verification on SPKDetail (REQ-ENG-005, REQ-ENG-007, DEC-154)', () => {
  const withStep = (sequenceNo: number, change: Partial<Detail['steps'][number]>): Detail => ({
    ...detail,
    steps: detail.steps.map((step) =>
      step.sequenceNo === sequenceNo ? { ...step, ...change } : step,
    ),
  });
  const submitted = withStep(2, {
    status: 'Submitted',
    assignee: { name: 'Joko', role: 'Mechanic' },
    submittedAt: '2026-11-03T07:10:05Z',
    allowedActions: ['verify', 'return'],
  });

  it('REQ-ENG-005 a step that lists verify and return shows Verify and Return; View step on every card without Open step', async () => {
    await show(vi.fn(() => ok({ detail: submitted })));
    expect(screen.getByRole('link', { name: 'Verify' }).getAttribute('href')).toBe(
      '/spk/9/steps/2/verify',
    );
    expect(screen.getByRole('link', { name: 'Return' }).getAttribute('href')).toBe(
      '/spk/9/steps/2/verify?focus=note',
    );
    expect(
      screen.getAllByRole('link', { name: 'View step' }).map((link) => link.getAttribute('href')),
    ).toEqual(['/spk/9/steps/1', '/spk/9/steps/2', '/spk/9/steps/3']);
    expect(document.querySelector('.stepcard.mine')).toBeNull();
  });

  it('DEC-93 Verify and Return hide when the step does not list them', async () => {
    await show(
      vi.fn(() => ok({ detail: withStep(2, { status: 'Submitted', allowedActions: [] }) })),
    );
    expect(screen.queryByRole('link', { name: 'Verify' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Return' })).toBeNull();
  });

  it('REQ-ENG-007 a self-verified step reads self-verified by', async () => {
    await show(
      vi.fn(() =>
        ok({
          detail: withStep(1, {
            selfVerified: true,
            verifiedBy: { name: 'Yusuf', role: 'System_Admin' },
          }),
        }),
      ),
    );
    expect(screen.getByText('Self-verified by Yusuf 08:20:40')).toBeTruthy();
  });

  it('REQ-ENG-015 a returned Open step wears the pill Returned and waits to start since the Return', async () => {
    await show(
      vi.fn(() =>
        ok({
          detail: {
            ...withStep(2, {
              status: 'Open',
              returned: true,
              returnCount: 1,
              openedAt: '2026-11-03T01:00:00Z',
            }),
            timeEvents: [
              timeEvent({ id: 7, event: 'Return', attemptNo: 2, at: '2026-11-03T08:02:44Z' }),
            ],
          },
        }),
      ),
    );
    expect(screen.getByText('Returned', { selector: '.pill' })).toBeTruthy();
    expect(screen.getByText('Returned · waiting to start since 15:02:44')).toBeTruthy();
    // The tracker uses the same display status (final review M9).
    expect(screen.getByRole('listitem', { current: 'step' }).textContent).toContain('Returned');
  });

  it('DEC-170 a returned step that restarted reads Working since, not Returned', async () => {
    await show(
      vi.fn(() =>
        ok({
          detail: {
            ...withStep(2, {
              status: 'In_Progress',
              returned: true,
              returnCount: 1,
              allowedActions: ['start', 'pause'],
            }),
            timeEvents: [
              timeEvent({ id: 7, event: 'Return', attemptNo: 2, at: '2026-11-03T09:30:00+07:00' }),
              timeEvent({
                id: 8,
                event: 'Start',
                attemptNo: 2,
                at: '2026-11-03T09:40:00+07:00',
              }),
            ],
          },
        }),
      ),
    );
    const card = document.querySelector('.stepcard.mine') as HTMLElement;
    expect(within(card).getByText('Working since 09:40:00')).toBeTruthy();
    expect(within(card).getByText('In progress')).toBeTruthy();
    expect(within(card).queryByText(/^Returned/)).toBeNull();
  });

  it('REQ-SPK-011 DEC-170 an In Progress step reads Working since and its card is mine', async () => {
    await show(
      vi.fn(() =>
        ok({
          detail: {
            ...withStep(2, {
              status: 'In_Progress',
              allowedActions: ['start', 'pause'],
            }),
            timeEvents: [timeEvent({ id: 1, event: 'Start', at: '2026-11-03T02:30:00Z' })],
          },
        }),
      ),
    );
    const card = document.querySelector('.stepcard.mine') as HTMLElement;
    expect(card.textContent).toContain('Part Purchase');
    expect(within(card).getByText('Working since 09:30:00')).toBeTruthy();
    expect(within(card).getByText('In progress')).toBeTruthy();
    expect(within(card).getByTestId('module-icon').getAttribute('data-icon')).toBe('cart');
  });

  it('DEC-170 a paused step reads Paused with its reason; its pill stays In progress', async () => {
    await show(
      vi.fn(() =>
        ok({
          detail: {
            ...withStep(2, { status: 'In_Progress', allowedActions: ['resume'] }),
            timeEvents: [
              timeEvent({ id: 2, event: 'Start', at: '2026-11-03T02:30:00Z' }),
              timeEvent({
                id: 3,
                event: 'Pause',
                at: '2026-11-03T02:45:00Z',
                pauseReason: 'Waiting_Parts',
              }),
            ],
          },
        }),
      ),
    );
    const card = document.querySelector('.stepcard.mine') as HTMLElement;
    expect(within(card).getByText('Paused 09:45:00 · Waiting for parts')).toBeTruthy();
    expect(within(card).getByText('In progress')).toBeTruthy();
  });

  it('DEC-170 a step with no Start or Resume event reads In progress without a time', async () => {
    await show(
      vi.fn(() =>
        ok({ detail: withStep(2, { status: 'In_Progress', allowedActions: ['pause'] }) }),
      ),
    );
    const card = document.querySelector('.stepcard.mine') as HTMLElement;
    expect(within(card).getAllByText('In progress')).toHaveLength(2);
    expect(card.textContent).not.toContain('Working since');
  });

  it('DEC-170 the card of a step the user cannot open has no red outline', async () => {
    await show();
    expect(document.querySelector('.stepcard.mine')).toBeNull();
  });

  it('DEC-170 a corrected Start that moves earlier does not reorder the phase', async () => {
    await show(
      vi.fn(() =>
        ok({
          detail: {
            ...withStep(2, {
              status: 'In_Progress',
              returned: true,
              returnCount: 1,
              allowedActions: ['pause'],
            }),
            timeEvents: [
              timeEvent({ id: 9, event: 'Start', attemptNo: 1, at: '2026-11-03T02:30:00Z' }),
              timeEvent({ id: 3, event: 'Return', attemptNo: 2, at: '2026-11-03T02:35:00Z' }),
              timeEvent({ id: 4, event: 'Start', attemptNo: 2, at: '2026-11-03T01:00:00Z' }),
            ],
          },
        }),
      ),
    );
    expect(screen.getByText('Working since 08:00:00')).toBeTruthy();
  });

  it('NFR-14 a card value on another WIB day carries the date', async () => {
    await show(
      vi.fn(() => ok({ detail })),
      new Date('2026-11-04T05:00:00Z'),
    );
    expect(screen.getByText('Verified by Sari 2026-11-03 08:20:40')).toBeTruthy();
  });

  it('ui.md 7.4 SPKDetailVerify while Pending_Verification: verify-style cards, no tracker, no Context card', async () => {
    const pending: Detail = {
      ...submitted,
      spk: { ...submitted.spk, status: 'Pending_Verification' },
      steps: submitted.steps.map((step) =>
        step.sequenceNo === 3
          ? { ...step, status: 'Verified', verifiedBy: { name: 'Sari', role: 'Planner' } }
          : step,
      ),
    };
    await show(
      vi.fn(() =>
        ok({
          detail: {
            ...pending,
            timeEvents: [
              timeEvent({
                id: 8,
                event: 'Submit',
                at: '2026-11-03T07:10:05Z',
                actor: { name: 'Yusuf', role: 'System_Admin' },
              }),
            ],
          },
        }),
      ),
    );
    expect(screen.queryByRole('list', { name: 'Steps' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Context' })).toBeNull();
    expect(screen.getByText('Submitted by Yusuf 14:10:05')).toBeTruthy();
    expect(screen.getAllByText('Verified by Sari')).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'Verify' })).toBeTruthy();
    expect(screen.getByText('Not requested yet')).toBeTruthy();
    // The Verify variant has no tracker, context or outline, but every card keeps View step.
    expect(document.querySelector('.stepcard.mine')).toBeNull();
    expect(
      screen.getAllByRole('link', { name: 'View step' }).map((link) => link.getAttribute('href')),
    ).toEqual(['/spk/9/steps/1', '/spk/9/steps/2', '/spk/9/steps/3']);
  });

  it('REQ-SPK-011 History reads Verified with its note, Self-verified and Returned with its note', async () => {
    const decided: Detail = {
      ...withStep(1, { selfVerified: true }),
      approvals: [],
      timeEvents: [
        timeEvent({ id: 1, event: 'Verify', note: 'pads fitted', at: '2026-11-03T03:00:00Z' }),
        timeEvent({
          id: 2,
          stepId: 1,
          sequenceNo: 1,
          stepName: 'Stock',
          event: 'Verify',
          at: '2026-11-03T02:00:00Z',
        }),
        timeEvent({
          id: 3,
          event: 'Return',
          note: 'add a photo',
          attemptNo: 2,
          at: '2026-11-03T01:00:00Z',
        }),
      ],
    };
    await show(vi.fn(() => ok({ detail: decided })));
    await act(async () => {
      fireEvent.click(screen.getByRole('tab', { name: 'History' }));
    });
    const whats = screen
      .getAllByRole('row')
      .slice(1)
      .map((row) => row.lastChild?.textContent);
    expect(whats).toEqual([
      'Verified step 2 Part Purchase: pads fitted',
      'Self-verified step 1 Stock',
      'Returned step 2 Part Purchase: add a photo',
    ]);
  });
});

describe('TASK-206 Assign and Reassign on the step card (REQ-ENG-011, DEC-156)', () => {
  const withActions = (assignee: Detail['steps'][number]['assignee']): Detail => ({
    ...detail,
    steps: detail.steps.map((step) =>
      step.sequenceNo === 2 ? { ...step, assignee, allowedActions: ['assign'] } : step,
    ),
  });

  async function showAssign(shown: Detail) {
    const steps = {
      correctTime: vi.fn(),
      assignees: vi.fn(() =>
        ok({
          users: [{ id: 6, name: 'Dedi', role: 'Field_Coordinator' as const }],
          assignee: null,
        }),
      ),
      assign: vi.fn(() => ok({})),
    };
    const getDetail = vi.fn(() => ok({ detail: shown }));
    await act(async () => {
      render(
        <SpkDetail
          api={{ getDetail } as unknown as SpksApi}
          steps={steps as never}
          id={9}
          navigate={vi.fn()}
        />,
      );
    });
    return { steps, getDetail };
  }

  it('DEC-93 Assign shows on a card whose step lists assign and has no assignee; Reassign when it has one', async () => {
    await showAssign(withActions(null));
    expect(screen.getAllByRole('button', { name: 'Assign' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Reassign' })).toBeNull();
    // An assign-only card is not the user's step: no red outline.
    expect(document.querySelector('.stepcard.mine')).toBeNull();
    cleanup();
    await showAssign(withActions({ name: 'Agus', role: 'Field_Coordinator' }));
    expect(screen.getAllByRole('button', { name: 'Reassign' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Assign' })).toBeNull();
  });

  it('DEC-93 no Assign button when no step lists assign', async () => {
    await showAssign(detail);
    expect(screen.queryByRole('button', { name: /^(Re)?[Aa]ssign$/ })).toBeNull();
  });

  it('REQ-ENG-011 Assign opens AssignStep for that step; a done assign reloads the SPK', async () => {
    const { steps, getDetail } = await showAssign(withActions(null));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Assign' }));
    });
    expect(steps.assignees).toHaveBeenCalledWith(9, 2);
    const dialog = screen.getByRole('dialog', { name: 'Assign step 2 Part Purchase' });
    fireEvent.change(screen.getByLabelText('Assign to'), { target: { value: '6' } });
    await act(async () => {
      fireEvent.click(dialog.querySelector('button.btn-primary') as HTMLButtonElement);
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(getDetail).toHaveBeenCalledTimes(2);
  });
});

describe('TASK-210 the Completion card (DEC-166, DEC-167)', () => {
  const verifying = (change: Partial<Detail> = {}): Detail => ({
    ...detail,
    spk: { ...detail.spk, status: 'Pending_Verification' },
    ...change,
  });

  async function showCard(change: Partial<Detail> = {}) {
    const getDetail = vi.fn(() => ok({ detail: verifying(change) }));
    const navigate = vi.fn();
    const requestCompletion = vi.fn(() =>
      ok({
        spk: {
          id: 9,
          status: 'Pending_Verification',
          version: detail.spk.version + 1,
          completionRequestedAt: '2026-12-08T00:00:00Z',
        },
      }),
    );
    const api = { getDetail, requestCompletion } as unknown as SpksApi;
    await act(async () => {
      render(<SpkDetail api={api} id={9} navigate={navigate} />);
    });
    return { api, navigate, getDetail };
  }

  it('DEC-166 the Planner requests completion at the version on screen', async () => {
    const { api } = await showCard({ completion: { refusal: null, allowedActions: ['request'] } });
    const card = screen.getByRole('region', { name: 'Completion' });
    await act(async () => {
      fireEvent.click(within(card).getByRole('button', { name: 'Request completion approval' }));
    });
    expect(api.requestCompletion).toHaveBeenCalledWith(
      9,
      { version: detail.spk.version },
      expect.any(String),
    );
  });

  it('AC-ENG-002 the request is disabled with its reason', async () => {
    await showCard({
      completion: {
        refusal:
          'Every step must be verified or skipped before you can request completion approval.',
        allowedActions: [],
      },
    });
    const card = screen.getByRole('region', { name: 'Completion' });
    expect(
      (
        within(card).getByRole('button', {
          name: 'Request completion approval',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(within(card).getByText(/Every step must be verified or skipped/)).toBeTruthy();
  });

  it('DEC-167 an Approver opens CompletionReview from the requested card', async () => {
    const requested = {
      stage: 'Completion' as const,
      action: 'Request_Completion' as const,
      by: { name: 'Sari', role: 'Planner' as const },
      actedAt: '2026-12-08T00:00:00Z',
      note: null,
      selfApproved: false,
    };
    const { navigate } = await showCard({
      approvals: [...detail.approvals, requested],
      completion: { refusal: null, allowedActions: ['approve', 'reject'] },
    });
    const card = screen.getByRole('region', { name: 'Completion' });
    await act(async () => {
      fireEvent.click(within(card).getByRole('button', { name: 'Approve completion' }));
    });
    expect(navigate).toHaveBeenCalledWith('/approvals/spk/9/completion');
    await act(async () => {
      fireEvent.click(within(card).getByRole('button', { name: 'Reject' }));
    });
    expect(navigate).toHaveBeenCalledWith('/approvals/spk/9/completion?focus=reason');
  });

  it('DEC-167 [C2] after a rejection the Request is offered again', async () => {
    const requested = {
      stage: 'Completion' as const,
      action: 'Request_Completion' as const,
      by: { name: 'Sari', role: 'Planner' as const },
      actedAt: '2026-12-08T00:00:00Z',
      note: null,
      selfApproved: false,
    };
    const rejected = {
      stage: 'Completion' as const,
      action: 'Reject' as const,
      by: { name: 'Budi', role: 'Supervisor' as const },
      actedAt: '2026-12-08T01:00:00Z',
      note: 'Not finished.',
      selfApproved: false,
    };
    await showCard({
      approvals: [...detail.approvals, requested, rejected],
      completion: { refusal: null, allowedActions: ['request'] },
    });
    const card = screen.getByRole('region', { name: 'Completion' });
    expect(
      (
        within(card).getByRole('button', {
          name: 'Request completion approval',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
    expect(within(card).queryByText(/^Completion requested by/)).toBeNull();
  });

  it('DEC-167 [C2] a re-request after a rejection waits again', async () => {
    const event = (action: 'Request_Completion' | 'Reject', actedAt: string) => ({
      stage: 'Completion' as const,
      action,
      by: { name: 'Sari', role: 'Planner' as const },
      actedAt,
      note: action === 'Reject' ? 'Not finished.' : null,
      selfApproved: false,
    });
    await showCard({
      approvals: [
        ...detail.approvals,
        event('Request_Completion', '2026-12-08T00:00:00Z'),
        event('Reject', '2026-12-08T01:00:00Z'),
        event('Request_Completion', '2026-12-08T02:00:00Z'),
      ],
      completion: { refusal: null, allowedActions: ['approve', 'reject'] },
    });
    const card = screen.getByRole('region', { name: 'Completion' });
    expect(within(card).getByText(/^Completion requested by/)).toBeTruthy();
    expect(within(card).queryByRole('button', { name: 'Request completion approval' })).toBeNull();
  });

  it('DEC-167 [C2] the request key rotates after a success', async () => {
    const { api } = await showCard({
      completion: { refusal: null, allowedActions: ['request'] },
    });
    const card = screen.getByRole('region', { name: 'Completion' });
    const button = within(card).getByRole('button', { name: 'Request completion approval' });
    await act(async () => {
      fireEvent.click(button);
    });
    await act(async () => {
      fireEvent.click(button);
    });
    const calls = (api.requestCompletion as unknown as { mock: { calls: unknown[][] } }).mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[0]?.[2]).not.toBe(calls[1]?.[2]);
  });
});
