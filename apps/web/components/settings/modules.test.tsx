import type { AssignmentModule, AssignmentModuleListResponse } from '@bmi/shared';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RegistryApi } from '../../lib/registry-api';
import { Modules } from './Modules';

afterEach(cleanup);

const module = (code: string, name: string, change: Partial<AssignmentModule> = {}) =>
  ({
    code,
    name,
    uiComponent: `${code}Step`,
    configSchema: null,
    creationSchema: null,
    executorRoles: ['Warehouse_Manager'],
    costKind: 'Parts',
    tracksWorkTime: true,
    isActive: true,
    sortOrder: 1,
    implemented: true,
    offered: true,
    version: 1,
    status: 'Active',
    openSpkCount: 0,
    openSpks: [],
    allowedActions: ['rename', 'deactivate'],
    ...change,
  }) as AssignmentModule;

const stock = module('Stock_X', 'Stock', {
  openSpkCount: 3,
  openSpks: [
    { id: 41, spkNumber: 'SPK-2611280004' },
    { id: 40, spkNumber: 'SPK-2611270012' },
  ],
});
const purchase = module('Purchase_X', 'Part Purchase', { sortOrder: 2 });
const wheel = module('Wheel_X', 'Wheel alignment', {
  sortOrder: 3,
  implemented: false,
  offered: false,
  status: 'Not_in_code',
});
const documents = module('Document_X', 'Document', {
  sortOrder: 4,
  isActive: false,
  offered: false,
  status: 'Inactive',
  allowedActions: ['rename', 'activate'],
});

const pageOf = (
  items: AssignmentModule[],
  allowedActions: AssignmentModuleListResponse['allowedActions'] = ['reorder', 'openSpk'],
): AssignmentModuleListResponse => ({ items, allowedActions });

const ok = <T,>(data: T) => Promise.resolve({ ok: true as const, data });
const refused = (status: number, message: string) =>
  Promise.resolve({ ok: false as const, status, message });

function apiWith(
  overrides: Partial<RegistryApi> = {},
  page = pageOf([stock, purchase, wheel, documents]),
): RegistryApi {
  const find = (code: string) => page.items.find((m) => m.code === code) as AssignmentModule;
  return {
    list: vi.fn(() => ok(page)),
    rename: vi.fn((code: string, body: { name: string; version: number }) =>
      ok({ ...find(code), name: body.name.trim(), version: body.version + 1 }),
    ),
    reorder: vi.fn((body: { items: { code: string; version: number }[] }) =>
      ok(
        pageOf(
          body.items.map((item, index) => ({
            ...find(item.code),
            sortOrder: index + 1,
            version: item.version + 1,
          })),
        ),
      ),
    ),
    deactivate: vi.fn((code: string) =>
      ok({
        ...find(code),
        isActive: false,
        status: 'Inactive' as const,
        version: 2,
        allowedActions: ['rename', 'activate'] as AssignmentModule['allowedActions'],
      }),
    ),
    activate: vi.fn((code: string) =>
      ok({
        ...find(code),
        isActive: true,
        status: 'Active' as const,
        version: 2,
        allowedActions: ['rename', 'deactivate'] as AssignmentModule['allowedActions'],
      }),
    ),
    ...overrides,
  } as RegistryApi;
}

async function show(api = apiWith()) {
  await act(async () => {
    render(<Modules api={api} />);
  });
  return api;
}

const panel = () => screen.getByRole('region', { name: 'Module' });
const rowNames = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((row) => row.querySelector('td b')?.textContent);
const click = async (element: HTMLElement) => {
  await act(async () => {
    fireEvent.click(element);
  });
};
const rowOf = (name: string) => screen.getByRole('row', { name: new RegExp(name) });
const select = (name: string) => click(rowOf(name));
const nameInput = () => within(panel()).getByLabelText('Name') as HTMLInputElement;

describe('TASK-215 Settings Modules page (REQ-REG-008, REQ-REG-005, DEC-150, DEC-151)', () => {
  it('REQ-REG-008 lists modules in palette order with status pills and open SPK counts', async () => {
    await show();
    expect(screen.getByRole('heading', { level: 1, name: 'Modules' })).toBeTruthy();
    expect(rowNames()).toEqual(['Stock', 'Part Purchase', 'Wheel alignment', 'Document']);
    expect(rowOf('Wheel alignment').textContent).toContain('Not in code');
    expect(rowOf('Wheel alignment').textContent).toContain('Wheel_X');
    expect(rowOf('Document').textContent).toContain('Inactive');
    expect(rowOf('Stock').textContent).toContain('Active');
    expect(rowOf('Stock').textContent).toContain('Warehouse Manager');
    expect(within(rowOf('Stock')).getAllByRole('cell').at(-1)?.textContent).toBe('3');
  });

  it('REQ-REG-008 selecting a row fills the panel; Not in code shows its sentence', async () => {
    await show();
    expect((within(panel()).getByLabelText('Code') as HTMLInputElement).value).toBe('Stock_X');
    expect(panel().textContent).toContain('Yes');
    await select('Wheel alignment');
    expect(panel().textContent).toContain(
      'This module has no code yet; it is not offered in Create SPK.',
    );
    expect(nameInput().value).toBe('Wheel alignment');
  });

  it('REQ-REG-008 open SPK numbers are links to SPKDetail only when the page lists openSpk', async () => {
    await show();
    const link = within(panel()).getByRole('link', { name: 'SPK-2611280004' });
    expect(link.getAttribute('href')).toBe('/spk/41');
    cleanup();
    await show(apiWith({}, pageOf([stock], ['reorder'])));
    expect(within(panel()).queryByRole('link', { name: 'SPK-2611280004' })).toBeNull();
    expect(within(panel()).getByText('SPK-2611280004')).toBeTruthy();
  });

  it('REQ-REG-008 Save sends the trimmed name with the version and shows Saved.', async () => {
    const api = await show();
    fireEvent.change(nameInput(), { target: { value: '  Gudang ' } });
    await click(within(panel()).getByRole('button', { name: 'Save' }));
    expect(api.rename).toHaveBeenCalledWith(
      'Stock_X',
      { name: 'Gudang', version: 1 },
      expect.any(String),
    );
    expect(within(panel()).getByRole('status').textContent).toBe('Saved.');
    expect(rowNames()[0]).toBe('Gudang');
  });

  it('REQ-REG-008 Discard changes and selecting another row with a dirty name ask first', async () => {
    await show();
    fireEvent.change(nameInput(), { target: { value: 'Changed' } });
    await select('Part Purchase');
    const dialog = screen.getByRole('dialog', { name: 'Discard your changes?' });
    await click(within(dialog).getByRole('button', { name: 'Discard' }));
    expect((within(panel()).getByLabelText('Code') as HTMLInputElement).value).toBe('Purchase_X');
    fireEvent.change(nameInput(), { target: { value: 'Other' } });
    await click(within(panel()).getByRole('button', { name: 'Discard changes' }));
    const again = screen.getByRole('dialog', { name: 'Discard your changes?' });
    await click(within(again).getByRole('button', { name: 'Discard' }));
    expect(nameInput().value).toBe('Part Purchase');
  });

  it('REQ-REG-008 Move up and Move down change the local order, say so, and stop at the ends', async () => {
    await show();
    expect(screen.getByRole('button', { name: 'Move up' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('button', { name: 'Save order' }).hasAttribute('disabled')).toBe(true);
    await click(screen.getByRole('button', { name: 'Move down' }));
    expect(rowNames()).toEqual(['Part Purchase', 'Stock', 'Wheel alignment', 'Document']);
    expect(screen.getByText('Palette order changed.')).toBeTruthy();
    await select('Document');
    expect(screen.getByRole('button', { name: 'Move down' }).hasAttribute('disabled')).toBe(true);
  });

  it('REQ-REG-008 Save order sends every code with its version in the new order', async () => {
    const api = await show();
    await select('Wheel alignment');
    await click(screen.getByRole('button', { name: 'Move up' }));
    await click(screen.getByRole('button', { name: 'Save order' }));
    expect(api.reorder).toHaveBeenCalledWith(
      {
        items: [
          { code: 'Stock_X', version: 1 },
          { code: 'Wheel_X', version: 1 },
          { code: 'Purchase_X', version: 1 },
          { code: 'Document_X', version: 1 },
        ],
      },
      expect.any(String),
    );
    expect(screen.queryByText('Palette order changed.')).toBeNull();
    expect(screen.getByRole('button', { name: 'Save order' }).hasAttribute('disabled')).toBe(true);
  });

  it('REQ-REG-008 a drop moves the dragged row before the target; a drop on itself changes nothing', async () => {
    await show();
    fireEvent.dragStart(rowOf('Document'));
    fireEvent.dragOver(rowOf('Stock'));
    fireEvent.drop(rowOf('Stock'));
    expect(rowNames()).toEqual(['Document', 'Stock', 'Part Purchase', 'Wheel alignment']);
    fireEvent.dragStart(rowOf('Stock'));
    fireEvent.drop(rowOf('Stock'));
    expect(rowNames()).toEqual(['Document', 'Stock', 'Part Purchase', 'Wheel alignment']);
  });

  it('REQ-REG-008 DEC-151 reorder, then rename, then Save order sends the renamed module new version', async () => {
    const api = await show();
    await click(screen.getByRole('button', { name: 'Move down' }));
    fireEvent.change(nameInput(), { target: { value: 'Gudang' } });
    await click(within(panel()).getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Palette order changed.')).toBeTruthy();
    await click(screen.getByRole('button', { name: 'Save order' }));
    expect(api.reorder).toHaveBeenCalledWith(
      {
        items: [
          { code: 'Purchase_X', version: 1 },
          { code: 'Stock_X', version: 2 },
          { code: 'Wheel_X', version: 1 },
          { code: 'Document_X', version: 1 },
        ],
      },
      expect.any(String),
    );
  });

  it('REQ-REG-008 without reorder there is no grip and no order buttons; without rename the name is read only', async () => {
    const readOnly = module('Stock_X', 'Stock', { allowedActions: [] });
    await show(apiWith({}, pageOf([readOnly], ['openSpk'])));
    expect(screen.queryByRole('button', { name: 'Move up' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save order' })).toBeNull();
    expect(rowOf('Stock').getAttribute('draggable')).not.toBe('true');
    expect(nameInput().hasAttribute('readonly')).toBe(true);
    expect(within(panel()).queryByRole('button', { name: 'Save' })).toBeNull();
    expect(within(panel()).queryByRole('button', { name: 'Deactivate' })).toBeNull();
  });

  it('REQ-REG-005 Deactivate names the open SPK count and needs a reason', async () => {
    const api = await show();
    await click(within(panel()).getByRole('button', { name: 'Deactivate' }));
    const dialog = screen.getByRole('dialog', { name: 'Deactivate Stock?' });
    expect(dialog.textContent).toContain('3 open SPKs keep their Stock steps');
    const confirm = within(dialog).getByRole('button', { name: 'Deactivate' });
    expect(confirm.hasAttribute('disabled')).toBe(true);
    fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'Replaced' } });
    await click(confirm);
    expect(api.deactivate).toHaveBeenCalledWith(
      'Stock_X',
      { reason: 'Replaced' },
      expect.any(String),
    );
    expect(rowOf('Stock').textContent).toContain('Inactive');
    expect(within(panel()).getByRole('button', { name: 'Activate' })).toBeTruthy();
  });

  it('REQ-REG-005 Activate an inactive module with a reason', async () => {
    const api = await show();
    await select('Document');
    await click(within(panel()).getByRole('button', { name: 'Activate' }));
    const dialog = screen.getByRole('dialog', { name: 'Activate Document?' });
    fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'Back' } });
    await click(within(dialog).getByRole('button', { name: 'Activate' }));
    expect(api.activate).toHaveBeenCalledWith('Document_X', { reason: 'Back' }, expect.any(String));
    expect(rowOf('Document').textContent).not.toContain('Inactive');
  });

  it('REQ-REG-008 NFR-03 a 409 shows its sentence and reloads the list', async () => {
    const message = 'Someone else saved this record first. Reload it and try again.';
    const api = await show(apiWith({ rename: vi.fn(() => refused(409, message)) }));
    fireEvent.change(nameInput(), { target: { value: 'Gudang' } });
    await click(within(panel()).getByRole('button', { name: 'Save' }));
    expect(screen.getByText(message)).toBeTruthy();
    expect(api.list).toHaveBeenCalledTimes(2);
  });

  it('REQ-REG-001 merge review 2 a keyboard user selects a row with Enter and moves it with Move up', async () => {
    await show();
    const row = rowOf('Wheel alignment');
    expect(row.getAttribute('tabindex')).toBe('0');
    await act(async () => {
      row.focus();
      fireEvent.keyDown(row, { key: 'Enter' });
    });
    expect((within(panel()).getByLabelText('Code') as HTMLInputElement).value).toBe('Wheel_X');
    await act(async () => {
      fireEvent.keyDown(rowOf('Document'), { key: ' ' });
    });
    expect((within(panel()).getByLabelText('Code') as HTMLInputElement).value).toBe('Document_X');
    await click(screen.getByRole('button', { name: 'Move up' }));
    expect(rowNames()).toEqual(['Stock', 'Part Purchase', 'Document', 'Wheel alignment']);
  });

  it('REQ-REG-005 merge review 3 a 403 (already in that state) shows its sentence and reloads the list', async () => {
    const message = 'This module is already inactive.';
    const api = await show(apiWith({ deactivate: vi.fn(() => refused(403, message)) }));
    await click(within(panel()).getByRole('button', { name: 'Deactivate' }));
    const dialog = screen.getByRole('dialog', { name: 'Deactivate Stock?' });
    fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'Late' } });
    await click(within(dialog).getByRole('button', { name: 'Deactivate' }));
    expect(screen.getByText(message)).toBeTruthy();
    expect(api.list).toHaveBeenCalledTimes(2);
  });

  it('REQ-REG-008 an empty registry renders the table and no order changes', async () => {
    await show(apiWith({}, pageOf([])));
    expect(screen.getByRole('table')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Move up' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('button', { name: 'Move down' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('button', { name: 'Save order' }).hasAttribute('disabled')).toBe(true);
    expect(screen.queryByRole('region', { name: 'Module' })).toBeNull();
  });
});
