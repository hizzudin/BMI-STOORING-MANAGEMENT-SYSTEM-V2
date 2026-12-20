import {
  validateCondition,
  validateDag,
  type ConditionExpr,
  type ConditionFieldRegistry,
  type DagEdge,
  type EdgeInput,
  type GatewayInput,
  type GraphNode,
  type SpkPlanStep,
  type Violation,
} from '@bmi/shared';
import type {
  SpkEdgeWrite,
  SpkGatewayWrite,
  SpkPlanStepWrite,
  SpkPlanWrite,
} from '../../ports/spks.js';

// TASK-318 (DEC-183, DEC-198): the save-time plan builder. Pure: no database, no clock.
// Explicit graph input is validated as sent; the legacy ordered composer becomes a linear chain.

export class WorkflowPlanInvalidError extends Error {
  constructor(readonly violations: Violation[]) {
    super(violations[0]?.message ?? 'The workflow plan is invalid.');
    this.name = 'WorkflowPlanInvalidError';
  }
}

const KEY_REQUIRED: Violation = {
  code: 'KEY_REQUIRED',
  message: 'Every step and gateway in a DAG plan needs a client key.',
};

function incomingPair(key: string, code: string, message: string): Violation {
  return { code, message, edgeKeys: [key] };
}

export interface WorkflowPlanSource {
  steps: readonly SpkPlanStep[];
  gateways?: readonly GatewayInput[];
  edges?: readonly EdgeInput[];
  registry: ConditionFieldRegistry;
}

export interface NormalizedWorkflowPlan {
  write: SpkPlanWrite;
  // Normalized node/edge views are useful to callers/tests without a second normalisation.
  steps: SpkPlanStepWrite[];
  gateways: SpkGatewayWrite[];
  edges: SpkEdgeWrite[];
}

/**
 * Build the candidate plan and collect every violation before any row is written. The explicit
 * mode is selected only when both graph arrays are present; one alone is refused.
 */
export function buildWorkflowPlan(source: WorkflowPlanSource): NormalizedWorkflowPlan {
  const violations: Violation[] = [];
  const hasGateways = source.gateways !== undefined;
  const hasEdges = source.edges !== undefined;
  if (hasGateways !== hasEdges) {
    throw new WorkflowPlanInvalidError([
      {
        code: 'WORKFLOW_INPUT_INCOMPLETE',
        message: 'Send both gateways and edges, or neither for the ordered composer.',
      },
    ]);
  }
  const explicit = hasGateways && hasEdges;
  if (!explicit && source.steps.length === 0) {
    // The existing Create SPK draft may be saved before any step is composed; Submit's own
    // composer check still refuses the empty plan. Explicit empty graph input is validated.
    return {
      write: { steps: [], gateways: [], edges: [] },
      steps: [],
      gateways: [],
      edges: [],
    };
  }
  const rawSteps = source.steps.map((step, index) => {
    const key = step.key?.trim();
    if (explicit && !key) violations.push(KEY_REQUIRED);
    return { step, key: key || `step-${index + 1}` };
  });
  const rawGateways = (source.gateways ?? []).map((gateway) => ({
    ...gateway,
    key: gateway.key.trim(),
  }));
  if (explicit) {
    const gatewayKeys = new Set(rawGateways.map((gateway) => gateway.key));
    const stepKeys = new Set(rawSteps.map((step) => step.key));
    for (const key of new Set([...stepKeys, ...gatewayKeys])) {
      if (gatewayKeys.has(key) && stepKeys.has(key)) {
        violations.push({
          code: 'DUPLICATE_NODE',
          message: `The client key ${key} is used by both a step and a gateway.`,
          nodeKeys: [key],
        });
      }
    }
  }
  const canonical = new Map<string, string>();
  for (const step of rawSteps) canonical.set(step.key, `Step:${step.key}`);
  for (const gateway of rawGateways) {
    if (!canonical.has(gateway.key)) canonical.set(gateway.key, `Gateway:${gateway.key}`);
  }
  const toCanonical = (raw: string): string | undefined => canonical.get(raw.trim());

  const rawEdges: Array<{
    key: string;
    from: string | undefined;
    to: string | undefined;
    fromRaw: string;
    toRaw: string;
    branchKey: string | null;
    condition: ConditionExpr | null;
    isDefault: boolean;
  }> = [];
  if (explicit) {
    for (const [index, input] of (source.edges ?? []).entries()) {
      const from = toCanonical(input.from);
      const to = toCanonical(input.to);
      const key = `${input.from}->${input.to}#${index + 1}`;
      if (!from || !to) {
        violations.push(
          incomingPair(key, 'UNKNOWN_NODE', 'An edge names a node that is not in this plan.'),
        );
        continue;
      }
      rawEdges.push({
        key,
        from,
        to,
        fromRaw: input.from,
        toRaw: input.to,
        branchKey: input.branchKey?.trim() || null,
        condition: (input.condition ?? null) as ConditionExpr | null,
        isDefault: input.isDefault ?? false,
      });
    }
  } else {
    for (let index = 0; index < rawSteps.length - 1; index += 1) {
      const from = rawSteps[index];
      const to = rawSteps[index + 1];
      if (!from || !to) continue;
      rawEdges.push({
        key: `${from.key}->${to.key}`,
        from: `Step:${from.key}`,
        to: `Step:${to.key}`,
        fromRaw: from.key,
        toRaw: to.key,
        branchKey: null,
        condition: null,
        isDefault: false,
      });
    }
  }

  const outgoing = new Map<string, typeof rawEdges>();
  for (const edge of rawEdges) {
    if (!edge.from) continue;
    outgoing.set(edge.from, [...(outgoing.get(edge.from) ?? []), edge]);
  }

  const graphNodes: GraphNode[] = [];
  const normalizedSteps: SpkPlanStepWrite[] = rawSteps.map(({ step, key }) => {
    const nodeKey = `Step:${key}`;
    const out = outgoing.get(nodeKey) ?? [];
    const mode = step.splitMode ?? 'AND';
    const suppliedRole = step.splitDeciderRole ?? null;
    const suppliedDefault = step.splitDefaultBranchKey?.trim() || null;
    const isXorOrSplit = out.length >= 2 && mode !== 'AND';
    let role: SpkPlanStepWrite['splitDeciderRole'] = null;
    let defaultKey: string | null = null;
    if (isXorOrSplit) {
      role = suppliedRole ?? 'Planner';
      const defaults = out.filter((edge) => edge.isDefault);
      const derived = defaults.length === 1 ? (defaults[0]?.branchKey ?? null) : null;
      if (suppliedDefault !== null && suppliedDefault !== derived) {
        violations.push({
          code: 'DEFAULT_BRANCH_MISMATCH',
          message: 'The split default branch does not match its default edge.',
          nodeKeys: [nodeKey],
        });
      }
      defaultKey = derived;
    } else if (suppliedRole !== null || suppliedDefault !== null) {
      violations.push({
        code: 'INVALID_SPLIT_CONFIG',
        message: 'Only an XOR or OR split with two or more branches has a decider or default.',
        nodeKeys: [nodeKey],
      });
    }
    const title = step.title?.trim() ? step.title.trim() : null;
    const instructions = step.instructions?.trim() ? step.instructions.trim() : null;
    const normalized: SpkPlanStepWrite = {
      ...step,
      key,
      title,
      instructions,
      nextUnlock: step.nextUnlock ?? 'On_Submit',
      joinMode: step.joinMode ?? 'AND',
      splitMode: mode,
      splitDeciderRole: role,
      splitDefaultBranchKey: defaultKey,
    };
    graphNodes.push({
      key: nodeKey,
      kind: 'Step',
      joinMode: normalized.joinMode,
      splitMode: normalized.splitMode,
      nextUnlock: normalized.nextUnlock,
      splitDeciderRole: role,
      splitDefaultBranchKey: defaultKey,
    });
    return normalized;
  });

  const normalizedGateways: SpkGatewayWrite[] = rawGateways.map((gateway) => {
    const nodeKey = `Gateway:${gateway.key}`;
    const out = outgoing.get(nodeKey) ?? [];
    const applicable = gateway.kind === 'Xor_Split' || gateway.kind === 'Or_Split';
    const suppliedRole = gateway.splitDeciderRole ?? null;
    const suppliedDefault = gateway.splitDefaultBranchKey?.trim() || null;
    let role: SpkGatewayWrite['splitDeciderRole'] = null;
    let defaultKey: string | null = null;
    if (applicable) {
      role = suppliedRole ?? 'Planner';
      const defaults = out.filter((edge) => edge.isDefault);
      const derived = defaults.length === 1 ? (defaults[0]?.branchKey ?? null) : null;
      if (suppliedDefault !== null && suppliedDefault !== derived) {
        violations.push({
          code: 'DEFAULT_BRANCH_MISMATCH',
          message: 'The split default branch does not match its default edge.',
          nodeKeys: [nodeKey],
        });
      }
      defaultKey = derived;
    } else if (suppliedRole !== null || suppliedDefault !== null) {
      violations.push({
        code: 'INVALID_SPLIT_CONFIG',
        message: 'Only an XOR or OR split gateway has a decider or default.',
        nodeKeys: [nodeKey],
      });
    }
    graphNodes.push({
      key: nodeKey,
      kind: 'Gateway',
      gatewayKind: gateway.kind,
      splitDeciderRole: role,
      splitDefaultBranchKey: defaultKey,
    });
    return {
      key: gateway.key,
      kind: gateway.kind,
      splitDeciderRole: role,
      splitDefaultBranchKey: defaultKey,
    };
  });

  const normalizedEdges: SpkEdgeWrite[] = rawEdges.flatMap((edge) => {
    if (!edge.from || !edge.to) return [];
    return [
      {
        from: edge.from,
        to: edge.to,
        branchKey: edge.branchKey,
        condition: edge.condition ?? null,
        isDefault: edge.isDefault,
      },
    ];
  });
  const graphEdges: DagEdge[] = rawEdges.flatMap((edge) => {
    if (!edge.from || !edge.to) return [];
    return [
      {
        key: edge.key,
        fromKey: edge.from,
        toKey: edge.to,
        branchKey: edge.branchKey,
        condition: edge.condition ?? null,
        isDefault: edge.isDefault,
      },
    ];
  });

  const dag = validateDag(graphNodes, graphEdges);
  violations.push(...dag.violations);
  for (const edge of graphEdges) {
    if (!edge.condition) continue;
    for (const problem of validateCondition(edge.condition, source.registry)) {
      violations.push({ ...problem, edgeKeys: [String(edge.key)] });
    }
  }
  const unique = [
    ...new Map(
      violations.map((violation) => [
        `${violation.code}\u0000${violation.message}\u0000${violation.nodeKeys?.join(',') ?? ''}\u0000${violation.edgeKeys?.join(',') ?? ''}`,
        violation,
      ]),
    ).values(),
  ];
  if (unique.length > 0) throw new WorkflowPlanInvalidError(unique);
  return {
    write: {
      steps: normalizedSteps,
      gateways: normalizedGateways,
      edges: normalizedEdges,
    },
    steps: normalizedSteps,
    gateways: normalizedGateways,
    edges: normalizedEdges,
  };
}
