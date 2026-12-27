import type { ComposerModule, ConditionField } from '@bmi/shared';
import { describe, expect, it } from 'vitest';
import {
  addAfterNode,
  addGateway,
  addStartStep,
  connect,
  emptyPlan,
  insertStepOnEdge,
  isLinearPlan,
  linearPlan,
  normalize,
  readinessGroups,
  removeEdge,
  removeNode,
  rewire,
  changeGatewayKind,
  setStepSplitMode,
  updateEdge,
  validatePlan,
} from './model.js';

const stock: ComposerModule = {
  code: 'Stock',
  name: 'Stock',
  uiComponent: 'Stock',
  configSchema: null,
  creationSchema: null,
  executorRoles: ['Warehouse_Manager'],
  costKind: 'None',
  tracksWorkTime: true,
  isActive: true,
  sortOrder: 1,
  icon: null,
  offered: true,
};
const service: ComposerModule = {
  ...stock,
  code: 'Service',
  name: 'Service',
  executorRoles: ['Mechanic'],
};
const fields: ConditionField[] = [
  { key: 'spk.off_days', label: 'OFF days', type: 'integer', provider: 'spk' },
  {
    key: 'spk.priority',
    label: 'Priority',
    type: 'enum',
    enumValues: ['Normal', 'Urgent'],
    provider: 'spk',
  },
];

describe('TASK-319 composer model', () => {
  it('AC-SPK-007/008 adds a start, adds after a node and inserts on a plain edge', () => {
    const one = addStartStep(emptyPlan(), stock);
    const two = addAfterNode(one, service, one.steps[0]?.key ?? null);
    expect(two.steps).toHaveLength(2);
    expect(two.edges).toEqual([
      expect.objectContaining({ from: one.steps[0]?.key, to: two.steps[1]?.key }),
    ]);
    const three = insertStepOnEdge(two, stock, two.edges[0]?.key ?? '');
    expect(three.steps).toHaveLength(3);
    expect(three.edges).toHaveLength(2);
    expect(three.edges.every((edge) => edge.branchKey === null)).toBe(true);
    expect(
      three.edges.some((edge) => edge.from === two.edges[0]?.from && edge.to === two.edges[0]?.to),
    ).toBe(false);
  });

  it('AC-SPK-007 inserts on a conditional split edge and keeps the branch attributes on the first edge', () => {
    let plan = addStartStep(emptyPlan(), stock);
    const gateway = addGateway(plan, 'Xor_Split');
    plan = { ...plan, gateways: gateway.gateways };
    const source = plan.gateways[0]?.key ?? '';
    const a = addStartStep(plan, stock);
    const b = addStartStep(a, service);
    const connectedA = connect({ ...b, gateways: b.gateways }, source, b.steps[1]?.key ?? '');
    const withEdges = connect(connectedA.plan, source, b.steps[2]?.key ?? '');
    expect(withEdges.violation).toBeUndefined();
    const branch = withEdges.plan.edges.find((edge) => edge.to === b.steps[1]?.key);
    if (!branch) throw new Error('branch missing');
    const edited = updateEdge(withEdges.plan, branch.key, {
      branchKey: 'yes',
      condition: { field: 'spk.off_days', op: 'gte', value: 3 },
      isDefault: true,
    });
    const edge = edited.edges.find((one) => one.key === branch.key);
    if (!edge) throw new Error('edge missing');
    const inserted = insertStepOnEdge(edited, stock, edge.key);
    const first = inserted.edges.find((one) => one.from === source && one.to !== b.steps[2]?.key);
    expect(first).toMatchObject({
      branchKey: 'yes',
      condition: { field: 'spk.off_days', op: 'gte', value: 3 },
      isDefault: true,
    });
    const outgoingOfNew = inserted.edges.filter((one) => one.from !== source);
    expect(outgoingOfNew.every((one) => one.branchKey === null && one.condition === null)).toBe(
      true,
    );
  });

  it('AC-SPK-010/M5 cleans branch attributes and split config when edges or modes change', () => {
    const one = addStartStep(emptyPlan(), stock);
    const two = addAfterNode(one, service, one.steps[0]?.key ?? '');
    const added = addStartStep(two, service);
    const source = one.steps[0]?.key ?? '';
    const second = connect(added, source, added.steps[2]?.key ?? '').plan;
    const firstEdge = second.edges.find((edge) => edge.to === added.steps[1]?.key);
    if (!firstEdge) throw new Error('edge missing');
    let plan = setStepSplitMode(second, source, 'XOR');
    plan = updateEdge(plan, firstEdge.key, {
      branchKey: 'yes',
      condition: { field: 'spk.off_days', op: 'eq', value: 3 },
      isDefault: true,
    });
    expect(plan.steps[0]).toMatchObject({
      splitMode: 'XOR',
      splitDeciderRole: 'Planner',
      splitDefaultBranchKey: 'yes',
    });
    const and = setStepSplitMode(plan, source, 'AND');
    expect(and.steps[0]).toMatchObject({
      splitMode: 'AND',
      splitDeciderRole: null,
      splitDefaultBranchKey: null,
    });
    expect(and.edges.every((edge) => edge.condition === null && edge.isDefault === false)).toBe(
      true,
    );
    expect(and.edges.every((edge) => edge.branchKey !== null)).toBe(true);
    const afterRemove = removeEdge(and, firstEdge.key);
    expect(afterRemove.steps[0]?.splitMode).toBe('AND');
    expect(afterRemove.edges).toHaveLength(1);
    expect(afterRemove.edges[0]).toMatchObject({
      branchKey: null,
      condition: null,
      isDefault: false,
    });
  });

  it('AC-SPK-010 cleans the branches when a gateway becomes an AND split or a join', () => {
    let plan = emptyPlan();
    plan = { ...plan, gateways: addGateway(plan, 'Xor_Split').gateways };
    plan = { ...plan, steps: addStartStep(emptyPlan(), stock).steps };
    const gateway = plan.gateways[0]?.key ?? '';
    let connected = connect(plan, gateway, plan.steps[0]?.key ?? '').plan;
    connected = connect(connected, gateway, plan.steps[0]?.key ?? 'x').plan;
    const other = addStartStep(connected, service);
    const actual = connect(other, gateway, other.steps[1]?.key ?? '').plan;
    const edge = actual.edges.find((one) => one.to === other.steps[0]?.key);
    if (!edge) throw new Error('edge missing');
    const branch = updateEdge(actual, edge.key, {
      branchKey: 'a',
      condition: { field: 'spk.off_days', op: 'gte', value: 0 },
      isDefault: true,
    });
    const cleaned = changeGatewayKind(branch, gateway, 'And_Split');
    expect(cleaned.gateways[0]).toMatchObject({
      splitDeciderRole: null,
      splitDefaultBranchKey: null,
    });
    expect(cleaned.edges.every((one) => one.condition === null && one.isDefault === false)).toBe(
      true,
    );
    expect(cleaned.edges.every((one) => one.branchKey !== null)).toBe(true);
    expect(changeGatewayKind(branch, gateway, 'Xor_Join').gateways[0]).toMatchObject({
      kind: 'Xor_Join',
      splitDeciderRole: null,
      splitDefaultBranchKey: null,
    });
  });

  it('AC-SPK-008/014 refuses self, duplicate and cyclic connections and rewires validly', () => {
    const first = addStartStep(emptyPlan(), stock);
    const second = addAfterNode(first, service, first.steps[0]?.key ?? '');
    const a = first.steps[0]?.key ?? '';
    const b = second.steps[1]?.key ?? '';
    expect(connect(second, a, a).violation?.code).toBe('SELF_EDGE');
    expect(connect(second, a, b).violation?.code).toBe('DUPLICATE_EDGE');
    expect(connect(second, b, a).violation?.code).toBe('CYCLE');
    const rewired = rewire(second, second.edges[0]?.key ?? '', 'from', b);
    expect(rewired.violation?.code).toBe('SELF_EDGE');
    const third = addStartStep(second, service);
    const moved = rewire(third, third.edges[0]?.key ?? '', 'to', third.steps[2]?.key ?? '');
    expect(moved.violation).toBeUndefined();
    expect(moved.plan.edges[0]?.to).toBe(third.steps[2]?.key);
  });

  it('AC-SPK-012/013 groups by readiness level with gateways counted and normalizes a plain plan', () => {
    let plan = addStartStep(emptyPlan(), stock);
    const start = plan.steps[0]?.key ?? '';
    plan = addAfterNode(plan, service, start);
    plan = addAfterNode(plan, stock, start);
    const gateway = addGateway(plan, 'And_Join');
    plan = { ...plan, gateways: gateway.gateways };
    const join = plan.gateways[0]?.key ?? '';
    for (const step of plan.steps.slice(1)) plan = connect(plan, step.key, join).plan;
    const end = addAfterNode(plan, service, join);
    const groups = readinessGroups(end);
    expect(groups.map((group) => group.level)).toEqual([0, 1, 2, 3]);
    expect(groups[0]?.keys).toEqual([start]);
    expect(new Set(groups[1]?.keys)).toEqual(
      new Set(end.steps.slice(1, 3).map((step) => step.key)),
    );
    expect(groups[2]?.keys).toEqual([join]);
    expect(isLinearPlan(end)).toBe(false);
    const linear = linearPlan([
      {
        module: 'Stock',
        executorRoles: ['Warehouse_Manager'],
        verifierRole: 'Planner',
        isOptional: false,
        options: {},
        details: {},
      },
      {
        module: 'Service',
        executorRoles: ['Mechanic'],
        verifierRole: 'Planner',
        isOptional: false,
        options: {},
        details: {},
      },
    ]);
    expect(
      linear.steps.every((step) => step.splitMode === 'AND' && step.nextUnlock === 'On_Submit'),
    ).toBe(true);
    expect(isLinearPlan(linear)).toBe(true);
    expect(isLinearPlan(normalize(linear))).toBe(true);
  });

  it('AC-REG-006 a preset builds a linear AND/On_Submit chain and a gateway plan is not offered Save as preset', () => {
    const linear = linearPlan([
      {
        module: 'Stock',
        executorRoles: ['Warehouse_Manager'],
        verifierRole: 'Planner',
        isOptional: false,
        options: {},
        details: {},
      },
      {
        module: 'Service',
        executorRoles: ['Mechanic'],
        verifierRole: 'Planner',
        isOptional: false,
        options: {},
        details: {},
      },
    ]);
    expect(linear.steps).toHaveLength(2);
    expect(linear.steps.every((step) => step.splitMode === 'AND' && step.joinMode === 'AND')).toBe(
      true,
    );
    expect(linear.steps.every((step) => step.nextUnlock === 'On_Submit')).toBe(true);
    expect(linear.edges[0]).toMatchObject({ branchKey: null, condition: null, isDefault: false });
    expect(isLinearPlan(linear)).toBe(true);
    expect(isLinearPlan(addGateway(linear, 'Xor_Split'))).toBe(false);
    const branched = addStartStep(addStartStep(emptyPlan(), stock), service);
    expect(isLinearPlan(branched)).toBe(false);
  });

  it('AC-SPK-015 validates gateway arity and structured conditions against the typed catalogue', () => {
    const start = addStartStep(emptyPlan(), stock);
    const gateway = addGateway(start, 'Xor_Split');
    const unconnected = { ...start, gateways: gateway.gateways };
    const arity = validatePlan(unconnected, fields).find((one) => one.code === 'GATEWAY_ARITY');
    expect(arity).toBeDefined();
    const withStep = addAfterNode(unconnected, service, start.steps[0]?.key ?? '');
    const twoBranches = addAfterNode(withStep, stock, start.steps[0]?.key ?? '');
    const gatewayKey = unconnected.gateways[0]?.key ?? '';
    let actual = connect(twoBranches, gatewayKey, twoBranches.steps[1]?.key ?? '').plan;
    actual = connect(actual, gatewayKey, twoBranches.steps[2]?.key ?? '').plan;
    const edge = actual.edges.find(
      (one) => one.from === gatewayKey && one.to === twoBranches.steps[1]?.key,
    );
    if (!edge) throw new Error('edge missing');
    const invalid = updateEdge(actual, edge.key, {
      branchKey: 'a',
      condition: { field: 'spk.priority', op: 'gte', value: 1 },
    });
    expect(validatePlan(invalid, fields).some((one) => one.code.startsWith('CONDITION_'))).toBe(
      true,
    );
    expect(removeNode(actual, actual.steps[1]?.key ?? '').steps).toHaveLength(2);
  });
});
