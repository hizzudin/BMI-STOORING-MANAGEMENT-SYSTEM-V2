/**
 * TASK-212 (DEC-171, DEC-172 [B3], design §2): the renderer over one HTML string. The Playwright
 * Chromium adapter implements it; the golden test and the worker's processor call the same port.
 */
export interface PdfPort {
  /** Renders one standalone A4 HTML document to PDF bytes; no header/footer margin outside the CSS. */
  render(html: string): Promise<Uint8Array>;
}
