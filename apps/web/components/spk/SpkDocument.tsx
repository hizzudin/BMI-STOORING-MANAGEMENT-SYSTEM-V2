'use client';

import { forwardRef } from 'react';

/**
 * TASK-212 (DEC-172 [B4]): the server-generated standalone page inside an iframe `srcdoc`. The
 * iframe isolates the document CSS and keeps escaped user values out of the app DOM; Print calls
 * its `contentWindow.print()` and the shell never prints.
 */
export const SpkDocument = forwardRef<HTMLIFrameElement, { html: string }>(function SpkDocument(
  { html },
  ref,
) {
  return (
    <div className="spk-doc-paper">
      <iframe ref={ref} className="spk-doc-frame" title="SPK document" srcDoc={html} />
    </div>
  );
});
