import type { PermissionCode } from '@bmi/shared';
import { describe, expect, it } from 'vitest';
import { refusalOf, type Actor } from '../iam/actions.js';
import { APPROVAL_MESSAGES, APPROVAL_POLICIES, inInbox, type ApprovalItem } from './can-approve.js';

// TASK-210 (DEC-167 S1, S2): one canApprove table for creation and completion, with the requester
// rule on Approve only and the completion sentences.

const actor = (
  capabilities: PermissionCode[] = ['spk.approve'],
  systemMode: 'Live' | 'Setup' = 'Live',
  id = 7,
): Actor => ({
  user: {
    id,
    name: 'Planner Sari',
    email: 'sari@bmi.test',
    role: 'Planner',
    mustChangePassword: false,
  },
  capabilities: new Set(capabilities),
  systemMode,
});

const completion = (change: Partial<ApprovalItem> = {}): ApprovalItem => ({
  kind: 'spk_completion',
  ownerId: 9,
  requestedById: 7,
  waiting: true,
  plannerKinds: ['spk_completion'],
  ...change,
});

const creation = (change: Partial<ApprovalItem> = {}): ApprovalItem => ({
  kind: 'spk_creation',
  ownerId: 9,
  requestedById: 9,
  waiting: true,
  plannerKinds: ['spk_creation'],
  ...change,
});

describe('TASK-210 canApprove for completion', () => {
  it('DEC-167 [S2] the Planner who requested the completion cannot approve it while Live', () => {
    expect(refusalOf(APPROVAL_POLICIES, actor(), completion(), 'approve')).toBe(
      APPROVAL_MESSAGES.ownRequest,
    );
    expect(inInbox(actor(), completion())).toBe(false);
    expect(APPROVAL_MESSAGES.ownRequest).toBe(
      'You requested this completion, so you cannot approve it.',
    );
  });

  it('DEC-167 [S2] the requester rule is Approve only: the requester may reject', () => {
    const who = actor(['spk.approve'], 'Live', 7);
    expect(refusalOf(APPROVAL_POLICIES, who, completion(), 'reject')).toBeNull();
  });

  it('DEC-167 [S2] another Approver may approve', () => {
    expect(inInbox(actor(['spk.approve'], 'Live', 8), completion())).toBe(true);
  });

  it('DEC-133 in Setup mode the requester may approve its own request', () => {
    expect(inInbox(actor(['spk.approve'], 'Setup'), completion())).toBe(true);
  });

  it('BR-03 the creator still never approves', () => {
    expect(inInbox(actor(['spk.approve'], 'Live', 9), completion({ requestedById: 8 }))).toBe(
      false,
    );
    expect(inInbox(actor(['spk.approve'], 'Setup', 9), completion({ requestedById: 8 }))).toBe(
      true,
    );
  });

  it('DEC-167 [S2] the requester rule does not touch a creation item', () => {
    // The creator is 9, the actor is 7: a creation item passes the requester rule.
    expect(inInbox(actor(), creation())).toBe(true);
  });

  it('DEC-167 [S1] a completion that no longer waits is refused', () => {
    expect(inInbox(actor(), completion({ waiting: false }))).toBe(false);
    expect(APPROVAL_MESSAGES.completionNotWaiting).toBe(
      'This SPK is not waiting for completion approval.',
    );
    expect(APPROVAL_MESSAGES.completionIncomplete).toBe(
      'Every required step, gateway and split decision must be complete before completion approval can be requested or approved.',
    );
  });
});
