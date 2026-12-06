import type { ComposerModule, ComposerStep } from '@bmi/shared';
import { composerChecks } from '@bmi/shared';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChecksPanel } from './ChecksPanel';
import { ModulePalette } from './ModulePalette';
import { newStep, StepComposer } from './StepComposer';

afterEach(cleanup);

const moduleOf = (code: string, change: Partial<ComposerModule> = {}): ComposerModule => ({
  code,
  name: `${code} step`,
  uiComponent: `${code}Step`,
  configSchema: null,
  creationSchema: null,
  executorRoles: ['Mechanic', 'Field_Coordinator'],
  costKind: 'None',
  tracksWorkTime: true,
  isActive: true,
  sortOrder: 0,
  icon: null,
  offered: true,
  ...change,
});

const fieldsModule = moduleOf('Fields', {
  icon: 'wrench',
  configSchema: {
    fields: [
      { key: 'hours', label: 'Hours', type: 'number', required: false },
      { key: 'side', label: 'Side', type: 'select', required: false, options: ['Left', 'Right'] },
    ],
  },
  creationSchema: {
    required: true,
    lists: [],
    fields: [
      { key: 'what', label: 'What to do', type: 'text', required: true },
      { key: 'urgent', label: 'Urgent', type: 'boolean', required: false },
    ],
  },
});
const alpha = moduleOf('Alpha');
const retired = moduleOf('Retired', { offered: false });
const MODULES = [alpha, fieldsModule, retired];

/** The composer and its palette, as Create SPK lays them out, with the steps held here. */
function Harness({
  initial = [],
  readOnly = false,
  modules = MODULES,
  onChange,
}: {
  initial?: ComposerStep[];
  readOnly?: boolean;
  modules?: ComposerModule[];
  onChange?: (steps: ComposerStep[]) => void;
}) {
  const [steps, setSteps] = useState(initial);
  const change = (next: ComposerStep[]) => {
    setSteps(next);
    onChange?.(next);
  };
  return (
    <>
      <StepComposer steps={steps} modules={modules} readOnly={readOnly} onChange={change} />
      <ModulePalette
        modules={modules}
        readOnly={readOnly}
        onAdd={(module) => change([...steps, newStep(module)])}
      />
      <ChecksPanel checks={composerChecks({ vehicleInactive: false, steps, modules })} />
    </>
  );
}

const steps = () => within(screen.getByRole('list', { name: 'Steps' })).queryAllByRole('listitem');
const nth = (index: number) => steps()[index] as HTMLElement;
const press = async (element: HTMLElement) => {
  await act(async () => {
    fireEvent.click(element);
  });
};
const add = (name: string) => press(screen.getByRole('button', { name: `Add step: ${name}` }));
const names = () => steps().map((item) => within(item).getByTestId('step-name').textContent);

describe('TASK-207 the step composer (REQ-SPK-017, REQ-REG-001, AC-REG-004)', () => {
  it('REQ-REG-001 Add step: <module> adds at the end and focuses its heading', async () => {
    render(<Harness />);
    await add('Alpha step');
    await add('Fields step');
    expect(names()).toEqual(['Alpha step', 'Fields step']);
    expect(document.activeElement?.textContent).toBe('Fields step');
    expect(within(nth(1)).getByText('2')).toBeTruthy();
  });

  it('REQ-REG-001 newStep: every role of the module, verified by the Planner, not optional, empty values', () => {
    expect(newStep(fieldsModule)).toEqual({
      module: 'Fields',
      executorRoles: ['Mechanic', 'Field_Coordinator'],
      verifierRole: 'Planner',
      isOptional: false,
      options: {},
      details: {},
    });
  });

  it('AC-REG-004 Move up and Move down renumber and keep the details', async () => {
    render(<Harness initial={[newStep(alpha), newStep(fieldsModule)]} />);
    fireEvent.change(within(nth(1)).getByLabelText('What to do'), {
      target: { value: 'Bleed' },
    });
    await press(within(nth(1)).getByRole('button', { name: 'Move step up' }));
    expect(names()).toEqual(['Fields step', 'Alpha step']);
    expect((within(nth(0)).getByLabelText('What to do') as HTMLInputElement).value).toBe('Bleed');
    expect(within(nth(0)).getByText('1')).toBeTruthy();
    // Focus moves to Move down when Move up disables on the first step.
    expect(document.activeElement).toBe(
      within(nth(0)).getByRole('button', { name: 'Move step down' }),
    );
    await press(within(nth(0)).getByRole('button', { name: 'Move step down' }));
    expect(names()).toEqual(['Alpha step', 'Fields step']);
  });

  it('a drop on a zone inserts at that place; dragging a card reorders', async () => {
    render(<Harness initial={[newStep(alpha), newStep(fieldsModule)]} />);
    const data = new Map<string, string>();
    const dataTransfer = {
      setData: (type: string, value: string) => data.set(type, value),
      getData: (type: string) => data.get(type) ?? '',
      effectAllowed: 'all',
      dropEffect: 'move',
    };
    const paletteRow = screen
      .getByRole('button', { name: 'Add step: Fields step' })
      .closest('[draggable="true"]') as HTMLElement;
    fireEvent.dragStart(paletteRow, { dataTransfer });
    fireEvent.dragEnter(screen.getByRole('list', { name: 'Steps' }), { dataTransfer });
    const zones = screen.getAllByTestId('drop-zone');
    expect(zones).toHaveLength(3);
    await act(async () => {
      fireEvent.drop(zones[1] as HTMLElement, { dataTransfer });
    });
    expect(names()).toEqual(['Alpha step', 'Fields step', 'Fields step']);
    expect(screen.queryAllByTestId('drop-zone')).toHaveLength(0);

    data.clear();
    fireEvent.dragStart(within(nth(0)).getByTestId('drag-handle'), { dataTransfer });
    await act(async () => {
      fireEvent.drop(screen.getAllByTestId('drop-zone')[3] as HTMLElement, { dataTransfer });
    });
    expect(names()).toEqual(['Fields step', 'Fields step', 'Alpha step']);
  });

  it('S8 removing the only step focuses the palette; drop zones are hidden from screen readers', async () => {
    render(<Harness initial={[newStep(alpha)]} />);
    await press(within(nth(0)).getByRole('button', { name: 'Remove step' }));
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Add step: Alpha step' }),
    );
    fireEvent.dragEnter(screen.getByRole('list', { name: 'Steps' }));
    expect(screen.getByTestId('drop-zone').getAttribute('aria-hidden')).toBe('true');
  });

  it('a cancelled drag puts the drop zones away', async () => {
    render(<Harness initial={[newStep(alpha), newStep(fieldsModule)]} />);
    const handle = within(nth(0)).getByTestId('drag-handle');
    fireEvent.dragStart(handle, {
      dataTransfer: { setData: () => undefined, effectAllowed: 'all' },
    });
    expect(screen.getAllByTestId('drop-zone')).toHaveLength(3);
    fireEvent.dragEnd(handle);
    expect(screen.queryAllByTestId('drop-zone')).toHaveLength(0);
  });

  it('DEC-161 the whole step row drags; the dragged card and the zone under the pointer show it', async () => {
    render(<Harness initial={[newStep(alpha), newStep(fieldsModule)]} />);
    const data = new Map<string, string>();
    const dataTransfer = {
      setData: (type: string, value: string) => data.set(type, value),
      getData: (type: string) => data.get(type) ?? '',
      effectAllowed: 'all',
      dropEffect: 'move',
      setDragImage: () => undefined,
    };
    const row = within(nth(0)).getByTestId('step-row');
    expect(row.getAttribute('draggable')).toBe('true');
    fireEvent.dragStart(row, { dataTransfer });
    expect(nth(0).classList.contains('is-dragging')).toBe(true);
    const zones = screen.getAllByTestId('drop-zone');
    expect(zones).toHaveLength(3);
    fireEvent.dragEnter(zones[2] as HTMLElement, { dataTransfer });
    expect(zones[2]?.classList.contains('is-over')).toBe(true);
    fireEvent.dragLeave(zones[2] as HTMLElement, { dataTransfer });
    expect(zones[2]?.classList.contains('is-over')).toBe(false);
    await act(async () => {
      fireEvent.drop(zones[2] as HTMLElement, { dataTransfer });
    });
    expect(names()).toEqual(['Fields step', 'Alpha step']);
    expect(nth(1).classList.contains('is-dragging')).toBe(false);
    // The moved step settles into its new place.
    expect(nth(1).classList.contains('is-new')).toBe(true);
  });

  it('DEC-161 a palette row shows the drop zones as soon as it starts to drag', async () => {
    render(<Harness initial={[newStep(alpha)]} />);
    const dataTransfer = {
      setData: () => undefined,
      getData: () => '',
      effectAllowed: 'all',
      types: ['application/x-bmi-module'],
    };
    const paletteRow = screen
      .getByRole('button', { name: 'Add step: Fields step' })
      .closest('[draggable="true"]') as HTMLElement;
    fireEvent.dragStart(paletteRow, { dataTransfer });
    expect(paletteRow.classList.contains('is-dragging')).toBe(true);
    expect(screen.getAllByTestId('drop-zone')).toHaveLength(2);
    fireEvent.dragEnd(paletteRow);
    expect(paletteRow.classList.contains('is-dragging')).toBe(false);
    expect(screen.queryAllByTestId('drop-zone')).toHaveLength(0);
  });

  it('DEC-161 a step added from the palette settles in', async () => {
    render(<Harness />);
    await add('Alpha step');
    expect(nth(0).classList.contains('is-new')).toBe(true);
  });

  it('Remove removes at once and focuses the next Remove', async () => {
    render(<Harness initial={[newStep(alpha), newStep(fieldsModule), newStep(alpha)]} />);
    await press(within(nth(0)).getByRole('button', { name: 'Remove step' }));
    expect(names()).toEqual(['Fields step', 'Alpha step']);
    expect(document.activeElement).toBe(
      within(nth(0)).getByRole('button', { name: 'Remove step' }),
    );
  });

  it('aria-live announces add, move and remove', async () => {
    render(<Harness />);
    const live = screen.getByTestId('composer-live');
    expect(live.getAttribute('aria-live')).toBe('polite');
    await add('Alpha step');
    expect(live.textContent).toBe('Alpha step added as step 1.');
    await add('Fields step');
    await press(within(nth(1)).getByRole('button', { name: 'Move step up' }));
    expect(live.textContent).toBe('Fields step moved to step 1 of 2.');
    await press(within(nth(0)).getByRole('button', { name: 'Remove step' }));
    expect(live.textContent).toBe('Step 1 removed.');
  });

  it('the executor roles fieldset toggles; Verified by and Optional change the step', async () => {
    const onChange = vi.fn();
    render(<Harness initial={[newStep(fieldsModule)]} onChange={onChange} />);
    const roles = screen.getByRole('group', { name: 'Executor roles' });
    expect(roles.tagName).toBe('FIELDSET');
    const mechanic = within(roles).getByRole('checkbox', { name: 'Mechanic' }) as HTMLInputElement;
    expect(mechanic.checked).toBe(true);
    // DEC-159 (4): the summary row names the chosen roles, as on the artboard.
    expect(screen.getByTestId('step-roles').textContent).toBe('MechanicField Coordinator');
    await press(mechanic);
    expect(onChange).toHaveBeenLastCalledWith([
      expect.objectContaining({ executorRoles: ['Field_Coordinator'] }),
    ]);
    expect(screen.getByTestId('step-roles').textContent).toBe('Field Coordinator');
    fireEvent.change(screen.getByLabelText('Verified by'), { target: { value: 'System_Admin' } });
    expect(onChange).toHaveBeenLastCalledWith([
      expect.objectContaining({ verifierRole: 'System_Admin' }),
    ]);
    fireEvent.click(screen.getByLabelText('Optional'));
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ isOptional: true })]);
  });

  it('fields render by type; "12,5" in a number field is 12.5', () => {
    const onChange = vi.fn();
    render(<Harness initial={[newStep(fieldsModule)]} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Hours'), { target: { value: '12,5' } });
    expect(onChange).toHaveBeenLastCalledWith([
      expect.objectContaining({ options: { hours: 12.5 } }),
    ]);
    expect((screen.getByLabelText('Hours') as HTMLInputElement).value).toBe('12,5');
    fireEvent.change(screen.getByLabelText('Side'), { target: { value: 'Right' } });
    expect(onChange).toHaveBeenLastCalledWith([
      expect.objectContaining({ options: { hours: 12.5, side: 'Right' } }),
    ]);
    fireEvent.click(screen.getByLabelText('Urgent'));
    expect(onChange).toHaveBeenLastCalledWith([
      expect.objectContaining({ details: { urgent: true } }),
    ]);
  });

  it('Checks live: one row per check, the error rows marked', async () => {
    render(<Harness />);
    const checks = screen.getByRole('region', { name: 'Checks' });
    expect(within(checks).getByText('Add at least one step before submitting.')).toBeTruthy();
    await add('Fields step');
    expect(within(checks).getByText('At least one step')).toBeTruthy();
    expect(within(checks).getByText('Step 1 needs its details.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('What to do'), { target: { value: 'Bleed' } });
    expect(within(checks).getByText('Every step has its details')).toBeTruthy();
  });

  it('the palette lists only offered modules; a saved step of a module no longer offered renders', () => {
    render(<Harness initial={[newStep(retired)]} />);
    expect(screen.queryByRole('button', { name: 'Add step: Retired step' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Add step: Alpha step' })).toBeTruthy();
    expect(names()).toEqual(['Retired step']);
  });

  it('an unknown icon falls back to grid', () => {
    const odd = moduleOf('Odd', { icon: 'no-such-icon' });
    render(<Harness initial={[newStep(odd)]} modules={[odd]} />);
    expect(screen.getAllByTestId('module-icon-grid').length).toBe(2);
  });

  it('a read-only SPK shows its steps read only', () => {
    render(<Harness initial={[newStep(fieldsModule)]} readOnly />);
    expect(names()).toEqual(['Fields step']);
    expect(screen.queryByRole('button', { name: 'Remove step' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Add step/ })).toBeNull();
    expect((screen.getByLabelText('What to do') as HTMLInputElement).disabled).toBe(true);
  });
});
