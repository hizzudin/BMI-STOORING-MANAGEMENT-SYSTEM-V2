import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * TASK-212 (DEC-172 [B3], [B8]): the one Chromium adapter. The options are pinned here: background
 * colours print, the CSS page size wins, and the 8 mm `@page` margin is the only margin.
 */

const mocks = vi.hoisted(() => ({
  launch: vi.fn(),
  newPage: vi.fn(),
  setContent: vi.fn(),
  pdf: vi.fn(),
  close: vi.fn(),
}));

vi.mock('playwright-core', () => ({ chromium: { launch: mocks.launch } }));

import { ChromiumPdf } from './chromium-pdf.js';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.launch.mockResolvedValue({ newPage: mocks.newPage, close: mocks.close });
  mocks.newPage.mockResolvedValue({ setContent: mocks.setContent, pdf: mocks.pdf });
  mocks.pdf.mockResolvedValue(Buffer.from('%PDF-1.7 test'));
});

describe('TASK-212 the Chromium PDF renderer (DEC-172 [B8])', () => {
  it('DEC-172 [B8] printBackground and preferCSSPageSize are set and no page.pdf margin is passed', async () => {
    const bytes = await new ChromiumPdf().render('<html><body>document</body></html>');

    expect([...bytes]).toEqual([...Buffer.from('%PDF-1.7 test')]);
    expect(mocks.setContent).toHaveBeenCalledWith('<html><body>document</body></html>', {
      waitUntil: 'load',
      timeout: 120_000,
    });
    expect(mocks.pdf).toHaveBeenCalledTimes(1);
    const options = mocks.pdf.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(options).toMatchObject({
      format: 'A4',
      printBackground: true,
      preferCSSPageSize: true,
    });
    expect(options).not.toHaveProperty('margin');
    expect(mocks.close).toHaveBeenCalledTimes(1);
  });

  it('DEC-172 [B8] the browser closes when a render fails', async () => {
    mocks.setContent.mockRejectedValue(new Error('the page failed'));

    await expect(new ChromiumPdf().render('<html></html>')).rejects.toThrow('the page failed');
    expect(mocks.close).toHaveBeenCalledTimes(1);
  });
});
