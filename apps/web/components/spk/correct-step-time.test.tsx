import type { StepTimeEventView } from '@bmi/shared';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CorrectStepTimeDialog } from './CorrectStepTimeDialog';

afterEach(cleanup);

const event = (
  id: number,
  kind: StepTimeEventView['event'],
  at: string,
  correctable = true,
): StepTimeEventView => ({
  id,
  stepId: 3,
  sequenceNo: 3,
  stepName: 'Mechanic Action',
  attemptNo: 1,
  event: kind,
  at,
  recordedAt: at,
  originalAt: null,
  pauseReason: null,
  note: null,
  enteredLate: false,
  clockFlag: false,
  recordedLate: false,
  actor: { name: 'Joko', role: 'Mechanic' },
  onBehalfOf: null,
  corrections: [],
  correctable,
});

const events = [
  event(1, 'Open', '2026-11-04T02:00:00.000Z', false),
  event(2, 'Start', '2026-11-04T02:10:00.000Z'),
  event(3, 'Pause', '2026-11-04T03:00:00.000Z'),
];

describe('TASK-204 CorrectStepTime (REQ-ENG-014, DEC-152)', () => {
  it('REQ-ENG-014 lists every correctable recorded event by step, event, time and attempt', () => {
    render(
      <CorrectStepTimeDialog events={events} send={vi.fn()} onClose={vi.fn()} onSaved={vi.fn()} />,
    );
    screen.getByRole('dialog', { name: 'Correct step time' });
    const select = screen.getByLabelText('Event') as HTMLSelectElement;
    expect([...select.options].map((o) => o.text)).toEqual([
      'Step 3 Mechanic Action · Start 09:10:00 (attempt 1)',
      'Step 3 Mechanic Action · Pause 10:00:00 (attempt 1)',
    ]);
    expect((screen.getByLabelText('New time') as HTMLInputElement).value).toBe(
      '2026-11-04 09:10:00',
    );
  });

  it('REQ-ENG-014 the dialog sends the WIB time with its offset and needs a reason', async () => {
    const send = vi.fn().mockResolvedValue({ ok: true, data: { timeEvents: [] } });
    const onSaved = vi.fn();
    render(
      <CorrectStepTimeDialog events={events} send={send} onClose={vi.fn()} onSaved={onSaved} />,
    );
    fireEvent.change(screen.getByLabelText('New time'), {
      target: { value: '2026-11-04 09:05:00' },
    });
    const save = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Reason'), {
      target: { value: 'Mechanic started on the hour' },
    });
    await act(async () => fireEvent.click(save));
    expect(send).toHaveBeenCalledWith(
      3,
      { eventId: 2, newAt: '2026-11-04T09:05:00+07:00', reason: 'Mechanic started on the hour' },
      expect.any(String),
    );
    expect(onSaved).toHaveBeenCalled();
  });

  it('REQ-ENG-014 picking another event prefills its time; a refusal shows its sentence', async () => {
    const send = vi.fn().mockResolvedValue({
      ok: false,
      message: 'The new time must stay between the events before and after it.',
    });
    render(
      <CorrectStepTimeDialog events={events} send={send} onClose={vi.fn()} onSaved={vi.fn()} />,
    );
    fireEvent.change(screen.getByLabelText('Event'), { target: { value: '3' } });
    expect((screen.getByLabelText('New time') as HTMLInputElement).value).toBe(
      '2026-11-04 10:00:00',
    );
    fireEvent.change(screen.getByLabelText('New time'), {
      target: { value: '2026-11-04 08:00:00' },
    });
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'x' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })));
    expect(screen.getByRole('alert').textContent).toBe(
      'The new time must stay between the events before and after it.',
    );
  });

  it('REQ-ENG-014 a time that is not YYYY-MM-DD HH:MM:SS is refused before sending', () => {
    const send = vi.fn();
    render(
      <CorrectStepTimeDialog events={events} send={send} onClose={vi.fn()} onSaved={vi.fn()} />,
    );
    fireEvent.change(screen.getByLabelText('New time'), { target: { value: '09:05' } });
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'x' } });
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
