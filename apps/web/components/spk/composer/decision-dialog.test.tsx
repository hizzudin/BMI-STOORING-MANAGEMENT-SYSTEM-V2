import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WorkflowDecision } from '@bmi/shared';
import { DecisionDialog } from './DecisionDialog';

const decision: WorkflowDecision = {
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
      toKey: 'Step:4',
      toTitle: 'Pick parts',
      conditionResult: true,
      active: null,
      isDefault: true,
    },
    {
      branchKey: 'skip',
      toKey: 'Step:5',
      toTitle: 'Skip',
      conditionResult: false,
      active: null,
      isDefault: false,
    },
  ],
  allowedActions: ['decide'],
};
afterEach(cleanup);

describe('TASK-319 held-split DecisionDialog', () => {
  it('REQ-SPK-022 preselects only the default branch and sends the decide command with a key', async () => {
    const decideSplit = vi.fn(() => Promise.resolve({ ok: true as const, data: {} as never }));
    const onDecided = vi.fn();
    render(
      <DecisionDialog
        api={{ decideSplit }}
        spkId={7}
        decision={decision}
        onClose={vi.fn()}
        onDecided={onDecided}
      />,
    );
    const radios = screen.getAllByRole('radio') as HTMLInputElement[];
    expect(radios.map((radio) => radio.checked)).toEqual([true, false]);
    await waitFor(() => expect(decideSplit).not.toHaveBeenCalled());
    const button = screen.getByRole('button', { name: 'Decide…' });
    fireEvent.click(button);
    await waitFor(() => expect(decideSplit).toHaveBeenCalledTimes(1));
    expect(decideSplit.mock.calls[0]?.[0]).toBe(7);
    expect(decideSplit.mock.calls[0]?.[1]).toBe(9);
    expect(decideSplit.mock.calls[0]?.[2]).toEqual({ branchKeys: ['parts'] });
    await waitFor(() => expect(onDecided).toHaveBeenCalled());
  });
});
