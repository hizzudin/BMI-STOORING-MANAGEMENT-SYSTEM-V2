import type { GoodsReceipt } from '@bmi/shared';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { receiptsApi, type ReceiptsApi } from '../../lib/receipts-api';
import { clearImpossible, typeImpossible } from '../kit/impossible-date';
import { ReceiptForm } from './ReceiptForm';
import { draft, filterLine, ok, parts, posted, refused, savedAs } from './receipts-fixtures';

// TASK-303 (specs/design.md 5.40, REQ-INV-004, AC-INV-002, DEC-179): New Goods Receipt and a draft.

const vendor = (id: number, name: string, kind: 'Supplier' | 'Shop' | 'Workshop') => ({
  id,
  code: `V-${id}`,
  name,
  kind,
});
const vendors = ok({
  vendors: [
    vendor(3, 'PT Sumber Filter', 'Supplier'),
    vendor(8, 'Bengkel Jaya', 'Workshop'),
    vendor(4, 'CV Oli Jaya', 'Shop'),
  ],
});

type Fake = { [K in keyof ReceiptsApi]: ReturnType<typeof vi.fn<ReceiptsApi[K]>> };
const apiWith = (change: Partial<Fake> = {}): Fake =>
  ({
    ...receiptsApi(),
    get: vi.fn<ReceiptsApi['get']>().mockResolvedValue(ok({ receipt: draft })),
    create: vi.fn<ReceiptsApi['create']>().mockResolvedValue(savedAs()),
    update: vi.fn<ReceiptsApi['update']>().mockResolvedValue(savedAs({ version: 3 })),
    post: vi.fn<ReceiptsApi['post']>().mockResolvedValue(savedAs({ status: 'Posted' })),
    remove: vi.fn<ReceiptsApi['remove']>().mockResolvedValue(savedAs({ version: 3 })),
    ...change,
  }) as Fake;

const navigate = vi.fn();
const setAddress = vi.fn();
const show = async (api: Fake, id: number | null = null) => {
  await act(async () => {
    render(
      <ReceiptForm
        api={api}
        parts={{ list: vi.fn().mockResolvedValue(ok(parts)) }}
        vendors={{ options: vi.fn().mockResolvedValue(vendors) }}
        id={id}
        navigate={navigate}
        setAddress={setAddress}
      />,
    );
  });
};
const showDraft = (change: Partial<GoodsReceipt> = {}, more: Partial<Fake> = {}) => {
  const api = apiWith({
    get: vi.fn<ReceiptsApi['get']>().mockResolvedValue(ok({ receipt: { ...draft, ...change } })),
    ...more,
  });
  return show(api, 6).then(() => api);
};

const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const type = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const press = async (name: string, where: HTMLElement = document.body) => {
  await act(async () => {
    fireEvent.click(within(where).getByRole('button', { name }));
  });
};
const find = (text: string) => {
  fireEvent.click(screen.getByRole('button', { name: 'Add item' }));
  fireEvent.change(screen.getByRole('combobox', { name: 'Find a part' }), {
    target: { value: text },
  });
};
const add = (text: string, sku: string) => {
  find(text);
  fireEvent.click(screen.getByRole('option', { name: new RegExp(sku) }));
};
const found = () => within(screen.getByRole('listbox', { name: 'Parts' })).queryAllByRole('option');
const options = () => found().map((one) => one.textContent);
const vendorNames = () =>
  [...(field('Supplier') as unknown as HTMLSelectElement).options].map((one) => one.text);
const body = (call: { mock: { calls: unknown[][] } }, nth = 0) =>
  call.mock.calls[nth]?.find((one) => typeof one === 'object') as Record<string, unknown>;
const problemOf = (label: string) => {
  const input = field(label);
  expect(input.getAttribute('aria-invalid')).toBe('true');
  return document.getElementById(input.getAttribute('aria-describedby') ?? '')?.textContent;
};

/** A complete new receipt of one filter line. */
const fill = () => {
  type('Supplier', '3');
  type('Invoice or delivery note number', 'INV-1');
  add('oil f', 'FLT-OIL-01');
  type('Quantity of FLT-OIL-01', '3');
  type('Unit price of FLT-OIL-01', '85000,5');
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  // 23:30 in London on the 12th is already the 13th in Jakarta.
  vi.setSystemTime(new Date('2026-12-12T23:30:00.000Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('REQ-INV-004 New Goods Receipt, the fields', () => {
  it('starts today in WIB, with the suppliers and shops by name', async () => {
    await show(apiWith());
    expect(screen.getByRole('heading', { level: 1, name: 'New Goods Receipt' })).toBeTruthy();
    expect(field('Number').value).toBe('Given at the first save');
    expect(field('Date').value).toBe('2026-12-13');
    expect(vendorNames()).toEqual(['Choose a supplier', 'CV Oli Jaya', 'PT Sumber Filter']);
    expect(screen.queryByRole('button', { name: 'Delete draft' })).toBeNull();
  });

  it('a draft keeps the supplier that was deactivated since', async () => {
    await showDraft({ vendor: { id: 9, name: 'PT Lama', isActive: false } });
    expect(vendorNames()).toContain('PT Lama (inactive)');
    expect(field('Supplier').value).toBe('9');
  });

  it('Add item finds an active part by SKU or by name', async () => {
    await show(apiWith());
    find('sku-10');
    expect(options()).toHaveLength(1);
    expect(options()[0]).toContain('Engine oil 15W-40');
    type('Find a part', 'OIL FILTER');
    expect(options()[0]).toContain('FLT-OIL-01');
    type('Find a part', 'old filter');
    expect(screen.getByText('No part matches.')).toBeTruthy();
  });

  it('the search works with the keyboard alone', async () => {
    await show(apiWith());
    find('filter');
    const box = screen.getByRole('combobox', { name: 'Find a part' });
    expect(document.activeElement).toBe(box);
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    const second = found()[1];
    expect(second?.getAttribute('aria-selected')).toBe('true');
    expect(box.getAttribute('aria-activedescendant')).toBe(second?.id);
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(document.activeElement).toBe(field('Quantity of FLT-OIL-01'));
    fireEvent.click(screen.getByRole('button', { name: 'Add item' }));
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Find a part' }), { key: 'Escape' });
    expect(screen.queryByRole('combobox', { name: 'Find a part' })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add item' }));
  });

  it('DEC-176 takes the same part twice; Remove takes one line away at once (C-30)', async () => {
    await show(apiWith());
    add('oil f', 'FLT-OIL-01');
    add('oil f', 'FLT-OIL-01');
    const [first] = screen.getAllByLabelText('Quantity of FLT-OIL-01');
    fireEvent.change(first as HTMLElement, { target: { value: '7' } });
    const [remove] = screen.getAllByRole('button', { name: 'Remove FLT-OIL-01' });
    fireEvent.click(remove as HTMLElement);
    expect(field('Quantity of FLT-OIL-01').value).toBe('');
  });

  it('the totals follow the typing, and an unreadable figure counts 0', async () => {
    await show(apiWith());
    fill();
    add('engine', 'SKU-1029');
    type('Quantity of SKU-1029', '2,5');
    type('Unit price of SKU-1029', '1000');
    const summary = screen.getByRole('region', { name: 'Summary' }).textContent;
    expect(summary).toContain('Lines2');
    expect(summary).toContain('TotalRp 257.501,50');
    type('Unit price of SKU-1029', '1.000');
    expect(screen.getByRole('region', { name: 'Summary' }).textContent).toContain(
      'TotalRp 255.001,50',
    );
  });
});

describe('REQ-INV-004 Save draft', () => {
  it('DEC-179 (1) saves what is there, then saves the same draft again', async () => {
    const api = apiWith();
    await show(api);
    add('oil f', 'FLT-OIL-01');
    await press('Save draft');
    expect(body(api.create)).toEqual({
      receivedDate: '2026-12-13',
      vendorId: null,
      poNumber: null,
      invoiceNumber: null,
      lines: [{ sku: 'FLT-OIL-01', quantity: null, unitPrice: null, expiryDate: null, rack: null }],
    });
    expect(screen.getByText('Saved at 06:30')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'GR-2612130119' })).toBeTruthy();
    expect(setAddress).toHaveBeenCalledWith('/inventory/receipts/6/edit');
    expect(navigate).not.toHaveBeenCalled();

    type('PO number (optional)', 'PO-9');
    await press('Save draft');
    expect(api.create).toHaveBeenCalledOnce();
    expect(api.update.mock.calls[0]?.[0]).toBe(6);
    expect(body(api.update)).toMatchObject({ poNumber: 'PO-9', version: 1 });
    await press('Save draft');
    expect(body(api.update, 1)).toMatchObject({ version: 3 });
  });

  it.each([
    ['85.000', 'Enter the price without a thousands separator, such as 85000 or 85000,50.'],
    ['-1', 'The unit price is zero or more.'],
  ])('the price %s shows its sentence and sends nothing', async (price, sentence) => {
    const api = apiWith();
    await show(api);
    add('oil f', 'FLT-OIL-01');
    type('Unit price of FLT-OIL-01', price);
    await press('Save draft');
    expect(problemOf('Unit price of FLT-OIL-01')).toBe(sentence);
    expect(api.create).not.toHaveBeenCalled();
  });

  it('a part that is counted takes a whole number, and the sentence goes when it is right', async () => {
    const api = apiWith();
    await show(api);
    add('oil f', 'FLT-OIL-01');
    type('Quantity of FLT-OIL-01', '2,5');
    await press('Save draft');
    expect(problemOf('Quantity of FLT-OIL-01')).toBe(
      'FLT-OIL-01 is counted in pcs: enter a whole number.',
    );
    type('Quantity of FLT-OIL-01', '2');
    expect(field('Quantity of FLT-OIL-01').getAttribute('aria-invalid')).toBeNull();
    await press('Save draft');
    expect(api.create).toHaveBeenCalledOnce();
  });

  it('sends a decimal comma as a point, and the expiry date', async () => {
    const api = apiWith();
    await show(api);
    fill();
    type('Expiry date of FLT-OIL-01', '2028-06-30');
    await press('Save draft');
    expect(body(api.create)).toMatchObject({
      vendorId: 3,
      invoiceNumber: 'INV-1',
      lines: [{ quantity: '3.00', unitPrice: '85000.5000', expiryDate: '2028-06-30' }],
    });
  });

  it.each(['Save draft', 'Post receipt'])(
    'TASK-317 %s refuses an expiry date that does not exist, and an emptied one is none',
    async (button) => {
      const api = apiWith();
      await show(api);
      fill();
      const label = 'Expiry date of FLT-OIL-01';
      await typeImpossible(field(label));
      await press(button);
      expect(problemOf(label)).toBe('Enter the expiry date as a date.');
      expect(api.create).not.toHaveBeenCalled();

      await clearImpossible(field(label));
      expect(field(label).getAttribute('aria-invalid')).toBeNull();
      await press('Save draft');
      expect(body(api.create)).toMatchObject({ lines: [{ expiryDate: null }] });
    },
  );

  it('a saved price with three decimals is shown with four, so it is not read as thousands', async () => {
    const api = await showDraft({ lines: [{ ...filterLine, unitPrice: '48000.1250' }] });
    expect(field('Unit price of FLT-OIL-01').value).toBe('48000,1250');
    await press('Save draft');
    expect((body(api.update).lines as { unitPrice: string }[])[0]?.unitPrice).toBe('48000.1250');
  });

  it('what is typed while it saves is still asked for on Cancel', async () => {
    let answer: (value: ReturnType<typeof savedAs>) => void = () => undefined;
    const api = apiWith({
      create: vi
        .fn<ReceiptsApi['create']>()
        .mockReturnValue(new Promise((done) => (answer = done))),
    });
    await show(api);
    type('PO number (optional)', 'PO-1');
    await press('Save draft');
    type('PO number (optional)', 'PO-12');
    await act(async () => answer(savedAs()));
    expect(field('PO number (optional)').value).toBe('PO-12');
    await press('Cancel');
    expect(screen.getByRole('dialog', { name: 'Leave without saving?' })).toBeTruthy();
  });
});

describe('DEC-179 (6) the rack of a line', () => {
  const rackOf = (api: Fake) => (body(api.update).lines as { rack: string | null }[])[0]?.rack;

  it('shows the rack of the part, and untouched it is not sent', async () => {
    const api = await showDraft();
    expect(field('Rack of FLT-OIL-01').value).toBe('A-12');
    await press('Save draft');
    expect(rackOf(api)).toBeNull();
  });

  it('a typed rack is sent, and one equal to the rack of the part is not', async () => {
    const api = await showDraft();
    type('Rack of FLT-OIL-01', ' B-01 ');
    await press('Save draft');
    expect(rackOf(api)).toBe('B-01');
    type('Rack of FLT-OIL-01', 'A-12');
    await press('Save draft');
    expect((body(api.update, 1).lines as { rack: string | null }[])[0]?.rack).toBeNull();
  });

  it('a rack that the draft keeps is sent again', async () => {
    const api = await showDraft({ lines: [{ ...filterLine, rack: 'C-07' }] });
    expect(field('Rack of FLT-OIL-01').value).toBe('C-07');
    await press('Save draft');
    expect(rackOf(api)).toBe('C-07');
  });
});

describe('REQ-INV-004 Post receipt', () => {
  it('an incomplete receipt shows a sentence at each field, and the first gets the focus', async () => {
    const api = apiWith();
    await show(api);
    await press('Post receipt');
    expect(screen.getByText('Add at least one item.')).toBeTruthy();
    add('oil f', 'FLT-OIL-01');
    await press('Post receipt');
    expect(problemOf('Supplier')).toBe('Choose a supplier.');
    expect(problemOf('Invoice or delivery note number')).toBe(
      'Enter the invoice or delivery note number.',
    );
    expect(problemOf('Quantity of FLT-OIL-01')).toBe('Enter a quantity.');
    expect(problemOf('Unit price of FLT-OIL-01')).toBe('Enter a unit price; 0 for a free part.');
    expect(document.activeElement).toBe(field('Supplier'));
    expect(api.create).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('AC-INV-001 a new form is saved, then posted, then its page opens', async () => {
    const api = apiWith();
    await show(api);
    fill();
    await press('Post receipt');
    expect(api.create).toHaveBeenCalledOnce();
    expect(api.post.mock.calls[0]?.[0]).toBe(6);
    expect(body(api.post)).toMatchObject({ vendorId: 3, invoiceNumber: 'INV-1', version: 1 });
    expect(navigate).toHaveBeenCalledWith('/inventory/receipts/6');
  });

  it('when posting is refused the draft stays, and a second press creates no other one', async () => {
    const sentence = 'The date of a Goods Receipt is not after today.';
    const api = apiWith({
      post: vi.fn<ReceiptsApi['post']>().mockResolvedValue(refused(sentence)),
    });
    await show(api);
    fill();
    await press('Post receipt');
    expect(screen.getByRole('alert').textContent).toBe(sentence);
    expect(field('Unit price of FLT-OIL-01').value).toBe('85000,5');
    expect(screen.getByRole('heading', { level: 1, name: 'GR-2612130119' })).toBeTruthy();
    await press('Post receipt');
    expect(api.create).toHaveBeenCalledOnce();
    expect(api.post).toHaveBeenCalledTimes(2);
    // NFR-01: the same request keeps its key.
    expect(api.post.mock.calls[1]?.[2]).toBe(api.post.mock.calls[0]?.[2]);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('a double click sends once', async () => {
    const api = apiWith({
      create: vi.fn<ReceiptsApi['create']>().mockReturnValue(new Promise(() => undefined)),
    });
    await show(api);
    fill();
    const button = screen.getByRole('button', { name: 'Post receipt' });
    await act(async () => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    expect(api.create).toHaveBeenCalledOnce();
  });

  it('a refused save keeps what was typed, and the same click again sends the same key', async () => {
    const api = apiWith({
      create: vi
        .fn<ReceiptsApi['create']>()
        .mockResolvedValueOnce(refused('The server cannot be reached.', 0))
        .mockResolvedValue(savedAs()),
    });
    await show(api);
    fill();
    await press('Save draft');
    expect(screen.getByRole('alert').textContent).toBe('The server cannot be reached.');
    expect(field('Invoice or delivery note number').value).toBe('INV-1');
    await press('Save draft');
    expect(api.create.mock.calls[1]?.[1]).toBe(api.create.mock.calls[0]?.[1]);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('REQ-INV-004 a saved draft', () => {
  it('shows what was saved', async () => {
    await showDraft({ poNumber: 'PO-5', lines: [filterLine] });
    expect(screen.getByText('Draft')).toBeTruthy();
    expect(field('Number').value).toBe('GR-2612130119');
    expect(field('PO number (optional)').value).toBe('PO-5');
    expect(field('Quantity of FLT-OIL-01').value).toBe('9');
    expect(field('Unit price of FLT-OIL-01').value).toBe('85000');
  });

  it('Cancel asks only when something was typed (C-12)', async () => {
    await showDraft();
    await press('Cancel');
    expect(navigate).toHaveBeenCalledWith('/inventory/receipts');
    cleanup();
    navigate.mockClear();
    await showDraft();
    type('PO number (optional)', 'x');
    await press('Cancel');
    expect(navigate).not.toHaveBeenCalled();
    await press('Leave', screen.getByRole('dialog'));
    expect(navigate).toHaveBeenCalledWith('/inventory/receipts');
  });

  it('DEC-179 (3) Delete draft asks first, then opens the list', async () => {
    const api = await showDraft();
    await press('Delete draft');
    const dialog = screen.getByRole('dialog', { name: 'Delete this draft?' });
    expect(dialog.textContent).toContain(
      'GR-2612130119 leaves the list and its number is not used again.',
    );
    await press('Keep it', dialog);
    expect(api.remove).not.toHaveBeenCalled();
    await press('Delete draft');
    await press('Delete draft', screen.getByRole('dialog'));
    expect(api.remove.mock.calls[0]?.slice(0, 2)).toEqual([6, { version: 2 }]);
    expect(navigate).toHaveBeenCalledWith('/inventory/receipts');
  });

  it('DEC-93 Delete draft and Post receipt show only when they are allowed', async () => {
    await showDraft({ allowedActions: ['edit'] });
    expect(screen.queryByRole('button', { name: 'Delete draft' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Post receipt' })).toBeNull();
  });

  it('AC-INV-002 a posted receipt is refused, with the way to correct it', async () => {
    await show(
      apiWith({ get: vi.fn<ReceiptsApi['get']>().mockResolvedValue(ok({ receipt: posted })) }),
      5,
    );
    expect(
      screen.getByText(
        'GR-2612130118 is posted and cannot be edited. Correct it with a GR correction.',
      ),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'GR correction' }).getAttribute('href')).toBe(
      '/inventory/receipts/5/correct',
    );
    expect(screen.queryByRole('button', { name: 'Save draft' })).toBeNull();
  });

  it('a deleted draft shows one sentence', async () => {
    await show(
      apiWith({
        get: vi
          .fn<ReceiptsApi['get']>()
          .mockResolvedValue(refused('This Goods Receipt does not exist.', 404)),
      }),
      6,
    );
    expect(screen.getByRole('alert').textContent).toBe('This Goods Receipt does not exist.');
  });
});
