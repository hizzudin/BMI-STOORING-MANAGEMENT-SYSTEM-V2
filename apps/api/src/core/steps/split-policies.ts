import type { Role } from '@bmi/shared';
import { NOT_ALLOWED, refusalOf, type Actor, type Policies } from '../iam/actions.js';

// TASK-318 (REQ-ENG-021, DEC-198): the one table behind both the detail allowedActions and the
// decision command. L1 is the existing spk.create capability; L2 is the configured role or the
// System Admin's operational RL-3 role. Held/live state is a separate conflict check.

export interface SplitDecisionSubject {
  deciderRole: Role;
}

export const SPLIT_DECISION_POLICY: Policies<SplitDecisionSubject, 'decide'> = {
  decide: {
    anyOf: ['spk.create'],
    rules: [
      (actor, subject) =>
        actor.user.role === 'System_Admin' || actor.user.role === subject.deciderRole
          ? null
          : NOT_ALLOWED,
    ],
  },
};

export function splitDecisionRefusal(actor: Actor, subject: SplitDecisionSubject): string | null {
  return refusalOf(SPLIT_DECISION_POLICY, actor, subject, 'decide');
}

export function splitDecisionAllowed(actor: Actor, subject: SplitDecisionSubject): boolean {
  return splitDecisionRefusal(actor, subject) === null;
}
