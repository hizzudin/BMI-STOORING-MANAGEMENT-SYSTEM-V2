import type {
  AsgStatus,
  ConditionExpr,
  GatewayStatus,
  JunctionDecisionSource,
  JunctionKind,
  JunctionMode,
  NextUnlock,
  PermissionCode,
  Role,
  SpkStatus,
  WorkflowNodeKind,
} from '@bmi/shared';
import type { Actor } from '../core/iam/actions.js';
import type { EngineSpkRow, EngineStepRow } from './engine.js';

// TASK-318 (DEC-183, DEC-198): the workflow graph's persistence seam and the tx-scoped runtime
// the approval/completion core may call. Only WorkflowEngine writes runtime graph state.

export interface EngineGatewayRow {
  id: number;
  kind: JunctionKind;
  status: GatewayStatus;
  splitDeciderRole: Role | null;
  splitDefaultBranchKey: string | null;
}

export interface EngineEdgeRow {
  id: number;
  fromKind: WorkflowNodeKind;
  fromId: number;
  toKind: WorkflowNodeKind;
  toId: number;
  branchKey: string | null;
  condition: ConditionExpr | null;
  isDefault: boolean;
  active: boolean | null;
  conditionResult: boolean | null;
}

export interface EngineDecisionRow {
  id: number;
  ownerKind: WorkflowNodeKind;
  ownerId: number;
  deciderRole: Role;
  defaultBranchKey: string | null;
  decidedBy: number | null;
  decidedAt: Date | null;
  decisionSource: JunctionDecisionSource | null;
  conditionSnapshot: unknown;
  activeBranchKeys: string[] | null;
  supersededAt: Date | null;
}

export interface WorkflowGraphRows {
  gateways: EngineGatewayRow[];
  edges: EngineEdgeRow[];
  decisions: EngineDecisionRow[];
}

export interface WorkflowState extends WorkflowGraphRows {
  steps: EngineStepRow[];
}

export interface WorkflowResult {
  spk: EngineSpkRow;
  state: WorkflowState;
  openedStepIds: number[];
}

export interface NewJunctionDecision {
  spkId: number;
  ownerKind: WorkflowNodeKind;
  ownerId: number;
  deciderRole: Role;
  defaultBranchKey: string | null;
  decidedBy: number | null;
  decidedAt: Date | null;
  decisionSource: JunctionDecisionSource | null;
  conditionSnapshot: unknown;
  activeBranchKeys: string[] | null;
}

export interface NewWorkflowEvent {
  spkId: number;
  event: string;
  nodeKind: WorkflowNodeKind;
  nodeId: number;
  edgeId?: number;
  decisionId?: number;
  outcome?: string;
  detail: Record<string, unknown>;
  actorId: number | null;
  at: Date;
}

export interface StoredWorkflowEventRow {
  id: number;
  spkId: number;
  event: string;
  nodeKind: WorkflowNodeKind;
  nodeId: number;
  edgeId: number | null;
  decisionId: number | null;
  outcome: string | null;
  detail: Record<string, unknown>;
  actorId: number | null;
  at: Date;
}

export interface WorkflowDataGateway {
  /** Locks gateways, then edges, then live decisions; the caller already holds the SPK row. */
  lockGraph(spkId: number): Promise<WorkflowGraphRows>;
  readGraph(spkId: number): Promise<WorkflowGraphRows>;
  /** TASK-318 command read: includes a superseded row so it can be refused 409, not 404. */
  findDecision(spkId: number, decisionId: number): Promise<EngineDecisionRow | null>;
  setGatewayStatus(id: number, status: GatewayStatus): Promise<void>;
  updateEdge(
    id: number,
    values: { active?: boolean | null; conditionResult?: boolean | null },
  ): Promise<void>;
  insertDecision(row: NewJunctionDecision): Promise<number>;
  closeDecision(
    id: number,
    row: {
      decidedBy: number | null;
      decidedAt: Date;
      decisionSource: 'Auto' | 'Manual' | 'Default';
      activeBranchKeys: readonly string[];
    },
  ): Promise<void>;
  supersedeDecision(id: number, at: Date): Promise<void>;
  appendEvent(row: NewWorkflowEvent): Promise<number>;
  /** Active users of the decider role holding the capability, plus every active System Admin. */
  decisionRecipients(role: Role, capability: PermissionCode): Promise<number[]>;
}

/** The methods core may call on its tx-scoped runtime. All writes stay inside WorkflowEngine. */
export interface WorkflowRuntime {
  readState(spkId: number): Promise<WorkflowState>;
  lockState(spkId: number): Promise<WorkflowState>;
  openStartSteps(spkId: number, at: Date): Promise<WorkflowResult>;
  advance(spkId: number, at: Date, actor: Actor | null): Promise<WorkflowResult>;
  supersedeForRevision(
    spkId: number,
    changedOwners: readonly { kind: WorkflowNodeKind; id: number }[],
    at: Date,
    actor: Actor | null,
  ): Promise<WorkflowResult>;
}

export type { AsgStatus, JunctionMode, NextUnlock, SpkStatus };
