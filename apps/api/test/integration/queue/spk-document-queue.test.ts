import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SpkDocumentQueue } from '../../../src/infra/queue/spk-document-queue.js';
import type { SpkPdfJobPayload } from '../../../src/ports/pdf-jobs.js';

/**
 * TASK-212 (DEC-172 [B3], [S10]): the `spk-document` BullMQ queue. The Redis-backed run is the CI
 * proof; the API tests use the port with a fake. A local run without Redis is a known local-only
 * failure (the queue cannot connect).
 */

const REDIS_URL = process.env.REDIS_URL ?? 'redis://localhost:6379';
const payload: SpkPdfJobPayload = {
  spkId: 7,
  spkVersion: 3,
  checksum: null,
  templateVersion: 1,
};

describe('DEC-172 [B3] the SPK document PDF queue', () => {
  let queue: SpkDocumentQueue;

  beforeEach(() => {
    queue = new SpkDocumentQueue(REDIS_URL);
  });

  afterEach(async () => {
    await queue.destroy();
  });

  it('DEC-172 [B3] delivers the payload and reports a queued job before a worker runs', async () => {
    const jobId = `spk-document-${Date.now()}-v3-t1`;
    const info = await queue.enqueue(payload, jobId);
    expect(info).toEqual({ jobId, status: 'queued' });
    expect(await queue.status(jobId)).toEqual({ jobId, status: 'queued' });

    const received = new Promise<SpkPdfJobPayload>((resolve) => {
      queue.process((data) => {
        resolve(data);
        return Promise.resolve();
      });
    });
    await expect(received).resolves.toEqual(payload);
  });

  it('NFR-01 the same deterministic job id adds one job, so a retried request is a replay', async () => {
    const jobId = `spk-document-${Date.now()}-v3-t1`;
    await queue.enqueue(payload, jobId);
    await queue.enqueue(payload, jobId);
    expect(await queue.pendingCount()).toBe(1);
  });

  it('DEC-172 [S10] the job goes active (rendering) while the processor waits', async () => {
    const jobId = `spk-document-${Date.now()}-v3-t1`;
    await queue.enqueue(payload, jobId);
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const started = new Promise<void>((resolve) => {
      queue.process(async () => {
        resolve();
        await gate;
      });
    });
    await started;
    await expect(queue.status(jobId)).resolves.toMatchObject({ status: 'rendering' });
    release();
    await new Promise((resolve) => setTimeout(resolve, 200));
  });
});
