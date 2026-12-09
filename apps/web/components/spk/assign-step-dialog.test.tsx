import type { SpkDetailStep, StepAssignees } from '@bmi/shared';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StepsApi } from '../../lib/steps-api';
import { AssignStepDialog } from './AssignStepDialog';

afterEach(cleanup);

// TASK-206: the AssignStep artboard (REQ-ENG-011, AC-ENG-006, DEC-156, DEC-158).

const step: SpkDetailStep = {
  id: 3,
  sequenceNo: 3,
  name: 'Mechanic Action',
  status: 'Open',
  executorRoles: ['Mechanic'],
  assignee: null,
  openedAt: '2026-11-03T01:02:11Z',
  submittedAt: null,
  verifiedAt: null,
  verifiedBy: null,
  selfVerified: false,
  returnCount: 0,
  returned: false,
  icon: null,
  allowedActions: ['assign'],
};

const list = (assignee: StepAssignees['assignee'] = null): StepAssignees => ({
  users: [
    { id: 5, name: 'Joko', role: 'Mechanic' },
    { id: 6, name: 'Dedi', role: 'Mechanic' },
    { id: 1, name: 'Yusuf', role: 'System_Admin' },
  ],
  assignee,
});

async function show(
  shown: SpkDetailStep = step,
  read: StepAssignees = list(),
  assign = vi.fn(() => Promise.resolve({ ok: true as const, data: {} })),
) {
  const api = {
    assignees: vi.fn(() => Promise.resolve({ ok: true as const, data: read })),
    assign,
  } as unknown as Pick<StepsApi, 'assignees' | 'assign'>;
  const onDone = vi.fn();
  const onReload = vi.fn();
  const onClose = vi.fn();
  await act(async () => {
    render(
      <AssignStepDialog
        api={api}
        spkId={9}
        step={shown}
        onDone={onDone}
        onReload={onReload}
        onClose={onClose}
      />,
    );
  });
  return { api, assign, onDone, onReload, onClose };
}

const picker = () => screen.getByLabelText('Assign to') as HTMLSelectElement;
const confirm = () => screen.getByRole('button', { name: 'Assign' }) as HTMLButtonElement;

describe('AssignStep (REQ-ENG-011, DEC-156)', () => {
  it('DEC-156 the dialog shows the artboard texts and the users, role then name', async () => {
    const { api } = await show();
    expect(api.assignees).toHaveBeenCalledWith(9, 3);
    expect(screen.getByRole('dialog', { name: 'Assign step 3 Mechanic Action' })).toBeTruthy();
    expect(screen.getByLabelText('Reason (needed to reassign)')).toBeTruthy();
    expect(screen.getByText('The user is notified.')).toBeTruthy();
    expect([...picker().options].filter((o) => o.value).map((o) => o.text)).toEqual([
      'Mechanic Joko',
      'Mechanic Dedi',
      'System Admin Yusuf',
    ]);
  });

  it('DEC-156 Assign stays disabled until a user is picked, then sends the pick with the assignee shown', async () => {
    const { assign, onDone } = await show();
    expect(confirm().disabled).toBe(true);
    fireEvent.change(picker(), { target: { value: '6' } });
    expect(confirm().disabled).toBe(false);
    await act(async () => {
      fireEvent.click(confirm());
    });
    expect(assign).toHaveBeenCalledWith(
      9,
      3,
      { userId: 6, expectedAssigneeId: null },
      expect.any(String),
    );
    expect(onDone).toHaveBeenCalled();
  });

  it('AC-ENG-006 a reassign needs a reason before it sends; it carries the assignee id the list read (DEC-158)', async () => {
    const held = { ...step, assignee: { name: 'Agus', role: 'Mechanic' as const } };
    const { assign } = await show(held, list({ id: 4, name: 'Agus', role: 'Mechanic' }));
    expect(screen.getByRole('dialog', { name: 'Reassign step 3 Mechanic Action' })).toBeTruthy();
    fireEvent.change(picker(), { target: { value: '6' } });
    await act(async () => {
      fireEvent.click(confirm());
    });
    expect(screen.getByText('Write a reason to reassign the step.')).toBeTruthy();
    expect(assign).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Reason (needed to reassign)'), {
      target: { value: ' Agus is sick ' },
    });
    await act(async () => {
      fireEvent.click(confirm());
    });
    expect(assign).toHaveBeenCalledWith(
      9,
      3,
      { userId: 6, expectedAssigneeId: 4, reason: 'Agus is sick' },
      expect.any(String),
    );
  });

  it('NFR-03 a 409 shows its sentence and reloads the SPK', async () => {
    const stale = vi.fn(() =>
      Promise.resolve({
        ok: false as const,
        status: 409,
        message: 'This step was assigned to someone else meanwhile. Reload the SPK.',
      }),
    );
    const { onReload, onDone } = await show(step, list(), stale as never);
    fireEvent.change(picker(), { target: { value: '5' } });
    await act(async () => {
      fireEvent.click(confirm());
    });
    expect(
      screen.getByText('This step was assigned to someone else meanwhile. Reload the SPK.'),
    ).toBeTruthy();
    expect(onReload).toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
  });

  it('C-14 Cancel closes the dialog unchanged', async () => {
    const { onClose, assign } = await show();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });
});
