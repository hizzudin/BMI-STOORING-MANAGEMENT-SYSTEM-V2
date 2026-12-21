import type { DocumentSource } from '../../ports/spk-documents.js';
import { describe, expect, it } from 'vitest';
import type { ModuleCatalog } from '../../ports/registry.js';
import type { TxHandle } from '../../ports/unit-of-work.js';
import { buildSpkDocument } from './spk-document-model.js';

/** TASK-212 (REQ-SPKD-002, REQ-SPKD-003, REQ-SPKD-007, DEC-171, DEC-172): the model builder. */

const catalog: ModuleCatalog = {
  executeCapabilityOf: () => null,
  executeCapabilities: () => [],
  hooksOf: () => null,
  isImplemented: () => true,
  documentRowsOf: () => (tx, ctx) => {
    void tx;
    return Promise.resolve([{ label: 'Measured value', value: `step ${ctx.sequenceNo}` }]);
  },
};
const tx = {} as TxHandle;
const now = new Date('2026-12-09T04:00:00Z');

const source = (change: Partial<DocumentSource> = {}): DocumentSource => ({
  spk: {
    id: 5,
    spkNumber: 'SPK-2612090001',
    title: 'Brake pads front',
    category: 'Corrective',
    priority: 'High',
    source: 'Manual_Planner',
    status: 'Pending_Verification',
    description: 'Replace the front pads.',
    reportReference: null,
    createdAt: new Date('2026-12-09T01:00:00Z'),
    version: 1,
    vehicle: { licensePlate: 'B 9001 RG', className: 'Tractor head' },
  },
  creator: { id: 1, name: 'Sari', role: 'Planner', nip: 'PLN01' },
  creationApproval: null,
  completionApproval: null,
  completionRequestedAt: null,
  steps: [
    {
      id: 11,
      sequenceNo: 1,
      module: 'Rows',
      name: 'Measured step',
      title: null,
      status: 'Verified',
      tracksWorkTime: true,
      stepConfig: {
        options: { hidden: 'never printed' },
        details: { what: 'Replace the front pads' },
      },
      creationSchema: [{ key: 'what', label: 'Work' }],
      partLines: [{ name: 'Brake pad', qty: '2' }],
      firstActionAt: null,
      stooringArea: null,
      executedBy: { id: 2, name: 'Joko', role: 'Mechanic', nip: 'MCH01' },
      verifiedBy: { id: 3, name: 'Rina', role: 'Planner', nip: 'PLN02' },
      selfVerified: true,
      events: [
        { attemptNo: 1, event: 'Open', at: new Date('2026-12-09T01:05:00Z'), enteredLate: false },
        { attemptNo: 1, event: 'Start', at: new Date('2026-12-09T01:10:00Z'), enteredLate: false },
        { attemptNo: 1, event: 'Submit', at: new Date('2026-12-09T01:30:00Z'), enteredLate: false },
        { attemptNo: 1, event: 'Verify', at: new Date('2026-12-09T02:00:00Z'), enteredLate: false },
      ],
      files: [
        {
          name: 'pad.jpg',
          type: 'Repair_Photo',
          uploadedBy: 'Joko',
          at: new Date('2026-12-09T01:20:00Z'),
        },
      ],
      partsCost: '250000.00',
      stooringFee: '50000.00',
      placement: null,
    },
  ],
  stepLabels: new Map([[11, '1']]),
  costs: {
    parts: '250000.00',
    services: '0.00',
    document: '0.00',
    stooring: '50000.00',
  },
  workflowDecisions: [],
  ...change,
});

describe('TASK-212 SPK document model (REQ-SPKD-002, REQ-SPKD-003, DEC-171, DEC-172)', () => {
  it('REQ-SPKD-002 the model prints the head, vehicle, creator with NIP and the step rows', async () => {
    const model = await buildSpkDocument(source(), catalog, tx, now);
    expect(model.head).toMatchObject({
      number: 'SPK-2612090001',
      title: 'Brake pads front',
      category: 'Corrective',
      priority: 'High',
      source: 'Manual_Planner',
      status: 'Pending_Verification',
      notFinal: true,
    });
    expect(model.creator).toEqual({ name: 'Sari', role: 'Planner', nip: 'PLN01' });
    expect(model.vehicle).toEqual({ licensePlate: 'B 9001 RG', className: 'Tractor head' });
    expect(model.steps[0]?.rows).toEqual([{ label: 'Measured value', value: 'step 1' }]);
    // DEC-174 [B3]: only the details values print, with the module's creation labels.
    expect(model.steps[0]?.work).toEqual([{ label: 'Work', value: 'Replace the front pads' }]);
    expect(model.steps[0]?.parts).toEqual([{ name: 'Brake pad', qty: '2' }]);
    expect(model.steps[0]?.notes).toEqual([]);
    expect(model.steps[0]?.stooringArea).toBeNull();
    expect(model.steps[0]?.times).toMatchObject({
      workingSeconds: 20 * 60,
      waitingToStartSeconds: 5 * 60,
      waitingVerificationSeconds: 30 * 60,
    });
  });

  it('DEC-174 [S2] the placement prints only on the step that carries the snapshot', async () => {
    const first = source().steps[0];
    if (!first) throw new Error('the model source needs a step');
    const rows = [
      {
        position: 'P6',
        type: 'Tyre',
        action: 'Swap',
        old: 'T-1042 (Worn Out)',
        new: 'T-1099',
        by: 'Joko',
        at: '2026-12-09T01:25:00.000Z',
      },
    ];
    const model = await buildSpkDocument(
      source({
        steps: [first, { ...first, id: 12, sequenceNo: 2, name: 'Second step' }],
      }),
      catalog,
      tx,
      now,
    );
    expect(model.steps[0]?.placement).toBeNull();
    expect(model.steps[1]?.placement).toBeNull();
    const withPlacement = await buildSpkDocument(
      source({
        steps: [
          first,
          {
            ...first,
            id: 12,
            sequenceNo: 2,
            name: 'Second step',
            placement: { rows, drawing: true },
          },
        ],
      }),
      catalog,
      tx,
      now,
    );
    expect(withPlacement.steps[0]?.placement).toBeNull();
    expect(withPlacement.steps[1]?.placement).toEqual({ rows, drawing: true });
  });

  it('DEC-175 [I5] a requested completion prints its pending cap and its elapsed wait', async () => {
    const requestedAt = new Date('2026-12-09T02:00:00Z');
    const model = await buildSpkDocument(
      source({
        spk: { ...source().spk, status: 'Pending_Approval' },
        completionRequestedAt: requestedAt,
      }),
      catalog,
      tx,
      now,
    );
    expect(model.completionRequestedAt).toBe(requestedAt.toISOString());
    expect(model.execution.completionWaitSeconds).toBe(2 * 60 * 60);
    const html = (await import('@bmi/shared')).renderSpkDocument(model);
    expect(html).toContain('Completion requested · waiting for approval');
    expect(html).toContain('Waiting for approval 2:00:00');
    expect(html).not.toContain('— (not requested yet)');
  });

  it('REQ-SPKD-003 a not-yet-approved document prints no creation or completion cap', async () => {
    const model = await buildSpkDocument(source(), catalog, tx, now);
    expect(model.creationCap).toBeNull();
    expect(model.completionCap).toBeNull();
    const html = (await import('@bmi/shared')).renderSpkDocument(model);
    expect(html).toContain('— (not approved yet)');
    expect(html).toContain('— (not requested yet)');
  });

  it('REQ-SPKD-003 the creation and completion caps carry the action, name, role and NIP', async () => {
    const model = await buildSpkDocument(
      source({
        creationApproval: {
          stage: 'Creation',
          action: 'Approve',
          // M10: the user's current role changed after the approval; the stored role wins.
          by: { id: 4, name: 'Budi', role: 'Access_Manager', nip: 'SPV01' },
          approverRole: 'Supervisor',
          at: new Date('2026-12-09T01:20:00Z'),
          selfApproved: false,
        },
        completionApproval: {
          stage: 'Completion',
          action: 'Approve',
          by: { id: 4, name: 'Budi', role: 'Supervisor', nip: 'SPV01' },
          approverRole: 'Supervisor',
          at: new Date('2026-12-09T02:30:00Z'),
          selfApproved: true,
        },
        completionRequestedAt: new Date('2026-12-09T02:20:00Z'),
      }),
      catalog,
      tx,
      now,
    );
    expect(model.creationCap).toMatchObject({
      action: 'APPROVED',
      context: 'Creation · SPK-2612090001',
      name: 'Budi',
      nip: 'SPV01',
      role: 'Supervisor',
    });
    expect(model.completionCap).toMatchObject({
      action: 'APPROVED',
      context: 'Completion · SPK-2612090001',
      selfApproved: true,
    });
    expect(model.execution.creationWaitSeconds).toBe(20 * 60);
    expect(model.execution.completionWaitSeconds).toBe(10 * 60);
  });

  it('REQ-SPKD-002 each step has the executor and verifier caps in name→role→NIP→time order', async () => {
    const model = await buildSpkDocument(source(), catalog, tx, now);
    expect(model.steps[0]?.executor).toMatchObject({
      action: 'EXECUTED',
      context: 'Step 1 · SPK-2612090001',
      name: 'Joko',
      nip: 'MCH01',
      role: 'Mechanic',
      at: '2026-12-09T01:30:00.000Z',
    });
    expect(model.steps[0]?.verifier).toMatchObject({
      action: 'VERIFIED',
      name: 'Rina',
      nip: 'PLN02',
      selfVerified: true,
    });
  });

  it('DEC-172 C2 a cap without its Submit event prints a null time and no fabricated 1970 date', async () => {
    const firstStep = source().steps[0];
    if (!firstStep) throw new Error('the model source needs a step');
    const model = await buildSpkDocument(
      source({
        steps: [
          {
            ...firstStep,
            events: [
              {
                attemptNo: 1,
                event: 'Open',
                at: new Date('2026-12-09T01:05:00Z'),
                enteredLate: false,
              },
              {
                attemptNo: 1,
                event: 'Start',
                at: new Date('2026-12-09T01:10:00Z'),
                enteredLate: false,
              },
            ],
          },
        ],
      }),
      catalog,
      tx,
      now,
    );
    expect(model.steps[0]?.executor).toMatchObject({ context: 'Step 1 · SPK-2612090001' });
    expect(model.steps[0]?.executor?.at).toBeNull();
    const html = (await import('@bmi/shared')).renderSpkDocument(model);
    expect(html).not.toContain('1970-01-01');
  });

  it('DEC-171 the merged cost table prints the stooring fee, the four totals and no invented line', async () => {
    const model = await buildSpkDocument(source(), catalog, tx, now);
    expect(model.steps[0]?.costs).toEqual({
      parts: '250000.00',
      services: null,
      stooring: '50000.00',
      document: null,
      total: '300000.00',
    });
    expect(model.costs).toEqual({
      parts: '250000.00',
      services: null,
      document: null,
      stooring: '50000.00',
      total: '300000.00',
    });
  });

  it('REQ-SPKD-007 the attachments print as text and the model has no photo, odometer or customer', async () => {
    const model = await buildSpkDocument(source(), catalog, tx, now);
    expect(model.steps[0]?.files).toEqual([
      { name: 'pad.jpg', type: 'Repair_Photo', uploadedBy: 'Joko', at: '2026-12-09T01:20:00.000Z' },
    ]);
    const json = JSON.stringify(model);
    for (const absent of ['odometer', 'vin', 'brand', 'model', 'axles', 'tyres', 'customer']) {
      expect(json).not.toContain(absent);
    }
    expect(json).not.toContain('data:image');
  });

  it('DEC-172 a Completed SPK is final; the live model is not final', async () => {
    const live = await buildSpkDocument(source(), catalog, tx, now);
    expect(live.head.notFinal).toBe(true);
    expect(live.checksum).toBeNull();
    const completed = await buildSpkDocument(
      source({
        spk: { ...source().spk, status: 'Completed' },
        completionApproval: {
          stage: 'Completion',
          action: 'Approve',
          by: { id: 4, name: 'Budi', role: 'Supervisor', nip: 'SPV01' },
          approverRole: 'Supervisor',
          at: new Date('2026-12-09T02:30:00Z'),
          selfApproved: false,
        },
      }),
      catalog,
      tx,
      now,
      'A'.repeat(64),
    );
    expect(completed.head.notFinal).toBe(false);
    expect(completed.checksum).toBe('A'.repeat(64));
  });
});
