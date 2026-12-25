// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { isLinearWorkflow, overviewPlan } from './SpkWorkflowOverview';

const steps = [
  {
    key: 'Step:1',
    module: 'Dummy',
    title: 'Inspect',
    sequenceNo: 1,
    executorRoles: ['Mechanic'],
    verifierRole: 'Planner',
    isOptional: false,
    options: {},
    details: {},
  },
  {
    key: 'Step:2',
    module: 'Dummy',
    title: 'Repair',
    sequenceNo: 2,
    executorRoles: ['Mechanic'],
    verifierRole: 'Planner',
    isOptional: false,
    options: {},
    details: {},
  },
] as never;
const linear = { gateways: [], edges: [], decisions: [], events: [] } as never;
const graph = {
  gateways: [
    {
      id: 1,
      key: 'Gateway:1',
      kind: 'Xor_Split',
      status: 'Held',
      splitDeciderRole: 'Planner',
      splitDefaultBranchKey: null,
    },
  ],
  edges: [
    {
      id: 1,
      fromKey: 'Step:1',
      toKey: 'Gateway:1',
      branchKey: null,
      condition: null,
      isDefault: false,
      active: true,
      conditionResult: null,
    },
    {
      id: 2,
      fromKey: 'Gateway:1',
      toKey: 'Step:2',
      branchKey: 'yes',
      condition: null,
      isDefault: false,
      active: null,
      conditionResult: null,
    },
  ],
  decisions: [],
  events: [],
} as never;

describe('TASK-319 DEC-199 overview plan', () => {
  it('keeps the legacy linear SPK on StepTracker and maps a non-linear graph to composer vocabulary', () => {
    expect(isLinearWorkflow(steps, linear)).toBe(true);
    expect(isLinearWorkflow(steps, graph)).toBe(false);
    const plan = overviewPlan(steps, graph);
    expect(plan.gateways).toHaveLength(1);
    expect(plan.edges).toHaveLength(2);
    expect(plan.steps.map((step) => step.key)).toEqual(['Step:1', 'Step:2']);
  });
});
