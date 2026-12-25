import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConditionFieldOption } from '@bmi/shared';
import { ConditionEditor } from './ConditionEditor';
import { addStep, connect, emptyPlan, newStepDraft, type ComposerPlan } from './model';

const module = {
  code: 'Dummy',
  name: 'Dummy step',
  executorRoles: ['Mechanic'],
  offered: true,
} as never;
const fields: ConditionFieldOption[] = [
  {
    key: 'spk.priority',
    label: 'Priority',
    type: 'enum',
    provider: 'spk',
    enumValues: ['Low', 'High'],
  },
  { key: 'vehicle.odometer', label: 'Odometer', type: 'integer', provider: 'vehicle', unit: 'km' },
];
const linked = (): ComposerPlan => {
  let plan = addStep(addStep(emptyPlan(), newStepDraft(module, 'a')), newStepDraft(module, 'b'));
  plan = connect(plan, 'a', 'b');
  return plan;
};
function Harness({
  initial,
  onChange,
}: {
  initial: ComposerPlan;
  onChange: (plan: ComposerPlan) => void;
}) {
  const [plan, setPlan] = useState(initial);
  return (
    <ConditionEditor
      plan={plan}
      edgeKey={plan.edges[0]!.key}
      catalogue={fields}
      readOnly={false}
      onChange={(next) => {
        onChange(next);
        setPlan(next);
      }}
      onClose={vi.fn()}
    />
  );
}
afterEach(cleanup);

describe('TASK-319 structured condition editor', () => {
  it('AC-SPK-016 adds and edits a typed leaf against the provided catalogue only', () => {
    const onChange = vi.fn();
    const plan = linked();
    render(<Harness initial={plan} onChange={onChange} />);
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add condition' }));
    let next = onChange.mock.calls.at(-1)?.[0] as ComposerPlan;
    expect(next.edges[0]?.condition).toEqual({ field: 'spk.priority', op: 'eq', value: 'Low' });
    expect(screen.getByLabelText('Condition field')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Condition field'), {
      target: { value: 'vehicle.odometer' },
    });
    next = onChange.mock.calls.at(-1)?.[0] as ComposerPlan;
    expect(next.edges[0]?.condition).toEqual({ field: 'vehicle.odometer', op: 'eq', value: 0 });
  });

  it('AC-SPK-016 supports wrapping a leaf into an all-group and negating it', () => {
    const onChange = vi.fn();
    let plan = linked();
    plan = {
      ...plan,
      edges: [{ ...plan.edges[0]!, condition: { field: 'spk.priority', op: 'eq', value: 'High' } }],
    };
    render(<Harness initial={plan} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Group all' }));
    expect((onChange.mock.calls.at(-1)?.[0] as ComposerPlan).edges[0]?.condition).toEqual({
      all: [{ field: 'spk.priority', op: 'eq', value: 'High' }],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Negate' }));
    expect((onChange.mock.calls.at(-1)?.[0] as ComposerPlan).edges[0]?.condition).toEqual({
      not: { all: [{ field: 'spk.priority', op: 'eq', value: 'High' }] },
    });
  });
});
/* eslint-disable @typescript-eslint/no-non-null-assertion */
