import { describe, expect, it } from 'vitest';
import {
  SPK_ACTIONS,
  SPK_PRIORITIES,
  SPK_TABS,
  SpkCancelRequestSchema,
  SpkListQuerySchema,
  SpkRequestSchema,
  SpkUpdateRequestSchema,
  SpkSubmitRequestSchema,
  SpkDetailStepSchema,
  StepWorkspaceSchema,
  STEP_ACTIONS,
  StepDecisionResponseSchema,
  StepReturnRequestSchema,
  StepVerificationSchema,
  StepVerifyRequestSchema,
  ASSIGNABLE_STEP,
  StepAssignRequestSchema,
  StepReleaseRequestSchema,
  StepAssigneesSchema,
} from './spks.js';

const draft = {
  vehicleId: 7,
  title: ' PM 20.000 km ',
  category: 'PM',
  priority: 'Normal',
  requiresDowntime: true,
  description: 'Service per PM package TH-20K.',
};

const issue = (body: unknown) => SpkRequestSchema.safeParse(body).error?.issues[0]?.message;

describe('REQ-SPK-001 REQ-SPK-015 the SPK request', () => {
  it('REQ-SPK-015 the urgencies are Low, Normal, High and Urgent, in that order', () => {
    expect(SPK_PRIORITIES).toEqual(['Low', 'Normal', 'High', 'Urgent']);
    expect(issue({ ...draft, priority: 'Critical' })).toBe('Choose an urgency.');
  });

  it('REQ-SPK-001 trims the title; title, category, description and vehicle are required', () => {
    expect(SpkRequestSchema.parse(draft).title).toBe('PM 20.000 km');
    expect(issue({ ...draft, title: ' ' })).toBe('Enter a title.');
    expect(issue({ ...draft, title: 't'.repeat(151) })).toBe('A title has at most 150 characters.');
    expect(issue({ ...draft, category: 'Repair' })).toBe('Choose a category.');
    expect(issue({ ...draft, description: '' })).toBe('Enter a description.');
    expect(issue({ ...draft, vehicleId: undefined })).toBe('Choose a vehicle.');
  });

  it('C-15 a save carries the version it was read at', () => {
    expect(SpkUpdateRequestSchema.parse({ ...draft, version: 3 }).version).toBe(3);
    expect(SpkUpdateRequestSchema.safeParse(draft).success).toBe(false);
  });
});

describe('REQ-SPK-010 DEC-127 the SPK list query', () => {
  it('defaults to the Active tab, page 1 and 20 per page; numbers come from the query string', () => {
    expect(SpkListQuerySchema.parse({})).toEqual({ tab: 'active', page: 1, pageSize: 20 });
    expect(
      SpkListQuerySchema.parse({
        tab: 'mine',
        vehicleId: '7',
        page: '3',
        pageSize: '50',
        search: ' kx ',
      }),
    ).toEqual({ tab: 'mine', vehicleId: 7, page: 3, pageSize: 50, search: 'kx' });
  });

  it('DEC-127 offers 10, 20, 50 or 100 per page; the tabs and types are the PRD ones', () => {
    expect(SpkListQuerySchema.safeParse({ pageSize: '25' }).error?.issues[0]?.message).toBe(
      'Choose 10, 20, 50 or 100 per page.',
    );
    expect(SpkListQuerySchema.safeParse({ tab: 'late' }).success).toBe(false);
    expect(SpkListQuerySchema.safeParse({ type: 'Repair' }).success).toBe(false);
    expect(SPK_TABS).toEqual([
      'active',
      'mine',
      'draft',
      'pending',
      'rejected',
      'completed',
      'cancelled',
      'all',
    ]);
  });
});

describe('T6 DEC-129 the creator cancels a Draft or Rejected SPK', () => {
  it('T6 cancel is one of the SPK actions; DEC-140 T15 approverCancel is its own', () => {
    expect(SPK_ACTIONS).toEqual(['edit', 'submit', 'cancel', 'approverCancel']);
  });

  it('T6 the reason is required, trimmed and at most 500 characters', () => {
    expect(SpkCancelRequestSchema.parse({ version: 2, reason: '  Raised twice  ' })).toEqual({
      version: 2,
      reason: 'Raised twice',
    });
    for (const reason of ['', '   ', 'x'.repeat(501)]) {
      expect(SpkCancelRequestSchema.safeParse({ version: 2, reason }).success).toBe(false);
    }
    expect(
      SpkCancelRequestSchema.safeParse({ version: 2, reason: ' ' }).error?.issues[0]?.message,
    ).toBe('Give a reason to cancel.');
  });
});

describe('REQ-ENG-005 REQ-ENG-007 verify and return a step', () => {
  it('REQ-ENG-005 verify and return are step actions', () => {
    expect(STEP_ACTIONS).toContain('verify');
    expect(STEP_ACTIONS).toContain('return');
  });

  it('REQ-ENG-005 return needs a note', () => {
    for (const note of ['', '   ']) {
      expect(StepReturnRequestSchema.safeParse({ note }).error?.issues[0]?.message).toBe(
        'Write a note to return the step.',
      );
    }
    expect(StepReturnRequestSchema.safeParse({}).success).toBe(false);
    expect(StepReturnRequestSchema.safeParse({ note: 'x'.repeat(501) }).success).toBe(false);
    expect(StepReturnRequestSchema.parse({ note: '  Photo is blurry  ' })).toEqual({
      note: 'Photo is blurry',
    });
  });

  it('REQ-ENG-005 a blank verify note is absent', () => {
    expect(StepVerifyRequestSchema.parse({ note: '  ' })).toEqual({});
    expect(StepVerifyRequestSchema.parse({})).toEqual({});
    expect(StepVerifyRequestSchema.parse({ note: ' Good work ' })).toEqual({ note: 'Good work' });
    expect(StepVerifyRequestSchema.safeParse({ note: 'x'.repeat(501) }).success).toBe(false);
  });

  it('REQ-ENG-005 the verify and return bodies refuse an unknown key', () => {
    expect(StepVerifyRequestSchema.safeParse({ version: 1 }).success).toBe(false);
    expect(StepReturnRequestSchema.safeParse({ note: 'Redo', version: 1 }).success).toBe(false);
  });

  it('REQ-ENG-005 the verification lists the files by slot; times are null when not tracked', () => {
    const file = {
      id: 9,
      profile: 'Photo',
      status: 'Ready',
      rejectReason: null,
      originalName: 'brake.jpg',
      originalBytes: 2000,
      storedBytes: 1000,
      width: 1600,
      height: 1200,
      pageCount: null,
      capturedAt: null,
      thumbnailUrl: '/t/9',
      fileUrl: '/f/9',
      uploadedBy: { name: 'Mechanic Budi', role: 'Mechanic' },
      uploadedAt: '2026-12-05T01:00:00.000Z',
    };
    const sample = {
      spk: { id: 1, spkNumber: 'SPK-1', licensePlate: 'B 1 X', title: 'PM', status: 'In_Progress' },
      step: {
        id: 2,
        sequenceNo: 1,
        stepCount: 2,
        name: 'Dummy',
        status: 'Submitted',
        attemptNo: 1,
        tracksWorkTime: false,
      },
      submitted: {
        by: { name: 'Mechanic Budi', role: 'Mechanic' },
        at: '2026-12-05T02:00:00.000Z',
        onBehalfOf: null,
      },
      times: null,
      slots: [
        { slot: 'Invoice', files: [file] },
        { slot: 'Repair_Photo', files: [{ ...file, id: 10 }] },
      ],
      allowedActions: ['verify', 'return'],
      verifyRefusal: null,
    };
    expect(StepVerificationSchema.parse(sample).slots.map((s) => s.slot)).toEqual([
      'Invoice',
      'Repair_Photo',
    ]);
    expect(
      StepVerificationSchema.safeParse({
        ...sample,
        times: {
          attemptNo: 2,
          workedSeconds: 60,
          pausedSeconds: 0,
          pauseReasons: ['Waiting_Parts'],
          totalWorkedSeconds: 120,
          totalPausedSeconds: 30,
        },
      }).success,
    ).toBe(true);
  });

  it('REQ-ENG-005 a decision answers with the SPK and the step list item', () => {
    const step = {
      id: 2,
      sequenceNo: 1,
      name: 'Dummy',
      status: 'Open',
      executorRoles: ['Mechanic'],
      assignee: null,
      openedAt: null,
      submittedAt: null,
      verifiedAt: null,
      verifiedBy: null,
      selfVerified: false,
      returnCount: 1,
      returned: true,
      icon: null,
      allowedActions: [],
    };
    expect(
      StepDecisionResponseSchema.parse({ spk: { id: 1, status: 'In_Progress', version: 4 }, step })
        .step.returnCount,
    ).toBe(1);
  });
});

describe('REQ-ENG-011 DEC-156 assign and release a step', () => {
  it('DEC-156 assign and release are step actions; Locked, Open and In_Progress are assignable', () => {
    expect(STEP_ACTIONS).toContain('assign');
    expect(STEP_ACTIONS).toContain('release');
    expect(ASSIGNABLE_STEP).toEqual(['Locked', 'Open', 'In_Progress']);
  });

  it('DEC-156 the assign request is strict and needs the assignee the dialog showed', () => {
    const ok = (body: unknown) => StepAssignRequestSchema.safeParse(body).success;
    expect(ok({ userId: 3, expectedAssigneeId: null })).toBe(true);
    expect(ok({ userId: 3 })).toBe(false);
    expect(ok({ userId: 3, expectedAssigneeId: null, extra: 1 })).toBe(false);
    expect(ok({ userId: 0, expectedAssigneeId: null })).toBe(false);
    expect(ok({ userId: 3, expectedAssigneeId: 2, reason: 'x'.repeat(501) })).toBe(false);
  });

  it('DEC-156 a blank assign reason counts as absent', () => {
    const parse = (reason: string) =>
      StepAssignRequestSchema.parse({ userId: 3, expectedAssigneeId: 2, reason }).reason;
    expect(parse('  ')).toBeUndefined();
    expect(parse(' Sick ')).toBe('Sick');
  });

  it('DEC-158 the assignee list names the current assignee with its id, or null', () => {
    const user = { id: 3, name: 'Dedi', role: 'Mechanic' };
    expect(StepAssigneesSchema.safeParse({ users: [user], assignee: null }).success).toBe(true);
    expect(
      StepAssigneesSchema.parse({ users: [], assignee: { id: 2, name: 'Agus', role: 'Mechanic' } })
        .assignee?.id,
    ).toBe(2);
    expect(StepAssigneesSchema.safeParse({ users: [user] }).success).toBe(false);
  });

  it('DEC-156 a release needs a reason', () => {
    for (const body of [{}, { reason: '  ' }]) {
      expect(StepReleaseRequestSchema.safeParse(body).error?.issues[0]?.message).toBe(
        'Write a reason to release the step.',
      );
    }
    expect(StepReleaseRequestSchema.parse({ reason: ' Shift ended ' }).reason).toBe('Shift ended');
  });
});

describe('TASK-207 the step list in the SPK requests (REQ-SPK-017, DEC-159, DEC-160)', () => {
  const step = {
    module: 'Dummy',
    executorRoles: ['Mechanic'],
    verifierRole: 'Planner',
    isOptional: false,
    options: {},
    details: { what: 'Service' },
  };

  it('REQ-SPK-017 a new SPK without steps has an empty step list', () => {
    expect(SpkRequestSchema.parse(draft).steps).toEqual([]);
  });

  it('REQ-SPK-017 the update and the submit carry the steps and the version (DEC-160)', () => {
    const body = { ...draft, version: 2, steps: [step, step] };
    expect(SpkUpdateRequestSchema.parse(body).steps).toHaveLength(2);
    expect(SpkSubmitRequestSchema.parse(body).steps).toHaveLength(2);
    expect(SpkSubmitRequestSchema.safeParse({ version: 2 }).success).toBe(false);
  });

  it('DEC-160 at most 50 steps', () => {
    const steps = Array.from({ length: 51 }, () => step);
    expect(SpkRequestSchema.safeParse({ ...draft, steps }).success).toBe(false);
  });
});

describe('REQ-ENG-004 DEC-163 the preset an SPK started from', () => {
  it('is null on a new SPK unless given', () => {
    expect(SpkRequestSchema.parse(draft).presetId).toBeNull();
    expect(SpkRequestSchema.parse({ ...draft, presetId: 3 }).presetId).toBe(3);
  });

  it('is left out of a save that does not send it, so the stored value is kept; null clears it', () => {
    expect(SpkUpdateRequestSchema.parse({ ...draft, version: 1 }).presetId).toBeUndefined();
    expect(
      SpkSubmitRequestSchema.parse({ ...draft, version: 1, presetId: null }).presetId,
    ).toBeNull();
  });
});

describe('REQ-ENG-008 DEC-170 the module icon on the step responses', () => {
  const detailStep = {
    id: 1,
    sequenceNo: 1,
    name: 'Stock',
    status: 'Open',
    executorRoles: ['Warehouse_Manager'],
    assignee: null,
    openedAt: null,
    submittedAt: null,
    verifiedAt: null,
    verifiedBy: null,
    selfVerified: false,
    returnCount: 0,
    returned: false,
    allowedActions: ['start'],
    icon: null,
  };
  const workspace = {
    spk: {
      id: 9,
      spkNumber: 'SPK-2611040139',
      licensePlate: 'B 9012 KX',
      title: 'PM 20.000 km',
      status: 'In_Progress',
    },
    step: {
      id: 1,
      sequenceNo: 1,
      stepCount: 1,
      name: 'Stock',
      status: 'Open',
      executorRoles: ['Warehouse_Manager'],
      assignee: null,
      tracksWorkTime: true,
      attemptNo: 1,
      attemptStart: null,
      startedAt: null,
      startEntered: false,
      paused: null,
      verifierRole: 'Planner',
      previous: null,
      returned: null,
      icon: null,
    },
    serverNow: '2026-11-04T01:00:00Z',
    allowedActions: ['start'],
  };

  it('REQ-ENG-008 SpkDetailStepSchema carries the module icon, null when the row has none', () => {
    expect(SpkDetailStepSchema.parse(detailStep).icon).toBeNull();
    expect(SpkDetailStepSchema.parse({ ...detailStep, icon: 'wrench' }).icon).toBe('wrench');
    expect(SpkDetailStepSchema.safeParse({ ...detailStep, icon: undefined }).success).toBe(false);
  });

  it('REQ-ENG-008 StepWorkspaceSchema.step carries the module icon', () => {
    expect(StepWorkspaceSchema.parse(workspace).step.icon).toBeNull();
    expect(
      StepWorkspaceSchema.parse({ ...workspace, step: { ...workspace.step, icon: 'box' } }).step
        .icon,
    ).toBe('box');
  });
});
