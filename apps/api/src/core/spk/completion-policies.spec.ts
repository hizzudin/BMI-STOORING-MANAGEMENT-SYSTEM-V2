import type { AsgStatus, PermissionCode, Role, SpkStatus } from '@bmi/shared';
import { describe, expect, it } from 'vitest';
import type { Actor } from '../iam/actions.js';
import {
  COMPLETION_MESSAGES,
  completionConflict,
  completionRefusal,
  type CompletionRecord,
} from './completion-policies.js';

// TASK-210 (specs/design.md 5.34, DEC-166, DEC-167): the completion request policy with fakes.

const actor = (capabilities: PermissionCode[], role: Role = 'Planner'): Actor => ({
  user: { id: 7, name: 'Planner Sari', email: 'sari@bmi.test', role, mustChangePassword: false },
  capabilities: new Set(capabilities),
  systemMode: 'Live',
});

const record = (
  status: SpkStatus = 'Pending_Verification',
  steps: AsgStatus[] = ['Verified', 'Verified'],
  completionRequestedAt: Date | null = null,
): CompletionRecord => ({
  status,
  completionRequestedAt,
  steps: steps.map((status) => ({ status })),
  workflow: {
    steps: steps.map((status, index) => ({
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
  },
});

describe('TASK-210 the completion request policy', () => {
  it('DEC-166 a Pending_Verification SPK with every step Verified or Skipped may be requested', () => {
    expect(completionConflict(record())).toBeNull();
    expect(completionConflict(record('Pending_Verification', ['Verified', 'Skipped']))).toBeNull();
  });

  it('AC-ENG-002 a step not Verified or Skipped is refused with the exact sentence', () => {
    for (const status of ['Open', 'In_Progress', 'Submitted', 'Locked'] as AsgStatus[]) {
      expect(completionConflict(record('Pending_Verification', ['Verified', status]))).toBe(
        COMPLETION_MESSAGES.incomplete,
      );
    }
    expect(COMPLETION_MESSAGES.incomplete).toBe(
      'Every required step, gateway and split decision must be complete before completion approval can be requested or approved.',
    );
  });

  it('DEC-166 only a Pending_Verification SPK may be requested', () => {
    for (const status of [
      'Draft',
      'Pending_Approval',
      'Rejected',
      'Active',
      'In_Progress',
      'Completed',
      'Cancelled',
    ] as SpkStatus[]) {
      expect(completionConflict(record(status))).toBe(COMPLETION_MESSAGES.requestNotNow);
    }
  });

  it('DEC-166 a request while one waits is refused', () => {
    expect(completionConflict(record('Pending_Verification', ['Verified'], new Date()))).toBe(
      COMPLETION_MESSAGES.alreadyWaiting,
    );
  });

  it('DEC-205/DEC-206 the graph sentence comes before the status sentence when required work is incomplete', () => {
    expect(completionConflict(record('In_Progress', ['Verified', 'Submitted']))).toBe(
      COMPLETION_MESSAGES.incomplete,
    );
    expect(completionConflict(record('Pending_Verification', ['Verified', 'Submitted'], new Date()))).toBe(
      COMPLETION_MESSAGES.incomplete,
    );
  });

  it('DEC-167 completionRefusal is null when the actor cannot request, so no control shows', () => {
    expect(completionRefusal(actor([]), record('In_Progress'))).toBeNull();
    expect(completionRefusal(actor(['step.request_completion']), record('In_Progress'))).toBe(
      COMPLETION_MESSAGES.requestNotNow,
    );
  });
});
