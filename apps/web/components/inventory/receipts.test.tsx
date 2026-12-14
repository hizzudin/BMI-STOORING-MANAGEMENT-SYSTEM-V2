import type { GoodsReceiptListResponse, PermissionCode } from '@bmi/shared';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Outcome } from '../../lib/auth-api';
import { receiptsApi, type ReceiptsApi } from '../../lib/receipts-api';
import { CapabilitiesProvider } from '../shell/capabilities';
import { ReceiptDetail } from './ReceiptDetail';
import { ReceiptList } from './ReceiptList';
import { draft, ok, posted, refused } from './receipts-fixtures';

vi.mock('../files/PhotoViewer', () => ({
  PhotoViewer: ({ files, onClose }: { files: { originalName: string }[]; onClose: () => void }) => (
    <button onClick={onClose}>Viewer of {files[0]?.originalName}</button>
  ),
}));

// TASK-303 (specs/design.md 5.40, REQ-INV-004, REQ-INV-005, DEC-179): the list and the detail.
afterEach(cleanup);

const MANAGE: ReadonlySet<PermissionCode> = new Set(['inventory.manage']);

const page: GoodsReceiptListResponse = {
  receipts: [
    {
      id: 6,
      number: 'GR-2612130119',
      status: 'Draft',
      vendorName: null,
      poNumber: null,
      lineCount: 1,
      total: '0.00',
      postedDate: null,
    },
    {
      id: 5,
      number: 'GR-2612130118',
      status: 'Posted',
      vendorName: 'PT Sumber Filter',
      poNumber: 'PO-5521',
      lineCount: 3,
      total: '4135000.00',
      postedDate: '2026-12-11',
    },
  ],
  pagination: { page: 1, pageSize: 20, total: 22, totalPages: 2 },
  allowedActions: ['create'],
};
const empty = {
  ...page,
  receipts: [],
  pagination: { ...page.pagination, total: 0, totalPages: 1 },
};

describe('REQ-INV-004 GoodsReceipts, the list', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const settleAll = () => act(() => vi.advanceTimersByTimeAsync(0));
  const list = (answer: Outcome<GoodsReceiptListResponse> = ok(page)) =>
    vi.fn<ReceiptsApi['list']>().mockResolvedValue(answer);
  const show = async (call: ReceiptsApi['list']) => {
    render(
      <CapabilitiesProvider capabilities={MANAGE}>
        <ReceiptList api={{ ...receiptsApi(), list: call }} />
      </CapabilitiesProvider>,
    );
    await settleAll();
  };
  const search = () => screen.getByPlaceholderText('Search GR, vendor, PO, invoice');
  const type = async (text: string, ms = 300) => {
    fireEvent.change(search(), { target: { value: text } });
    await act(() => vi.advanceTimersByTimeAsync(ms));
  };

  it('shows the columns of the artboard, and a dash for what a draft does not have', async () => {
    await show(list());
    const [head, first, second] = screen.getAllByRole('row');
    const cells = (row: HTMLElement | undefined, role: string) =>
      within(row as HTMLElement)
        .getAllByRole(role)
        .map((cell) => cell.textContent);
    expect(cells(head, 'columnheader')).toEqual([
      'GR',
      'Vendor',
      'PO number',
      'Lines',
      'Total',
      'Status',
      'Posted',
    ]);
    expect(cells(first, 'cell')).toEqual(['GR-2612130119', '—', '—', '1', 'Rp 0', 'Draft', '—']);
    expect(cells(second, 'cell')).toEqual([
      'GR-2612130118',
      'PT Sumber Filter',
      'PO-5521',
      '3',
      'Rp 4.135.000',
      'Posted',
      '2026-12-11',
    ]);
  });

  it('a draft opens the form and a posted receipt its detail', async () => {
    await show(list());
    const href = (name: string) => screen.getByRole('link', { name }).getAttribute('href');
    expect(href('GR-2612130119')).toBe('/inventory/receipts/6/edit');
    expect(href('GR-2612130118')).toBe('/inventory/receipts/5');
  });

  it('has the head and the tabs of Inventory, without the controls of later tasks', async () => {
    await show(list());
    expect(screen.getByRole('heading', { level: 1, name: 'Inventory' })).toBeTruthy();
    const href = (name: string) => screen.getByRole('link', { name }).getAttribute('href');
    expect(href('Stock')).toBe('/inventory');
    expect(screen.getByRole('link', { name: 'Goods Receipts' }).getAttribute('aria-current')).toBe(
      'page',
    );
    expect(href('Goods Receipt')).toBe('/inventory/receipts/new');
    expect(href('Add part')).toBe('/inventory/new');
    expect(href('Stock card')).toBe('/inventory/stock-card');
    for (const later of ['Tyres', 'Stock opname']) {
      expect(screen.queryByText(later)).toBeNull();
    }
  });

  it('DEC-93 offers Goods Receipt only when the server does', async () => {
    await show(list(ok({ ...page, allowedActions: [] })));
    expect(screen.queryByRole('link', { name: 'Goods Receipt' })).toBeNull();
  });

  it('searches when typing pauses, from the first page', async () => {
    const call = list();
    await show(call);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await settleAll();
    expect(call).toHaveBeenLastCalledWith({ page: 2, pageSize: 20 });
    await type('PO-', 100);
    await type('PO-55');
    expect(call).toHaveBeenCalledTimes(3);
    expect(call).toHaveBeenLastCalledWith({ q: 'PO-55', page: 1, pageSize: 20 });
  });

  it('a slow earlier answer does not replace a later one', async () => {
    let answerFirst: (outcome: Outcome<GoodsReceiptListResponse>) => void = () => undefined;
    const call = vi
      .fn<ReceiptsApi['list']>()
      .mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)))
      .mockResolvedValue(ok(empty));
    await show(call);
    await type('zzz');
    expect(screen.getByText('No Goods Receipt matches.')).toBeTruthy();
    await act(async () => {
      answerFirst(ok(page));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.queryByText('GR-2612130118')).toBeNull();
  });

  it('says so when there is none yet, and shows the sentence of a refusal', async () => {
    await show(list(ok(empty)));
    expect(screen.getByText('No Goods Receipts yet.')).toBeTruthy();
    cleanup();
    await show(list(refused('The server cannot be reached.', 0)));
    expect(screen.getByRole('alert').textContent).toBe('The server cannot be reached.');
  });
});

describe('REQ-INV-004 GoodsReceiptDetail', () => {
  const replace = vi.fn();
  const show = async (answer: Awaited<ReturnType<ReceiptsApi['get']>>, id = 5) => {
    render(
      <ReceiptDetail
        api={{ ...receiptsApi(), get: vi.fn().mockResolvedValue(answer) }}
        id={id}
        replace={replace}
      />,
    );
    await act(() => Promise.resolve());
  };
  const rowsOf = (name: string) =>
    within(screen.getByRole('region', { name }))
      .getAllByRole('row')
      .slice(1)
      .map((row) => [...row.children].map((cell) => cell.textContent));

  it('shows the items as corrected, with their total', async () => {
    await show(ok({ receipt: posted }));
    expect(screen.getByRole('heading', { level: 1, name: 'GR-2612130118' })).toBeTruthy();
    expect(rowsOf('Items')).toEqual([
      ['Oil filterFLT-OIL-01', '9', 'Rp 85.000', '—', 'A-12', 'Rp 765.000'],
      ['Engine oil 15W-40SKU-1029', '60 L', 'Rp 48.000,50', '2028-06-30', '—', 'Rp 2.880.030'],
      ['Total', 'Rp 3.645.030'],
    ]);
    const receipt = screen.getByRole('region', { name: 'Receipt' });
    expect([...receipt.querySelectorAll('dd')].map((one) => one.textContent)).toEqual([
      '2026-12-11',
      'PT Sumber Filter',
      'PO-5521',
      'INV-7781',
      '2026-12-11 10:12:40 · Andi',
    ]);
  });

  it('REQ-INV-005 shows each correction, and one figure when it did not change', async () => {
    await show(ok({ receipt: posted }));
    expect(rowsOf('Corrections')).toEqual([
      [
        'GRC-2612130008',
        '2026-12-13 09:40',
        'Engine oil 15W-40',
        '60 L',
        'Rp 48.500 → Rp 48.000,50',
        'Invoice was revised',
        'Andi',
        'Open file',
      ],
      [
        'GRC-2612130007',
        '2026-12-13 09:12',
        'Oil filter',
        '10 → 9',
        'Rp 85.000',
        'One filter was broken',
        'Siti',
        '—',
      ],
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Open file' }));
    expect(screen.getByText('Viewer of invoice.pdf')).toBeTruthy();
  });

  it('has no Corrections card without corrections, and GR correction only when allowed', async () => {
    await show(ok({ receipt: posted }));
    expect(screen.getByRole('link', { name: 'GR correction' }).getAttribute('href')).toBe(
      '/inventory/receipts/5/correct',
    );
    cleanup();
    await show(ok({ receipt: { ...posted, corrections: [], allowedActions: [] } }));
    expect(screen.queryByText('Corrections')).toBeNull();
    expect(screen.queryByRole('link', { name: 'GR correction' })).toBeNull();
  });

  it('Print opens the print of the browser', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    await show(ok({ receipt: posted }));
    fireEvent.click(screen.getByRole('button', { name: 'Print' }));
    expect(print).toHaveBeenCalledOnce();
    expect(screen.getByRole('link', { name: 'Back to Goods Receipts' }).getAttribute('href')).toBe(
      '/inventory/receipts',
    );
  });

  it('the address of a draft goes on to its form', async () => {
    await show(ok({ receipt: draft }), 6);
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/inventory/receipts/6/edit'));
  });

  it('a receipt that does not exist, and an address without a number, show one sentence', async () => {
    await show(refused('This Goods Receipt does not exist.', 404));
    expect(screen.getByRole('alert').textContent).toBe('This Goods Receipt does not exist.');
    expect(await receiptsApi().get(Number('abc'))).toMatchObject({ ok: false, status: 404 });
  });
});
