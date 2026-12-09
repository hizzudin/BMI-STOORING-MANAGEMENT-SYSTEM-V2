import { describe, expect, it } from 'vitest';
import { pdfJobId, pdfJobStatusOf, pdfStorageKey, parsePdfJobId } from './spk-document-pdf.js';

/**
 * TASK-212 (DEC-172 [B3], [S10]): the PDF job identity and the storage keys. The same payload always
 * names the same job and the same object, so a retried request never writes a second file.
 */

const payload = { spkId: 7, spkVersion: 3, checksum: 'A'.repeat(64), templateVersion: 1 };

describe('TASK-212 the PDF job identity (DEC-172 [B3])', () => {
  it('DEC-172 [B3] the job id is deterministic per SPK, version and template', () => {
    expect(pdfJobId(payload)).toBe('spk-document-7-v3-t1');
    expect(parsePdfJobId('spk-document-7-v3-t1')).toEqual({
      spkId: 7,
      spkVersion: 3,
      templateVersion: 1,
    });
    expect(parsePdfJobId('spk-document-7')).toBeNull();
    expect(parsePdfJobId('spk-document-x-v3-t1')).toBeNull();
  });

  it('DEC-172 [B3] the final key is one artifact per template and the Not-final key follows the version', () => {
    expect(pdfStorageKey(payload, 'local', true)).toBe(
      'local/spk-documents/spk-7-final-t1.pdf',
    );
    expect(pdfStorageKey({ ...payload, spkVersion: 4 }, 'local', false)).toBe(
      'local/spk-documents/spk-7-v4-t1.pdf',
    );
    expect(pdfStorageKey(payload, 'staging', true)).toBe(
      'staging/spk-documents/spk-7-final-t1.pdf',
    );
  });

  it('DEC-172 [S10] the BullMQ states map to the PDF union statuses', () => {
    expect(pdfJobStatusOf('waiting')).toBe('queued');
    expect(pdfJobStatusOf('delayed')).toBe('queued');
    expect(pdfJobStatusOf('prioritized')).toBe('queued');
    expect(pdfJobStatusOf('active')).toBe('rendering');
    expect(pdfJobStatusOf('completed')).toBe('ready');
    expect(pdfJobStatusOf('failed')).toBe('failed');
  });
});
