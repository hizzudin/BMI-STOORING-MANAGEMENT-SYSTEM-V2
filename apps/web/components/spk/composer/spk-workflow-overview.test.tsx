// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { isLinearWorkflow, overviewPlan } from './SpkWorkflowOverview';

const steps = [
  {
    id: 25,
    name: 'Dummy step',
    title: 'Inspect',
    sequenceNo: 1,
    executorRoles: ['Mechanic'],
    status: 'Open',
    allowedActions: [],
    assignee: null,
    openedAt: null,
    submittedAt: null,
    verifiedAt: null,
    verifiedBy: null,
    selfVerified: false,
    returnCount: 0,
    returned: false,
    icon: null,
  },
  {
    id: 26,
    name: 'Dummy step',
    title: 'Repair',
    sequenceNo: 2,
    executorRoles: ['Mechanic'],
    status: 'Locked',
    allowedActions: [],
    assignee: null,
    openedAt: null,
    submittedAt: null,
    verifiedAt: null,
    verifiedBy: null,
    selfVerified: false,
    returnCount: 0,
    returned: false,
    icon: null,
  },
] as never;
const linear = {
  gateways: [],
  edges: [
    {
      id: 1,
      fromKey: 'Step:25',
      toKey: 'Step:26',
      branchKey: null,
      condition: null,
      isDefault: false,
      active: true,
      conditionResult: null,
    },
  ],
  decisions: [],
  events: [],
} as never;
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
      fromKey: 'Step:25',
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
      toKey: 'Step:26',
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
  it('maps SpkDetailStep assignment ids to canonical Step:<id> keys and keeps legacy linear on StepTracker', () => {
    expect(isLinearWorkflow(steps, linear)).toBe(true);
    expect(isLinearWorkflow(steps, graph)).toBe(false);
    const plan = overviewPlan(steps, linear);
    expect(plan.steps.map((step) => step.key)).toEqual(['Step:25', 'Step:26']);
    expect(plan.edges).toHaveLength(1);
    const dag = overviewPlan(steps, graph);
    expect(dag.gateways).toHaveLength(1);
    expect(dag.edges).toHaveLength(2);
  });
});
