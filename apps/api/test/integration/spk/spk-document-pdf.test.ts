import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  formatRupiah,
  renderSpkDocument,
  type SpkDocumentV2,
  type SpkDocumentV3,
} from '@bmi/shared';
import { PDF_JOBS, PDF_PORT, STORAGE } from '../../../src/app.tokens.js';
import { SpkDocumentPdfService } from '../../../src/core/spk/spk-document-pdf-service.js';
import { ChromiumPdf } from '../../../src/infra/pdf/chromium-pdf.js';
import { FsStorageAdapter } from '../../../src/infra/storage/fs-storage.js';
import type { PdfJobs, SpkPdfJobPayload } from '../../../src/ports/pdf-jobs.js';
import type { PdfPort } from '../../../src/ports/pdf.js';
import { testPool } from '../harness/database.js';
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
 * TASK-212 (specs/design.md 5.36, DEC-172 [B3] [B8] [B9], REQ-SPKD-001): the golden PDF in-process,
 * the maximal fixture's page count and every value, and the worker's write/adopt/skip and recovery.
 */

const clock = FakeClock.atWib('2026-12-09 11:00');
const require = createRequire(import.meta.url);
const standardFontDataUrl = `${join(
  dirname(require.resolve('pdfjs-dist/package.json')),
  'standard_fonts',
)}/`;
const fixtureDir = join(import.meta.dirname, '../../fixtures/spk-document');
const goldenPath = join(fixtureDir, 'golden.json');
const samplePath = join(fixtureDir, 'normal.pdf');
const update = process.env.GOLDEN_UPDATE === '1';

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const normalize = (text: string): string => text.replace(/\s+/g, ' ').trim();

async function pagesOf(bytes: Uint8Array): Promise<{ pages: number; text: string[] }> {
  const document = await getDocument({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    standardFontDataUrl,
    verbosity: 0,
  }).promise;
  try {
    const text: string[] = [];
    for (let number = 1; number <= document.numPages; number += 1) {
      const page = await document.getPage(number);
      const content = await page.getTextContent();
      text.push(normalize(content.items.map((item) => ('str' in item ? item.str : '')).join(' ')));
    }
    return { pages: document.numPages, text };
  } finally {
    await document.destroy();
  }
}

async function pageSizeOf(bytes: Uint8Array): Promise<{ width: number; height: number }> {
  const document = await getDocument({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    standardFontDataUrl,
    verbosity: 0,
  }).promise;
  try {
    const page = await document.getPage(1);
    const viewport = page.getViewport({ scale: 1 });
    return { width: viewport.width, height: viewport.height };
  } finally {
    await document.destroy();
  }
}

class CountingPdf implements PdfPort {
  calls = 0;
  private readonly inner = new ChromiumPdf();

  async render(html: string): Promise<Uint8Array> {
    this.calls += 1;
    return this.inner.render(html);
  }
}

class NoJobs implements PdfJobs {
  enqueue(): Promise<never> {
    throw new Error('The worker tests render in-process.');
  }

  status(): Promise<null> {
    return Promise.resolve(null);
  }

  process(): void {
    // The service below is driven directly.
  }
}

const pdf = new CountingPdf();
const storagePdf = Uint8Array.from(Buffer.from('%PDF-1.7 pre-written'));
let engine: EngineApp;
let storage: FsStorageAdapter;
let service: SpkDocumentPdfService;
let root = '';
let plannerId = 0;
let vehicleId = 0;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'spk-document-pdf-'));
  storage = new FsStorageAdapter({
    root,
    secret: 'test-secret',
    clock,
    baseUrl: () => 'http://localhost:3001',
  });
  await insertModuleRow(testModule('Doc_Pdf_Module').contract.row);
  engine = await startEngineApp([testModule('Doc_Pdf_Module')], clock, {
    overrides: [
      { provide: STORAGE, useValue: storage },
      { provide: PDF_JOBS, useValue: new NoJobs() },
      { provide: PDF_PORT, useValue: pdf },
    ],
  });
  plannerId = await engine.account('planner', 'Planner');
  vehicleId = await insertVehicle();
  service = engine.app.get(SpkDocumentPdfService);
});

afterAll(async () => {
  await engine.app.close();
  await rm(root, { recursive: true, force: true });
});

async function completedSpk(): Promise<{
  spkId: number;
  version: number;
  checksum: string;
}> {
  const { spkId } = await insertSpkWithSteps(vehicleId, plannerId, ['Doc_Pdf_Module'], 'Completed');
  const checksum = await insertStoredDocument(spkId, await documentFixture('normal'), clock.now());
  return { spkId, version: await spkVersion(spkId), checksum };
}

const payloadOf = (spk: {
  spkId: number;
  version: number;
  checksum: string | null;
}): SpkPdfJobPayload => ({
  spkId: spk.spkId,
  spkVersion: spk.version,
  checksum: spk.checksum,
  templateVersion: 1,
});

async function storedPdf(
  spkId: number,
): Promise<{ key: string; sha: string; writtenAt: Date | null }> {
  const { rows } = await testPool().query<{
    pdf_key: string | null;
    pdf_sha256: string | null;
    pdf_written_at: Date | null;
  }>('SELECT pdf_key, pdf_sha256, pdf_written_at FROM spk_documents WHERE spk_id = $1', [spkId]);
  const row = rows[0];
  return {
    key: row?.pdf_key ?? '',
    sha: row?.pdf_sha256?.trim() ?? '',
    writtenAt: row?.pdf_written_at ?? null,
  };
}

describe('TASK-212 the golden PDF (REQ-SPKD-001, DEC-172 [B8], [B9])', () => {
  it('REQ-SPKD-001 the normal fixture is one A4 page and matches the approved golden text', async () => {
    const model = await documentFixture('normal');
    const bytes = await new ChromiumPdf().render(renderSpkDocument(model));
    expect(bytes.byteLength).toBeGreaterThan(1_000);
    expect(new TextDecoder().decode(bytes.subarray(0, 5))).toBe('%PDF-');

    const { pages, text } = await pagesOf(bytes);
    const joined = text.join('\n');
    expect(pages).toBe(1);
    // DEC-172 [B8]: the CSS page size (A4) is the page size and the 8 mm margin is the only margin.
    const size = await pageSizeOf(bytes);
    expect(size.width).toBeCloseTo(595.28, 0);
    expect(size.height).toBeCloseTo(841.89, 0);
    // DEC-172 [B9]: the page numbers print in the margin box.
    expect(joined).toContain('Page 1 of 1');
    expect(joined).toContain('Checksum A1B2C3D4');
    // C1: the black FINAL bar prints in the PDF.
    expect(joined).toContain('FINAL — COMPLETED ON 2026-10-31 10:00:00 WIB');
    expect(joined).not.toContain('Printed');

    const digest = sha256(Buffer.from(joined));
    if (update) {
      await writeFile(
        goldenPath,
        `${JSON.stringify({ pages, sha256: digest, text: joined }, null, 2)}\n`,
      );
      await writeFile(samplePath, bytes);
    }
    const golden = JSON.parse(await readFile(goldenPath, 'utf8')) as {
      pages: number;
      sha256: string;
      text: string;
    };
    expect({ pages, sha256: digest, text: joined }).toEqual(golden);
  }, 180_000);

  it('DEC-172 [B9] the maximal fixture continues on the next page and cuts no value', async () => {
    const model = await documentFixture('maximal');
    const bytes = await new ChromiumPdf().render(renderSpkDocument(model));
    const { pages, text } = await pagesOf(bytes);
    const joined = text.join('\n');

    expect(pages).toBeGreaterThan(1);
    // Every page carries its footer number: Page x of y, no data is cut.
    const numbers = joined.match(/Page \d+ of \d+/g) ?? [];
    expect(numbers).toContain(`Page 1 of ${pages}`);
    expect(numbers).toContain(`Page ${pages} of ${pages}`);

    for (const step of model.steps) expect(joined).toContain(step.name);
    for (const step of model.steps) {
      for (const row of step.rows) {
        expect(joined, `${step.name} / ${row.label}`).toContain(row.value);
      }
    }
    const xCount = (joined.match(/x/g) ?? []).length;
    expect(xCount).toBeGreaterThanOrEqual(500);
    expect(joined).toContain('Checksum ABCDEF12');
    const everyValue: string[] = model.steps.flatMap((step) => [
      step.name,
      ...step.rows.map((row) => row.value),
    ]);
    expect(everyValue.length).toBeGreaterThanOrEqual(30);
  }, 180_000);

  it('DEC-173/DEC-174 the approved v2 normal is one A4 page with the step assignment and no execution table', async () => {
    const model = (await documentFixture('v2-normal')) as SpkDocumentV2;
    const bytes = await new ChromiumPdf().render(renderSpkDocument(model, 2));
    const { pages, text } = await pagesOf(bytes);
    const joined = text.join('\n');
    expect(pages).toBe(1);
    const size = await pageSizeOf(bytes);
    expect(size.width).toBeCloseTo(595.28, 0);
    expect(size.height).toBeCloseTo(841.89, 0);
    expect(joined).toContain('Page 1 of 1');
    expect(joined).toContain('STEP ASSIGNMENT');
    expect(joined).toContain('Waiting to start');
    expect(joined).toContain('Waiting for verification');
    expect(joined).toContain('First action');
    expect(joined).toContain('(entered)');
    expect(joined).toContain('Paused 2026-10-30 09:30:00 WIB: Waiting for the vehicle');
    expect(joined).toContain('3 Transport · Cikarang');
    expect(joined).toContain('APPROVAL');
    expect(joined).toContain('Template v2');
    expect(joined).toContain('Checksum A1B2C3D4');
    expect(joined).not.toContain('EXECUTION TIME');
    expect(joined).not.toContain('Creation approval');
    expect(joined).not.toContain('DEC-');
    const beforeCost = joined.slice(0, joined.indexOf('COST'));
    expect(beforeCost).not.toContain('Rp');
    expect(joined.slice(joined.indexOf('COST'))).toContain('Rp 2.123.000');

    const digest = sha256(Buffer.from(joined));
    if (update) {
      await writeFile(
        join(fixtureDir, 'v2-golden.json'),
        `${JSON.stringify({ pages, sha256: digest, text: joined }, null, 2)}\n`,
      );
      await writeFile(join(fixtureDir, 'v2-normal.pdf'), bytes);
    }
    const golden = JSON.parse(await readFile(join(fixtureDir, 'v2-golden.json'), 'utf8')) as {
      pages: number;
      sha256: string;
      text: string;
    };
    expect({ pages, sha256: digest, text: joined }).toEqual(golden);
  }, 180_000);

  it('DEC-174 [B6] the maximal v2 prints 30 cost-bearing lines across exactly 4 pages', async () => {
    const model = (await documentFixture('v2-maximal')) as SpkDocumentV2;
    const bytes = await new ChromiumPdf().render(renderSpkDocument(model, 2));
    const { pages, text } = await pagesOf(bytes);
    const joined = text.join('\n');
    // DEC-174 [B9]/[I6]: the reviewer measured four A4 pages; the golden fixes that count.
    expect(pages).toBe(4);
    const numbers = joined.match(/Page \d+ of \d+/g) ?? [];
    for (let number = 1; number <= pages; number += 1) {
      expect(numbers).toContain(`Page ${number} of ${pages}`);
    }
    // Every work, result, part, note and time value survives the page break.
    for (const step of model.steps) {
      expect(joined, step.name).toContain(step.name);
      for (const row of step.work) expect(joined, row.value).toContain(row.value);
      for (const row of step.rows) {
        expect(joined, row.label).toContain(row.label);
        expect(joined, row.value).toContain(row.value);
      }
      for (const part of step.parts) expect(joined, part.name).toContain(part.name);
      expect(joined).toContain(formatRupiah(step.costs.total ?? '0'));
    }
    expect(joined).toContain('Rp 1.000.145');
    expect(joined).toContain('Rp 1.000.155');
    expect(joined).toContain('Rp 1.000.165');
    expect(joined).toContain('Rp 3.000.465');
    expect(joined).not.toContain('EXECUTION TIME');

    const digest = sha256(Buffer.from(joined));
    if (update) {
      await writeFile(
        join(fixtureDir, 'v2-maximal-golden.json'),
        `${JSON.stringify({ pages, sha256: digest, text: joined }, null, 2)}\n`,
      );
      await writeFile(join(fixtureDir, 'v2-maximal.pdf'), bytes);
    }
    const golden = JSON.parse(
      await readFile(join(fixtureDir, 'v2-maximal-golden.json'), 'utf8'),
    ) as {
      pages: number;
      sha256: string;
      text: string;
    };
    expect({ pages, sha256: digest, text: joined }).toEqual(golden);
  }, 180_000);

  it('DEC-193/AC-ENG-027 the template v3 normal PDF carries Titles and Workflow decisions', async () => {
    const model = (await documentFixture('v3-normal')) as SpkDocumentV3;
    const bytes = await new ChromiumPdf().render(renderSpkDocument(model, 3));
    const { pages, text } = await pagesOf(bytes);
    const joined = text.join('\n');
    expect(joined).toContain('Page 1 of');
    expect(joined).toContain('Stock check and parts');
    expect(joined).toContain('WORKFLOW DECISIONS');
    expect(joined).toContain('XOR split');
    expect(joined).toContain('Auto');
    expect(joined).toContain('Manual');
    expect(joined).toContain('Hendra W.');
    expect(joined).toContain('Template v3');
    expect(joined).toContain('Checksum 1234ABCD');
    const beforeCost = joined.slice(0, joined.indexOf('COST'));
    expect(beforeCost).not.toContain('Rp');
    expect(joined.slice(joined.indexOf('COST'))).toContain('Rp 2.123.000');
    const digest = sha256(Buffer.from(joined));
    if (update) {
      await writeFile(
        join(fixtureDir, 'v3-golden.json'),
        `${JSON.stringify({ pages, sha256: digest, text: joined }, null, 2)}\n`,
      );
      await writeFile(join(fixtureDir, 'v3-normal.pdf'), bytes);
    }
    const golden = JSON.parse(await readFile(join(fixtureDir, 'v3-golden.json'), 'utf8')) as {
      pages: number;
      sha256: string;
      text: string;
    };
    expect({ pages, sha256: digest, text: joined }).toEqual(golden);
  }, 180_000);

  it('DEC-193 the template v3 maximal PDF keeps all 30 cost rows and frozen Titles', async () => {
    const model = (await documentFixture('v3-maximal')) as SpkDocumentV3;
    const bytes = await new ChromiumPdf().render(renderSpkDocument(model, 3));
    const { pages, text } = await pagesOf(bytes);
    const joined = text.join('\n');
    expect(pages).toBeGreaterThanOrEqual(4);
    for (const step of model.steps) expect(joined, step.title).toContain(step.title);
    expect(joined).toContain('WORKFLOW DECISIONS');
    expect(joined).toContain('Needs_Decision');
    expect(joined).toContain('Default');
    expect(joined).toContain('Rp 1.000.145');
    expect(joined).toContain('Rp 1.000.155');
    expect(joined).toContain('Rp 1.000.165');
    expect(joined).toContain('Rp 3.000.465');
    expect(joined).toContain('Template v3');
    const digest = sha256(Buffer.from(joined));
    if (update) {
      await writeFile(
        join(fixtureDir, 'v3-maximal-golden.json'),
        `${JSON.stringify({ pages, sha256: digest, text: joined }, null, 2)}\n`,
      );
      await writeFile(join(fixtureDir, 'v3-maximal.pdf'), bytes);
    }
    const golden = JSON.parse(
      await readFile(join(fixtureDir, 'v3-maximal-golden.json'), 'utf8'),
    ) as { pages: number; sha256: string; text: string };
    expect({ pages, sha256: digest, text: joined }).toEqual(golden);
  }, 180_000);

  it('DEC-174 [B9] a single step taller than a page continues without cutting a value', async () => {
    const base = (await documentFixture('v2-normal')) as SpkDocumentV2;
    const first = base.steps[0];
    if (!first) throw new Error('the fixture needs a step');
    // A step with 400 pause lines is physically taller than one A4 page.
    const pauses = Array.from({ length: 400 }, (_, index) => ({
      at: '2026-10-30T02:00:00+07:00',
      reason: 'Other' as const,
      note: `Tall pause ${index}`,
    }));
    const model: SpkDocumentV2 = { ...base, steps: [{ ...first, pauses }] };
    const bytes = await new ChromiumPdf().render(renderSpkDocument(model, 2));
    const { pages, text } = await pagesOf(bytes);
    const joined = text.join('\n');
    expect(pages).toBeGreaterThan(1);
    expect(joined).toContain('Tall pause 0');
    expect(joined).toContain('Tall pause 399');
  }, 180_000);
});

describe('TASK-212 the PDF worker (DEC-172 [B3])', () => {
  it('DEC-172 [B3] a Completed SPK writes the frozen snapshot PDF once and stores its sha', async () => {
    const spk = await completedSpk();
    pdf.calls = 0;
    await service.render(payloadOf(spk));

    const key = finalKey(spk.spkId);
    const object = await storage.read(key);
    expect(new TextDecoder().decode(object.subarray(0, 5))).toBe('%PDF-');
    expect(pdf.calls).toBe(1);
    const row = await storedPdf(spk.spkId);
    expect(row).toMatchObject({ key, sha: sha256(object) });
    expect(row.writtenAt).not.toBeNull();
    // I5: the frozen PDF footer prints the stored checksum, not a freshly hashed live model.
    const { text } = await pagesOf(object);
    expect(text.join('\n')).toContain(`Checksum ${spk.checksum.slice(0, 8).toUpperCase()}`);
  }, 180_000);

  it('DEC-172 [B3] a second render adopts the stored object and writes nothing again', async () => {
    const spk = await completedSpk();
    pdf.calls = 0;
    await service.render(payloadOf(spk));
    const before = await storedPdf(spk.spkId);
    expect(pdf.calls).toBe(1);

    await service.render(payloadOf(spk));
    const after = await storedPdf(spk.spkId);
    expect(pdf.calls).toBe(1);
    expect(after).toEqual(before);
  }, 180_000);

  it('DEC-172 [B3] a crash between the write and the DB update adopts the existing object', async () => {
    const spk = await completedSpk();
    await storage.write(finalKey(spk.spkId), storagePdf, 'application/pdf');
    pdf.calls = 0;
    await service.render(payloadOf(spk));

    expect(pdf.calls).toBe(0);
    expect(await storage.read(finalKey(spk.spkId))).toEqual(storagePdf);
    expect(await storedPdf(spk.spkId)).toMatchObject({
      key: finalKey(spk.spkId),
      sha: sha256(storagePdf),
    });
  }, 180_000);

  it('DEC-172 [B3] a deleted completed object is re-rendered from the snapshot to the same key', async () => {
    const spk = await completedSpk();
    pdf.calls = 0;
    await service.render(payloadOf(spk));
    const before = await storedPdf(spk.spkId);

    await storage.remove(finalKey(spk.spkId));
    expect(await storage.head(finalKey(spk.spkId))).toBeNull();

    await service.render(payloadOf(spk));
    expect(pdf.calls).toBe(2);
    expect(await storage.head(finalKey(spk.spkId))).not.toBeNull();
    expect(await storedPdf(spk.spkId)).toEqual(before);
  }, 180_000);

  it('DEC-172 [B3] a Not-final SPK uses its derived versioned key and writes no spk_documents row', async () => {
    const { spkId } = await insertSpkWithSteps(vehicleId, plannerId, ['Doc_Pdf_Module'], 'Active');
    const version = await spkVersion(spkId);
    pdf.calls = 0;
    await service.render({ spkId, spkVersion: version, checksum: null, templateVersion: 3 });

    expect(pdf.calls).toBe(1);
    const key = liveKey(spkId, version, 3);
    const object = await storage.read(key);
    expect(new TextDecoder().decode(object.subarray(0, 5))).toBe('%PDF-');
    const { rows } = await testPool().query('SELECT 1 FROM spk_documents WHERE spk_id = $1', [
      spkId,
    ]);
    expect(rows).toHaveLength(0);
  }, 180_000);
});
