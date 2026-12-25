/* eslint-disable @typescript-eslint/no-non-null-assertion */
import { describe, expect, it } from 'vitest';
import { emptyPlan, toPlanPayload } from './model';
import { isLinearPlan, linearPresetPlan } from './create-spk-plan';

const modules = [
  { code: 'Dummy', name: 'Dummy step', executorRoles: ['Mechanic'], offered: true },
] as never;
const preset = {
  id: 1,
  name: 'Aki',
  version: 1,
  status: 'Active',
  category: 'Corrective',
  requiresDowntime: true,
  steps: [
    {
      sequenceNo: 1,
      module: 'Dummy',
      executorRoles: ['Mechanic'],
      verifierRole: 'Planner',
      isOptional: false,
      options: {},
      details: {},
    },
    {
      sequenceNo: 2,
      module: 'Dummy',
      executorRoles: ['Mechanic'],
      verifierRole: 'Planner',
      isOptional: false,
      options: {},
      details: {},
    },
  ],
} as never;

describe('TASK-319 CreateSPK plan adapter', () => {
  it('REQ-SPK-019/AC-REG-006 applies a preset as a linear AND chain with plain edges', () => {
    const plan = linearPresetPlan(preset, modules);
    expect(plan.steps).toHaveLength(2);
    expect(plan.gateways).toEqual([]);
    expect(plan.edges).toHaveLength(1);
    expect(plan.edges[0]).toMatchObject({ branchKey: null, condition: null, isDefault: false });
    expect(plan.steps.map((step) => [step.joinMode, step.splitMode, step.nextUnlock])).toEqual([
      ['AND', 'AND', 'On_Submit'],
      ['AND', 'AND', 'On_Submit'],
    ]);
    expect(isLinearPlan(plan)).toBe(true);
    expect(toPlanPayload(plan).steps[0]).toMatchObject({
      key: plan.steps[0]?.key,
      module: 'Dummy',
    });
  });

  it('REQ-SPK-019 rejects gateways, branches and multiple starts from Save as preset', () => {
    const linear = linearPresetPlan(preset, modules);
    expect(isLinearPlan(linear)).toBe(true);
    expect(isLinearPlan(emptyPlan())).toBe(true);
    const branched = { ...linear, edges: [{ ...linear.edges[0]!, branchKey: 'a' }] };
    expect(isLinearPlan(branched)).toBe(false);
    const gateway = {
      ...linear,
      gateways: [
        {
          key: 'g',
          kind: 'And_Join' as const,
          splitDeciderRole: null,
          splitDefaultBranchKey: null,
        },
      ],
    };
    expect(isLinearPlan(gateway)).toBe(false);
    const multiStart = {
      ...linear,
      steps: [linear.steps[0]!, linear.steps[1]!],
      edges: [],
    };
    expect(isLinearPlan(multiStart)).toBe(false);
  });
});
