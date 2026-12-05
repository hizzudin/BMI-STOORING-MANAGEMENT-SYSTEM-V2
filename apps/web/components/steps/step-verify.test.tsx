import type { StepVerification, StoredFile } from '@bmi/shared';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StepsApi } from '../../lib/steps-api';
import { StepVerify } from './StepVerify';

// The viewer draws a PDF with pdf.js; here it only needs to open.
vi.mock('../../lib/uploads/pdf', () => ({
  openPdf: vi.fn(async () => ({
    numPages: 1,
    getPage: vi.fn(async () => ({
      getViewport: () => ({ width: 100, height: 100 }),
      render: () => ({ promise: Promise.resolve() }),
    })),
    destroy: vi.fn(async () => {}),
  })),
}));

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(new Uint8Array([37, 80, 68, 70]))),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const photo = (id: number, change: Partial<StoredFile> = {}): StoredFile => ({
  id,
  profile: 'Photo',
  status: 'Ready',
  rejectReason: null,
  originalName: `IMG_000${id}.jpg`,
  originalBytes: 4_404_019,
  storedBytes: 421_888,
  width: 1600,
  height: 1200,
  pageCount: null,
  capturedAt: '2026-11-04T06:58:02.000Z',
  thumbnailUrl: `https://files.test/${id}-thumb.jpg`,
  fileUrl: `https://files.test/${id}.jpg`,
  uploadedBy: { name: 'Joko', role: 'Mechanic' },
  uploadedAt: '2026-11-04T07:00:10.000Z',
  ...change,
});

const invoice = photo(4, {
  profile: 'PDF',
  originalName: 'invoice.pdf',
  width: null,
  height: null,
  pageCount: 1,
  capturedAt: null,
  thumbnailUrl: null,
  fileUrl: 'https://files.test/4.pdf',
});

const verification = (change: Partial<StepVerification> = {}): StepVerification => ({
  spk: {
    id: 9,
    spkNumber: 'SPK-2611040139',
    licensePlate: 'B 9012 KX',
    title: 'PM 20.000 km',
    status: 'In_Progress',
  },
  step: {
    id: 3,
    sequenceNo: 3,
    stepCount: 4,
    name: 'Mechanic Action',
    status: 'Submitted',
    attemptNo: 1,
    tracksWorkTime: true,
  },
  // 14:10:05 WIB
  submitted: {
    by: { name: 'Joko', role: 'Mechanic' },
    at: '2026-11-04T07:10:05.000Z',
    onBehalfOf: null,
  },
  times: {
    attemptNo: 1,
    workedSeconds: 4 * 3600 + 58 * 60 + 12,
    pausedSeconds: 30 * 60,
    pauseReasons: ['Break_Shift_End'],
    totalWorkedSeconds: 4 * 3600 + 58 * 60 + 12,
    totalPausedSeconds: 30 * 60,
  },
  slots: [
    { slot: 'Invoice', files: [invoice] },
    { slot: 'Repair_Photo', files: [photo(1), photo(2)] },
  ],
  allowedActions: ['verify', 'return'],
  verifyRefusal: null,
  ...change,
});

const decided = { ok: true as const, data: { spk: { id: 9 }, step: { id: 3 } } };

function fakeApi(first: StepVerification, again: StepVerification = first) {
  return {
    getVerification: vi
      .fn()
      .mockResolvedValueOnce({ ok: true, data: { verification: first } })
      .mockResolvedValue({ ok: true, data: { verification: again } }),
    verify: vi.fn().mockResolvedValue(decided),
    returnStep: vi.fn().mockResolvedValue(decided),
  } as unknown as StepsApi & Record<string, ReturnType<typeof vi.fn>>;
}

async function show(
  first: StepVerification,
  options: { again?: StepVerification; focusNote?: boolean } = {},
) {
  const api = fakeApi(first, options.again);
  const navigate = vi.fn();
  await act(async () => {
    render(
      <StepVerify
        api={api}
        spkId={9}
        stepId={3}
        focusNote={options.focusNote ?? false}
        navigate={navigate}
      />,
    );
  });
  return { api, navigate };
}

const note = () => screen.getByLabelText('Note (required to return)') as HTMLTextAreaElement;
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;

describe('TASK-205 StepVerify (REQ-ENG-005, REQ-ENG-010)', () => {
  it('REQ-ENG-010 shows the head, who submitted when, and the working and paused time', async () => {
    await show(verification());
    expect(screen.getByText('SPK-2611040139 · Step 3 of 4')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Verify Mechanic Action' })).toBeTruthy();
    expect(screen.getByText('Submitted', { selector: '.pill' })).toBeTruthy();
    expect(screen.getByText('Submitted by Joko · 14:10:05')).toBeTruthy();
    expect(screen.getByText('04:58:12')).toBeTruthy();
    expect(screen.getByText('00:30:00 · Break or shift ended')).toBeTruthy();
    expect(screen.queryByText('Total working time')).toBeNull();
  });

  it('REQ-ENG-015 a later attempt shows the totals of every attempt too', async () => {
    await show(
      verification({
        step: { ...verification().step, attemptNo: 2 },
        times: {
          attemptNo: 2,
          workedSeconds: 600,
          pausedSeconds: 0,
          pauseReasons: [],
          totalWorkedSeconds: 3600 + 600,
          totalPausedSeconds: 300,
        },
      }),
    );
    expect(screen.getByText('Attempt 2')).toBeTruthy();
    expect(screen.getByText('00:10:00')).toBeTruthy();
    expect(screen.getByText('Total working time')).toBeTruthy();
    expect(screen.getByText('01:10:00')).toBeTruthy();
    expect(screen.getByText('00:05:00')).toBeTruthy();
  });

  it('REQ-ENG-017 a module without work time shows no time rows', async () => {
    await show(
      verification({ times: null, step: { ...verification().step, tracksWorkTime: false } }),
    );
    expect(screen.queryByText('Working time')).toBeNull();
    expect(screen.queryByText('Paused')).toBeNull();
  });

  it('REQ-ENG-010 C-29 the files show by slot and open in the read-only PhotoViewer with their own slot', async () => {
    await show(verification());
    const repair = screen.getByRole('list', { name: 'Repair photo files' });
    expect(within(repair).getAllByRole('button')).toHaveLength(2);
    expect(screen.getByRole('list', { name: 'Invoice files' })).toBeTruthy();
    fireEvent.click(within(repair).getByRole('button', { name: 'IMG_0001.jpg' }));
    const viewer = screen.getByRole('dialog', { name: 'IMG_0001.jpg' });
    expect(within(viewer).getByText('Repair photo')).toBeTruthy();
    expect(within(viewer).getByText('Mechanic Action')).toBeTruthy();
    expect(within(viewer).queryByRole('button', { name: 'Remove' })).toBeNull();
    // Previous walks to the invoice, which shows its own slot.
    fireEvent.click(within(viewer).getByRole('button', { name: 'Previous' }));
    const pdf = screen.getByRole('dialog', { name: 'invoice.pdf' });
    expect(within(pdf).getByText('Invoice')).toBeTruthy();
  });

  it('REQ-ENG-010 a step with no files says so', async () => {
    await show(verification({ slots: [] }));
    expect(screen.getByText('No photos or invoices.')).toBeTruthy();
  });

  it('REQ-FUP-016 a file that is not Ready shows its state, with no image and no viewer', async () => {
    await show(
      verification({
        slots: [
          {
            slot: 'Repair_Photo',
            files: [photo(5, { status: 'Pending', thumbnailUrl: null, fileUrl: null })],
          },
        ],
      }),
    );
    const thumb = button('IMG_0005.jpg, Pending');
    expect(thumb.querySelector('img')).toBeNull();
    expect(thumb.disabled).toBe(true);
  });

  it('AC-ENG-004 BR-03 Verify is disabled with its reason when refused', async () => {
    await show(
      verification({
        allowedActions: ['return'],
        verifyRefusal: 'You submitted this step, so you cannot verify it.',
      }),
    );
    expect(button('Verify').disabled).toBe(true);
    expect(screen.getByText('You submitted this step, so you cannot verify it.')).toBeTruthy();
    expect(button('Return to executor').disabled).toBe(false);
  });

  it('DEC-93 without step.verify the Decision card is hidden', async () => {
    await show(verification({ allowedActions: [], verifyRefusal: null }));
    expect(screen.queryByRole('heading', { name: 'Decision' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Verify' })).toBeNull();
  });

  it('AC-ENG-005 Return without a note shows the sentence and sends nothing', async () => {
    const { api } = await show(verification());
    fireEvent.change(note(), { target: { value: '   ' } });
    await act(async () => {
      fireEvent.click(button('Return to executor'));
    });
    expect(screen.getByText('Write a note to return the step.')).toBeTruthy();
    expect(api.returnStep).not.toHaveBeenCalled();
  });

  it('REQ-ENG-005 Return with a note sends it and goes back to the SPK', async () => {
    const { api, navigate } = await show(verification());
    fireEvent.change(note(), { target: { value: ' add a photo of the new pads fitted. ' } });
    await act(async () => {
      fireEvent.click(button('Return to executor'));
    });
    expect(api.returnStep).toHaveBeenCalledWith(
      9,
      3,
      { note: 'add a photo of the new pads fitted.' },
      expect.any(String),
    );
    expect(navigate).toHaveBeenCalledWith('/spk/9');
  });

  it('REQ-ENG-005 Verify without a note sends none and goes back to the SPK', async () => {
    const { api, navigate } = await show(verification());
    await act(async () => {
      fireEvent.click(button('Verify'));
    });
    expect(api.verify).toHaveBeenCalledWith(9, 3, {}, expect.any(String));
    expect(navigate).toHaveBeenCalledWith('/spk/9');
  });

  it('REQ-ENG-005 a 409 shows its sentence and reloads the step', async () => {
    const api = fakeApi(verification(), verification({ allowedActions: [], verifyRefusal: null }));
    api.verify.mockResolvedValue({
      ok: false,
      status: 409,
      message: 'This step is already verified.',
    });
    const navigate = vi.fn();
    await act(async () => {
      render(<StepVerify api={api} spkId={9} stepId={3} focusNote={false} navigate={navigate} />);
    });
    await act(async () => {
      fireEvent.click(button('Verify'));
    });
    expect(screen.getByText('This step is already verified.')).toBeTruthy();
    expect(api.getVerification).toHaveBeenCalledTimes(2);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('NFR-01 a retry after a network failure sends the same Idempotency-Key', async () => {
    const api = fakeApi(verification());
    api.verify.mockResolvedValueOnce({ ok: false, status: 0, message: 'No connection.' });
    await act(async () => {
      render(<StepVerify api={api} spkId={9} stepId={3} focusNote={false} navigate={vi.fn()} />);
    });
    await act(async () => {
      fireEvent.click(button('Verify'));
    });
    await act(async () => {
      fireEvent.click(button('Verify'));
    });
    expect(api.verify).toHaveBeenCalledTimes(2);
    expect(api.verify.mock.calls[1]?.[3]).toBe(api.verify.mock.calls[0]?.[3]);
  });

  it('REQ-ENG-005 Return from SPKDetail opens with the note focused', async () => {
    await show(verification(), { focusNote: true });
    expect(document.activeElement).toBe(note());
  });
});
