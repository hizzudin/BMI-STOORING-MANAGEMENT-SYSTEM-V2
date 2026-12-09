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
      'SPK-2611040147',
      'PM 20.000 km · brake repair',
      'Sari · NIP 10001',
      'Creation approval',
      'Supervisor Budi S. · NIP 10010',
      'B 9012 KX · Tractor head',
      'Report reference',
      'RB-2611030143',
      '1',
      'Stock',
      'COST PER STEP ASSIGNMENT (PARTS, SERVICES AND STOORING)',
      'EXECUTION TIME',
      'PLACEMENT CHANGES',
      'COMPLETION APPROVAL (AT THE VERY BOTTOM)',
      'Checksum 9F3A2B7C',
      'No photos (DEC-33)',
    ]) {
      expect(doc, text).toContain(text);
    }
    expect(doc).not.toContain('Printed');
    expect(doc).toContain('@page { size: A4; margin: 8mm; }');
    expect(SPK_DOCUMENT_CSS).toContain('print-color-adjust: exact');
  });

  it('REQ-SPKD-003 the cap prints name, role, NIP and WIB time in that order after the empty signature area', () => {
    const doc = html();
    expect(doc).toContain('aria-label="Signature area"');
    const cap = doc.slice(doc.indexOf('class="spk-cap-b"><b>Supervisor Budi S.</b>'));
    const name = cap.indexOf('Supervisor Budi S.');
    const role = cap.indexOf('Supervisor · NIP 10010');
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
    expect(doc).not.toContain('<img');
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
    expect(doc).toContain('2026-10-30 16:00:00 WIB');
  });

  it('AC-SPKD-008 the execution table prints the working/pause/waiting/lead cells and the marks', () => {
    const doc = html();
    expect(doc).toContain('4:12:34');
    expect(doc).toContain('0:23:29');
    expect(doc).toContain('1 d 1:20:00');
    expect(doc).toContain('Lo');
    expect(doc).toContain('entered');
  });

  it('DEC-172 the maximal fixture renders its 8 steps and at least 30 cost rows', () => {
    const doc = html(maximalDocumentFixture);
    expect(doc).toContain('SPK-2611-MAX');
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
