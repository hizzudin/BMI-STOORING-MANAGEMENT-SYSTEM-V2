import type { PermissionCode, SpkDocumentV2 } from '@bmi/shared';
import type { Actor } from '../../../src/core/iam/actions.js';
import { SpkDocumentService } from '../../../src/core/spk/spk-document-service.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testPool } from '../harness/database.js';
import { FakeClock } from '../harness/fake-clock.js';
import {
  insertModuleRow,
  insertSpkWithSteps,
  insertVehicle,
  startEngineApp,
  startStep,
  submitStep,
  testModule,
  type EngineApp,
} from '../harness/modules.js';
import { insertPart } from '../harness/parts.js';

/**
 * TASK-212 (specs/design.md 5.36, DEC-171, DEC-172, REQ-SPKD-002/003/005/007, AC-REG-003): the
 * document read model against the real rows, including a newly registered module's completion rows.
 */

const rowsModule = testModule(
  'Doc_Rows_Module',
  {
    documentRows: () => Promise.resolve([{ label: 'Measured value', value: '12 mm' }]),
  },
  { completionSection: { rows: [{ label: 'Measured value', value: '12 mm' }] } },
);

const composerModule = testModule(
  'Doc_Composer_Module',
  {},
  {
    creationSchema: {
      required: true,
      lists: [],
      fields: [
        { key: 'what', label: 'Work to do', type: 'text', required: false },
        { key: 'note', label: 'Note', type: 'text', required: false },
      ],
    },
  },
);

const clock = FakeClock.atWib('2026-12-09 11:00');
let engine: EngineApp;
let service: SpkDocumentService;
let plannerId = 0;
let mechanicId = 0;
let supervisorId = 0;
let vehicleId = 0;
let sequence = 0;

const actor = (
  id: number,
  role: Actor['user']['role'],
  capabilities: readonly PermissionCode[],
): Actor => ({
  user: { id, name: 'Actor', email: `actor${id}@bmi.test`, role, mustChangePassword: false },
  capabilities: new Set(capabilities),
  systemMode: 'Live',
});

const planner = () => actor(plannerId, 'Planner', ['spk.view']);

async function activeSpk(): Promise<{ spkId: number; stepId: number }> {
  sequence += 1;
  const { spkId, stepIds } = await insertSpkWithSteps(
    vehicleId,
    plannerId,
    ['Doc_Rows_Module'],
    'Active',
    ['Mechanic'],
  );
  return { spkId, stepId: stepIds[0] ?? 0 };
}

beforeAll(async () => {
  await insertModuleRow(rowsModule.contract.row);
  await insertModuleRow(composerModule.contract.row);
  engine = await startEngineApp([rowsModule, composerModule], clock);
  plannerId = await engine.account('planner', 'Planner');
  mechanicId = await engine.account('mechanic', 'Mechanic');
  supervisorId = await engine.account('supervisor', 'Supervisor');
  vehicleId = await insertVehicle();
  service = engine.app.get(SpkDocumentService);
});

afterAll(async () => {
  await engine.app.close();
});

describe('TASK-212 SPK document read (REQ-SPKD-002, REQ-SPKD-003, DEC-171)', () => {
  it('AC-REG-003 a newly registered module row appears in the document with no engine change', async () => {
    const { spkId } = await activeSpk();
    const view = await service.document(planner(), spkId, clock.now());
    expect(view.notFinal).toBe(true);
    expect(view.checksum).toBeNull();
    expect(view.allowedActions).toEqual(['download']);
    expect(view.html).toContain('Measured value');
    expect(view.html).toContain('12 mm');
    expect(view.html).toContain('STEP ASSIGNMENT');
    expect(view.html).toContain('<h2 class="spk-section-h">APPROVAL</h2>');
    const rowIndex = view.html.indexOf('Measured value');
    expect(rowIndex).toBeGreaterThan(view.html.indexOf('STEP ASSIGNMENT'));
    expect(rowIndex).toBeLessThan(view.html.indexOf('<h2 class="spk-section-h">APPROVAL</h2>'));
  });

  it('REQ-SPKD-002 the head, vehicle, creator with NIP and the not-final mark print', async () => {
    const { spkId } = await activeSpk();
    const { rows } = await testPool().query<{ spk_number: string }>(
      'SELECT spk_number FROM spks WHERE id = $1',
      [spkId],
    );
    const number = rows[0]?.spk_number ?? '';
    const view = await service.document(planner(), spkId, clock.now());
    expect(view.html).toContain(number);
    expect(view.html).toContain('B 1001 RG');
    expect(view.html).toContain('Tractor head');
    expect(view.html).toContain('NOT FINAL');
    expect(view.html).toContain('NIP NIP');
  });

  it('REQ-SPKD-003 the creation cap sits in the bottom approval block and the completion cap is empty', async () => {
    const { spkId } = await activeSpk();
    await testPool().query(
      `INSERT INTO spk_approvals (spk_id, stage, action, acted_by, approver_role, acted_at)
       VALUES ($1, 'Creation', 'Approve', $2, 'Supervisor', $3)`,
      [spkId, supervisorId, new Date('2026-12-09T02:00:00Z')],
    );
    const view = await service.document(planner(), spkId, clock.now());
    expect(view.html).toContain('APPROVED');
    expect(view.html).toContain('Creation');
    expect(view.html).toContain('— (not requested yet)');
    const approval = view.html.indexOf('<h2 class="spk-section-h">APPROVAL</h2>');
    expect(approval).toBeGreaterThan(-1);
    expect(view.html.indexOf('Creation · SPK-')).toBeGreaterThan(approval);
    expect(view.html).not.toContain('CREATION APPROVAL');
  });

  it('DEC-171 the cost table prints the Stock line, the stooring fee and the four totals', async () => {
    const { spkId, stepId } = await activeSpk();
    await testPool().query(
      `UPDATE spks SET parts_cost = '250000.00', labor_cost = '0', document_cost = '0',
         stooring_cost = '50000.00' WHERE id = $1`,
      [spkId],
    );
    await testPool().query(`UPDATE spk_assignments SET stooring_fee = '50000.00' WHERE id = $1`, [
      stepId,
    ]);
    await insertPart('BP-1');
    await testPool().query(
      `INSERT INTO spk_parts (spk_id, assignment_id, sku, part_name, qty, unit_price)
       VALUES ($1, $2, 'BP-1', 'Brake pad', 2, 125000)`,
      [spkId, stepId],
    );
    const view = await service.document(planner(), spkId, clock.now());
    expect(view.html).toContain('Rp 250.000');
    expect(view.html).toContain('Rp 50.000');
    expect(view.html).toContain('Rp 300.000');
    expect(view.model.costs.total).toBe('300000.00');
    expect(view.model.steps[0]?.costs).toMatchObject({
      parts: '250000.00',
      stooring: '50000.00',
      total: '300000.00',
    });
    // DEC-173/DEC-174 [B3]: the actual part line prints in the step assignment, without a price.
    const model = view.model as SpkDocumentV2;
    expect(model.steps[0]?.parts).toEqual([{ name: 'Brake pad', qty: '2' }]);
    // I4/DEC-174 [S1]: the stooring area is `—` beside the fee until TASK-405 reads its rate.
    expect(view.html).toContain('Doc_Rows_Module step · —');
    const stepAssignment = view.html
      .slice(
        view.html.indexOf('<h2 class="spk-section-h">STEP ASSIGNMENT</h2>'),
        view.html.indexOf('<h2 class="spk-section-h">COST</h2>'),
      )
      .replace(/<img[^>]*>/g, '');
    expect(stepAssignment).toContain('Brake pad × 2');
    expect(stepAssignment).not.toContain('Rp');
  });

  it('DEC-177 a fraction prints with a comma, a whole quantity as before', async () => {
    const { spkId, stepIds } = await insertSpkWithSteps(vehicleId, plannerId, ['Doc_Rows_Module']);
    await insertPart('OIL-1');
    await testPool().query(
      `INSERT INTO spk_parts (spk_id, assignment_id, sku, part_name, qty, unit_price)
       VALUES ($1, $2, 'OIL-1', 'Engine oil', 2.5, 40000), ($1, $2, 'OIL-1', 'Grease', 1000, 1)`,
      [spkId, stepIds[0]],
    );
    const view = await service.document(planner(), spkId, clock.now());
    expect((view.model as SpkDocumentV2).steps[0]?.parts).toEqual([
      { name: 'Engine oil', qty: '2,5' },
      { name: 'Grease', qty: '1000' },
    ]);
    expect(view.model.steps[0]?.costs.parts).toBe('101000.00');
  });

  it('DEC-174 [B3][B4][I7] the source builds work, notes, pauses and the first action from the real rows', async () => {
    const openedAt = new Date('2026-12-09T01:00:00Z');
    const { spkId, stepIds } = await insertSpkWithSteps(
      vehicleId,
      plannerId,
      ['Doc_Composer_Module'],
      'Active',
      ['Mechanic'],
      {
        options: { hidden: 'never printed' },
        details: { what: 'Replace the front pads', note: 'Front axle' },
      },
      openedAt,
    );
    const stepId = stepIds[0] ?? 0;
    await testPool().query(
      `INSERT INTO step_time_events (assignment_id, attempt_no, event, at, recorded_at, pause_reason, note)
       VALUES ($1, 1, 'Pause', $2, $2, 'Waiting_Vehicle', 'Waiting for the vehicle')`,
      [stepId, new Date('2026-12-09T01:05:00Z')],
    );
    await testPool().query(
      `INSERT INTO step_time_events (assignment_id, attempt_no, event, at, recorded_at, note)
       VALUES ($1, 1, 'Return', $2, $2, 'Back to the workshop')`,
      [stepId, new Date('2026-12-09T01:10:00Z')],
    );
    await testPool().query(
      `INSERT INTO spk_attachments
         (spk_id, assignment_id, attachment_type, file_url, file_name, uploaded_by, created_at)
       VALUES ($1, $2, 'Repair_Photo', 'spk/doc/pad.jpg', 'pad.jpg', $3, $4)`,
      [spkId, stepId, mechanicId, new Date('2026-12-09T01:04:00Z')],
    );
    await insertPart('BP-1');
    await testPool().query(
      `INSERT INTO spk_parts
         (spk_id, assignment_id, sku, part_name, qty, unit_price, created_at)
       VALUES ($1, $2, 'BP-1', 'Brake pad', 2, 125000, $3)`,
      [spkId, stepId, new Date('2026-12-09T01:06:00Z')],
    );
    const view = await service.document(planner(), spkId, clock.now());
    const model = view.model as SpkDocumentV2;
    const step = model.steps[0];
    // B3: only the creation-schema labels with the `details` values; `options` never prints.
    expect(step?.work).toEqual([
      { label: 'Work to do', value: 'Replace the front pads' },
      { label: 'Note', value: 'Front axle' },
    ]);
    expect(view.html).not.toContain('never printed');
    // The pause/return notes and the pause reason come from the step time events.
    expect(step?.notes).toEqual(['Waiting for the vehicle', 'Back to the workshop']);
    expect(step?.pauses).toEqual([
      {
        at: '2026-12-09T01:05:00.000Z',
        reason: 'Waiting_Vehicle',
        note: 'Waiting for the vehicle',
      },
    ]);
    // B4: the first action is the earliest real signal (the attachment), never a fabricated start.
    expect(step?.firstActionAt).toBe('2026-12-09T01:04:00.000Z');
    expect(step?.parts).toEqual([{ name: 'Brake pad', qty: '2' }]);
    expect(view.html).toContain(
      'Paused 2026-12-09 08:05:00 WIB: Waiting for the vehicle — Waiting for the vehicle',
    );
    // B1: a live document is version 2; the completion snapshot test proves the v2 freeze.
    expect(model.templateVersion).toBe(3);
  });

  it('DEC-171/DEC-173 a step with no part and no stooring line prints the honest zero total', async () => {
    const { spkId } = await activeSpk();
    const view = await service.document(planner(), spkId, clock.now());
    expect(view.model.steps[0]?.costs).toMatchObject({
      parts: null,
      services: null,
      stooring: null,
      document: null,
      total: '0',
    });
    expect(view.model.costs).toEqual({
      parts: null,
      services: null,
      stooring: null,
      document: null,
      total: '0.00',
    });
    expect(view.html).toContain('Total of this SPK');
    expect(view.html).not.toContain('Rp 250.000');
  });

  it('DEC-175 [I5] a requested completion prints its pending cap and wait, not "not requested yet"', async () => {
    const { spkId } = await activeSpk();
    await testPool().query(`UPDATE spks SET status = 'Pending_Approval' WHERE id = $1`, [spkId]);
    await testPool().query(
      `INSERT INTO spk_approvals (spk_id, stage, action, acted_by, approver_role, acted_at)
       VALUES ($1, 'Completion', 'Request_Completion', $2, 'Planner', $3)`,
      [spkId, plannerId, new Date('2026-12-09T03:00:00Z')],
    );
    const view = await service.document(planner(), spkId, clock.now());
    expect((view.model as SpkDocumentV2).completionRequestedAt).toBe('2026-12-09T03:00:00.000Z');
    expect(view.html).toContain('Completion requested · waiting for approval');
    expect(view.html).toContain('Waiting for approval 1:00:00');
    expect(view.html).not.toContain('— (not requested yet)');
  });

  it('REQ-SPKD-005 REQ-SPKD-007 a mobile submit prints the executor cap and the attachments as text', async () => {
    const { spkId, stepId } = await activeSpk();
    sequence += 1;
    await startStep(engine, 'mechanic', spkId, stepId, `doc-start-${sequence}`);
    await submitStep(engine, 'mechanic', spkId, stepId, `doc-submit-${sequence}`);
    await testPool().query(
      `INSERT INTO spk_attachments (spk_id, assignment_id, attachment_type, file_url, file_name, uploaded_by)
       VALUES ($1, $2, 'Repair_Photo', 'spk/doc/pad.jpg', 'pad.jpg', $3)`,
      [spkId, stepId, mechanicId],
    );
    const view = await service.document(planner(), spkId, clock.now());
    const step = view.model.steps[0];
    expect(step?.status).toBe('Submitted');
    expect(step?.executor).toMatchObject({
      action: 'EXECUTED',
      nip: step?.executor?.nip ?? null,
    });
    expect(step?.executor?.context).toMatch(/^Step 1 · SPK-/);
    expect(step?.executor?.nip).not.toBeNull();
    expect(step?.executor?.selfApproved).toBeUndefined();
    expect(step?.files).toEqual([
      {
        name: 'pad.jpg',
        type: 'Repair_Photo',
        uploadedBy: expect.any(String) as unknown as string,
        at: expect.any(String) as unknown as string,
      },
    ]);
    expect(view.html).toContain('pad.jpg');
    expect(view.html).toContain('Repair Photo');
    // The only images are the decorative BMI logo, never an attachment photo.
    for (const tag of view.html.match(/<img[^>]*>/g) ?? []) {
      expect(tag).toMatch(/class="spk-(logo|cap-logo)"/);
    }
    for (const absent of ['Odometer', 'VIN', 'Customer']) expect(view.html).not.toContain(absent);
  });

  it('REQ-SPKD-002 the view is refused without spk.view and a missing SPK is 404', async () => {
    const { spkId } = await activeSpk();
    await expect(
      service.document(actor(plannerId, 'Planner', []), spkId, clock.now()),
    ).rejects.toThrow('You do not have permission to do this.');
    await expect(service.document(planner(), 999_999_999, clock.now())).rejects.toThrow(
      'This SPK does not exist.',
    );
  });
});
