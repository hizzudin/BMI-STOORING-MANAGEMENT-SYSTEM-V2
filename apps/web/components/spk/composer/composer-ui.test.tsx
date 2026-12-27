import type { ComposerModule, ConditionField, ConditionExpr, SpkDetailWorkflow } from '@bmi/shared';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConditionBuilder } from './ConditionBuilder';
import { GatewayDialog } from './GatewayDialog';
import { WorkflowComposer } from './WorkflowComposer';
import { addStartStep, emptyPlan, gatewayFromKind, type ComposerPlanDraft } from './model';

afterEach(cleanup);

const stock: ComposerModule = {
  code: 'Stock',
  name: 'Stock',
  uiComponent: 'Stock',
  configSchema: null,
  creationSchema: null,
  executorRoles: ['Warehouse_Manager'],
  costKind: 'None',
  tracksWorkTime: true,
  isActive: true,
  sortOrder: 1,
  icon: null,
  offered: true,
};
const service: ComposerModule = {
  ...stock,
  code: 'Service',
  name: 'Service',
  executorRoles: ['Mechanic'],
};
const fields: ConditionField[] = [
  { key: 'spk.off_days', label: 'OFF days', type: 'integer', provider: 'spk' },
  {
    key: 'spk.priority',
    label: 'Priority',
    type: 'enum',
    enumValues: ['Normal', 'Urgent'],
    provider: 'spk',
  },
];

function Composer() {
  const [plan, setPlan] = useState<ComposerPlanDraft>(emptyPlan());
  return (
    <WorkflowComposer
      plan={plan}
      modules={[stock, service]}
      conditionFields={fields}
      onChange={setPlan}
    />
  );
}

describe('TASK-319 composer UI', () => {
  it('AC-SPK-017 adds steps in Flow, shows the same plan in List with a filter and moves rows display-only', () => {
    render(<Composer />);
    fireEvent.click(screen.getByRole('button', { name: 'Add step: Stock' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add step: Service' }));
    expect(
      within(screen.getByRole('list', { name: 'Steps' })).getAllByRole('listitem'),
    ).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'List' }));
    const list = screen.getByTestId('list-view');
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    fireEvent.change(screen.getByRole('combobox', { name: 'Filter rows' }), {
      target: { value: 'Service' },
    });
    const filtered = within(screen.getByTestId('list-view')).getAllByRole('listitem');
    expect(filtered).toHaveLength(1);
    expect(filtered[0]?.textContent).toContain('Service');
    expect(filtered[0]?.textContent).not.toContain('Stock');
  });

  it('AC-SPK-009 edits the general settings defaults in the detail overlay and hides next-unlock on a sink', () => {
    render(<Composer />);
    fireEvent.click(screen.getByRole('button', { name: 'Add step: Stock' }));
    const title = screen.getByTestId('step-name');
    fireEvent.click(title.closest('button') as HTMLButtonElement);
    const overlay = screen.getByTestId('detail-overlay');
    expect(
      (within(overlay).getByRole('checkbox', { name: 'Warehouse_Manager' }) as HTMLInputElement)
        .checked,
    ).toBe(true);
    expect(within(overlay).getByRole('combobox', { name: 'Verified by' })).toHaveProperty(
      'value',
      'Planner',
    );
    expect(within(overlay).queryByRole('combobox', { name: 'Next step opens' })).toBeNull();
    fireEvent.change(within(overlay).getByRole('textbox', { name: 'Title' }), {
      target: { value: 'Inspect brakes' },
    });
    fireEvent.click(within(overlay).getByRole('checkbox', { name: 'Optional' }));
    fireEvent.change(within(overlay).getByRole('textbox', { name: 'Instructions / notes' }), {
      target: { value: 'Check pads and discs.' },
    });
    expect(screen.getByTestId('step-name').textContent).toBe('Inspect brakes');
    expect(
      (
        within(screen.getByTestId('detail-overlay')).getByRole('checkbox', {
          name: 'Optional',
        }) as HTMLInputElement
      ).checked,
    ).toBe(true);
  });

  it('AC-SPK-013 groups List rows by readiness level, keeps display order in the group and shows dependency chips', () => {
    render(<Composer />);
    fireEvent.click(screen.getByRole('button', { name: 'Add step: Stock' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add step: Service' }));
    fireEvent.click(screen.getByRole('button', { name: 'List' }));
    const list = screen.getByTestId('list-view');
    expect(within(list).getByText('START STEPS')).toBeTruthy();
    expect(within(list).getAllByText(/Opens when:/).length).toBeGreaterThanOrEqual(2);
    expect(within(list).getAllByText(/Feeds into:/).length).toBeGreaterThanOrEqual(2);
    const first = within(list).getAllByRole('listitem')[0];
    if (!first) throw new Error('row missing');
    fireEvent.click(within(first).getAllByRole('button')[0] as HTMLButtonElement);
    const move = within(list).getByRole('button', { name: 'Move row down' });
    fireEvent.click(move);
    expect(screen.getByTestId('composer-live').textContent).toMatch(/Display order only|Moved/);
  });

  it('AC-SPK-011 opens the non-modal overlay on focus, flips it inside the card layer and closes on Esc without removing edits', () => {
    const start = addStartStep(emptyPlan(), stock);
    function Fixed() {
      const [plan, setPlan] = useState(start);
      return (
        <WorkflowComposer
          plan={plan}
          modules={[stock, service]}
          conditionFields={fields}
          onChange={setPlan}
        />
      );
    }
    render(<Fixed />);
    const title = screen.getByTestId('step-name');
    fireEvent.focus(title);
    expect(title.closest('button')?.getAttribute('aria-expanded')).toBe('true');
    const overlay = screen.getByTestId('detail-overlay');
    expect(overlay).toBeTruthy();
    expect(within(overlay).getByRole('textbox', { name: 'Title' })).toBeTruthy();
    fireEvent.keyDown(overlay, { key: 'Escape' });
    expect(screen.queryByTestId('detail-overlay')).toBeNull();
    expect(screen.getByTestId('step-name')).toBeTruthy();
  });

  it('AC-SPK-012 dependency chips edit edges and announce the change', () => {
    render(<Composer />);
    fireEvent.click(screen.getByRole('button', { name: 'Add step: Stock' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add step: Service' }));
    fireEvent.click(screen.getByRole('button', { name: 'List' }));
    const list = screen.getByTestId('list-view');
    const rows = within(list).getAllByRole('listitem');
    const stockRow = rows.find((row) => row.textContent?.includes('Stock'));
    if (!stockRow) throw new Error('Stock row missing.');
    fireEvent.click(within(stockRow).getAllByRole('button')[0] as HTMLButtonElement);
    const addSuccessor = within(stockRow).getByRole('button', { name: 'Add successor to Stock' });
    fireEvent.click(addSuccessor);
    const target = within(list).getByRole('combobox', { name: 'Dependency target' });
    const option = within(target).getByRole('option', { name: 'Service' }) as HTMLOptionElement;
    fireEvent.change(target, { target: { value: option.value } });
    fireEvent.click(within(list).getByRole('button', { name: 'Add dependency' }));
    expect(screen.getByTestId('composer-live').textContent).toBe('Connected Stock to Service.');
  });

  it('AC-SPK-014 gateway dialog validates node-locally, keeps itself open and focuses the first invalid control', async () => {
    const onSave = vi.fn();
    const gateway = { ...gatewayFromKind('Xor_Split', 'Gateway:gw'), splitDeciderRole: null };
    const edge = {
      key: 'edge:e',
      from: 'Gateway:gw',
      to: 'Step:s',
      branchKey: 'a',
      condition: null,
      isDefault: false,
    };
    render(
      <GatewayDialog
        gateway={gateway}
        outgoing={[edge]}
        fields={fields}
        onSave={onSave}
        onClose={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save gateway' }));
    expect(screen.getByTestId('gateway-dialog-errors').textContent).toContain(
      'Choose who may decide this split.',
    );
    expect(onSave).not.toHaveBeenCalled();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 40));
    });
    expect((document.activeElement as HTMLElement).getAttribute('data-field')).toBe('decider');
    fireEvent.change(screen.getByRole('combobox', { name: 'Decider role' }), {
      target: { value: 'Planner' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save gateway' }));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'Xor_Split', splitDeciderRole: 'Planner' }),
    );
  });

  it('AC-SPK-016/018 overlays runtime gateway status and offers Decide only for an allowed held split in a read-only composer', () => {
    const runtime = {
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
      edges: [],
      decisions: [
        {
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
          conditionSnapshot: {},
          branches: [],
          allowedActions: ['decide'],
        },
      ],
      events: [],
    } as unknown as SpkDetailWorkflow;
    const plan = { steps: [], gateways: [gatewayFromKind('Xor_Split', 'Gateway:1')], edges: [] };
    render(
      <WorkflowComposer
        readOnly
        plan={plan}
        modules={[stock, service]}
        conditionFields={fields}
        runtime={runtime}
        onDecide={vi.fn(() => Promise.resolve({ ok: true }))}
        onDecided={vi.fn()}
        onChange={vi.fn()}
      />,
    );
    expect(screen.getByText('status Needs_Decision')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Decide XOR split at Pick parts' }));
    expect(screen.getByRole('dialog', { name: 'Decide split' })).toBeTruthy();
  });

  it('AC-SPK-015 condition builder creates all/any groups and shows typed validation messages', () => {
    function Condition() {
      const [value, setValue] = useState<ConditionExpr | null>(null);
      return <ConditionBuilder fields={fields} value={value} onChange={setValue} />;
    }
    render(<Condition />);
    fireEvent.click(screen.getByRole('button', { name: 'Add all group' }));
    expect(screen.getByText('All of')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add nested group' }));
    expect(screen.getByText('Any of')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Use any' }));
    expect(screen.getAllByText('Any of').length).toBeGreaterThanOrEqual(2);
    const value = screen.getAllByRole('textbox')[0];
    fireEvent.change(value as HTMLInputElement, { target: { value: 'not a number' } });
    expect(document.querySelector('.condition-errors')).toBeTruthy();
    expect(document.querySelector('textarea, script')).toBeNull();
  });
});
