import type { CompletionReview as Review } from '@bmi/shared';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApprovalsApi } from '../../lib/approvals-api';
import { CompletionReview } from './CompletionReview';

// TASK-210 (specs/design.md 5.34, DEC-166, DEC-167): CompletionReview with a mocked API.

afterEach(cleanup);

const review: Review = {
  spkId: 42,
  spkNumber: 'SPK-2611040142',
  priority: 'Normal',
  title: 'PM 20.000 km',
  category: 'PM',
  description: 'PM service.',
  vehicle: {
    id: 3,
    licensePlate: 'B 9012 KX',
    className: 'Tractor head',
    currentOdometer: 48210,
  },
  createdBy: { name: 'Sari', role: 'Planner' },
  status: 'Pending_Verification',
  version: 7,
  waiting: true,
  requestedBy: { name: 'Sari', role: 'Planner' },
  requestedAt: '2026-12-08T00:00:00Z',
  waitingSeconds: 900,
  steps: [
    {
      sequenceNo: 1,
      name: 'Dummy step',
      status: 'Verified',
      executedBy: { name: 'Joko', role: 'Mechanic' },
      submittedAt: '2026-12-07T02:00:00Z',
      verifiedBy: { name: 'Sari', role: 'Planner' },
      verifiedAt: '2026-12-07T03:00:00Z',
    },
  ],
  lines: [
    {
      item: 'Oil filter',
      source: 'Warehouse',
      quantity: '1',
      unit: null,
      price: '85000.0000',
      total: '85000.00',
      step: 'Dummy step',
    },
  ],
  costs: {
    parts: '85000.00',
    services: '0.00',
    document: '0.00',
    stooring: '0.00',
    total: '85000.00',
  },
  evidence: [],
  decision: null,
  refusal: null,
  allowedActions: ['approve', 'reject'],
};

const ok = <T,>(data: T) => Promise.resolve({ ok: true as const, data });

function apiWith(change: Partial<Review> = {}) {
  const current: Review = { ...review, ...change };
  const approveCompletion = vi.fn(() =>
    ok({
      review: {
        ...current,
        status: 'Completed',
        waiting: false,
        allowedActions: [],
        decision: {
          action: 'Approve',
          by: { name: 'Hendra', role: 'GM' },
          at: '2026-12-08T02:00:00Z',
          selfApproved: false,
          reason: null,
        },
      },
    }),
  );
  const rejectCompletion = vi.fn(() =>
    ok({
      review: {
        ...current,
        waiting: false,
        allowedActions: [],
        decision: {
          action: 'Reject',
          by: { name: 'Hendra', role: 'GM' },
          at: '2026-12-08T02:00:00Z',
          selfApproved: false,
          reason: 'The air dryer is missing.',
        },
      },
    }),
  );
  const api = {
    completionReview: vi.fn(() => ok({ review: current })),
    approveCompletion,
    rejectCompletion,
  } as unknown as ApprovalsApi;
  return { api, approveCompletion, rejectCompletion };
}

async function show(change: Partial<Review> = {}, api: ApprovalsApi = apiWith(change).api) {
  await act(async () => {
    render(<CompletionReview api={api} id={42} />);
  });
}

describe('TASK-210 CompletionReview', () => {
  it('DEC-167 the review shows the steps, the lines, the empty evidence and the hidden document', async () => {
    await show();
    expect(screen.getByRole('heading', { level: 1, name: 'Completion review' })).toBeTruthy();
    expect(screen.getByText(/Executed by Mechanic Joko/)).toBeTruthy();
    expect(screen.getByText('Oil filter')).toBeTruthy();
    expect(screen.getByText('Warehouse')).toBeTruthy();
    expect(screen.getByText('No photos or invoices.')).toBeTruthy();
    // TASK-212 (DEC-171): the Approver opens the Not final document from the review.
    expect(screen.getByRole('link', { name: 'Open SPK document' }).getAttribute('href')).toBe(
      '/spk/42/document',
    );
    expect(screen.queryByText('Document')).toBeNull();
  });

  it('DEC-167 [S14] the Document row shows only above zero', async () => {
    await show({ costs: { ...review.costs, document: '50000.00' } });
    expect(screen.getByText('Document')).toBeTruthy();
  });

  it('T13 DEC-167 the Approver approves and the completion stamp shows', async () => {
    const { api, approveCompletion } = apiWith();
    await show({}, api);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Approve completion' }));
    });
    expect(approveCompletion).toHaveBeenCalledWith(42, { version: 7 }, expect.any(String));
    expect(screen.getByText(/Completed · GM Hendra/)).toBeTruthy();
    expect(screen.getByText('Decided')).toBeTruthy();
  });

  it('T14 C-25 Reject stays disabled without a reason and commits with it', async () => {
    const { api, rejectCompletion } = apiWith();
    await show({}, api);
    const reject = screen.getByRole('button', { name: 'Reject' }) as HTMLButtonElement;
    expect(reject.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Reason (required to reject)'), {
      target: { value: 'The air dryer is missing.' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    });
    expect(rejectCompletion).toHaveBeenCalledWith(
      42,
      { version: 7, reason: 'The air dryer is missing.' },
      expect.any(String),
    );
    expect(screen.getByText(/Rejected · GM Hendra/)).toBeTruthy();
    expect(screen.getByText('The air dryer is missing.')).toBeTruthy();
  });

  it('DEC-167 [S9] ?focus=reason focuses the reason field', async () => {
    await act(async () => {
      render(<CompletionReview api={apiWith().api} id={42} focusReason />);
    });
    expect(document.activeElement).toBe(screen.getByLabelText('Reason (required to reject)'));
  });

  it('DEC-167 [I8] the Evidence card lists the files of a step', async () => {
    const file = {
      id: 11,
      profile: 'Photo' as const,
      status: 'Ready' as const,
      rejectReason: null,
      originalName: 'brake.jpg',
      originalBytes: 1200,
      storedBytes: 900,
      width: 800,
      height: 600,
      pageCount: null,
      capturedAt: null,
      thumbnailUrl: '/files/11/thumb',
      fileUrl: '/files/11',
      uploadedBy: { name: 'Joko', role: 'Mechanic' },
      uploadedAt: '2026-12-07T02:00:00Z',
    };
    await show({
      evidence: [
        { sequenceNo: 1, name: 'Dummy step', slots: [{ slot: 'Repair_Photo', files: [file] }] },
      ],
    });
    expect(screen.getByText('Repair photo')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'brake.jpg' })).toBeTruthy();
  });

  it('DEC-167 a decided review without actions reads Decided and the reason', async () => {
    await show({
      waiting: false,
      allowedActions: [],
      decision: {
        action: 'Reject',
        by: { name: 'Hendra', role: 'GM' },
        at: '2026-12-08T02:00:00Z',
        selfApproved: false,
        reason: 'Not finished.',
      },
    });
    expect(screen.getByText('Decided')).toBeTruthy();
    expect(screen.getByText('Not finished.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve completion' })).toBeNull();
  });
});
