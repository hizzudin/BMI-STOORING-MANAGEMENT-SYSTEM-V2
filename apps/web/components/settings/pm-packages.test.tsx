import type {
  PmPackage,
  PmPackageListResponse,
  PmPackageRequest,
  PmPackageUpdateRequest,
} from '@bmi/shared';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PmPackagesApi } from '../../lib/pm-packages-api';
import { PmPackages } from './PmPackages';

afterEach(cleanup);

const preset = { id: 9, name: 'TH-20K', version: 4, active: true };
const active: PmPackage = {
  id: 1,
  code: 'PM-1',
  name: 'TH 10.000 km',
  vehicleClassId: 1,
  vehicleClassName: 'Tractor head',
  unitKind: 'Powered',
  intervalKm: 10000,
  intervalDays: 180,
  presetId: 9,
  preset,
  isActive: true,
  status: 'Active',
  tasks: [
    { id: 1, description: 'Engine oil and filter' },
    { id: 2, description: 'Diesel filter' },
  ],
  version: 1,
  allowedActions: ['edit', 'deactivate'],
};
const inactivePreset = { id: 10, name: 'Pickup PM', version: 1, active: false };
const inactive: PmPackage = {
  ...active,
  id: 2,
  code: 'PM-HILUX',
  name: 'Pickup 10.000 km',
  vehicleClassId: 2,
  vehicleClassName: 'Trailer tail',
  unitKind: 'Towed',
  intervalKm: null,
  presetId: 10,
  preset: inactivePreset,
  isActive: false,
  status: 'Inactive',
  tasks: [{ id: 3, description: 'Air filter' }],
  allowedActions: ['edit', 'activate'],
};
const page: PmPackageListResponse = {
  packages: [active, inactive],
  classes: [
    { id: 1, code: 'Tractor_Head', name: 'Tractor head', unitKind: 'Powered', isActive: true },
    { id: 2, code: 'Trailer_Tail', name: 'Trailer tail', unitKind: 'Towed', isActive: true },
  ],
  presets: [preset, inactivePreset],
  allowedActions: ['create'],
};

const ok = <T,>(data: T) => Promise.resolve({ ok: true as const, data });
const refused = (status: number, message: string) =>
  Promise.resolve({ ok: false as const, status, message });

function apiWith(overrides: Partial<Record<keyof PmPackagesApi, unknown>> = {}): PmPackagesApi {
  return {
    list: vi.fn(() => ok(page)),
    create: vi.fn((body: PmPackageRequest) =>
      ok({ pmPackage: { ...active, id: 5, code: body.code, name: body.name, version: 1 } }),
    ),
    update: vi.fn((id: number, body: PmPackageUpdateRequest) =>
      ok({ pmPackage: { ...active, id, name: body.name, version: 2 } }),
    ),
    deactivate: vi.fn((id: number) =>
      ok({
        pmPackage: {
          ...active,
          id,
          isActive: false,
          status: 'Inactive',
          version: 2,
          allowedActions: ['edit', 'activate'],
        },
      }),
    ),
    activate: vi.fn((id: number) =>
      ok({
        pmPackage: {
          ...active,
          id,
          isActive: true,
          status: 'Active',
          version: 3,
          allowedActions: ['edit', 'deactivate'],
        },
      }),
    ),
    ...overrides,
  } as unknown as PmPackagesApi;
}

async function open(api: PmPackagesApi) {
  await act(async () => {
    render(<PmPackages api={api} />);
  });
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const panel = () => screen.getByRole('region', { name: 'PM package' });
const row = (name: string | RegExp) =>
  screen.getByRole('row', {
    name: typeof name === 'string' ? new RegExp(escape(name)) : name,
  });
const click = async (element: HTMLElement) => {
  await act(async () => {
    fireEvent.click(element);
  });
};
const change = async (element: HTMLElement, value: string) => {
  await act(async () => {
    fireEvent.change(element, { target: { value } });
  });
};
const textOf = (element: HTMLElement) => element.textContent ?? '';

describe('SettingsPMPackages (TASK-209, REQ-REG-007, DEC-164, DEC-165)', () => {
  it('REQ-REG-007 lists the packages with class, interval, preset and status; the panel shows the record', async () => {
    await open(apiWith());
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('PM packages');
    expect(textOf(row('TH 10.000 km'))).toContain('Tractor head');
    expect(textOf(row('TH 10.000 km'))).toContain('10.000 km or 180 days');
    expect(textOf(row('TH 10.000 km'))).toContain('TH-20K v4');
    expect(textOf(row('TH 10.000 km'))).toContain('Active');

    await click(row('TH 10.000 km'));
    expect(textOf(panel())).toContain('TH 10.000 km');
    expect(textOf(panel())).toContain('PM-1');
    expect(
      within(panel()).getByRole('list', { name: 'Tasks' }).querySelectorAll('li'),
    ).toHaveLength(2);
    expect(within(panel()).getByRole('button', { name: 'Deactivate' })).toBeTruthy();
    expect(within(panel()).getByRole('button', { name: 'Edit package' })).toBeTruthy();
  });

  it('DEC-164 an inactive package shows the note and Activate; an inactive preset is named as such', async () => {
    await open(apiWith());
    await click(row('Pickup 10.000 km'));
    expect(textOf(panel())).toContain('Inactive');
    expect(textOf(panel())).toContain('Not offered for new alerts or schedules');
    expect(textOf(panel())).toContain('Pickup PM v1 (inactive)');
    expect(within(panel()).getByRole('button', { name: 'Activate' })).toBeTruthy();
    expect(within(panel()).queryByRole('button', { name: 'Deactivate' })).toBeNull();
  });

  it('DEC-164 the class filter narrows the table and the search matches the code and the name', async () => {
    await open(apiWith());
    await change(screen.getByLabelText('Vehicle class'), '2');
    expect(screen.queryByRole('row', { name: /TH 10\.000 km/ })).toBeNull();
    expect(row('Pickup 10.000 km')).toBeTruthy();
    await change(screen.getByLabelText('Vehicle class'), '');
    await change(screen.getByLabelText('Search packages'), 'pm-1');
    expect(row('TH 10.000 km')).toBeTruthy();
    await change(screen.getByLabelText('Search packages'), 'nothing');
    expect(screen.queryByRole('row', { name: /TH 10\.000 km/ })).toBeNull();
  });

  it('DEC-164 DEC-165 New package sends the class, the preset and the ordered tasks; a Towed class hides km', async () => {
    const api = apiWith();
    await open(api);
    await click(screen.getByRole('button', { name: 'New package' }));
    const dialog = screen.getByRole('dialog', { name: 'New package' });
    await change(within(dialog).getByLabelText('Package code'), 'PM-4');
    await change(within(dialog).getByLabelText('Name'), 'TH 50.000 km');
    await change(within(dialog).getByLabelText('Vehicle class'), '1');
    await change(within(dialog).getByLabelText('Interval in km'), '50000');
    await change(within(dialog).getByLabelText('Interval in days'), '365');
    await change(within(dialog).getByLabelText('SPK preset'), '9');
    await change(within(dialog).getByLabelText('Task 1'), 'Engine oil');
    await click(within(dialog).getByRole('button', { name: 'Add task' }));
    await change(within(dialog).getByLabelText('Task 2'), 'Diesel filter');
    await click(within(dialog).getByRole('button', { name: 'Save package' }));
    expect(api.create).toHaveBeenCalledWith(
      {
        code: 'PM-4',
        name: 'TH 50.000 km',
        vehicleClassId: 1,
        intervalKm: 50000,
        intervalDays: 365,
        presetId: 9,
        tasks: ['Engine oil', 'Diesel filter'],
      },
      expect.any(String),
    );
    expect(screen.queryByRole('dialog', { name: 'New package' })).toBeNull();

    await click(screen.getByRole('button', { name: 'New package' }));
    const towed = screen.getByRole('dialog', { name: 'New package' });
    await change(within(towed).getByLabelText('Vehicle class'), '2');
    expect(within(towed).queryByLabelText('Interval in km')).toBeNull();
    expect(textOf(within(towed).getByText('A Towed class uses days only.'))).toBe(
      'A Towed class uses days only.',
    );
  });

  it('DEC-165 B4 an edit keeps a named inactive preset and sends the version', async () => {
    const api = apiWith();
    await open(api);
    await click(row('Pickup 10.000 km'));
    await click(within(panel()).getByRole('button', { name: 'Edit package' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit package' });
    const classField = within(dialog).getByLabelText('Vehicle class') as HTMLSelectElement;
    expect(classField.disabled).toBe(true);
    const select = within(dialog).getByLabelText('SPK preset') as HTMLSelectElement;
    expect(select.value).toBe('10');
    expect(select.options[select.selectedIndex]?.textContent).toContain('(inactive)');
    await change(within(dialog).getByLabelText('Name'), 'Pickup 20.000 km');
    await click(within(dialog).getByRole('button', { name: 'Save package' }));
    expect(api.update).toHaveBeenCalledWith(
      2,
      expect.objectContaining({ name: 'Pickup 20.000 km', presetId: 10, version: 1 }),
      expect.any(String),
    );
  });

  it('DEC-165 S7 a code conflict sits under the code field and a stale save reloads the page', async () => {
    const list = vi.fn(() => ok(page));
    const api = apiWith({
      list,
      update: vi.fn(() => refused(409, 'Another package of this class already has this code.')),
    });
    await open(api);
    await click(row('TH 10.000 km'));
    await click(within(panel()).getByRole('button', { name: 'Edit package' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit package' });
    await click(within(dialog).getByRole('button', { name: 'Save package' }));
    const code = within(dialog).getByLabelText('Package code');
    expect(code.getAttribute('aria-invalid')).toBe('true');
    expect(textOf(within(dialog).getByRole('alert'))).toContain(
      'Another package of this class already has this code.',
    );
    cleanup();
    list.mockClear();
    const stale = apiWith({
      list,
      update: vi.fn(() =>
        refused(409, 'Someone else saved this record first. Reload it and try again.'),
      ),
    });
    await open(stale);
    await click(row('TH 10.000 km'));
    await click(within(panel()).getByRole('button', { name: 'Edit package' }));
    await click(
      within(screen.getByRole('dialog', { name: 'Edit package' })).getByRole('button', {
        name: 'Save package',
      }),
    );
    expect(list).toHaveBeenCalled();
  });

  it('DEC-164 Deactivate asks first and Activate calls the API', async () => {
    const api = apiWith();
    await open(api);
    await click(row('TH 10.000 km'));
    await click(within(panel()).getByRole('button', { name: 'Deactivate' }));
    const confirm = screen.getByRole('dialog', { name: 'Deactivate TH 10.000 km?' });
    expect(textOf(confirm)).toContain(
      'It is no longer offered for new alerts or schedules; existing schedules, alerts and SPKs keep it.',
    );
    await click(within(confirm).getByRole('button', { name: 'Deactivate' }));
    expect(api.deactivate).toHaveBeenCalledWith(1, { version: 1 }, expect.any(String));

    await click(row('Pickup 10.000 km'));
    await click(within(panel()).getByRole('button', { name: 'Activate' }));
    expect(api.activate).toHaveBeenCalledWith(2, { version: 1 }, expect.any(String));
  });

  it('DEC-165 the task list adds, moves and removes with focus and an announcement', async () => {
    await open(apiWith());
    await click(screen.getByRole('button', { name: 'New package' }));
    const dialog = screen.getByRole('dialog', { name: 'New package' });
    await change(within(dialog).getByLabelText('Task 1'), 'A');
    await click(within(dialog).getByRole('button', { name: 'Add task' }));
    await change(within(dialog).getByLabelText('Task 2'), 'B');
    expect(document.activeElement).toBe(within(dialog).getByLabelText('Task 2'));
    await click(within(dialog).getAllByRole('button', { name: 'Move task up' })[1] as HTMLElement);
    expect((within(dialog).getByLabelText('Task 1') as HTMLInputElement).value).toBe('B');
    expect((within(dialog).getByLabelText('Task 2') as HTMLInputElement).value).toBe('A');
    // Move keeps focus on the moved task's other button at the top edge.
    expect(document.activeElement).toBe(
      within(dialog).getAllByRole('button', { name: 'Move task down' })[0],
    );
    await click(
      within(dialog).getAllByRole('button', { name: 'Move task down' })[0] as HTMLElement,
    );
    expect((within(dialog).getByLabelText('Task 1') as HTMLInputElement).value).toBe('A');
    // The grip drags a task to another row.
    const rows = Array.from(dialog.querySelectorAll('.pm-task')) as HTMLElement[];
    const grips = within(dialog).getAllByTitle('Drag the task');
    await act(async () => {
      fireEvent.dragStart(grips[1] as HTMLElement, { dataTransfer: { effectAllowed: '' } });
    });
    await act(async () => {
      fireEvent.dragOver(rows[0] as HTMLElement, { dataTransfer: {} });
      fireEvent.drop(rows[0] as HTMLElement, { dataTransfer: {} });
    });
    expect((within(dialog).getByLabelText('Task 1') as HTMLInputElement).value).toBe('B');
    await click(within(dialog).getAllByRole('button', { name: 'Remove task' })[1] as HTMLElement);
    expect(within(dialog).getAllByLabelText(/^Task \d+$/)).toHaveLength(1);
    expect(textOf(within(dialog).getByRole('status'))).toContain('Task removed.');
  });

  it('DEC-165 S11 the dialog is modal and keeps Tab inside', async () => {
    await open(apiWith());
    await click(screen.getByRole('button', { name: 'New package' }));
    const dialog = screen.getByRole('dialog', { name: 'New package' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const save = within(dialog).getByRole('button', { name: 'Save package' });
    save.focus();
    await act(async () => {
      fireEvent.keyDown(dialog, { key: 'Tab' });
    });
    expect(document.activeElement).toBe(within(dialog).getByLabelText('Package code'));
    await act(async () => {
      fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
    });
    expect(document.activeElement).toBe(save);
  });

  it('DEC-165 S7 a blank code shows under its field and takes the focus', async () => {
    await open(apiWith());
    await click(screen.getByRole('button', { name: 'New package' }));
    const dialog = screen.getByRole('dialog', { name: 'New package' });
    await click(within(dialog).getByRole('button', { name: 'Save package' }));
    const code = within(dialog).getByLabelText('Package code');
    expect(code.getAttribute('aria-invalid')).toBe('true');
    expect(textOf(within(dialog).getByRole('alert'))).toContain('Enter a package code.');
    expect(document.activeElement).toBe(code);
  });

  it('DEC-165 S7 a preset that is no longer offered shows under the preset', async () => {
    const api = apiWith({
      update: vi.fn(() => refused(409, 'This preset is no longer offered.')),
    });
    await open(api);
    await click(row('TH 10.000 km'));
    await click(within(panel()).getByRole('button', { name: 'Edit package' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit package' });
    await click(within(dialog).getByRole('button', { name: 'Save package' }));
    const select = within(dialog).getByLabelText('SPK preset');
    expect(select.getAttribute('aria-invalid')).toBe('true');
    expect(textOf(within(dialog).getByRole('alert'))).toContain(
      'This preset is no longer offered.',
    );
  });

  it('NFR-01 a retry of a refused save sends the same Idempotency-Key', async () => {
    const create = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false as const,
        status: 409,
        message: 'Another package of this class already has this code.',
      })
      .mockResolvedValueOnce({
        ok: true as const,
        data: { pmPackage: { ...active, id: 5, version: 1 } },
      });
    const api = apiWith({ create });
    await open(api);
    await click(screen.getByRole('button', { name: 'New package' }));
    const dialog = screen.getByRole('dialog', { name: 'New package' });
    await change(within(dialog).getByLabelText('Package code'), 'PM-9');
    await change(within(dialog).getByLabelText('Name'), 'TH 50.000 km');
    await change(within(dialog).getByLabelText('Vehicle class'), '1');
    await change(within(dialog).getByLabelText('Interval in km'), '50000');
    await change(within(dialog).getByLabelText('Interval in days'), '365');
    await change(within(dialog).getByLabelText('Task 1'), 'Engine oil');
    await click(within(dialog).getByRole('button', { name: 'Save package' }));
    expect(textOf(within(dialog).getByRole('alert'))).toContain('already has this code');
    await click(within(dialog).getByRole('button', { name: 'Save package' }));
    expect(create).toHaveBeenCalledTimes(2);
    expect((create.mock.calls[0] as [unknown, string])[1]).toBe(
      (create.mock.calls[1] as [unknown, string])[1],
    );
  });

  it('DEC-165 a successful save announces Package saved.', async () => {
    await open(apiWith());
    await click(screen.getByRole('button', { name: 'New package' }));
    const dialog = screen.getByRole('dialog', { name: 'New package' });
    await change(within(dialog).getByLabelText('Package code'), 'PM-7');
    await change(within(dialog).getByLabelText('Name'), 'TH 70.000 km');
    await change(within(dialog).getByLabelText('Vehicle class'), '1');
    await change(within(dialog).getByLabelText('Interval in km'), '70000');
    await change(within(dialog).getByLabelText('Interval in days'), '365');
    await change(within(dialog).getByLabelText('Task 1'), 'Engine oil');
    await click(within(dialog).getByRole('button', { name: 'Save package' }));
    expect(screen.queryByRole('dialog', { name: 'New package' })).toBeNull();
    expect(textOf(screen.getByRole('status'))).toContain('Package saved.');
  });

  it('DEC-164 C-07 a row is selected with Enter and carries aria-selected', async () => {
    await open(apiWith());
    const second = row('Pickup 10.000 km');
    expect(second.getAttribute('aria-selected')).toBe('false');
    await act(async () => {
      fireEvent.keyDown(second, { key: 'Enter' });
    });
    expect(screen.getByRole('region', { name: 'PM package' })).toBeTruthy();
    expect(row('Pickup 10.000 km').getAttribute('aria-selected')).toBe('true');
  });

  it('DEC-165 C-13 a dirty dialog asks before it closes', async () => {
    await open(apiWith());
    await click(screen.getByRole('button', { name: 'New package' }));
    const dialog = screen.getByRole('dialog', { name: 'New package' });
    await change(within(dialog).getByLabelText('Package code'), 'PM-9');
    await click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('dialog', { name: 'Discard your changes?' })).toBeTruthy();
    await click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByRole('dialog', { name: 'New package' })).toBeTruthy();
    await click(screen.getByRole('button', { name: 'Cancel' }));
    await click(screen.getByRole('button', { name: 'Discard' }));
    expect(screen.queryByRole('dialog', { name: 'New package' })).toBeNull();
  });

  it('REQ-REG-007 the empty page says how to start', async () => {
    await open(
      apiWith({
        list: vi.fn(() =>
          ok({
            packages: [],
            classes: page.classes,
            presets: [],
            allowedActions: ['create'],
          }),
        ),
      }),
    );
    expect(
      textOf(screen.getByText('No PM packages yet. Create the first package for a vehicle class.')),
    ).toContain('No PM packages yet');
  });
});
