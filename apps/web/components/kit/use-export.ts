'use client';

import { useEffect, useRef, useState } from 'react';
import type { Outcome } from '../../lib/auth-api';
import type { DownloadFile } from '../../lib/export-file';

function save({ blob, fileName }: DownloadFile): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * What every export does (specs/design.md 5.41): one request at a time, a refusal that stays (C-34),
 * and the download. Closed while the file is made, it saves nothing (C-14).
 */
export function useExport(onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const running = useRef(false);
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  const run = async (load: () => Promise<Outcome<DownloadFile>>): Promise<void> => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setRefusal(null);
    const outcome = await load();
    running.current = false;
    if (!open.current) return;
    setBusy(false);
    if (!outcome.ok) {
      setRefusal(outcome.message);
      return;
    }
    save(outcome.data);
    onDone();
  };
  return { busy, refusal, run };
}
