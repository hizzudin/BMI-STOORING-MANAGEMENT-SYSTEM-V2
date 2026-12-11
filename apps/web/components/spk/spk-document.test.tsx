import type { SpkDocumentPdfResponse, SpkDocumentResponse } from '@bmi/shared';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SpkDocumentsApi } from '../../lib/spk-documents-api';
import { PDF_FAILED, PDF_POLL_LIMIT, SpkDocumentPage } from './SpkDocumentPage';
import { A4_HEIGHT_PX, A4_WIDTH_PX, a4ScaleFor, SpkDocument } from './SpkDocument';

// TASK-212 (specs/design.md 5.36, REQ-SPKD-001, DEC-172 [B4], [S10], [S13]): the SPK document page
// with a mocked API.

class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];

  constructor(private readonly callback: ResizeObserverCallback) {
    FakeResizeObserver.instances.push(this);
  }

  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}

  trigger(width: number): void {
    this.callback(
      [{ contentRect: { width } } as ResizeObserverEntry],
      this as unknown as ResizeObserver,
    );
  }
}

beforeEach(() => {
  FakeResizeObserver.instances = [];
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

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

  it('DEC-174 [M6] a version 2 document shows its template pill and the step assignment', async () => {
    const api = fakeApi({
      ...completed,
      templateVersion: 2,
      html: '<!doctype html><html><body><h2>STEP ASSIGNMENT</h2><div>Template v2</div></body></html>',
    });
    render(<SpkDocumentPage id={7} api={api} />);
    await screen.findByTitle('SPK document');
    expect(screen.getByText('Template v2')).toBeTruthy();
    expect(frame().getAttribute('srcdoc')).toContain('STEP ASSIGNMENT');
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

describe('TASK-212 Bug 1 the A4 iframe preview', () => {
  it('Bug 1 a4ScaleFor keeps the A4 width at 1440, 1280 and 1024 and shrinks below it', () => {
    for (const width of [1440, 1280, 1024]) expect(a4ScaleFor(width)).toBe(1);
    expect(a4ScaleFor(397)).toBe(397 / A4_WIDTH_PX);
    expect(a4ScaleFor(0)).toBe(1);
  });

  it('Bug 1 the iframe is a fixed 794 × 1123 sheet, never stretched at 1440, 1280 and 1024', () => {
    for (const width of [1440, 1280, 1024]) {
      FakeResizeObserver.instances = [];
      const { unmount } = render(<SpkDocument html="<html><body>sheet</body></html>" />);
      const observer = FakeResizeObserver.instances[0];
      if (!observer) throw new Error('the A4 stage did not observe its width');
      act(() => observer.trigger(width));
      const iframe = frame();
      expect(iframe.style.width).toBe(`${A4_WIDTH_PX}px`);
      expect(iframe.style.height).toBe(`${A4_HEIGHT_PX}px`);
      expect(iframe.style.transform).toBe('scale(1)');
      const paper = iframe.parentElement as HTMLElement;
      expect(paper.style.width).toBe(`${A4_WIDTH_PX}px`);
      expect(paper.style.height).toBe(`${A4_HEIGHT_PX}px`);
      expect(iframe.getAttribute('srcdoc')).toContain('sheet');
      unmount();
    }
  });

  it('Bug 1 below the A4 width the whole sheet scales proportionally and keeps the ratio', () => {
    const width = 397;
    render(<SpkDocument html="<html><body>sheet</body></html>" />);
    const observer = FakeResizeObserver.instances[0];
    if (!observer) throw new Error('the A4 stage did not observe its width');
    act(() => observer.trigger(width));
    const iframe = frame();
    const scale = width / A4_WIDTH_PX;
    expect(iframe.style.width).toBe(`${A4_WIDTH_PX}px`);
    expect(iframe.style.height).toBe(`${A4_HEIGHT_PX}px`);
    expect(iframe.style.transform).toBe(`scale(${scale})`);
    const paper = iframe.parentElement as HTMLElement;
    expect(paper.style.width).toBe(`${width}px`);
    expect(paper.style.height).toBe(`${A4_HEIGHT_PX * scale}px`);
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
