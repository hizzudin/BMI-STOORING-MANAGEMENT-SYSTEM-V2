import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReleaseStepDialog } from './ReleaseStepDialog';

afterEach(cleanup);

// TASK-206: the ReleaseStep artboard (REQ-ENG-011, DEC-156).

function show(send = vi.fn(() => Promise.resolve<string | null>(null))) {
  const onClose = vi.fn();
  render(<ReleaseStepDialog send={send} onClose={onClose} />);
  return { send, onClose };
}

const release = () => screen.getByRole('button', { name: 'Release step' });

describe('ReleaseStep (DEC-156)', () => {
  it('DEC-156 the dialog shows the artboard texts', () => {
    show();
    expect(screen.getByRole('dialog', { name: 'Release this step?' })).toBeTruthy();
    expect(
      screen.getByText('The step becomes unassigned and your draft stays on it.'),
    ).toBeTruthy();
    expect(screen.getByLabelText('Reason')).toBeTruthy();
  });

  it('DEC-156 a release needs a reason and sends it trimmed', async () => {
    const { send } = show();
    await act(async () => {
      fireEvent.click(release());
    });
    expect(screen.getByText('Write a reason to release the step.')).toBeTruthy();
    expect(send).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: ' Shift ended ' } });
    await act(async () => {
      fireEvent.click(release());
    });
    expect(send).toHaveBeenCalledWith({ reason: 'Shift ended' });
  });

  it('DEC-156 a refusal is shown in the dialog', async () => {
    show(vi.fn(() => Promise.resolve<string | null>('Pause the step before you release it.')));
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Going home' } });
    await act(async () => {
      fireEvent.click(release());
    });
    expect(screen.getByText('Pause the step before you release it.')).toBeTruthy();
  });

  it('C-14 Cancel closes it unchanged', () => {
    const { onClose, send } = show();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
});
