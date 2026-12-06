import type { AssignmentModuleListResponse, SpkPreset, SpkPresetListResponse } from '@bmi/shared';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SpkPresetsApi } from '../../lib/spk-presets-api';
import { SpkPresets } from './SpkPresets';

afterEach(cleanup);

const step = {
  module: 'Dummy',
  executorRoles: ['Mechanic' as const],
  verifierRole: 'Planner' as const,
  isOptional: false,
  options: {},
  details: { note: 'Check the brakes' },
};

const brake: SpkPreset = {
  id: 12,
  name: 'Brake job',
  category: 'Corrective',
  requiresDowntime: true,
  version: 2,
  status: 'Active',
  steps: [
    { ...step, sequenceNo: 1 },
    { ...step, sequenceNo: 2, isOptional: true, details: {} },
  ],
  usedBy: [{ kind: 'Document type', id: 3, name: 'KIR' }],
  allowedActions: ['rename', 'deactivate'],
};
const clutch: SpkPreset = {
  ...brake,
  id: 20,
  name: 'Clutch',
  version: 1,
  status: 'Inactive',
  category: 'PM',
  steps: [{ ...step, sequenceNo: 1 }],
  usedBy: [],
  allowedActions: ['rename'],
};

const page: SpkPresetListResponse = {
  presets: [brake, clutch],
  allowedActions: ['create', 'compose'],
};

const modules = {
  items: [{ code: 'Dummy', name: 'Dummy step', icon: null }],
  allowedActions: [],
} as unknown as AssignmentModuleListResponse;

const ok = <T,>(data: T) => Promise.resolve({ ok: true as const, data });
const refused = (status: number, message: string) =>
  Promise.resolve({ ok: false as const, status, message });

function apiWith(overrides: Partial<Record<keyof SpkPresetsApi, unknown>> = {}): SpkPresetsApi {
  return {
    list: vi.fn(() => ok(page)),
    modules: vi.fn(() => ok(modules)),
    save: vi.fn(),
    rename: vi.fn((id: number, body: { name: string }) =>
      ok({ preset: { ...brake, id, name: body.name } }),
    ),
    deactivate: vi.fn((id: number) =>
      ok({ preset: { ...brake, id, status: 'Inactive', allowedActions: ['rename'] } }),
    ),
    ...overrides,
  } as unknown as SpkPresetsApi;
}

async function open(api: SpkPresetsApi) {
  await act(async () => {
    render(<SpkPresets api={api} />);
  });
}

const panel = () => screen.getByRole('region', { name: 'SPK preset' });
const row = (name: string | RegExp) => screen.getByRole('row', { name });
const click = async (element: HTMLElement) => {
  await act(async () => {
    fireEvent.click(element);
  });
};

describe('SettingsSPKPresets (TASK-208, REQ-REG-003, DEC-162, DEC-163)', () => {
  it('REQ-REG-003 lists each preset with category, steps, version, used by and status', async () => {
    await open(apiWith());
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('SPK presets');
    const brakeRow = row(/^Brake job/);
    expect(brakeRow.textContent).toContain('Corrective');
    expect(brakeRow.textContent).toContain('v2');
    expect(brakeRow.textContent).toContain('Document type KIR');
    expect(brakeRow.textContent).toContain('Active');
    expect(row(/^Clutch/).textContent).toContain('Inactive');
    expect(screen.getByRole('link', { name: 'Back to Settings' }).getAttribute('href')).toBe(
      '/settings',
    );
  });

  it('NAV-3 searches by name and filters by category', async () => {
    await open(apiWith());
    fireEvent.change(screen.getByLabelText('Search presets'), { target: { value: 'clu' } });
    expect(screen.queryByRole('row', { name: /^Brake job/ })).toBeNull();
    expect(row(/^Clutch/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Search presets'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'Corrective' } });
    expect(row(/^Brake job/)).toBeTruthy();
    expect(screen.queryByRole('row', { name: /^Clutch/ })).toBeNull();
  });

  it('C-07 a row is selected by click or by Enter and Space, and the panel shows it', async () => {
    await open(apiWith());
    expect(row(/^Brake job/).getAttribute('aria-selected')).toBe('true');
    const clutchRow = row(/^Clutch/);
    expect(clutchRow.tabIndex).toBe(0);
    fireEvent.keyDown(clutchRow, { key: 'Enter' });
    expect(clutchRow.getAttribute('aria-selected')).toBe('true');
    expect(within(panel()).getByRole('heading', { level: 2 }).textContent).toContain('Clutch');
    expect(panel().textContent).toContain('Not offered to start an SPK from');
    expect(panel().textContent).toContain('Nothing uses this preset');
    fireEvent.keyDown(row(/^Brake job/), { key: ' ' });
    expect(panel().textContent).toContain('KIR');
    expect(panel().textContent).toContain('Follows the newest version of this preset');
  });

  it('REQ-REG-003 the panel shows the version, category, workshop flag and the steps read only', async () => {
    await open(apiWith());
    const facts = panel().textContent ?? '';
    expect(facts).toContain('Version');
    expect(facts).toContain('Corrective');
    expect(facts).toContain('Vehicle goes to the workshop');
    const steps = within(panel()).getAllByRole('listitem');
    expect(steps).toHaveLength(2);
    expect(steps[0]?.textContent).toContain('Dummy step');
    expect(steps[0]?.textContent).toContain('Check the brakes');
    expect(steps[0]?.textContent).toContain('Mechanic');
    expect(steps[1]?.textContent).toContain('Optional');
    expect(within(panel()).queryAllByRole('textbox')).toHaveLength(0);
  });

  it('DEC-163 headings run h1 then h2', async () => {
    await open(apiWith());
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.queryAllByRole('heading', { level: 3 })).toHaveLength(0);
  });

  it('DEC-93 New preset and Edit steps come from the page action compose', async () => {
    await open(apiWith());
    expect(screen.getByRole('link', { name: 'New preset' }).getAttribute('href')).toBe(
      '/spk/new?from=presets',
    );
    expect(
      screen.getByRole('link', { name: 'Edit steps in Create SPK' }).getAttribute('href'),
    ).toBe('/spk/new?preset=12&from=presets');
    cleanup();
    await open(apiWith({ list: vi.fn(() => ok({ ...page, allowedActions: ['create'] })) }));
    expect(screen.queryByRole('link', { name: 'New preset' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Edit steps in Create SPK' })).toBeNull();
  });

  it('DEC-93 Rename and Deactivate come from the preset actions', async () => {
    await open(apiWith());
    fireEvent.click(row(/^Clutch/));
    expect(within(panel()).getByRole('button', { name: 'Rename' })).toBeTruthy();
    expect(within(panel()).queryByRole('button', { name: 'Deactivate' })).toBeNull();
  });

  it('DEC-163 Rename focuses the name with its text selected, sends currentName and returns focus', async () => {
    const api = apiWith();
    await open(api);
    const rename = within(panel()).getByRole('button', { name: 'Rename' });
    await click(rename);
    const dialog = screen.getByRole('dialog', { name: 'Rename Brake job' });
    const input = within(dialog).getByLabelText('Name') as HTMLInputElement;
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe('Brake job'.length);
    expect(dialog.textContent).toContain('Every version of this preset gets the new name.');
    fireEvent.change(input, { target: { value: 'Brake service' } });
    await act(async () => {
      fireEvent.submit(input);
    });
    expect(api.rename).toHaveBeenCalledWith(
      12,
      { name: 'Brake service', currentName: 'Brake job' },
      expect.any(String),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement?.textContent).toBe('Rename');
  });

  it('C-34 a refused rename shows its sentence tied to the field', async () => {
    const api = apiWith({
      rename: vi.fn(() => refused(409, 'Another preset already has this name.')),
    });
    await open(api);
    await click(within(panel()).getByRole('button', { name: 'Rename' }));
    const dialog = screen.getByRole('dialog', { name: 'Rename Brake job' });
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Clutch' } });
    await click(within(dialog).getByRole('button', { name: 'Rename' }));
    const alert = within(dialog).getByRole('alert');
    expect(alert.textContent).toBe('Another preset already has this name.');
    expect(within(dialog).getByLabelText('Name').getAttribute('aria-describedby')).toBe(alert.id);
  });

  it('NFR-03 a 409 on Rename reloads the page, so the next try sends the fresh name', async () => {
    const list = vi
      .fn()
      .mockReturnValueOnce(ok(page))
      .mockReturnValue(ok({ ...page, presets: [{ ...brake, name: 'Brake job B' }, clutch] }));
    const api = apiWith({
      list,
      rename: vi.fn(() => refused(409, 'Someone changed this record. Open it again.')),
    });
    await open(api);
    await click(within(panel()).getByRole('button', { name: 'Rename' }));
    const dialog = screen.getByRole('dialog', { name: 'Rename Brake job' });
    await click(within(dialog).getByRole('button', { name: 'Rename' }));
    expect(within(dialog).getByRole('alert').textContent).toBe(
      'Someone changed this record. Open it again.',
    );
    expect(list).toHaveBeenCalledTimes(2);
    expect(row(/^Brake job B/)).toBeTruthy();
  });

  it('NFR-03 a 409 on Deactivate shows its sentence and reloads the page', async () => {
    const api = apiWith({
      deactivate: vi.fn(() => refused(409, 'Someone changed this record. Open it again.')),
    });
    await open(api);
    await click(within(panel()).getByRole('button', { name: 'Deactivate' }));
    await click(
      within(screen.getByRole('dialog', { name: 'Deactivate Brake job?' })).getByRole('button', {
        name: 'Deactivate',
      }),
    );
    expect(within(panel()).getByRole('alert').textContent).toBe(
      'Someone changed this record. Open it again.',
    );
    expect(api.list).toHaveBeenCalledTimes(2);
  });

  it('C-32 Deactivate asks first, then shows the preset Inactive', async () => {
    const api = apiWith();
    await open(api);
    await click(within(panel()).getByRole('button', { name: 'Deactivate' }));
    const confirm = screen.getByRole('dialog', { name: 'Deactivate Brake job?' });
    await click(within(confirm).getByRole('button', { name: 'Deactivate' }));
    expect(api.deactivate).toHaveBeenCalledWith(12, expect.any(String));
    expect(api.list).toHaveBeenCalledTimes(2);
  });

  it('C-34 a refused page shows its sentence', async () => {
    await open(apiWith({ list: vi.fn(() => refused(403, 'You may not open this page.')) }));
    expect(screen.getByRole('alert').textContent).toBe('You may not open this page.');
  });
});
