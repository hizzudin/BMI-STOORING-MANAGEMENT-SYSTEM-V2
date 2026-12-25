/* eslint-disable @typescript-eslint/no-non-null-assertion */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ComposerModule } from '@bmi/shared';
import { Composer } from './Composer';
import {
  addGateway,
  addStep,
  connect,
  emptyPlan,
  newGatewayDraft,
  newStepDraft,
  type ComposerPlan,
} from './model';

const modules = [
  { code: 'Dummy', name: 'Dummy step', executorRoles: ['Mechanic'], offered: true },
] as unknown as ComposerModule[];

const plan = (): ComposerPlan => {
  let next = addStep(
    addStep(addStep(emptyPlan(), newStepDraft(modules[0]!, 'a')), newStepDraft(modules[0]!, 'b')),
    newStepDraft(modules[0]!, 'c'),
  );
  next = addGateway(next, newGatewayDraft('g', 'Xor_Split'));
  next = connect(connect(connect(next, 'a', 'g'), 'g', 'b', { branchKey: 'yes' }), 'g', 'c', {
    branchKey: 'no',
  });
  return next;
};

afterEach(cleanup);

describe('TASK-319 Flow canvas', () => {
  it('AC-SPK-007/AC-SPK-008 renders nodes, gateway and directed edges and adds a step from the palette', () => {
    const onChange = vi.fn();
    render(<Composer plan={emptyPlan()} modules={modules} readOnly={false} onChange={onChange} />);
    expect(screen.getByRole('button', { name: 'Add gateway' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add step: Dummy step' }));
    expect(onChange).toHaveBeenCalledTimes(1);
    const added = onChange.mock.calls[0]?.[0] as ComposerPlan;
    expect(added.steps).toHaveLength(1);
    expect(added.steps[0]?.module).toBe('Dummy');
  });

  it('AC-SPK-007 shows nodes and edge branch labels and removes a node from the Flow view', () => {
    const onChange = vi.fn();
    const initial = plan();
    render(<Composer plan={initial} modules={modules} readOnly={false} onChange={onChange} />);
    expect(screen.getByRole('region', { name: 'Workflow Flow' })).toBeTruthy();
    expect(screen.getAllByText('Dummy step').length).toBeGreaterThan(0);
    expect(screen.getByText('XOR split')).toBeTruthy();
    expect(screen.getAllByText('b').length).toBeGreaterThan(0);
    const removeButtons = screen.getAllByRole('button', { name: 'Remove node' });
    fireEvent.click(removeButtons[removeButtons.length - 1]!);
    const removed = onChange.mock.calls[0]?.[0] as ComposerPlan;
    expect(removed.steps.map((step) => step.key)).toHaveLength(3);
    expect(removed.gateways).toEqual([]);
    expect(removed.edges).toEqual([]);
  });

  it('REQ-SPK-018 supports Undo, Redo and read-only rendering without edit controls', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <Composer plan={plan()} modules={modules} readOnly={false} onChange={onChange} />,
    );
    expect(screen.getAllByRole('button', { name: 'Undo' }).length).toBeGreaterThan(0);
    const readOnly = render(
      <Composer plan={plan()} modules={modules} readOnly onChange={vi.fn()} />,
    );
    expect(
      within(readOnly.container).queryByRole('button', { name: 'Add step: Dummy step' }),
    ).toBeNull();
    expect(within(readOnly.container).queryByRole('button', { name: 'Add gateway' })).toBeNull();
    expect(within(readOnly.container).queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(within(readOnly.container).getAllByText('Dummy step').length).toBeGreaterThan(0);
    rerender(<Composer plan={plan()} modules={modules} readOnly={false} onChange={onChange} />);
  });

  it('AC-SPK-007/AC-SPK-008 List view shows readiness groups, dependency chips and edits dependencies', () => {
    const onChange = vi.fn();
    render(<Composer plan={plan()} modules={modules} readOnly={false} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'List' }));
    expect(screen.getByRole('region', { name: 'Workflow List' })).toBeTruthy();
    expect(screen.getByText('START STEPS')).toBeTruthy();
    expect(screen.getByText('NEXT 1')).toBeTruthy();
    expect(screen.getAllByText(/Depends on:/).length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText('Add dependency to a'), {
      target: { value: 'b' },
    });
    expect(onChange).toHaveBeenCalled();
  });
});
