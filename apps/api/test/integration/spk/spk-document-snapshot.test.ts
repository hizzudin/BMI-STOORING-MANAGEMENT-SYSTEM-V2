import { SpkDocumentService } from '../../../src/core/spk/spk-document-service.js';
import { parseStoredDocument, type PermissionCode } from '@bmi/shared';
import { documentChecksum } from '../../../src/core/spk/spk-document-checksum.js';
import { documentFixture, insertStoredDocument } from './document-harness.js';
import type { Actor } from '../../../src/core/iam/actions.js';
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

/**
 * TASK-212 (DEC-172 [B2], TX-13, REQ-SPKD-003, REQ-SPKD-004, BR-10): the document freezes inside the
 * completion transaction, the Completed page reads the snapshot, a throw rolls the completion back,
 * and a later time correction does not rewrite the frozen artifact.
 */

const rowsModule = testModule(
  'Snapshot_Rows_Module',
  {
    documentRows: () => Promise.resolve([{ label: 'Measured value', value: '12 mm' }]),
  },
  { completionSection: { rows: [{ label: 'Measured value', value: '12 mm' }] } },
);

const failingModule = testModule(
  'Snapshot_Failing_Module',
  {
    documentRows: () => Promise.reject(new Error('The document rows failed.')),
  },
  { completionSection: { rows: [{ label: 'Never', value: 'printed' }] } },
);

const clock = FakeClock.atWib('2026-12-09 11:00');
let engine: EngineApp;
let service: SpkDocumentService;
let plannerId = 0;
let supervisorId = 0;
let vehicleId = 0;
let sequence = 0;

const actor = (id: number, role: Actor['user']['role']): Actor => ({
  user: { id, name: 'Actor', email: `actor${id}@bmi.test`, role, mustChangePassword: false },
  capabilities: new Set<PermissionCode>(['spk.view', 'spk.approve']),
  systemMode: 'Live',
});
const planner = () => actor(plannerId, 'Planner');

const post = (who: string, path: string, body: unknown, key: string): Promise<Response> =>
  fetch(`${engine.baseUrl}${path}`, {
    method: 'POST',
    headers: {
      ...engine.auth(who),
      'Content-Type': 'application/json',
      'Idempotency-Key': key,
    },
    body: JSON.stringify(body),
  });

const key = (label: string): string => {
  sequence += 1;
  return `snapshot-${label}-${sequence}`;
};

async function spkState(spkId: number): Promise<{ status: string; version: number }> {
  const { rows } = await testPool().query<{ status: string; version: number }>(
    'SELECT status, version FROM spks WHERE id = $1',
    [spkId],
  );
  return rows[0] ?? { status: '', version: 0 };
}

/** Submit, verify, request completion, approve; returns the SPK and the approve response. */
async function completeSpk(moduleCode: string): Promise<{
  spkId: number;
  approve: Response;
  version: number;
  approveKey: string;
}> {
  const { spkId, stepIds } = await insertSpkWithSteps(
    vehicleId,
    plannerId,
    [moduleCode],
    'Active',
    ['Mechanic'],
  );
  const stepId = stepIds[0] ?? 0;
  await startStep(engine, 'mechanic', spkId, stepId, key('start'));
  const submitted = await submitStep(engine, 'mechanic', spkId, stepId, key('submit'));
  expect(submitted.status).toBe(200);
  const verified = await post(
    'planner',
    `/spks/${spkId}/steps/${stepId}/verify`,
    {},
    key('verify'),
  );
  expect(verified.status).toBe(200);
  const waiting = await spkState(spkId);
  expect(waiting.status).toBe('Pending_Verification');
  const requested = await post(
    'planner',
    `/spks/${spkId}/request-completion`,
    { version: waiting.version },
    key('request'),
  );
  expect(requested.status).toBe(200);
  const ready = await spkState(spkId);
  const approveKey = key('approve');
  const approve = await post(
    'supervisor',
    `/approvals/spk/${spkId}/completion/approve`,
    { version: ready.version },
    approveKey,
  );
  return { spkId, approve, version: ready.version, approveKey };
}

beforeAll(async () => {
  await insertModuleRow(rowsModule.contract.row);
  await insertModuleRow(failingModule.contract.row);
  engine = await startEngineApp([rowsModule, failingModule], clock);
  plannerId = await engine.account('planner', 'Planner');
  await engine.account('mechanic', 'Mechanic');
  supervisorId = await engine.account('supervisor', 'Supervisor');
  vehicleId = await insertVehicle();
  service = engine.app.get(SpkDocumentService);
});

afterAll(async () => {
  await engine.app.close();
});

describe('TASK-212 SPK document snapshot (DEC-172, TX-13)', () => {
  it('DEC-172 the completion transaction writes the snapshot, version, checksum and frozen time', async () => {
    const { spkId, approve } = await completeSpk('Snapshot_Rows_Module');
    expect(approve.status).toBe(200);
    expect((await spkState(spkId)).status).toBe('Completed');
    const { rows } = await testPool().query<{
      snapshot: {
        head: { status: string; notFinal: boolean };
        checksum: string;
        completionCap: { action: string; context: string } | null;
        templateVersion: number;
        steps: { title: string }[];
        workflowDecisions: unknown[];
      };
      template_version: number;
      checksum: string;
      frozen_at: Date;
      pdf_key: string | null;
    }>(
      'SELECT snapshot, template_version, checksum, frozen_at, pdf_key FROM spk_documents WHERE spk_id = $1',
      [spkId],
    );
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row?.template_version).toBe(3);
    expect(row?.pdf_key).toBeNull();
    expect(row?.snapshot.head).toMatchObject({ status: 'Completed', notFinal: false });
    expect(row?.snapshot.checksum).toBe(row?.checksum);
    expect(row?.snapshot.templateVersion).toBe(3);
    expect(row?.snapshot.steps.every((step) => step.title.length > 0)).toBe(true);
    expect(row?.snapshot.workflowDecisions).toEqual([]);
    expect(row?.checksum).toMatch(/^[0-9a-f]{64}$/);
    // I5/DEC-174 [B1]: the stored JSONB round-trip still hashes to the stored checksum, by version.
    expect(documentChecksum(parseStoredDocument(row?.snapshot, 3), 3)).toBe(row?.checksum);
    expect(new Date(row?.frozen_at ?? 0).toISOString()).toBe(clock.now().toISOString());
    expect(row?.snapshot.completionCap).toMatchObject({
      action: 'APPROVED',
    });
    expect(row?.snapshot.completionCap?.context).toMatch(/^Completion · SPK-/);
    expect(JSON.stringify(row?.snapshot)).toContain('Measured value');
  });

  it('DEC-174 [B1] a stored v1 snapshot still renders the v1 layout with its stable checksum', async () => {
    const { spkId } = await insertSpkWithSteps(
      vehicleId,
      plannerId,
      ['Snapshot_Rows_Module'],
      'Completed',
    );
    const checksum = await insertStoredDocument(
      spkId,
      await documentFixture('normal'),
      clock.now(),
      1,
    );
    const view = await service.document(planner(), spkId, clock.now());
    expect(view.templateVersion).toBe(1);
    expect(view.checksum).toBe(checksum);
    expect(view.html).toContain('EXECUTION TIME');
    expect(view.html).toContain('Template v1');
    expect(view.html).not.toContain('<h2 class="spk-section-h">STEP ASSIGNMENT</h2>');
  });

  it('REQ-SPKD-003 the Completed document reads the snapshot, not the live rows', async () => {
    const { spkId } = await completeSpk('Snapshot_Rows_Module');
    const view = await service.document(planner(), spkId, clock.now());
    expect(view.notFinal).toBe(false);
    expect(view.checksum).toMatch(/^[0-9a-f]{64}$/);
    expect(view.html).toContain(view.checksum?.slice(0, 8).toUpperCase() ?? 'x');
    expect(view.html).toContain('COMPLETED');
    expect(view.html).not.toContain('NOT FINAL');
    // A later direct change of the live row must not reach the Completed document.
    await testPool().query(`UPDATE spks SET title = 'Changed after completion' WHERE id = $1`, [
      spkId,
    ]);
    const again = await service.document(planner(), spkId, clock.now());
    expect(again.checksum).toBe(view.checksum);
    expect(again.html).not.toContain('Changed after completion');
  });

  it('REQ-SPKD-004 a later time correction does not rewrite the frozen document', async () => {
    const { spkId } = await completeSpk('Snapshot_Rows_Module');
    const before = await testPool().query<{ snapshot: unknown; checksum: string; frozen_at: Date }>(
      'SELECT snapshot, checksum, frozen_at FROM spk_documents WHERE spk_id = $1',
      [spkId],
    );
    const { rows: events } = await testPool().query<{ id: string; at: Date }>(
      `SELECT e.id, e.at FROM step_time_events e
       JOIN spk_assignments a ON a.id = e.assignment_id
       WHERE a.spk_id = $1 AND e.event = 'Start' ORDER BY e.id LIMIT 1`,
      [spkId],
    );
    const event = events[0];
    expect(event).toBeDefined();
    await testPool().query(
      `INSERT INTO step_time_corrections (event_id, old_at, new_at, reason, corrected_by, corrected_at)
       VALUES ($1, $2, $3, 'Correction after completion', $4, now())`,
      [event?.id, event?.at, new Date((event?.at ?? new Date()).getTime() - 60_000), supervisorId],
    );
    const after = await testPool().query<{ snapshot: unknown; checksum: string; frozen_at: Date }>(
      'SELECT snapshot, checksum, frozen_at FROM spk_documents WHERE spk_id = $1',
      [spkId],
    );
    expect(after.rows[0]).toEqual(before.rows[0]);
    const view = await service.document(planner(), spkId, clock.now());
    expect(view.checksum).toBe(before.rows[0]?.checksum);
  });

  it('DEC-172 the completion approval replay keeps one row', async () => {
    const { spkId, approve, version, approveKey } = await completeSpk('Snapshot_Rows_Module');
    expect(approve.status).toBe(200);
    const replay = await post(
      'supervisor',
      `/approvals/spk/${spkId}/completion/approve`,
      { version },
      approveKey,
    );
    expect(replay.status).toBe(200);
    const count = await testPool().query<{ n: number }>(
      'SELECT count(*)::int AS n FROM spk_documents WHERE spk_id = $1',
      [spkId],
    );
    expect(count.rows[0]?.n).toBe(1);
  });

  it('I4 a Completed SPK without its frozen row is refused, never rendered live', async () => {
    const { spkId } = await insertSpkWithSteps(
      vehicleId,
      plannerId,
      ['Snapshot_Rows_Module'],
      'Completed',
    );
    await expect(service.document(planner(), spkId, clock.now())).rejects.toThrow(
      'This completed SPK has no frozen document.',
    );
    const { rows } = await testPool().query('SELECT 1 FROM spk_documents WHERE spk_id = $1', [
      spkId,
    ]);
    expect(rows).toHaveLength(0);
  });

  it('DEC-172 a throw in the document freeze rolls the completion back', async () => {
    const { spkId, approve } = await completeSpk('Snapshot_Failing_Module');
    expect(approve.status).toBe(500);
    expect((await spkState(spkId)).status).toBe('Pending_Verification');
    const documents = await testPool().query<{ n: number }>(
      'SELECT count(*)::int AS n FROM spk_documents WHERE spk_id = $1',
      [spkId],
    );
    expect(documents.rows[0]?.n).toBe(0);
  });
});
