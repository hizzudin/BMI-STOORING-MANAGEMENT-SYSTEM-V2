import {
  SPK_MACHINE,
  conditionFieldKeys,
  decideSplit,
  DecisionInputError,
  evaluateJoin,
  evaluateSplit,
  nextStepUnlock,
  requiredNodeKeys,
  stepLabels,
  transition,
  workflowBlockers,
  type FieldValue,
  type GatewayStatus,
  type IncomingState,
  type JunctionKind,
  type JunctionMode,
  type NextUnlock,
  type Role,
  type SplitEvaluation,
  type SpkStatus,
  type WorkflowNodeKind,
} from '@bmi/shared';
import type { Actor } from '../../core/iam/actions.js';
import { ActionRefusedError, NOT_ALLOWED } from '../../core/iam/actions.js';
import { splitDecisionRefusal } from '../../core/steps/split-policies.js';
import { StepConflictError, StepInvalidError, StepNotFoundError } from '../step-context.js';
import type { EngineGateways, EngineSpkRow, EngineStepRow } from '../../ports/engine.js';
import type {
  EngineDecisionRow,
  EngineEdgeRow,
  EngineGatewayRow,
  RevisionRef,
  WorkflowResult,
  WorkflowRuntime,
  WorkflowState,
} from '../../ports/workflow.js';

// TASK-318 (DEC-183, DEC-198): the one runtime writer. It runs the bounded topological fixed point
// in the caller's transaction, locks graph rows only after SPK/steps/files, and records every
// evaluation, decision, gateway/join change, opened step, audit and required notice.

const key = (kind: WorkflowNodeKind, id: number) => `${kind}:${id}`;
const modeOf = (kind: JunctionKind): JunctionMode =>
  kind.startsWith('And_') ? 'AND' : kind.startsWith('Xor_') ? 'XOR' : 'OR';
const directionOf = (kind: JunctionKind): 'Join' | 'Split' =>
  kind.endsWith('_Join') ? 'Join' : 'Split';

export function stepDisplayName(step: Pick<EngineStepRow, 'title' | 'moduleName'>): string {
  const title = step.title?.trim();
  return title ? title : step.moduleName;
}

export function gatewayDisplayName(kind: JunctionKind): string {
  const mode = modeOf(kind);
  const direction = directionOf(kind).toLowerCase();
  return `${mode} ${direction}`;
}

const splitModeOf = (step: EngineStepRow, outCount: number): JunctionMode =>
  outCount >= 2 ? step.splitMode : 'AND';
const joinModeOf = (step: EngineStepRow, inCount: number): JunctionMode =>
  inCount >= 2 ? step.joinMode : 'AND';

export class WorkflowEngine implements WorkflowRuntime {
  constructor(private readonly gateways: EngineGateways) {}

  async readState(spkId: number): Promise<WorkflowState> {
    const steps = await this.gateways.steps.readSteps(spkId);
    const graph = await this.gateways.workflow.readGraph(spkId);
    return { steps, ...graph };
  }

  async lockState(spkId: number): Promise<WorkflowState> {
    // The caller holds the SPK row. Fixed order: steps, then gateways, edges, live decisions.
    const steps = await this.gateways.steps.lockSteps(spkId);
    const graph = await this.gateways.workflow.lockGraph(spkId);
    return { steps, ...graph };
  }

  openStartSteps(spkId: number, at: Date): Promise<WorkflowResult> {
    return this.advance(spkId, at, null);
  }

  async advance(spkId: number, at: Date, actor: Actor | null): Promise<WorkflowResult> {
    const lockedSpk = await this.gateways.steps.lockSpk(spkId);
    if (!lockedSpk) throw new Error(`SPK ${spkId} does not exist.`);
    const state = await this.lockState(spkId);
    const { spk, opened } = await this.runFixedPoint(structuredClone(lockedSpk), state, at, actor);
    return { spk, state, openedStepIds: opened };
  }

  /**
   * R12 engine action: supersede each named open evaluation once, clear its outgoing held results
   * and run a fresh evaluation under the (already revised) plan configuration. Decided rows are
   * never touched. TASK-611 calls this after its revision writes, inside its transaction.
   */
  async supersedeForRevision(
    spkId: number,
    changedOwners: readonly { kind: WorkflowNodeKind; id: number }[],
    at: Date,
    actor: Actor | null,
    revisionRef: RevisionRef,
  ): Promise<WorkflowResult> {
    const spk = await this.gateways.steps.lockSpk(spkId);
    if (!spk) throw new Error(`SPK ${spkId} does not exist.`);
    let state = await this.lockState(spkId);
    const labels = stepLabels({
      steps: state.steps.map((step) => ({ id: step.id, sequenceNo: step.sequenceNo })),
      edges: state.edges.map((edge) => ({
        fromKey: key(edge.fromKind, edge.fromId),
        toKey: key(edge.toKind, edge.toId),
      })),
    });
    for (const owner of changedOwners) {
      const open = state.decisions.find(
        (decision) =>
          decision.ownerKind === owner.kind &&
          decision.ownerId === owner.id &&
          decision.decisionSource === null &&
          decision.supersededAt === null,
      );
      if (!open) continue;
      await this.gateways.workflow.supersedeDecision(spk.id, open.id, at);
      state.decisions = state.decisions.filter((decision) => decision.id !== open.id);
      const outEdges = state.edges.filter(
        (edge) => edge.fromKind === owner.kind && edge.fromId === owner.id,
      );
      for (const edge of outEdges) {
        await this.gateways.workflow.updateEdge(spk.id, edge.id, {
          active: null,
          conditionResult: null,
        });
        edge.active = null;
        edge.conditionResult = null;
      }
      if (owner.kind === 'Gateway') {
        const gatewayOwner = state.gateways.find((gateway) => gateway.id === owner.id);
        if (gatewayOwner && gatewayOwner.status !== 'Locked') {
          await this.setGateway(spk.id, state, gatewayOwner, 'Locked');
        }
      }
      const ownerMode =
        owner.kind === 'Step'
          ? state.steps.find((step) => step.id === owner.id)?.splitMode
          : modeOf(state.gateways.find((gateway) => gateway.id === owner.id)?.kind ?? 'And_Split');
      const ownerStep =
        owner.kind === 'Step' ? state.steps.find((step) => step.id === owner.id) : undefined;
      const label =
        owner.kind === 'Step'
          ? ownerStep
            ? stepDisplayName(ownerStep)
            : this.nodeTitle(state, owner.kind, owner.id)
          : gatewayDisplayName(
              state.gateways.find((gateway) => gateway.id === owner.id)?.kind ?? 'And_Split',
            );
      await this.recordEvent(
        spk.id,
        {
          event: 'split_superseded',
          nodeKind: owner.kind,
          nodeId: owner.id,
          decisionId: open.id,
          outcome: 'Superseded',
          detail: {
            mode: ownerMode,
            nodeTitle: label,
            displayName: ownerStep ? stepDisplayName(ownerStep) : label,
            label: owner.kind === 'Step' ? labels.get(owner.id) : undefined,
            retainedSnapshot: open.conditionSnapshot,
            clearedEdges: outEdges.map((edge) => ({ edgeId: edge.id, branchKey: edge.branchKey })),
            revisionRef,
            source: null,
            activeBranchKeys: [],
            notTakenBranchKeys: [],
          },
          actorId: actor?.user.id ?? null,
          at,
        },
        actor,
      );
    }
    state = await this.lockState(spkId);
    const result = await this.runFixedPoint(structuredClone(spk), state, at, actor);
    return { spk: result.spk, state, openedStepIds: result.opened };
  }

  /**
   * TASK-318, REQ-ENG-021: decide one live held XOR/OR split. The SPK, steps and graph are locked
   * in the fixed order; auth runs before the state conflict. The decision row, chosen edges,
   * decision_recorded event/audit and the resulting readiness pass share the caller's transaction.
   */
  async decide(
    spkId: number,
    decisionId: number,
    branchKeys: readonly string[],
    at: Date,
    actor: Actor,
  ): Promise<WorkflowResult & { decision: EngineDecisionRow; source: 'Manual' | 'Default' }> {
    const spk = await this.gateways.steps.lockSpk(spkId);
    if (!spk) throw new StepNotFoundError('The SPK was not found.');
    const state = await this.lockState(spkId);
    const target = await this.gateways.workflow.findDecision(spkId, decisionId);
    if (!target) throw new StepNotFoundError('The split decision was not found.');
    if (splitDecisionRefusal(actor, { deciderRole: target.deciderRole }) !== null) {
      throw new ActionRefusedError('decide', NOT_ALLOWED);
    }
    if (spk.status !== 'Active' && spk.status !== 'In_Progress') {
      throw new StepConflictError('This SPK is no longer open for a split decision.');
    }
    if (target.supersededAt !== null || target.decisionSource !== null) {
      throw new StepConflictError('already decided or superseded — reload');
    }
    const owner =
      target.ownerKind === 'Step'
        ? state.steps.find((step) => step.id === target.ownerId)
        : state.gateways.find((gateway) => gateway.id === target.ownerId);
    if (!owner) throw new StepNotFoundError('The split node was not found.');
    const outgoing = state.edges.filter(
      (edge) => edge.fromKind === target.ownerKind && edge.fromId === target.ownerId,
    );
    const mode =
      target.ownerKind === 'Step'
        ? (owner as EngineStepRow).splitMode
        : modeOf((owner as EngineGatewayRow).kind);
    if (mode === 'AND') throw new StepConflictError('This split cannot be decided.');
    let picked: { activeBranchKeys: string[]; source: 'Manual' | 'Default' };
    try {
      picked = decideSplit(
        {
          mode,
          validBranchKeys: outgoing
            .map((edge) => edge.branchKey)
            .filter((branchKey): branchKey is string => branchKey !== null),
          defaultBranchKey: target.defaultBranchKey,
        },
        branchKeys,
        actor.user.id,
        at,
      );
    } catch (error) {
      if (error instanceof DecisionInputError) throw new StepInvalidError(error.message);
      throw error;
    }
    await this.gateways.workflow.closeDecision(spk.id, target.id, {
      decidedBy: actor.user.id,
      decidedAt: at,
      decisionSource: picked.source,
      activeBranchKeys: picked.activeBranchKeys,
    });
    target.decidedBy = actor.user.id;
    target.decidedAt = at;
    target.decisionSource = picked.source;
    target.activeBranchKeys = picked.activeBranchKeys;
    const liveIndex = state.decisions.findIndex((decision) => decision.id === target.id);
    if (liveIndex >= 0) state.decisions[liveIndex] = target;
    else state.decisions.push(target);

    const activeKeys = new Set(picked.activeBranchKeys);
    for (const edge of outgoing) {
      const wanted = edge.branchKey !== null && activeKeys.has(edge.branchKey);
      if (edge.active !== wanted) {
        await this.gateways.workflow.updateEdge(spk.id, edge.id, { active: wanted });
        edge.active = wanted;
        await this.auditEdge(spk, edge, actor);
      }
    }
    const labels = stepLabels({
      steps: state.steps.map((step) => ({ id: step.id, sequenceNo: step.sequenceNo })),
      edges: state.edges.map((edge) => ({
        fromKey: key(edge.fromKind, edge.fromId),
        toKey: key(edge.toKind, edge.toId),
      })),
    });
    const ownerTitle =
      target.ownerKind === 'Step'
        ? stepDisplayName(owner as EngineStepRow)
        : gatewayDisplayName((owner as EngineGatewayRow).kind);
    const branchResults = Object.fromEntries(
      outgoing.map((edge) => [
        edge.branchKey ?? '',
        edge.conditionResult === true
          ? 'true'
          : edge.conditionResult === false
            ? 'false'
            : 'unknown',
      ]),
    );
    await this.recordEvent(
      spk.id,
      {
        event: 'decision_recorded',
        nodeKind: target.ownerKind,
        nodeId: target.ownerId,
        decisionId: target.id,
        outcome: picked.source,
        detail: {
          mode,
          nodeTitle: ownerTitle,
          displayName: ownerTitle,
          label: target.ownerKind === 'Step' ? labels.get(target.ownerId) : undefined,
          source: picked.source,
          activeBranchKeys: picked.activeBranchKeys,
          notTakenBranchKeys: outgoing
            .map((edge) => edge.branchKey)
            .filter(
              (branchKey): branchKey is string => branchKey !== null && !activeKeys.has(branchKey),
            ),
          branchResults,
        },
        actorId: actor.user.id,
        at,
      },
      actor,
    );
    const result = await this.runFixedPoint(structuredClone(spk), state, at, actor);
    return {
      spk: result.spk,
      state,
      openedStepIds: result.opened,
      decision: target,
      source: picked.source,
    };
  }

  private async runFixedPoint(
    spk: EngineSpkRow,
    state: WorkflowState,
    at: Date,
    actor: Actor | null,
  ): Promise<{ spk: EngineSpkRow; opened: number[] }> {
    const opened: number[] = [];
    let changed = true;
    let passes = 0;
    while (changed && passes < 200) {
      changed = false;
      passes += 1;
      const order = this.topoOrder(state);
      const required = requiredNodeKeys(state);
      const labels = stepLabels({
        steps: state.steps.map((step) => ({ id: step.id, sequenceNo: step.sequenceNo })),
        edges: state.edges.map((edge) => ({
          fromKey: key(edge.fromKind, edge.fromId),
          toKey: key(edge.toKind, edge.toId),
        })),
      });
      for (const nodeKey of order) {
        const [kind, rawId] = nodeKey.split(':');
        const id = Number(rawId);
        if (kind === 'Step') {
          const step = state.steps.find((candidate) => candidate.id === id);
          if (!step) continue;
          if (
            required.has(nodeKey) &&
            step.status === 'Locked' &&
            (spk.status === 'Active' || spk.status === 'In_Progress')
          ) {
            const incoming = this.incoming(state, nodeKey);
            const shouldOpen =
              incoming.length === 0
                ? true
                : evaluateJoin(
                    joinModeOf(step, incoming.length),
                    this.incomingStates(state, required, nodeKey, order),
                  ) === 'Ready';
            if (shouldOpen) {
              await this.gateways.steps.open(step.id, at);
              step.status = 'Open';
              step.openedAt = at;
              opened.push(step.id);
              changed = true;
              await this.recordEvent(
                spk.id,
                {
                  event: 'step_opened',
                  nodeKind: 'Step',
                  nodeId: step.id,
                  detail: {
                    nodeTitle: stepDisplayName(step),
                    displayName: stepDisplayName(step),
                    label: labels.get(step.id) ?? String(step.sequenceNo),
                  },
                  actorId: null,
                  at,
                },
                null,
              );
              await this.notifyOpened(spk, step, labels.get(step.id) ?? String(step.sequenceNo));
            }
          }
          changed =
            (await this.activateStepOutgoing(spk, state, step, required, labels, at, actor)) ||
            changed;
        } else if (kind === 'Gateway') {
          const gateway = state.gateways.find((candidate) => candidate.id === id);
          if (!gateway) continue;
          changed =
            (await this.processGateway(spk, state, gateway, required, labels, at, actor)) ||
            changed;
        }
      }
    }
    if (spk.status === 'In_Progress') {
      const blockers = workflowBlockers(
        {
          steps: state.steps,
          gateways: state.gateways,
          edges: state.edges,
          decisions: state.decisions,
        },
        'T11',
      );
      if (blockers.length === 0) {
        const to = transition(SPK_MACHINE, 'In_Progress', 'LastStepSubmitted').to as SpkStatus;
        await this.gateways.steps.moveSpk(spk.id, spk.version, to);
        await this.gateways.audit.write({
          entity: 'spk',
          entityId: spk.id,
          action: 'request_verification',
          before: { status: spk.status },
          after: { status: to },
          userId: actor?.user.id ?? null,
          userRole: actor?.user.role ?? null,
        });
        spk.status = to;
        spk.version += 1;
      }
    }
    return { spk, opened };
  }

  private topoOrder(state: WorkflowState): string[] {
    const keys = [
      ...state.steps.map((step) => key('Step', step.id)),
      ...state.gateways.map((gateway) => key('Gateway', gateway.id)),
    ];
    const known = new Set(keys);
    const incoming = new Map<string, number>();
    const out = new Map<string, string[]>();
    for (const nodeKey of keys) {
      incoming.set(nodeKey, 0);
      out.set(nodeKey, []);
    }
    for (const edge of state.edges) {
      const from = key(edge.fromKind, edge.fromId);
      const to = key(edge.toKind, edge.toId);
      if (!known.has(from) || !known.has(to)) continue;
      incoming.set(to, (incoming.get(to) ?? 0) + 1);
      out.get(from)?.push(to);
    }
    const queue = keys.filter((nodeKey) => incoming.get(nodeKey) === 0);
    const ordered: string[] = [];
    for (const nodeKey of queue) {
      ordered.push(nodeKey);
      for (const next of out.get(nodeKey) ?? []) {
        const left = (incoming.get(next) ?? 0) - 1;
        incoming.set(next, left);
        if (left === 0) queue.push(next);
      }
    }
    if (ordered.length !== keys.length)
      throw new Error('The saved workflow graph contains a cycle.');
    return ordered;
  }

  private incoming(state: WorkflowState, nodeKey: string): EngineEdgeRow[] {
    return state.edges.filter((edge) => key(edge.toKind, edge.toId) === nodeKey);
  }

  private outgoing(state: WorkflowState, nodeKey: string): EngineEdgeRow[] {
    return state.edges.filter((edge) => key(edge.fromKind, edge.fromId) === nodeKey);
  }

  private sourceSatisfied(state: WorkflowState, edge: EngineEdgeRow): boolean {
    if (edge.fromKind === 'Step') {
      const source = state.steps.find((step) => step.id === edge.fromId);
      return source ? nextStepUnlock(source, { opened: false }) === 'Ready' : false;
    }
    return state.gateways.find((gateway) => gateway.id === edge.fromId)?.status === 'Done';
  }

  private incomingStates(
    state: WorkflowState,
    required: ReadonlySet<string>,
    nodeKey: string,
    _order: readonly string[] = [],
  ): IncomingState[] {
    return this.incoming(state, nodeKey).map((edge) => {
      const fromKey = key(edge.fromKind, edge.fromId);
      return {
        edgeKey: String(edge.id),
        activation: !required.has(fromKey)
          ? 'Inactive'
          : edge.active === true
            ? 'Active'
            : edge.active === false
              ? 'Inactive'
              : 'Pending',
        satisfied: this.sourceSatisfied(state, edge),
      };
    });
  }

  private nodeTitle(state: WorkflowState, kind: WorkflowNodeKind, id: number): string {
    if (kind === 'Step') {
      const step = state.steps.find((candidate) => candidate.id === id);
      return step ? stepDisplayName(step) : `Step ${id}`;
    }
    const gateway = state.gateways.find((candidate) => candidate.id === id);
    return gateway ? gatewayDisplayName(gateway.kind) : 'Gateway';
  }

  private async activateStepOutgoing(
    spk: EngineSpkRow,
    state: WorkflowState,
    step: EngineStepRow,
    required: ReadonlySet<string>,
    labels: ReadonlyMap<number, string>,
    at: Date,
    actor: Actor | null,
  ): Promise<boolean> {
    if (!required.has(key('Step', step.id))) return false;
    const outgoing = this.outgoing(state, key('Step', step.id));
    if (outgoing.length === 0 || !outgoing.some((edge) => edge.active === null)) return false;
    if (nextStepUnlock(step, { opened: false }) !== 'Ready') return false;
    const mode = splitModeOf(step, outgoing.length);
    if (mode === 'AND') {
      for (const edge of outgoing) {
        if (edge.active === null) {
          await this.gateways.workflow.updateEdge(spk.id, edge.id, { active: true });
          edge.active = true;
          await this.auditEdge(spk, edge, null);
          await this.edgeEvent(spk, edge, mode, at);
        }
      }
      return true;
    }
    const live = state.decisions.find(
      (decision) =>
        decision.ownerKind === 'Step' &&
        decision.ownerId === step.id &&
        decision.supersededAt === null,
    );
    if (!live) {
      await this.evaluateAndWriteSplit(
        spk,
        state,
        'Step',
        step.id,
        mode,
        outgoing,
        labels,
        at,
        actor,
      );
      return true;
    }
    if (live.decisionSource !== null) {
      await this.applyDecidedEdges(state, outgoing, live.activeBranchKeys ?? [], actor, spk);
      return true;
    }
    return false;
  }

  private async processGateway(
    spk: EngineSpkRow,
    state: WorkflowState,
    gateway: EngineGatewayRow,
    required: ReadonlySet<string>,
    labels: ReadonlyMap<number, string>,
    at: Date,
    actor: Actor | null,
  ): Promise<boolean> {
    if (spk.status !== 'Active' && spk.status !== 'In_Progress') return false;
    const nodeKey = key('Gateway', gateway.id);
    if (!required.has(nodeKey)) return false;
    const incoming = this.incoming(state, nodeKey);
    const outgoing = this.outgoing(state, nodeKey);
    const direction = directionOf(gateway.kind);
    if (direction === 'Split') {
      const first = incoming[0];
      if (
        !first ||
        first.active !== true ||
        !this.sourceSatisfied(state, first) ||
        gateway.status === 'Done'
      ) {
        return false;
      }
      const mode = modeOf(gateway.kind);
      if (mode === 'AND') {
        for (const edge of outgoing) {
          if (edge.active === null) {
            await this.gateways.workflow.updateEdge(spk.id, edge.id, { active: true });
            edge.active = true;
            await this.auditEdge(spk, edge, null);
            await this.edgeEvent(spk, edge, 'AND', at);
          }
        }
        await this.setGateway(spk.id, state, gateway, 'Done');
        await this.gatewayEvent(spk, gateway, 'gateway_done', at, null, {
          mode: 'AND',
          outcome: 'Done',
          source: null,
          activeBranchKeys: outgoing
            .map((edge) => edge.branchKey)
            .filter((branchKey): branchKey is string => branchKey !== null),
          notTakenBranchKeys: [],
        });
        return true;
      }
      const live = state.decisions.find(
        (decision) =>
          decision.ownerKind === 'Gateway' &&
          decision.ownerId === gateway.id &&
          decision.supersededAt === null,
      );
      if (!live) {
        const evaluation = await this.evaluateAndWriteSplit(
          spk,
          state,
          'Gateway',
          gateway.id,
          mode,
          outgoing,
          labels,
          at,
          actor,
        );
        await this.setGateway(
          spk.id,
          state,
          gateway,
          evaluation.outcome === 'Active' ? 'Done' : 'Needs_Decision',
        );
        const active = evaluation.outcome === 'Active';
        const activeKeys = new Set(evaluation.activeBranchKeys);
        const notTaken = active
          ? outgoing
              .map((edge) => edge.branchKey)
              .filter(
                (branchKey): branchKey is string =>
                  branchKey !== null && !activeKeys.has(branchKey),
              )
          : [];
        await this.gatewayEvent(
          spk,
          gateway,
          active ? 'gateway_done' : 'gateway_needs_decision',
          at,
          null,
          {
            mode,
            outcome: evaluation.outcome,
            source: active ? 'Auto' : null,
            activeBranchKeys: active ? evaluation.activeBranchKeys : [],
            notTakenBranchKeys: notTaken,
            branchResults: evaluation.branchResults,
          },
        );
        return true;
      }
      if (live.decisionSource !== null) {
        await this.applyDecidedEdges(state, outgoing, live.activeBranchKeys ?? [], actor, spk);
        await this.setGateway(spk.id, state, gateway, 'Done');
        const activeKeys = new Set(live.activeBranchKeys ?? []);
        const branchResults = Object.fromEntries(
          outgoing.map((edge) => [
            edge.branchKey ?? '',
            edge.conditionResult === true
              ? 'true'
              : edge.conditionResult === false
                ? 'false'
                : 'unknown',
          ]),
        );
        await this.gatewayEvent(spk, gateway, 'gateway_done', at, actor, {
          mode,
          outcome: 'Active',
          source: live.decisionSource,
          activeBranchKeys: live.activeBranchKeys ?? [],
          notTakenBranchKeys: outgoing
            .map((edge) => edge.branchKey)
            .filter(
              (branchKey): branchKey is string => branchKey !== null && !activeKeys.has(branchKey),
            ),
          branchResults,
        });
        return true;
      }
      if (gateway.status !== 'Needs_Decision') {
        await this.setGateway(spk.id, state, gateway, 'Needs_Decision');
        await this.gatewayEvent(spk, gateway, 'gateway_needs_decision', at, null, {
          mode,
          outcome: 'Needs_Decision',
          source: null,
          activeBranchKeys: [],
          notTakenBranchKeys: [],
          branchResults: Object.fromEntries(
            outgoing.map((edge) => [
              edge.branchKey ?? '',
              edge.conditionResult === true
                ? 'true'
                : edge.conditionResult === false
                  ? 'false'
                  : 'unknown',
            ]),
          ),
        });
        return true;
      }
      return false;
    }
    if (gateway.status === 'Done') return false;
    const states = this.incomingStates(state, required, nodeKey);
    const ready = evaluateJoin(modeOf(gateway.kind), states) === 'Ready';
    const anyActive = states.some((candidate) => candidate.activation === 'Active');
    if (ready) {
      for (const edge of outgoing) {
        if (edge.active === null) {
          await this.gateways.workflow.updateEdge(spk.id, edge.id, { active: true });
          edge.active = true;
          await this.auditEdge(spk, edge, null);
          await this.edgeEvent(spk, edge, modeOf(gateway.kind), at);
        }
      }
      await this.setGateway(spk.id, state, gateway, 'Done');
      await this.gatewayEvent(spk, gateway, 'join_readiness', at, null, {
        mode: modeOf(gateway.kind),
        outcome: 'Ready',
        source: null,
        activeBranchKeys: [],
        notTakenBranchKeys: [],
        incomingStates: states,
      });
      await this.gatewayEvent(spk, gateway, 'gateway_done', at, null, {
        mode: modeOf(gateway.kind),
        outcome: 'Ready',
        source: null,
        activeBranchKeys: [],
        notTakenBranchKeys: [],
      });
      return true;
    }
    if (gateway.status === 'Locked' && anyActive) {
      await this.setGateway(spk.id, state, gateway, 'Pending');
      await this.gatewayEvent(spk, gateway, 'join_readiness', at, null, {
        mode: modeOf(gateway.kind),
        outcome: 'Waiting',
        source: null,
        activeBranchKeys: [],
        notTakenBranchKeys: [],
        incomingStates: states,
      });
      await this.gatewayEvent(spk, gateway, 'gateway_pending', at, null, {
        mode: modeOf(gateway.kind),
        outcome: 'Waiting',
        source: null,
        activeBranchKeys: [],
        notTakenBranchKeys: [],
      });
      return true;
    }
    return false;
  }

  private async setGateway(
    spkId: number,
    state: WorkflowState,
    gateway: EngineGatewayRow,
    status: GatewayStatus,
  ): Promise<void> {
    await this.gateways.workflow.setGatewayStatus(spkId, gateway.id, status);
    gateway.status = status;
    void state;
  }

  private async applyDecidedEdges(
    state: WorkflowState,
    outgoing: readonly EngineEdgeRow[],
    activeKeys: readonly string[],
    actor: Actor | null,
    spk: EngineSpkRow,
  ): Promise<boolean> {
    let changed = false;
    const active = new Set(activeKeys);
    for (const edge of outgoing) {
      const wanted = edge.branchKey !== null && active.has(edge.branchKey);
      if (edge.active !== wanted) {
        await this.gateways.workflow.updateEdge(spk.id, edge.id, { active: wanted });
        edge.active = wanted;
        await this.auditEdge(spk, edge, actor);
        changed = true;
      }
    }
    void state;
    return changed;
  }

  private async evaluateAndWriteSplit(
    spk: EngineSpkRow,
    state: WorkflowState,
    ownerKind: WorkflowNodeKind,
    ownerId: number,
    mode: JunctionMode,
    outgoing: readonly EngineEdgeRow[],
    labels: ReadonlyMap<number, string>,
    at: Date,
    actor: Actor | null,
  ): Promise<SplitEvaluation> {
    const owner =
      ownerKind === 'Step'
        ? state.steps.find((step) => step.id === ownerId)
        : state.gateways.find((gateway) => gateway.id === ownerId);
    if (!owner) throw new Error(`Split owner ${ownerKind}:${ownerId} does not exist.`);
    const ownerTitle =
      ownerKind === 'Step'
        ? stepDisplayName(owner as EngineStepRow)
        : gatewayDisplayName((owner as EngineGatewayRow).kind);
    const referenced = [
      ...new Set(
        outgoing.flatMap((edge) => (edge.condition ? conditionFieldKeys(edge.condition) : [])),
      ),
    ].sort();
    const read =
      referenced.length === 0
        ? {}
        : await this.gateways.conditions.provider.read(spk.id, referenced, this.gateways.tx);
    const values = new Map<string, FieldValue>();
    const snapshotValues: Record<string, FieldValue> = {};
    const missing: string[] = [];
    for (const fieldKey of referenced) {
      const result = read[fieldKey];
      if (result?.present) {
        values.set(fieldKey, result.value);
        snapshotValues[fieldKey] = result.value;
      } else {
        missing.push(fieldKey);
      }
    }
    const branches = outgoing.map((edge) => ({
      branchKey: edge.branchKey ?? '',
      condition: edge.condition,
      isDefault: edge.isDefault,
    }));
    if (branches.some((branch) => branch.branchKey === '')) {
      throw new Error(`Split ${ownerKind}:${ownerId} has a branch without a branch key.`);
    }
    const evaluation = evaluateSplit(ownerKind, ownerId, { mode, branches }, values, at);
    const deciderRole = (owner as { splitDeciderRole?: Role | null }).splitDeciderRole ?? 'Planner';
    const defaultBranchKey =
      (owner as { splitDefaultBranchKey?: string | null }).splitDefaultBranchKey ?? null;
    const active = evaluation.outcome === 'Active';
    const decisionId = await this.gateways.workflow.insertDecision({
      spkId: spk.id,
      ownerKind,
      ownerId,
      deciderRole,
      defaultBranchKey,
      decidedBy: null,
      decidedAt: active ? at : null,
      decisionSource: active ? 'Auto' : null,
      conditionSnapshot: { values: snapshotValues, missing },
      activeBranchKeys: active ? evaluation.activeBranchKeys : null,
    });
    state.decisions.push({
      id: decisionId,
      ownerKind,
      ownerId,
      deciderRole,
      defaultBranchKey,
      decidedBy: null,
      decidedAt: active ? at : null,
      decisionSource: active ? 'Auto' : null,
      conditionSnapshot: { values: snapshotValues, missing },
      activeBranchKeys: active ? evaluation.activeBranchKeys : null,
      supersededAt: null,
    });
    const activeKeys = new Set(evaluation.activeBranchKeys);
    for (const edge of outgoing) {
      const branchKey = edge.branchKey ?? '';
      const result = evaluation.branchResults[branchKey] === 'true';
      const nextActive = active ? activeKeys.has(branchKey) : null;
      await this.gateways.workflow.updateEdge(spk.id, edge.id, {
        active: nextActive,
        conditionResult: result,
      });
      edge.active = nextActive;
      edge.conditionResult = result;
    }
    const activeBranchKeys = evaluation.activeBranchKeys;
    const notTaken = active
      ? branches.map((branch) => branch.branchKey).filter((branchKey) => !activeKeys.has(branchKey))
      : [];
    const branchView = outgoing.map((edge) => ({
      branchKey: edge.branchKey,
      toKind: edge.toKind,
      toId: edge.toId,
      targetTitle: this.nodeTitle(state, edge.toKind, edge.toId),
      conditionResult: evaluation.branchResults[edge.branchKey ?? ''] ?? 'false',
      isDefault: edge.isDefault,
    }));
    await this.recordEvent(
      spk.id,
      {
        event: 'split_evaluated',
        nodeKind: ownerKind,
        nodeId: ownerId,
        decisionId,
        outcome: evaluation.outcome,
        detail: {
          mode,
          nodeTitle: ownerTitle,
          displayName: ownerTitle,
          label: ownerKind === 'Step' ? labels.get(ownerId) : undefined,
          source: active ? 'Auto' : null,
          branchResults: evaluation.branchResults,
          branches: branchView,
          activeBranchKeys,
          notTakenBranchKeys: notTaken,
          defaultBranchKey,
          reasons: evaluation.reasons,
          missingFields: missing,
          snapshot: { values: snapshotValues, missing },
        },
        actorId: null,
        at,
      },
      null,
    );
    if (active) {
      await this.recordEvent(
        spk.id,
        {
          event: 'decision_recorded',
          nodeKind: ownerKind,
          nodeId: ownerId,
          decisionId,
          outcome: 'Active',
          detail: {
            mode,
            nodeTitle: ownerTitle,
            displayName: ownerTitle,
            label: ownerKind === 'Step' ? labels.get(ownerId) : undefined,
            source: 'Auto',
            activeBranchKeys,
            notTakenBranchKeys: notTaken,
            branchResults: evaluation.branchResults,
          },
          actorId: null,
          at,
        },
        null,
      );
    } else {
      await this.notifyDecisionNeeded(spk, ownerKind, ownerId, ownerTitle, decisionId, deciderRole);
    }
    void actor;
    return evaluation;
  }

  private async auditEdge(
    spk: EngineSpkRow,
    edge: EngineEdgeRow,
    actor: Actor | null,
  ): Promise<void> {
    await this.gateways.audit.write({
      entity: 'spk_workflow_edge',
      entityId: edge.id,
      action: edge.active === false ? 'edge_not_taken' : 'edge_activated',
      after: { active: edge.active, branchKey: edge.branchKey, spkId: spk.id },
      userId: actor?.user.id ?? null,
      userRole: actor?.user.role ?? null,
    });
  }

  /** DEC-205/206 (S2, N1): an automatic edge activation that no split decision event covers. */
  private async edgeEvent(
    spk: EngineSpkRow,
    edge: EngineEdgeRow,
    mode: string,
    at: Date,
  ): Promise<void> {
    await this.recordEvent(
      spk.id,
      {
        event: 'edge_activated',
        nodeKind: edge.fromKind,
        nodeId: edge.fromId,
        edgeId: edge.id,
        outcome: 'Activated',
        detail: {
          branchKey: edge.branchKey,
          mode,
          outcome: 'Activated',
          source: null,
          activeBranchKeys: [],
          notTakenBranchKeys: [],
        },
        actorId: null,
        at,
      },
      null,
    );
  }

  private async gatewayEvent(
    spk: EngineSpkRow,
    gateway: EngineGatewayRow,
    event: string,
    at: Date,
    actor: Actor | null,
    detail: Record<string, unknown>,
  ): Promise<void> {
    await this.recordEvent(
      spk.id,
      {
        event,
        nodeKind: 'Gateway',
        nodeId: gateway.id,
        outcome: typeof detail.outcome === 'string' ? detail.outcome : undefined,
        detail: { kind: gateway.kind, nodeTitle: gatewayDisplayName(gateway.kind), ...detail },
        actorId: actor?.user.id ?? null,
        at,
      },
      actor,
    );
  }

  private async recordEvent(
    spkId: number,
    row: {
      event: string;
      nodeKind: WorkflowNodeKind;
      nodeId: number;
      edgeId?: number;
      decisionId?: number;
      outcome?: string;
      detail: Record<string, unknown>;
      actorId: number | null;
      at: Date;
    },
    actor: Actor | null,
  ): Promise<void> {
    await this.gateways.workflow.appendEvent({ spkId, ...row });
    const isDecision = row.event.startsWith('split_') || row.event === 'decision_recorded';
    const isGateway = row.event.startsWith('gateway_') || row.event === 'join_readiness';
    const isEdge = row.event.startsWith('edge_');
    await this.gateways.audit.write({
      entity: isDecision
        ? 'spk_junction_decision'
        : isGateway
          ? 'spk_gateway'
          : isEdge
            ? 'spk_workflow_edge'
            : 'spk_assignment',
      entityId: isDecision
        ? (row.decisionId ?? row.nodeId)
        : isEdge
          ? (row.edgeId ?? row.nodeId)
          : row.nodeId,
      action: row.event,
      after: {
        outcome: row.outcome ?? null,
        detail: row.detail,
      },
      userId: actor?.user.id ?? row.actorId,
      userRole: actor?.user.role ?? null,
    });
  }

  /** DEC-195: the only new notice; active allowed deciders plus active System Admins, once per hold. */
  private async notifyDecisionNeeded(
    spk: EngineSpkRow,
    ownerKind: WorkflowNodeKind,
    ownerId: number,
    nodeTitle: string,
    decisionId: number,
    deciderRole: Role,
  ): Promise<void> {
    const recipients = await this.gateways.workflow.decisionRecipients(deciderRole, 'spk.create');
    await this.gateways.notifications.send(recipients, {
      kind: 'Step',
      title: `${spk.spkNumber} needs a split decision`,
      body: `${nodeTitle} · ${spk.licensePlate} · ${spk.title}`,
      linkRecord: `/spk/${spk.id}`,
      dedupeKey: `spk:${spk.id}:split:${decisionId}:needs-decision`,
    });
    void ownerKind;
    void ownerId;
  }

  /** The existing "Step opened" row: assignee, or else active users of the executor roles. */
  private async notifyOpened(spk: EngineSpkRow, step: EngineStepRow, label: string): Promise<void> {
    const recipients =
      step.assignedTo !== null
        ? [step.assignedTo]
        : await this.gateways.notifications.activeUsersWithRoles(step.executorRoles);
    await this.gateways.notifications.send(recipients, {
      kind: 'Step',
      title: `${spk.spkNumber} step ${label} is open`,
      body: `${stepDisplayName(step)} · ${spk.licensePlate} · ${spk.title}`,
      linkRecord: `/spk/${spk.id}`,
      dedupeKey: `spk:${spk.id}:step:${step.id}:open:a${step.attemptNo}`,
    });
  }
}

export type { EngineDecisionRow, NextUnlock };
