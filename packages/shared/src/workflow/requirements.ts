import type {
  AsgStatus,
  GatewayStatus,
  JunctionDecisionSource,
  JunctionKind,
  JunctionMode,
  NextUnlock,
  WorkflowNodeKind,
} from '../enums/index.js';

// TASK-318 (DEC-183, DEC-198): the shared T11/T13 obligation rule. Only a live, evaluated
// step-node split is an obligation; a held live row blocks, an unevaluated split does not.

export interface WorkflowRuntimeStep {
  id: number;
  sequenceNo?: number;
  status: AsgStatus;
  nextUnlock: NextUnlock;
  joinMode: JunctionMode;
  splitMode: JunctionMode;
}
export interface WorkflowRuntimeGateway {
  id: number;
  kind: JunctionKind;
  status: GatewayStatus;
}
export interface WorkflowRuntimeEdge {
  id: number;
  fromKind: WorkflowNodeKind;
  fromId: number;
  toKind: WorkflowNodeKind;
  toId: number;
  active: boolean | null;
}
export interface WorkflowRuntimeDecision {
  id: number;
  ownerKind: WorkflowNodeKind;
  ownerId: number;
  decisionSource: JunctionDecisionSource | null;
  supersededAt: Date | string | null;
}
export interface WorkflowRuntimeState {
  steps: readonly WorkflowRuntimeStep[];
  gateways: readonly WorkflowRuntimeGateway[];
  edges: readonly WorkflowRuntimeEdge[];
  decisions: readonly WorkflowRuntimeDecision[];
}
export interface WorkflowBlocker {
  code: 'STEP_NOT_SUBMITTED' | 'STEP_NOT_VERIFIED' | 'GATEWAY_NOT_DONE' | 'SPLIT_UNDECIDED';
  kind: 'Step' | 'Gateway' | 'Split';
  id: number;
  stepId?: number;
}

const keyOf = (kind: WorkflowNodeKind, id: number) => `${kind}:${id}`;
const modeOfKind = (kind: JunctionKind): JunctionMode =>
  kind.startsWith('And_') ? 'AND' : kind.startsWith('Xor_') ? 'XOR' : 'OR';
const directionOfKind = (kind: JunctionKind): 'Join' | 'Split' =>
  kind.endsWith('_Join') ? 'Join' : 'Split';

/**
 * The one required-set rule (DEC-205): a start step is required; any other node is required when
 * at least one incoming edge comes from a required node and is not dead. An edge is dead when
 * `active === false` or its source is not required; `active === null` from a required source is
 * still undecided and its target stays required. Computed in topological order (Kahn).
 */
export function requiredNodeKeys(
  state: Pick<WorkflowRuntimeState, 'steps' | 'gateways' | 'edges'>,
): Set<string> {
  const nodeKind = new Map<string, WorkflowNodeKind>();
  const nodeOrder: string[] = [];
  for (const step of state.steps) {
    nodeKind.set(keyOf('Step', step.id), 'Step');
    nodeOrder.push(keyOf('Step', step.id));
  }
  for (const gateway of state.gateways) {
    nodeKind.set(keyOf('Gateway', gateway.id), 'Gateway');
    nodeOrder.push(keyOf('Gateway', gateway.id));
  }
  const incoming = new Map<string, WorkflowRuntimeEdge[]>();
  const outgoing = new Map<string, WorkflowRuntimeEdge[]>();
  for (const key of nodeKind.keys()) {
    incoming.set(key, []);
    outgoing.set(key, []);
  }
  for (const edge of state.edges) {
    const from = keyOf(edge.fromKind, edge.fromId);
    const to = keyOf(edge.toKind, edge.toId);
    if (!nodeKind.has(from) || !nodeKind.has(to)) continue;
    outgoing.get(from)?.push(edge);
    incoming.get(to)?.push(edge);
  }
  const indegree = new Map<string, number>();
  for (const key of nodeKind.keys()) indegree.set(key, incoming.get(key)?.length ?? 0);
  const queue = nodeOrder.filter((key) => indegree.get(key) === 0);
  const ordered: string[] = [];
  for (const key of queue) {
    ordered.push(key);
    for (const edge of outgoing.get(key) ?? []) {
      const to = keyOf(edge.toKind, edge.toId);
      const left = (indegree.get(to) ?? 0) - 1;
      indegree.set(to, left);
      if (left === 0) queue.push(to);
    }
  }
  const required = new Set<string>();
  for (const key of ordered) {
    const ins = incoming.get(key) ?? [];
    if (nodeKind.get(key) === 'Step' && ins.length === 0) {
      required.add(key);
    } else if (
      ins.some((edge) => required.has(keyOf(edge.fromKind, edge.fromId)) && edge.active !== false)
    ) {
      required.add(key);
    }
  }
  return required;
}

/**
 * Returns the obligations still unmet. The required set comes from `requiredNodeKeys` and
 * excludes every node reachable only through an inactive branch. T11 accepts
 * Submitted/Verified/Skipped steps; T13 accepts Verified/Skipped. Both require every required
 * gateway Done.
 */
export function workflowBlockers(
  state: WorkflowRuntimeState,
  phase: 'T11' | 'T13',
): WorkflowBlocker[] {
  const outgoing = new Map<string, WorkflowRuntimeEdge[]>();
  for (const step of state.steps) outgoing.set(keyOf('Step', step.id), []);
  for (const gateway of state.gateways) outgoing.set(keyOf('Gateway', gateway.id), []);
  for (const edge of state.edges) {
    const from = keyOf(edge.fromKind, edge.fromId);
    const to = keyOf(edge.toKind, edge.toId);
    if (!outgoing.has(from) || !outgoing.has(to)) continue;
    outgoing.get(from)?.push(edge);
  }
  const required = requiredNodeKeys(state);
  const blockers: WorkflowBlocker[] = [];
  const requiredSteps = state.steps
    .filter((step) => required.has(keyOf('Step', step.id)))
    .sort((a, b) => (a.sequenceNo ?? a.id) - (b.sequenceNo ?? b.id) || a.id - b.id);
  for (const step of requiredSteps) {
    const allowed: readonly AsgStatus[] =
      phase === 'T11' ? ['Submitted', 'Verified', 'Skipped'] : ['Verified', 'Skipped'];
    if (!allowed.includes(step.status)) {
      blockers.push({
        code: phase === 'T11' ? 'STEP_NOT_SUBMITTED' : 'STEP_NOT_VERIFIED',
        kind: 'Step',
        id: step.id,
      });
    }
    const outgoingCount = outgoing.get(keyOf('Step', step.id))?.length ?? 0;
    if (outgoingCount >= 2 && step.splitMode !== 'AND') {
      const live = state.decisions.find(
        (decision) =>
          decision.ownerKind === 'Step' &&
          decision.ownerId === step.id &&
          decision.supersededAt === null,
      );
      if (live && live.decisionSource === null) {
        blockers.push({ code: 'SPLIT_UNDECIDED', kind: 'Split', id: live.id, stepId: step.id });
      }
      // No live row means the split has not been evaluated yet (for example After_Verified);
      // it is not an obligation until its gate is met.
    }
  }
  const requiredGateways = state.gateways
    .filter((gateway) => required.has(keyOf('Gateway', gateway.id)))
    .sort((a, b) => a.id - b.id);
  for (const gateway of requiredGateways) {
    if (gateway.status !== 'Done') {
      blockers.push({ code: 'GATEWAY_NOT_DONE', kind: 'Gateway', id: gateway.id });
    }
  }
  return blockers;
}

export { directionOfKind, modeOfKind };
