import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ComposerModule } from '@bmi/shared';
import { StepDetailOverlay } from './StepDetailOverlay';
import {
  addStep,
  connect,
  emptyPlan,
  newStepDraft,
  setSplitMode,
  type ComposerPlan,
} from './model';

const modules = [
  { code: 'Dummy', name: 'Dummy step', executorRoles: ['Mechanic'], offered: true },
] as unknown as ComposerModule[];

const splitPlan = (): ComposerPlan => {
  let plan = addStep(
    addStep(addStep(emptyPlan(), newStepDraft(modules[0]!, 'a')), newStepDraft(modules[0]!, 'b')),
    newStepDraft(modules[0]!, 'c'),
  );
  plan = connect(connect(plan, 'a', 'b'), 'a', 'c');
  return setSplitMode(plan, 'a', 'XOR');
};

afterEach(cleanup);

describe('TASK-319 step detail overlay', () => {
  it('AC-SPK-014 edits title, instructions and next unlock through the dialog', () => {
    const onChange = vi.fn();
    render(
      <StepDetailOverlay
        plan={splitPlan()}
        stepKey="a"
        modules={modules}
        readOnly={false}
        onChange={onChange}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Step title'), { target: { value: 'Inspect brakes' } });
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        steps: expect.arrayContaining([
          expect.objectContaining({ key: 'a', title: 'Inspect brakes' }),
        ]),
      }),
    );
    fireEvent.change(screen.getByLabelText('Next unlock'), { target: { value: 'After_Verified' } });
    expect(
      (onChange.mock.calls.at(-1)?.[0] as ComposerPlan).steps.find((step) => step.key === 'a')
        ?.nextUnlock,
    ).toBe('After_Verified');
  });

  it('AC-SPK-015 shows join/split selectors only for branching nodes and switches the split decider to the default', () => {
    const onChange = vi.fn();
    render(
      <StepDetailOverlay
        plan={splitPlan()}
        stepKey="a"
        modules={modules}
        readOnly={false}
        onChange={onChange}
        onClose={vi.fn()}
      />,
    );
    expect(screen.queryByLabelText('Join mode')).toBeNull();
    fireEvent.change(screen.getByLabelText('Split mode'), { target: { value: 'AND' } });
    const next = onChange.mock.calls.at(-1)?.[0] as ComposerPlan;
    expect(next.steps.find((step) => step.key === 'a')).toMatchObject({
      splitMode: 'AND',
      splitDeciderRole: null,
    });
    expect(next.edges.every((edge) => edge.condition === null && !edge.isDefault)).toBe(true);
  });

  it('read-only opens the dialog without editable inputs and Close calls onClose', () => {
    const onClose = vi.fn();
    render(
      <StepDetailOverlay
        plan={splitPlan()}
        stepKey="a"
        modules={modules}
        readOnly
        onChange={vi.fn()}
        onClose={onClose}
      />,
    );
    expect(screen.getByRole('dialog').getAttribute('aria-modal')).toBe('true');
    expect((screen.getByLabelText('Step title') as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Close step details' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
/* eslint-disable @typescript-eslint/no-non-null-assertion */
