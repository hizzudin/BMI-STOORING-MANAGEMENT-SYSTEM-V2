import type { ApprovalKind, AsgStatus, PermissionCode, Role, SpkStatus } from '@bmi/shared';
import { describe, expect, it } from 'vitest';
import { ConcurrentUpdateError } from '../../ports/errors.js';
import type { SpkGateways, SpkRow } from '../../ports/spks.js';
import type { UnitOfWork } from '../../ports/unit-of-work.js';
import { ActionRefusedError, type Actor } from '../iam/actions.js';
import { COMPLETION_MESSAGES, CompletionConflictError } from './completion-policies.js';
import { CompletionService } from './completion-service.js';

// TASK-210 (specs/design.md 5.34, DEC-166, DEC-167): the completion request service with fakes.

const NOW = new Date('2026-12-07T02:00:00Z');
const KEY = { key: 'k-1', requestHash: 'h-1' };

const actor = (
  capabilities: PermissionCode[] = ['step.request_completion'],
  role: Role = 'Planner',
): Actor => ({
  user: { id: 7, name: 'Planner Sari', email: 'sari@bmi.test', role, mustChangePassword: false },
  capabilities: new Set(capabilities),
  systemMode: 'Live',
});

const SPK: SpkRow = {
  id: 41,
  spkNumber: 'SPK-2612070001',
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
  stepCount: 2,
  presetId: null,
  completionRequestedAt: null,
  version: 3,
};

interface Calls {
  requested: { id: number; version: number; at: Date }[];
  approvals: Record<string, unknown>[];
  audits: Record<string, unknown>[];
  roles: Role[][];
  notices: {
    recipients: number[];
    title: string;
    body: string;
    linkRecord: string;
    dedupeKey: string;
  }[];
}

function service(
  options: {
    status?: SpkStatus;
    completionRequestedAt?: Date | null;
    steps?: AsgStatus[];
    fail?: Error;
    plannerKinds?: ApprovalKind[];
  } = {},
) {
  const calls: Calls = { requested: [], approvals: [], audits: [], roles: [], notices: [] };
  const spk: SpkRow = {
    ...SPK,
    ...(options.status ? { status: options.status } : {}),
    ...(options.completionRequestedAt !== undefined
      ? { completionRequestedAt: options.completionRequestedAt }
      : {}),
  };
  const gateways = {
    spks: {
      findById: () => Promise.resolve(spk),
      requestCompletion: (id: number, version: number, at: Date) => {
        if (options.fail) return Promise.reject(options.fail);
        calls.requested.push({ id, version, at });
        return Promise.resolve();
      },
      insertApproval: (row: Record<string, unknown>) => {
        calls.approvals.push(row);
        return Promise.resolve();
      },
    },
    steps: {
      statuses: () =>
        Promise.resolve(
          (options.steps ?? ['Verified', 'Verified']).map((status, index) => ({
            sequenceNo: index + 1,
            status,
          })),
        ),
    },
    workflow: {
      lockState: () => {
        const statuses = options.steps ?? ['Verified', 'Verified'];
        return Promise.resolve({
          steps: statuses.map((status, index) => ({
            id: index + 1,
            sequenceNo: index + 1,
            status,
            nextUnlock: 'On_Submit',
            joinMode: 'AND',
            splitMode: 'AND',
          })),
          gateways: [],
          edges: [],
          decisions: [],
        });
      },
    },
    audit: {
      write: (entry: Record<string, unknown>) => {
        calls.audits.push(entry);
        return Promise.resolve(1);
      },
    },
    notifications: {
      activeUsersWithRoles: (roles: readonly Role[]) => {
        calls.roles.push([...roles]);
        return Promise.resolve([11, 12]);
      },
      send: (recipients: number[], notice: Omit<Calls['notices'][number], 'recipients'>) => {
        calls.notices.push({ ...notice, recipients });
        return Promise.resolve();
      },
    },
    plannerApproval: {
      read: () => Promise.resolve({ kinds: options.plannerKinds ?? [], until: null }),
    },
    idempotency: {
      claim: () => Promise.resolve({ kind: 'new' as const }),
      store: () => Promise.resolve(),
    },
  } as unknown as SpkGateways;
  const unitOfWork: UnitOfWork<SpkGateways> = { run: (work) => work(gateways) };
  const completions = new CompletionService(unitOfWork, {
    now: () => NOW,
    wibToday: () => '2026-12-07',
  });
  return {
    calls,
    request: (who: Actor = actor(), body = { version: 3 }) =>
      completions.request(who, SPK.id, body, KEY),
  };
}

describe('TASK-210 the completion request service', () => {
  it('REQ-ENG-006 a Planner requests completion at the version on screen', async () => {
    const { calls, request } = service();
    const outcome = await request();
    expect(outcome.status).toBe(200);
    expect(outcome.body).toEqual({
      spk: {
        id: 41,
        status: 'Pending_Verification',
        version: 4,
        completionRequestedAt: NOW.toISOString(),
      },
    });
    expect(calls.requested).toEqual([{ id: 41, version: 3, at: NOW }]);
    expect(calls.approvals[0]).toMatchObject({
      spkId: 41,
      stage: 'Completion',
      action: 'Request_Completion',
      actedBy: 7,
      approverRole: 'Planner',
      actedAt: NOW,
    });
    expect(calls.audits[0]).toMatchObject({
      entity: 'spk',
      entityId: 41,
      action: 'completion_request',
      before: { completionRequestedAt: null },
      after: { completionRequestedAt: NOW },
      userId: 7,
      userRole: 'Planner',
    });
  });

  it('REQ-NTF-005 the notice reaches Supervisors, GM and System Admin, and the Planner only while the switch covers completion', async () => {
    const off = service();
    await off.request();
    expect(off.calls.roles[0]).toEqual(['Supervisor', 'GM', 'System_Admin']);
    const on = service({ plannerKinds: ['spk_completion'] });
    await on.request();
    expect(on.calls.roles[0]).toEqual(['Supervisor', 'GM', 'System_Admin', 'Planner']);
    expect(on.calls.notices[0]).toMatchObject({
      recipients: [11, 12],
      title: 'SPK-2612070001 waits for completion approval',
      body: 'Completion approval · B 9012 KX · PM 20.000 km',
      linkRecord: '/approvals/spk/41/completion',
      dedupeKey: 'spk:41:completion-request:v3',
    });
  });

  it('AC-ENG-002 a step not Verified is refused with the sentence and writes nothing', async () => {
    const { calls, request } = service({ steps: ['Verified', 'Submitted'] });
    await expect(request()).rejects.toThrow(
      new CompletionConflictError(COMPLETION_MESSAGES.incomplete),
    );
    expect(calls.requested).toEqual([]);
    expect(calls.approvals).toEqual([]);
    expect(calls.notices).toEqual([]);
  });

  it('DEC-166 a second request while one waits is refused', async () => {
    const { request } = service({ completionRequestedAt: NOW });
    await expect(request()).rejects.toThrow(COMPLETION_MESSAGES.alreadyWaiting);
  });

  it('DEC-205/DEC-206 the graph sentence wins; a complete In_Progress SPK still gets the status sentence', async () => {
    const incomplete = service({ status: 'In_Progress', steps: ['Open'] });
    await expect(incomplete.request()).rejects.toThrow(COMPLETION_MESSAGES.incomplete);
    const complete = service({ status: 'In_Progress' });
    await expect(complete.request()).rejects.toThrow(COMPLETION_MESSAGES.requestNotNow);
  });

  it('DEC-166 without step.request_completion the request is 403', async () => {
    const { calls, request } = service();
    await expect(request(actor([]))).rejects.toBeInstanceOf(ActionRefusedError);
    expect(calls.requested).toEqual([]);
  });

  it('DEC-167 a roleless account is refused as in creation', async () => {
    const who = actor(['step.request_completion']);
    who.user = { ...who.user, role: null };
    const { request } = service();
    await expect(request(who)).rejects.toBeInstanceOf(ActionRefusedError);
  });

  it('NFR-03 a stale version is 409 and nothing is written', async () => {
    const { calls, request } = service({ fail: new ConcurrentUpdateError() });
    await expect(request(actor(), { version: 2 })).rejects.toBeInstanceOf(ConcurrentUpdateError);
    expect(calls.approvals).toEqual([]);
    expect(calls.notices).toEqual([]);
  });
});
