'use client';

import { forwardRef, useEffect, useRef, useState } from 'react';

/**
 * TASK-212 (DEC-172 [B4], Bug 1): the A4 sheet is a fixed 210 × 297 mm page. The iframe is a fixed
 * 794 × 1123 CSS px (A4 at 96 dpi); when the available width is narrower, the whole sheet is scaled
 * proportionally from the top centre. The width and the aspect ratio never follow the viewport, and
 * the document CSS is isolated by the iframe. Print still calls `contentWindow.print()`.
 */
export const A4_WIDTH_PX = 794;
export const A4_HEIGHT_PX = 1123;

/** 1 at the A4 width or wider; the same ratio below it. */
export const a4ScaleFor = (availableWidth: number): number =>
  availableWidth > 0 ? Math.min(1, availableWidth / A4_WIDTH_PX) : 1;

export const SpkDocument = forwardRef<HTMLIFrameElement, { html: string }>(function SpkDocument(
  { html },
  ref,
) {
  const stage = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    const apply = (width: number): void => setScale(a4ScaleFor(width));
    apply(element.getBoundingClientRect().width || element.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (width !== undefined) apply(width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="spk-doc-stage" ref={stage} data-testid="spk-doc-stage">
      <div
        className="spk-doc-paper"
        style={{ width: A4_WIDTH_PX * scale, height: A4_HEIGHT_PX * scale }}
      >
        <iframe
          ref={ref}
          className="spk-doc-frame"
          title="SPK document"
          srcDoc={html}
          style={{
            width: A4_WIDTH_PX,
            height: A4_HEIGHT_PX,
            transform: `scale(${scale})`,
          }}
        />
      </div>
    </div>
  );
});
