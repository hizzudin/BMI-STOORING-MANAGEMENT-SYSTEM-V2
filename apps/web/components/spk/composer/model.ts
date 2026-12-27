import {
  validateCondition,
  validateDag,
  readinessLevels,
  type ComposerModule,
  type ComposerStep,
  type ConditionExpr,
  type ConditionField,
  type ConditionFieldRegistry,
  type GraphNode,
  type DagEdge,
  type JunctionKind,
  type JunctionMode,
  type NextUnlock,
  type Role,
  type Violation,
} from '@bmi/shared';

/** TASK-319/DEC-184: the one unsaved plan both Flow and List render. */
export interface ComposerStepDraft extends ComposerStep {
  key: string;
  title: string | null;
  instructions: string | null;
  nextUnlock: NextUnlock;
  joinMode: JunctionMode;
  splitMode: JunctionMode;
  splitDeciderRole: Role | null;
  splitDefaultBranchKey: string | null;
  assignedTo?: number | null;
}

export interface GatewayDraft {
  key: string;
  kind: JunctionKind;
  splitDeciderRole: Role | null;
  splitDefaultBranchKey: string | null;
}

export interface EdgeDraft {
  key: string;
  from: string;
  to: string;
  branchKey: string | null;
  condition: ConditionExpr | null;
  isDefault: boolean;
}

export interface ComposerPlanDraft {
  steps: ComposerStepDraft[];
  gateways: GatewayDraft[];
  edges: EdgeDraft[];
}

export interface NodePosition {
  x: number;
  y: number;
}

let nextId = 0;
export const freshKey = (prefix: 'Step' | 'Gateway' | 'edge') => `${prefix}:${++nextId}`;

export const emptyPlan = (): ComposerPlanDraft => ({ steps: [], gateways: [], edges: [] });

export const modeOfKind = (kind: JunctionKind): JunctionMode =>
  kind.startsWith('And_') ? 'AND' : kind.startsWith('Xor_') ? 'XOR' : 'OR';

export const directionOfKind = (kind: JunctionKind): 'Join' | 'Split' =>
  kind.endsWith('_Join') ? 'Join' : 'Split';

export const isSplitNode = (plan: ComposerPlanDraft, nodeKey: string): boolean => {
  const gateway = plan.gateways.find((one) => one.key === nodeKey);
  if (gateway) return directionOfKind(gateway.kind) === 'Split';
  return plan.steps.some((one) => one.key === nodeKey);
};

const isConditionalSource = (plan: ComposerPlanDraft, nodeKey: string): boolean => {
  const gateway = plan.gateways.find((one) => one.key === nodeKey);
  if (gateway)
    return directionOfKind(gateway.kind) === 'Split' && modeOfKind(gateway.kind) !== 'AND';
  const step = plan.steps.find((one) => one.key === nodeKey);
  return step !== undefined && step.splitMode !== 'AND';
};

export const splitModeOf = (plan: ComposerPlanDraft, nodeKey: string): JunctionMode => {
  const gateway = plan.gateways.find((one) => one.key === nodeKey);
  if (gateway) return modeOfKind(gateway.kind);
  return plan.steps.find((one) => one.key === nodeKey)?.splitMode ?? 'AND';
};

export const stepFromModule = (
  module: ComposerModule,
  key = freshKey('Step'),
): ComposerStepDraft => ({
  key,
  module: module.code,
  executorRoles: [...module.executorRoles],
  verifierRole: 'Planner',
  isOptional: false,
  options: {},
  details: {},
  title: null,
  instructions: null,
  nextUnlock: 'On_Submit',
  joinMode: 'AND',
  splitMode: 'AND',
  splitDeciderRole: null,
  splitDefaultBranchKey: null,
  assignedTo: null,
});

export const gatewayFromKind = (kind: JunctionKind, key = freshKey('Gateway')): GatewayDraft => ({
  key,
  kind,
  splitDeciderRole:
    directionOfKind(kind) === 'Split' && modeOfKind(kind) !== 'AND' ? 'Planner' : null,
  splitDefaultBranchKey: null,
});

export const outgoingOf = (plan: ComposerPlanDraft, nodeKey: string): EdgeDraft[] =>
  plan.edges.filter((edge) => edge.from === nodeKey);

export const incomingOf = (plan: ComposerPlanDraft, nodeKey: string): EdgeDraft[] =>
  plan.edges.filter((edge) => edge.to === nodeKey);

export const splitDefaultOf = (plan: ComposerPlanDraft, nodeKey: string): string | null =>
  outgoingOf(plan, nodeKey).find((edge) => edge.isDefault)?.branchKey ?? null;

const uniqueBranchKeys = (edges: readonly EdgeDraft[]): EdgeDraft[] => {
  const used = new Set<string>();
  return edges.map((edge, index) => {
    let branchKey = edge.branchKey;
    if (branchKey === null || branchKey === '') {
      do {
        branchKey = `branch-${index + 1}`;
      } while (used.has(branchKey));
    }
    used.add(branchKey);
    return { ...edge, branchKey };
  });
};

/** TASK-319/M5: every edit normalizes counts, modes, branch attributes and defaults. */
export const normalize = (plan: ComposerPlanDraft): ComposerPlanDraft => {
  const normalized = plan.edges.map((edge) => ({ ...edge }));
  const bySource = new Map<string, EdgeDraft[]>();
  const byTarget = new Map<string, EdgeDraft[]>();
  for (const edge of normalized) {
    bySource.set(edge.from, [...(bySource.get(edge.from) ?? []), edge]);
    byTarget.set(edge.to, [...(byTarget.get(edge.to) ?? []), edge]);
  }
  const updateSource = (sourceKey: string, conditional: boolean): void => {
    const list = bySource.get(sourceKey) ?? [];
    if (list.length < 2) {
      for (const edge of list) {
        edge.branchKey = null;
        edge.condition = null;
        edge.isDefault = false;
      }
      return;
    }
    if (!conditional) {
      for (const edge of list) {
        edge.condition = null;
        edge.isDefault = false;
      }
      const keyed = uniqueBranchKeys(list);
      for (let index = 0; index < keyed.length; index += 1) list[index] = keyed[index] as EdgeDraft;
      return;
    }
    let seenDefault = false;
    for (const edge of list) {
      if (edge.isDefault && seenDefault) edge.isDefault = false;
      if (edge.isDefault) seenDefault = true;
    }
    const keys = uniqueBranchKeys(list);
    for (let index = 0; index < keys.length; index += 1) list[index] = keys[index] as EdgeDraft;
  };
  const steps = plan.steps.map((step) => {
    const outgoing = bySource.get(step.key) ?? [];
    const incoming = byTarget.get(step.key) ?? [];
    updateSource(step.key, outgoing.length >= 2 && step.splitMode !== 'AND');
    const splitMode: JunctionMode = outgoing.length < 2 ? 'AND' : step.splitMode;
    const joinMode: JunctionMode = incoming.length < 2 ? 'AND' : step.joinMode;
    return {
      ...step,
      splitMode,
      joinMode,
      splitDeciderRole: splitMode === 'AND' ? null : (step.splitDeciderRole ?? 'Planner'),
      splitDefaultBranchKey:
        splitMode === 'AND' ? null : (outgoing.find((edge) => edge.isDefault)?.branchKey ?? null),
    };
  });
  const gateways = plan.gateways.map((gateway) => {
    const outgoing = bySource.get(gateway.key) ?? [];
    const conditional =
      directionOfKind(gateway.kind) === 'Split' && modeOfKind(gateway.kind) !== 'AND';
    updateSource(gateway.key, conditional);
    return {
      ...gateway,
      splitDeciderRole: conditional ? (gateway.splitDeciderRole ?? 'Planner') : null,
      splitDefaultBranchKey: conditional
        ? (outgoing.find((edge) => edge.isDefault)?.branchKey ?? null)
        : null,
    };
  });
  // updateSource replaces entries in its local list; write the normalized edge attributes back.
  const edgeByKey = new Map<string, EdgeDraft>();
  for (const list of bySource.values()) for (const edge of list) edgeByKey.set(edge.key, edge);
  return {
    steps,
    gateways,
    edges: normalized.map((edge) => edgeByKey.get(edge.key) ?? edge),
  };
};

const replaceEdges = (plan: ComposerPlanDraft, edges: EdgeDraft[]): ComposerPlanDraft =>
  normalize({ ...plan, edges });

export const addStartStep = (
  plan: ComposerPlanDraft,
  module: ComposerModule,
): ComposerPlanDraft => ({
  ...plan,
  steps: [...plan.steps, stepFromModule(module)],
});

export const addGateway = (plan: ComposerPlanDraft, kind: JunctionKind): ComposerPlanDraft => ({
  ...plan,
  gateways: [...plan.gateways, gatewayFromKind(kind)],
});

export const insertStepOnEdge = (
  plan: ComposerPlanDraft,
  module: ComposerModule,
  edgeKey: string,
): ComposerPlanDraft => {
  const original = plan.edges.find((edge) => edge.key === edgeKey);
  if (!original) return plan;
  const step = stepFromModule(module);
  const conditional = isConditionalSource(plan, original.from);
  const first: EdgeDraft = {
    key: freshKey('edge'),
    from: original.from,
    to: step.key,
    branchKey: conditional ? original.branchKey : null,
    condition: conditional ? original.condition : null,
    isDefault: conditional ? original.isDefault : false,
  };
  const second: EdgeDraft = {
    key: freshKey('edge'),
    from: step.key,
    to: original.to,
    branchKey: null,
    condition: null,
    isDefault: false,
  };
  return replaceEdges({ ...plan, steps: [...plan.steps, step] }, [
    ...plan.edges.filter((edge) => edge.key !== edgeKey),
    first,
    second,
  ]);
};

export const addAfterNode = (
  plan: ComposerPlanDraft,
  module: ComposerModule,
  nodeKey: string | null,
): ComposerPlanDraft => {
  if (nodeKey === null) return addStartStep(plan, module);
  const step = stepFromModule(module);
  const edge: EdgeDraft = {
    key: freshKey('edge'),
    from: nodeKey,
    to: step.key,
    branchKey: null,
    condition: null,
    isDefault: false,
  };
  return replaceEdges({ ...plan, steps: [...plan.steps, step] }, [...plan.edges, edge]);
};

export const removeNode = (plan: ComposerPlanDraft, nodeKey: string): ComposerPlanDraft =>
  normalize({
    steps: plan.steps.filter((step) => step.key !== nodeKey),
    gateways: plan.gateways.filter((gateway) => gateway.key !== nodeKey),
    edges: plan.edges.filter((edge) => edge.from !== nodeKey && edge.to !== nodeKey),
  });

export const removeEdge = (plan: ComposerPlanDraft, edgeKey: string): ComposerPlanDraft =>
  replaceEdges(
    plan,
    plan.edges.filter((edge) => edge.key !== edgeKey),
  );

export interface EditResult {
  plan: ComposerPlanDraft;
  violation?: Violation;
}

const wouldCycle = (plan: ComposerPlanDraft, from: string, to: string): boolean => {
  const seen = new Set<string>();
  const stack = [to];
  while (stack.length > 0) {
    const current = stack.pop() as string;
    if (current === from) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    for (const edge of plan.edges) if (edge.from === current) stack.push(edge.to);
  }
  return false;
};

export const connect = (plan: ComposerPlanDraft, from: string, to: string): EditResult => {
  if (from === to) {
    return {
      plan,
      violation: {
        code: 'SELF_EDGE',
        message: "A node can't connect to itself.",
        nodeKeys: [from],
      },
    };
  }
  if (plan.edges.some((edge) => edge.from === from && edge.to === to)) {
    return {
      plan,
      violation: {
        code: 'DUPLICATE_EDGE',
        message: 'These nodes are already connected.',
        nodeKeys: [from, to],
      },
    };
  }
  if (wouldCycle(plan, from, to)) {
    return {
      plan,
      violation: {
        code: 'CYCLE',
        message: 'This connection would create a loop. A workflow must be acyclic.',
        nodeKeys: [from, to],
      },
    };
  }
  return {
    plan: replaceEdges(plan, [
      ...plan.edges,
      { key: freshKey('edge'), from, to, branchKey: null, condition: null, isDefault: false },
    ]),
  };
};

export const rewire = (
  plan: ComposerPlanDraft,
  edgeKey: string,
  end: 'from' | 'to',
  nodeKey: string,
): EditResult => {
  const edge = plan.edges.find((one) => one.key === edgeKey);
  if (!edge) return { plan };
  const nextFrom = end === 'from' ? nodeKey : edge.from;
  const nextTo = end === 'to' ? nodeKey : edge.to;
  if (nextFrom === nextTo) {
    return {
      plan,
      violation: {
        code: 'SELF_EDGE',
        message: "A node can't connect to itself.",
        nodeKeys: [nodeKey],
      },
    };
  }
  if (plan.edges.some((one) => one.key !== edgeKey && one.from === nextFrom && one.to === nextTo)) {
    return {
      plan,
      violation: {
        code: 'DUPLICATE_EDGE',
        message: 'These nodes are already connected.',
        nodeKeys: [nextFrom, nextTo],
      },
    };
  }
  const without = { ...plan, edges: plan.edges.filter((one) => one.key !== edgeKey) };
  if (wouldCycle(without, nextFrom, nextTo)) {
    return {
      plan,
      violation: {
        code: 'CYCLE',
        message: 'This connection would create a loop. A workflow must be acyclic.',
        nodeKeys: [nextFrom, nextTo],
      },
    };
  }
  return {
    plan: replaceEdges(
      plan,
      plan.edges.map((one) => (one.key === edgeKey ? { ...one, from: nextFrom, to: nextTo } : one)),
    ),
  };
};

export const setStepSplitMode = (
  plan: ComposerPlanDraft,
  nodeKey: string,
  mode: JunctionMode,
): ComposerPlanDraft =>
  normalize({
    ...plan,
    steps: plan.steps.map((step) =>
      step.key === nodeKey
        ? {
            ...step,
            splitMode: mode,
            splitDeciderRole: mode === 'AND' ? null : (step.splitDeciderRole ?? 'Planner'),
            splitDefaultBranchKey: mode === 'AND' ? null : step.splitDefaultBranchKey,
          }
        : step,
    ),
  });

export const setStepJoinMode = (
  plan: ComposerPlanDraft,
  nodeKey: string,
  mode: JunctionMode,
): ComposerPlanDraft =>
  normalize({
    ...plan,
    steps: plan.steps.map((step) => (step.key === nodeKey ? { ...step, joinMode: mode } : step)),
  });

export const changeGatewayKind = (
  plan: ComposerPlanDraft,
  gatewayKey: string,
  kind: JunctionKind,
): ComposerPlanDraft =>
  normalize({
    ...plan,
    gateways: plan.gateways.map((gateway) =>
      gateway.key === gatewayKey
        ? {
            ...gateway,
            kind,
            splitDeciderRole:
              directionOfKind(kind) === 'Split' && modeOfKind(kind) !== 'AND' ? 'Planner' : null,
            splitDefaultBranchKey: null,
          }
        : gateway,
    ),
  });

export const updateStep = (
  plan: ComposerPlanDraft,
  nodeKey: string,
  change: Partial<Omit<ComposerStepDraft, 'key'>>,
): ComposerPlanDraft =>
  normalize({
    ...plan,
    steps: plan.steps.map((step) => (step.key === nodeKey ? { ...step, ...change } : step)),
  });

export const updateGateway = (
  plan: ComposerPlanDraft,
  nodeKey: string,
  change: Partial<Omit<GatewayDraft, 'key'>>,
): ComposerPlanDraft =>
  normalize({
    ...plan,
    gateways: plan.gateways.map((gateway) =>
      gateway.key === nodeKey ? { ...gateway, ...change } : gateway,
    ),
  });

export const updateEdge = (
  plan: ComposerPlanDraft,
  edgeKey: string,
  change: Partial<Pick<EdgeDraft, 'branchKey' | 'condition' | 'isDefault'>>,
): ComposerPlanDraft => {
  const target = plan.edges.find((edge) => edge.key === edgeKey);
  if (!target) return plan;
  return normalize({
    ...plan,
    edges: plan.edges.map((edge) => {
      if (edge.key === edgeKey) return { ...edge, ...change };
      if (change.isDefault === true && edge.from === target.from) {
        return { ...edge, isDefault: false };
      }
      return edge;
    }),
  });
};

export const toGraph = (plan: ComposerPlanDraft): { nodes: GraphNode[]; edges: DagEdge[] } => ({
  nodes: [
    ...plan.steps.map((step): GraphNode => ({
      key: step.key,
      kind: 'Step',
      joinMode: step.joinMode,
      splitMode: step.splitMode,
      nextUnlock: step.nextUnlock,
      splitDeciderRole: step.splitDeciderRole,
      splitDefaultBranchKey: step.splitDefaultBranchKey,
    })),
    ...plan.gateways.map((gateway): GraphNode => ({
      key: gateway.key,
      kind: 'Gateway',
      gatewayKind: gateway.kind,
      splitDeciderRole: gateway.splitDeciderRole,
      splitDefaultBranchKey: gateway.splitDefaultBranchKey,
    })),
  ],
  edges: plan.edges.map((edge) => ({
    key: edge.key,
    fromKey: edge.from,
    toKey: edge.to,
    branchKey: edge.branchKey,
    condition: edge.condition,
    isDefault: edge.isDefault,
  })),
});

export const validatePlan = (
  plan: ComposerPlanDraft,
  fields: readonly ConditionField[],
): Violation[] => {
  const graph = toGraph(plan);
  const result = validateDag(graph.nodes, graph.edges);
  const registry: ConditionFieldRegistry = {
    list: () => [...fields],
    resolve: (key) => fields.find((field) => field.key === key),
  };
  const violations = [...result.violations];
  for (const edge of plan.edges) {
    if (edge.condition === null) continue;
    for (const violation of validateCondition(edge.condition, registry)) {
      violations.push({ ...violation, edgeKeys: [edge.key] });
    }
  }
  return violations;
};

export interface ReadinessGroup {
  level: number;
  label: string;
  keys: string[];
}

export const readinessGroups = (plan: ComposerPlanDraft): ReadinessGroup[] => {
  const graph = toGraph(plan);
  const levels = readinessLevels(graph);
  const groups: ReadinessGroup[] = [];
  for (const node of graph.nodes) {
    const level = levels.get(node.key) ?? 0;
    let group = groups.find((one) => one.level === level);
    if (!group) {
      group = { level, label: level === 0 ? 'START STEPS' : `NEXT · LEVEL ${level}`, keys: [] };
      groups.push(group);
    }
    group.keys.push(node.key);
  }
  return groups.sort((a, b) => a.level - b.level);
};

export const layoutPositions = (plan: ComposerPlanDraft): Record<string, NodePosition> => {
  const positions: Record<string, NodePosition> = {};
  const groups = readinessGroups(plan);
  for (const group of groups) {
    group.keys.forEach((nodeKey, row) => {
      positions[nodeKey] = { x: group.level * 260 + 24, y: row * 150 + 24 };
    });
  }
  return positions;
};

/** TASK-319/R25: a preset always produces a plain linear chain with default settings. */
export const linearPlan = (steps: readonly ComposerStep[]): ComposerPlanDraft => {
  const drafts: ComposerStepDraft[] = steps.map((step, index) => ({
    ...step,
    key: `Step:preset-${index + 1}`,
    title: null,
    instructions: null,
    nextUnlock: 'On_Submit',
    joinMode: 'AND',
    splitMode: 'AND',
    splitDeciderRole: null,
    splitDefaultBranchKey: null,
    assignedTo: null,
  }));
  return normalize({
    steps: drafts,
    gateways: [],
    edges: drafts.slice(1).map((step, index) => ({
      key: freshKey('edge'),
      from: drafts[index]?.key ?? '',
      to: step.key,
      branchKey: null,
      condition: null,
      isDefault: false,
    })),
  });
};

export const isLinearPlan = (plan: ComposerPlanDraft): boolean => {
  if (plan.gateways.length > 0) return false;
  if (plan.steps.length <= 1) return true;
  const starts = plan.steps.filter((step) => !plan.edges.some((edge) => edge.to === step.key));
  if (starts.length !== 1) return false;
  const start = starts[0];
  if (!start) return false;
  let current = start.key;
  const visited = new Set<string>([current]);
  while (true) {
    const outgoing = plan.edges.filter((edge) => edge.from === current);
    if (outgoing.length > 1) return false;
    const next = outgoing[0]?.to;
    if (!next) break;
    if (visited.has(next)) return false;
    visited.add(next);
    current = next;
  }
  return visited.size === plan.steps.length;
};
