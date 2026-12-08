import type { ApprovalKind, Role } from '@bmi/shared';
import type { ClockPort } from '../../ports/clock.js';
import type { SpkGateways } from '../../ports/spks.js';
import { plannerApprovalOn } from '../iam/capabilities.js';

/** REQ-NTF-005: the Approvers of an SPK approval kind; the Planner joins while the switch covers it. */
const APPROVER_ROLES: readonly Role[] = ['Supervisor', 'GM', 'System_Admin'];

export async function approverRecipients(
  gateways: SpkGateways,
  clock: ClockPort,
  kind: ApprovalKind,
): Promise<number[]> {
  const roles: Role[] = [...APPROVER_ROLES];
  const state = await gateways.plannerApproval.read();
  if (plannerApprovalOn(state, clock.now()) && state.kinds.includes(kind)) roles.push('Planner');
  return gateways.notifications.activeUsersWithRoles(roles);
}
