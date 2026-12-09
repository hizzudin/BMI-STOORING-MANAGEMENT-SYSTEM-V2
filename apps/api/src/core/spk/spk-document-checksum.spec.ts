import { SpkDocumentSchema, type SpkDocument } from '@bmi/shared';
import { describe, expect, it } from 'vitest';
import { documentChecksum, documentChecksumShort } from './spk-document-checksum.js';

/** TASK-212 (DEC-172 [B5], [B6]): the canonical SHA-256 and the 8 uppercase hex footer. */

const model = (): SpkDocument =>
  SpkDocumentSchema.parse({
    head: {
      number: 'SPK-2612090001',
      title: 'Brake pads front',
      category: 'Corrective',
      priority: 'High',
      source: 'Manual_Planner',
      reportReference: null,
      status: 'Completed',
      notFinal: false,
    },
    creator: { name: 'Sari', role: 'Planner', nip: 'PLN01' },
    createdAt: '2026-12-09T01:00:00.000Z',
    vehicle: { licensePlate: 'B 9001 RG', className: 'Tractor head' },
    description: 'Replace the front pads.',
    steps: [
      {
        sequenceNo: 1,
        name: 'Measured step',
        status: 'Verified',
        tracksWorkTime: true,
        openedAt: '2026-12-09T01:05:00.000Z',
        startedAt: '2026-12-09T01:10:00.000Z',
        submittedAt: '2026-12-09T01:30:00.000Z',
        verifiedAt: '2026-12-09T02:00:00.000Z',
        attemptNo: 1,
        returnCount: 0,
        pauses: [],
        rows: [],
        files: [],
        costs: { parts: null, services: null, stooring: null, document: null, total: '0' },
        times: {
          workingSeconds: 1200,
          waitingToStartSeconds: 300,
          pausedSeconds: 0,
          waitingVerificationSeconds: 1800,
          leadSeconds: 3300,
          returns: 0,
          longestPhase: 'waitingVerification',
        },
        enteredLate: false,
        inProgress: false,
        executor: null,
        verifier: null,
      },
    ],
    costs: { parts: null, services: null, stooring: null, document: null, total: '0' },
    execution: {
      totalWorkingSeconds: 1200,
      totalPausedSeconds: 0,
      totalWaitingSeconds: 2100,
      leadSeconds: 3300,
      creationWaitSeconds: null,
      completionWaitSeconds: null,
    },
    placement: { rows: [], drawing: false },
    creationCap: null,
    completionCap: null,
    checksum: null,
    templateVersion: 1,
  });

describe('TASK-212 SPK document checksum (DEC-172)', () => {
  it('DEC-172 the checksum is a deterministic 64 hex SHA-256 of the canonical model', () => {
    const first = documentChecksum(model());
    const second = documentChecksum(model());
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(second).toBe(first);
  });

  it('DEC-172 the checksum field itself is omitted from the canonical JSON', () => {
    const withChecksum = { ...model(), checksum: 'AB'.repeat(32) };
    expect(documentChecksum(withChecksum)).toBe(documentChecksum(model()));
  });

  it('DEC-172 a changed value changes the checksum, and the footer prints 8 uppercase hex', () => {
    const changed = { ...model(), description: 'A different description.' };
    expect(documentChecksum(changed)).not.toBe(documentChecksum(model()));
    expect(documentChecksumShort('9f3a2b7c0d')).toBe('9F3A2B7C');
    expect(documentChecksumShort(null)).toBe('— (not final)');
  });
});
