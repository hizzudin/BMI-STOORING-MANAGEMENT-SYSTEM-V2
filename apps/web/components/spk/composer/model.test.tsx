import { describe, expect, it } from 'vitest';
import {
  addGateway,
  addStep,
  autoLayout,
  commitPlan,
  connect,
  emptyPlan,
  insertNodeOnEdge,
  listGroups,
  newGatewayDraft,
  newStepDraft,
  removeEdge,
  removeNode,
  setSplitMode,
  setStepField,
  undoPlan,
  redoPlan,
  validatePlan,
} from './model';

const step = (key: string) => newStepDraft({ code: 'Dummy', executorRoles: ['Mechanic'] }, key);

describe('TASK-319 composer pure plan', () => {
  it('AC-SPK-014 creates draft nodes with defaults and refuses self/duplicate links', () => {
    expect(step('a')).toMatchObject({
      module: 'Dummy',
      executorRoles: ['Mechanic'],
      verifierRole: 'Planner',
      splitMode: 'AND',
      joinMode: 'AND',
      nextUnlock: 'On_Submit',
      splitDeciderRole: null,
    });
    expect(newGatewayDraft('g')).toEqual({
      key: 'g',
      kind: 'And_Join',
      splitDeciderRole: null,
      splitDefaultBranchKey: null,
    });
    const base = addGateway(addStep(emptyPlan(), step('a')), newGatewayDraft('g'));
    expect(connect(base, 'a', 'a')).toBe(base);
    const linked = connect(base, 'a', 'g');
    expect(connect(linked, 'a', 'g')).toBe(linked);
  });

  it('AC-SPK-014/AC-SPK-015 cleans branch metadata when edges or nodes are removed', () => {
    let plan = addStep(addStep(addStep(emptyPlan(), step('a')), step('b')), step('c'));
    plan = connect(connect(plan, 'a', 'b'), 'a', 'c');
    expect(plan.edges.map((edge) => edge.branchKey)).toEqual(['b', 'c']);
    plan = setSplitMode(plan, 'a', 'XOR');
    expect(plan.steps.find((node) => node.key === 'a')?.splitDeciderRole).toBe('Planner');
    plan = setStepField(plan, 'a', { splitDefaultBranchKey: 'branch:c' });
    plan = {
      ...plan,
      edges: plan.edges.map((edge) =>
        edge.to === 'c'
          ? { ...edge, condition: { field: 'spk.off_days', op: 'eq', value: 0 } }
          : edge,
      ),
    };
    const reduced = removeEdge(plan, plan.edges.find((edge) => edge.to === 'c')!.key);
    expect(reduced.steps.find((node) => node.key === 'a')).toMatchObject({
      splitMode: 'AND',
      splitDeciderRole: null,
      splitDefaultBranchKey: null,
    });
    expect(reduced.edges[0]).toMatchObject({ branchKey: null, condition: null, isDefault: false });
    const removed = removeNode(plan, 'a');
    expect(removed.steps.map((node) => node.key)).toEqual(['b', 'c']);
    expect(removed.edges).toEqual([]);
  });

  it('AC-SPK-014 inserts a node on an arrow and keeps split branch attributes on the first edge', () => {
    let plan = addStep(addStep(addStep(emptyPlan(), step('a')), step('b')), step('c'));
    plan = connect(connect(plan, 'a', 'b'), 'a', 'c');
    plan = setSplitMode(plan, 'a', 'XOR');
    const branch = plan.edges[0]!;
    plan = setStepField(plan, 'a', { splitDefaultBranchKey: branch.branchKey });
    plan = {
      ...plan,
      edges: plan.edges.map((edge) =>
        edge.key === branch.key
          ? { ...edge, condition: { field: 'spk.off_days', op: 'eq', value: 0 } }
          : edge,
      ),
    };
    const inserted = insertNodeOnEdge(plan, branch.key, 'after', step('d'));
    expect(inserted.edges.map((edge) => [edge.from, edge.to])).toEqual([
      ['a', 'd'],
      ['d', 'b'],
      ['a', 'c'],
    ]);
    expect(inserted.edges.find((edge) => edge.to === 'd')).toMatchObject({
      branchKey: branch.branchKey,
      condition: { field: 'spk.off_days', op: 'eq', value: 0 },
      isDefault: true,
    });
    expect(inserted.edges.find((edge) => edge.from === 'd')).toMatchObject({
      branchKey: null,
      condition: null,
      isDefault: false,
    });
  });

  it('AC-SPK-014/REQ-SPK-018 validates unconnected gateways and multiple starts with shared rules', () => {
    const plan = addGateway(addStep(emptyPlan(), step('a')), newGatewayDraft('g'));
    const result = validatePlan(plan, []);
    expect(result.ok).toBe(false);
    expect(result.violations.map((violation) => violation.code)).toContain('GATEWAY_ARITY');
    expect(result.messagesByNode.g).toBeTruthy();
    expect(validatePlan(addStep(emptyPlan(), step('a')), []).ok).toBe(true);
    const startPlan = addStep(addStep(emptyPlan(), step('a')), step('b'));
    expect(validatePlan(startPlan, []).ok).toBe(true);
    expect(listGroups(startPlan).map((group) => group.nodes)).toEqual([['a', 'b']]);
  });

  it('REQ-SPK-019 undo and redo cover plan edits and layout never mutates the plan', () => {
    const initial = emptyPlan();
    const once = commitPlan({ plan: initial, undo: [], redo: [] }, addStep(initial, step('a')));
    const twice = commitPlan(once, addStep(once.plan, step('b')));
    expect(twice.plan.steps).toHaveLength(2);
    const undone = undoPlan(twice);
    expect(undone.plan.steps).toHaveLength(1);
    expect(redoPlan(undone).plan.steps).toHaveLength(2);
    expect(new Set(Object.keys(autoLayout(twice.plan)))).toEqual(new Set(['a', 'b']));
    expect(twice.plan.edges).toEqual([]);
  });
});
/* eslint-disable @typescript-eslint/no-non-null-assertion */
