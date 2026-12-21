import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defaultRolePermissions } from '@bmi/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { testPool } from '../harness/database.js';
import { insertLinearWorkflowEdges } from '../harness/workflow.js';
import { insertAccount } from '../iam/auth-harness.js';
import { codelessRow, insertModuleRow, insertVehicle } from '../harness/modules.js';

/** The value a test needs; a missing one is a test failure. */
const fail = (): never => {
  throw new Error('A value the test needs is missing.');
};

// TASK-204 (DEC-152, DEC-153): migration 0017 seeds step.correct_time and writes the Open event of
// every step that opened before the step time log existed.

const MIGRATION = fileURLToPath(new URL('../../../migrations/0017_step_time.sql', import.meta.url));

function section(name: string): string {
  const text = readFileSync(MIGRATION, 'utf8');
  const start = text.indexOf(`-- ${name}:start`);
  const end = text.indexOf(`-- ${name}:end`);
  if (start < 0 || end < 0) throw new Error(`${name} markers missing in migration 0017`);
  return text.slice(start, end);
}

const OPENED = new Date('2026-11-04T03:40:00Z');

/** One SPK written while Draft (DEC-145), with an Open step, a Locked step, then made Active. */
async function spkWithSteps(createdBy: number, withOpenEvent: boolean): Promise<number[]> {
  const vehicleId = await insertVehicle();
  const { rows } = await testPool().query<{ id: string }>(
    `INSERT INTO spks (spk_number, vehicle_id, title, category, request_source, description, status, created_by)
     VALUES ('SPK-0017-' || $2::text, $1, 'Backfill', 'Corrective', 'Manual_Planner', 'Uji.', 'Draft', $3)
     RETURNING id`,
    [vehicleId, `${withOpenEvent ? 'E' : 'N'}${vehicleId}`, createdBy],
  );
  const spkId = Number(rows[0]?.id);
  const ids: number[] = [];
  for (const [index, status] of ['Open', 'Locked'].entries()) {
    const { rows: step } = await testPool().query<{ id: string }>(
      `INSERT INTO spk_assignments (spk_id, sequence_no, module, executor_roles, verifier_role, status, opened_at)
       VALUES ($1, $2, 'M0017', '{Mechanic}', 'Planner', $3, $4) RETURNING id`,
      [spkId, index + 1, status, status === 'Open' ? OPENED : null],
    );
    ids.push(Number(step[0]?.id));
  }
  if (withOpenEvent) {
    await testPool().query(
      `INSERT INTO step_time_events (assignment_id, attempt_no, event, at) VALUES ($1, 1, 'Open', $2)`,
      [ids[0], OPENED],
    );
  }
  await insertLinearWorkflowEdges(spkId);
  await testPool().query(`UPDATE spks SET status = 'Active' WHERE id = $1`, [spkId]);
  return ids;
}

const openEvents = async (stepId: number) =>
  (
    await testPool().query<{
      attempt_no: number;
      at: Date;
      recorded_at: Date;
      actor_id: string | null;
    }>(
      `SELECT attempt_no, at, recorded_at, actor_id FROM step_time_events
       WHERE assignment_id = $1 AND event = 'Open'`,
      [stepId],
    )
  ).rows;

describe('migration 0017 step time', () => {
  let planner: number;

  beforeEach(async () => {
    await insertModuleRow(codelessRow('M0017', 'Backfill step'));
    planner = (await insertAccount({ role: 'Planner' })).id;
  });

  it('DEC-153 migration 0017 writes the Open event of a step opened before it', async () => {
    const [open, locked] = await spkWithSteps(planner, false);
    await testPool().query(section('backfill'));
    const events = await openEvents(open ?? fail());
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ attempt_no: 1, actor_id: null });
    expect(events[0]?.at.toISOString()).toBe(OPENED.toISOString());
    expect(events[0]?.recorded_at.toISOString()).toBe(OPENED.toISOString());
    expect(await openEvents(locked ?? fail())).toHaveLength(0);
  });

  it('DEC-153 migration 0017 leaves a step that already has its Open event', async () => {
    const [open] = await spkWithSteps(planner, true);
    await testPool().query(section('backfill'));
    expect(await openEvents(open ?? fail())).toHaveLength(1);
  });

  it('DEC-152 migration 0017 seeds step.correct_time as the 2.2 default', async () => {
    await testPool().query(section('permissions'));
    const { rows } = await testPool().query<{ role: string; allowed: boolean; is_locked: boolean }>(
      `SELECT role, allowed, is_locked FROM role_permissions WHERE permission_code = 'step.correct_time'
       ORDER BY role`,
    );
    const expected = defaultRolePermissions()
      .filter((row) => row.permissionCode === 'step.correct_time')
      .map((row) => ({ role: row.role, allowed: row.allowed, is_locked: row.isLocked }))
      .sort((a, b) => a.role.localeCompare(b.role));
    expect(rows.map((row) => ({ ...row })).sort((a, b) => a.role.localeCompare(b.role))).toEqual(
      expected,
    );
  });
});
