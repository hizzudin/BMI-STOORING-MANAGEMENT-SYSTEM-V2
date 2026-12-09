import type { StepWorkspace } from '@bmi/shared';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StepsApi } from '../../lib/steps-api';
import { StepPage } from './StepPage';

afterEach(cleanup);

/** 12:00:00 WIB on 2026-11-04. */
const NOW = '2026-11-04T05:00:00.000Z';
const minutesBefore = (minutes: number) =>
  new Date(Date.parse(NOW) - minutes * 60_000).toISOString();

const workspace = (
  change: Partial<StepWorkspace['step']> = {},
  actions: StepWorkspace['allowedActions'] = ['start', 'startEarlier'],
): StepWorkspace => ({
  spk: {
    id: 9,
    spkNumber: 'SPK-2611040139',
    licensePlate: 'B 9012 KX',
    title: 'PM 20.000 km',
    status: 'In_Progress',
  },
  step: {
    id: 3,
    sequenceNo: 3,
    stepCount: 4,
    name: 'Mechanic Action',
    status: 'Open',
    executorRoles: ['Mechanic'],
    assignee: null,
    tracksWorkTime: true,
    attemptNo: 1,
    attemptStart: minutesBefore(20),
    startedAt: null,
    startEntered: false,
    paused: null,
    verifierRole: 'Planner',
    previous: { sequenceNo: 2, name: 'Part Purchase' },
    returned: null,
    icon: 'wrench',
    ...change,
  },
  serverNow: NOW,
  allowedActions: actions,
});

const running = workspace({ status: 'In_Progress', startedAt: minutesBefore(10) }, [
  'submit',
  'pause',
]);
const paused = workspace(
  {
    status: 'In_Progress',
    startedAt: minutesBefore(10),
    paused: { at: minutesBefore(5), reason: 'Break_Shift_End', note: null },
  },
  ['resume'],
);

function fakeApi(first: StepWorkspace, next: StepWorkspace = running) {
  const answer = { ok: true as const, data: { workspace: next } };
  return {
    getWorkspace: vi.fn().mockResolvedValue({ ok: true, data: { workspace: first } }),
    start: vi.fn().mockResolvedValue(answer),
    startEarlier: vi.fn().mockResolvedValue(answer),
    pause: vi.fn().mockResolvedValue({ ok: true, data: { workspace: paused } }),
    resume: vi.fn().mockResolvedValue(answer),
    submit: vi.fn().mockResolvedValue({ ok: true, data: {} }),
    correctTime: vi.fn(),
  } as unknown as StepsApi & Record<string, ReturnType<typeof vi.fn>>;
}

async function show(first: StepWorkspace, next?: StepWorkspace) {
  const api = fakeApi(first, next);
  const navigate = vi.fn();
  await act(async () => {
    render(<StepPage api={api} spkId={9} stepId={3} navigate={navigate} />);
  });
  return { api, navigate };
}

describe('TASK-204 the shared step page (DEC-152)', () => {
  it('REQ-ENG-012 the step page while Open shows Waiting to start since and Start work, no Submit step', async () => {
    await show(workspace());
    expect(screen.getByRole('heading', { level: 1, name: 'Mechanic Action' })).toBeTruthy();
    expect(screen.getByText('SPK-2611040139 · B 9012 KX · Step 3 of 4')).toBeTruthy();
    expect(screen.getByText('Waiting to start since 11:40:00')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start work' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'I started earlier' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Submit step' })).toBeNull();
  });

  it('REQ-ENG-012 Start work starts the step and shows it running', async () => {
    const { api } = await show(workspace());
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Start work' })));
    expect(api.start).toHaveBeenCalledWith(9, 3, {}, expect.any(String));
    expect(screen.getByRole('button', { name: 'Pause' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Submit step' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start work' })).toBeNull();
  });

  it('C-21 Pause asks for a reason and needs a note for Other', async () => {
    const { api } = await show(running);
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    const dialog = screen.getByRole('dialog', { name: 'Why are you pausing?' });
    const reason = screen.getByLabelText('Reason') as HTMLSelectElement;
    expect([...reason.options].map((o) => o.text)).toEqual([
      'Waiting for parts',
      'Waiting for the vehicle',
      'Waiting for vendor or agency',
      'Break or shift ended',
      'Other',
    ]);
    fireEvent.change(reason, { target: { value: 'Other' } });
    const confirm = () =>
      screen
        .getAllByRole('button', { name: 'Pause' })
        .find((b) => dialog.contains(b)) as HTMLElement;
    expect((confirm() as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'Hujan deras' } });
    await act(async () => fireEvent.click(confirm()));
    expect(api.pause).toHaveBeenCalledWith(
      9,
      3,
      { reason: 'Other', note: 'Hujan deras' },
      expect.any(String),
    );
  });

  it('C-22 a paused step shows the Paused note and Resume, no Submit step', async () => {
    const { api } = await show(paused);
    expect(screen.getByRole('status').textContent).toBe(
      'Paused 11:55:00 · Break or shift ended. The form is read only.',
    );
    expect(screen.queryByRole('button', { name: 'Submit step' })).toBeNull();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Resume' })));
    expect(api.resume).toHaveBeenCalledWith(9, 3, {}, expect.any(String));
  });

  it('C-20 options before the step opened are disabled', async () => {
    // A frozen browser clock: the panel counts from the server time of the response.
    const frozen = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    const { api } = await show(workspace());
    fireEvent.click(screen.getByRole('button', { name: 'I started earlier' }));
    screen.getByRole('dialog', { name: 'I started earlier' });
    const started = screen.getByLabelText('Started') as HTMLSelectElement;
    expect([...started.options].map((o) => [o.text, o.disabled])).toEqual([
      ['15 min ago', false],
      ['30 min ago', true],
      ['1 h ago', true],
      ['2 h ago', true],
    ]);
    expect(screen.getByText('Never before the step opened.')).toBeTruthy();
    const why = screen.getByLabelText('Why') as HTMLSelectElement;
    expect([...why.options].map((o) => o.text)).toEqual([
      'Forgot to press Start',
      'No signal',
      'Phone was off',
    ]);
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Start from that time' })),
    );
    expect(api.startEarlier).toHaveBeenCalledWith(
      9,
      3,
      { startedAt: minutesBefore(15), reason: 'Forgot_Start' },
      expect.any(String),
    );
    frozen.mockRestore();
  });

  it('C-20 the choices count back from the server time now, not from when the page loaded', async () => {
    const loaded = 1_000_000;
    const later = vi.spyOn(Date, 'now').mockReturnValue(loaded);
    const { api } = await show(workspace());
    // The page stays open for 10 minutes before the mechanic opens the panel.
    later.mockReturnValue(loaded + 10 * 60_000);
    fireEvent.click(screen.getByRole('button', { name: 'I started earlier' }));
    const started = screen.getByLabelText('Started') as HTMLSelectElement;
    // Opened 30 minutes before the current server time: 15 and 30 min ago are allowed.
    expect([...started.options].map((o) => o.disabled)).toEqual([false, false, true, true]);
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Start from that time' })),
    );
    expect(api.startEarlier).toHaveBeenCalledWith(
      9,
      3,
      {
        startedAt: new Date(Date.parse(NOW) + 10 * 60_000 - 15 * 60_000).toISOString(),
        reason: 'Forgot_Start',
      },
      expect.any(String),
    );
    later.mockRestore();
  });

  it('REQ-ENG-017 a module without work time shows no time control', async () => {
    await show(workspace({ tracksWorkTime: false }, ['submit']));
    expect(screen.queryByRole('button', { name: 'Start work' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull();
    expect(screen.queryByText(/Waiting to start since/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Submit step' })).toBeTruthy();
  });

  it('DEC-153 a step assigned to someone else is read only with the assignee', async () => {
    await show(workspace({ assignee: { name: 'Agus', role: 'Mechanic' } }, []));
    expect(screen.getByText('Assigned to Mechanic Agus. Read only.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start work' })).toBeNull();
  });

  it('DEC-153 DEC-156 a Planner who may assign still reads the step held by someone else as read only', async () => {
    await show(workspace({ assignee: { name: 'Agus', role: 'Mechanic' } }, ['assign']));
    expect(screen.getByText('Assigned to Mechanic Agus. Read only.')).toBeTruthy();
  });

  it('REQ-ENG-002 Submit step submits and goes back to the SPK', async () => {
    const { api, navigate } = await show(running);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Submit step' })));
    expect(api.submit).toHaveBeenCalledWith(9, 3, { fileIds: [] }, expect.any(String));
    expect(navigate).toHaveBeenCalledWith('/spk/9');
  });

  it('REQ-ENG-013 a refusal shows its sentence', async () => {
    const api = fakeApi(running);
    api.pause.mockResolvedValue({ ok: false, message: 'This step is already paused.' });
    await act(async () => {
      render(<StepPage api={api} spkId={9} stepId={3} navigate={vi.fn()} />);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    const dialog = screen.getByRole('dialog', { name: 'Why are you pausing?' });
    const confirm = screen
      .getAllByRole('button', { name: 'Pause' })
      .find((b) => dialog.contains(b)) as HTMLElement;
    await act(async () => fireEvent.click(confirm));
    expect(screen.getByRole('alert').textContent).toBe('This step is already paused.');
  });
});

describe('TASK-205 StepLocked and StepReturned (DEC-154)', () => {
  it('REQ-ENG-005 a Locked step shows StepLocked: what it waits for, the lock note and who executes and verifies', async () => {
    await show(workspace({ status: 'Locked', attemptStart: null }, []));
    expect(screen.getByRole('link', { name: 'Back to SPK' }).getAttribute('href')).toBe('/spk/9');
    expect(screen.getAllByText('Locked', { selector: '.pill' }).length).toBeGreaterThan(0);
    expect(screen.getByText('Waits for step 2 Part Purchase to be submitted')).toBeTruthy();
    expect(
      screen.getByText(
        'This step opens when step 2 Part Purchase is submitted. You get a notification.',
      ),
    ).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Executor and verifier' })).toBeTruthy();
    expect(screen.getByText('Executed by').nextSibling?.textContent).toBe('Mechanic');
    expect(screen.getByText('Verified by').nextSibling?.textContent).toBe('Planner');
    expect(screen.queryByRole('button', { name: 'Start work' })).toBeNull();
    expect(screen.queryByText(/Waiting to start since/)).toBeNull();
  });

  it('REQ-ENG-005 step 1 waits for the SPK approval', async () => {
    await show(
      workspace({ status: 'Locked', sequenceNo: 1, previous: null, attemptStart: null }, []),
    );
    expect(screen.getByText('Waits for the SPK approval')).toBeTruthy();
    expect(
      screen.getByText('This step opens when the SPK is approved. You get a notification.'),
    ).toBeTruthy();
  });

  it('REQ-ENG-008 DEC-170 the locked card carries the module icon', async () => {
    await show(workspace({ status: 'Locked', attemptStart: null }, []));
    const card = document.querySelector('.step-locked-card') as HTMLElement;
    expect(within(card).getByTestId('module-icon').getAttribute('data-icon')).toBe('wrench');
  });

  it('REQ-ENG-015 AC-ENG-005 a returned step shows StepReturned with the note, and Submit reads Submit step again', async () => {
    const returned = {
      by: { name: 'Sari', role: 'Planner' as const },
      at: '2026-11-03T08:02:44.000Z',
      note: 'add a photo of the new pads fitted.',
    };
    await show(
      workspace({ status: 'In_Progress', startedAt: minutesBefore(10), attemptNo: 2, returned }, [
        'submit',
        'pause',
      ]),
    );
    expect(
      screen.getByText(
        'Returned by Sari · 2026-11-03 15:02:44: add a photo of the new pads fitted.',
      ),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Submit step again' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Submit step' })).toBeNull();
  });

  it('DEC-170 the Returned and Paused notes sit above the banner', async () => {
    await show(
      workspace(
        {
          status: 'In_Progress',
          startedAt: minutesBefore(10),
          attemptNo: 2,
          returned: {
            by: { name: 'Sari', role: 'Planner' as const },
            at: '2026-11-03T08:02:44.000Z',
            note: 'add a photo of the new pads fitted.',
          },
          paused: { at: minutesBefore(5), reason: 'Waiting_Parts', note: null },
        },
        ['resume'],
      ),
    );
    const returnedNote = document.querySelector('.step-returned') as HTMLElement;
    const pausedNote = document.querySelector('.step-paused') as HTMLElement;
    const banner = screen.getByRole('heading', { name: 'Mechanic Action' });
    const above = (note: HTMLElement) =>
      Boolean(note.compareDocumentPosition(banner) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(returnedNote).not.toBeNull();
    expect(pausedNote).not.toBeNull();
    expect(above(returnedNote)).toBe(true);
    expect(above(pausedNote)).toBe(true);
  });
});

describe('TASK-206 Release step (REQ-ENG-011, DEC-156)', () => {
  const held = workspace(
    {
      status: 'In_Progress',
      startedAt: minutesBefore(10),
      assignee: { name: 'Dedi', role: 'Mechanic' },
      paused: { at: minutesBefore(5), reason: 'Break_Shift_End', note: null },
    },
    ['resume', 'release'],
  );

  it('DEC-93 Release step shows only when the step lists release', async () => {
    await show(held);
    expect(screen.getByRole('button', { name: 'Release step' })).toBeTruthy();
    expect(screen.queryByText(/Read only\./)).toBeNull();
    cleanup();
    await show(paused);
    expect(screen.queryByRole('button', { name: 'Release step' })).toBeNull();
  });

  it('QA ReleaseStep artboard: on an Open step Release step is a ghost button at the end of the time bar', async () => {
    await show(
      workspace({ assignee: { name: 'Dedi', role: 'Mechanic' } }, [
        'start',
        'startEarlier',
        'release',
      ]),
    );
    const release = screen.getByRole('button', { name: 'Release step' });
    expect(release.className).toContain('btn-ghost');
    expect(release.closest('.bar-start')).toBe(
      screen.getByRole('button', { name: 'Start work' }).closest('.bar-start'),
    );
  });

  it('DEC-156 Release step asks for a reason, releases and goes back to the SPK', async () => {
    const { api, navigate } = await show(held);
    (api as unknown as Record<string, unknown>).release = vi
      .fn()
      .mockResolvedValue({ ok: true, data: { workspace: workspace() } });
    fireEvent.click(screen.getByRole('button', { name: 'Release step' }));
    const dialog = screen.getByRole('dialog', { name: 'Release this step?' });
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Shift ended' } });
    await act(async () => {
      fireEvent.click(dialog.querySelector('button.btn-danger') as HTMLButtonElement);
    });
    expect(api.release).toHaveBeenCalledWith(9, 3, { reason: 'Shift ended' }, expect.any(String));
    expect(navigate).toHaveBeenCalledWith('/spk/9');
  });

  it('REQ-ENG-013 a refused release shows its sentence in the dialog', async () => {
    const { api } = await show(held);
    (api as unknown as Record<string, unknown>).release = vi.fn().mockResolvedValue({
      ok: false,
      status: 409,
      message: 'Pause the step before you release it.',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Release step' }));
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Shift ended' } });
    const dialog = screen.getByRole('dialog', { name: 'Release this step?' });
    await act(async () => {
      fireEvent.click(dialog.querySelector('button.btn-danger') as HTMLButtonElement);
    });
    expect(screen.getByText('Pause the step before you release it.')).toBeTruthy();
  });
});
