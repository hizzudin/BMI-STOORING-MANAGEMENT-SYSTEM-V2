import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RuntimeWorkflow } from './RuntimeWorkflow';

const decision = {
  id: 9,
  ownerKind: 'Gateway',
  ownerId: 2,
  nodeTitle: 'Pick parts',
  mode: 'XOR',
  direction: 'Split',
  status: 'Held',
  deciderRole: 'Planner',
  defaultBranchKey: 'parts',
  decidedBy: null,
  decidedAt: null,
  source: null,
  activeBranchKeys: [],
  conditionSnapshot: null,
  branches: [
    {
      branchKey: 'parts',
      toKey: 'Step:2',
      toTitle: 'Pick parts',
      conditionResult: true,
      active: null,
      isDefault: true,
    },
  ],
  allowedActions: ['decide'],
} as const;
const spk = {
  id: 7,
  steps: [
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
  ],
  workflow: {
    gateways: [
      {
        id: 2,
        key: 'Gateway:2',
        kind: 'Xor_Split',
        status: 'Held',
        splitDeciderRole: 'Planner',
        splitDefaultBranchKey: 'parts',
      },
    ],
    edges: [
      {
        id: 1,
        fromKey: 'Step:1',
        toKey: 'Gateway:2',
        branchKey: null,
        condition: null,
        isDefault: false,
        active: true,
        conditionResult: null,
      },
      {
        id: 2,
        fromKey: 'Gateway:2',
        toKey: 'Step:2',
        branchKey: 'parts',
        condition: null,
        isDefault: true,
        active: false,
        conditionResult: true,
      },
    ],
    decisions: [decision],
    events: [],
  },
} as never;
afterEach(cleanup);

describe('TASK-319 runtime workflow', () => {
  it('AC-SPK-016/REQ-SPK-022 shows active edges and opens the held-split dialog only for a permitted decision', () => {
    const api = {
      decideSplit: vi.fn(() => Promise.resolve({ ok: true as const, data: {} as never })),
    };
    render(<RuntimeWorkflow spk={spk} api={api} />);
    expect(screen.getByRole('region', { name: 'Workflow runtime' })).toBeTruthy();
    expect(screen.getByText(/Inspect → XOR split gateway/)).toBeTruthy();
    expect(screen.getByText(/active/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Decide Pick parts' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});
