import { beforeAll, describe, expect, it } from 'vitest';
import { DrizzleUnitOfWork } from '../../../src/infra/db/unit-of-work.js';
import { approvalGateways } from '../../../src/infra/db/approval-gateways.js';
import { ConcurrentUpdateError } from '../../../src/ports/errors.js';
import { testPool } from '../harness/database.js';
import { insertLinearWorkflowEdges } from '../harness/workflow.js';
import { insertPart } from '../harness/parts.js';
import { insertAccount } from '../iam/auth-harness.js';
import { codelessRow, insertModuleRow, insertVehicle } from '../harness/modules.js';

// TASK-210 (specs/design.md 5.34, DEC-166, DEC-167): the completion gateways on real PostgreSQL:
// the parts lines, the evidence, the review in any status, the guarded writes and the cancel clear.

const AT = new Date('2026-12-07T03:00:00Z');
const OPENED = new Date('2026-12-06T02:00:00Z');

let vehicleId = 0;
let plannerId = 0;
let mechanicId = 0;
let sequence = 0;

const uow = new DrizzleUnitOfWork(testPool(), approvalGateways);

interface Fixture {
  spkId: number;
  stepIds: number[];
  version: number;
}

/**
 * An SPK written while Draft (the freeze trigger, DEC-145), then moved to `status`; every step takes
 * the given status (Verified by default), and the completion request is set with the status.
 */
async function insertSpk(
  status = 'Pending_Verification',
  stepStatuses: readonly string[] = ['Verified', 'Verified'],
  requestedAt: Date | null = null,
): Promise<Fixture> {
  sequence += 1;
  const { rows } = await testPool().query<{ id: string }>(
    `INSERT INTO spks (spk_number, vehicle_id, title, category, request_source, description, status,
       created_by)
     VALUES ($1, $2, 'Complete me', 'Corrective', 'Manual_Planner', 'Uji lengkap.', 'Draft', $3)
     RETURNING id`,
    [`SPK-CMP-${process.pid}-${sequence}`, vehicleId, plannerId],
  );
  const spkId = Number(rows[0]?.id);
  const stepIds: number[] = [];
  for (const [index, stepStatus] of stepStatuses.entries()) {
    const { rows: step } = await testPool().query<{ id: string }>(
      `INSERT INTO spk_assignments (spk_id, sequence_no, module, executor_roles, verifier_role,
         status, opened_at, submitted_at, executed_by, verified_by, verified_at)
       VALUES ($1, $2, 'Dummy', '{Mechanic}', 'Planner', $3, $4, $4, $5, $6, $4) RETURNING id`,
      [spkId, index + 1, stepStatus, OPENED, mechanicId, plannerId],
    );
    stepIds.push(Number(step[0]?.id));
  }
  await insertLinearWorkflowEdges(spkId);
  const { rows: updated } = await testPool().query<{ version: number }>(
    `UPDATE spks SET status = $2, completion_requested_at = $3 WHERE id = $1 RETURNING version`,
    [spkId, status, requestedAt],
  );
  if (requestedAt) {
    await testPool().query(
      `INSERT INTO spk_approvals (spk_id, stage, action, acted_by, approver_role, acted_at)
       VALUES ($1, 'Completion', 'Request_Completion', $2, 'Planner', $3)`,
      [spkId, plannerId, requestedAt],
    );
  }
  return { spkId, stepIds, version: Number(updated[0]?.version ?? 1) };
}

const versionOf = async (spkId: number) =>
  Number(
    (await testPool().query<{ version: number }>('SELECT version FROM spks WHERE id = $1', [spkId]))
      .rows[0]?.version,
  );

beforeAll(async () => {
  await insertModuleRow(codelessRow('Dummy', 'Dummy step'));
  vehicleId = await insertVehicle();
  plannerId = (await insertAccount({ role: 'Planner' })).id;
  mechanicId = (await insertAccount({ role: 'Mechanic' })).id;
});

describe('DEC-167 the completion gateways', () => {
  it('DEC-167 completionLines reads the used parts with their source, money and step', async () => {
    const { spkId, stepIds } = await insertSpk();
    await insertPart('FILTER-1');
    await insertPart('DRYER-1');
    await testPool().query(
      `INSERT INTO spk_parts (spk_id, assignment_id, sku, part_name, for_step, planned_qty, qty, unit_price)
       VALUES ($1, $2, 'FILTER-1', 'Oil filter', 'Stock', 1, 1, 85000),
              ($1, $2, 'DRYER-1', 'Air dryer', 'Part_Purchase', 0, 2, 611000)`,
      [spkId, stepIds[0]],
    );
    const lines = await uow.run(({ approvals }) => approvals.completionLines(spkId));
    expect(lines).toEqual([
      {
        item: 'Oil filter',
        source: 'Warehouse',
        quantity: '1',
        unit: null,
        price: '85000.0000',
        total: '85000.00',
        step: 'Dummy step',
      },
      {
        item: 'Air dryer',
        source: 'Part Purchase',
        quantity: '2',
        unit: null,
        price: '611000.0000',
        total: '1222000.00',
        step: 'Dummy step',
      },
    ]);
  });

  it('DEC-177 completionLines prints a fraction with a comma', async () => {
    const { spkId, stepIds } = await insertSpk();
    await insertPart('OIL-1');
    await testPool().query(
      `INSERT INTO spk_parts (spk_id, assignment_id, sku, part_name, planned_qty, qty, unit_price)
       VALUES ($1, $2, 'OIL-1', 'Engine oil', 3, 2.5, 40000)`,
      [spkId, stepIds[0]],
    );
    const lines = await uow.run(({ approvals }) => approvals.completionLines(spkId));
    expect(lines).toMatchObject([{ quantity: '2,5', total: '100000.00' }]);
  });

  it('DEC-167 completionEvidence reads the files of a step by slot', async () => {
    const { spkId, stepIds } = await insertSpk();
    await testPool().query(
      `INSERT INTO stored_files (storage_key, profile, mime_type, status, uploaded_by, attached_at, sha256)
       VALUES ($1, 'Photo', 'image/jpeg', 'Ready', $2, $3, $4)`,
      [`cmp-${process.pid}-evidence`, plannerId, AT, 'a'.repeat(64)],
    );
    await testPool().query(
      `INSERT INTO spk_attachments (spk_id, assignment_id, attachment_type, file_url, uploaded_by)
       VALUES ($1, $2, 'Repair_Photo', $3, $4)`,
      [spkId, stepIds[0], `cmp-${process.pid}-evidence`, plannerId],
    );
    const evidence = await uow.run(({ approvals }) => approvals.completionEvidence(spkId));
    expect(evidence).toHaveLength(1);
    expect(evidence[0]).toMatchObject({ sequenceNo: 1, name: 'Dummy step', slot: 'Repair_Photo' });
  });

  it('DEC-167 completionReview reads the SPK in any status, so a decided completion opens', async () => {
    const { spkId } = await insertSpk('Completed', ['Verified'], AT);
    const row = await uow.run(({ approvals }) => approvals.completionReview(spkId));
    expect(row?.status).toBe('Completed');
    expect(row?.approvals.some((one) => one.action === 'Request_Completion')).toBe(true);
    expect(row?.approvals.find((one) => one.action === 'Request_Completion')?.actedById).toBe(
      plannerId,
    );
  });

  it('DEC-166 waitingCompletion lists only the SPKs whose completion waits', async () => {
    const waiting = await insertSpk('Pending_Verification', ['Verified'], AT);
    const notRequested = await insertSpk('Pending_Verification', ['Verified'], null);
    const waitingIds = (await uow.run(({ approvals }) => approvals.waitingCompletion({}))).map(
      (row) => row.id,
    );
    expect(waitingIds).toContain(waiting.spkId);
    expect(waitingIds).not.toContain(notRequested.spkId);
  });

  it('NFR-03 complete and rejectCompletion refuse a changed version', async () => {
    const { spkId, version } = await insertSpk('Pending_Verification', ['Verified'], AT);
    await testPool().query('UPDATE spks SET version = version + 1 WHERE id = $1', [spkId]);
    await expect(
      uow.run(({ spks }) => spks.complete(spkId, version, { by: plannerId, at: AT })),
    ).rejects.toBeInstanceOf(ConcurrentUpdateError);
    await expect(
      uow.run(({ spks }) => spks.rejectCompletion(spkId, version)),
    ).rejects.toBeInstanceOf(ConcurrentUpdateError);
  });

  it('DEC-167 complete and rejectCompletion require Pending_Verification', async () => {
    const { spkId } = await insertSpk('In_Progress', ['Open'], null);
    const version = await versionOf(spkId);
    await expect(
      uow.run(({ spks }) => spks.complete(spkId, version, { by: plannerId, at: AT })),
    ).rejects.toBeInstanceOf(ConcurrentUpdateError);
    await expect(
      uow.run(({ spks }) => spks.rejectCompletion(spkId, version)),
    ).rejects.toBeInstanceOf(ConcurrentUpdateError);
  });

  it('DEC-167 an approver cancel clears the completion request (T15)', async () => {
    const { spkId } = await insertSpk('Pending_Verification', ['Verified'], AT);
    const version = await versionOf(spkId);
    await uow.run(({ spks }) =>
      spks.cancel(spkId, version, { reason: 'Cancelled by QA', by: plannerId }),
    );
    const row = await uow.run(({ spks }) => spks.findById(spkId));
    expect(row?.status).toBe('Cancelled');
    expect(row?.completionRequestedAt).toBeNull();
  });

  it('T13 the gateway reads completion_requested_at', async () => {
    const { spkId } = await insertSpk('Pending_Verification', ['Verified'], AT);
    const row = await uow.run(({ spks }) => spks.findById(spkId));
    expect(row?.completionRequestedAt).toEqual(AT);
  });
});
