import type {
  ConditionExpr,
  GatewayStatus,
  JunctionDecisionSource,
  JunctionKind,
  PermissionCode,
  Role,
  WorkflowNodeKind,
} from '@bmi/shared';
import { and, asc, eq, isNull, or } from 'drizzle-orm';
import type {
  EngineDecisionRow,
  EngineEdgeRow,
  EngineGatewayRow,
  NewJunctionDecision,
  NewWorkflowEvent,
  WorkflowDataGateway,
  WorkflowGraphRows,
} from '../../ports/workflow.js';
import {
  rolePermissions,
  spkGateways,
  spkJunctionDecisions,
  spkWorkflowEdges,
  spkWorkflowEvents,
  userRoles,
  users,
} from './schema/index.js';
import type { DbTransaction } from './unit-of-work.js';

// TASK-318: the workflow graph rows, locked in the §5.43 order and read/written only through
// EngineGateways inside the caller's transaction.

export class DrizzleWorkflowGateway implements WorkflowDataGateway {
  constructor(private readonly db: DbTransaction) {}

  async lockGraph(spkId: number): Promise<WorkflowGraphRows> {
    const gateways = await this.db
      .select()
      .from(spkGateways)
      .where(eq(spkGateways.spkId, spkId))
      .orderBy(asc(spkGateways.id))
      .for('update');
    const edges = await this.db
      .select()
      .from(spkWorkflowEdges)
      .where(eq(spkWorkflowEdges.spkId, spkId))
      .orderBy(asc(spkWorkflowEdges.id))
      .for('update');
    const decisions = await this.db
      .select()
      .from(spkJunctionDecisions)
      .where(and(eq(spkJunctionDecisions.spkId, spkId), isNull(spkJunctionDecisions.supersededAt)))
      .orderBy(asc(spkJunctionDecisions.id))
      .for('update');
    return {
      gateways: gateways.map((row): EngineGatewayRow => ({
        id: row.id,
        kind: row.kind as JunctionKind,
        status: row.status as GatewayStatus,
        splitDeciderRole: row.splitDeciderRole as Role | null,
        splitDefaultBranchKey: row.splitDefaultBranchKey,
      })),
      edges: edges.map((row): EngineEdgeRow => ({
        id: row.id,
        fromKind: row.fromKind as WorkflowNodeKind,
        fromId: row.fromId,
        toKind: row.toKind as WorkflowNodeKind,
        toId: row.toId,
        branchKey: row.branchKey,
        condition: row.condition as ConditionExpr | null,
        isDefault: row.isDefault,
        active: row.active,
        conditionResult: row.conditionResult,
      })),
      decisions: decisions.map((row) => this.decisionRow(row)),
    };
  }

  async readGraph(spkId: number): Promise<WorkflowGraphRows> {
    const gateways = await this.db
      .select()
      .from(spkGateways)
      .where(eq(spkGateways.spkId, spkId))
      .orderBy(asc(spkGateways.id));
    const edges = await this.db
      .select()
      .from(spkWorkflowEdges)
      .where(eq(spkWorkflowEdges.spkId, spkId))
      .orderBy(asc(spkWorkflowEdges.id));
    const decisions = await this.db
      .select()
      .from(spkJunctionDecisions)
      .where(and(eq(spkJunctionDecisions.spkId, spkId), isNull(spkJunctionDecisions.supersededAt)))
      .orderBy(asc(spkJunctionDecisions.id));
    return {
      gateways: gateways.map((row): EngineGatewayRow => ({
        id: row.id,
        kind: row.kind as JunctionKind,
        status: row.status as GatewayStatus,
        splitDeciderRole: row.splitDeciderRole as Role | null,
        splitDefaultBranchKey: row.splitDefaultBranchKey,
      })),
      edges: edges.map((row): EngineEdgeRow => ({
        id: row.id,
        fromKind: row.fromKind as WorkflowNodeKind,
        fromId: row.fromId,
        toKind: row.toKind as WorkflowNodeKind,
        toId: row.toId,
        branchKey: row.branchKey,
        condition: row.condition as ConditionExpr | null,
        isDefault: row.isDefault,
        active: row.active,
        conditionResult: row.conditionResult,
      })),
      decisions: decisions.map((row) => this.decisionRow(row)),
    };
  }

  async findDecision(spkId: number, decisionId: number): Promise<EngineDecisionRow | null> {
    const [row] = await this.db
      .select()
      .from(spkJunctionDecisions)
      .where(and(eq(spkJunctionDecisions.spkId, spkId), eq(spkJunctionDecisions.id, decisionId)))
      .limit(1);
    return row ? this.decisionRow(row) : null;
  }

  private decisionRow(row: typeof spkJunctionDecisions.$inferSelect): EngineDecisionRow {
    return {
      id: row.id,
      ownerKind: row.ownerKind as WorkflowNodeKind,
      ownerId: row.ownerId,
      deciderRole: row.deciderRole as Role,
      defaultBranchKey: row.defaultBranchKey,
      decidedBy: row.decidedBy,
      decidedAt: row.decidedAt,
      decisionSource: row.decisionSource as JunctionDecisionSource | null,
      conditionSnapshot: row.conditionSnapshot,
      activeBranchKeys: row.activeBranchKeys,
      supersededAt: row.supersededAt,
    };
  }

  async setGatewayStatus(spkId: number, id: number, status: GatewayStatus): Promise<void> {
    const updated = await this.db
      .update(spkGateways)
      .set({ status, updatedAt: new Date() })
      .where(and(eq(spkGateways.spkId, spkId), eq(spkGateways.id, id)))
      .returning({ id: spkGateways.id });
    if (updated.length === 0) throw new Error('The gateway does not belong to this SPK.');
  }

  async updateEdge(
    spkId: number,
    id: number,
    values: { active?: boolean | null; conditionResult?: boolean | null },
  ): Promise<void> {
    const updated = await this.db
      .update(spkWorkflowEdges)
      .set({
        ...('active' in values ? { active: values.active } : {}),
        ...('conditionResult' in values ? { conditionResult: values.conditionResult } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(spkWorkflowEdges.spkId, spkId), eq(spkWorkflowEdges.id, id)))
      .returning({ id: spkWorkflowEdges.id });
    if (updated.length === 0) throw new Error('The edge does not belong to this SPK.');
  }

  async insertDecision(row: NewJunctionDecision): Promise<number> {
    const [inserted] = await this.db
      .insert(spkJunctionDecisions)
      .values({
        spkId: row.spkId,
        ownerKind: row.ownerKind,
        ownerId: row.ownerId,
        deciderRole: row.deciderRole,
        defaultBranchKey: row.defaultBranchKey,
        decidedBy: row.decidedBy,
        decidedAt: row.decidedAt,
        decisionSource: row.decisionSource,
        conditionSnapshot: row.conditionSnapshot,
        activeBranchKeys: row.activeBranchKeys === null ? null : [...row.activeBranchKeys],
      })
      .returning({ id: spkJunctionDecisions.id });
    if (!inserted) throw new Error('The junction decision insert returned no row.');
    return inserted.id;
  }

  async closeDecision(
    spkId: number,
    id: number,
    row: {
      decidedBy: number | null;
      decidedAt: Date;
      decisionSource: 'Auto' | 'Manual' | 'Default';
      activeBranchKeys: readonly string[];
    },
  ): Promise<void> {
    const updated = await this.db
      .update(spkJunctionDecisions)
      .set({
        decidedBy: row.decidedBy,
        decidedAt: row.decidedAt,
        decisionSource: row.decisionSource,
        activeBranchKeys: [...row.activeBranchKeys],
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(spkJunctionDecisions.spkId, spkId),
          eq(spkJunctionDecisions.id, id),
          isNull(spkJunctionDecisions.decisionSource),
          isNull(spkJunctionDecisions.supersededAt),
        ),
      )
      .returning({ id: spkJunctionDecisions.id });
    if (updated.length === 0) throw new Error('The split decision is no longer open.');
  }

  async supersedeDecision(spkId: number, id: number, at: Date): Promise<void> {
    const updated = await this.db
      .update(spkJunctionDecisions)
      .set({ supersededAt: at, updatedAt: new Date() })
      .where(
        and(
          eq(spkJunctionDecisions.spkId, spkId),
          eq(spkJunctionDecisions.id, id),
          isNull(spkJunctionDecisions.decisionSource),
          isNull(spkJunctionDecisions.supersededAt),
        ),
      )
      .returning({ id: spkJunctionDecisions.id });
    if (updated.length === 0) throw new Error('Only an open split decision can be superseded.');
  }

  async appendEvent(row: NewWorkflowEvent): Promise<number> {
    const [inserted] = await this.db
      .insert(spkWorkflowEvents)
      .values({
        spkId: row.spkId,
        event: row.event,
        nodeKind: row.nodeKind,
        nodeId: row.nodeId,
        edgeId: row.edgeId ?? null,
        decisionId: row.decisionId ?? null,
        outcome: row.outcome ?? null,
        detail: row.detail,
        actorId: row.actorId,
        at: row.at,
      })
      .returning({ id: spkWorkflowEvents.id });
    if (!inserted) throw new Error('The workflow event insert returned no row.');
    return inserted.id;
  }

  async decisionRecipients(role: Role, capability: PermissionCode): Promise<number[]> {
    const rows = await this.db
      .selectDistinct({ id: users.id })
      .from(users)
      .innerJoin(userRoles, eq(userRoles.userId, users.id))
      .leftJoin(
        rolePermissions,
        and(
          eq(rolePermissions.role, userRoles.role),
          eq(rolePermissions.permissionCode, capability),
        ),
      )
      .where(
        and(
          isNull(users.deletedAt),
          eq(users.isActive, true),
          or(
            and(eq(userRoles.role, role), eq(rolePermissions.allowed, true)),
            eq(userRoles.role, 'System_Admin'),
          ),
        ),
      )
      .orderBy(asc(users.id));
    return rows.map((row) => row.id);
  }
}
