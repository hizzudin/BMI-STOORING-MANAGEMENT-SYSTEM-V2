import type { ApprovalKind, ApprovalReviewAction, PermissionCode } from '@bmi/shared';
import { notOwnWork, refusalOf, type Actor, type Policies, type Rule } from '../iam/actions.js';

export const APPROVAL_MESSAGES = {
  ownWork: 'You cannot decide an item you created.',
  ownRequest: 'You requested this completion, so you cannot approve it.',
  notWaiting: 'This item is no longer waiting for approval.',
  /** DEC-167 [S1]: the completion decisions have their own sentences. */
  completionNotWaiting: 'This SPK is not waiting for completion approval.',
  completionIncomplete:
    'Every required step, gateway and split decision must be complete before completion approval can be requested or approved.',
  plannerKind: 'Planner approval does not cover this kind of item now.',
  noKindCapability: 'You do not have permission to decide this kind of item.',
  reasonRequired: 'Give a reason to reject.',
} as const;

/** The capability each approval kind needs (PRD 2.4: one row per kind group). */
const CAPABILITY_OF: Readonly<Record<ApprovalKind, PermissionCode>> = {
  spk_creation: 'spk.approve',
  spk_amendment: 'spk.approve',
  spk_completion: 'spk.approve',
  stock_opname: 'count.approve',
  tyre_count: 'count.approve',
};

/** One item waiting for a decision, whatever its kind (§8.3: one canApprove). */
export interface ApprovalItem {
  kind: ApprovalKind;
  /** The creator of the SPK, or the person who counted (BR-03). */
  ownerId: number | null;
  /** DEC-167 [S2]: who requested a completion, for the requester rule. */
  requestedById: number | null;
  /** Still in the state that waits for this decision. */
  waiting: boolean;
  /** BR-04: the kinds a Planner may decide now (ticked on a switch that is on); empty otherwise. */
  plannerKinds: readonly ApprovalKind[];
}

const kindCapability: Rule<ApprovalItem> = (actor, item) =>
  actor.capabilities.has(CAPABILITY_OF[item.kind]) ? null : APPROVAL_MESSAGES.noKindCapability;

/** BR-04, REQ-IAM-008: a Planner decides only the kinds ticked on the switch, while it is on. */
const plannerKind: Rule<ApprovalItem> = (actor, item) =>
  actor.user.role !== 'Planner' || item.plannerKinds.includes(item.kind)
    ? null
    : APPROVAL_MESSAGES.plannerKind;

const waiting: Rule<ApprovalItem> = (_actor, item) =>
  item.waiting
    ? null
    : item.kind === 'spk_completion'
      ? APPROVAL_MESSAGES.completionNotWaiting
      : APPROVAL_MESSAGES.notWaiting;

const decision = {
  anyOf: ['spk.approve', 'count.approve'] as PermissionCode[],
  rules: [
    kindCapability,
    plannerKind,
    waiting,
    // BR-03: the System Admin is the one exception; its decision is marked Self-approved.
    notOwnWork((item: ApprovalItem) => item.ownerId, APPROVAL_MESSAGES.ownWork),
  ],
};

/** DEC-167 [S2]: the Planner who requested a completion cannot approve it; it may still reject. */
const notRequester: Rule<ApprovalItem> = (actor, item) =>
  item.kind === 'spk_completion' &&
  item.requestedById === actor.user.id &&
  actor.systemMode !== 'Setup'
    ? APPROVAL_MESSAGES.ownRequest
    : null;

/**
 * §8.3, BR-03, BR-04, DEC-02: canApprove for every approval kind. Approve and Reject follow the same
 * rules; Reject also needs a reason, which the service checks on the payload. The requester rule
 * [S2] applies to Approve only.
 */
export const APPROVAL_POLICIES: Policies<ApprovalItem, ApprovalReviewAction> = {
  approve: { ...decision, rules: [...(decision.rules ?? []), notRequester] },
  reject: decision,
};

/** DEC-205 (S1): capability + planner-kind eligibility is the 403 gate before any state conflict. */
export function approvalEligibilityRefusal(actor: Actor, item: ApprovalItem): string | null {
  return kindCapability(actor, item) ?? plannerKind(actor, item);
}

/** True when this actor may see the item in its inbox: it may decide it now (REQ-APR-006). */
export function inInbox(actor: Actor, item: ApprovalItem): boolean {
  return refusalOf(APPROVAL_POLICIES, actor, item, 'approve') === null;
}
