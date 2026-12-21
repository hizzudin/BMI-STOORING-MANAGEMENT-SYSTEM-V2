import type { AsgStatus, JunctionMode, NextUnlock } from '../enums/index.js';
import {
  evaluateCondition,
  conditionFieldKeys,
  type ConditionExpr,
  type FieldValues,
} from './conditions.js';

// TASK-318 (DEC-183, DEC-198): pure split, decision, join and unlock rules.

export type OwnerKind = 'Step' | 'Gateway';

export interface BranchAttrs {
  branchKey: string;
  condition: ConditionExpr | null;
  isDefault: boolean;
}
export interface SplitInput {
  mode: JunctionMode;
  branches: BranchAttrs[];
}
export interface SplitReason {
  branchKey?: string;
  code: string;
  message: string;
}
export interface SplitEvaluation {
  outcome: 'Active' | 'Needs_Decision' | 'Ambiguous';
  activeBranchKeys: string[];
  branchResults: Record<string, 'true' | 'false' | 'unknown'>;
  reasons: SplitReason[];
}

export class DecisionInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DecisionInputError';
  }
}

/**
 * Evaluates the branches from one immutable snapshot. `isDefault` is deliberately not read:
 * a marked default only pre-selects the decider's form and never activates automatically.
 */
export function evaluateSplit(
  ownerKind: OwnerKind,
  ownerId: number,
  split: SplitInput,
  fieldValues: FieldValues,
  now: Date,
): SplitEvaluation {
  void ownerKind;
  void ownerId;
  void now;
  const results: Record<string, 'true' | 'false' | 'unknown'> = {};
  const reasons: SplitReason[] = [];
  for (const branch of split.branches) {
    const result =
      branch.condition === null ? 'true' : evaluateCondition(branch.condition, fieldValues);
    results[branch.branchKey] = result;
    if (result === 'true') {
      reasons.push({
        branchKey: branch.branchKey,
        code: 'TRUE',
        message: `Branch ${branch.branchKey} is true.`,
      });
    } else if (result === 'false') {
      reasons.push({
        branchKey: branch.branchKey,
        code: 'FALSE',
        message: `Branch ${branch.branchKey} is false.`,
      });
    } else {
      reasons.push({
        branchKey: branch.branchKey,
        code: 'UNKNOWN',
        message: `Branch ${branch.branchKey} is unknown.`,
      });
      if (branch.condition) {
        for (const field of new Set(conditionFieldKeys(branch.condition))) {
          if (!fieldValues.has(field)) {
            reasons.push({
              branchKey: branch.branchKey,
              code: 'MISSING_FIELD',
              message: `Field ${field} is missing.`,
            });
          }
        }
      }
    }
  }
  const keys = split.branches.map((branch) => branch.branchKey);
  if (split.mode === 'AND') {
    return { outcome: 'Active', activeBranchKeys: keys, branchResults: results, reasons };
  }
  const trueKeys = keys.filter((key) => results[key] === 'true');
  if (split.mode === 'XOR') {
    if (trueKeys.length === 1) {
      return { outcome: 'Active', activeBranchKeys: trueKeys, branchResults: results, reasons };
    }
    return {
      outcome: trueKeys.length === 0 ? 'Needs_Decision' : 'Ambiguous',
      activeBranchKeys: [],
      branchResults: results,
      reasons,
    };
  }
  return {
    outcome: trueKeys.length > 0 ? 'Active' : 'Needs_Decision',
    activeBranchKeys: trueKeys,
    branchResults: results,
    reasons,
  };
}

export interface DecideSplitInput {
  mode: 'XOR' | 'OR';
  validBranchKeys: readonly string[];
  defaultBranchKey: string | null;
}

/**
 * Pure manual decision rule (R24). It checks membership, distinctness and arity itself and
 * returns the chosen keys in branch order. The caller writes the record and the edges.
 */
export function decideSplit(
  split: DecideSplitInput,
  branchKeys: readonly string[],
  deciderId: number,
  now: Date,
): { activeBranchKeys: string[]; source: 'Manual' | 'Default' } {
  void deciderId;
  void now;
  if (split.mode !== 'XOR' && split.mode !== 'OR') {
    throw new DecisionInputError('Only an XOR or OR split can be decided.');
  }
  if (new Set(branchKeys).size !== branchKeys.length) {
    throw new DecisionInputError('Choose each branch once.');
  }
  if (branchKeys.length === 0) {
    throw new DecisionInputError('Choose at least one branch.');
  }
  if (split.mode === 'XOR' && branchKeys.length !== 1) {
    throw new DecisionInputError('Choose exactly one branch.');
  }
  if (branchKeys.some((key) => !split.validBranchKeys.includes(key))) {
    throw new DecisionInputError('Choose one of the current branches.');
  }
  const chosen = new Set(branchKeys);
  return {
    activeBranchKeys: split.validBranchKeys.filter((key) => chosen.has(key)),
    source:
      split.defaultBranchKey !== null && chosen.has(split.defaultBranchKey) ? 'Default' : 'Manual',
  };
}

export type Activation = 'Active' | 'Inactive' | 'Pending';
export interface IncomingState {
  edgeKey: string;
  activation: Activation;
  satisfied: boolean;
}

export function evaluateJoin(
  joinMode: JunctionMode,
  incomingStates: readonly IncomingState[],
): 'Waiting' | 'Ready' {
  if (incomingStates.length === 0) return 'Waiting';
  const active = incomingStates.filter((state) => state.activation === 'Active');
  if (joinMode === 'AND') {
    return incomingStates.every((state) => state.activation === 'Active' && state.satisfied)
      ? 'Ready'
      : 'Waiting';
  }
  if (joinMode === 'OR') {
    return active.length > 0 &&
      active.every((state) => state.satisfied) &&
      !incomingStates.some((state) => state.activation === 'Pending')
      ? 'Ready'
      : 'Waiting';
  }
  return active.some((state) => state.satisfied) ? 'Ready' : 'Waiting';
}

export function nextStepUnlock(
  step: { nextUnlock: NextUnlock; status: AsgStatus },
  successor: { opened: boolean },
): 'Ready' | 'Waiting' {
  if (successor.opened) return 'Ready';
  if (step.status === 'Verified' || step.status === 'Skipped') return 'Ready';
  if (step.nextUnlock === 'After_Verified') return 'Waiting';
  return step.status === 'Submitted' ? 'Ready' : 'Waiting';
}
