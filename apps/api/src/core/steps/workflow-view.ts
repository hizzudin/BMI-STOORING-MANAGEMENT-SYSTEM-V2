import type {
  JunctionKind,
  SpkDetailWorkflow,
  WorkflowDecision,
  WorkflowDecisionBranch,
  WorkflowEventView,
} from '@bmi/shared';
import { stepLabels } from '@bmi/shared';
import type { Actor } from '../iam/actions.js';
import { splitDecisionAllowed } from '../steps/split-policies.js';
import type { PersonRow, SpkStepRow, WorkflowDetailState } from '../../ports/spks.js';
import type {
  EngineDecisionRow,
  EngineEdgeRow,
  EngineGatewayRow,
  StoredWorkflowEventRow,
} from '../../ports/workflow.js';

// TASK-318 (DEC-198 review item 9): the read projection of the live graph, current decisions and
// frozen event rows. Core only; no engine import.

export interface WorkflowViewSource {
  steps: readonly WorkflowViewStep[];
  workflow: WorkflowDetailState;
  events: readonly StoredWorkflowEventRow[];
  people: ReadonlyMap<number, PersonRow>;
}

export type WorkflowViewStep = Pick<
  SpkStepRow,
  'id' | 'sequenceNo' | 'title' | 'name' | 'splitMode'
>;

function gatewayTitle(kind: JunctionKind): string {
  const mode = kind.startsWith('And_') ? 'AND' : kind.startsWith('Xor_') ? 'XOR' : 'OR';
  const direction = kind.endsWith('_Join') ? 'join' : 'split';
  return `${mode} ${direction}`;
}

function stepTitle(step: Pick<SpkStepRow, 'title' | 'name'>): string {
  return step.title?.trim() || step.name;
}

function stringValue(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

function actorOf(
  personId: number | null,
  people: ReadonlyMap<number, PersonRow>,
  fallbackRole: PersonRow['role'] = null,
): { name: string; role: PersonRow['role'] } | null {
  if (personId === null) return null;
  const person = people.get(personId);
  return person
    ? { name: person.name, role: person.role ?? fallbackRole }
    : { name: `User ${personId}`, role: fallbackRole };
}

function decisionView(
  decision: EngineDecisionRow,
  steps: readonly WorkflowViewStep[],
  gateways: readonly EngineGatewayRow[],
  edges: readonly EngineEdgeRow[],
  people: ReadonlyMap<number, PersonRow>,
  actor: Actor,
): WorkflowDecision | null {
  const outgoing = edges.filter(
    (edge) => edge.fromKind === decision.ownerKind && edge.fromId === decision.ownerId,
  );
  let nodeTitle: string;
  let mode: 'AND' | 'XOR' | 'OR';
  if (decision.ownerKind === 'Step') {
    const step = steps.find((candidate) => candidate.id === decision.ownerId);
    if (!step) return null;
    nodeTitle = stepTitle(step);
    mode = step.splitMode;
  } else {
    const gateway = gateways.find((candidate) => candidate.id === decision.ownerId);
    if (!gateway) return null;
    nodeTitle = gatewayTitle(gateway.kind);
    mode = gateway.kind.startsWith('Xor_') ? 'XOR' : gateway.kind.startsWith('Or_') ? 'OR' : 'AND';
  }
  const branches: WorkflowDecisionBranch[] = outgoing.map((edge) => {
    const target =
      edge.toKind === 'Step'
        ? steps.find((step) => step.id === edge.toId)
        : gateways.find((gateway) => gateway.id === edge.toId);
    const toTitle = target
      ? edge.toKind === 'Step'
        ? stepTitle(target as SpkStepRow)
        : gatewayTitle((target as EngineGatewayRow).kind)
      : `${edge.toKind}:${edge.toId}`;
    return {
      branchKey: edge.branchKey ?? '',
      toKey: `${edge.toKind}:${edge.toId}`,
      toTitle,
      conditionResult: edge.conditionResult,
      active: edge.active,
      isDefault: edge.isDefault,
    };
  });
  const held = decision.decisionSource === null && decision.supersededAt === null;
  return {
    id: decision.id,
    ownerKind: decision.ownerKind,
    ownerId: decision.ownerId,
    nodeTitle,
    mode,
    direction: 'Split',
    status: held ? 'Held' : 'Decided',
    deciderRole: decision.deciderRole,
    defaultBranchKey: decision.defaultBranchKey,
    decidedBy: actorOf(decision.decidedBy, people, decision.deciderRole),
    decidedAt: decision.decidedAt?.toISOString() ?? null,
    source: decision.decisionSource,
    activeBranchKeys: decision.activeBranchKeys ?? [],
    conditionSnapshot: decision.conditionSnapshot,
    branches,
    allowedActions:
      held && splitDecisionAllowed(actor, { deciderRole: decision.deciderRole }) ? ['decide'] : [],
  };
}

function eventView(
  event: StoredWorkflowEventRow,
  steps: readonly WorkflowViewStep[],
  gateways: readonly EngineGatewayRow[],
  people: ReadonlyMap<number, PersonRow>,
  labels: ReadonlyMap<number, string>,
): WorkflowEventView {
  const detail = event.detail;
  const step = event.nodeKind === 'Step' ? steps.find((one) => one.id === event.nodeId) : undefined;
  const gateway =
    event.nodeKind === 'Gateway' ? gateways.find((one) => one.id === event.nodeId) : undefined;
  const fallback = step
    ? stepTitle(step)
    : gateway
      ? gatewayTitle(gateway.kind)
      : `#${event.nodeId}`;
  const frozenTitle = stringValue(detail.displayName) ?? stringValue(detail.nodeTitle);
  return {
    id: event.id,
    event: event.event,
    nodeKind: event.nodeKind,
    nodeId: event.nodeId,
    nodeTitle: frozenTitle ?? fallback,
    label:
      event.nodeKind === 'Step'
        ? (stringValue(detail.label) ?? labels.get(event.nodeId) ?? null)
        : null,
    edgeId: event.edgeId,
    decisionId: event.decisionId,
    actor: actorOf(event.actorId, people),
    at: event.at.toISOString(),
    outcome: event.outcome ?? stringValue(detail.outcome),
    source: stringValue(detail.source),
    activeBranchKeys: stringArray(detail.activeBranchKeys),
    notTakenBranchKeys: stringArray(detail.notTakenBranchKeys),
    detail,
  };
}

export function workflowView(source: WorkflowViewSource, actor: Actor): SpkDetailWorkflow {
  const { steps, workflow, people } = source;
  const labels = stepLabels({
    steps: steps.map((step) => ({ id: step.id, sequenceNo: step.sequenceNo })),
    edges: workflow.edges.map((edge) => ({
      fromKey: `${edge.fromKind}:${edge.fromId}`,
      toKey: `${edge.toKind}:${edge.toId}`,
    })),
  });
  return {
    gateways: workflow.gateways.map((gateway) => ({
      id: gateway.id,
      key: `Gateway:${gateway.id}`,
      kind: gateway.kind,
      status: gateway.status,
      splitDeciderRole: gateway.splitDeciderRole,
      splitDefaultBranchKey: gateway.splitDefaultBranchKey,
    })),
    edges: workflow.edges.map((edge) => ({
      id: edge.id,
      fromKey: `${edge.fromKind}:${edge.fromId}`,
      toKey: `${edge.toKind}:${edge.toId}`,
      branchKey: edge.branchKey,
      condition: edge.condition,
      isDefault: edge.isDefault,
      active: edge.active,
      conditionResult: edge.conditionResult,
    })),
    decisions: workflow.decisions
      .filter((decision) => decision.supersededAt === null)
      .flatMap((decision) => {
        const view = decisionView(
          decision,
          steps,
          workflow.gateways,
          workflow.edges,
          people,
          actor,
        );
        return view ? [view] : [];
      }),
    events: [...source.events]
      .sort((a, b) => a.at.getTime() - b.at.getTime() || a.id - b.id)
      .map((event) => eventView(event, steps, workflow.gateways, people, labels)),
  };
}
