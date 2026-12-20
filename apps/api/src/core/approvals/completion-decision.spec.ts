import type { PermissionCode } from '@bmi/shared';
import { describe, expect, it } from 'vitest';
import type { ApprovalGateways } from '../../ports/approvals.js';
import type { FileViews } from '../../ports/files.js';
import type { SpkDetailRow, SpkStepRow } from '../../ports/spks.js';
import type { UnitOfWork } from '../../ports/unit-of-work.js';
import type { Actor } from '../iam/actions.js';
import { ApprovalService } from './approval-service.js';

// TASK-210 (DEC-167 [I6]): T13 runs its five effects in order inside the completion transaction;
// an effect that throws aborts the decision before the later effects and before the response.

const NOW = new Date('2026-12-08T02:00:00Z');
const KEY = { key: 'k-1', requestHash: 'h-1' };

const actor = (capabilities: PermissionCode[] = ['spk.approve']): Actor => ({
  user: {
    id: 11,
    name: 'Supervisor Budi',
    email: 'budi@bmi.test',
    role: 'Supervisor',
    mustChangePassword: false,
  },
  capabilities: new Set(capabilities),
  systemMode: 'Live',
});

const step: SpkStepRow = {
  id: 1,
  sequenceNo: 1,
  module: 'Dummy',
  name: 'Dummy step',
  status: 'Verified',
  executorRoles: ['Mechanic'],
  verifierRole: 'Planner',
  assignee: null,
  openedAt: null,
  submittedAt: new Date('2026-12-07T02:00:00Z'),
  verifiedAt: new Date('2026-12-07T03:00:00Z'),
  verifiedBy: { name: 'Sari', role: 'Planner', nip: null },
  assignedTo: null,
  tracksWorkTime: true,
  executedBy: 8,
  executedByPerson: { name: 'Joko', role: 'Mechanic', nip: null },
  selfVerified: false,
  attemptNo: 1,
  icon: null,
  paused: false,
  pausedAt: null,
  pauseReason: null,
  pauseNote: null,
  hasTimeEvents: false,
  title: null,
  nextUnlock: 'On_Submit',
  joinMode: 'AND',
  splitMode: 'AND',
  splitDeciderRole: null,
  splitDefaultBranchKey: null,
};

const detail: SpkDetailRow = {
  id: 41,
  spkNumber: 'SPK-2612080041',
  vehicleId: 3,
  vehicle: { id: 3, licensePlate: 'B 9012 KX', className: 'Tractor head' },
  title: 'PM 20.000 km',
  category: 'PM',
  requiresDowntime: true,
  requestSource: 'Manual_Planner',
  priority: 'Normal',
  description: 'PM service.',
  status: 'Pending_Verification',
  createdBy: 7,
  createdAt: new Date('2026-12-09T01:00:00Z'),
  stepCount: 1,
  presetId: null,
  completionRequestedAt: new Date('2026-12-08T00:00:00Z'),
  version: 5,
  vehicleUnitKind: 'Powered',
  vehicleOdometer: 48210,
  creator: { name: 'Sari', role: 'Planner', nip: null },
  steps: [step],
  approvals: [
    {
      stage: 'Completion',
      action: 'Request_Completion',
      actedById: 7,
      by: { name: 'Sari', role: 'Planner', nip: null },
      actedAt: new Date('2026-12-08T00:00:00Z'),
      note: null,
      selfApproved: false,
    },
  ],
  timeEvents: [],
  costs: { labor: '0.00', parts: '0.00', document: '0.00', stooring: '0.00' },
  workflow: {
    steps: [
      {
        id: 1,
        sequenceNo: 1,
        status: 'Verified',
        nextUnlock: 'On_Submit',
        joinMode: 'AND',
        splitMode: 'AND',
      },
    ],
    gateways: [],
    edges: [],
    decisions: [],
  },
  workflowEvents: [],
  workflowPeople: new Map(),
};

const ORDER = [
  'postStockOpnameOnCompletion',
  'recalculateVehicleStatus',
  'resetPartItems',
  'releaseIssuedTyres',
  'markPurchasedPartsAsIssued',
  'billCompletedSpk',
  'freezeSpkDocument',
] as const;

function service(change: { throwAt?: string } = {}) {
  const calls: string[] = [];
  const effects = Object.fromEntries(
    ORDER.map((name) => [
      name,
      () => {
        if (change.throwAt === name) return Promise.reject(new Error(`${name} failed`));
        calls.push(name);
        return Promise.resolve();
      },
    ]),
  );
  const gateways = {
    spks: {
      findById: () => Promise.resolve(detail),
      complete: () => {
        calls.push('complete');
        return Promise.resolve();
      },
      insertApproval: () => {
        calls.push('insertApproval');
        return Promise.resolve();
      },
    },
    approvals: {
      completionReview: () => Promise.resolve(detail),
      completionEvidence: () => Promise.resolve([]),
      completionLines: () => Promise.resolve([]),
    },
    audit: { write: () => Promise.resolve(1) },
    notifications: {
      send: () => Promise.resolve(),
      activeUsersWithRoles: () => Promise.resolve([]),
    },
    plannerApproval: { read: () => Promise.resolve({ kinds: [], until: null }) },
    completionEffects: effects,
    workflow: {
      lockState: () => Promise.resolve(detail.workflow),
      openStartSteps: () => Promise.resolve(),
    },
    idempotency: {
      claim: () => Promise.resolve({ kind: 'new' as const }),
      store: () => Promise.resolve(),
    },
  } as unknown as ApprovalGateways;
  const unitOfWork: UnitOfWork<ApprovalGateways> = { run: (work) => work(gateways) };
  const files = { views: () => Promise.resolve([]) } as unknown as FileViews;
  const approvals = new ApprovalService(
    unitOfWork,
    {
      now: () => NOW,
      wibToday: () => '2026-12-08',
    },
    files,
  );
  return {
    calls,
    approve: () => approvals.approveCompletion(actor(), detail.id, { version: 5 }, KEY),
  };
}

describe('TASK-210 the completion decision effects', () => {
  it('T13 the effects run in order after the Completed write, beginning with the Stock Opname hook', async () => {
    const { calls, approve } = service();
    const outcome = await approve();
    expect(outcome.status).toBe(200);
    expect(calls).toEqual(['complete', 'insertApproval', ...ORDER]);
  });

  it('T13 an effect that throws aborts the decision before the later effects', async () => {
    const { calls, approve } = service({ throwAt: 'releaseIssuedTyres' });
    await expect(approve()).rejects.toThrow('releaseIssuedTyres failed');
    expect(calls).toEqual([
      'complete',
      'insertApproval',
      'postStockOpnameOnCompletion',
      'recalculateVehicleStatus',
      'resetPartItems',
    ]);
    expect(calls).not.toContain('billCompletedSpk');
  });
});
