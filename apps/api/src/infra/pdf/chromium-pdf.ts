import { chromium } from 'playwright-core';
import type { PdfPort } from '../../ports/pdf.js';

/**
 * TASK-212 (DEC-172 [B3], [B8]): the headless Chromium renderer over the shared HTML. It sets the
 * background and the CSS page size, and passes no margin: the `@page` 8 mm margin is the only margin.
 * Playwright 1.64's headless mode uses the same Chromium revision the E2E run installs.
 */
export class ChromiumPdf implements PdfPort {
  async render(html: string): Promise<Uint8Array> {
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      await page.setContent(html, { waitUntil: 'load' });
      return new Uint8Array(
        await page.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true }),
      );
    } finally {
      await browser.close();
    }
  }
}
