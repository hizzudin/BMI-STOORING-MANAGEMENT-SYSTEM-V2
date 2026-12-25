import {
  readinessLevels,
  validateCondition,
  validateDag,
  type ComposerModule,
  type ConditionExpr,
  type ConditionFieldOption,
  type ConditionFieldRegistry,
  type DagEdge,
  type EdgeInput,
  type GatewayInput,
  type GraphNode,
  type JunctionKind,
  type JunctionMode,
  type NextUnlock,
  type Role,
  type Spk,
  type SpkPlanStep,
  type WorkflowViolation,
} from '@bmi/shared';

export interface ComposerStepDraft extends SpkPlanStep {
  key: string;
  title: string | null;
  instructions: string | null;
  nextUnlock: NextUnlock;
  joinMode: JunctionMode;
  splitMode: JunctionMode;
  splitDeciderRole: Role | null;
  splitDefaultBranchKey: string | null;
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

export interface ComposerPlan {
  steps: ComposerStepDraft[];
  gateways: GatewayDraft[];
  edges: EdgeDraft[];
}

export interface ComposerState {
  plan: ComposerPlan;
  undo: ComposerPlan[];
  redo: ComposerPlan[];
}

export interface PlanValidation {
  ok: boolean;
  violations: WorkflowViolation[];
  messagesByNode: Record<string, string[]>;
  messagesByEdge: Record<string, string[]>;
}

let local = 0;
const localKey = (prefix: string) => `${prefix}-${++local}`;
const cleanBranch = (value: string) =>
  value.replace(/[^A-Za-z0-9_:-]/g, '_').slice(0, 32) || 'branch';

export const emptyPlan = (): ComposerPlan => ({ steps: [], gateways: [], edges: [] });

export function newStepDraft(
  module: Pick<ComposerModule, 'code' | 'executorRoles'>,
  key = localKey('step'),
): ComposerStepDraft {
  return {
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
  };
}

export const newGatewayDraft = (
  key = localKey('gateway'),
  kind: JunctionKind = 'And_Join',
): GatewayDraft => ({
  key,
  kind,
  splitDeciderRole: null,
  splitDefaultBranchKey: null,
});

export const emptyComposerState = (plan: ComposerPlan = emptyPlan()): ComposerState => ({
  plan,
  undo: [],
  redo: [],
});

const samePlan = (left: ComposerPlan, right: ComposerPlan) =>
  JSON.stringify(left) === JSON.stringify(right);

/** Commit an edit; a no-op or refused edit never enters undo history. */
export function commitPlan(state: ComposerState, next: ComposerPlan): ComposerState {
  if (samePlan(state.plan, next)) return state;
  return { plan: next, undo: [...state.undo, state.plan], redo: [] };
}

export function undoPlan(state: ComposerState): ComposerState {
  const previous = state.undo[state.undo.length - 1];
  if (!previous) return state;
  return { plan: previous, undo: state.undo.slice(0, -1), redo: [state.plan, ...state.redo] };
}

export function redoPlan(state: ComposerState): ComposerState {
  const next = state.redo[0];
  if (!next) return state;
  return { plan: next, undo: [...state.undo, state.plan], redo: state.redo.slice(1) };
}

const nodesOf = (plan: ComposerPlan) => [
  ...plan.steps.map((step) => ({ key: step.key, kind: 'Step' as const })),
  ...plan.gateways.map((gateway) => ({ key: gateway.key, kind: 'Gateway' as const })),
];
const isGatewaySplit = (kind: JunctionKind) => kind.endsWith('_Split');
const isGatewayAndSplit = (kind: JunctionKind) => kind === 'And_Split';

function ensureBranchKeys(plan: ComposerPlan, nodeKey: string, outgoing: EdgeDraft[]): EdgeDraft[] {
  if (outgoing.length < 2) return plan.edges;
  const used = new Set<string>();
  const assigned = new Map<string, string>();
  for (const [index, edge] of outgoing.entries()) {
    let branch = edge.branchKey?.trim() || cleanBranch(edge.to);
    if (!branch || used.has(branch)) {
      let n = index + 1;
      while (used.has(`branch-${n}`)) n += 1;
      branch = `branch-${n}`;
    }
    used.add(branch);
    assigned.set(edge.key, branch);
  }
  return plan.edges.map((edge) =>
    edge.from === nodeKey && assigned.has(edge.key)
      ? { ...edge, branchKey: assigned.get(edge.key) ?? edge.branchKey ?? cleanBranch(edge.to) }
      : edge,
  );
}

/** One normalization point after every edit: M5 cleanup, single-edge attributes and branch keys. */
export function normalizePlan(plan: ComposerPlan): ComposerPlan {
  const keys = new Set(nodesOf(plan).map((node) => node.key));
  let edges = plan.edges.filter(
    (edge) => keys.has(edge.from) && keys.has(edge.to) && edge.from !== edge.to,
  );
  const incoming = new Map<string, number>();
  const outgoing = new Map<string, EdgeDraft[]>();
  for (const node of nodesOf(plan)) {
    incoming.set(node.key, 0);
    outgoing.set(node.key, []);
  }
  for (const edge of edges) {
    incoming.set(edge.to, (incoming.get(edge.to) ?? 0) + 1);
    outgoing.get(edge.from)?.push(edge);
  }
  const steps = plan.steps.map((step) => {
    const count = outgoing.get(step.key)?.length ?? 0;
    const incomingCount = incoming.get(step.key) ?? 0;
    const isSplit = count >= 2 && step.splitMode !== 'AND';
    return {
      ...step,
      joinMode: incomingCount >= 2 ? step.joinMode : 'AND',
      splitMode: count >= 2 ? step.splitMode : 'AND',
      splitDeciderRole: isSplit ? step.splitDeciderRole : null,
      splitDefaultBranchKey: isSplit ? step.splitDefaultBranchKey : null,
    };
  });
  const gateways = plan.gateways.map((gateway) => {
    const out = outgoing.get(gateway.key)?.length ?? 0;
    const isSplit = isGatewaySplit(gateway.kind) && out >= 2;
    return {
      ...gateway,
      splitDeciderRole: isSplit ? gateway.splitDeciderRole : null,
      splitDefaultBranchKey: isSplit ? gateway.splitDefaultBranchKey : null,
    };
  });
  const stepByKey = new Map(steps.map((step) => [step.key, step]));
  const gatewayByKey = new Map(gateways.map((gateway) => [gateway.key, gateway]));
  for (const node of nodesOf(plan)) {
    const out = outgoing.get(node.key) ?? [];
    const step = stepByKey.get(node.key);
    const gateway = gatewayByKey.get(node.key);
    const needsPlain = step
      ? out.length < 2
      : !gateway || !isGatewaySplit(gateway.kind) || out.length < 2;
    if (out.length >= 2 && step && step.splitMode === 'AND') {
      edges = edges.map((edge) =>
        edge.from === node.key ? { ...edge, condition: null, isDefault: false } : edge,
      );
    }
    if (out.length >= 2 && gateway && isGatewayAndSplit(gateway.kind)) {
      edges = edges.map((edge) =>
        edge.from === node.key ? { ...edge, condition: null, isDefault: false } : edge,
      );
    }
    if (out.length >= 2 && !needsPlain) edges = ensureBranchKeys({ ...plan, edges }, node.key, out);
    if (needsPlain) {
      edges = edges.map((edge) =>
        edge.from === node.key
          ? { ...edge, branchKey: null, condition: null, isDefault: false }
          : edge,
      );
    }
  }
  return { steps, gateways, edges };
}

export function addStep(plan: ComposerPlan, step: ComposerStepDraft): ComposerPlan {
  if (nodesOf(plan).some((node) => node.key === step.key)) return plan;
  return normalizePlan({ ...plan, steps: [...plan.steps, step] });
}

export function addGateway(plan: ComposerPlan, gateway: GatewayDraft): ComposerPlan {
  if (nodesOf(plan).some((node) => node.key === gateway.key)) return plan;
  return normalizePlan({ ...plan, gateways: [...plan.gateways, gateway] });
}

export function connect(
  plan: ComposerPlan,
  from: string,
  to: string,
  attrs: { branchKey?: string; condition?: ConditionExpr | null; isDefault?: boolean } = {},
): ComposerPlan {
  const keys = new Set(nodesOf(plan).map((node) => node.key));
  if (!keys.has(from) || !keys.has(to) || from === to) return plan;
  if (plan.edges.some((edge) => edge.from === from && edge.to === to)) return plan;
  const next: ComposerPlan = {
    ...plan,
    edges: [
      ...plan.edges,
      {
        key: localKey('edge'),
        from,
        to,
        branchKey: attrs.branchKey ?? null,
        condition: attrs.condition ?? null,
        isDefault: attrs.isDefault ?? false,
      },
    ],
  };
  return normalizePlan(next);
}

export function removeEdge(plan: ComposerPlan, edgeKey: string): ComposerPlan {
  return normalizePlan({ ...plan, edges: plan.edges.filter((edge) => edge.key !== edgeKey) });
}

export function removeNode(plan: ComposerPlan, nodeKey: string): ComposerPlan {
  return normalizePlan({
    steps: plan.steps.filter((step) => step.key !== nodeKey),
    gateways: plan.gateways.filter((gateway) => gateway.key !== nodeKey),
    edges: plan.edges.filter((edge) => edge.from !== nodeKey && edge.to !== nodeKey),
  });
}

export function rewire(plan: ComposerPlan, edgeKey: string, to: string): ComposerPlan {
  const edge = plan.edges.find((item) => item.key === edgeKey);
  if (!edge || edge.from === to || !nodesOf(plan).some((node) => node.key === to)) return plan;
  if (plan.edges.some((item) => item.key !== edgeKey && item.from === edge.from && item.to === to))
    return plan;
  return normalizePlan({
    ...plan,
    edges: plan.edges.map((item) => (item.key === edgeKey ? { ...item, to } : item)),
  });
}

export function insertNodeOnEdge(
  plan: ComposerPlan,
  edgeKey: string,
  at: string,
  stepOrGateway: ComposerStepDraft | GatewayDraft,
): ComposerPlan {
  const edge = plan.edges.find((item) => item.key === edgeKey);
  if (!edge || nodesOf(plan).some((node) => node.key === stepOrGateway.key)) return plan;
  if (at !== 'before' && at !== 'after') return plan;
  const inserted =
    'module' in stepOrGateway ? addStep(plan, stepOrGateway) : addGateway(plan, stepOrGateway);
  const old = inserted.edges.find((item) => item.key === edgeKey);
  if (!old) return inserted;
  const splitAttrs = {
    branchKey: old.branchKey,
    condition: old.condition,
    isDefault: old.isDefault,
  };
  const plain = { branchKey: null, condition: null, isDefault: false };
  const nextEdges = inserted.edges.flatMap((item) => {
    if (item.key !== edgeKey) return [item];
    const first = { ...item, key: localKey('edge'), to: stepOrGateway.key, ...splitAttrs };
    const second = {
      key: localKey('edge'),
      from: stepOrGateway.key,
      to: item.to,
      ...plain,
    };
    return at === 'before' ? [first, second] : [first, second];
  });
  return normalizePlan({ ...inserted, edges: nextEdges });
}

/**
 * Insert on an arrow per §5.44: the incoming edge keeps its branch attributes, and a plain edge
 * leaves the new node for the old target. `at` is retained for call-site readability; both values
 * mean “between from and to”.
 */
export const insertOntoArrow = insertNodeOnEdge;

export function setSplitMode(
  plan: ComposerPlan,
  nodeKey: string,
  mode: JunctionMode,
): ComposerPlan {
  const step = plan.steps.find((item) => item.key === nodeKey);
  if (step) {
    const next = {
      ...step,
      splitMode: mode,
      splitDeciderRole:
        mode === 'AND' ? step.splitDeciderRole : (step.splitDeciderRole ?? 'Planner'),
    };
    return normalizePlan({
      ...plan,
      steps: plan.steps.map((item) => (item.key === nodeKey ? next : item)),
    });
  }
  const gateway = plan.gateways.find((item) => item.key === nodeKey);
  if (!gateway) return plan;
  const kind: JunctionKind =
    mode === 'AND' ? 'And_Split' : mode === 'XOR' ? 'Xor_Split' : 'Or_Split';
  return setGatewayKind(plan, nodeKey, kind);
}

export function setGatewayKind(
  plan: ComposerPlan,
  nodeKey: string,
  kind: JunctionKind,
): ComposerPlan {
  const gateway = plan.gateways.find((item) => item.key === nodeKey);
  if (!gateway) return plan;
  const split = isGatewaySplit(kind);
  return normalizePlan({
    ...plan,
    gateways: plan.gateways.map((item) =>
      item.key === nodeKey
        ? {
            ...item,
            kind,
            splitDeciderRole: split
              ? kind === 'And_Split'
                ? null
                : (item.splitDeciderRole ?? 'Planner')
              : null,
            splitDefaultBranchKey:
              split && kind !== 'And_Split' ? item.splitDefaultBranchKey : null,
          }
        : item,
    ),
  });
}

export function saveGateway(
  plan: ComposerPlan,
  nodeKey: string,
  kind: JunctionKind,
  splitDeciderRole: Role | null,
  splitDefaultBranchKey: string | null,
): ComposerPlan {
  const gateway = plan.gateways.find((item) => item.key === nodeKey);
  if (!gateway) return plan;
  return normalizePlan({
    ...plan,
    gateways: plan.gateways.map((item) =>
      item.key === nodeKey ? { ...item, kind, splitDeciderRole, splitDefaultBranchKey } : item,
    ),
  });
}

export function setStepField(
  plan: ComposerPlan,
  nodeKey: string,
  patch: Partial<ComposerStepDraft>,
): ComposerPlan {
  const step = plan.steps.find((item) => item.key === nodeKey);
  if (!step) return plan;
  const nextEdges =
    patch.splitDefaultBranchKey === undefined
      ? plan.edges
      : plan.edges.map((edge) =>
          edge.from === nodeKey
            ? { ...edge, isDefault: edge.branchKey === patch.splitDefaultBranchKey }
            : edge,
        );
  return normalizePlan({
    ...plan,
    edges: nextEdges,
    steps: plan.steps.map((item) =>
      item.key === nodeKey ? { ...item, ...patch, key: item.key } : item,
    ),
  });
}

export function validatePlan(
  plan: ComposerPlan,
  catalogue: readonly ConditionFieldOption[],
): PlanValidation {
  const nodes: GraphNode[] = [
    ...plan.steps.map((step) => ({
      key: step.key,
      kind: 'Step' as const,
      joinMode: step.joinMode,
      splitMode: step.splitMode,
      nextUnlock: step.nextUnlock,
      splitDeciderRole: step.splitDeciderRole,
      splitDefaultBranchKey: step.splitDefaultBranchKey,
    })),
    ...plan.gateways.map((gateway) => ({
      key: gateway.key,
      kind: 'Gateway' as const,
      gatewayKind: gateway.kind,
      splitDeciderRole: gateway.splitDeciderRole,
      splitDefaultBranchKey: gateway.splitDefaultBranchKey,
    })),
  ];
  const edges: DagEdge[] = plan.edges.map((edge) => ({
    key: edge.key,
    fromKey: edge.from,
    toKey: edge.to,
    branchKey: edge.branchKey,
    condition: edge.condition,
    isDefault: edge.isDefault,
  }));
  const found = validateDag(nodes, edges).violations;
  const registry: ConditionFieldRegistry = {
    list: () => catalogue.map((field) => ({ ...field })),
    resolve: (key) => catalogue.find((field) => field.key === key),
  };
  const conditionViolations: WorkflowViolation[] = [];
  for (const edge of plan.edges) {
    if (!edge.condition) continue;
    for (const violation of validateCondition(edge.condition, registry)) {
      conditionViolations.push({ ...violation, edgeKeys: [edge.key] });
    }
  }
  const violations = [...found, ...conditionViolations];
  const messagesByNode: Record<string, string[]> = {};
  const messagesByEdge: Record<string, string[]> = {};
  for (const violation of violations) {
    for (const nodeKey of violation.nodeKeys ?? []) {
      (messagesByNode[nodeKey] ??= []).push(violation.message);
    }
    for (const edgeKey of violation.edgeKeys ?? []) {
      (messagesByEdge[edgeKey] ??= []).push(violation.message);
    }
  }
  return { ok: violations.length === 0, violations, messagesByNode, messagesByEdge };
}

export function listGroups(
  plan: ComposerPlan,
): { label: string; level: number; nodes: string[] }[] {
  const nodes: GraphNode[] = [
    ...plan.steps.map((step) => ({ key: step.key, kind: 'Step' as const })),
    ...plan.gateways.map((gateway) => ({ key: gateway.key, kind: 'Gateway' as const })),
  ];
  const edges: DagEdge[] = plan.edges.map((edge) => ({
    key: edge.key,
    fromKey: edge.from,
    toKey: edge.to,
    branchKey: edge.branchKey,
    condition: edge.condition,
    isDefault: edge.isDefault,
  }));
  if (nodes.length === 0) return [];
  let levels: Map<string, number>;
  try {
    levels = readinessLevels({ nodes, edges });
  } catch {
    levels = new Map(nodes.map((node) => [node.key, 0]));
  }
  const grouped = new Map<number, string[]>();
  for (const node of nodes) {
    const level = levels.get(node.key) ?? 0;
    grouped.set(level, [...(grouped.get(level) ?? []), node.key]);
  }
  return [...grouped.entries()]
    .sort(([left], [right]) => left - right)
    .map(([level, keys]) => ({
      label: level === 0 ? 'START STEPS' : `NEXT ${level}`,
      level,
      nodes: keys,
    }));
}

export function autoLayout(plan: ComposerPlan): Record<string, { x: number; y: number }> {
  const groups = listGroups(plan);
  const layout: Record<string, { x: number; y: number }> = {};
  for (const group of groups) {
    for (const [row, key] of group.nodes.entries()) {
      layout[key] = { x: 64 + group.level * 260, y: 64 + row * 152 };
    }
  }
  return layout;
}

export function fromSpk(spk: Pick<Spk, 'steps' | 'workflow'>): ComposerPlan {
  const workflow = spk.workflow ?? { gateways: [], edges: [] };
  const steps: ComposerStepDraft[] = spk.steps.map((step) => ({
    key: step.key ?? `Step:${step.sequenceNo}`,
    module: step.module,
    executorRoles: [...step.executorRoles],
    verifierRole: step.verifierRole === 'System_Admin' ? 'System_Admin' : 'Planner',
    isOptional: step.isOptional,
    options: { ...step.options },
    details: { ...step.details },
    title: step.title ?? null,
    instructions: step.instructions ?? null,
    nextUnlock: (step.nextUnlock as NextUnlock | undefined) ?? 'On_Submit',
    joinMode: (step.joinMode as JunctionMode | undefined) ?? 'AND',
    splitMode: (step.splitMode as JunctionMode | undefined) ?? 'AND',
    splitDeciderRole: step.splitDeciderRole ?? null,
    splitDefaultBranchKey: step.splitDefaultBranchKey ?? null,
  }));
  const gateways: GatewayDraft[] = workflow.gateways.map((gateway) => ({
    key: gateway.key,
    kind: gateway.kind,
    splitDeciderRole: gateway.splitDeciderRole,
    splitDefaultBranchKey: gateway.splitDefaultBranchKey,
  }));
  const edges: EdgeDraft[] = workflow.edges.map((edge) => ({
    key: `saved-${edge.id}`,
    from: edge.fromKey,
    to: edge.toKey,
    branchKey: edge.branchKey,
    condition: (edge.condition as ConditionExpr | null) ?? null,
    isDefault: edge.isDefault,
  }));
  // A legacy linear SPK read may have no workflow arrays; the steps still become a linear Plan.
  if (edges.length === 0 && steps.length > 1) {
    let linear = normalizePlan({ steps, gateways, edges: [] });
    for (let index = 0; index < steps.length - 1; index += 1) {
      const from = steps[index];
      const to = steps[index + 1];
      if (from && to) linear = connect(linear, from.key, to.key);
    }
    return linear;
  }
  if (edges.length === 0 && steps.length === 1) {
    return normalizePlan({ steps, gateways, edges: [] });
  }
  return normalizePlan({ steps, gateways, edges });
}

export function toPlanPayload(plan: ComposerPlan): {
  steps: SpkPlanStep[];
  gateways: GatewayInput[];
  edges: EdgeInput[];
} {
  return {
    steps: plan.steps.map(({ ...step }) => ({ ...step })),
    gateways: plan.gateways.map((gateway) => ({ ...gateway })),
    edges: plan.edges.map((edge) => ({
      from: edge.from,
      to: edge.to,
      branchKey: edge.branchKey,
      condition: edge.condition as unknown,
      isDefault: edge.isDefault,
    })),
  };
}

export function conditionLabel(
  expr: ConditionExpr | null,
  catalogue: readonly ConditionFieldOption[],
): string {
  if (expr === null) return 'Always true';
  const fieldLabel = (key: string) => catalogue.find((field) => field.key === key)?.label ?? key;
  if ('field' in expr) {
    const value = Array.isArray(expr.value) ? expr.value.join(', ') : String(expr.value);
    return `${fieldLabel(expr.field)} ${expr.op.replace('_', ' ')} ${value}`;
  }
  if ('not' in expr) return `not (${conditionLabel(expr.not, catalogue)})`;
  const parts = ('all' in expr ? expr.all : expr.any).map((child) =>
    conditionLabel(child, catalogue),
  );
  return `${'all' in expr ? 'all' : 'any'} (${parts.join('; ')})`;
}
