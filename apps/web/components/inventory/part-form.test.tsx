import type { Part, PartDetailResponse } from '@bmi/shared';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PartsApi } from '../../lib/parts-api';
import { PartForm } from './PartForm';

// TASK-302 (specs/design.md 5.39, DEC-178): AddPart, PartEdit and PartDeactivate.
afterEach(cleanup);

const LOCK = 'SKU and unit are locked: an SPK or a document names this part.';
const part: Part = {
  id: 4,
  sku: 'FLT-AIR-03',
  name: 'Air filter',
  category: 'Filter',
  unit: 'pcs',
  brand: 'Sakura',
  quantity: '0.00',
  reorderPoint: '2.00',
  averageCost: '270000.0000',
  rack: 'A-12',
  status: 'Out of stock',
  isActive: true,
  version: 3,
  allowedActions: ['edit', 'deactivate'],
};
const detail: PartDetailResponse = {
  part,
  lock: null,
  deactivateBlock: null,
  categories: ['Filter', 'Oil', 'Ban dalam'],
  usedOn: { total: 0, rows: [] },
};

const ok = <T,>(data: T) => Promise.resolve({ ok: true as const, data });
const refused = (status: number, message: string) =>
  Promise.resolve({ ok: false as const, status, message });

function apiWith(overrides: Partial<Record<keyof PartsApi, unknown>> = {}) {
  return {
    list: vi.fn(() =>
      ok({ parts: [], summary: {}, categories: detail.categories, allowedActions: ['create'] }),
    ),
    get: vi.fn(() => ok(detail)),
    create: vi.fn(() => ok({ part: { ...part, id: 9 } })),
    update: vi.fn(() => ok({ part })),
    deactivate: vi.fn(() => ok({ part })),
    activate: vi.fn(() => ok({ part: { ...part, version: 8 } })),
    ...overrides,
  };
}
type Fake = ReturnType<typeof apiWith>;

async function show(api: Fake, id?: number) {
  const navigate = vi.fn();
  await act(async () => {
    render(
      <PartForm
        api={api as unknown as PartsApi}
        mode={id === undefined ? { kind: 'add' } : { kind: 'edit', id }}
        navigate={navigate}
      />,
    );
  });
  return navigate;
}
const add = (api: Fake) => show(api);
const edit = (api: Fake) => show(api, 4);

const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const type = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const pick = (label: string, text: string) => {
  const select = field(label) as unknown as HTMLSelectElement;
  const option = [...select.options].find((one) => one.text === text);
  fireEvent.change(select, { target: { value: option?.value } });
};
const press = async (name: string, within_: HTMLElement = document.body) => {
  await act(async () => fireEvent.click(within(within_).getByRole('button', { name })));
};
const sent = (call: unknown, nth = 0) => (call as ReturnType<typeof vi.fn>).mock.calls[nth] ?? [];
const alert = () => screen.getByRole('alert').textContent;

describe('REQ-INV-002 AddPart', () => {
  const fill = () => {
    type('SKU', 'oil-cool');
    type('Name', 'Coolant');
    pick('Category', 'Oil');
    pick('Unit', 'L');
  };

  it('REQ-INV-002 shows the fields of the artboard, without quantity, cost or part item type', async () => {
    await add(apiWith());
    expect([...document.querySelectorAll('label')].map((label) => label.textContent)).toEqual([
      'SKU',
      'Name',
      'Category',
      'Unit',
      'Brand',
      'Reorder point',
      'Rack',
    ]);
    const options = (label: string) =>
      [...(field(label) as unknown as HTMLSelectElement).options].map((one) => one.text);
    expect(options('Category').slice(-4)).toEqual(['Filter', 'Oil', 'Ban dalam', 'New category…']);
    expect(options('Unit')).toContain('m²');
    expect(screen.queryByRole('button', { name: /activate part/i })).toBeNull();
  });

  it('REQ-INV-002 DEC-177 saves with a decimal comma and opens the part', async () => {
    const api = apiWith();
    const navigate = await add(api);
    fill();
    type('Reorder point', '2,5');
    await press('Save part');
    expect(sent(api.create)[0]).toEqual({
      sku: 'OIL-COOL',
      name: 'Coolant',
      category: 'Oil',
      unit: 'L',
      brand: null,
      reorderPoint: '2.50',
      rack: null,
    });
    expect(navigate).toHaveBeenCalledWith('/inventory/9');
  });

  it('DEC-178 New category… opens a field, and what is typed there is sent', async () => {
    const api = apiWith();
    await add(api);
    fill();
    expect(screen.queryByLabelText('New category')).toBeNull();
    pick('Category', 'New category…');
    await press('Save part');
    expect(alert()).toBe('Choose or type a category.');
    type('New category', 'Cairan');
    await press('Save part');
    expect(sent(api.create)[0]).toMatchObject({ category: 'Cairan' });
  });

  it.each(['1.000', '-1', 'abc'])(
    'DEC-177 a reorder point of %s is refused in the form and nothing is sent',
    async (typed) => {
      const api = apiWith();
      await add(api);
      fill();
      type('Reorder point', typed);
      await press('Save part');
      expect(alert()).toMatch(/reorder point/i);
      expect(api.create).not.toHaveBeenCalled();
      expect(field('Reorder point').value).toBe(typed);
    },
  );

  it('REQ-INV-002 a category has to be chosen', async () => {
    const api = apiWith();
    await add(api);
    type('SKU', 'A-1');
    type('Name', 'A');
    await press('Save part');
    expect(alert()).toBe('Choose or type a category.');
    expect(api.create).not.toHaveBeenCalled();
  });

  it('NFR-01 a retry sends the same key, a changed form a new one; a taken SKU keeps the form', async () => {
    const api = apiWith({
      create: vi.fn(() => refused(409, 'Another part already uses this SKU.')),
    });
    await add(api);
    fill();
    await press('Save part');
    expect(alert()).toBe('Another part already uses this SKU.');
    expect(field('SKU').value).toBe('oil-cool');
    await press('Save part');
    type('SKU', 'OIL-COOL-2');
    await press('Save part');
    const keys = api.create.mock.calls.map((call) => (call as unknown[])[1]);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it('C-12 Cancel leaves a clean form at once and asks for a changed one', async () => {
    const navigate = await add(apiWith());
    await press('Cancel');
    expect(navigate).toHaveBeenCalledWith('/inventory');
    navigate.mockClear();
    type('Name', 'Coolant');
    await press('Cancel');
    expect(navigate).not.toHaveBeenCalled();
    await press('Leave', screen.getByRole('dialog', { name: 'Leave without saving?' }));
    expect(navigate).toHaveBeenCalledWith('/inventory');
  });
});

describe('REQ-INV-002 PartEdit', () => {
  it('REQ-INV-002 is filled from the part and says what is never edited here', async () => {
    await edit(apiWith());
    expect(screen.getByText('Inventory / FLT-AIR-03')).toBeTruthy();
    expect(field('SKU').value).toBe('FLT-AIR-03');
    expect(field('SKU').readOnly).toBe(false);
    expect(field('Category').value).toBe('Filter');
    expect(field('Reorder point').value).toBe('2');
    expect(field('Rack').value).toBe('A-12');
    expect(screen.getByRole('note').textContent).toBe(
      'Quantity and average cost are never edited here.',
    );
  });

  it('DEC-178 a named part keeps its SKU and unit, and the note says why', async () => {
    await edit(apiWith({ get: vi.fn(() => ok({ ...detail, lock: LOCK })) }));
    expect(field('SKU').readOnly).toBe(true);
    expect(field('Unit').disabled).toBe(true);
    expect(field('Name').readOnly).toBe(false);
    expect(screen.getByRole('note').textContent).toBe(
      `${LOCK} Quantity and average cost are never edited here.`,
    );
  });

  it('NFR-09 a reorder point of 12500 mL fills the field as a plain number, 2.5 with a comma', async () => {
    const withReorder = (reorderPoint: string) =>
      apiWith({
        get: vi.fn(() => ok({ ...detail, part: { ...part, unit: 'mL', reorderPoint } })),
      });
    await edit(withReorder('12500.00'));
    expect(field('Reorder point').value).toBe('12500');
    cleanup();
    await edit(withReorder('2.50'));
    expect(field('Reorder point').value).toBe('2,5');
  });

  it('REQ-INV-002 needs a reason, then sends the version and opens the part', async () => {
    const api = apiWith();
    const navigate = await edit(api);
    type('Rack', 'B-07');
    await press('Save changes');
    expect(alert()).toBe('Give a reason for the change.');
    expect(api.update).not.toHaveBeenCalled();
    type('Reason for the change', 'New rack');
    await press('Save changes');
    expect(sent(api.update).slice(0, 2)).toEqual([
      4,
      {
        sku: 'FLT-AIR-03',
        name: 'Air filter',
        category: 'Filter',
        unit: 'pcs',
        brand: 'Sakura',
        reorderPoint: '2.00',
        rack: 'B-07',
        version: 3,
        reason: 'New rack',
      },
    ]);
    expect(navigate).toHaveBeenCalledWith('/inventory/4');
  });

  it('NFR-03 a 409 shows its sentence and keeps everything that was typed', async () => {
    const stale = 'Someone else saved this record first. Reload it and try again.';
    const navigate = await edit(apiWith({ update: vi.fn(() => refused(409, stale)) }));
    type('Name', 'Air filter big');
    type('Reason for the change', 'Clearer name');
    await press('Save changes');
    expect(alert()).toBe(stale);
    expect(field('Name').value).toBe('Air filter big');
    expect(field('Reason for the change').value).toBe('Clearer name');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('C-34 a part that does not exist shows one sentence and no form', async () => {
    await edit(apiWith({ get: vi.fn(() => refused(404, 'This part does not exist.')) }));
    expect(alert()).toBe('This part does not exist.');
    expect(screen.queryByLabelText('SKU')).toBeNull();
  });
});

describe('REQ-INV-003 PartDeactivate', () => {
  const dialog = () => screen.getByRole('dialog', { name: 'Deactivate Air filter?' });

  it('AC-INV-005 with stock the button is hidden and the note says why', async () => {
    await edit(
      apiWith({
        get: vi.fn(() =>
          ok({
            ...detail,
            part: { ...part, allowedActions: ['edit'] },
            deactivateBlock: '3 pcs are still in stock.',
          }),
        ),
      }),
    );
    expect(screen.queryByRole('button', { name: 'Deactivate part' })).toBeNull();
    expect(screen.getByRole('note').textContent).toContain(
      'This part cannot be deactivated yet: 3 pcs are still in stock.',
    );
  });

  it('REQ-INV-003 C-32 asks first; Keep changes nothing, Deactivate part opens the part', async () => {
    const api = apiWith();
    const navigate = await edit(api);
    await press('Deactivate part');
    expect(dialog().textContent).toContain('Stops new use; history stays.');
    await press('Keep', dialog());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(api.deactivate).not.toHaveBeenCalled();
    await press('Deactivate part');
    await press('Deactivate part', dialog());
    expect(sent(api.deactivate).slice(0, 2)).toEqual([4, { version: 3 }]);
    expect(navigate).toHaveBeenCalledWith('/inventory/4');
  });

  it('REQ-INV-003 a refusal shows its sentence and stays on the page', async () => {
    const api = apiWith({ deactivate: vi.fn(() => refused(409, 'SPK-2612130001 is open.')) });
    const navigate = await edit(api);
    await press('Deactivate part');
    await press('Deactivate part', dialog());
    expect(alert()).toBe('SPK-2612130001 is open.');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('C-12 a changed form asks before the dialog; after Leave the changes are gone', async () => {
    await edit(apiWith());
    type('Name', 'Other');
    await press('Deactivate part');
    await press('Leave', screen.getByRole('dialog', { name: 'Leave without saving?' }));
    await press('Keep', dialog());
    expect(field('Name').value).toBe('Air filter');
  });

  it('DEC-178 an inactive part is activated on the page; what was typed stays and is saved with the new version', async () => {
    const inactive = {
      ...detail,
      part: { ...part, isActive: false, status: 'Inactive', allowedActions: ['edit', 'activate'] },
    };
    const api = apiWith({ get: vi.fn(() => ok(inactive)) });
    const navigate = await edit(api);
    expect(screen.queryByRole('button', { name: 'Deactivate part' })).toBeNull();
    expect(document.body.textContent).toContain(
      'This part is Inactive: it is not offered in new documents, its history stays readable.',
    );
    type('Name', 'Air filter big');
    await press('Activate part');
    expect(sent(api.activate).slice(0, 2)).toEqual([4, { version: 3 }]);
    expect(navigate).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain('This part is Inactive');
    expect(screen.getByRole('button', { name: 'Deactivate part' })).toBeTruthy();
    expect(field('Name').value).toBe('Air filter big');
    type('Reason for the change', 'Clearer name');
    await press('Save changes');
    expect(sent(api.update)[1]).toMatchObject({ name: 'Air filter big', version: 8 });
  });
});
