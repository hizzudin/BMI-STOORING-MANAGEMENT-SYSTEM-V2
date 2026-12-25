import type { ComposerModule, Spk, SpkFormOptionsResponse } from '@bmi/shared';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SpksApi } from '../../lib/spks-api';
import { CreateSpk } from './CreateSpk';

afterEach(cleanup);

const dummy: ComposerModule = {
  code: 'Dummy',
  name: 'Dummy step',
  uiComponent: 'DummyStep',
  configSchema: null,
  creationSchema: null,
  executorRoles: ['Mechanic'],
  costKind: 'None',
  tracksWorkTime: true,
  isActive: true,
  sortOrder: 4,
  icon: null,
  offered: true,
};

const savedStep = {
  sequenceNo: 1,
  module: 'Dummy',
  executorRoles: ['Mechanic' as const],
  verifierRole: 'Planner' as const,
  isOptional: false,
  options: {},
  details: {},
};
const composed = {
  module: 'Dummy',
  executorRoles: ['Mechanic'],
  verifierRole: 'Planner',
  isOptional: false,
  options: {},
  details: {},
};

const options: SpkFormOptionsResponse = {
  vehicles: [
    { id: 7, licensePlate: 'B 9012 KX', className: 'Tractor head', status: 'Active' },
    { id: 8, licensePlate: 'B 7710 TR', className: 'Trailer tail', status: 'OFF' },
  ],
  allowedActions: ['create'],
  modules: [dummy],
  conditionFields: [],
};

const draft: Spk = {
  id: 41,
  spkNumber: 'SPK-2611120001',
  vehicle: { id: 7, licensePlate: 'B 9012 KX', className: 'Tractor head' },
  title: 'PM 20.000 km',
  category: 'PM',
  priority: 'Normal',
  requiresDowntime: true,
  description: 'Service per PM package TH-20K.',
  requestSource: 'Manual_Planner',
  status: 'Draft',
  stepCount: 0,
  presetId: null,
  version: 1,
  allowedActions: ['edit', 'submit'],
  steps: [],
};

const ok = <T,>(data: T) => Promise.resolve({ ok: true as const, data });
const refused = (message: string) => Promise.resolve({ ok: false as const, status: 403, message });

function apiWith(overrides: Partial<Record<keyof SpksApi, unknown>> = {}): SpksApi {
  return {
    options: vi.fn(() => ok(options)),
    get: vi.fn(() => ok({ spk: draft })),
    create: vi.fn(() => ok({ spk: draft })),
    update: vi.fn(() => ok({ spk: { ...draft, version: 2 } })),
    submit: vi.fn(() => refused('Add at least one step before submitting.')),
    ...overrides,
  } as unknown as SpksApi;
}

async function show(api: SpksApi, mode: Parameters<typeof CreateSpk>[0]['mode']) {
  const navigate = vi.fn();
  await act(async () => {
    render(<CreateSpk api={api} mode={mode} navigate={navigate} />);
  });
  return navigate;
}

const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const type = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const click = async (name: string) => {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });
};

describe('CreateSPK (REQ-SPK-001, REQ-SPK-013, REQ-SPK-015, DEC-126)', () => {
  it('REQ-SPK-001 the common fields; the vehicle comes from the vehicle page (C-11); Save draft makes a Draft and follows it', async () => {
    const api = apiWith();
    const navigate = await show(api, { kind: 'new', vehicleId: 7 });
    expect(field('Vehicle').value).toBe('7');
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toContain(
      'B 7710 TR · Trailer tail',
    );
    expect(field('Urgency').value).toBe('Normal');
    expect(
      (screen.getByLabelText('Vehicle goes to the workshop') as HTMLInputElement).checked,
    ).toBe(true);
    // TASK-207: Steps, the palette and Checks; with no preset list there are no preset buttons.
    expect(screen.getByRole('region', { name: 'Workflow Flow' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add step: Dummy step' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start from preset' })).toBeNull();
    // REQ-REG-004: Submit is off while a check is an error.
    expect(screen.getByText('Add at least one step before submitting.')).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Submit for approval' }) as HTMLButtonElement).disabled,
    ).toBe(true);

    type('Title', 'PM 20.000 km');
    fireEvent.change(field('Category'), { target: { value: 'PM' } });
    fireEvent.change(field('Urgency'), { target: { value: 'High' } });
    fireEvent.click(screen.getByLabelText('Vehicle goes to the workshop'));
    type('Description', 'Service per PM package TH-20K.');
    await click('Save draft');
    expect(api.create).toHaveBeenCalledWith(
      {
        vehicleId: 7,
        title: 'PM 20.000 km',
        category: 'PM',
        priority: 'High',
        requiresDowntime: false,
        description: 'Service per PM package TH-20K.',
        steps: [],
        gateways: [],
        edges: [],
        presetId: null,
      },
      expect.any(String),
    );
    expect(navigate).toHaveBeenCalledWith('/spk/41/edit?saved=1');
    expect(screen.getByRole('status').textContent).toBe('Saved.');
  });

  it('REQ-SPK-015 the urgencies are Low, Normal, High and Urgent; a check fails before sending', async () => {
    const api = apiWith();
    await show(api, { kind: 'new', vehicleId: null });
    expect(
      Array.from((field('Urgency') as unknown as HTMLSelectElement).options).map((o) => o.text),
    ).toEqual(['Low', 'Normal', 'High', 'Urgent']);
    await click('Save draft');
    expect(screen.getByRole('alert').textContent).toBe('Choose a vehicle.');
    expect(api.create).not.toHaveBeenCalled();
  });

  it('C-15 a draft saves its fields and steps at its version; a retry sends the same key', async () => {
    const update = vi
      .fn()
      .mockReturnValueOnce(refused('The connection was lost.'))
      .mockReturnValue(ok({ spk: { ...draft, version: 2, steps: [savedStep] } }));
    const api = apiWith({ update });
    await show(api, { kind: 'edit', id: 41 });
    expect(screen.getByText('Surat Perintah Kerja / SPK-2611120001')).toBeTruthy();
    await click('Add step: Dummy step');
    await click('Save draft');
    await click('Save draft');
    expect(update).toHaveBeenCalledTimes(2);
    const [first, second] = update.mock.calls as [number, unknown, string][];
    expect(first[1]).toEqual(
      expect.objectContaining({
        version: 1,
        steps: [expect.objectContaining(composed)],
        gateways: [],
        edges: [],
      }),
    );
    expect(second[2]).toBe(first[2]);
    expect(screen.getByRole('status').textContent).toBe('Saved.');
  });

  it('T2 DEC-160 Submit sends the fields, the steps and the version at once; a refusal shows', async () => {
    const api = apiWith({
      get: vi.fn(() => ok({ spk: { ...draft, steps: [savedStep] } })),
      submit: vi.fn(() => refused('This vehicle is Inactive.')),
    });
    await show(api, { kind: 'edit', id: 41 });
    type('Title', 'PM 20.000 km and brakes');
    await click('Submit for approval');
    expect(api.update).not.toHaveBeenCalled();
    expect(api.submit).toHaveBeenCalledWith(
      41,
      expect.objectContaining({
        title: 'PM 20.000 km and brakes',
        version: 1,
        steps: [expect.objectContaining(composed)],
        gateways: [],
        edges: [],
      }),
      expect.any(String),
    );
    expect(screen.getByRole('alert').textContent).toBe('This vehicle is Inactive.');
  });

  it('T2 a refused submit of a new SPK stays on the page with its sentence', async () => {
    const api = apiWith({ submit: vi.fn(() => refused('This vehicle is Inactive.')) });
    const navigate = await show(api, { kind: 'new', vehicleId: 7 });
    type('Title', 'PM 20.000 km');
    fireEvent.change(field('Category'), { target: { value: 'PM' } });
    type('Description', 'Service per PM package TH-20K.');
    await click('Add step: Dummy step');
    await click('Submit for approval');
    expect(api.submit).toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe('This vehicle is Inactive.');
  });

  it('T2 a new SPK is made a Draft first, then submitted', async () => {
    const api = apiWith({
      submit: vi.fn(() =>
        ok({ spk: { ...draft, status: 'Pending_Approval', allowedActions: [] } }),
      ),
    });
    const navigate = await show(api, { kind: 'new', vehicleId: 7 });
    type('Title', 'PM 20.000 km');
    fireEvent.change(field('Category'), { target: { value: 'PM' } });
    type('Description', 'Service per PM package TH-20K.');
    await click('Add step: Dummy step');
    await click('Submit for approval');
    expect(api.create).toHaveBeenCalledWith(
      expect.objectContaining({ steps: [expect.objectContaining(composed)], gateways: [], edges: [] }),
      expect.any(String),
    );
    expect(api.submit).toHaveBeenCalledWith(
      41,
      expect.objectContaining({
        version: 1,
        steps: [expect.objectContaining(composed)],
        gateways: [],
        edges: [],
      }),
      expect.any(String),
    );
    // The page follows the SPK only once the submit is answered.
    expect(navigate).toHaveBeenCalledWith('/spk/41/edit');
  });

  it('T2 a submitted SPK shows Pending approval read only, with its urgency pill', async () => {
    const api = apiWith({
      get: vi.fn(() => ok({ spk: { ...draft, steps: [savedStep] } })),
      submit: vi.fn(() =>
        ok({
          spk: {
            ...draft,
            status: 'Pending_Approval',
            priority: 'Urgent',
            allowedActions: [],
            steps: [savedStep],
          },
        }),
      ),
    });
    await show(api, { kind: 'edit', id: 41 });
    await click('Submit for approval');
    expect(screen.getByText('Pending approval')).toBeTruthy();
    expect(screen.getByText('Urgent', { selector: '.pill' })).toBeTruthy();
    expect(field('Title').disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Save draft' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Submit for approval' })).toBeNull();
    // The steps stay, read only.
    expect(screen.getByTestId('step-name').textContent).toBe('Dummy step');
    expect(screen.queryByRole('button', { name: 'Remove step' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add step: Dummy step' })).toBeNull();
  });

  it('C-12 Cancel asks first when there are changes', async () => {
    const api = apiWith();
    const navigate = await show(api, { kind: 'new', vehicleId: null });
    type('Title', 'Brake check');
    await click('Cancel');
    expect(screen.getByRole('dialog', { name: 'Leave without saving?' })).toBeTruthy();
    await click('Leave');
    expect(navigate).toHaveBeenCalledWith('/spk');
  });

  it('C-15 the draft page opened right after Save draft says Saved.', async () => {
    await show(apiWith(), { kind: 'edit', id: 41, saved: true });
    expect(screen.getByRole('status').textContent).toBe('Saved.');
  });

  it('DEC-129 a Rejected SPK in edit mode shows the latest rejection note above the form', async () => {
    const rejectedSpk: Spk = {
      ...draft,
      status: 'Rejected',
      allowedActions: ['edit', 'submit', 'cancel'],
    };
    const api = apiWith({
      get: vi.fn(() => ok({ spk: rejectedSpk })),
      getDetail: vi.fn(() =>
        ok({
          detail: {
            approvals: [
              {
                stage: 'Creation',
                action: 'Reject',
                by: { name: 'Hendra', role: 'GM' },
                actedAt: '2026-11-02T09:40:12Z',
                note: 'Wrong vehicle',
                selfApproved: false,
              },
            ],
          },
        }),
      ),
    });
    await show(api, { kind: 'edit', id: 41 });
    expect(screen.getByText('Rejected by GM Hendra · 2026-11-02 16:40:12')).toBeTruthy();
    expect(screen.getByText('Wrong vehicle')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Submit for approval' })).toBeTruthy();
  });

  it("T6 DEC-129 Cancel SPK cancels the creator's draft with a reason; Cancel still only leaves", async () => {
    const cancel = vi.fn(() =>
      ok({ spk: { ...draft, status: 'Cancelled' as const, allowedActions: [] } }),
    );
    const api = apiWith({
      get: vi.fn(() => ok({ spk: { ...draft, allowedActions: ['edit', 'submit', 'cancel'] } })),
      cancel,
    });
    const navigate = await show(api, { kind: 'edit', id: 41 });
    await click('Cancel SPK');
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Not needed' } });
    const dialog = screen.getByRole('dialog', { name: 'Cancel SPK-2611120001?' });
    await act(async () => {
      fireEvent.click(dialog.querySelector('.btn-danger') as HTMLButtonElement);
    });
    expect(cancel).toHaveBeenCalledWith(
      41,
      { version: 1, reason: 'Not needed' },
      expect.any(String),
    );
    expect(navigate).toHaveBeenCalledWith('/spk?tab=cancelled');
  });

  it('T6 a draft the user may not cancel shows no Cancel SPK', async () => {
    await show(apiWith(), { kind: 'edit', id: 41 });
    expect(screen.queryByRole('button', { name: 'Cancel SPK' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
  });

  it('C-34 a refused page shows its sentence', async () => {
    await show(
      apiWith({ options: vi.fn(() => refused('You do not have permission to do this.')) }),
      { kind: 'new', vehicleId: null },
    );
    expect(screen.getByRole('alert').textContent).toBe('You do not have permission to do this.');
  });
});
