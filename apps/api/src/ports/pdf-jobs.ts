/**
 * TASK-212 (DEC-172 [B3]): the PDF job contract over the BullMQ `spk-document` queue. The job id is
 * deterministic per SPK/version/template, so a retried request adds no second job.
 */
export interface SpkPdfJobPayload {
  spkId: number;
  /** NFR-03: the SPK row version the PDF was requested at; a changed version is stale. */
  spkVersion: number;
  /** The frozen document checksum; null before Completed. */
  checksum: string | null;
  templateVersion: number;
}

export type PdfJobStatus = 'queued' | 'rendering' | 'ready' | 'failed';

export interface PdfJobInfo {
  jobId: string;
  status: PdfJobStatus;
  /** The failure reason of a failed job (the user sees the one PDF sentence instead). */
  error?: string;
}

export interface PdfJobs {
  /**
   * Adds the job under its deterministic id. An existing queued/active job is adopted, a failed one
   * is retried, and a completed one answers `ready` (the object is then checked by the caller).
   */
  enqueue(payload: SpkPdfJobPayload, jobId: string): Promise<PdfJobInfo>;
  /** The queue state of a job, or null when the queue no longer knows it. */
  status(jobId: string): Promise<PdfJobInfo | null>;
  /** The worker (or the local inline mode) runs this for every job. */
  process(handler: (payload: SpkPdfJobPayload) => Promise<void>): void;
}
