import {
  JUNCTION_KINDS,
  JUNCTION_MODES,
  NEXT_UNLOCK_OPTIONS,
  ROLES,
  type JunctionKind,
  type JunctionMode,
  type NextUnlock,
} from '../enums/index.js';
import {
  ConditionExprSchema,
  conditionShapeViolations,
  type ConditionExpr,
  type Violation,
} from './conditions.js';

// TASK-318 (DEC-183, DEC-198): pure plan validation, guaranteed-active analysis and readiness.

export type ViolationCode =
  | 'UNKNOWN_NODE'
  | 'KIND_MISMATCH'
  | 'DUPLICATE_NODE'
  | 'SELF_EDGE'
  | 'DUPLICATE_EDGE'
  | 'CYCLE'
  | 'GATEWAY_ARITY'
  | 'INVALID_MODE'
  | 'INVALID_NEXT_UNLOCK'
  | 'BRANCH_KEY_MISSING'
  | 'DUPLICATE_BRANCH_KEY'
  | 'BRANCH_KEY_NOT_ALLOWED'
  | 'CONDITION_NOT_ALLOWED'
  | 'DEFAULT_NOT_ALLOWED'
  | 'MULTIPLE_DEFAULTS'
  | 'DEFAULT_BRANCH_MISMATCH'
  | 'INVALID_SPLIT_CONFIG'
  | 'CONDITION_INVALID'
  | 'AND_JOIN_CONDITIONAL_INPUT'
  | 'NO_START'
  | 'EMPTY_GRAPH';

export interface GraphNode {
  key: string;
  kind: 'Step' | 'Gateway';
  gatewayKind?: JunctionKind;
  joinMode?: JunctionMode;
  splitMode?: JunctionMode;
  nextUnlock?: NextUnlock;
  splitDeciderRole?: string | null;
  splitDefaultBranchKey?: string | null;
}

export interface DagEdge {
  key?: string;
  fromKey: string;
  toKey: string;
  branchKey: string | null;
  condition: ConditionExpr | null;
  isDefault: boolean;
  active?: boolean | null;
  conditionResult?: boolean | null;
}

export interface ValidationResult {
  ok: boolean;
  violations: Violation[];
}

const modeOfKind = (kind: JunctionKind): JunctionMode =>
  kind.startsWith('And_') ? 'AND' : kind.startsWith('Xor_') ? 'XOR' : 'OR';
const directionOfKind = (kind: JunctionKind): 'Join' | 'Split' =>
  kind.endsWith('_Join') ? 'Join' : 'Split';

function incomingMap(nodes: readonly GraphNode[], edges: readonly DagEdge[]) {
  const keys = new Set(nodes.map((node) => node.key));
  const incoming = new Map<string, DagEdge[]>();
  const outgoing = new Map<string, DagEdge[]>();
  for (const node of nodes) {
    incoming.set(node.key, []);
    outgoing.set(node.key, []);
  }
  for (const edge of edges) {
    if (!keys.has(edge.fromKey) || !keys.has(edge.toKey)) continue;
    outgoing.get(edge.fromKey)?.push(edge);
    incoming.get(edge.toKey)?.push(edge);
  }
  return { incoming, outgoing, keys };
}

function topo(nodes: readonly GraphNode[], edges: readonly DagEdge[]): string[] | null {
  const { incoming, outgoing, keys } = incomingMap(nodes, edges);
  const indegree = new Map<string, number>();
  for (const key of keys) indegree.set(key, incoming.get(key)?.length ?? 0);
  const queue = nodes.filter((node) => indegree.get(node.key) === 0).map((node) => node.key);
  const ordered: string[] = [];
  for (const key of queue) {
    ordered.push(key);
    for (const edge of outgoing.get(key) ?? []) {
      const left = (indegree.get(edge.toKey) ?? 0) - 1;
      indegree.set(edge.toKey, left);
      if (left === 0) queue.push(edge.toKey);
    }
  }
  return ordered.length === keys.size ? ordered : null;
}

export function readinessLevels(graph: {
  nodes: readonly GraphNode[];
  edges: readonly DagEdge[];
}): Map<string, number> {
  const { incoming, outgoing } = incomingMap(graph.nodes, graph.edges);
  const indegree = new Map<string, number>();
  for (const node of graph.nodes) indegree.set(node.key, incoming.get(node.key)?.length ?? 0);
  const level = new Map<string, number>();
  const queue = graph.nodes.filter((node) => (incoming.get(node.key)?.length ?? 0) === 0);
  for (const node of queue) level.set(node.key, 0);
  let visited = 0;
  for (const node of queue) {
    visited += 1;
    for (const edge of outgoing.get(node.key) ?? []) {
      const proposed = (level.get(node.key) ?? 0) + 1;
      level.set(edge.toKey, Math.max(level.get(edge.toKey) ?? 0, proposed));
      const left = (indegree.get(edge.toKey) ?? 0) - 1;
      indegree.set(edge.toKey, left);
      if (left === 0) {
        const next = graph.nodes.find((candidate) => candidate.key === edge.toKey);
        if (next) queue.push(next);
      }
    }
  }
  if (visited !== graph.nodes.length) {
    throw new Error('readinessLevels needs an acyclic graph.');
  }
  return level;
}

function edgeName(edge: DagEdge): string {
  return edge.key ?? `${edge.fromKey}->${edge.toKey}`;
}

/**
 * Validates the saved plan. Returns every violation it can prove. It does not read a clock,
 * role table, database or module code; the caller runs `validateCondition` with its registry.
 */
export function validateDag(
  nodes: readonly GraphNode[],
  edges: readonly DagEdge[],
): ValidationResult {
  const violations: Violation[] = [];
  const add = (
    code: ViolationCode,
    message: string,
    refs: { node?: string; edge?: string } = {},
  ) => {
    violations.push({
      code,
      message,
      ...(refs.node ? { nodeKeys: [refs.node] } : {}),
      ...(refs.edge ? { edgeKeys: [refs.edge] } : {}),
    });
  };
  if (nodes.length === 0) add('EMPTY_GRAPH', 'Add at least one step to the plan.');
  const nodeMap = new Map<string, GraphNode>();
  for (const node of nodes) {
    if (nodeMap.has(node.key))
      add('DUPLICATE_NODE', `The node key ${node.key} is used twice.`, { node: node.key });
    else nodeMap.set(node.key, node);
  }
  const seenEdges = new Set<string>();
  for (const edge of edges) {
    const from = nodeMap.get(edge.fromKey);
    const to = nodeMap.get(edge.toKey);
    if (!from || !to) {
      add('UNKNOWN_NODE', 'An edge names a node that is not in this plan.', {
        edge: edgeName(edge),
      });
      continue;
    }
    if (
      (edge.fromKey.startsWith('Step:') && from.kind !== 'Step') ||
      (edge.fromKey.startsWith('Gateway:') && from.kind !== 'Gateway') ||
      (edge.toKey.startsWith('Step:') && to.kind !== 'Step') ||
      (edge.toKey.startsWith('Gateway:') && to.kind !== 'Gateway')
    ) {
      add('KIND_MISMATCH', 'An edge endpoint has a different node kind.', { edge: edgeName(edge) });
    }
    if (edge.fromKey === edge.toKey) {
      add('SELF_EDGE', 'A step or gateway cannot depend on itself.', { edge: edgeName(edge) });
    }
    const pair = `${edge.fromKey}\u0000${edge.toKey}`;
    if (seenEdges.has(pair)) {
      add('DUPLICATE_EDGE', 'The same dependency is listed twice.', { edge: edgeName(edge) });
    }
    seenEdges.add(pair);
  }
  const { incoming, outgoing } = incomingMap(nodes, edges);
  for (const node of nodes) {
    const inEdges = incoming.get(node.key) ?? [];
    const outEdges = outgoing.get(node.key) ?? [];
    const isGateway = node.kind === 'Gateway';
    if (isGateway) {
      if (!node.gatewayKind || !JUNCTION_KINDS.includes(node.gatewayKind)) {
        add('INVALID_MODE', 'A gateway needs a valid gateway kind.', { node: node.key });
      }
      if (node.joinMode !== undefined || node.splitMode !== undefined) {
        add('INVALID_MODE', 'A gateway carries no step join/split mode.', { node: node.key });
      }
      if (node.nextUnlock !== undefined) {
        add('INVALID_NEXT_UNLOCK', 'A gateway carries no Next step opens setting.', {
          node: node.key,
        });
      }
      if (node.splitDeciderRole !== undefined && node.splitDeciderRole !== null) {
        if (
          !node.gatewayKind ||
          (!node.gatewayKind.startsWith('Xor_') && !node.gatewayKind.startsWith('Or_'))
        ) {
          add('INVALID_SPLIT_CONFIG', 'Only an XOR or OR split has a decider.', { node: node.key });
        }
      }
      if (node.splitDefaultBranchKey !== undefined && node.splitDefaultBranchKey !== null) {
        if (
          !node.gatewayKind ||
          (!node.gatewayKind.startsWith('Xor_') && !node.gatewayKind.startsWith('Or_'))
        ) {
          add('INVALID_SPLIT_CONFIG', 'Only an XOR or OR split has a default branch.', {
            node: node.key,
          });
        }
      }
      if (node.gatewayKind && JUNCTION_KINDS.includes(node.gatewayKind)) {
        const direction = directionOfKind(node.gatewayKind);
        const good =
          direction === 'Split'
            ? inEdges.length === 1 && outEdges.length >= 2
            : outEdges.length === 1 && inEdges.length >= 2;
        if (!good) {
          add(
            'GATEWAY_ARITY',
            'A split gateway has one input and two or more outputs; a join gateway has two or more inputs and one output.',
            { node: node.key },
          );
        }
      }
    } else {
      if (node.joinMode !== undefined && !JUNCTION_MODES.includes(node.joinMode)) {
        add('INVALID_MODE', 'Join mode must be AND, XOR or OR.', { node: node.key });
      }
      if (node.splitMode !== undefined && !JUNCTION_MODES.includes(node.splitMode)) {
        add('INVALID_MODE', 'Split mode must be AND, XOR or OR.', { node: node.key });
      }
      if (inEdges.length < 2 && node.joinMode !== undefined && node.joinMode !== 'AND') {
        add('INVALID_MODE', 'A join mode applies only with two or more incoming edges.', {
          node: node.key,
        });
      }
      if (outEdges.length < 2 && node.splitMode !== undefined && node.splitMode !== 'AND') {
        add('INVALID_MODE', 'A split mode applies only with two or more outgoing edges.', {
          node: node.key,
        });
      }
      if (node.nextUnlock !== undefined && !NEXT_UNLOCK_OPTIONS.includes(node.nextUnlock)) {
        add('INVALID_NEXT_UNLOCK', 'Next step opens must be On_Submit or After_Verified.', {
          node: node.key,
        });
      }
    }
    const splitMode = isGateway
      ? node.gatewayKind && directionOfKind(node.gatewayKind) === 'Split'
        ? modeOfKind(node.gatewayKind)
        : null
      : outEdges.length >= 2
        ? (node.splitMode ?? 'AND')
        : null;
    if (
      !isGateway &&
      outEdges.length < 2 &&
      (node.splitDeciderRole || node.splitDefaultBranchKey)
    ) {
      add('INVALID_SPLIT_CONFIG', 'Only an XOR or OR split has a decider or default branch.', {
        node: node.key,
      });
    }
    if (splitMode && splitMode !== 'AND') {
      if (node.splitDeciderRole && !(ROLES as readonly string[]).includes(node.splitDeciderRole)) {
        add('INVALID_SPLIT_CONFIG', 'The split decider role is not a known role.', {
          node: node.key,
        });
      }
      if (!node.splitDeciderRole && !isGateway) {
        // Missing role is server-normalised to Planner; it is not a violation here.
      }
    }
    if (splitMode === null) {
      for (const edge of outEdges) {
        if (edge.branchKey !== null) {
          add('BRANCH_KEY_NOT_ALLOWED', 'A single-successor edge has no branch key.', {
            edge: edgeName(edge),
          });
        }
        if (edge.condition !== null) {
          add('CONDITION_NOT_ALLOWED', 'A condition belongs only to an XOR or OR split branch.', {
            edge: edgeName(edge),
          });
        }
        if (edge.isDefault) {
          add('DEFAULT_NOT_ALLOWED', 'A default flag belongs only to an XOR or OR split branch.', {
            edge: edgeName(edge),
          });
        }
      }
    } else {
      if (!JUNCTION_MODES.includes(splitMode)) {
        add('INVALID_MODE', 'Split mode must be AND, XOR or OR.', { node: node.key });
      }
      if (splitMode === 'AND' && (node.splitDeciderRole || node.splitDefaultBranchKey)) {
        add('INVALID_SPLIT_CONFIG', 'An AND split has no decider or default branch.', {
          node: node.key,
        });
      }
      const branchKeys = new Set<string>();
      let defaults = 0;
      let defaultKey: string | null = null;
      for (const edge of outEdges) {
        if (edge.branchKey === null) {
          add('BRANCH_KEY_MISSING', 'Every branch of a split needs a branch key.', {
            edge: edgeName(edge),
          });
        } else if (branchKeys.has(edge.branchKey)) {
          add('DUPLICATE_BRANCH_KEY', 'Two branches of a split share a branch key.', {
            edge: edgeName(edge),
          });
        } else {
          branchKeys.add(edge.branchKey);
        }
        if (splitMode === 'AND') {
          if (edge.condition !== null) {
            add('CONDITION_NOT_ALLOWED', 'An AND split branch has no condition.', {
              edge: edgeName(edge),
            });
          }
          if (edge.isDefault) {
            add('DEFAULT_NOT_ALLOWED', 'An AND split branch is not marked default.', {
              edge: edgeName(edge),
            });
          }
        } else if (edge.isDefault) {
          defaults += 1;
          defaultKey = edge.branchKey;
        }
        if (edge.condition !== null) {
          const shape = conditionShapeViolations(edge.condition);
          if (!ConditionExprSchema.safeParse(edge.condition).success || shape.length > 0) {
            add('CONDITION_INVALID', shape[0]?.message ?? 'The condition is not valid.', {
              edge: edgeName(edge),
            });
          }
        }
      }
      if (defaults > 1)
        add('MULTIPLE_DEFAULTS', 'At most one branch of a split is the default.', {
          node: node.key,
        });
      if (
        splitMode !== 'AND' &&
        node.splitDefaultBranchKey !== undefined &&
        node.splitDefaultBranchKey !== null &&
        node.splitDefaultBranchKey !== defaultKey
      ) {
        add('DEFAULT_BRANCH_MISMATCH', 'The node default branch does not match its default edge.', {
          node: node.key,
        });
      }
    }
  }
  if (nodes.length > 0) {
    const ordered = topo(
      nodes,
      edges.filter((edge) => nodeMap.has(edge.fromKey) && nodeMap.has(edge.toKey)),
    );
    if (ordered === null) add('CYCLE', 'The workflow must not contain a loop.');
    if (
      !nodes.some((node) => node.kind === 'Step' && (incoming.get(node.key)?.length ?? 0) === 0)
    ) {
      add('NO_START', 'The plan needs at least one start step with no incoming edge.');
    }
    if (ordered) {
      const guaranteed = new Set<string>();
      const guaranteedEdge = new Set<DagEdge>();
      for (const key of ordered) {
        const node = nodeMap.get(key);
        if (!node) continue;
        const inEdges = incoming.get(key) ?? [];
        if (node.kind === 'Step' && inEdges.length === 0) {
          guaranteed.add(key);
        } else if (inEdges.length > 0) {
          const joinMode =
            node.kind === 'Gateway'
              ? node.gatewayKind && directionOfKind(node.gatewayKind) === 'Join'
                ? modeOfKind(node.gatewayKind)
                : inEdges.length >= 2
                  ? 'AND'
                  : 'AND'
              : inEdges.length >= 2
                ? (node.joinMode ?? 'AND')
                : 'AND';
          const edgeActive = (edge: DagEdge) => guaranteedEdge.has(edge);
          const active = joinMode === 'AND' ? inEdges.every(edgeActive) : inEdges.some(edgeActive);
          if (active) guaranteed.add(key);
        }
        const outEdges = outgoing.get(key) ?? [];
        const splitMode =
          node.kind === 'Gateway'
            ? node.gatewayKind && directionOfKind(node.gatewayKind) === 'Split'
              ? modeOfKind(node.gatewayKind)
              : null
            : outEdges.length >= 2
              ? (node.splitMode ?? 'AND')
              : null;
        if (!guaranteed.has(key)) continue;
        for (const edge of outEdges) {
          const always =
            outEdges.length === 1 ||
            splitMode === 'AND' ||
            (splitMode === 'OR' && edge.condition === null);
          if (always) guaranteedEdge.add(edge);
        }
      }
      for (const node of nodes) {
        const inEdges = incoming.get(node.key) ?? [];
        const effectiveJoin =
          node.kind === 'Gateway'
            ? node.gatewayKind && directionOfKind(node.gatewayKind) === 'Join'
              ? modeOfKind(node.gatewayKind)
              : 'AND'
            : inEdges.length >= 2
              ? (node.joinMode ?? 'AND')
              : 'AND';
        if (inEdges.length >= 2 && effectiveJoin === 'AND') {
          for (const edge of inEdges) {
            if (!guaranteedEdge.has(edge)) {
              add(
                'AND_JOIN_CONDITIONAL_INPUT',
                'An AND join cannot take a branch that may be inactive; use OR or XOR or remove the condition.',
                { node: node.key, edge: edgeName(edge) },
              );
            }
          }
        }
      }
    }
  }
  return { ok: violations.length === 0, violations };
}
