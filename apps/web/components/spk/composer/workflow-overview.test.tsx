import type { SpkDetail, WorkflowDecision } from '@bmi/shared';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SpksApi } from '../../../lib/spks-api';
import { WorkflowOverview, isNonLinearWorkflow } from './WorkflowOverview';

afterEach(cleanup);

const branch = (key: string, toKey: string, toTitle: string, isDefault = false) => ({
  branchKey: key,
  toKey,
  toTitle,
  conditionResult: false,
  active: null,
  isDefault,
});
const decision = (allowed: boolean): WorkflowDecision => ({
  id: 5,
  ownerKind: 'Gateway',
  ownerId: 1,
  nodeTitle: 'Pick parts',
  mode: 'XOR',
  direction: 'Split',
  status: 'Held',
  deciderRole: 'Planner',
  defaultBranchKey: 'b',
  decidedBy: null,
  decidedAt: null,
  source: null,
  activeBranchKeys: [],
  conditionSnapshot: { values: { 'spk.off_days': 3 }, missing: [] },
  branches: [branch('a', 'Step:2', 'Stock'), branch('b', 'Step:3', 'Service', true)],
  allowedActions: allowed ? ['decide'] : [],
});
const detail = (allowed = true): SpkDetail =>
  ({
    spk: { id: 9, status: 'In_Progress' },
    steps: [
      {
        id: 2,
        sequenceNo: 1,
        title: 'Stock',
        name: 'Dummy',
        status: 'Open',
        executorRoles: ['Mechanic'],
      },
      {
        id: 3,
        sequenceNo: 2,
        title: 'Service',
        name: 'Dummy',
        status: 'Locked',
        executorRoles: ['Mechanic'],
      },
    ],
    workflow: {
      gateways: [
        {
          id: 1,
          key: 'Gateway:1',
          kind: 'Xor_Split',
          status: 'Needs_Decision',
          splitDeciderRole: 'Planner',
          splitDefaultBranchKey: 'b',
        },
      ],
      edges: [
        {
          id: 10,
          fromKey: 'Gateway:1',
          toKey: 'Step:2',
          branchKey: 'a',
          condition: null,
          isDefault: false,
          active: null,
          conditionResult: false,
        },
        {
          id: 11,
          fromKey: 'Gateway:1',
          toKey: 'Step:3',
          branchKey: 'b',
          condition: null,
          isDefault: true,
          active: null,
          conditionResult: false,
        },
      ],
      decisions: [decision(allowed)],
      events: [],
    },
  }) as unknown as SpkDetail;

const api = (result: { ok: boolean; message?: string }) =>
  ({ decide: vi.fn(() => Promise.resolve(result)) }) as unknown as SpksApi;

describe('TASK-319 after-run workflow (DEC-199, AC-SPK-016/018/019)', () => {
  it('AC-SPK-016 renders the read-only DAG overview from SpkDetail.workflow with runtime status and no edit controls', () => {
    render(<WorkflowOverview detail={detail()} api={api({ ok: true })} onDecided={vi.fn()} />);
    expect(screen.getByRole('region', { name: 'Workflow overview' })).toBeTruthy();
    expect(screen.getByTestId('workflow-overview-flow')).toBeTruthy();
    expect(screen.getAllByText(/Needs_Decision/).length).toBeGreaterThan(0);
    expect(
      screen.queryByRole('button', {
        name: /Add step|Add gateway|Remove|Auto-layout|Save gateway/i,
      }),
    ).toBeNull();
    expect(screen.queryByRole('button', { name: /Undo|Redo|Connect to/i })).toBeNull();
  });

  it('AC-SPK-018 shows Decide only when allowed, preselects the default, confirms it and runs decideSplit through the API', async () => {
    const client = api({ ok: true });
    const onDecided = vi.fn();
    render(<WorkflowOverview detail={detail()} api={client} onDecided={onDecided} />);
    fireEvent.click(screen.getByRole('button', { name: 'Decide XOR split at Pick parts' }));
    const dialog = screen.getByRole('dialog', { name: 'Decide split' });
    expect(dialog).toBeTruthy();
    const defaultRadio = screen.getByRole('radio', { name: /b.*default/ }) as HTMLInputElement;
    expect(defaultRadio.checked).toBe(true);
    expect(screen.getByText(/Choose exactly one branch for an XOR split/)).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    });
    await waitFor(() => expect(client.decide).toHaveBeenCalled());
    expect(client.decide).toHaveBeenCalledWith(9, 5, { branchKeys: ['b'] }, expect.any(String));
    expect(onDecided).toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: 'Decide split' })).toBeNull();
  });

  it('AC-SPK-019 hides Decide without allowedActions and keeps the dialog open with the exact 409 message', async () => {
    const { unmount } = render(
      <WorkflowOverview detail={detail(false)} api={api({ ok: true })} onDecided={vi.fn()} />,
    );
    expect(screen.queryByRole('button', { name: /Decide/ })).toBeNull();
    unmount();
    render(
      <WorkflowOverview
        detail={detail()}
        api={api({ ok: false, message: 'already decided or superseded — reload' })}
        onDecided={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Decide XOR split at Pick parts' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    });
    expect((await screen.findByRole('alert')).textContent).toBe(
      'already decided or superseded — reload',
    );
    expect(screen.getByRole('dialog', { name: 'Decide split' })).toBeTruthy();
  });

  it('AC-SPK-017 keeps StepTracker for a legacy linear chain and selects the overview for a non-linear graph', () => {
    const workflow = {
      gateways: [],
      edges: [{ id: 1, fromKey: 'Step:1', toKey: 'Step:2' }],
      decisions: [],
      events: [],
    };
    const linear = {
      spk: { id: 1 },
      steps: [{ id: 1 }, { id: 2 }],
      workflow,
    } as unknown as SpkDetail;
    expect(isNonLinearWorkflow(linear)).toBe(false);
    expect(
      isNonLinearWorkflow({
        ...linear,
        workflow: { ...workflow, gateways: [{ id: 1 }] },
      } as unknown as SpkDetail),
    ).toBe(true);
    const legacy = {
      ...linear,
      workflow: { ...workflow, edges: [] },
    } as unknown as SpkDetail;
    expect(isNonLinearWorkflow(legacy)).toBe(false);
  });
});
