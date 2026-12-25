import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GatewayEditor } from './GatewayEditor';
import {
  addGateway,
  addStep,
  connect,
  emptyPlan,
  newGatewayDraft,
  newStepDraft,
  type ComposerPlan,
} from './model';

const module = {
  code: 'Dummy',
  name: 'Dummy step',
  executorRoles: ['Mechanic'],
  offered: true,
} as never;
const plan = (): ComposerPlan => {
  let value = addStep(
    addStep(addStep(emptyPlan(), newStepDraft(module, 'a')), newStepDraft(module, 'b')),
    newStepDraft(module, 'c'),
  );
  value = addGateway(value, newGatewayDraft('g'));
  return connect(connect(connect(value, 'a', 'g'), 'g', 'b'), 'g', 'c');
};

afterEach(cleanup);

describe('TASK-319 gateway editor', () => {
  it('AC-SPK-015 switches a join to XOR split and exposes decider/default branch', () => {
    const onChange = vi.fn();
    render(
      <GatewayEditor
        plan={plan()}
        gatewayKey="g"
        readOnly={false}
        onChange={onChange}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.queryByLabelText('Split decider role')).toBeNull();
    fireEvent.change(screen.getByLabelText('Gateway type'), { target: { value: 'Xor_Split' } });
    const next = onChange.mock.calls.at(-1)?.[0] as ComposerPlan;
    expect(next.gateways.find((item) => item.key === 'g')).toMatchObject({
      kind: 'Xor_Split',
      splitDeciderRole: 'Planner',
    });
    expect(next.edges.some((edge) => edge.branchKey !== null)).toBe(true);
  });

  it('AC-SPK-015 switching to AND split clears decider/default and conditions; close button works', () => {
    const onChange = vi.fn();
    const onClose = vi.fn();
    let value = plan();
    value = {
      ...value,
      gateways: value.gateways.map((g) => ({
        ...g,
        kind: 'Xor_Split' as const,
        splitDeciderRole: 'System_Admin' as const,
      })),
    };
    render(
      <GatewayEditor
        plan={value}
        gatewayKey="g"
        readOnly={false}
        onChange={onChange}
        onClose={onClose}
      />,
    );
    fireEvent.change(screen.getByLabelText('Gateway type'), { target: { value: 'And_Split' } });
    const next = onChange.mock.calls.at(-1)?.[0] as ComposerPlan;
    expect(next.gateways.find((item) => item.key === 'g')).toMatchObject({
      kind: 'And_Split',
      splitDeciderRole: null,
      splitDefaultBranchKey: null,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Close gateway editor' }));
    expect(onClose).toHaveBeenCalled();
  });
});
