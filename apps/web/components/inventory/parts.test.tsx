import type {
  Part,
  PartDetailResponse,
  PartListItem,
  PartListResponse,
  StockCardsResponse,
  PermissionCode,
} from '@bmi/shared';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { partsApi, type PartsApi } from '../../lib/parts-api';
import { CapabilitiesProvider } from '../shell/capabilities';
import { PartDetail } from './PartDetail';
import { PartList } from './PartList';

// TASK-302 (specs/design.md 5.39, DEC-178): Inventory and PartDetail.
afterEach(cleanup);

const filter: PartListItem = {
  id: 1,
  sku: 'FLT-OIL-01',
  name: 'Oil filter',
  category: 'Filter',
  unit: 'pcs',
  brand: 'Sakura',
  quantity: '14.00',
  reorderPoint: '5.00',
  averageCost: '85000.0000',
  rack: 'A-12',
  status: 'OK',
  isActive: true,
  version: 1,
};
const coolant: PartListItem = {
  ...filter,
  id: 2,
  sku: 'OIL-COOL',
  name: 'Coolant <b>blue</b>',
  unit: 'mL',
  quantity: '12500.00',
  reorderPoint: '2000.00',
  averageCost: '48.5000',
  status: 'Low',
};
const air: PartListItem = {
  ...filter,
  id: 3,
  sku: 'FLT-AIR-03',
  name: 'Air filter',
  quantity: '0.00',
  status: 'Out of stock',
};

const page: PartListResponse = {
  parts: [filter, coolant, air],
  summary: { active: 312, belowReorder: 6, outOfStock: 2, stockValue: '412000000.0000' },
  categories: ['Filter', 'Oil'],
  allowedActions: ['create'],
};
const cards: StockCardsResponse = {
  pagination: { page: 1, pageSize: 10, total: 12, totalPages: 2 },
  cards: [
    {
      id: 9,
      date: '2026-11-03',
      type: 'GI',
      documentNumber: 'GI-2611030231',
      spk: { id: 139, number: 'SPK-2611040139' },
      vehicle: { id: 7, plate: 'B 9012 KX' },
      userName: 'Andi',
      qtyIn: '0.00',
      qtyOut: '1.00',
      balanceAfter: '14.00',
    },
    {
      id: 8,
      date: '2026-11-01',
      type: 'GR',
      documentNumber: 'GR-2611010118',
      spk: null,
      vehicle: null,
      userName: 'Andi',
      qtyIn: '1000.00',
      qtyOut: '0.00',
      balanceAfter: '1015.00',
    },
  ],
};
const noCards: StockCardsResponse = {
  pagination: { page: 1, pageSize: 10, total: 0, totalPages: 1 },
  cards: [],
};
const detail: PartDetailResponse = {
  part: { ...filter, allowedActions: ['edit', 'deactivate'] } satisfies Part,
  lock: null,
  deactivateBlock: null,
  categories: ['Filter', 'Oil'],
  usedOn: {
    total: 11,
    rows: [
      {
        spkId: 139,
        spkNumber: 'SPK-2611040139',
        vehicleId: 7,
        licensePlate: 'B 9012 KX',
        quantity: '1.00',
        date: '2026-11-03',
      },
    ],
  },
};

const ok = <T,>(data: T) => Promise.resolve({ ok: true as const, data });
const refused = (status: number, message: string) =>
  Promise.resolve({ ok: false as const, status, message });

function apiWith(overrides: Partial<Record<keyof PartsApi, unknown>> = {}): PartsApi {
  return {
    list: vi.fn(() => ok(page)),
    get: vi.fn(() => ok(detail)),
    stockCards: vi.fn(() => ok(cards)),
    ...overrides,
  } as unknown as PartsApi;
}

async function show(node: ReactNode, codes: PermissionCode[] = []) {
  await act(async () => {
    render(<CapabilitiesProvider capabilities={new Set(codes)}>{node}</CapabilitiesProvider>);
  });
}

const cardOf = (name: string) => screen.getByRole('region', { name: `Stock card · ${name}` });
const textsOf = (elements: HTMLElement[]) => elements.map((element) => element.textContent);

describe('REQ-INV-001 Inventory', () => {
  it('REQ-INV-001 shows the four figures and the six columns of the artboard', async () => {
    await show(<PartList api={apiWith()} />);
    expect(textsOf(screen.getAllByRole('definition'))).toEqual(['312', '6', '2', 'Rp 412 jt']);
    expect(textsOf(screen.getAllByRole('term'))).toEqual([
      'Parts in the catalog',
      'Below reorder point',
      'Out of stock',
      'Stock value',
    ]);
    expect(textsOf(screen.getAllByRole('button', { name: /^Sort by/ }))).toEqual([
      'SKU',
      'Part',
      'Stock',
      'Reorder',
      'Avg cost',
      'Status',
    ]);
    const row = screen.getByRole('row', { name: /FLT-OIL-01/ });
    expect(textsOf(within(row).getAllByRole('cell'))).toEqual([
      'FLT-OIL-01',
      'Oil filter',
      '14',
      '5',
      'Rp 85.000',
      'OK',
    ]);
    expect(within(row).getByRole('link', { name: 'Oil filter' }).getAttribute('href')).toBe(
      '/inventory/1',
    );
  });

  it('REQ-INV-001 NFR-09 a unit that is not pcs is shown, with a thousands dot, and a name is text', async () => {
    await show(<PartList api={apiWith()} />);
    const row = screen.getByRole('row', { name: /OIL-COOL/ });
    expect(row.textContent).toContain('12.500 mL');
    expect(row.textContent).toContain('2.000 mL');
    expect(within(row).getByRole('link').textContent).toBe('Coolant <b>blue</b>');
  });

  it('NFR-08 the number columns sort by number and are filtered by what is shown', async () => {
    await show(<PartList api={apiWith()} />);
    const names = () => textsOf(screen.getAllByRole('link', { name: /filter|Coolant/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Sort by Stock' }));
    expect(names()).toEqual(['Air filter', 'Oil filter', 'Coolant <b>blue</b>']);
    fireEvent.change(screen.getByLabelText('Filter Stock'), { target: { value: '12.500' } });
    expect(names()).toEqual(['Coolant <b>blue</b>']);
  });

  it('REQ-INV-001 the first part is selected and its latest movements are shown', async () => {
    const api = apiWith();
    await show(<PartList api={api} />);
    expect(api.stockCards).toHaveBeenCalledWith(1, { pageSize: 10 });
    const card = cardOf('Oil filter');
    const rows = within(card).getAllByRole('row').slice(1);
    expect(rows.map((row) => textsOf(within(row).getAllByRole('cell')))).toEqual([
      ['2026-11-03', 'GI', 'GI-2611030231', '', '1', '14'],
      ['2026-11-01', 'GR', 'GR-2611010118', '1.000', '', '1.015'],
    ]);
    expect(card.textContent).toContain('Latest 10 of 12');
    expect(within(card).getByRole('link', { name: 'Open stock card' }).getAttribute('href')).toBe(
      '/inventory/stock-card?part=1',
    );
  });

  it('C-07 a click on a row shows its card and stays on the page', async () => {
    const api = apiWith({
      stockCards: vi.fn((id: number) => ok(id === 3 ? noCards : cards)),
    });
    await show(<PartList api={api} />);
    await act(async () => fireEvent.click(screen.getByText('FLT-AIR-03')));
    expect(cardOf('Air filter').textContent).toContain('No stock movements yet.');
    expect(cardOf('Air filter').textContent).not.toContain('Latest');
  });

  it('REQ-INV-001 an answer that comes late never replaces the card of the last click', async () => {
    const answer = new Map<number, (value: unknown) => void>();
    const api = apiWith({
      stockCards: vi.fn((id: number) => new Promise((resolve) => answer.set(id, resolve))),
    });
    await show(<PartList api={api} />);
    await act(async () => fireEvent.click(screen.getByText('FLT-AIR-03')));
    await act(async () => answer.get(3)?.({ ok: true, data: noCards }));
    await act(async () => answer.get(1)?.({ ok: true, data: cards }));
    expect(cardOf('Air filter').textContent).toContain('No stock movements yet.');
    expect(cardOf('Air filter').textContent).not.toContain('GI-2611030231');
  });

  it('C-34 a card that cannot be read shows one sentence', async () => {
    const api = apiWith({ stockCards: vi.fn(() => refused(500, 'Something went wrong.')) });
    await show(<PartList api={api} />);
    expect(within(cardOf('Oil filter')).getByRole('alert').textContent).toBe(
      'Something went wrong.',
    );
  });

  it('DEC-93 Add part and Goods Receipt show only when the API allows them; later controls stay hidden', async () => {
    const both = { ...page, allowedActions: ['create' as const, 'receive' as const] };
    await show(<PartList api={apiWith({ list: vi.fn(() => ok(both)) })} />);
    expect(screen.getByRole('link', { name: 'Goods Receipt' }).getAttribute('href')).toBe(
      '/inventory/receipts/new',
    );
    expect(screen.getByRole('link', { name: 'Goods Receipts' }).getAttribute('href')).toBe(
      '/inventory/receipts',
    );
    expect(screen.getByRole('link', { name: 'Add part' }).getAttribute('href')).toBe(
      '/inventory/new',
    );
    expect(screen.queryByRole('link', { name: /Tyres|tock card|opname/ })).toBeNull();
    expect(screen.queryByRole('tab')).toBeNull();
    cleanup();
    await show(
      <PartList api={apiWith({ list: vi.fn(() => ok({ ...page, allowedActions: [] })) })} />,
    );
    expect(screen.queryByRole('link', { name: 'Add part' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Goods Receipt' })).toBeNull();
  });

  it('REQ-INV-001 an empty catalog says so and loads no card', async () => {
    const empty = {
      ...page,
      parts: [],
      summary: { active: 0, belowReorder: 0, outOfStock: 0, stockValue: '0' },
    };
    const api = apiWith({ list: vi.fn(() => ok(empty)) });
    await show(<PartList api={api} />);
    expect(screen.getByText('No parts yet.')).toBeTruthy();
    expect(api.stockCards).not.toHaveBeenCalled();
  });

  it('REQ-IAM-013 a 403 shows one sentence and no table', async () => {
    const api = apiWith({ list: vi.fn(() => refused(403, 'You do not have access to this.')) });
    await show(<PartList api={api} />);
    expect(screen.getByRole('alert').textContent).toBe('You do not have access to this.');
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('REQ-INV-001 PartDetail', () => {
  const rowsOf = () =>
    screen
      .getAllByRole('term')
      .map((term) => [term.textContent, term.nextElementSibling?.textContent]);

  it('REQ-INV-001 shows the part with its average cost in 4 decimals', async () => {
    await show(<PartDetail api={apiWith()} id={1} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Oil filter' })).toBeTruthy();
    expect(screen.getByText('FLT-OIL-01 · Filter · Sakura')).toBeTruthy();
    expect(screen.getByText('OK')).toBeTruthy();
    expect(rowsOf()).toEqual([
      ['Quantity', '14 pcs'],
      ['Reorder point', '5 pcs'],
      ['Moving average cost', 'Rp 85.000,0000'],
      ['Rack', 'A-12'],
    ]);
    expect(screen.getByRole('link', { name: 'Back to stock' }).getAttribute('href')).toBe(
      '/inventory',
    );
    expect(screen.getByRole('link', { name: 'Edit part' }).getAttribute('href')).toBe(
      '/inventory/1/edit',
    );
    expect(screen.getByRole('link', { name: 'Open stock card' }).getAttribute('href')).toBe(
      '/inventory/stock-card?part=1',
    );
  });

  it('REQ-INV-001 what is not filled in shows a dash, and no use says so', async () => {
    const bare = {
      ...detail,
      part: { ...detail.part, brand: null, category: null, rack: null, allowedActions: [] },
      usedOn: { total: 0, rows: [] },
    };
    await show(<PartDetail api={apiWith({ get: vi.fn(() => ok(bare)) })} id={1} />);
    expect(screen.getByText('FLT-OIL-01 · — · —')).toBeTruthy();
    expect(rowsOf().at(-1)).toEqual(['Rack', '—']);
    expect(screen.getByText('Not used yet.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Edit part' })).toBeNull();
  });

  it('DEC-93 the SPK and the vehicle are links only for a user who may open them', async () => {
    await show(<PartDetail api={apiWith()} id={1} />);
    expect(screen.getByText('Latest 10 of 11')).toBeTruthy();
    expect(screen.getByText('SPK-2611040139')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'SPK-2611040139' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'B 9012 KX' })).toBeNull();
    cleanup();
    await show(<PartDetail api={apiWith()} id={1} />, ['spk.view', 'vehicle.view']);
    expect(screen.getByRole('link', { name: 'SPK-2611040139' }).getAttribute('href')).toBe(
      '/spk/139',
    );
    expect(screen.getByRole('link', { name: 'B 9012 KX' }).getAttribute('href')).toBe(
      '/vehicles/7',
    );
  });

  it('C-34 a part that does not exist shows one sentence, also for an address without a number', async () => {
    const api = apiWith({ get: vi.fn(() => refused(404, 'This part does not exist.')) });
    await show(<PartDetail api={api} id={99} />);
    expect(screen.getByRole('alert').textContent).toBe('This part does not exist.');
    expect(await partsApi().get(Number('abc'))).toEqual({
      ok: false,
      status: 404,
      message: 'This part does not exist.',
    });
  });
});
