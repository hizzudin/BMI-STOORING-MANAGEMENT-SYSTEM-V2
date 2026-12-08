import { describe, expect, it } from 'vitest';
import {
  COMPLETION_ACTIONS,
  CompletionBlockSchema,
  CompletionRequestSchema,
  CompletionReviewSchema,
  INBOX_KINDS,
} from '../index.js';

const file = {
  id: 11,
  profile: 'Photo',
  status: 'Ready',
  rejectReason: null,
  originalName: 'brake.jpg',
  originalBytes: 1200,
  storedBytes: 900,
  width: 800,
  height: 600,
  pageCount: null,
  capturedAt: '2026-11-04T06:00:00.000Z',
  thumbnailUrl: '/files/11/thumb',
  fileUrl: '/files/11',
  uploadedBy: { name: 'Joko', role: 'Mechanic' },
  uploadedAt: '2026-11-04T06:01:00.000Z',
};

/** DEC-167: one review that satisfies every field, so a case can drop or change exactly one. */
const review = {
  spkId: 42,
  spkNumber: 'SPK-2611040142',
  priority: 'Normal',
  title: 'PM 20.000 km',
  category: 'PM',
  description: 'Brake pads worn.',
  vehicle: {
    id: 3,
    licensePlate: 'B 9012 KX',
    className: 'Tractor head',
    currentOdometer: 48210,
  },
  createdBy: { name: 'Planner Sari', role: 'Planner' },
  status: 'Pending_Verification',
  version: 7,
  waiting: true,
  requestedBy: { name: 'Planner Sari', role: 'Planner' },
  requestedAt: '2026-11-04T07:10:00.000Z',
  waitingSeconds: 900,
  steps: [
    {
      sequenceNo: 1,
      name: 'Stock',
      status: 'Verified',
      executedBy: { name: 'Joko', role: 'Mechanic' },
      submittedAt: '2026-11-04T06:30:00.000Z',
      verifiedBy: { name: 'Planner Sari', role: 'Planner' },
      verifiedAt: '2026-11-04T06:40:00.000Z',
    },
  ],
  lines: [
    {
      item: 'Oil filter',
      source: 'Warehouse',
      quantity: '1',
      unit: null,
      price: '85000.00',
      total: '85000.00',
      step: 'Stock',
    },
  ],
  costs: {
    parts: '85000.00',
    services: '0.00',
    document: '0.00',
    stooring: '0.00',
    total: '85000.00',
  },
  evidence: [{ sequenceNo: 1, name: 'Stock', slots: [{ slot: 'Repair_Photo', files: [file] }] }],
  decision: null,
  refusal: null,
  allowedActions: ['approve', 'reject'],
};

describe('completion schemas', () => {
  it('REQ-ENG-006 CompletionRequestSchema refuses no version and a non-integer version', () => {
    expect(CompletionRequestSchema.safeParse({}).success).toBe(false);
    expect(CompletionRequestSchema.safeParse({ version: 2.5 }).success).toBe(false);
    expect(CompletionRequestSchema.safeParse({ version: 3 }).success).toBe(true);
    // Strict: an unknown key is a client defect, not silently dropped.
    expect(CompletionRequestSchema.safeParse({ version: 3, extra: true }).success).toBe(false);
  });

  it('DEC-166 INBOX_KINDS lists Creation and Completion', () => {
    expect(INBOX_KINDS).toEqual(['Creation', 'Completion']);
  });

  it('DEC-166 CompletionBlockSchema carries the refusal and the actions', () => {
    expect(CompletionBlockSchema.parse({ refusal: null, allowedActions: ['request'] })).toEqual({
      refusal: null,
      allowedActions: ['request'],
    });
    expect(
      CompletionBlockSchema.safeParse({ refusal: null, allowedActions: ['decide'] }).success,
    ).toBe(false);
  });

  it('DEC-167 CompletionReviewSchema carries the lines, the step times and the four costs', () => {
    const parsed = CompletionReviewSchema.parse(review);
    expect(parsed.steps[0]?.verifiedAt).toBe('2026-11-04T06:40:00.000Z');
    expect(parsed.lines[0]?.source).toBe('Warehouse');
    expect(parsed.costs).toEqual({
      parts: '85000.00',
      services: '0.00',
      document: '0.00',
      stooring: '0.00',
      total: '85000.00',
    });
    expect(parsed.allowedActions).toEqual(COMPLETION_ACTIONS.slice(1));
  });

  it('DEC-167 CompletionReviewSchema opens a decided review and an empty evidence card', () => {
    const parsed = CompletionReviewSchema.parse({
      ...review,
      status: 'Completed',
      waiting: false,
      evidence: [],
      decision: {
        action: 'Approve',
        by: { name: 'GM Hendra', role: 'GM' },
        at: '2026-11-04T09:02:33.000Z',
        selfApproved: false,
        reason: null,
      },
      refusal: 'This SPK is not waiting for completion approval.',
      allowedActions: [],
    });
    expect(parsed.decision?.action).toBe('Approve');
    expect(parsed.evidence).toEqual([]);
  });
});
