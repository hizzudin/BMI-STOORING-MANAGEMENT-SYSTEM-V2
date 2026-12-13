import type { GoodsReceipt, PermissionCode, StoredFile, UploadLinkRequest } from '@bmi/shared';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReceiptsApi } from '../../lib/receipts-api';
import { UploadQueue } from '../../lib/uploads/upload-queue';
import { UploadProvider } from '../files/UploadProvider';
import { CapabilitiesProvider } from '../shell/capabilities';
import { ReceiptCorrection } from './ReceiptCorrection';
import {
  draft,
  filterLine,
  invoice,
  ok,
  oilLine,
  posted,
  refused,
  savedAs,
} from './receipts-fixtures';

// TASK-303 (specs/design.md 5.40, REQ-INV-005, AC-INV-002, DEC-177, DEC-179): GR correction.

const navigate = vi.fn();
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

type Fake = {
  get: ReturnType<typeof vi.fn<ReceiptsApi['get']>>;
  correct: ReturnType<typeof vi.fn<ReceiptsApi['correct']>>;
};
const apiWith = (
  receipt: GoodsReceipt = posted,
  answer: Awaited<ReturnType<ReceiptsApi['correct']>> = savedAs({ id: 5, status: 'Posted' }),
): Fake => ({
  get: vi.fn<ReceiptsApi['get']>().mockResolvedValue(ok({ receipt })),
  correct: vi.fn<ReceiptsApi['correct']>().mockResolvedValue(answer),
});

/** The real queue over fake routes; `result` is what the server says about the file. */
function fakeQueue(result: Partial<StoredFile> = {}, landed: Promise<boolean> | boolean = true) {
  const asked: UploadLinkRequest[] = [];
  const pending: StoredFile = { ...invoice, status: 'Pending' };
  const queue = new UploadQueue({
    prepare: async (file, profile) => ({
      ok: true,
      blob: file,
      contentType: profile === 'PDF' ? 'application/pdf' : 'image/jpeg',
      capturedAt: null,
    }),
    requestLink: async (body) => {
      asked.push(body);
      const upload = { url: 'http://files.test/put', method: 'PUT' as const, headers: {} };
      return ok({ file: pending, upload: { ...upload, expiresAt: '' } });
    },
    put: async () => landed,
    markUploaded: async () => ok({ file: pending }),
    get: async () => ok({ file: { ...invoice, ...result } }),
    wait: async () => undefined,
    newKey: () => crypto.randomUUID(),
    previewOf: () => null,
  });
  return { queue, asked };
}

const settle = async () => {
  for (let turn = 0; turn < 40; turn += 1) await Promise.resolve();
};
const show = async (
  api: Fake,
  queue: UploadQueue = fakeQueue().queue,
  codes: PermissionCode[] = ['inventory.manage', 'files.upload'],
) => {
  await act(async () => {
    render(
      <CapabilitiesProvider capabilities={new Set(codes)}>
        <UploadProvider queue={queue}>
          <ReceiptCorrection api={api} id={5} navigate={navigate} />
        </UploadProvider>
      </CapabilitiesProvider>,
    );
  });
  return api;
};

const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const type = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const press = async (name: string, where: HTMLElement = document.body) => {
  await act(async () => {
    fireEvent.click(within(where).getByRole('button', { name }));
    await settle();
  });
};
const pick = async (...files: File[]) => {
  await act(async () => {
    fireEvent.change(field('Corrected invoice (optional)'), { target: { files } });
    await settle();
  });
};
const pdf = new File(['%PDF-'], 'invoice.pdf', { type: 'application/pdf' });
const photo = new File(['x'], 'invoice.jpg', { type: 'image/jpeg' });
const figures = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((row) =>
      [...row.children].map((cell) => cell.querySelector('input')?.value ?? cell.textContent),
    );
const problemOf = (label: string) =>
  document.getElementById(field(label).getAttribute('aria-describedby') ?? '')?.textContent;

describe('REQ-INV-005 GR correction, the figures', () => {
  it('starts with the first line and its present figures', async () => {
    await show(apiWith());
    expect(screen.getByRole('heading', { level: 1, name: 'GR correction' })).toBeTruthy();
    const line = field('Line to correct') as unknown as HTMLSelectElement;
    expect([...line.options].map((one) => one.text)).toEqual([
      'Oil filter · FLT-OIL-01',
      'Engine oil 15W-40 · SKU-1029',
    ]);
    expect(figures()).toEqual([
      ['Quantity', '9', '9'],
      ['Unit price', 'Rp 85.000', '85000'],
      ['Total', 'Rp 765.000', 'Rp 765.000'],
    ]);
  });

  it('the new total follows the typing, and another line brings its own figures', async () => {
    await show(apiWith());
    type('Quantity now', '8');
    type('Reason', 'One was broken');
    expect(figures()[2]).toEqual(['Total', 'Rp 765.000', 'Rp 680.000']);
    type('Line to correct', '12');
    expect(figures()).toEqual([
      ['Quantity', '60 L', '60'],
      ['Unit price', 'Rp 48.000,50', '48000,5'],
      ['Total', 'Rp 2.880.030', 'Rp 2.880.030'],
    ]);
    expect(field('Reason').value).toBe('One was broken');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('DEC-176 two lines of one part can be told apart', async () => {
    await show(
      apiWith({ ...posted, lines: [filterLine, oilLine, { ...filterLine, id: 13, rack: 'B-02' }] }),
    );
    const line = field('Line to correct') as unknown as HTMLSelectElement;
    expect([...line.options].map((one) => one.text)).toEqual([
      'Oil filter · FLT-OIL-01 · line 1',
      'Engine oil 15W-40 · SKU-1029',
      'Oil filter · FLT-OIL-01 · line 3',
    ]);
  });
});

describe('REQ-INV-005 Post correction', () => {
  it('needs a changed figure and a reason', async () => {
    const api = await show(apiWith());
    await press('Post correction');
    expect(problemOf('Reason')).toBe('Give a reason for the correction.');
    type('Reason', 'Checked again');
    await press('Post correction');
    expect(screen.getByRole('alert').textContent).toBe('Change the quantity or the unit price.');
    expect(api.correct).not.toHaveBeenCalled();
  });

  it.each([
    ['Quantity now', '', 'Enter a quantity.'],
    ['Quantity now', '2,5', 'FLT-OIL-01 is counted in pcs: enter a whole number.'],
    ['Unit price now', '', 'Enter a unit price; 0 for a free part.'],
    [
      'Unit price now',
      '99.000',
      'Enter the price without a thousands separator, such as 85000 or 85000,50.',
    ],
  ])('%s typed as "%s" shows its sentence and sends nothing', async (label, text, sentence) => {
    const api = await show(apiWith());
    type('Reason', 'Checked again');
    type(label, text);
    await press('Post correction');
    expect(problemOf(label)).toBe(sentence);
    expect(document.activeElement).toBe(field(label));
    expect(api.correct).not.toHaveBeenCalled();
  });

  it('sends the figures that should be right, also 0, and opens the receipt', async () => {
    const api = await show(apiWith());
    type('Quantity now', '0');
    type('Reason', 'Never delivered');
    await press('Post correction');
    expect(api.correct.mock.calls[0]?.slice(0, 2)).toEqual([
      5,
      {
        lineId: 11,
        quantity: '0.00',
        unitPrice: '85000.0000',
        reason: 'Never delivered',
        invoiceFileId: null,
        version: 4,
      },
    ]);
    expect(navigate).toHaveBeenCalledWith('/inventory/receipts/5');
  });

  it('DEC-177 a refusal next to an opname keeps everything, and sends the same key again', async () => {
    const sentence =
      'The quantity cannot be corrected: stock opname SA-2612020004 counts this part and is not approved yet. The unit price can still be corrected.';
    const api = await show(apiWith(posted, refused(sentence)));
    type('Quantity now', '8');
    type('Reason', 'One was broken');
    await press('Post correction');
    expect(screen.getByRole('alert').textContent).toBe(sentence);
    expect(field('Quantity now').value).toBe('8');
    expect(field('Reason').value).toBe('One was broken');
    await press('Post correction');
    expect(api.correct.mock.calls[1]?.[2]).toBe(api.correct.mock.calls[0]?.[2]);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('a double click sends once', async () => {
    const api = apiWith();
    api.correct.mockReturnValue(new Promise(() => undefined));
    await show(api);
    type('Quantity now', '8');
    type('Reason', 'One was broken');
    const button = screen.getByRole('button', { name: 'Post correction' });
    await act(async () => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    expect(api.correct).toHaveBeenCalledOnce();
  });

  it('Cancel asks only when something was typed (C-12)', async () => {
    await show(apiWith());
    await press('Cancel');
    expect(navigate).toHaveBeenCalledWith('/inventory/receipts/5');
    navigate.mockClear();
    type('Quantity now', '8');
    await press('Cancel');
    expect(navigate).not.toHaveBeenCalled();
    await press('Leave', screen.getByRole('dialog'));
    expect(navigate).toHaveBeenCalledWith('/inventory/receipts/5');
  });

  it('a draft, and a receipt that may not be corrected, are refused in one sentence', async () => {
    await show(apiWith(draft));
    expect(screen.getByRole('alert').textContent).toBe(
      'GR-2612130119 is a draft: edit it instead of correcting it.',
    );
    cleanup();
    await show(apiWith({ ...posted, allowedActions: [] }));
    expect(screen.getByRole('alert').textContent).toBe('This Goods Receipt cannot be corrected.');
    expect(screen.queryByRole('button', { name: 'Post correction' })).toBeNull();
  });
});

describe('DEC-179 (10) the corrected invoice', () => {
  const change = () => {
    type('Unit price now', '99000');
    type('Reason', 'Invoice was revised');
  };
  const sentFile = (api: Fake) =>
    (api.correct.mock.calls[0]?.[1] as { invoiceFileId: number | null } | undefined)?.invoiceFileId;

  it.each([
    ['a PDF', pdf, 'PDF'],
    ['a picture', photo, 'Document'],
  ])('%s goes up with its own profile and is sent', async (_what, file, profile) => {
    const { queue, asked } = fakeQueue();
    const api = await show(apiWith(), queue);
    change();
    await pick(file);
    expect(asked.map((one) => one.profile)).toEqual([profile]);
    expect(screen.getByText(file.name)).toBeTruthy();
    await press('Post correction');
    expect(sentFile(api)).toBe(71);
    // The slot is empty for the next correction of this receipt.
    expect(queue.snapshot()).toHaveLength(0);
  });

  it('holds one file: the next one replaces it, and two at once are refused', async () => {
    const { queue } = fakeQueue();
    await show(apiWith(), queue);
    await pick(pdf);
    await pick(photo);
    expect(queue.snapshot().map((one) => one.name)).toEqual(['invoice.jpg']);
    await pick(pdf, photo);
    expect(screen.getByText('Add one photo or one PDF.')).toBeTruthy();
    expect(queue.snapshot()).toHaveLength(1);
    await press('Remove');
    expect(queue.snapshot()).toHaveLength(0);
  });

  it('while the file travels Post correction waits, then sends once', async () => {
    let land: (ok: boolean) => void = () => undefined;
    const { queue } = fakeQueue({}, new Promise<boolean>((done) => (land = done)));
    const api = await show(apiWith(), queue);
    change();
    await pick(pdf);
    await press('Post correction');
    const waiting = screen.getByRole('button', { name: 'Sending when the file finishes…' });
    expect((waiting as HTMLButtonElement).disabled).toBe(true);
    expect(api.correct).not.toHaveBeenCalled();
    await act(async () => {
      land(true);
      await settle();
    });
    expect(api.correct).toHaveBeenCalledOnce();
    expect(sentFile(api)).toBe(71);
  });

  it('a change or Remove while it waits stops the waiting: nothing is sent by itself', async () => {
    let land: (ok: boolean) => void = () => undefined;
    const { queue } = fakeQueue({}, new Promise<boolean>((done) => (land = done)));
    const api = await show(apiWith(), queue);
    change();
    await pick(pdf);
    await press('Post correction');
    type('Reason', 'Invoice was rev');
    expect(screen.getByRole('button', { name: 'Post correction' })).toBeTruthy();
    await press('Post correction');
    await press('Remove');
    await act(async () => {
      land(true);
      await settle();
    });
    expect(api.correct).not.toHaveBeenCalled();
  });

  it('a rejected file blocks with its sentence until it is removed', async () => {
    const { queue } = fakeQueue({ status: 'Rejected', rejectReason: 'This PDF is encrypted.' });
    const api = await show(apiWith(), queue);
    change();
    await pick(pdf);
    expect(screen.getByText('This PDF is encrypted.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    await press('Post correction');
    expect(screen.getByRole('alert').textContent).toBe(
      'The corrected invoice was not sent. Remove it, or add it again.',
    );
    expect(api.correct).not.toHaveBeenCalled();
    await press('Remove');
    await press('Post correction');
    expect(sentFile(api)).toBeNull();
  });

  it('a file that could not be sent offers Retry', async () => {
    await show(apiWith(), fakeQueue({}, false).queue);
    await pick(pdf);
    expect(screen.getByText('This file was not sent. Retry, or remove it.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });

  it('DEC-93 without files.upload the card is not there', async () => {
    await show(apiWith(), undefined, ['inventory.manage']);
    expect(screen.queryByText('Corrected invoice (optional)')).toBeNull();
  });
});
