import { chromium } from 'playwright-core';
import type { PdfPort } from '../../ports/pdf.js';

/**
 * TASK-212 (DEC-172 [B3], [B8]): the headless Chromium renderer over the shared HTML. It sets the
 * background and the CSS page size, and passes no margin: the `@page` 8 mm margin is the only margin.
 * Playwright 1.64's headless mode uses the same Chromium revision the E2E run installs.
 *
 * The content-load timeout is raised from Playwright's 30 s default: the maximal fixture is a large
 * document and a slow local disk can take longer than that to parse it (the render itself is safe to
 * retry; the queue's retry covers a real failure).
 *
 * TASK-216 (DEC-174 [S5], I3): a version 2 document prints its page numbers through the Chromium
 * footer template, so the PDF footer shows Page x of y on every page. The shared `@bottom-center`
 * margin box is removed from that render to avoid printing the same numbers twice; a version 1
 * document keeps the exact earlier output (its golden stays byte-identical).
 */

/** TASK-216 (DEC-174 [S5], I3): the PDF footer of a version 2 document. */
export const PDF_FOOTER_TEMPLATE =
  '<div style="width:100%;font:6pt Arial,Helvetica,sans-serif;color:#111;' +
  'padding:0 9mm;text-align:center">Page <span class="pageNumber"></span> of ' +
  '<span class="totalPages"></span></div>';

const V2_DOCUMENT = /data-template-version="2"/;
/** The shared page-number margin box, removed only from the version 2 PDF (the footer template prints). */
const PAGE_MARGIN_BOX = /@page\s*\{\s*@bottom-center\s*\{[^{}]*\}\s*\}/;

export class ChromiumPdf implements PdfPort {
  async render(html: string): Promise<Uint8Array> {
    const browser = await chromium.launch({ headless: true });
    try {
      const version2 = V2_DOCUMENT.test(html);
      const page = await browser.newPage();
      await page.setContent(version2 ? html.replace(PAGE_MARGIN_BOX, '') : html, {
        waitUntil: 'load',
        timeout: 120_000,
      });
      const pdf = await page.pdf({
        format: 'A4',
        printBackground: true,
        preferCSSPageSize: true,
        ...(version2
          ? {
              displayHeaderFooter: true,
              headerTemplate: '<div></div>',
              footerTemplate: PDF_FOOTER_TEMPLATE,
            }
          : {}),
      });
      return new Uint8Array(pdf);
    } finally {
      await browser.close();
    }
  }
}
