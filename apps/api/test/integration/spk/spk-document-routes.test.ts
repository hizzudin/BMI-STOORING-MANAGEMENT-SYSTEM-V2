import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { StorageLinkError } from '../../../src/ports/storage.js';
import type { PdfJobInfo, PdfJobs, SpkPdfJobPayload } from '../../../src/ports/pdf-jobs.js';
import type { PdfPort } from '../../../src/ports/pdf.js';
import { FsStorageAdapter } from '../../../src/infra/storage/fs-storage.js';
import { PDF_JOBS, PDF_PORT, STORAGE } from '../../../src/app.tokens.js';
import { PDF_FAILED } from '../../../src/core/spk/spk-document-pdf-service.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FakeClock } from '../harness/fake-clock.js';
import {
  insertModuleRow,
  insertSpkWithSteps,
  insertVehicle,
  startEngineApp,
  testModule,
  type EngineApp,
} from '../harness/modules.js';
import {
  documentFixture,
  finalKey,
  insertStoredDocument,
  liveKey,
  spkVersion,
} from './document-harness.js';

/**
 * TASK-212 (specs/design.md 5.36, DEC-172 [B3], [S10], REQ-SPKD-001, NFR-01, NFR-03, NFR-13): the
 * document and PDF routes over a real API, with a fake job queue and a temporary private storage.
 */

const clock = FakeClock.atWib('2026-12-09 11:00');

class FakePdfJobs implements PdfJobs {
  readonly enqueued: { payload: SpkPdfJobPayload; jobId: string }[] = [];
  readonly states = new Map<string, PdfJobInfo>();
  private handler: ((payload: SpkPdfJobPayload) => Promise<void>) | undefined;

  enqueue(payload: SpkPdfJobPayload, jobId: string): Promise<PdfJobInfo> {
    this.enqueued.push({ payload, jobId });
    return Promise.resolve({ jobId, status: 'queued' });
  }

  status(jobId: string): Promise<PdfJobInfo | null> {
    return Promise.resolve(this.states.get(jobId) ?? { jobId, status: 'queued' });
  }

  process(handler: (payload: SpkPdfJobPayload) => Promise<void>): void {
    this.handler = handler;
  }

  deliver(payload: SpkPdfJobPayload): Promise<void> {
    if (!this.handler) throw new Error('No handler');
    return this.handler(payload);
  }
}

const pdf: PdfPort = { render: () => Promise.resolve(Uint8Array.from([1, 2, 3])) };
const jobs = new FakePdfJobs();
const storagePdf = Uint8Array.from(Buffer.from('%PDF-1.7 stored'));
let engine: EngineApp;
let storage: FsStorageAdapter;
let root = '';
let plannerId = 0;
let vehicleId = 0;

const call = (
  who: string,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<Response> =>
  fetch(`${engine.baseUrl}${path}`, {
    method,
    headers: {
      ...engine.auth(who),
      'content-type': 'application/json',
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const getDocument = (who = 'planner', spkId = 0) => call(who, 'GET', `/spks/${spkId}/document`);

let keySequence = 0;
const requestPdf = (
  who: string,
  spkId: number,
  body: unknown,
  key = `pdf-key-${(keySequence += 1)}`,
): Promise<Response> =>
  call(who, 'POST', `/spks/${spkId}/document/pdf`, body, { 'Idempotency-Key': key });

function openLink(url: string): Promise<{ body: Uint8Array }> {
  const token = new URL(url).pathname.split('/').at(-1) ?? '';
  return storage.openDownload(token);
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'spk-document-routes-'));
  storage = new FsStorageAdapter({
    root,
    secret: 'test-secret',
    clock,
    baseUrl: () => 'http://localhost:3001',
  });
  await insertModuleRow(testModule('Doc_Route_Module').contract.row);
  engine = await startEngineApp([testModule('Doc_Route_Module')], clock, {
    overrides: [
      { provide: STORAGE, useValue: storage },
      { provide: PDF_JOBS, useValue: jobs },
      { provide: PDF_PORT, useValue: pdf },
    ],
  });
  plannerId = await engine.account('planner', 'Planner');
  vehicleId = await insertVehicle();
});

afterAll(async () => {
  await engine.app.close();
  await rm(root, { recursive: true, force: true });
});

async function activeSpk(): Promise<number> {
  const { spkId } = await insertSpkWithSteps(vehicleId, plannerId, ['Doc_Route_Module'], 'Active');
  return spkId;
}

async function completedSpk(): Promise<{ spkId: number; version: number; checksum: string }> {
  const { spkId } = await insertSpkWithSteps(
    vehicleId,
    plannerId,
    ['Doc_Route_Module'],
    'Completed',
  );
  const checksum = await insertStoredDocument(spkId, await documentFixture('normal'), clock.now());
  return { spkId, version: await spkVersion(spkId), checksum };
}

describe('TASK-212 the document routes (REQ-SPKD-001, DEC-93, DEC-172 [S10])', () => {
  it('REQ-SPKD-001 GET /spks/:id/document answers the server HTML and the typed download action', async () => {
    const spkId = await activeSpk();
    const response = await getDocument('planner', spkId);
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      document: Record<string, unknown> & { html: string; allowedActions: string[] };
    };
    expect(body.document).toMatchObject({
      title: 'Registry check',
      version: 1,
      notFinal: true,
      checksum: null,
      templateVersion: 2,
      allowedActions: ['download'],
    });
    expect(body.document.html).toContain('NOT FINAL');
    expect(body.document.html).toContain('SURAT PERINTAH KERJA');
  });

  it('REQ-SPKD-001 a Completed SPK reads its frozen snapshot and prints its checksum', async () => {
    const { spkId, version, checksum } = await completedSpk();
    const response = await getDocument('planner', spkId);
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      document: { notFinal: boolean; checksum: string; version: number; html: string };
    };
    expect(body.document.notFinal).toBe(false);
    expect(body.document.checksum).toBe(checksum);
    expect(body.document.version).toBe(version);
    expect(body.document.html).toContain(checksum.slice(0, 8).toUpperCase());
    expect(body.document.html).not.toContain('NOT FINAL — FINAL ONLY AFTER');
  });

  it('DEC-174 [B1] a Completed SPK whose stored snapshot is version 2 reads the v2 layout', async () => {
    const { spkId } = await insertSpkWithSteps(
      vehicleId,
      plannerId,
      ['Doc_Route_Module'],
      'Completed',
    );
    const checksum = await insertStoredDocument(
      spkId,
      await documentFixture('v2-normal'),
      clock.now(),
      2,
    );
    const response = await getDocument('planner', spkId);
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      document: { templateVersion: number; checksum: string; html: string };
    };
    expect(body.document.templateVersion).toBe(2);
    expect(body.document.checksum).toBe(checksum);
    expect(body.document.html).toContain('STEP ASSIGNMENT');
    expect(body.document.html).toContain('Template v2');
    expect(body.document.html).not.toContain('EXECUTION TIME');
  });

  it('REQ-SPKD-001 the routes refuse without spk.view and answer 404 for an unknown SPK', async () => {
    await engine.account('access', 'Access_Manager');
    const refused = await getDocument('access', await activeSpk());
    expect(refused.status).toBe(403);
    expect(((await refused.json()) as { message: string }).message).toBe(
      'You do not have permission to do this.',
    );
    const missing = await getDocument('planner', 999_999_999);
    expect(missing.status).toBe(404);
    expect(((await missing.json()) as { message: string }).message).toBe(
      'This SPK does not exist.',
    );
  });
});

describe('TASK-212 the PDF routes (NFR-01, NFR-03, NFR-13, DEC-172 [B3], [S10])', () => {
  it('NFR-01 the PDF POST needs an Idempotency-Key and its deterministic job id is the replay', async () => {
    const spkId = await activeSpk();
    const missing = await call('planner', 'POST', `/spks/${spkId}/document/pdf`, {
      version: 1,
      checksum: null,
    });
    expect(missing.status).toBe(400);

    const before = jobs.enqueued.length;
    const first = await requestPdf('planner', spkId, { version: 1, checksum: null }, 'same-key');
    // M2: the queued answer is 202; a ready stored object is 200.
    expect(first.status).toBe(202);
    const one = (await first.json()) as { status: string; jobId: string };
    expect(one.status).toBe('queued');
    expect(one.jobId).toBe(`spk-document-${spkId}-v1-t2`);

    // NFR-01: the same key and body replay the first answer without a second enqueue.
    const second = await requestPdf('planner', spkId, { version: 1, checksum: null }, 'same-key');
    expect(second.status).toBe(202);
    const two = (await second.json()) as { status: string; jobId: string };
    expect(two.jobId).toBe(one.jobId);
    expect(jobs.enqueued.slice(before).map((item) => item.jobId)).toEqual([one.jobId]);
  });

  it('DEC-108 M2 the same Idempotency-Key with a different body is 409', async () => {
    const spkId = await activeSpk();
    const first = await requestPdf(
      'planner',
      spkId,
      { version: 1, checksum: null },
      'pdf-different-body',
    );
    expect(first.status).toBe(202);
    const second = await requestPdf(
      'planner',
      spkId,
      { version: 1, checksum: 'A'.repeat(64) },
      'pdf-different-body',
    );
    expect(second.status).toBe(409);
    expect(((await second.json()) as { message: string }).message).toBe(
      'This key was already used for a different request.',
    );
  });

  it('REQ-SPKD-001 the PDF POST and status refuse an actor without spk.view', async () => {
    await engine.account('pdf-access', 'Access_Manager');
    const spkId = await activeSpk();
    const refused = await requestPdf('pdf-access', spkId, { version: 1, checksum: null });
    expect(refused.status).toBe(403);
    const posted = await requestPdf('planner', spkId, { version: 1, checksum: null });
    const { jobId } = (await posted.json()) as { jobId: string };
    const status = await call('pdf-access', 'GET', `/spks/${spkId}/document/pdf/${jobId}`);
    expect(status.status).toBe(403);
  });

  it('DEC-172 a Completed PDF request with another checksum is 409', async () => {
    const { spkId, version } = await completedSpk();
    const response = await requestPdf('planner', spkId, { version, checksum: 'A'.repeat(64) });
    expect(response.status).toBe(409);
  });

  it('NFR-03 a stale SPK version is 409', async () => {
    const spkId = await activeSpk();
    const response = await requestPdf('planner', spkId, { version: 2, checksum: null });
    expect(response.status).toBe(409);
  });

  it('DEC-172 [B3] a Completed SPK with a stored PDF answers 200 ready with a 15-minute signed link', async () => {
    const { spkId, version, checksum } = await completedSpk();
    await storage.write(finalKey(spkId), storagePdf, 'application/pdf');

    const response = await requestPdf('planner', spkId, { version, checksum });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { status: string; url: string };
    expect(body.status).toBe('ready');
    expect(body.url).toContain('http://localhost:3001/storage/fs/');
    await expect(openLink(body.url)).resolves.toMatchObject({ body: storagePdf });

    // NFR-13: the link expires after 15 minutes.
    clock.setWib('2026-12-09 11:16');
    await expect(openLink(body.url)).rejects.toBeInstanceOf(StorageLinkError);
    clock.setWib('2026-12-09 11:00');
  });

  it('DEC-172 [S10] the status route reports the queue state and a fresh link when the object exists', async () => {
    const spkId = await activeSpk();
    const posted = await requestPdf('planner', spkId, { version: 1, checksum: null }, 'status-key');
    const { jobId } = (await posted.json()) as { jobId: string };

    const queued = await call('planner', 'GET', `/spks/${spkId}/document/pdf/${jobId}`);
    expect(queued.status).toBe(200);
    expect(await queued.json()).toEqual({ status: 'queued', jobId });

    await storage.write(liveKey(spkId, 1, 2), storagePdf, 'application/pdf');
    const ready = await call('planner', 'GET', `/spks/${spkId}/document/pdf/${jobId}`);
    const readyBody = (await ready.json()) as { status: string; url: string };
    expect(readyBody.status).toBe('ready');
    await expect(openLink(readyBody.url)).resolves.toMatchObject({ body: storagePdf });

    const foreign = await call(
      'planner',
      'GET',
      `/spks/${spkId}/document/pdf/spk-document-999-v1-t2`,
    );
    expect(foreign.status).toBe(404);
  });

  it('DEC-172 [S10] a failed job reports the one PDF sentence', async () => {
    const spkId = await activeSpk();
    const posted = await requestPdf('planner', spkId, { version: 1, checksum: null }, 'failed-key');
    const { jobId } = (await posted.json()) as { jobId: string };
    jobs.states.set(jobId, { jobId, status: 'failed', error: 'Chromium is missing' });

    const response = await call('planner', 'GET', `/spks/${spkId}/document/pdf/${jobId}`);
    expect(await response.json()).toEqual({ status: 'failed', jobId, error: PDF_FAILED });
    jobs.states.delete(jobId);
  });
});
