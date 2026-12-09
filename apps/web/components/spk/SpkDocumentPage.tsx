'use client';

import type { SpkDocumentPdfResponse, SpkDocumentResponse } from '@bmi/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { spkDocumentsApi, type SpkDocumentsApi } from '../../lib/spk-documents-api';
import { Button } from '../kit/Button';
import { StatusPill } from '../kit/StatusPill';
import { PageHead } from '../shell/AppShell';
import { SpkDocument } from './SpkDocument';

/** The one PDF failure sentence of DEC-172 [S13]. */
export const PDF_FAILED = 'The PDF could not be prepared. Try again.';

/** M9: a job that never becomes ready stops polling after two minutes and shows the one sentence. */
export const PDF_POLL_LIMIT = 120;

const newKey = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

const shortChecksum = (checksum: string | null): string =>
  checksum === null ? '— (not final)' : checksum.slice(0, 8).toUpperCase();

/**
 * SPKDocument (TASK-212, REQ-SPKD-001, DEC-171, DEC-172 [B4], [S10], [S13]): the page head, the
 * Print and Download PDF buttons and the server HTML in the iframe. The PDF request sends the
 * version and checksum on screen (NFR-03), polls until the signed link is ready (NFR-13), and a
 * failure keeps the page with its one sentence.
 */
export function SpkDocumentPage({ id, api: given }: { id: number; api?: SpkDocumentsApi }) {
  const api = useMemo(() => given ?? spkDocumentsApi(), [given]);
  const [doc, setDoc] = useState<SpkDocumentResponse['document'] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const key = useRef(newKey());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const polls = useRef(0);

  useEffect(() => {
    let current = true;
    void api.get(id).then((outcome) => {
      if (!current) return;
      if (outcome.ok) setDoc(outcome.data.document);
      else setError(outcome.message);
    });
    return () => {
      current = false;
    };
  }, [api, id]);

  useEffect(() => () => clearTimeout(timer.current), []);

  const print = (): void => {
    const view = frame.current?.contentWindow;
    if (!view) return;
    view.focus();
    view.print();
  };

  const follow = async (state: SpkDocumentPdfResponse): Promise<void> => {
    if (state.status === 'ready') {
      setPreparing(false);
      setPdfUrl(state.url);
      return;
    }
    if (state.status === 'failed') {
      setPreparing(false);
      setFailure(state.error || PDF_FAILED);
      return;
    }
    polls.current += 1;
    if (polls.current > PDF_POLL_LIMIT) {
      setPreparing(false);
      setFailure(PDF_FAILED);
      return;
    }
    timer.current = setTimeout(() => {
      void api.pdfStatus(id, state.jobId).then((outcome) => {
        if (!outcome.ok) {
          setPreparing(false);
          setFailure(outcome.message);
          return;
        }
        void follow(outcome.data);
      });
    }, 1_000);
  };

  const download = async (): Promise<void> => {
    if (!doc || preparing) return;
    setPreparing(true);
    setFailure(null);
    setPdfUrl(null);
    polls.current = 0;
    const outcome = await api.requestPdf(
      id,
      { version: doc.version, checksum: doc.checksum },
      key.current,
    );
    if (!outcome.ok) {
      setPreparing(false);
      setFailure(outcome.message);
      return;
    }
    await follow(outcome.data);
  };

  if (!doc) {
    return (
      <>
        <PageHead crumb="Surat Perintah Kerja" title="SPK document" />
        {error ? (
          <p className="refusal" role="alert">
            {error}
          </p>
        ) : (
          <p className="muted">Preparing the document…</p>
        )}
      </>
    );
  }

  return (
    <>
      <PageHead
        crumb={`Surat Perintah Kerja / ${doc.spkNumber}`}
        title="SPK document"
        status={
          <>
            <StatusPill tone={doc.notFinal ? 'warning' : 'success'}>
              {doc.notFinal ? 'Not final' : 'Completed'}
            </StatusPill>
            <StatusPill tone="neutral">Template v{doc.templateVersion}</StatusPill>
          </>
        }
        actions={
          <>
            <Button variant="secondary" onClick={print}>
              Print
            </Button>
            {pdfUrl && (
              <a className="btn btn-primary" href={pdfUrl} target="_blank" rel="noreferrer">
                Open PDF
              </a>
            )}
            <Button variant="primary" onClick={() => void download()} disabled={preparing}>
              Download PDF
            </Button>
          </>
        }
      />
      <p className="muted subline" data-testid="spk-document-meta">
        {doc.spkNumber} · {doc.title} · {doc.notFinal ? 'Not final' : 'Completed'} · Checksum{' '}
        {shortChecksum(doc.checksum)}
      </p>
      {preparing && (
        <p role="status" className="muted">
          Preparing the PDF…
        </p>
      )}
      {failure && (
        <p className="refusal" role="alert">
          {failure}
        </p>
      )}
      <SpkDocument ref={frame} html={doc.html} />
    </>
  );
}
