import type {
  ComposerModule,
  Spk,
  SpkFormOptionsResponse,
  SpkPreset,
  SpkPresetListResponse,
} from '@bmi/shared';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SpkPresetsApi } from '../../lib/spk-presets-api';
import type { SpksApi } from '../../lib/spks-api';
import { CreateSpk } from './CreateSpk';

afterEach(cleanup);

const module = (code: string, name: string, offered = true): ComposerModule => ({
  code,
  name,
  uiComponent: 'DummyStep',
  configSchema: null,
  creationSchema: null,
  executorRoles: ['Mechanic'],
  costKind: 'None',
  tracksWorkTime: true,
  isActive: offered,
  sortOrder: 4,
  icon: null,
  offered,
});
const dummy = module('Dummy', 'Dummy step');
const retired = module('Retired', 'Part Purchase', false);

const options: SpkFormOptionsResponse = {
  vehicles: [{ id: 7, licensePlate: 'B 9012 KX', className: 'Tractor head', status: 'Active' }],
  allowedActions: ['create'],
  modules: [dummy, retired],
  conditionFields: [],
};

const composed = (code = 'Dummy') => ({
  module: code,
  executorRoles: ['Mechanic' as const],
  verifierRole: 'Planner' as const,
  isOptional: false,
  options: {},
  details: {},
});

const brake: SpkPreset = {
  id: 12,
  name: 'Brake job',
  category: 'Corrective',
  requiresDowntime: false,
  version: 2,
  status: 'Active',
  steps: [
    { ...composed(), sequenceNo: 1 },
    { ...composed(), sequenceNo: 2, isOptional: true },
  ],
  usedBy: [],
  allowedActions: ['rename', 'deactivate'],
};
const clutch: SpkPreset = {
  ...brake,
  id: 20,
  name: 'Clutch',
  version: 1,
  status: 'Inactive',
  category: 'PM',
  steps: [{ ...composed(), sequenceNo: 1 }],
};
const tyre: SpkPreset = {
  ...brake,
  id: 30,
  name: 'Tyre swap',
  version: 4,
  steps: [
    { ...composed(), sequenceNo: 1 },
    { ...composed('Retired'), sequenceNo: 2 },
  ],
};
const list: SpkPresetListResponse = {
  presets: [brake, clutch, tyre],
  allowedActions: ['create', 'compose'],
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
const refused = (status: number, message: string) =>
  Promise.resolve({ ok: false as const, status, message });

function spksWith(overrides: Partial<Record<keyof SpksApi, unknown>> = {}): SpksApi {
  return {
    options: vi.fn(() => ok(options)),
    get: vi.fn(() => ok({ spk: draft })),
    create: vi.fn(() => ok({ spk: draft })),
    update: vi.fn(() => ok({ spk: { ...draft, version: 2 } })),
    submit: vi.fn(),
    ...overrides,
  } as unknown as SpksApi;
}

function presetsWith(overrides: Partial<Record<keyof SpkPresetsApi, unknown>> = {}) {
  return {
    list: vi.fn(() => ok(list)),
    modules: vi.fn(),
    save: vi.fn(() => ok({ preset: { ...brake, version: 3 } })),
    rename: vi.fn(),
    deactivate: vi.fn(),
    ...overrides,
  } as unknown as SpkPresetsApi;
}

async function show(
  api: SpksApi,
  presets: SpkPresetsApi,
  mode: Parameters<typeof CreateSpk>[0]['mode'],
) {
  const navigate = vi.fn();
  await act(async () => {
    render(<CreateSpk api={api} presets={presets} mode={mode} navigate={navigate} />);
  });
  return navigate;
}

const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const click = async (name: string, inside: HTMLElement = document.body) => {
  await act(async () => {
    fireEvent.click(within(inside).getByRole('button', { name }));
  });
};
const steps = () =>
  within(screen.getByRole('region', { name: 'Workflow Flow' })).queryAllByRole('article');
const startDialog = () => screen.getByRole('dialog', { name: 'Start from preset' });
const savePanel = () => screen.getByRole('dialog', { name: 'Save as preset' });

async function startFrom(preset: SpkPreset) {
  await click('Start from preset');
  fireEvent.change(within(startDialog()).getByLabelText('Preset'), {
    target: { value: String(preset.id) },
  });
  await click('Replace steps', startDialog());
}

describe('Create SPK with presets (TASK-208, REQ-ENG-004, REQ-REG-003, DEC-162, DEC-163)', () => {
  it('DEC-163 Start from preset and Save as preset sit in the Steps card header', async () => {
    await show(spksWith(), presetsWith(), { kind: 'new', vehicleId: 7 });
    const card = screen.getByRole('region', { name: 'Steps' });
    expect(within(card).getByRole('button', { name: 'Start from preset' })).toBeTruthy();
    expect(within(card).getByRole('button', { name: 'Save as preset' })).toBeTruthy();
  });

  it('REQ-ENG-004 Start from preset lists the active presets, fills an empty form and sends presetId', async () => {
    const api = spksWith();
    await show(api, presetsWith(), { kind: 'new', vehicleId: 7 });
    await click('Start from preset');
    const choices = within(startDialog())
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(choices).toEqual(['Brake job v2', 'Tyre swap v4']);
    // With no step on the form there is nothing to replace.
    expect(startDialog().textContent).not.toContain('This replaces');
    await click('Replace steps', startDialog());
    expect(steps()).toHaveLength(2);
    expect(field('Title').value).toBe('Brake job');
    expect(field('Category').value).toBe('Corrective');
    expect(
      (screen.getByLabelText('Vehicle goes to the workshop') as HTMLInputElement).checked,
    ).toBe(false);
    expect(document.activeElement?.id).toBe('steps-title');
    expect(screen.getByTestId('preset-live').textContent).toBe('2 steps from Brake job v2');
    fireEvent.change(field('Description'), { target: { value: 'Brakes squeal.' } });
    await click('Save draft');
    expect(api.create).toHaveBeenCalledWith(
      expect.objectContaining({
        presetId: 12,
        steps: [
          expect.objectContaining(composed()),
          expect.objectContaining({ ...composed(), isOptional: true }),
        ],
        gateways: [],
        edges: [
          expect.objectContaining({
            from: 'preset-step-1',
            to: 'preset-step-2',
            branchKey: null,
            condition: null,
            isDefault: false,
          }),
        ],
      }),
      expect.any(String),
    );
  });

  it('DEC-162 (5) with steps on the form it asks first; title and category stay when filled', async () => {
    await show(spksWith(), presetsWith(), { kind: 'new', vehicleId: 7 });
    fireEvent.change(field('Title'), { target: { value: 'My title' } });
    fireEvent.change(field('Category'), { target: { value: 'PM' } });
    await click('Add step: Dummy step');
    await click('Start from preset');
    const select = within(startDialog()).getByLabelText('Preset');
    const note = within(startDialog()).getByText(/This replaces the 1 step on the form/);
    expect(note.textContent).toContain(
      'Title and category are filled only when empty; Vehicle goes to the workshop is set from the preset.',
    );
    expect(select.getAttribute('aria-describedby')).toContain(note.id);
    await click('Replace steps', startDialog());
    expect(steps()).toHaveLength(2);
    expect(field('Title').value).toBe('My title');
    expect(field('Category').value).toBe('PM');
  });

  it('DEC-149 a step whose module is no longer offered is left out and named', async () => {
    await show(spksWith(), presetsWith(), { kind: 'new', vehicleId: 7 });
    await click('Start from preset');
    fireEvent.change(within(startDialog()).getByLabelText('Preset'), { target: { value: '30' } });
    expect(startDialog().textContent).toContain(
      'Step 2 Part Purchase is left out: its module is no longer offered.',
    );
    await click('Replace steps', startDialog());
    expect(steps()).toHaveLength(1);
    expect(screen.getByTestId('preset-live').textContent).toBe(
      '1 step from Tyre swap v4; step 2 Part Purchase left out',
    );
  });

  it('DEC-162 (6) Save as preset shows the version note, sends its own key and reports N from the response', async () => {
    const api = spksWith();
    const save = vi
      .fn()
      .mockReturnValueOnce(refused(0, 'The connection was lost.'))
      .mockReturnValue(ok({ preset: { ...brake, version: 3 } }));
    const navigate = await show(api, presetsWith({ save }), { kind: 'new', vehicleId: 7 });
    fireEvent.change(field('Category'), { target: { value: 'Corrective' } });
    await click('Add step: Dummy step');
    await click('Save as preset');
    const name = within(savePanel()).getByLabelText('Preset name');
    fireEvent.change(name, { target: { value: 'brake JOB' } });
    expect(savePanel().textContent).toContain(
      'A preset with this name exists: saving makes version 3. SPKs keep the version they used.',
    );
    await click('Save preset', savePanel());
    expect(within(savePanel()).getByRole('alert').textContent).toBe('The connection was lost.');
    await click('Save preset', savePanel());
    expect(save).toHaveBeenCalledTimes(2);
    const [first, second] = save.mock.calls as [unknown, string][];
    expect(first[0]).toEqual({
      name: 'brake JOB',
      category: 'Corrective',
      requiresDowntime: true,
      steps: [composed()],
    });
    expect(second[1]).toBe(first[1]);
    expect(within(savePanel()).getByRole('status').textContent).toBe('Saved as version 3.');
    expect(api.create).not.toHaveBeenCalled();
    // DEC-162 (8): the form's own changes are still unsaved.
    await click('Cancel', savePanel());
    await click('Cancel');
    expect(screen.getByRole('dialog', { name: 'Leave without saving?' })).toBeTruthy();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('C-14 closing Start from preset or Save as preset returns focus to its button', async () => {
    await show(spksWith(), presetsWith(), { kind: 'new', vehicleId: 7 });
    await click('Start from preset');
    await click('Cancel', startDialog());
    expect(document.activeElement?.textContent).toBe('Start from preset');
    await click('Save as preset');
    fireEvent.keyDown(savePanel(), { key: 'Escape' });
    expect(document.activeElement?.textContent).toBe('Save as preset');
  });

  it('DEC-149 two steps left out are named together', async () => {
    const twoOut: SpkPreset = {
      ...tyre,
      id: 31,
      steps: [...tyre.steps, { ...composed('Retired'), sequenceNo: 3 }],
    };
    await show(spksWith(), presetsWith({ list: vi.fn(() => ok({ ...list, presets: [twoOut] })) }), {
      kind: 'new',
      vehicleId: 7,
    });
    await click('Start from preset');
    expect(startDialog().textContent).toContain(
      'Step 2 Part Purchase, Step 3 Part Purchase are left out: their modules are no longer offered.',
    );
  });

  it('DEC-162 (6) Save as preset is refused without a category', async () => {
    const presets = presetsWith();
    await show(spksWith(), presets, { kind: 'new', vehicleId: 7 });
    await click('Add step: Dummy step');
    await click('Save as preset');
    fireEvent.change(within(savePanel()).getByLabelText('Preset name'), {
      target: { value: 'New one' },
    });
    expect(savePanel().textContent).not.toContain('A preset with this name exists');
    await click('Save preset', savePanel());
    expect(within(savePanel()).getByRole('alert').textContent).toBe(
      'Choose a category before saving a preset.',
    );
    expect(presets.save).not.toHaveBeenCalled();
  });

  it('DEC-162 (6) a read-only SPK offers Save as preset but not Start from preset', async () => {
    const readOnly = {
      ...draft,
      status: 'Pending_Approval',
      allowedActions: [],
      steps: [{ ...composed(), sequenceNo: 1 }],
    } as unknown as Spk;
    await show(spksWith({ get: vi.fn(() => ok({ spk: readOnly })) }), presetsWith(), {
      kind: 'edit',
      id: 41,
    });
    expect(screen.queryByRole('button', { name: 'Start from preset' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Save as preset' })).toBeTruthy();
  });

  it('DEC-93 without the page action create there is no Save as preset', async () => {
    await show(
      spksWith(),
      presetsWith({ list: vi.fn(() => ok({ ...list, allowedActions: [] })) }),
      { kind: 'new', vehicleId: 7 },
    );
    expect(screen.queryByRole('button', { name: 'Save as preset' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Start from preset' })).toBeTruthy();
  });

  it('REQ-REG-005 a preset no longer offered drops presetId, keeps the steps, and the next save works', async () => {
    const create = vi
      .fn()
      .mockReturnValueOnce(refused(409, 'This preset is no longer offered.'))
      .mockReturnValue(ok({ spk: draft }));
    await show(spksWith({ create }), presetsWith(), { kind: 'new', vehicleId: 7 });
    await startFrom(brake);
    fireEvent.change(field('Description'), { target: { value: 'Brakes squeal.' } });
    await click('Save draft');
    expect(screen.getByRole('alert').textContent).toBe('This preset is no longer offered.');
    expect(steps()).toHaveLength(2);
    await click('Save draft');
    expect(create.mock.calls[0]?.[0]).toEqual(expect.objectContaining({ presetId: 12 }));
    expect(create.mock.calls[1]?.[0]).toEqual(expect.objectContaining({ presetId: null }));
  });

  it('DEC-163 ?preset= of an active preset copies it, names Save as preset and marks the form changed', async () => {
    const navigate = await show(spksWith(), presetsWith(), {
      kind: 'new',
      vehicleId: 7,
      presetId: 12,
      from: 'presets',
    });
    expect(steps()).toHaveLength(2);
    await click('Save as preset');
    expect((within(savePanel()).getByLabelText('Preset name') as HTMLInputElement).value).toBe(
      'Brake job',
    );
    await click('Cancel', savePanel());
    // C-12: Cancel goes back to SPK presets, after asking.
    await click('Cancel');
    await click('Leave');
    expect(navigate).toHaveBeenCalledWith('/settings/spk-presets');
  });

  it('DEC-163 ?preset= of an inactive preset copies the steps without presetId', async () => {
    const api = spksWith();
    await show(api, presetsWith(), { kind: 'new', vehicleId: 7, presetId: 20, from: 'presets' });
    expect(steps()).toHaveLength(1);
    fireEvent.change(field('Description'), { target: { value: 'Clutch slips.' } });
    await click('Save draft');
    expect(api.create).toHaveBeenCalledWith(
      expect.objectContaining({ presetId: null }),
      expect.any(String),
    );
  });

  it('DEC-163 ?preset= of an unknown or older id refuses with an empty composer', async () => {
    await show(spksWith(), presetsWith(), { kind: 'new', vehicleId: 7, presetId: 11 });
    expect(screen.getByRole('alert').textContent).toBe(
      'This preset has a newer version or does not exist: open it again from SPK presets.',
    );
    expect(steps()).toHaveLength(0);
  });

  it('C-12 from=presets is carried over to the draft page after the first Save draft', async () => {
    const navigate = await show(spksWith(), presetsWith(), {
      kind: 'new',
      vehicleId: 7,
      from: 'presets',
    });
    fireEvent.change(field('Title'), { target: { value: 'PM' } });
    fireEvent.change(field('Category'), { target: { value: 'PM' } });
    fireEvent.change(field('Description'), { target: { value: 'Service.' } });
    await click('Save draft');
    expect(navigate).toHaveBeenCalledWith('/spk/41/edit?saved=1&from=presets');
  });

  it('C-12 an edit page opened from SPK presets returns there on Cancel', async () => {
    const navigate = await show(spksWith(), presetsWith(), {
      kind: 'edit',
      id: 41,
      from: 'presets',
    });
    await click('Cancel');
    expect(navigate).toHaveBeenCalledWith('/settings/spk-presets');
  });
});
