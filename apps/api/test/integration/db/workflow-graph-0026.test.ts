import { beforeAll, describe, expect, it } from 'vitest';
import { testPool } from '../harness/database.js';
import { inSchemaBefore, runMigrationFile } from '../harness/old-schema.js';
import { insertAccount } from '../iam/auth-harness.js';

// TASK-318 (DEC-183, DEC-198): migration 0026 adds the graph without touching the enums, backfills
// every existing plan into a linear chain before the freeze triggers, and protects final rows.

const query = (sql: string, params: unknown[] = []) => testPool().query(sql, params);
let userId = 0;
let vehicleId = 0;
let run = 0;

async function insertSpk(status = 'Draft'): Promise<number> {
  run += 1;
  const { rows } = await query(
    `INSERT INTO spks (spk_number, vehicle_id, title, category, request_source, description, status, created_by)
     VALUES ($1, $2, 'Workflow check', 'Corrective', 'Manual_Planner', '', $3, $4) RETURNING id`,
    [`SPK-W${Date.now().toString(36)}${run}`, vehicleId, status, userId],
  );
  return Number(rows[0]?.id);
}

async function addStep(
  spkId: number,
  sequenceNo: number,
  status = 'Locked',
  openedAt: string | null = null,
): Promise<number> {
  const { rows } = await query(
    `INSERT INTO spk_assignments
       (spk_id, sequence_no, module, executor_roles, verifier_role, status, opened_at)
     VALUES ($1, $2, 'Dummy', '{Mechanic}', 'Planner', $3, $4) RETURNING id`,
    [spkId, sequenceNo, status, openedAt],
  );
  return Number(rows[0]?.id);
}

async function addEdge(
  spkId: number,
  fromKind: 'Step' | 'Gateway',
  fromId: number,
  toKind: 'Step' | 'Gateway',
  toId: number,
  branchKey: string | null = null,
): Promise<number> {
  const { rows } = await query(
    `INSERT INTO spk_workflow_edges (spk_id, from_kind, from_id, to_kind, to_id, branch_key)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [spkId, fromKind, fromId, toKind, toId, branchKey],
  );
  return Number(rows[0]?.id);
}

beforeAll(async () => {
  userId = (await insertAccount({ role: 'Planner' })).id;
  const tag = Date.now().toString(36).toUpperCase();
  const { rows: layout } = await query(
    `INSERT INTO chassis_layouts (code, name, definition, axle_count, tyre_count)
     VALUES ($1, $1, '{"frontDrawing":"None","spareCount":0,"axles":[{"role":"Steer","tyresPerSide":1}]}', 1, 2)
     RETURNING id`,
    [`LW_${tag}`],
  );
  const { rows: klass } = await query(
    `INSERT INTO vehicle_classes (code, name, default_chassis_layout_id) VALUES ($1, $1, $2) RETURNING id`,
    [`CW_${tag}`, layout[0]?.id],
  );
  const { rows: vehicle } = await query(
    `INSERT INTO vehicles (license_plate, vehicle_class_id, chassis_layout_id, current_odometer)
     VALUES ($1, $2, $3, 0) RETURNING id`,
    [`B W${tag}`, klass[0]?.id, layout[0]?.id],
  );
  vehicleId = Number(vehicle[0]?.id);
  await query(
    `INSERT INTO assignment_modules
       (code, name, ui_component, executor_roles, scope_rules, completion_section, cost_kind)
     VALUES ('Dummy', 'Dummy', 'DummyStep', '{Mechanic}', '{}', '{"rows":[]}', 'None')
     ON CONFLICT (code) DO NOTHING`,
  );
});

describe('REQ-ENG-018/019 migration 0026 workflow graph', () => {
  it('REQ-ENG-018/019 creates the columns and tables with their defaults, without a new enum', async () => {
    const spkId = await insertSpk();
    const stepId = await addStep(spkId, 1);
    const { rows: step } = await query(
      `SELECT title, instructions, next_unlock, join_mode, split_mode, split_decider_role, split_default_branch_key
       FROM spk_assignments WHERE id = $1`,
      [stepId],
    );
    expect(step[0]).toEqual({
      title: null,
      instructions: null,
      next_unlock: 'On_Submit',
      join_mode: 'AND',
      split_mode: 'AND',
      split_decider_role: null,
      split_default_branch_key: null,
    });
    const { rows: modules } = await query(
      `SELECT condition_fields FROM assignment_modules WHERE code = 'Dummy'`,
    );
    expect(modules[0]?.condition_fields).toEqual([]);
    const { rows: enums } = await query(
      `SELECT count(*)::int AS n FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
       WHERE n.nspname = 'public' AND t.typname IN
         ('workflow_node_kind_t','next_unlock_t','junction_mode_t','junction_kind_t','gateway_status_t','junction_decision_source_t')`,
    );
    expect(enums[0]?.n).toBe(6);
  });

  it('REQ-ENG-018 refuses self-edge, duplicate pair, duplicate branch key and invalid split config in the DB', async () => {
    const spkId = await insertSpk();
    const a = await addStep(spkId, 1);
    const b = await addStep(spkId, 2);
    const c = await addStep(spkId, 3);
    const d = await addStep(spkId, 4);
    await expect(addEdge(spkId, 'Step', a, 'Step', a)).rejects.toThrow(/check constraint/);
    await addEdge(spkId, 'Step', a, 'Step', b);
    await expect(addEdge(spkId, 'Step', a, 'Step', b)).rejects.toThrow(/duplicate key|unique/);
    await expect(addEdge(spkId, 'Step', a, 'Step', c, 'x')).resolves.toBeGreaterThan(0);
    await expect(addEdge(spkId, 'Step', a, 'Step', d, 'x')).rejects.toThrow(/duplicate key|unique/);
    await expect(
      query(
        `INSERT INTO spk_gateways (spk_id, kind, split_decider_role) VALUES ($1, 'And_Join', 'Planner')`,
        [spkId],
      ),
    ).rejects.toThrow(/check constraint/);
    await expect(
      query(`UPDATE spk_assignments SET split_decider_role = 'Planner' WHERE id = $1`, [a]),
    ).rejects.toThrow(/check constraint/);
    await expect(
      query(`UPDATE assignment_modules SET condition_fields = '{}' WHERE code = 'Dummy'`),
    ).rejects.toThrow(/check constraint/);
  });

  it('DEC-145/183 freezes plan changes after approval while letting runtime status and branch results change', async () => {
    const spkId = await insertSpk();
    const a = await addStep(spkId, 1);
    const b = await addStep(spkId, 2);
    const { rows: gateways } = await query(
      `INSERT INTO spk_gateways (spk_id, kind) VALUES ($1, 'And_Split') RETURNING id`,
      [spkId],
    );
    const gatewayId = Number(gateways[0]?.id);
    const edgeId = await addEdge(spkId, 'Step', a, 'Step', b);
    await query(`UPDATE spks SET status = 'Active' WHERE id = $1`, [spkId]);
    await expect(
      query(`UPDATE spk_assignments SET title = 'Changed' WHERE id = $1`, [a]),
    ).rejects.toThrow(/frozen/);
    await expect(
      query(`UPDATE spk_gateways SET kind = 'Or_Split' WHERE id = $1`, [gatewayId]),
    ).rejects.toThrow(/frozen/);
    await expect(
      query(`UPDATE spk_gateways SET status = 'Pending' WHERE id = $1`, [gatewayId]),
    ).resolves.toBeTruthy();
    await expect(
      query(`UPDATE spk_workflow_edges SET branch_key = 'changed' WHERE id = $1`, [edgeId]),
    ).rejects.toThrow(/frozen/);
    await expect(
      query(`UPDATE spk_workflow_edges SET active = true, condition_result = true WHERE id = $1`, [
        edgeId,
      ]),
    ).resolves.toBeTruthy();
    await expect(
      query(`INSERT INTO spk_gateways (spk_id, kind) VALUES ($1, 'Or_Join')`, [spkId]),
    ).rejects.toThrow(/frozen/);
    await expect(query(`DELETE FROM spk_workflow_edges WHERE id = $1`, [edgeId])).rejects.toThrow(
      /frozen/,
    );
  });

  it('DEC-198 allows one decision or one supersede per open row and refuses changes/deletes afterwards', async () => {
    const spkId = await insertSpk();
    const stepId = await addStep(spkId, 1);
    const secondStepId = await addStep(spkId, 2);
    const insertOpen = async (ownerId: number) => {
      const { rows } = await query(
        `INSERT INTO spk_junction_decisions
           (spk_id, owner_kind, owner_id, decider_role, condition_snapshot)
         VALUES ($1, 'Step', $2, 'Planner', '{"values":{},"missing":[]}') RETURNING id`,
        [spkId, ownerId],
      );
      return Number(rows[0]?.id);
    };
    const decisionId = await insertOpen(stepId);
    await expect(
      query(
        `UPDATE spk_junction_decisions SET condition_snapshot = '{"values":{"x":1},"missing":[]}' WHERE id = $1`,
        [decisionId],
      ),
    ).rejects.toThrow(/immutable/);
    await expect(
      query(
        `UPDATE spk_junction_decisions
         SET decision_source = 'Manual', decided_by = $2, decided_at = now(), active_branch_keys = '{a}'
         WHERE id = $1`,
        [decisionId, userId],
      ),
    ).resolves.toBeTruthy();
    await expect(
      query(`UPDATE spk_junction_decisions SET decision_source = 'Default' WHERE id = $1`, [
        decisionId,
      ]),
    ).rejects.toThrow(/final/);
    await expect(
      query(`DELETE FROM spk_junction_decisions WHERE id = $1`, [decisionId]),
    ).rejects.toThrow(/append-only/);
    const supersededId = await insertOpen(secondStepId);
    await expect(
      query(`UPDATE spk_junction_decisions SET superseded_at = now() WHERE id = $1`, [
        supersededId,
      ]),
    ).resolves.toBeTruthy();
    await expect(
      query(`UPDATE spk_junction_decisions SET superseded_at = now() WHERE id = $1`, [
        supersededId,
      ]),
    ).rejects.toThrow(/final/);
    await expect(insertOpen(secondStepId)).resolves.toBeGreaterThan(0);
  });

  it('BR-10 spk_workflow_events refuses UPDATE and DELETE', async () => {
    const spkId = await insertSpk();
    const stepId = await addStep(spkId, 1);
    const { rows } = await query(
      `INSERT INTO spk_workflow_events (spk_id, event, node_kind, node_id, detail)
       VALUES ($1, 'step_opened', 'Step', $2, '{"source":"Auto"}') RETURNING id`,
      [spkId, stepId],
    );
    const id = Number(rows[0]?.id);
    await expect(
      query(`UPDATE spk_workflow_events SET event = 'changed' WHERE id = $1`, [id]),
    ).rejects.toThrow(/append-only/);
    await expect(query(`DELETE FROM spk_workflow_events WHERE id = $1`, [id])).rejects.toThrow(
      /append-only/,
    );
  });
});

describe('REQ-ENG-018 migration 0026 on a database that holds rows', () => {
  it('REQ-019 backfills the linear chain in sequence order and keeps the already-opened state', async () => {
    await inSchemaBefore('0026', async (client) => {
      const tag = Date.now().toString(36).toUpperCase();
      const { rows: user } = await client.query(
        `INSERT INTO users (name, email, password_hash) VALUES ('Planner', $1, 'x') RETURNING id`,
        [`wf-${tag}@bmi.test`],
      );
      const userIdOld = Number(user[0]?.id);
      const { rows: layout } = await client.query(
        `INSERT INTO chassis_layouts (code, name, definition, axle_count, tyre_count)
         VALUES ($1, $1, '{}', 1, 2) RETURNING id`,
        [`L${tag}`],
      );
      const { rows: klass } = await client.query(
        `INSERT INTO vehicle_classes (code, name, default_chassis_layout_id) VALUES ($1, $1, $2) RETURNING id`,
        [`C${tag}`, layout[0]?.id],
      );
      const { rows: vehicle } = await client.query(
        `INSERT INTO vehicles (license_plate, vehicle_class_id, chassis_layout_id)
         VALUES ($1, $2, $3) RETURNING id`,
        [`B ${tag}`, klass[0]?.id, layout[0]?.id],
      );
      await client.query(
        `INSERT INTO assignment_modules
           (code, name, ui_component, executor_roles, scope_rules, completion_section, cost_kind)
         VALUES ('Dummy', 'Dummy', 'DummyStep', '{Mechanic}', '{}', '{"rows":[]}', 'None')`,
      );
      const addSpk = async (number: string, status: string) => {
        const { rows } = await client.query(
          `INSERT INTO spks
             (spk_number, vehicle_id, title, category, request_source, description, status, created_by)
           VALUES ($1, $2, 'Backfill', 'Corrective', 'Manual_Planner', '', $3, $4) RETURNING id`,
          [`SPK-${number}`, vehicle[0]?.id, status, userIdOld],
        );
        return Number(rows[0]?.id);
      };
      const addOldSteps = async (spkId: number, count: number) => {
        const ids: number[] = [];
        for (let n = 1; n <= count; n += 1) {
          const { rows } = await client.query(
            `INSERT INTO spk_assignments (spk_id, sequence_no, module, executor_roles, verifier_role)
             VALUES ($1, $2, 'Dummy', '{Mechanic}', 'Planner') RETURNING id`,
            [spkId, n],
          );
          ids.push(Number(rows[0]?.id));
        }
        return ids;
      };
      const draft = await addSpk('D', 'Draft');
      const draftSteps = await addOldSteps(draft, 3);
      const active = await addSpk('A', 'Draft');
      const activeSteps = await addOldSteps(active, 3);
      await client.query(
        `UPDATE spk_assignments SET status = 'Open', opened_at = '2026-12-20 01:00' WHERE id = $1`,
        [activeSteps[1]],
      );
      await client.query(`UPDATE spks SET status = 'In_Progress' WHERE id = $1`, [active]);
      await runMigrationFile(client, '0026_workflow_graph.sql');
      const { rows: edges } = await client.query(
        `SELECT spk_id, from_kind, from_id, to_kind, to_id, branch_key, condition, is_default, active, condition_result
         FROM spk_workflow_edges ORDER BY spk_id, from_id`,
      );
      expect(edges).toEqual([
        {
          spk_id: String(draft),
          from_kind: 'Step',
          from_id: String(draftSteps[0]),
          to_kind: 'Step',
          to_id: String(draftSteps[1]),
          branch_key: null,
          condition: null,
          is_default: false,
          active: null,
          condition_result: null,
        },
        {
          spk_id: String(draft),
          from_kind: 'Step',
          from_id: String(draftSteps[1]),
          to_kind: 'Step',
          to_id: String(draftSteps[2]),
          branch_key: null,
          condition: null,
          is_default: false,
          active: null,
          condition_result: null,
        },
        {
          spk_id: String(active),
          from_kind: 'Step',
          from_id: String(activeSteps[0]),
          to_kind: 'Step',
          to_id: String(activeSteps[1]),
          branch_key: null,
          condition: null,
          is_default: false,
          active: true,
          condition_result: null,
        },
        {
          spk_id: String(active),
          from_kind: 'Step',
          from_id: String(activeSteps[1]),
          to_kind: 'Step',
          to_id: String(activeSteps[2]),
          branch_key: null,
          condition: null,
          is_default: false,
          active: null,
          condition_result: null,
        },
      ]);
      const { rows: extras } = await client.query(
        `SELECT (SELECT count(*)::int FROM spk_gateways) AS gateways,
                (SELECT count(*)::int FROM spk_junction_decisions) AS decisions,
                (SELECT count(*)::int FROM spk_workflow_events) AS events`,
      );
      expect(extras[0]).toEqual({ gateways: 0, decisions: 0, events: 0 });
    });
  });
});

describe('DEC-205/DEC-206 trigger hardening (migration 0027)', () => {
  it('refuses moving Draft rows into a frozen SPK in one UPDATE', async () => {
    const draft = await insertSpk();
    const active = await insertSpk('Active');
    const s1 = await addStep(draft, 1);
    const s2 = await addStep(draft, 2);
    const edge = await addEdge(draft, 'Step', s1, 'Step', s2, null);
    const { rows: gateways } = await query(
      `INSERT INTO spk_gateways (spk_id, kind) VALUES ($1, 'And_Split') RETURNING id`,
      [draft],
    );
    const gate = Number(gateways[0]?.id);
    await expect(
      query(`UPDATE spk_assignments SET spk_id = $2, title = 'Moved' WHERE id = $1`, [s1, active]),
    ).rejects.toThrow(/frozen/);
    await expect(
      query(`UPDATE spk_gateways SET spk_id = $2, status = 'Done' WHERE id = $1`, [gate, active]),
    ).rejects.toThrow(/frozen/);
    await expect(
      query(`UPDATE spk_workflow_edges SET spk_id = $2, branch_key = 'x' WHERE id = $1`, [
        edge,
        active,
      ]),
    ).rejects.toThrow(/frozen/);
    const other = await insertSpk();
    await query(`UPDATE spk_assignments SET spk_id = $2 WHERE id = $1`, [s1, other]);
    const { rows: moved } = await query(`SELECT spk_id FROM spk_assignments WHERE id = $1`, [s1]);
    expect(moved[0]?.spk_id).toBe(String(other));
  });

  it('refuses changing id or created_at while closing a decision, and refuses spk_id in a revision', async () => {
    const draft = await insertSpk();
    const active = await insertSpk('Active');
    const step = await addStep(draft, 1);
    const { rows } = await query(
      `INSERT INTO spk_junction_decisions (spk_id, owner_kind, owner_id, decider_role, condition_snapshot)
       VALUES ($1, 'Step', $2, 'Planner', '{"values":{},"missing":[]}'::jsonb) RETURNING id`,
      [draft, step],
    );
    const decisionId = Number(rows[0]?.id);
    await expect(
      query(
        `UPDATE spk_junction_decisions SET decision_source = 'Manual', decided_by = $2,
           decided_at = now(), active_branch_keys = ARRAY['a'], created_at = '2000-01-01'
         WHERE id = $1`,
        [decisionId, userId],
      ),
    ).rejects.toThrow(/immutable/);
    await expect(
      query(
        `UPDATE spk_junction_decisions SET decision_source = 'Manual', decided_by = $2,
           decided_at = now(), active_branch_keys = ARRAY['a'], id = id + 999999
         WHERE id = $1`,
        [decisionId, userId],
      ),
    ).rejects.toThrow(/immutable|can only be updated/);
    await query(
      `UPDATE spk_junction_decisions SET decision_source = 'Manual', decided_by = $2,
         decided_at = now(), active_branch_keys = ARRAY['a'] WHERE id = $1`,
      [decisionId, userId],
    );
    const client = await testPool().connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('bmi.step_revision', 'on', true)`);
      await expect(
        client.query(`UPDATE spk_assignments SET spk_id = $2 WHERE id = $1`, [step, active]),
      ).rejects.toThrow(/move to another SPK/);
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
  });
});
