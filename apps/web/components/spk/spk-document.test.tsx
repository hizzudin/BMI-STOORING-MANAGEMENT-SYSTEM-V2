import type { SpkDocumentPdfResponse, SpkDocumentResponse } from '@bmi/shared';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SpkDocumentsApi } from '../../lib/spk-documents-api';
import { PDF_FAILED, PDF_POLL_LIMIT, SpkDocumentPage } from './SpkDocumentPage';

// TASK-212 (specs/design.md 5.36, REQ-SPKD-001, DEC-172 [B4], [S10], [S13]): the SPK document page
// with a mocked API.

afterEach(cleanup);

const notFinal: SpkDocumentResponse['document'] = {
  spkNumber: 'SPK-2611040147',
  title: 'PM 20.000 km',
  version: 3,
  notFinal: true,
  checksum: null,
  templateVersion: 1,
  html: '<!doctype html><html><body><h1>PM 20.000 km</h1><div>NOT FINAL</div></body></html>',
  allowedActions: ['download'],
};

const completed: SpkDocumentResponse['document'] = {
  ...notFinal,
  notFinal: false,
  checksum: '9f3a2b7c' + '0'.repeat(56),
};

const ok = <T,>(data: T) => Promise.resolve({ ok: true as const, data });

function fakeApi(get: SpkDocumentResponse['document'] = notFinal) {
  const api = {
    get: vi.fn(() => ok({ document: get })),
    requestPdf: vi.fn(),
    pdfStatus: vi.fn(),
  } as unknown as SpkDocumentsApi;
  return api;
}

const frame = () => screen.getByTitle('SPK document') as HTMLIFrameElement;

describe('TASK-212 the SPK document page (REQ-SPKD-001, DEC-172 [B4])', () => {
  it('REQ-SPKD-001 the server HTML loads in the iframe, with the Not final checksum', async () => {
    const api = fakeApi();
    render(<SpkDocumentPage id={7} api={api} />);
    expect(await screen.findByTitle('SPK document')).toBeTruthy();
    expect(frame().getAttribute('srcdoc')).toContain('NOT FINAL');
    expect(screen.getByTestId('spk-document-meta').textContent).toContain('Checksum — (not final)');
    expect(screen.getByText('Not final')).toBeTruthy();
  });

  it('DEC-172 a Completed document shows its 8 uppercase hex checksum', async () => {
    render(<SpkDocumentPage id={7} api={fakeApi(completed)} />);
    await screen.findByTitle('SPK document');
    expect(screen.getByTestId('spk-document-meta').textContent).toContain('Checksum 9F3A2B7C');
    expect(screen.getByText('Completed')).toBeTruthy();
  });

  it('DEC-172 [B4] Print calls the iframe contentWindow.print and never the shell', async () => {
    const api = fakeApi();
    render(<SpkDocumentPage id={7} api={api} />);
    await screen.findByTitle('SPK document');
    const print = vi.fn();
    const focus = vi.fn();
    Object.defineProperty(frame(), 'contentWindow', {
      value: { print, focus },
      configurable: true,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Print' }));
    expect(focus).toHaveBeenCalledTimes(1);
    expect(print).toHaveBeenCalledTimes(1);
  });

  it('REQ-SPKD-001 the loading and the 404 sentences show', async () => {
    const loading = {
      ...fakeApi(),
      get: vi.fn(() => new Promise(() => undefined)),
    } as unknown as SpkDocumentsApi;
    const { unmount } = render(<SpkDocumentPage id={7} api={loading} />);
    expect(screen.getByText('Preparing the document…')).toBeTruthy();
    unmount();

    const missing = {
      ...fakeApi(),
      get: vi.fn(() =>
        Promise.resolve({ ok: false as const, status: 404, message: 'This SPK does not exist.' }),
      ),
    } as unknown as SpkDocumentsApi;
    render(<SpkDocumentPage id={999} api={missing} />);
    expect((await screen.findByRole('alert')).textContent).toBe('This SPK does not exist.');
  });

  it('REQ-SPKD-001 the 403 sentence shows', async () => {
    const refused = {
      ...fakeApi(),
      get: vi.fn(() =>
        Promise.resolve({
          ok: false as const,
          status: 403,
          message: 'You do not have permission to do this.',
        }),
      ),
    } as unknown as SpkDocumentsApi;
    render(<SpkDocumentPage id={7} api={refused} />);
    expect((await screen.findByRole('alert')).textContent).toBe(
      'You do not have permission to do this.',
    );
  });
});

describe('TASK-212 the PDF button (DEC-172 [S10], [S13], NFR-01, NFR-13)', () => {
  it('DEC-172 [S10] Download PDF sends the version and checksum with a key, polls and shows the link', async () => {
    const api = fakeApi();
    const ready: SpkDocumentPdfResponse = {
      status: 'ready',
      jobId: 'spk-document-7-v3-t1',
      url: 'http://localhost:3001/storage/fs/token',
    };
    (api.requestPdf as ReturnType<typeof vi.fn>).mockReturnValue(
      ok({ status: 'queued', jobId: 'spk-document-7-v3-t1' }),
    );
    (api.pdfStatus as ReturnType<typeof vi.fn>).mockReturnValue(ok(ready));
    render(<SpkDocumentPage id={7} api={api} />);
    await screen.findByTitle('SPK document');

    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    expect(api.requestPdf).toHaveBeenCalledWith(
      7,
      { version: 3, checksum: null },
      expect.any(String),
    );
    const key = (api.requestPdf as ReturnType<typeof vi.fn>).mock.calls[0]?.[2] as string;
    expect(key.length).toBeGreaterThan(10);

    const link = await screen.findByRole('link', { name: 'Open PDF' }, { timeout: 4_000 });
    expect(link.getAttribute('href')).toBe(ready.url);
    expect(api.pdfStatus).toHaveBeenCalledWith(7, ready.jobId);
  }, 10_000);

  it('DEC-172 [S13] a failed PDF keeps the page with its one sentence', async () => {
    const api = fakeApi();
    (api.requestPdf as ReturnType<typeof vi.fn>).mockReturnValue(
      ok({ status: 'failed', jobId: 'j', error: PDF_FAILED }),
    );
    render(<SpkDocumentPage id={7} api={api} />);
    await screen.findByTitle('SPK document');
    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(PDF_FAILED));
    expect(screen.getByTitle('SPK document')).toBeTruthy();
  });

  it('DEC-172 [S13] M9 a PDF that never becomes ready stops polling with the one sentence', async () => {
    vi.useFakeTimers();
    try {
      const api = fakeApi();
      (api.requestPdf as ReturnType<typeof vi.fn>).mockReturnValue(
        ok({ status: 'queued', jobId: 'spk-document-7-v3-t1' }),
      );
      (api.pdfStatus as ReturnType<typeof vi.fn>).mockReturnValue(
        ok({ status: 'rendering', jobId: 'spk-document-7-v3-t1' }),
      );
      render(<SpkDocumentPage id={7} api={api} />);
      await act(async () => {
        await Promise.resolve();
      });
      expect(screen.getByTitle('SPK document')).toBeTruthy();
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
        await Promise.resolve();
      });
      for (let poll = 0; poll <= PDF_POLL_LIMIT; poll += 1) {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(1_000);
        });
      }
      expect(screen.getByRole('alert').textContent).toBe(PDF_FAILED);
      expect(api.pdfStatus).toHaveBeenCalledTimes(PDF_POLL_LIMIT);
    } finally {
      vi.useRealTimers();
    }
  });
});
