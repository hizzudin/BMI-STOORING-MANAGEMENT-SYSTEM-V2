import type { PdfJobStatus, SpkPdfJobPayload } from '../../ports/pdf-jobs.js';

/**
 * TASK-212 (DEC-172 [B3]): the deterministic identity of one PDF job and one stored object. It is
 * pure so the route, the worker and the status route derive exactly the same key.
 */

const SAFE_PART = /^[A-Za-z0-9_-]+$/;

type Identity = Pick<SpkPdfJobPayload, 'spkId' | 'spkVersion' | 'templateVersion'>;

const JOB_ID = /^spk-document-(\d+)-v(\d+)-t(\d+)$/;

/** One job per SPK version and template version; a retried POST adds no second job. */
export function pdfJobId(payload: Identity): string {
  return `spk-document-${payload.spkId}-v${payload.spkVersion}-t${payload.templateVersion}`;
}

/** Reads the identity back from a job id; a job id of another shape is not ours. */
export function parsePdfJobId(
  jobId: string,
): { spkId: number; spkVersion: number; templateVersion: number } | null {
  const match = JOB_ID.exec(jobId);
  if (!match?.[1] || !match[2] || !match[3]) return null;
  return {
    spkId: Number(match[1]),
    spkVersion: Number(match[2]),
    templateVersion: Number(match[3]),
  };
}

/**
 * The object key. A final document has one artifact per template version (the frozen snapshot can
 * never change); a Not-final document gets a new key per SPK version, so a saved change never
 * overwrites the older object (NFR-13, BR-10).
 */
export function pdfStorageKey(payload: Identity, env: string, final: boolean): string {
  if (!SAFE_PART.test(env)) throw new Error(`Invalid storage key part: ${env}`);
  const name = final
    ? `spk-${payload.spkId}-final-t${payload.templateVersion}`
    : `spk-${payload.spkId}-v${payload.spkVersion}-t${payload.templateVersion}`;
  return `${env}/spk-documents/${name}.pdf`;
}

/** DEC-172 [S10]: the BullMQ state of a job, in the PDF union's words. */
export function pdfJobStatusOf(state: string): PdfJobStatus {
  if (state === 'active') return 'rendering';
  if (state === 'completed') return 'ready';
  if (state === 'failed') return 'failed';
  return 'queued';
}
