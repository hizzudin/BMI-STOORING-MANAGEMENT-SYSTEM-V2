import type {
  PartListItem,
  PartListResponse,
  PermissionCode,
  StockCardsResponse,
} from '@bmi/shared';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PartsApi } from '../../lib/parts-api';
import { CapabilitiesProvider } from '../shell/capabilities';
import { StockCardPage } from './StockCardPage';

// TASK-304 (specs/design.md 5.41, REQ-INV-007, REQ-INV-008, DEC-180): the Stock card tab and its export.

const oil: PartListItem = {
  id: 1,
  sku: 'FLT-OIL-01',
  name: 'Oil filter',
  category: 'Filter',
  unit: 'pcs',
  brand: null,
  quantity: '14.00',
  reorderPoint: '5.00',
  averageCost: '85000.4000',
  rack: 'A-12',
  status: 'OK',
  isActive: true,
  version: 1,
};
const air: PartListItem = { ...oil, id: 3, sku: 'FLT-AIR-03', name: 'Air filter', rack: null };
const old: PartListItem = {
  ...oil,
  id: 4,
  sku: 'OLD-1',
  name: 'Old part',
  category: 'Belt',
  status: 'Inactive',
  isActive: false,
};
const parts: PartListResponse = {
  parts: [oil, air, old],
  summary: { active: 2, belowReorder: 0, outOfStock: 0, stockValue: '0' },
  categories: ['Filter', 'Oil'],
  allowedActions: ['create', 'receive', 'export'],
};
const cards: StockCardsResponse = {
  pagination: { page: 1, pageSize: 20, total: 45, totalPages: 3 },
  cards: [
    {
      id: 9,
      date: '2026-11-03',
      type: 'GI',
      documentNumber: 'GI-2611030231',
      spk: { id: 139, number: 'SPK-2611040139' },
      vehicle: { id: 7, plate: 'B 9012 KX' },
      qtyIn: '0.00',
      qtyOut: '1.00',
      balanceAfter: '14.00',
      userName: 'Andi',
    },
    {
      id: 8,
      date: '2026-11-01',
      type: 'GR',
      documentNumber: 'GR-2611010118',
      spk: null,
      vehicle: null,
      qtyIn: '1000.00',
      qtyOut: '0.00',
      balanceAfter: '1015.00',
      userName: 'Andi',
    },
  ],
};
const none: StockCardsResponse = {
  pagination: { page: 1, pageSize: 20, total: 0, totalPages: 1 },
  cards: [],
};

const ok = <T,>(data: T) => Promise.resolve({ ok: true as const, data });
const refused = (status: number, message: string) =>
  Promise.resolve({ ok: false as const, status, message });
const file = { blob: new Blob(['x']), fileName: 'stock-card-FLT-OIL-01-2026-12-14.xlsx' };

function apiWith(overrides: Partial<Record<keyof PartsApi, unknown>> = {}) {
  return {
    list: vi.fn(() => ok(parts)),
    stockCards: vi.fn(() => ok(cards)),
    exportStockCards: vi.fn(() => ok(file)),
    ...overrides,
  } as unknown as PartsApi;
}

const navigate = vi.fn();
const pageOf = (api: PartsApi, partId: number | null, codes: PermissionCode[] = []) => (
  <CapabilitiesProvider capabilities={new Set(codes)}>
    <StockCardPage api={api} partId={partId} navigate={navigate} />
  </CapabilitiesProvider>
);
async function show(api = apiWith(), partId: number | null = null, codes: PermissionCode[] = []) {
  let view: ReturnType<typeof render> | undefined;
  await act(async () => {
    view = render(pageOf(api, partId, codes));
  });
  return {
    api,
    again: (next: number | null) => act(async () => view?.rerender(pageOf(api, next, codes))),
  };
}
const change = (control: HTMLElement, value: string) =>
  act(async () => fireEvent.change(control, { target: { value } }));
/** As Chromium does for 31/11: the field has no value, `badInput` is set and the text stays. */
const impossible = (control: HTMLElement) =>
  act(async () => {
    Object.defineProperty(control, 'validity', {
      configurable: true,
      value: { badInput: true },
    });
    // Without a value before, the browser sends no change: only leaving the field tells.
    if ((control as HTMLInputElement).value) fireEvent.change(control, { target: { value: '' } });
    else fireEvent.blur(control);
  });
const click = (control: HTMLElement) => act(async () => fireEvent.click(control));
const texts = (cells: HTMLElement[]) => cells.map((cell) => cell.textContent);
const tableRows = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((row) => texts(within(row).getAllByRole('cell')));

let saved: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:stock');
  URL.revokeObjectURL = vi.fn();
  saved = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  navigate.mockReset();
  vi.restoreAllMocks();
});

describe('REQ-INV-007 StockCard', () => {
  it('REQ-INV-007 opens on the first part with its figures and its movements', async () => {
    const { api } = await show();
    expect(api.stockCards).toHaveBeenCalledWith(1, { page: 1, pageSize: 20 });
    const figures = screen
      .getAllByRole('term')
      .map((term) => [term.textContent, term.nextElementSibling?.textContent]);
    expect(figures).toEqual([
      ['On hand', '14'],
      ['Reorder point', '5'],
      ['Average cost', 'Rp 85.000'],
      ['Rack', 'A-12'],
      ['Status', 'OK'],
    ]);
    expect(texts(screen.getAllByRole('columnheader'))).toEqual([
      'Date',
      'Type',
      'Document',
      'SPK',
      'Vehicle',
      'In',
      'Out',
      'Balance',
      'User',
    ]);
    expect(tableRows()).toEqual([
      ['2026-11-03', 'GI', 'GI-2611030231', 'SPK-2611040139', 'B 9012 KX', '', '1', '14', 'Andi'],
      ['2026-11-01', 'GR', 'GR-2611010118', '—', '—', '1.000', '', '1.015', 'Andi'],
    ]);
    expect(screen.getByRole('link', { name: 'Stock card' }).getAttribute('aria-current')).toBe(
      'page',
    );
  });

  it('DEC-93 the SPK and the vehicle are links only for a user who may open them', async () => {
    await show();
    expect(screen.queryByRole('link', { name: 'SPK-2611040139' })).toBeNull();
    cleanup();
    await show(apiWith(), null, ['spk.view', 'vehicle.view']);
    const href = (name: string) => screen.getByRole('link', { name }).getAttribute('href');
    expect(href('SPK-2611040139')).toBe('/spk/139');
    expect(href('B 9012 KX')).toBe('/vehicles/7');
  });

  it('REQ-INV-007 offers every part, and another one gets its own address and first page', async () => {
    const { api, again } = await show(apiWith(), 1);
    const select = screen.getByLabelText('Part');
    expect(texts(within(select).getAllByRole('option'))).toEqual([
      'Oil filter · FLT-OIL-01',
      'Air filter · FLT-AIR-03',
      'Old part · OLD-1 (inactive)',
    ]);
    await change(screen.getByLabelText('From'), '2026-11-01');
    await click(screen.getByRole('button', { name: 'Next' }));
    expect(api.stockCards).toHaveBeenLastCalledWith(1, {
      from: '2026-11-01',
      page: 2,
      pageSize: 20,
    });
    await change(select, '3');
    expect(navigate).toHaveBeenCalledWith('/inventory/stock-card?part=3');
    await again(3);
    expect(api.stockCards).toHaveBeenLastCalledWith(3, {
      from: '2026-11-01',
      page: 1,
      pageSize: 20,
    });
    expect(screen.getAllByRole('definition')[3]?.textContent).toBe('—');
  });

  it('REQ-INV-007 an answer that comes late is not shown under another part', async () => {
    const answer = new Map<number, (value: unknown) => void>();
    const { again } = await show(
      apiWith({
        stockCards: vi.fn((id: number) => new Promise((resolve) => answer.set(id, resolve))),
      }),
      1,
    );
    await again(3);
    await act(async () => answer.get(3)?.({ ok: true, data: none }));
    await act(async () => answer.get(1)?.({ ok: true, data: cards }));
    expect(screen.getByText('No stock movements yet.')).toBeTruthy();
    expect(screen.queryByText('GI-2611030231')).toBeNull();
  });

  it('REQ-INV-007 a period narrows the card and clearing it brings every movement back', async () => {
    const { api } = await show(apiWith({ stockCards: vi.fn(() => ok(none)) }));
    expect(screen.getByText('No stock movements yet.')).toBeTruthy();
    await change(screen.getByLabelText('To'), '2026-10-31');
    expect(screen.getByText('No stock movements in this period.')).toBeTruthy();

    const asked = vi.mocked(api.stockCards).mock.calls.length;
    await change(screen.getByLabelText('From'), '2026-11-05');
    expect(screen.getByRole('alert').textContent).toBe(
      'The From date must be on or before the To date.',
    );
    expect(screen.getByLabelText<HTMLInputElement>('From').value).toBe('2026-11-05');
    expect(api.stockCards).toHaveBeenCalledTimes(asked);

    await change(screen.getByLabelText('From'), '');
    await change(screen.getByLabelText('To'), '');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(api.stockCards).toHaveBeenLastCalledWith(1, { page: 1, pageSize: 20 });
  });

  it.each(['2026-11-30', ''])(
    'REQ-INV-007 a date that does not exist (over "%s") is named, not read as no date',
    async (before) => {
      const { api } = await show();
      const to = screen.getByLabelText('To');
      if (before) await change(to, before);
      const asked = vi.mocked(api.stockCards).mock.calls.length;
      await impossible(to);
      expect(screen.getByRole('alert').textContent).toBe('Enter a date from 2000 to 2100.');
      expect(api.stockCards).toHaveBeenCalledTimes(asked);
      expect(screen.queryByText('GI-2611030231')).toBeNull();
      const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Export' });
      expect(button.disabled).toBe(true);

      await change(to, '2026-11-30');
      expect(screen.queryByRole('alert')).toBeNull();
      expect(button.disabled).toBe(false);
    },
  );

  it.each([Number.NaN, 999])(
    'C-34 an unknown part (%s) says so and another can be chosen',
    async (id) => {
      const { api } = await show(apiWith(), id);
      expect(screen.getByRole('alert').textContent).toBe('This part does not exist.');
      expect(api.stockCards).not.toHaveBeenCalled();
      expect(screen.queryByRole('button', { name: 'Export' })).toBeNull();
      await change(screen.getByLabelText('Part'), '1');
      expect(navigate).toHaveBeenCalledWith('/inventory/stock-card?part=1');
    },
  );

  it('REQ-INV-007 without a part, without movements to read or without the right to export', async () => {
    await show(apiWith({ list: vi.fn(() => ok({ ...parts, parts: [] })) }));
    expect(screen.getByText('No parts yet.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Export' })).toBeNull();
    cleanup();
    await show(apiWith({ stockCards: vi.fn(() => refused(500, 'Something went wrong.')) }));
    expect(screen.getByRole('alert').textContent).toBe('Something went wrong.');
    cleanup();
    await show(apiWith({ list: vi.fn(() => ok({ ...parts, allowedActions: [] })) }));
    expect(screen.getByText('GI-2611030231')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Export' })).toBeNull();
  });
});

describe('REQ-INV-008 StockCardExport', () => {
  const openPanel = async (api = apiWith()) => {
    await show(api);
    await change(screen.getByLabelText('From'), '2026-10-01');
    await click(screen.getByRole('button', { name: 'Export' }));
    return within(screen.getByRole('dialog', { name: 'Export stock card' }));
  };
  const first = {
    types: 'OB,GR,GRC,GI,GIR,SA',
    columns: 'document,spk,vehicle,in,out,user',
    format: 'xlsx',
  };

  it('REQ-INV-008 starts with the part and the period of the page, and downloads the file', async () => {
    const api = apiWith();
    const panel = await openPanel(api);
    const options = (name: string) =>
      texts(
        within(panel.getByRole('group', { name }))
          .getAllByRole('checkbox')
          .map((box) => box.closest('label') as HTMLElement),
      );
    expect(options('Transaction types')).toEqual([
      'OB · Opening balance',
      'GR · Goods Receipt',
      'GRC · GR correction',
      'GI · Goods issue',
      'GIR · Issue reversal',
      'SA · Stock opname',
    ]);
    expect(options('Columns')).toEqual([
      'Document',
      'SPK',
      'Vehicle',
      'In',
      'Out',
      'User',
      'Unit cost',
      'Average cost',
    ]);
    expect(panel.getByText(/The export is logged/)).toBeTruthy();
    await click(panel.getByRole('button', { name: 'Export' }));
    expect(api.exportStockCards).toHaveBeenCalledWith({
      scope: 'part',
      partId: 1,
      from: '2026-10-01',
      ...first,
    });
    expect(saved).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('REQ-INV-008 DEC-180 exports a category or all parts with the chosen types and columns', async () => {
    const api = apiWith({ exportStockCards: vi.fn(() => refused(400, 'Too many.')) });
    const panel = await openPanel(api);
    await change(panel.getByLabelText('What to export'), 'category');
    expect(panel.queryByLabelText('Part')).toBeNull();
    // Only the categories that a part has: the parts master also offers unused ones.
    expect(texts(within(panel.getByLabelText('Category')).getAllByRole('option'))).toEqual([
      'Belt',
      'Filter',
    ]);
    await change(panel.getByLabelText('Category'), 'Filter');
    await change(panel.getByLabelText('Format'), 'csv');
    await change(panel.getByLabelText('From'), '');
    await click(panel.getByLabelText('SPK'));
    await click(panel.getByLabelText('Unit cost'));
    await click(panel.getByLabelText('GR · Goods Receipt'));
    expect(panel.getByText('The opening and closing balance still count every type.')).toBeTruthy();
    await click(panel.getByRole('button', { name: 'Export' }));
    const chosen = {
      types: 'OB,GRC,GI,GIR,SA',
      columns: 'document,vehicle,in,out,user,unitCost',
      format: 'csv',
    };
    expect(api.exportStockCards).toHaveBeenLastCalledWith({
      scope: 'category',
      category: 'Filter',
      ...chosen,
    });
    expect(panel.getByRole('alert').textContent).toBe('Too many.');
    expect(saved).not.toHaveBeenCalled();

    await change(panel.getByLabelText('What to export'), 'all');
    expect(panel.queryByLabelText('Category')).toBeNull();
    await click(panel.getByRole('button', { name: 'Export' }));
    expect(api.exportStockCards).toHaveBeenLastCalledWith({ scope: 'all', ...chosen });
  });

  it('REQ-INV-008 does not export a date that does not exist or a From after the To', async () => {
    const api = apiWith();
    const panel = await openPanel(api);
    const button = panel.getByRole<HTMLButtonElement>('button', { name: 'Export' });
    await impossible(panel.getByLabelText('To'));
    expect(panel.getByRole('alert').textContent).toBe('Enter a date from 2000 to 2100.');
    expect(button.disabled).toBe(true);

    await change(panel.getByLabelText('To'), '2026-09-30');
    expect(panel.getByRole('alert').textContent).toBe(
      'The From date must be on or before the To date.',
    );
    expect(panel.getByLabelText<HTMLInputElement>('From').value).toBe('2026-10-01');
    expect(panel.getByLabelText<HTMLInputElement>('To').value).toBe('2026-09-30');
    fireEvent.submit(screen.getByRole('dialog'));
    expect(api.exportStockCards).not.toHaveBeenCalled();

    await change(panel.getByLabelText('To'), '2026-10-31');
    expect(panel.queryByRole('alert')).toBeNull();
    expect(button.disabled).toBe(false);
  });

  it('REQ-INV-008 needs at least one type, and closes without an export', async () => {
    const api = apiWith();
    const panel = await openPanel(api);
    const button = panel.getByRole<HTMLButtonElement>('button', { name: 'Export' });
    for (const box of within(panel.getByRole('group', { name: 'Transaction types' })).getAllByRole(
      'checkbox',
    )) {
      await click(box);
    }
    expect(button.disabled).toBe(true);
    await click(panel.getByLabelText('SA · Stock opname'));
    expect(button.disabled).toBe(false);
    await click(panel.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(api.exportStockCards).not.toHaveBeenCalled();
  });
});
