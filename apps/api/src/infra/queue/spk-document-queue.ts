import { Logger, type OnApplicationShutdown } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import { pdfJobStatusOf } from '../../core/spk/spk-document-pdf.js';
import type { PdfJobInfo, PdfJobs, SpkPdfJobPayload } from '../../ports/pdf-jobs.js';

export const SPK_DOCUMENT_QUEUE = 'spk-document';
const ATTEMPTS = 3;
const FIRST_RETRY_MS = 2_000;
const ENQUEUE_TIMEOUT_MS = 3_000;

/** BullMQ workers block on Redis, which needs unlimited retries per request. */
const workerConnection = (url: string) => ({ url, maxRetriesPerRequest: null });

async function withTimeout<T>(work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`Redis did not answer within ${ENQUEUE_TIMEOUT_MS} ms`)),
      ENQUEUE_TIMEOUT_MS,
    );
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

const infoOf = (jobId: string, state: string, failedReason?: string): PdfJobInfo => ({
  jobId,
  status: pdfJobStatusOf(state),
  ...(state === 'failed' && failedReason ? { error: failedReason } : {}),
});

/**
 * TASK-212 (DEC-172 [B3]): the BullMQ `spk-document` queue. The job id is the deterministic identity,
 * so a retried request adopts the waiting/active job; a failed job is retried by the same id. The API
 * reads the stored object first and the queue state second, so a completed-and-removed job is `ready`
 * by its object.
 */
export class SpkDocumentQueue implements PdfJobs, OnApplicationShutdown {
  private queue: Queue | undefined;
  private worker: Worker | undefined;
  private readonly logger = new Logger(SpkDocumentQueue.name);

  constructor(private readonly redisUrl: string) {}

  async enqueue(payload: SpkPdfJobPayload, jobId: string): Promise<PdfJobInfo> {
    const queue = this.connect();
    const existing = await withTimeout(queue.getJob(jobId));
    if (existing) {
      const state = await existing.getState();
      if (state === 'failed') {
        // DEC-172 [B3]: the same id is retried, so a second stored object never appears.
        await existing.retry();
        this.logger.warn(`Retrying the SPK ${payload.spkId} PDF job ${jobId}`);
        return infoOf(jobId, 'waiting');
      }
      return infoOf(jobId, state, existing.failedReason);
    }
    await withTimeout(
      queue.add(SPK_DOCUMENT_QUEUE, payload, {
        jobId,
        attempts: ATTEMPTS,
        backoff: { type: 'exponential', delay: FIRST_RETRY_MS },
        removeOnComplete: true,
        removeOnFail: false,
      }),
    );
    return { jobId, status: 'queued' };
  }

  async status(jobId: string): Promise<PdfJobInfo | null> {
    const job = await this.connect().getJob(jobId);
    if (!job) return null;
    return infoOf(jobId, await job.getState(), job.failedReason);
  }

  /** Worker only: runs the renderer for every job. */
  process(handler: (payload: SpkPdfJobPayload) => Promise<void>): void {
    this.worker = new Worker<SpkPdfJobPayload>(
      SPK_DOCUMENT_QUEUE,
      (job) => handler(job.data),
      { connection: workerConnection(this.redisUrl) },
    );
  }

  /** The jobs waiting or running: for tests and operational checks. */
  pendingCount(): Promise<number> {
    return this.connect().getJobCountByTypes('waiting', 'delayed', 'active');
  }

  async onApplicationShutdown(): Promise<void> {
    await this.worker?.close();
    await this.queue?.close();
  }

  /** Removes the queue and its jobs: for tests. */
  async destroy(): Promise<void> {
    await this.worker?.close();
    this.worker = undefined;
    await this.connect().obliterate({ force: true });
    await this.queue?.close();
    this.queue = undefined;
  }

  private connect(): Queue {
    this.queue ??= new Queue(SPK_DOCUMENT_QUEUE, { connection: { url: this.redisUrl } });
    return this.queue;
  }
}

/**
 * TASK-212 (DEC-172 [B3]): the local trial without Redis (`PDF_RENDER_INLINE=1`) runs the same
 * renderer in-process, so QA can download the PDF from the API itself. Production and CI use the
 * queue. The caller finds the object in storage after `enqueue`, exactly as with a completed job.
 */
export class InlinePdfJobs implements PdfJobs {
  private handler: ((payload: SpkPdfJobPayload) => Promise<void>) | undefined;

  process(handler: (payload: SpkPdfJobPayload) => Promise<void>): void {
    this.handler = handler;
  }

  async enqueue(payload: SpkPdfJobPayload, jobId: string): Promise<PdfJobInfo> {
    if (!this.handler) throw new Error('The inline PDF renderer is not wired.');
    try {
      await this.handler(payload);
      return { jobId, status: 'ready' };
    } catch (error) {
      return { jobId, status: 'failed', error: (error as Error).message };
    }
  }

  status(): Promise<PdfJobInfo | null> {
    return Promise.resolve(null);
  }
}
