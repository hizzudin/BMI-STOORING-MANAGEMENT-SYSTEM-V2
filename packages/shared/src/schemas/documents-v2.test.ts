import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  maximalDocumentV2Fixture,
  normalDocumentFixture,
  normalDocumentV2Fixture,
} from '../documents/spk-document.fixture.js';
import {
  canonicalDocumentJson,
  renderSpkDocument,
  SPK_DOCUMENT_CSS_V2,
} from '../documents/spk-document.js';
import {
  documentSchemaFor,
  parseStoredDocument,
  SpkDocumentSchema,
  SpkDocumentSchemaV2,
  SPK_DOCUMENT_TEMPLATE_VERSION,
} from './documents.js';

const v2 = (model = normalDocumentV2Fixture) => renderSpkDocument(model, 2);
const costPart = (doc: string): string =>
  doc.slice(doc.indexOf('<h2 class="spk-section-h">COST</h2>'));

describe('TASK-216 the approved v2 SPK document (DEC-173, DEC-174)', () => {
  it('DEC-206 pins the canonical v1 and v2 fixture checksums literally', () => {
    const sha = (json: string) => createHash('sha256').update(json).digest('hex');
    expect(sha(canonicalDocumentJson(normalDocumentFixture, 1))).toBe(
      '7bb3c768d383becbce319e25f88d7eb4a7f9e55f08e84ee52a0309c5da6c526d',
    );
    expect(sha(canonicalDocumentJson(normalDocumentV2Fixture, 2))).toBe(
      '8135a4083a48f48d9821fde165902729dfdc47895ece0ae4adcb359e37b47d35',
    );
  });

  it('DEC-174 [B1] the versioned schema/parser/renderer select v1 and v2', () => {
    expect(SpkDocumentSchemaV2.parse(normalDocumentV2Fixture)).toEqual(normalDocumentV2Fixture);
    expect(SpkDocumentSchemaV2.parse(maximalDocumentV2Fixture)).toEqual(maximalDocumentV2Fixture);
    expect(SpkDocumentSchema.parse(normalDocumentFixture)).toEqual(normalDocumentFixture);
    expect(SPK_DOCUMENT_TEMPLATE_VERSION).toBe(3);
    expect(documentSchemaFor(1)).toBe(SpkDocumentSchema);
    expect(documentSchemaFor(2)).toBe(SpkDocumentSchemaV2);
    expect(() => documentSchemaFor(4)).toThrow('Unknown SPK document template version 4.');
    expect(parseStoredDocument(normalDocumentFixture, 1)).toEqual(normalDocumentFixture);
    expect(parseStoredDocument(normalDocumentV2Fixture, 2)).toEqual(normalDocumentV2Fixture);
  });

  it('DEC-173 the step assignment carries work, parts, results, notes, attachments and the two waits', () => {
    const doc = v2();
    for (const text of [
      'STEP ASSIGNMENT',
      'Work',
      'Task: Issue the PM parts for the unit and update the stock balance.',
      'Spare parts',
      'Oil filter × 1 · Engine oil 15W-40 × 18 L',
      'Results',
      'Result: Parts issued to the unit; stock balance updated.',
      'Notes',
      'Returned once at 08:55 (missing receipt); restarted 08:56.',
      'Attachments',
      'stock-before.jpg',
      'Waiting to start',
      'Waiting for verification',
      '<b>Started</b> —',
      '<b>First action</b> 2026-10-31 08:25:00 WIB',
      '0:03:55',
      '0:15:00',
    ]) {
      expect(doc, text).toContain(text);
    }
  });

  it('DEC-173 the step assignment and its results print no money; the cost table is the only place', () => {
    const doc = v2();
    const stepAssignment = doc
      .slice(
        doc.indexOf('<h2 class="spk-section-h">STEP ASSIGNMENT</h2>'),
        doc.indexOf('<h2 class="spk-section-h">COST</h2>'),
      )
      .replace(/<img[^>]*>/g, '');
    expect(stepAssignment).not.toContain('Rp');
    expect(costPart(doc)).toContain('Rp 2.123.000');
  });

  it('DEC-173 the cost table hides empty rows/columns, prints the stooring area and the total', () => {
    const cost = costPart(v2());
    expect(cost).toContain('3 Transport · Cikarang');
    expect(cost).toContain('Rp 958.000');
    expect(cost).toContain('Rp 770.000');
    expect(cost).toContain('Total of this SPK');
    expect(cost).not.toContain('Document');
    // Step 5 has no cost: it is not a cost row.
    expect((cost.match(/<tr><td>5 /g) ?? []).length).toBe(0);
  });

  it('DEC-174 [S11] a category with a total but no step line prints one Total only row', () => {
    const doc = v2({
      ...normalDocumentV2Fixture,
      costs: { ...normalDocumentV2Fixture.costs, document: '50000', total: '2173000' },
    });
    const cost = costPart(doc);
    expect(cost).toContain('Document');
    expect(cost).toContain('Total only');
    expect(cost).toContain('Rp 50.000');
  });

  it('DEC-174 [S2] the placement prints only inside the Part Replacement step, with its drawing alternative', () => {
    const doc = v2();
    expect(doc).toContain('Placement');
    expect(doc).toContain('P6');
    expect(doc).toContain('T-1042 (Worn Out)');
    expect(doc).toContain('T-1099');
    expect(doc).toContain(
      'role="img" aria-label="Placement drawing: the changed positions on the vehicle"',
    );
    expect((doc.match(/class="spk-placement"/g) ?? []).length).toBe(1);
    const steps = normalDocumentV2Fixture.steps.map((step, index) =>
      index === 4 ? { ...step, placement: null } : step,
    );
    expect(v2({ ...normalDocumentV2Fixture, steps })).not.toContain('class="spk-placement"');
  });

  it('DEC-173 [I1] the v2 step assignment prints the pauses with their time, reason and note', () => {
    const doc = v2();
    expect(doc).toContain(
      'Paused 2026-10-30 09:30:00 WIB: Waiting for the vehicle — waiting for the vehicle',
    );
    expect(doc).toContain('Paused 2026-10-30 12:00:00 WIB: Break or shift ended');
  });

  it('DEC-173 [I2] an entered start prints (entered) after Started', () => {
    const doc = v2();
    expect(doc).toContain('<b>Started</b> 2026-10-30 08:37:29 WIB (entered)');
    expect(doc).toContain('<b>Opened</b> 2026-10-30 08:30:00 WIB');
  });

  it('DEC-174 [S1][I4] the stooring area is — until TASK-405 carries the rate', () => {
    const steps = normalDocumentV2Fixture.steps.map((step, index) =>
      index === 2 ? { ...step, stooringArea: null } : step,
    );
    const cost = costPart(v2({ ...normalDocumentV2Fixture, steps }));
    expect(cost).toContain('3 Transport · —');
    expect(cost).toContain('Rp 250.000');
  });

  it('DEC-175 [I5] a completion request that is not approved prints its pending state and wait', () => {
    const doc = v2({
      ...normalDocumentV2Fixture,
      completionCap: null,
      completionRequestedAt: '2026-10-31T08:30:00+07:00',
      execution: { ...normalDocumentV2Fixture.execution, completionWaitSeconds: 600 },
    });
    expect(doc).toContain('Completion requested · waiting for approval');
    expect(doc).toContain('Waiting for approval 0:10:00');
    expect(doc).not.toContain('— (not requested yet)');
  });

  it('DEC-175 [I8] a document with more than 50 parts and 20 notes still parses and renders', () => {
    const first = normalDocumentV2Fixture.steps[0];
    if (!first) throw new Error('the fixture needs a step');
    const many = {
      ...normalDocumentV2Fixture,
      steps: [
        {
          ...first,
          work: Array.from({ length: 25 }, (_, index) => ({
            label: `Field ${index}`,
            value: `Value ${index}`,
          })),
          parts: Array.from({ length: 60 }, (_, index) => ({
            name: `Spare part ${index}`,
            qty: '1',
          })),
          notes: Array.from({ length: 25 }, (_, index) => `Note ${index}`),
        },
      ],
    };
    expect(() => SpkDocumentSchemaV2.parse(many)).not.toThrow();
    const doc = v2(many);
    expect(doc).toContain('Spare part 59 × 1');
    expect(doc).toContain('Note 24');
  });

  it('DEC-173 the approval block puts creation and completion side by side with no guide heading', () => {
    const doc = v2();
    expect(doc).toContain('<h2 class="spk-section-h">APPROVAL</h2>');
    const block = doc.slice(doc.indexOf('<h2 class="spk-section-h">APPROVAL</h2>'));
    expect(block).toContain('<div class="spk-approval">');
    expect(block).toContain('Creation · SPK-2612080001');
    expect(block).toContain('Completion · SPK-2612080001');
    const visible = doc.replace(/<style>[\s\S]*?<\/style>/, '').replace(/<img[^>]*>/g, '');
    for (const text of [
      'ABOVE THE STEP ROWS',
      'AT THE VERY BOTTOM',
      'STEP CAPS',
      'EXECUTION TIME',
      'PLACEMENT CHANGES',
      'Creation approval',
      'Completion approval',
      'No photos',
      'DEC-',
    ]) {
      expect(visible, text).not.toContain(text);
    }
  });

  it('DEC-174 [S4] no forbidden instructional string and no hardcoded page count print', () => {
    const doc = v2();
    const visible = doc.replace(/<style>[\s\S]*?<\/style>/, '').replace(/<img[^>]*>/g, '');
    for (const text of [
      'above the step rows',
      'at the very bottom',
      'step caps',
      'execution time',
      'placement changes',
      'No Document step',
      'location trail',
      'means no data',
      'Page 1 of 1',
    ]) {
      expect(visible, text).not.toContain(text);
    }
    expect(SPK_DOCUMENT_CSS_V2).toContain('@bottom-center');
    expect(SPK_DOCUMENT_CSS_V2).toContain('counter(page)');
    expect(SPK_DOCUMENT_CSS_V2).toContain('counter(pages)');
    expect(SPK_DOCUMENT_CSS_V2).toContain('break-inside: avoid');
  });

  it('DEC-174 [N1] one h1, an h2 per section and an h3 per step; the v2 footer prints Template v2', () => {
    const doc = v2();
    expect((doc.match(/<h1 /g) ?? []).length).toBe(1);
    expect((doc.match(/<h2 class="spk-section-h">/g) ?? []).length).toBe(3);
    expect((doc.match(/<h3 class="spk-step-h">/g) ?? []).length).toBe(5);
    expect(doc).toContain('Template v2');
    expect(doc).not.toContain('Template v1');
    // N2/M1: the page logo is named; the cap logo stays decorative.
    expect(doc).toContain('class="spk-logo" src="data:image/png;base64,');
    expect(doc).toContain('alt="BMI logo"');
    expect(doc).toContain('class="spk-cap-logo"');
    expect(doc).toContain('alt="" aria-hidden="true"');
  });

  it('DEC-174 [N3] an empty cap shows — in its bar with the exact text and its signature area', () => {
    const doc = v2({
      ...normalDocumentV2Fixture,
      creationCap: null,
      completionCap: null,
    });
    expect(doc).toContain('<b>—</b>');
    expect(doc).toContain('— (not approved yet)');
    expect(doc).toContain('— (not requested yet)');
    expect(doc.match(/class="spk-cap-sig"/g)?.length).toBe(12);
  });

  it('DEC-174 [B1] the v1 renderer and canonical JSON stay the v1 output', () => {
    const v1Doc = renderSpkDocument(normalDocumentFixture);
    expect(v1Doc).toContain('EXECUTION TIME');
    expect(v1Doc).toContain('Creation approval');
    expect(v1Doc).not.toContain('<h2 class="spk-section-h">STEP ASSIGNMENT</h2>');
    expect(v1Doc).toContain('Template v1');
    const v1Canonical = canonicalDocumentJson(normalDocumentFixture);
    expect(v1Canonical).toContain('"templateVersion":1');
    expect(v1Canonical).not.toContain('"checksum"');
    expect(canonicalDocumentJson(normalDocumentV2Fixture)).toContain('"templateVersion":2');
  });

  it('DEC-174 [B6] the maximal v2 prints 30 cost-bearing lines and continues with page counters', () => {
    const doc = v2(maximalDocumentV2Fixture);
    expect(doc).toContain('x'.repeat(500));
    expect(doc).toContain('Step 30 long module name');
    const cost = costPart(doc);
    expect((cost.match(/<tr><td>\d+ Step/g) ?? []).length).toBe(30);
    expect(cost).toContain('Rp 3.000.465');
  });

  it('DEC-173 the totals line is the sum of the step cells', () => {
    const model = normalDocumentV2Fixture;
    const sum = (pick: (step: (typeof model.steps)[number]) => number): number =>
      model.steps.reduce((total, step) => total + pick(step), 0);
    expect(model.execution.totalWorkingSeconds).toBe(sum((step) => step.times.workingSeconds));
    expect(model.execution.totalPausedSeconds).toBe(sum((step) => step.times.pausedSeconds));
    expect(model.execution.totalWaitingSeconds).toBe(
      sum((step) => step.times.waitingToStartSeconds + step.times.waitingVerificationSeconds),
    );
  });
});
