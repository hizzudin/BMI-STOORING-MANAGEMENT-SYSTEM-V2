import { describe, expect, it } from 'vitest';
import {
  maximalDocumentFixture,
  normalDocumentFixture,
} from '../documents/spk-document.fixture.js';
import {
  canonicalDocumentJson,
  renderSpkDocument,
  SPK_DOCUMENT_CSS,
} from '../documents/spk-document.js';
import {
  SpkDocumentPdfRequestSchema,
  SpkDocumentPdfResponseSchema,
  SpkDocumentResponseSchema,
  SpkDocumentSchema,
} from './documents.js';

const html = (model = normalDocumentFixture) => renderSpkDocument(model);

describe('TASK-212 the frozen SPK document model (REQ-SPKD-002, REQ-SPKD-003, DEC-171, DEC-172)', () => {
  it('REQ-SPKD-002 the typed fixture satisfies SpkDocumentSchema', () => {
    expect(SpkDocumentSchema.parse(normalDocumentFixture)).toEqual(normalDocumentFixture);
    expect(SpkDocumentSchema.parse(maximalDocumentFixture)).toEqual(maximalDocumentFixture);
  });

  it('REQ-SPKD-001 the template prints the head, summary, steps, cost, execution, placement, caps and footer', () => {
    const doc = html();
    for (const text of [
      'SURAT PERINTAH KERJA',
      'SPK-2612080001',
      'PM 10.000 km · brake check',
      'Nadia P. · NIP PLN20001',
      'Creation approval',
      'Hendra W. · NIP SPV20001',
      'B 3140 TQ · Tractor head',
      'Report reference',
      'RB-2612070002',
      '1',
      'Stock',
      'COST PER STEP ASSIGNMENT (PARTS, SERVICES AND STOORING)',
      'EXECUTION TIME',
      'PLACEMENT CHANGES',
      'COMPLETION APPROVAL (AT THE VERY BOTTOM)',
      'Checksum A1B2C3D4',
      'No photos (DEC-33)',
    ]) {
      expect(doc, text).toContain(text);
    }
    expect(doc).not.toContain('Printed');
    expect(doc).toContain('@page { size: A4; margin: 8mm; }');
    expect(SPK_DOCUMENT_CSS).toContain('print-color-adjust: exact');
    // M4: the document title is the number and the title; every section heading is an h2.
    expect(doc).toContain('<h1 class="spk-title">SPK-2612080001 · PM 10.000 km · brake check</h1>');
    expect((doc.match(/<h2 class="spk-section-h">/g) ?? []).length).toBe(5);
    expect(doc).toContain('<div class="spk-cap-sig" role="img" aria-label="Signature area"></div>');
  });

  it('DEC-172 [B8] C1 the Completed document prints the black FINAL bar with the completion time', () => {
    const doc = html();
    expect(doc).toContain(
      '<div class="spk-final">FINAL — COMPLETED ON 2026-10-31 10:00:00 WIB</div>',
    );
    expect(doc).toContain('.spk-final');
    const draft = {
      ...normalDocumentFixture,
      head: { ...normalDocumentFixture.head, status: 'Pending_Approval' as const, notFinal: true },
      completionCap: null,
      checksum: null,
    };
    expect(html(draft)).not.toContain('FINAL — COMPLETED ON');
  });

  it('REQ-SPKD-003 the cap action bar and its context are separate lines, as on the artboard', () => {
    const doc = html();
    expect(doc).toContain(
      '<div class="spk-cap-h"><img class="spk-cap-logo" src="data:image/png;base64,',
    );
    expect(doc).toContain(
      '" alt="" aria-hidden="true"><b>APPROVED</b></div><div class="spk-cap-sub">Creation · SPK-2612080001</div>',
    );
    expect(doc).toContain(
      '" alt="" aria-hidden="true"><b>EXECUTED</b></div><div class="spk-cap-sub">Step 1 · SPK-2612080001</div>',
    );
    expect(doc).toContain('.spk-cap-h {');
    expect(SPK_DOCUMENT_CSS).toContain('.spk-cap-sub {');
    expect(SPK_DOCUMENT_CSS).toContain('filter: grayscale(1) brightness(0) invert(1)');
  });

  it('Bug 1 the screen document is a fixed A4 sheet and the print keeps the 8 mm page margin', () => {
    expect(SPK_DOCUMENT_CSS).toContain(
      '.spk-doc { box-sizing: border-box; width: 210mm; min-height: 297mm;',
    );
    expect(SPK_DOCUMENT_CSS).toContain('padding: 8mm;');
    expect(SPK_DOCUMENT_CSS).toContain('html, body { margin: 0; padding: 0; background: #fff; }');
    expect(SPK_DOCUMENT_CSS).toContain(
      '.spk-doc { width: auto; min-height: auto; max-width: none; margin: 0; padding: 0; }',
    );
    expect(SPK_DOCUMENT_CSS).toContain('@page { size: A4; margin: 8mm; }');
  });

  it('Bug 2 the header and the cap bar use the real BMI logo, grayscale and decorative', () => {
    const doc = html();
    expect(doc).toContain('<img class="spk-logo" src="data:image/png;base64,');
    expect(doc).toContain('" alt="" aria-hidden="true">');
    expect(doc).not.toContain('<div class="spk-logo"');
    expect(SPK_DOCUMENT_CSS).toContain(
      '.spk-logo { width: 38px; height: 38px; object-fit: contain; filter: grayscale(1);',
    );
    expect(
      (doc.match(/class="spk-cap-logo" src="data:image\/png;base64,/g) ?? []).length,
    ).toBeGreaterThan(0);
  });

  it('REQ-SPKD-003 the cap prints name, role, NIP and WIB time in that order after the empty signature area', () => {
    const doc = html();
    expect(doc).toContain('aria-label="Signature area"');
    const cap = doc.slice(doc.indexOf('class="spk-cap-b"><b>Hendra W.</b>'));
    const name = cap.indexOf('Hendra W.');
    const role = cap.indexOf('Supervisor · NIP SPV20001');
    const time = cap.indexOf('2026-10-30 08:12:00 WIB');
    expect(name).toBeGreaterThan(-1);
    expect(role).toBeGreaterThan(name);
    expect(time).toBeGreaterThan(role);
  });

  it('DEC-172 a Draft prints the dashed creation cap and the empty completion cap', () => {
    const draft = {
      ...normalDocumentFixture,
      head: { ...normalDocumentFixture.head, status: 'Pending_Approval' as const, notFinal: true },
      creationCap: null,
      completionCap: null,
      checksum: null,
    };
    const doc = html(draft);
    expect(doc).toContain('NOT FINAL — FINAL ONLY AFTER THE SPK IS COMPLETED');
    expect(doc).toContain('— (not approved yet)');
    expect(doc).toContain('— (not requested yet)');
    expect(doc).toContain('Checksum — (not final)');
  });

  it('DEC-172 the self-verified mark prints when the cap carries it', () => {
    expect(html()).toContain('Self-verified');
  });

  it('REQ-SPKD-007 the attachments print as text and never as an image', () => {
    const doc = html();
    expect(doc).toContain('stock-before.jpg');
    expect(doc).toContain('Repair Photo');
    expect(doc).toContain('service-invoice.pdf');
    // The only images are the decorative BMI logo (header and cap bars), never an attachment photo.
    for (const tag of doc.match(/<img[^>]*>/g) ?? []) {
      expect(tag).toMatch(/class="spk-(logo|cap-logo)"/);
    }
  });

  it('REQ-SPKD-007 every user value is escaped', () => {
    const doc = html({
      ...normalDocumentFixture,
      creator: { ...normalDocumentFixture.creator, name: 'A & B <script>alert(1)</script>' },
    });
    expect(doc).toContain('A &amp; B &lt;script&gt;alert(1)&lt;/script&gt;');
    expect(doc).not.toContain('<script>alert(1)</script>');
  });

  it('NFR-14 the summary and caps print WIB times', () => {
    const doc = html();
    expect(doc).toContain('2026-10-30 07:45:00 WIB');
    expect(doc).toContain('2026-10-31 10:00:00 WIB');
  });

  it('AC-SPKD-008 the execution table prints the working/pause/waiting/lead cells and the marks', () => {
    const doc = html();
    expect(doc).toContain(
      '<b>Total active (working)</b> 3:56:23 · <b>Paused</b> 0:40:00 · <b>Waiting (to start + verification)</b> 26:25:59 · <b>Lead time</b> 1 d 0:30:00',
    );
    expect(doc).toContain('Longest');
    expect(doc).not.toContain('>Lo<');
    expect(doc).toContain('entered');
  });

  it('AC-SPKD-008 I2 the fixture totals are the sum of its step cells and Longest is the largest cell', () => {
    for (const model of [normalDocumentFixture, maximalDocumentFixture]) {
      const sum = (pick: (step: (typeof model.steps)[number]) => number): number =>
        model.steps.reduce((total, step) => total + pick(step), 0);
      expect(model.execution.totalWorkingSeconds).toBe(sum((one) => one.times.workingSeconds));
      expect(model.execution.totalPausedSeconds).toBe(sum((one) => one.times.pausedSeconds));
      expect(model.execution.totalWaitingSeconds).toBe(
        sum((one) => one.times.waitingToStartSeconds + one.times.waitingVerificationSeconds),
      );
      for (const step of model.steps) {
        const cells = [
          ['working', step.times.workingSeconds],
          ['waitingToStart', step.times.waitingToStartSeconds],
          ['paused', step.times.pausedSeconds],
          ['waitingVerification', step.times.waitingVerificationSeconds],
        ] as const;
        const largest = cells.reduce<readonly [string, number] | null>(
          (best, cell) => (cell[1] <= 0 ? best : best === null || cell[1] > best[1] ? cell : best),
          null,
        );
        expect(step.times.longestPhase, step.name).toBe(largest?.[0] ?? null);
      }
    }
  });

  it('AC-SPKD-008 I2 the normal fixture lead is the first Open to the last Verify', () => {
    const opened = normalDocumentFixture.steps
      .map((one) => one.openedAt)
      .filter((value): value is string => value !== null)
      .sort()[0];
    const verified = normalDocumentFixture.steps
      .map((one) => one.verifiedAt)
      .filter((value): value is string => value !== null)
      .sort()
      .at(-1);
    expect(opened).toBeDefined();
    expect(verified).toBeDefined();
    expect(normalDocumentFixture.execution.leadSeconds).toBe(
      (new Date(verified ?? 0).getTime() - new Date(opened ?? 0).getTime()) / 1000,
    );
  });

  it('DEC-172 C2 a cap without its stamped time prints — and not a fabricated 1970 time', () => {
    const creationCap = normalDocumentFixture.creationCap;
    if (!creationCap) throw new Error('the normal fixture needs a creation cap');
    const doc = html({
      ...normalDocumentFixture,
      creationCap: { ...creationCap, at: null },
    });
    expect(doc).toContain('2026-10-30 07:45:00 WIB');
    expect(doc).not.toContain('1970-01-01');
    expect(doc).toContain('<b>Hendra W.</b>');
    expect(doc).toContain('<div>—</div>');
  });

  it('DEC-172 the maximal fixture renders its 8 steps and at least 30 cost rows', () => {
    const doc = html(maximalDocumentFixture);
    expect(doc).toContain('SPK-2612089999');
    expect(doc).toContain('x'.repeat(500));
    expect(doc).toContain('Step 8 long module name');
    expect((doc.match(/Cost row /g) ?? []).length).toBeGreaterThanOrEqual(30);
    expect(doc).toContain('— (not requested yet)');
  });

  it('DEC-172 the canonical JSON omits the checksum and sorts keys', () => {
    const one = canonicalDocumentJson({ ...normalDocumentFixture, checksum: 'A'.repeat(64) });
    const two = canonicalDocumentJson({ ...normalDocumentFixture, checksum: 'B'.repeat(64) });
    expect(one).toBe(two);
    expect(one).not.toContain('"checksum"');
    expect(JSON.parse(one)).toEqual({ ...normalDocumentFixture, checksum: undefined });
  });

  it('DEC-172 the same model and template version produce the same HTML', () => {
    expect(html()).toBe(html());
  });

  it('REQ-SPKD-001 the page numbers come from the print margin box, not a hardcoded page count', () => {
    expect(html()).not.toContain('Page 1 of 1');
    expect(SPK_DOCUMENT_CSS).toContain('@bottom-center');
    expect(SPK_DOCUMENT_CSS).toContain('counter(page)');
    expect(SPK_DOCUMENT_CSS).toContain('counter(pages)');
  });
});

describe('TASK-212 the document and PDF contracts (REQ-SPKD-001, DEC-172 [B3], [S10])', () => {
  it('DEC-172 [B3] the PDF request carries the SPK version and checksum', () => {
    expect(SpkDocumentPdfRequestSchema.parse({ version: 3, checksum: null })).toEqual({
      version: 3,
      checksum: null,
    });
    expect(
      SpkDocumentPdfRequestSchema.parse({ version: 3, checksum: 'A'.repeat(64) }).checksum,
    ).toBe('A'.repeat(64));
    expect(SpkDocumentPdfRequestSchema.safeParse({ version: 0, checksum: null }).success).toBe(
      false,
    );
    expect(SpkDocumentPdfRequestSchema.safeParse({ checksum: null }).success).toBe(false);
  });

  it('DEC-172 [S10] the PDF response is a status-tagged union', () => {
    expect(
      SpkDocumentPdfResponseSchema.parse({ status: 'ready', jobId: 'j', url: '/storage/x' }),
    ).toEqual({ status: 'ready', jobId: 'j', url: '/storage/x' });
    expect(SpkDocumentPdfResponseSchema.parse({ status: 'queued', jobId: 'j' })).toEqual({
      status: 'queued',
      jobId: 'j',
    });
    expect(SpkDocumentPdfResponseSchema.parse({ status: 'rendering', jobId: 'j' })).toEqual({
      status: 'rendering',
      jobId: 'j',
    });
    expect(
      SpkDocumentPdfResponseSchema.parse({ status: 'failed', jobId: 'j', error: 'No.' }),
    ).toEqual({ status: 'failed', jobId: 'j', error: 'No.' });
    expect(SpkDocumentPdfResponseSchema.safeParse({ status: 'ready', jobId: 'j' }).success).toBe(
      false,
    );
    expect(SpkDocumentPdfResponseSchema.safeParse({ status: 'unknown', jobId: 'j' }).success).toBe(
      false,
    );
  });

  it('REQ-SPKD-001 the document response wraps the metadata, the HTML and the typed action', () => {
    const body = {
      document: {
        spkNumber: 'SPK-1',
        title: 'Repair',
        version: 4,
        notFinal: true,
        checksum: null,
        templateVersion: 1,
        html: '<!doctype html>',
        allowedActions: ['download'],
      },
    };
    expect(SpkDocumentResponseSchema.parse(body)).toEqual(body);
    expect(
      SpkDocumentResponseSchema.safeParse({
        ...body,
        document: { ...body.document, allowedActions: ['cancel'] },
      }).success,
    ).toBe(false);
  });
});
