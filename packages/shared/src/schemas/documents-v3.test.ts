import { describe, expect, it } from 'vitest';
import {
  maximalDocumentV2Fixture,
  maximalDocumentV3Fixture,
  normalDocumentV2Fixture,
  normalDocumentV3Fixture,
} from '../documents/spk-document.fixture.js';
import {
  canonicalDocumentJson,
  renderSpkDocument,
  SPK_DOCUMENT_CSS_V3,
} from '../documents/spk-document.js';
import {
  documentSchemaFor,
  parseStoredDocument,
  SpkDocumentSchemaV3,
  SPK_DOCUMENT_TEMPLATE_VERSION,
} from './documents.js';

const v3 = (model = normalDocumentV3Fixture) => renderSpkDocument(model, 3);

describe('TASK-318 SPK document template v3 (DEC-193, REQ-ENG-024)', () => {
  it('DEC-193 the current template is 3 and v3 parses and renders its own model', () => {
    expect(SPK_DOCUMENT_TEMPLATE_VERSION).toBe(3);
    expect(documentSchemaFor(3)).toBe(SpkDocumentSchemaV3);
    expect(SpkDocumentSchemaV3.parse(normalDocumentV3Fixture)).toEqual(normalDocumentV3Fixture);
    expect(SpkDocumentSchemaV3.parse(maximalDocumentV3Fixture)).toEqual(maximalDocumentV3Fixture);
    expect(parseStoredDocument(normalDocumentV3Fixture, 3)).toEqual(normalDocumentV3Fixture);
    expect(v3()).toContain('data-template-version="3"');
    expect(v3()).toContain('Template v3');
    expect(v3()).toContain(SPK_DOCUMENT_CSS_V3);
  });

  it('AC-ENG-030/DEC-193 a step heading prints its frozen Title, with the module name as fallback', () => {
    const doc = v3();
    expect(doc).toContain(
      '<h3 class="spk-step-h"><span class="spk-n">1</span><b>Stock check and parts</b>',
    );
    const fallback = {
      ...normalDocumentV3Fixture,
      steps: normalDocumentV3Fixture.steps.map((step, index) =>
        index === 0 ? { ...step, title: 'Stock', name: 'Stock module name' } : step,
      ),
    };
    expect(v3(fallback)).toContain(
      '<h3 class="spk-step-h"><span class="spk-n">1</span><b>Stock</b>',
    );
    const moduleName = {
      ...normalDocumentV3Fixture,
      steps: normalDocumentV3Fixture.steps.map((step, index) =>
        index === 0 ? { ...step, title: step.name } : step,
      ),
    };
    expect(v3(moduleName)).toContain(
      `<span class="spk-n">1</span><b>${moduleName.steps[0]?.name}</b>`,
    );
  });

  it('AC-ENG-025/026/027/DEC-193 renders Workflow decisions after the total line and before Cost', () => {
    const doc = v3();
    const total = doc.indexOf('<div class="spk-totals">');
    const section = doc.indexOf('WORKFLOW DECISIONS');
    const cost = doc.indexOf('<h2 class="spk-section-h">COST</h2>');
    expect(total).toBeGreaterThan(-1);
    expect(section).toBeGreaterThan(total);
    expect(cost).toBeGreaterThan(section);
    expect(doc).toContain('<th>Node</th><th>Junction</th><th>Status</th>');
    expect(doc).toContain('<td>Stock check and parts</td><td>XOR split</td><td>Done</td>');
    expect(doc).toContain('<td>Auto</td>');
    expect(doc).toContain('<td>Hendra W. · Supervisor</td>');
    expect(renderSpkDocument(maximalDocumentV3Fixture, 3)).toContain(
      '<td>OR join</td><td>OR join</td><td>Locked</td>',
    );
    expect(doc).toContain('<td>repair</td><td>skip</td>');
    expect(doc).toContain('<td>2026-10-30 09:12:00 WIB</td>');
    expect(doc).toContain('WORKFLOW DECISIONS');
  });

  it('DEC-193 v1 and v2 keep their own renderer and never gain the v3 section', () => {
    const v2 = renderSpkDocument(normalDocumentV2Fixture, 2);
    expect(v2).not.toContain('WORKFLOW DECISIONS');
    expect(v2).not.toContain('Stock check and parts');
    expect(v2).toContain('Template v2');
    const maximal = renderSpkDocument(maximalDocumentV2Fixture, 2);
    expect(maximal).not.toContain('WORKFLOW DECISIONS');
    expect(maximal).toContain('30');
    expect(renderSpkDocument(normalDocumentV3Fixture, 3)).not.toBe(v2);
  });

  it('DEC-193 canonical JSON includes the titles and decisions, and the HTML escapes values', () => {
    const first = canonicalDocumentJson(normalDocumentV3Fixture, 3);
    expect(first).toContain('"workflowDecisions"');
    expect(first).toContain('"title":"Stock check and parts"');
    expect(first).toBe(canonicalDocumentJson(structuredClone(normalDocumentV3Fixture), 3));
    const hostile = {
      ...normalDocumentV3Fixture,
      steps: normalDocumentV3Fixture.steps.map((step, index) =>
        index === 0 ? { ...step, title: '<script>alert(1)</script>' } : step,
      ),
    };
    const html = v3(hostile);
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>alert(1)</script>');
  });
});
