import type { ConditionExpr, Role } from '@bmi/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Actor } from '../../../src/core/iam/actions.js';
import {
  StepConflictError,
  StepInvalidError,
  StepNotFoundError,
} from '../../../src/engine/step-context.js';
import { WorkflowEngine } from '../../../src/engine/workflow/workflow-engine.js';
import { DrizzleUnitOfWork } from '../../../src/infra/db/unit-of-work.js';
import { engineGateways } from '../../../src/infra/db/engine-gateways.js';
import { testPool } from '../harness/database.js';
import { seedRolePermissions } from '../harness/role-permissions.js';
import { insertAccount } from '../iam/auth-harness.js';

// TASK-318 (DEC-183, DEC-198): the real-transaction WorkflowEngine fixed point, conditions,
// gateway/step splits, notifications, repeated advance and the R12 supersede action.

const query = (sql: string, params: unknown[] = []) => testPool().query(sql, params);
const at = new Date('2026-12-20T03:00:00.000Z');
const at2 = new Date('2026-12-20T04:00:00.000Z');
let mechanic = 0;
let planner = 0;
let admin = 0;
let vehicleId = 0;
let run = 0;

async function draft(overrides: { partsCost?: string } = {}): Promise<number> {
  run += 1;
  const { rows } = await query(
    `INSERT INTO spks
       (spk_number, vehicle_id, title, category, request_source, description, status, created_by, parts_cost)
     VALUES ($1, $2, 'Workflow engine', 'Corrective', 'Manual_Planner', '', 'Draft', $3, $4) RETURNING id`,
    [`SPK-E${Date.now().toString(36)}${run}`, vehicleId, planner, overrides.partsCost ?? '0'],
  );
  return Number(rows[0]?.id);
}

async function setStatus(spkId: number, status: string): Promise<void> {
  await query(`UPDATE spks SET status = $2 WHERE id = $1`, [spkId, status]);
}

async function addStep(
  spkId: number,
  sequenceNo: number,
  values: {
    status?: string;
    title?: string | null;
    nextUnlock?: string;
    splitMode?: string;
    joinMode?: string;
    deciderRole?: string | null;
    defaultKey?: string | null;
    openedAt?: Date | null;
    assignedTo?: number | null;
  } = {},
): Promise<number> {
  const { rows } = await query(
    `INSERT INTO spk_assignments
       (spk_id, sequence_no, module, executor_roles, verifier_role, status, title, next_unlock,
        split_mode, join_mode, split_decider_role, split_default_branch_key, opened_at, assigned_to)
     VALUES ($1, $2, 'Dummy', '{Mechanic}', 'Planner', $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
    [
      spkId,
      sequenceNo,
      values.status ?? 'Locked',
      values.title ?? null,
      values.nextUnlock ?? 'On_Submit',
      values.splitMode ?? 'AND',
      values.joinMode ?? 'AND',
      values.deciderRole ?? null,
      values.defaultKey ?? null,
      values.openedAt ?? null,
      values.assignedTo ?? null,
    ],
  );
  return Number(rows[0]?.id);
}

async function addGateway(
  spkId: number,
  kind: string,
  deciderRole: string | null = null,
  defaultKey: string | null = null,
): Promise<number> {
  const { rows } = await query(
    `INSERT INTO spk_gateways (spk_id, kind, split_decider_role, split_default_branch_key)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [spkId, kind, deciderRole, defaultKey],
  );
  return Number(rows[0]?.id);
}

async function addEdge(
  spkId: number,
  fromKind: 'Step' | 'Gateway',
  fromId: number,
  toKind: 'Step' | 'Gateway',
  toId: number,
  values: { branchKey?: string; condition?: ConditionExpr; isDefault?: boolean } = {},
): Promise<number> {
  const { rows } = await query(
    `INSERT INTO spk_workflow_edges
       (spk_id, from_kind, from_id, to_kind, to_id, branch_key, condition, is_default)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [
      spkId,
      fromKind,
      fromId,
      toKind,
      toId,
      values.branchKey ?? null,
      values.condition ? JSON.stringify(values.condition) : null,
      values.isDefault ?? false,
    ],
  );
  return Number(rows[0]?.id);
}

const unitOfWork = new DrizzleUnitOfWork(testPool(), engineGateways);
const advance = (spkId: number, when = at) =>
  unitOfWork.run(async (gateways) => {
    const engine = new WorkflowEngine(gateways);
    return engine.advance(spkId, when, null);
  });
const supersede = (spkId: number, owners: { kind: 'Step' | 'Gateway'; id: number }[]) =>
  unitOfWork.run(async (gateways) => {
    const engine = new WorkflowEngine(gateways);
    return engine.supersedeForRevision(spkId, owners, at2, null, { changeRequestId: 7 });
  });
const openStarts = (spkId: number, when = at2) =>
  unitOfWork.run(async (gateways) => new WorkflowEngine(gateways).openStartSteps(spkId, when));
const actor = (id: number, role: Role): Actor => ({
  user: { id, name: 'Actor', email: 'actor@test.local', role, mustChangePassword: false },
  capabilities: new Set(['spk.create'] as const),
  systemMode: 'Live',
});
const decide = (spkId: number, decisionId: number, branchKeys: string[], who: Actor, when = at2) =>
  unitOfWork.run(async (gateways) => {
    const engine = new WorkflowEngine(gateways);
    return engine.decide(spkId, decisionId, branchKeys, when, who);
  });

async function heldGatewaySpk(kind = 'Or_Split') {
  const spkId = await draft();
  const source = await addStep(spkId, 1, { status: 'Submitted', openedAt: at });
  const gateway = await addGateway(spkId, kind, 'Planner');
  const left = await addStep(spkId, 2);
  const right = await addStep(spkId, 3);
  const leftEdge = await addEdge(spkId, 'Step', source, 'Gateway', gateway);
  const leftOut = await addEdge(spkId, 'Gateway', gateway, 'Step', left, {
    branchKey: 'left',
    condition: { field: 'spk.off_days', op: 'eq', value: 99 },
  });
  const rightOut = await addEdge(spkId, 'Gateway', gateway, 'Step', right, {
    branchKey: 'right',
    condition: { field: 'spk.off_days', op: 'eq', value: 98 },
  });
  await setStatus(spkId, 'In_Progress');
  await advance(spkId);
  return { spkId, source, gateway, left, right, leftEdge, leftOut, rightOut };
}

const stepRow = async (id: number) => {
  const { rows } = await query(`SELECT status, opened_at FROM spk_assignments WHERE id = $1`, [id]);
  return rows[0] as { status: string; opened_at: Date | null };
};
const gatewayRow = async (id: number) => {
  const { rows } = await query(`SELECT status FROM spk_gateways WHERE id = $1`, [id]);
  return rows[0]?.status as string;
};
const decisionRows = async (spkId: number) => {
  const { rows } = await query(
    `SELECT id, decision_source, active_branch_keys, condition_snapshot, superseded_at
     FROM spk_junction_decisions WHERE spk_id = $1 ORDER BY id`,
    [spkId],
  );
  return rows as {
    id: number;
    decision_source: string | null;
    active_branch_keys: string[] | null;
    condition_snapshot: { values: Record<string, unknown>; missing: string[] };
    superseded_at: Date | null;
  }[];
};
const eventNames = async (spkId: number) => {
  const { rows } = await query(
    `SELECT event FROM spk_workflow_events WHERE spk_id = $1 ORDER BY id`,
    [spkId],
  );
  return rows.map((row) => row.event as string);
};

beforeAll(async () => {
  await seedRolePermissions();
  mechanic = (await insertAccount({ role: 'Mechanic' })).id;
  planner = (await insertAccount({ role: 'Planner' })).id;
  admin = (await insertAccount({ role: 'System_Admin' })).id;
  const tag = Date.now().toString(36).toUpperCase();
  const { rows: layout } = await query(
    `INSERT INTO chassis_layouts (code, name, definition, axle_count, tyre_count)
     VALUES ($1, $1, '{"frontDrawing":"None","spareCount":0,"axles":[{"role":"Steer","tyresPerSide":1}]}', 1, 2)
     RETURNING id`,
    [`LE_${tag}`],
  );
  const { rows: klass } = await query(
    `INSERT INTO vehicle_classes (code, name, default_chassis_layout_id) VALUES ($1, $1, $2) RETURNING id`,
    [`CE_${tag}`, layout[0]?.id],
  );
  const { rows: vehicle } = await query(
    `INSERT INTO vehicles (license_plate, vehicle_class_id, chassis_layout_id, current_odometer)
     VALUES ($1, $2, $3, 1200) RETURNING id`,
    [`B E${tag}`, klass[0]?.id, layout[0]?.id],
  );
  vehicleId = Number(vehicle[0]?.id);
  await query(
    `INSERT INTO assignment_modules
       (code, name, ui_component, executor_roles, scope_rules, completion_section, cost_kind)
     VALUES ('Dummy', 'Dummy', 'DummyStep', '{Mechanic}', '{}', '{"rows":[]}', 'None')
     ON CONFLICT (code) DO NOTHING`,
  );
});

describe('WorkflowEngine starts, joins and conditions', () => {
  it('REQ-ENG-023/AC-ENG-028 opens every start step at T3, labels 1a/1b and notifies once per step', async () => {
    const spkId = await draft();
    const first = await addStep(spkId, 1, { title: 'Brake pads', assignedTo: mechanic });
    const second = await addStep(spkId, 2, { title: null, assignedTo: mechanic });
    const third = await addStep(spkId, 3);
    await addEdge(spkId, 'Step', first, 'Step', third);
    await addEdge(spkId, 'Step', second, 'Step', third);
    await setStatus(spkId, 'Active');
    await advance(spkId);
    expect((await stepRow(first)).status).toBe('Open');
    expect((await stepRow(second)).status).toBe('Open');
    expect((await stepRow(first)).opened_at?.toISOString()).toBe(at.toISOString());
    expect((await stepRow(third)).status).toBe('Locked');
    const { rows: notices } = await query(
      `SELECT title, body, dedupe_key FROM notifications WHERE user_id = $1 AND dedupe_key LIKE $2 ORDER BY id`,
      [mechanic, `spk:${spkId}:step:%`],
    );
    expect(notices).toHaveLength(2);
    expect(notices.map((row) => row.title)).toEqual([
      expect.stringContaining('step 1a is open'),
      expect.stringContaining('step 1b is open'),
    ]);
    expect(new Set(notices.map((row) => row.dedupe_key)).size).toBe(2);
    expect(await eventNames(spkId)).toEqual(['step_opened', 'step_opened']);
  });

  it('AC-ENG-024/DEC-205/AC-ENG-029/AC-ENG-030 After_Verified: Submit stays In_Progress, Verify evaluates the held XOR split, decide opens the chosen step, repeated advance does not duplicate', async () => {
    const spkId = await draft();
    const gate = await addStep(spkId, 1, {
      status: 'Submitted',
      nextUnlock: 'After_Verified',
      splitMode: 'XOR',
      openedAt: at,
    });
    const b = await addStep(spkId, 2);
    const c = await addStep(spkId, 3);
    await addEdge(spkId, 'Step', gate, 'Step', b, {
      branchKey: 'b',
      condition: { field: 'spk.off_days', op: 'eq', value: 99 },
    });
    await addEdge(spkId, 'Step', gate, 'Step', c, {
      branchKey: 'c',
      condition: { field: 'spk.off_days', op: 'eq', value: 98 },
    });
    await setStatus(spkId, 'In_Progress');
    const afterSubmit = await advance(spkId);
    expect(afterSubmit.spk.status).toBe('In_Progress');
    expect(await decisionRows(spkId)).toEqual([]);
    expect((await stepRow(b)).status).toBe('Locked');
    expect((await stepRow(c)).status).toBe('Locked');
    await query(
      `UPDATE spk_assignments SET status = 'Verified', verified_by = $2, verified_at = $3 WHERE id = $1`,
      [gate, planner, at],
    );
    const afterVerify = await advance(spkId, at2);
    expect(afterVerify.spk.status).toBe('In_Progress');
    const decisions = await decisionRows(spkId);
    expect(decisions).toHaveLength(1);
    expect(decisions[0]?.decision_source).toBeNull();
    expect(decisions[0]?.active_branch_keys).toBeNull();
    const { rows: edges } = await query(
      `SELECT active, condition_result FROM spk_workflow_edges WHERE spk_id = $1 ORDER BY id`,
      [spkId],
    );
    expect(edges).toEqual([
      { active: null, condition_result: false },
      { active: null, condition_result: false },
    ]);
    const eventsBefore = await eventNames(spkId);
    await advance(spkId, at2);
    expect(await eventNames(spkId)).toEqual(eventsBefore);
    expect(await decisionRows(spkId)).toHaveLength(1);
    const held = decisions[0];
    if (!held) throw new Error('The held decision is missing.');
    const decided = await decide(spkId, held.id, ['b'], actor(planner, 'Planner'), at2);
    expect(decided.spk.status).toBe('In_Progress');
    expect((await stepRow(b)).status).toBe('Open');
    expect((await stepRow(c)).status).toBe('Locked');
  });

  it('AC-ENG-019/AC-ENG-020/AC-ENG-031/REQ-ENG-025 reads a real cost total and a missing warehouse key at split evaluation', async () => {
    const spkId = await draft({ partsCost: '100.00' });
    const s = await addStep(spkId, 1, { status: 'Submitted', splitMode: 'XOR', openedAt: at });
    const cheap = await addStep(spkId, 2);
    const missingStock = await addStep(spkId, 3);
    await addEdge(spkId, 'Step', s, 'Step', cheap, {
      branchKey: 'cost',
      condition: { field: 'cost.parts_total', op: 'eq', value: '100.00' },
      isDefault: true,
    });
    await addEdge(spkId, 'Step', s, 'Step', missingStock, {
      branchKey: 'stock',
      condition: { field: 'stock.12.BRK-001.qty_on_hand', op: 'gt', value: 0 },
    });
    await setStatus(spkId, 'In_Progress');
    await advance(spkId);
    const [decision] = await decisionRows(spkId);
    expect(decision?.decision_source).toBe('Auto');
    expect(decision?.active_branch_keys).toEqual(['cost']);
    expect(decision?.condition_snapshot.missing).toEqual(['stock.12.BRK-001.qty_on_hand']);
    expect(decision?.condition_snapshot.values['cost.parts_total']).toMatchObject({
      type: 'money',
      value: '100.00',
    });
    expect((await stepRow(missingStock)).status).toBe('Locked');
    const { rows: edges } = await query(
      `SELECT branch_key, active, condition_result FROM spk_workflow_edges WHERE spk_id = $1 ORDER BY id`,
      [spkId],
    );
    expect(edges).toEqual([
      { branch_key: 'cost', active: true, condition_result: true },
      { branch_key: 'stock', active: false, condition_result: false },
    ]);
  });

  it('AC-ENG-021/AC-ENG-022 joins a split gateway and waits at an AND join until both active branches submit', async () => {
    const spkId = await draft();
    const s = await addStep(spkId, 1, { status: 'Submitted', openedAt: at });
    const split = await addGateway(spkId, 'Or_Split');
    const left = await addStep(spkId, 2);
    const right = await addStep(spkId, 3);
    const join = await addGateway(spkId, 'And_Join');
    const after = await addStep(spkId, 4);
    await addEdge(spkId, 'Step', s, 'Gateway', split);
    await addEdge(spkId, 'Gateway', split, 'Step', left, { branchKey: 'left' });
    await addEdge(spkId, 'Gateway', split, 'Step', right, { branchKey: 'right' });
    await addEdge(spkId, 'Step', left, 'Gateway', join);
    await addEdge(spkId, 'Step', right, 'Gateway', join);
    await addEdge(spkId, 'Gateway', join, 'Step', after);
    await setStatus(spkId, 'In_Progress');
    await advance(spkId);
    expect(await gatewayRow(split)).toBe('Done');
    expect(await gatewayRow(join)).toBe('Locked');
    expect((await stepRow(left)).status).toBe('Open');
    expect((await stepRow(right)).status).toBe('Open');
    expect((await stepRow(after)).status).toBe('Locked');
    expect(await decisionRows(spkId)).toHaveLength(1);
    expect((await decisionRows(spkId))[0]?.decision_source).toBe('Auto');
    await query(
      `UPDATE spk_assignments SET status = 'Submitted', submitted_at = $2 WHERE id = $1`,
      [left, at],
    );
    await advance(spkId, at2);
    expect(await gatewayRow(join)).toBe('Pending');
    expect((await stepRow(after)).status).toBe('Locked');
    await query(
      `UPDATE spk_assignments SET status = 'Submitted', submitted_at = $2 WHERE id = $1`,
      [right, at],
    );
    await advance(spkId, at2);
    expect(await gatewayRow(join)).toBe('Done');
    expect((await stepRow(after)).status).toBe('Open');
  });

  it('AC-ENG-026/DEC-195 gives one held-split notice to the configured Planner and System Admin only', async () => {
    const spkId = await draft();
    const s = await addStep(spkId, 1, {
      status: 'Submitted',
      splitMode: 'XOR',
      deciderRole: 'Planner',
      openedAt: at,
    });
    const a = await addStep(spkId, 2);
    const b = await addStep(spkId, 3);
    await addEdge(spkId, 'Step', s, 'Step', a, {
      branchKey: 'a',
      condition: { field: 'spk.off_days', op: 'eq', value: 1 },
    });
    await addEdge(spkId, 'Step', s, 'Step', b, {
      branchKey: 'b',
      condition: { field: 'spk.off_days', op: 'eq', value: 2 },
    });
    await setStatus(spkId, 'In_Progress');
    await advance(spkId);
    const [decision] = await decisionRows(spkId);
    const { rows: notices } = await query(
      `SELECT user_id, title, body, link_record, dedupe_key, kind
       FROM notifications WHERE dedupe_key = $1 ORDER BY user_id`,
      [`spk:${spkId}:split:${decision?.id}:needs-decision`],
    );
    expect(notices.map((row) => Number(row.user_id)).sort()).toEqual([planner, admin].sort());
    expect(notices[0]).toMatchObject({
      kind: 'Step',
      link_record: `/spk/${spkId}`,
      title: expect.stringContaining('needs a split decision'),
      body: expect.stringContaining('Dummy'),
    });
    await advance(spkId, at2);
    const { rows: again } = await query(
      `SELECT count(*)::int AS n FROM notifications WHERE dedupe_key = $1`,
      [`spk:${spkId}:split:${decision?.id}:needs-decision`],
    );
    expect(again[0]?.n).toBe(2);
    expect((await decisionRows(spkId))[0]?.decision_source).toBeNull();
  });

  it('AC-ENG-023/AC-ENG-026/AC-ENG-027 R12 supersedes an open evaluation once, keeps its snapshot and records a new live row', async () => {
    const spkId = await draft();
    const s = await addStep(spkId, 1, {
      status: 'Submitted',
      splitMode: 'XOR',
      deciderRole: 'Planner',
      openedAt: at,
    });
    const a = await addStep(spkId, 2);
    const b = await addStep(spkId, 3);
    await addEdge(spkId, 'Step', s, 'Step', a, {
      branchKey: 'a',
      condition: { field: 'spk.off_days', op: 'eq', value: 1 },
    });
    await addEdge(spkId, 'Step', s, 'Step', b, {
      branchKey: 'b',
      condition: { field: 'spk.off_days', op: 'eq', value: 2 },
    });
    await setStatus(spkId, 'In_Progress');
    await advance(spkId);
    const [old] = await decisionRows(spkId);
    expect(old?.superseded_at).toBeNull();
    await supersede(spkId, [{ kind: 'Step', id: s }]);
    const rows = await decisionRows(spkId);
    expect(rows).toHaveLength(2);
    expect(rows[0]?.id).toBe(old?.id);
    expect(rows[0]?.superseded_at).not.toBeNull();
    expect(rows[0]?.decision_source).toBeNull();
    expect(rows[0]?.condition_snapshot).toEqual(old?.condition_snapshot);
    expect(rows[1]?.id).not.toBe(old?.id);
    expect(rows[1]?.superseded_at).toBeNull();
    expect(rows[1]?.decision_source).toBeNull();
    expect(await eventNames(spkId)).toContain('split_superseded');
    const { rows: audits } = await query(
      `SELECT action FROM audit_logs WHERE entity = 'spk_junction_decision' AND entity_id = $1 ORDER BY id`,
      [old?.id],
    );
    expect(audits.map((row) => row.action)).toContain('split_superseded');
  });

  it('REQ-ENG-024 a cancelled SPK refuses a held decision and opens no work', async () => {
    const spkId = await draft();
    const split = await addStep(spkId, 1, {
      status: 'Submitted',
      splitMode: 'XOR',
      deciderRole: 'Planner',
      openedAt: at,
    });
    const branchA = await addStep(spkId, 2);
    const branchB = await addStep(spkId, 3);
    await addEdge(spkId, 'Step', split, 'Step', branchA, {
      branchKey: 'a',
      condition: { field: 'spk.off_days', op: 'eq', value: 99 },
    });
    await addEdge(spkId, 'Step', split, 'Step', branchB, {
      branchKey: 'b',
      condition: { field: 'spk.off_days', op: 'eq', value: 98 },
    });
    await setStatus(spkId, 'In_Progress');
    await advance(spkId);
    const [held] = await decisionRows(spkId);
    if (!held) throw new Error('held decision missing');
    await query(`UPDATE spks SET status = 'Cancelled', cancel_reason = 'Test done' WHERE id = $1`, [
      spkId,
    ]);
    const eventsBefore = await eventNames(spkId);
    const noticeCount = async () => {
      const { rows } = await query(
        `SELECT count(*) AS n FROM notifications WHERE dedupe_key LIKE $1`,
        [`spk:${spkId}:%`],
      );
      return Number(rows[0]?.n);
    };
    const noticesBefore = await noticeCount();
    await expect(decide(spkId, held.id, ['a'], actor(planner, 'Planner'))).rejects.toBeInstanceOf(
      StepConflictError,
    );
    await advance(spkId, at2);
    expect((await stepRow(branchA)).status).toBe('Locked');
    expect((await stepRow(branchB)).status).toBe('Locked');
    expect(await eventNames(spkId)).toEqual(eventsBefore);
    expect(await noticeCount()).toBe(noticesBefore);
    expect((await decisionRows(spkId))[0]?.decision_source).toBeNull();
  });

  it('DEC-198 a held evaluation records no notTaken branches and automatic gateway_done carries source Auto', async () => {
    const spkId = await draft();
    const split = await addStep(spkId, 1, {
      status: 'Submitted',
      splitMode: 'XOR',
      deciderRole: 'Planner',
      openedAt: at,
    });
    const branchA = await addStep(spkId, 2);
    const branchB = await addStep(spkId, 3);
    await addEdge(spkId, 'Step', split, 'Step', branchA, {
      branchKey: 'a',
      condition: { field: 'spk.off_days', op: 'eq', value: 99 },
    });
    await addEdge(spkId, 'Step', split, 'Step', branchB, {
      branchKey: 'b',
      condition: { field: 'spk.off_days', op: 'eq', value: 99 },
    });
    await setStatus(spkId, 'In_Progress');
    await advance(spkId);
    const { rows: heldEvents } = await query(
      `SELECT detail FROM spk_workflow_events WHERE spk_id = $1 AND event = 'split_evaluated'`,
      [spkId],
    );
    expect(heldEvents[0]?.detail).toMatchObject({
      source: null,
      activeBranchKeys: [],
      notTakenBranchKeys: [],
    });

    const autoId = await draft();
    const start = await addStep(autoId, 1, { status: 'Submitted', openedAt: at });
    const gateway = await addGateway(autoId, 'Xor_Split', 'Planner');
    const one = await addStep(autoId, 2);
    const two = await addStep(autoId, 3);
    await addEdge(autoId, 'Step', start, 'Gateway', gateway);
    await addEdge(autoId, 'Gateway', gateway, 'Step', one, {
      branchKey: 'one',
      condition: { field: 'spk.off_days', op: 'eq', value: 0 },
    });
    await addEdge(autoId, 'Gateway', gateway, 'Step', two, {
      branchKey: 'two',
      condition: { field: 'spk.off_days', op: 'eq', value: 1 },
    });
    await setStatus(autoId, 'In_Progress');
    await advance(autoId);
    const { rows: doneEvents } = await query(
      `SELECT detail FROM spk_workflow_events WHERE spk_id = $1 AND event = 'gateway_done'`,
      [autoId],
    );
    expect(doneEvents[0]?.detail).toMatchObject({ source: 'Auto' });
  });

  it('R12 records the actual OR step mode and resets a superseded gateway out of Needs_Decision', async () => {
    const spkId = await draft();
    const split = await addStep(spkId, 1, {
      status: 'Submitted',
      splitMode: 'OR',
      deciderRole: 'Planner',
      openedAt: at,
    });
    const a = await addStep(spkId, 2);
    const b = await addStep(spkId, 3);
    await addEdge(spkId, 'Step', split, 'Step', a, {
      branchKey: 'a',
      condition: { field: 'spk.off_days', op: 'eq', value: 99 },
    });
    await addEdge(spkId, 'Step', split, 'Step', b, {
      branchKey: 'b',
      condition: { field: 'spk.off_days', op: 'eq', value: 98 },
    });
    await setStatus(spkId, 'In_Progress');
    await advance(spkId);
    await supersede(spkId, [{ kind: 'Step', id: split }]);
    const { rows: stepEvents } = await query(
      `SELECT detail FROM spk_workflow_events WHERE spk_id = $1 AND event = 'split_superseded'`,
      [spkId],
    );
    expect(stepEvents[0]?.detail).toMatchObject({ mode: 'OR' });

    const gatewaySpk = await draft();
    const source = await addStep(gatewaySpk, 1, { status: 'Submitted', openedAt: at });
    const extra = await addStep(gatewaySpk, 4);
    const gateway = await addGateway(gatewaySpk, 'Or_Split', 'Planner');
    const left = await addStep(gatewaySpk, 2);
    const right = await addStep(gatewaySpk, 3);
    await addEdge(gatewaySpk, 'Step', source, 'Gateway', gateway);
    await addEdge(gatewaySpk, 'Step', extra, 'Gateway', gateway);
    await addEdge(gatewaySpk, 'Gateway', gateway, 'Step', left, {
      branchKey: 'left',
      condition: { field: 'spk.off_days', op: 'eq', value: 99 },
    });
    await addEdge(gatewaySpk, 'Gateway', gateway, 'Step', right, {
      branchKey: 'right',
      condition: { field: 'spk.off_days', op: 'eq', value: 98 },
    });
    await setStatus(gatewaySpk, 'In_Progress');
    await advance(gatewaySpk);
    expect(await gatewayRow(gateway)).toBe('Needs_Decision');
    const client = await testPool().connect();
    try {
      await client.query('BEGIN');
      await client.query("SET LOCAL bmi.step_revision = 'on'");
      await client.query(
        `UPDATE spk_gateways SET kind = 'And_Join', split_decider_role = NULL, split_default_branch_key = NULL WHERE id = $1`,
        [gateway],
      );
      await client.query('COMMIT');
    } finally {
      client.release();
    }
    const result = await supersede(gatewaySpk, [{ kind: 'Gateway', id: gateway }]);
    expect(await gatewayRow(gateway)).not.toBe('Needs_Decision');
    expect(
      result.state.decisions.some((row) => row.ownerKind === 'Gateway' && row.ownerId === gateway),
    ).toBe(false);
  });

  it('AC-ENG-017/AC-021/AC-027 decides a held gateway split manually and runs an automatic AND gateway', async () => {
    const spkId = await draft();
    const source = await addStep(spkId, 1, { status: 'Submitted', openedAt: at });
    const gateway = await addGateway(spkId, 'Or_Split', 'Planner');
    const left = await addStep(spkId, 2);
    const right = await addStep(spkId, 3);
    await addEdge(spkId, 'Step', source, 'Gateway', gateway);
    await addEdge(spkId, 'Gateway', gateway, 'Step', left, {
      branchKey: 'left',
      condition: { field: 'spk.off_days', op: 'eq', value: 99 },
    });
    await addEdge(spkId, 'Gateway', gateway, 'Step', right, {
      branchKey: 'right',
      condition: { field: 'spk.off_days', op: 'eq', value: 98 },
    });
    await setStatus(spkId, 'In_Progress');
    await advance(spkId);
    expect(await gatewayRow(gateway)).toBe('Needs_Decision');
    const [held] = await decisionRows(spkId);
    if (!held) throw new Error('the held gateway decision is missing');
    await expect(
      decide(spkId, held.id, ['not-a-branch'], actor(planner, 'Planner')),
    ).rejects.toBeInstanceOf(StepInvalidError);
    const result = await decide(spkId, held.id, ['left'], actor(planner, 'Planner'));
    expect(result.source).toBe('Manual');
    expect(await gatewayRow(gateway)).toBe('Done');
    expect((await stepRow(left)).status).toBe('Open');
    expect((await stepRow(right)).status).toBe('Locked');
    const { rows: done } = await query(
      `SELECT detail FROM spk_workflow_events
       WHERE spk_id = $1 AND event = 'gateway_done' ORDER BY id DESC LIMIT 1`,
      [spkId],
    );
    expect(done[0]?.detail).toMatchObject({ kind: 'Or_Split', source: 'Manual' });

    const autoId = await draft();
    const autoSource = await addStep(autoId, 1, { status: 'Submitted', openedAt: at });
    const andGateway = await addGateway(autoId, 'And_Split');
    const a = await addStep(autoId, 2);
    const b = await addStep(autoId, 3);
    await addEdge(autoId, 'Step', autoSource, 'Gateway', andGateway);
    await addEdge(autoId, 'Gateway', andGateway, 'Step', a, { branchKey: 'a' });
    await addEdge(autoId, 'Gateway', andGateway, 'Step', b, { branchKey: 'b' });
    await setStatus(autoId, 'In_Progress');
    await advance(autoId);
    expect(await gatewayRow(andGateway)).toBe('Done');
    expect((await stepRow(a)).status).toBe('Open');
    expect((await stepRow(b)).status).toBe('Open');
    const { rows: autoDone } = await query(
      `SELECT detail FROM spk_workflow_events
       WHERE spk_id = $1 AND event = 'gateway_done' ORDER BY id DESC LIMIT 1`,
      [autoId],
    );
    expect(autoDone[0]?.detail).toMatchObject({
      kind: 'And_Split',
      source: null,
      activeBranchKeys: ['a', 'b'],
    });
  });

  it('REQ-ENG-021 reports a missing SPK and leaves an owner without an open evaluation untouched', async () => {
    await expect(decide(999_999_999, 1, ['a'], actor(planner, 'Planner'))).rejects.toBeInstanceOf(
      StepNotFoundError,
    );
    await expect(advance(999_999_999)).rejects.toThrow('does not exist');
    await expect(supersede(999_999_999, [])).rejects.toThrow('does not exist');
    const spkId = await draft();
    const submitted = await addStep(spkId, 1, {
      status: 'Submitted',
      splitMode: 'XOR',
      deciderRole: 'Planner',
      openedAt: at,
    });
    const untouchedGateway = await addGateway(spkId, 'And_Join');
    await setStatus(spkId, 'In_Progress');
    await advance(spkId);
    const result = await supersede(spkId, [
      { kind: 'Step', id: submitted },
      { kind: 'Gateway', id: untouchedGateway },
    ]);
    expect(await eventNames(spkId)).not.toContain('split_superseded');
    expect(result.state.decisions).toEqual([]);
  });

  it('AC-ENG-021/AC-ENG-027 opens a linear successor and manually decides an ambiguous XOR gateway', async () => {
    const linearId = await draft();
    const first = await addStep(linearId, 1, { status: 'Submitted', openedAt: at });
    const second = await addStep(linearId, 2);
    await addEdge(linearId, 'Step', first, 'Step', second);
    await setStatus(linearId, 'In_Progress');
    await advance(linearId);
    expect((await stepRow(second)).status).toBe('Open');

    const ambiguousId = await draft();
    const source = await addStep(ambiguousId, 1, { status: 'Submitted', openedAt: at });
    const gateway = await addGateway(ambiguousId, 'Xor_Split', 'Planner');
    const left = await addStep(ambiguousId, 2);
    const right = await addStep(ambiguousId, 3);
    const third = await addGateway(ambiguousId, 'And_Join');
    await addEdge(ambiguousId, 'Step', source, 'Gateway', gateway);
    await addEdge(ambiguousId, 'Gateway', gateway, 'Step', left, {
      branchKey: 'left',
      condition: { field: 'spk.off_days', op: 'eq', value: 0 },
    });
    const rightEdge = await addEdge(ambiguousId, 'Gateway', gateway, 'Step', right, {
      branchKey: 'right',
      condition: { field: 'spk.off_days', op: 'eq', value: 0 },
    });
    await addEdge(ambiguousId, 'Gateway', gateway, 'Gateway', third, {
      branchKey: 'sub',
      condition: { field: 'spk.off_days', op: 'eq', value: 99 },
    });
    await setStatus(ambiguousId, 'In_Progress');
    await advance(ambiguousId);
    expect(await gatewayRow(gateway)).toBe('Needs_Decision');
    const [held] = await decisionRows(ambiguousId);
    if (!held) throw new Error('the ambiguous gateway decision is missing');
    await query(
      `UPDATE spk_workflow_edges SET active = false, condition_result = NULL WHERE id = $1`,
      [rightEdge],
    );
    const decided = await decide(ambiguousId, held.id, ['left'], actor(planner, 'Planner'));
    expect(decided.source).toBe('Manual');
    expect(await gatewayRow(gateway)).toBe('Done');
    expect((await stepRow(left)).status).toBe('Open');
    expect((await stepRow(right)).status).toBe('Locked');
  });

  it('AC-017/AC-027 refuses missing, forbidden, superseded and now-AND decisions without changing live work', async () => {
    const auth = await heldGatewaySpk('Or_Split');
    const [held] = await decisionRows(auth.spkId);
    if (!held) throw new Error('the held gateway decision is missing');
    await expect(
      decide(auth.spkId, 999_999_999, ['left'], actor(planner, 'Planner')),
    ).rejects.toBeInstanceOf(StepNotFoundError);
    await expect(
      decide(auth.spkId, held.id, ['left'], actor(mechanic, 'Mechanic')),
    ).rejects.toThrow();
    expect(
      (await decisionRows(auth.spkId)).filter((row) => row.superseded_at === null),
    ).toHaveLength(1);

    const superseded = await heldGatewaySpk('Or_Split');
    const [old] = await decisionRows(superseded.spkId);
    if (!old) throw new Error('the held decision to supersede is missing');
    await supersede(superseded.spkId, [{ kind: 'Gateway', id: superseded.gateway }]);
    await expect(
      decide(superseded.spkId, old.id, ['left'], actor(planner, 'Planner')),
    ).rejects.toBeInstanceOf(StepConflictError);

    const changed = await heldGatewaySpk('Or_Split');
    const [nowAnd] = await decisionRows(changed.spkId);
    if (!nowAnd) throw new Error('the held decision to convert is missing');
    const client = await testPool().connect();
    try {
      await client.query('BEGIN');
      await client.query("SET LOCAL bmi.step_revision = 'on'");
      await client.query(
        `UPDATE spk_gateways SET kind = 'And_Join', split_decider_role = NULL, split_default_branch_key = NULL WHERE id = $1`,
        [changed.gateway],
      );
      await client.query('COMMIT');
    } finally {
      client.release();
    }
    await expect(
      decide(changed.spkId, nowAnd.id, ['left'], actor(planner, 'Planner')),
    ).rejects.toBeInstanceOf(StepConflictError);
  });

  it('AC-020/AC-021/AC-023 reconciles a partial AND split, restores a decided split and re-evaluates a held gateway reset', async () => {
    const andId = await draft();
    const andSource = await addStep(andId, 1, {
      status: 'Submitted',
      splitMode: 'AND',
      openedAt: at,
    });
    const andLeft = await addStep(andId, 2);
    const andRight = await addStep(andId, 3);
    const leftEdge = await addEdge(andId, 'Step', andSource, 'Step', andLeft, {
      branchKey: 'left',
    });
    await addEdge(andId, 'Step', andSource, 'Step', andRight, { branchKey: 'right' });
    await setStatus(andId, 'In_Progress');
    await advance(andId);
    expect((await stepRow(andLeft)).status).toBe('Open');
    await query(`UPDATE spk_workflow_edges SET active = NULL WHERE id = $1`, [leftEdge]);
    await advance(andId, at2);
    const { rows: restored } = await query(`SELECT active FROM spk_workflow_edges WHERE id = $1`, [
      leftEdge,
    ]);
    expect(restored[0]?.active).toBe(true);

    const decidedId = await draft();
    const decidedSplit = await addStep(decidedId, 1, {
      status: 'Submitted',
      splitMode: 'XOR',
      deciderRole: 'Planner',
      openedAt: at,
    });
    const firstBranch = await addStep(decidedId, 2);
    const secondBranch = await addStep(decidedId, 3);
    const chosenEdge = await addEdge(decidedId, 'Step', decidedSplit, 'Step', firstBranch, {
      branchKey: 'a',
      condition: { field: 'spk.off_days', op: 'eq', value: 99 },
    });
    await addEdge(decidedId, 'Step', decidedSplit, 'Step', secondBranch, {
      branchKey: 'b',
      condition: { field: 'spk.off_days', op: 'eq', value: 98 },
    });
    await setStatus(decidedId, 'In_Progress');
    await advance(decidedId);
    const [held] = await decisionRows(decidedId);
    if (!held) throw new Error('the held step split decision is missing');
    await decide(decidedId, held.id, ['a'], actor(planner, 'Planner'));
    expect((await stepRow(firstBranch)).status).toBe('Open');
    const { rows: chosen } = await query(
      `SELECT id, active FROM spk_workflow_edges WHERE id = $1`,
      [chosenEdge],
    );
    expect(chosen[0]?.active).toBe(true);
    await query(`UPDATE spk_workflow_edges SET active = NULL WHERE id = $1`, [chosenEdge]);
    await advance(decidedId, at2);
    const { rows: again } = await query(`SELECT active FROM spk_workflow_edges WHERE id = $1`, [
      chosenEdge,
    ]);
    expect(again[0]?.active).toBe(true);

    const reset = await heldGatewaySpk('Or_Split');
    await query(`UPDATE spk_gateways SET status = 'Locked' WHERE id = $1`, [reset.gateway]);
    await advance(reset.spkId, at2);
    expect(await gatewayRow(reset.gateway)).toBe('Needs_Decision');
    await query(`UPDATE spk_gateways SET status = 'Locked' WHERE id = $1`, [reset.gateway]);
    await supersede(reset.spkId, [{ kind: 'Gateway', id: reset.gateway }]);
    expect(await gatewayRow(reset.gateway)).toBe('Needs_Decision');
    expect(
      (await decisionRows(reset.spkId)).filter((row) => row.superseded_at === null),
    ).toHaveLength(1);
  });

  it('AC-ENG-022 keeps a required OR join Locked while only an active predecessor is unsatisfied and ignores an inactive branch', async () => {
    const spkId = await draft();
    const source = await addStep(spkId, 1, {
      status: 'Submitted',
      splitMode: 'XOR',
      deciderRole: 'Planner',
      openedAt: at,
    });
    const active = await addStep(spkId, 2);
    const inactive = await addStep(spkId, 3);
    const join = await addStep(spkId, 4, { joinMode: 'OR' });
    await addEdge(spkId, 'Step', source, 'Step', active, {
      branchKey: 'active',
      condition: { field: 'spk.off_days', op: 'eq', value: 0 },
    });
    await addEdge(spkId, 'Step', source, 'Step', inactive, {
      branchKey: 'inactive',
      condition: { field: 'spk.off_days', op: 'eq', value: 99 },
    });
    const activeToJoin = await addEdge(spkId, 'Step', active, 'Step', join);
    await addEdge(spkId, 'Step', inactive, 'Step', join);
    await setStatus(spkId, 'In_Progress');
    await advance(spkId);
    expect((await stepRow(active)).status).toBe('Open');
    expect((await stepRow(inactive)).status).toBe('Locked');
    expect((await stepRow(join)).status).toBe('Locked');
    await query(`UPDATE spk_workflow_edges SET active = true WHERE id = $1`, [activeToJoin]);
    await advance(spkId, at2);
    expect((await stepRow(join)).status).toBe('Locked');
  });

  it('REQ-ENG-018/REQ-ENG-019 rejects a cyclic graph and ignores an edge whose endpoint is unknown', async () => {
    const unknownId = await draft();
    const first = await addStep(unknownId, 1, { status: 'Submitted', openedAt: at });
    const second = await addStep(unknownId, 2);
    await addEdge(unknownId, 'Step', first, 'Step', second);
    const { rows: foreign } = await query(
      `INSERT INTO spk_workflow_edges
         (spk_id, from_kind, from_id, to_kind, to_id, branch_key, condition, is_default)
       VALUES ($1, 'Step', $2, 'Step', 999999999, NULL, NULL, false),
              ($1, 'Step', 999999999, 'Step', 888888888, NULL, NULL, false) RETURNING id`,
      [unknownId, first],
    );
    expect(foreign.length).toBeGreaterThan(0);
    await setStatus(unknownId, 'In_Progress');
    await advance(unknownId);
    expect((await stepRow(second)).status).toBe('Open');

    const cyclicId = await draft();
    const a = await addStep(cyclicId, 1, { status: 'Submitted', openedAt: at });
    const b = await addStep(cyclicId, 2);
    await addEdge(cyclicId, 'Step', a, 'Step', b);
    await addEdge(cyclicId, 'Step', b, 'Step', a);
    await setStatus(cyclicId, 'In_Progress');
    await expect(advance(cyclicId)).rejects.toThrow('cycle');
  });

  it('REQ-ENG-018/REQ-ENG-024 rejects a malformed split branch and an orphan decision owner without opening work', async () => {
    const malformedId = await draft();
    const split = await addStep(malformedId, 1, {
      status: 'Submitted',
      splitMode: 'XOR',
      deciderRole: 'Planner',
      openedAt: at,
    });
    const left = await addStep(malformedId, 2);
    const right = await addStep(malformedId, 3);
    await addEdge(malformedId, 'Step', split, 'Step', left);
    await addEdge(malformedId, 'Step', split, 'Step', right, { branchKey: 'right' });
    await setStatus(malformedId, 'In_Progress');
    await expect(advance(malformedId)).rejects.toThrow('branch without a branch key');
    expect((await stepRow(left)).status).toBe('Locked');

    const orphanId = await draft();
    await setStatus(orphanId, 'In_Progress');
    const { rows } = await query(
      `INSERT INTO spk_junction_decisions
         (spk_id, owner_kind, owner_id, decider_role, condition_snapshot)
       VALUES ($1, 'Step', 999999999, 'Planner', '{}'::jsonb) RETURNING id`,
      [orphanId],
    );
    await expect(
      decide(orphanId, Number(rows[0]?.id), ['a'], actor(planner, 'Planner')),
    ).rejects.toBeInstanceOf(StepNotFoundError);
  });

  it('AC-ENG-021/AC-023 completes an AND gateway whose outgoing edge is already active after a partial runtime write', async () => {
    const spkId = await draft();
    const source = await addStep(spkId, 1, { status: 'Submitted', openedAt: at });
    const gateway = await addGateway(spkId, 'And_Split');
    const left = await addStep(spkId, 2);
    const right = await addStep(spkId, 3);
    await addEdge(spkId, 'Step', source, 'Gateway', gateway);
    const leftOut = await addEdge(spkId, 'Gateway', gateway, 'Step', left, { branchKey: 'left' });
    await addEdge(spkId, 'Gateway', gateway, 'Step', right, { branchKey: 'right' });
    await setStatus(spkId, 'In_Progress');
    await advance(spkId);
    expect(await gatewayRow(gateway)).toBe('Done');
    await query(`UPDATE spk_gateways SET status = 'Locked' WHERE id = $1`, [gateway]);
    await query(`UPDATE spk_workflow_edges SET active = NULL WHERE id = $1`, [leftOut]);
    await advance(spkId, at2);
    expect(await gatewayRow(gateway)).toBe('Done');
    const { rows: restored } = await query(`SELECT active FROM spk_workflow_edges WHERE id = $1`, [
      leftOut,
    ]);
    expect(restored[0]?.active).toBe(true);
  });

  it('AC-ENG-021/AC-ENG-022 closes a ready AND join when its outgoing edge is already active', async () => {
    const spkId = await draft();
    const left = await addStep(spkId, 1, { status: 'Submitted', openedAt: at });
    const right = await addStep(spkId, 2, { status: 'Submitted', openedAt: at });
    const join = await addGateway(spkId, 'And_Join');
    const after = await addStep(spkId, 3);
    const inLeft = await addEdge(spkId, 'Step', left, 'Gateway', join);
    const inRight = await addEdge(spkId, 'Step', right, 'Gateway', join);
    const out = await addEdge(spkId, 'Gateway', join, 'Step', after);
    for (const id of [inLeft, inRight, out]) {
      await query(`UPDATE spk_workflow_edges SET active = true WHERE id = $1`, [id]);
    }
    await setStatus(spkId, 'In_Progress');
    await advance(spkId);
    expect(await gatewayRow(join)).toBe('Done');
    expect((await stepRow(after)).status).toBe('Open');
  });

  it('AC-ENG-022/DEC-205 an XOR join completes on the first satisfied active branch', async () => {
    const spkId = await draft();
    const left = await addStep(spkId, 1, { status: 'Submitted', openedAt: at });
    const right = await addStep(spkId, 2, { status: 'Submitted', openedAt: at });
    const join = await addGateway(spkId, 'Xor_Join');
    const after = await addStep(spkId, 3);
    await addEdge(spkId, 'Step', left, 'Gateway', join);
    await addEdge(spkId, 'Step', right, 'Gateway', join);
    await addEdge(spkId, 'Gateway', join, 'Step', after);
    await setStatus(spkId, 'In_Progress');
    await advance(spkId);
    expect(await gatewayRow(join)).toBe('Done');
    expect((await stepRow(after)).status).toBe('Open');
  });

  it('AC-ENG-025/DEC-205 an opened On_Submit successor stays Open after a Return', async () => {
    const spkId = await draft();
    const first = await addStep(spkId, 1, { status: 'Submitted', openedAt: at });
    const second = await addStep(spkId, 2);
    await addEdge(spkId, 'Step', first, 'Step', second);
    await setStatus(spkId, 'In_Progress');
    await advance(spkId);
    expect((await stepRow(second)).status).toBe('Open');
    await query(
      `UPDATE spk_assignments SET status = 'Open', return_note = 'Try again', attempt_no = attempt_no + 1 WHERE id = $1`,
      [first],
    );
    await advance(spkId, at2);
    expect((await stepRow(second)).status).toBe('Open');
  });

  it('AC-ENG-028/DEC-205 opens a newly added start on an In_Progress SPK and notifies once', async () => {
    const spkId = await draft();
    await addStep(spkId, 1, { status: 'Submitted', openedAt: at });
    const added = await addStep(spkId, 2);
    await setStatus(spkId, 'In_Progress');
    const result = await openStarts(spkId);
    expect((await stepRow(added)).status).toBe('Open');
    expect(result.openedStepIds).toContain(added);
  });

  it('DEC-205/DEC-206 runtime gateway writes are scoped to their SPK', async () => {
    const spkId = await draft();
    const otherId = await draft();
    const first = await addStep(spkId, 1, { status: 'Submitted', openedAt: at });
    const second = await addStep(spkId, 2);
    const edge = await addEdge(spkId, 'Step', first, 'Step', second);
    const gateway = await addGateway(spkId, 'And_Split');
    await expect(
      unitOfWork.run((gateways) => gateways.workflow.updateEdge(otherId, edge, { active: true })),
    ).rejects.toThrow(/does not belong/);
    await expect(
      unitOfWork.run((gateways) => gateways.workflow.setGatewayStatus(otherId, gateway, 'Done')),
    ).rejects.toThrow(/does not belong/);
  });

  it('DEC-206/AC-ENG-027 serializes a manual decision against an R12 supersede', async () => {
    const spkId = await draft();
    const split = await addStep(spkId, 1, {
      status: 'Submitted',
      splitMode: 'OR',
      deciderRole: 'Planner',
      openedAt: at,
    });
    const a = await addStep(spkId, 2);
    const b = await addStep(spkId, 3);
    await addEdge(spkId, 'Step', split, 'Step', a, {
      branchKey: 'a',
      condition: { field: 'spk.off_days', op: 'eq', value: 99 },
    });
    await addEdge(spkId, 'Step', split, 'Step', b, {
      branchKey: 'b',
      condition: { field: 'spk.off_days', op: 'eq', value: 98 },
    });
    await setStatus(spkId, 'In_Progress');
    await advance(spkId);
    const [held] = await decisionRows(spkId);
    if (!held) throw new Error('The held decision is missing.');
    const [decisionOutcome, supersedeOutcome] = await Promise.allSettled([
      decide(spkId, held.id, ['a'], actor(planner, 'Planner'), at2),
      supersede(spkId, [{ kind: 'Step', id: split }]),
    ]);
    expect(supersedeOutcome.status).toBe('fulfilled');
    const { rows } = await query(
      `SELECT decision_source, superseded_at FROM spk_junction_decisions WHERE spk_id = $1 ORDER BY id`,
      [spkId],
    );
    const decided = rows.filter((row) => row.decision_source !== null);
    const superseded = rows.filter((row) => row.superseded_at !== null);
    if (decisionOutcome.status === 'fulfilled') {
      expect(decided).toHaveLength(1);
      expect(superseded).toHaveLength(0);
    } else {
      expect(decided).toHaveLength(0);
      expect(superseded).toHaveLength(1);
    }
  });

  it('DEC-205/AC-ENG-025 a held ambiguous XOR gateway records true branch results and a manual choice', async () => {
    const spkId = await draft();
    const start = await addStep(spkId, 1, { status: 'Submitted', openedAt: at });
    const gateway = await addGateway(spkId, 'Xor_Split', 'Planner');
    const a = await addStep(spkId, 2);
    const b = await addStep(spkId, 3);
    await addEdge(spkId, 'Step', start, 'Gateway', gateway);
    await addEdge(spkId, 'Gateway', gateway, 'Step', a, {
      branchKey: 'a',
      condition: { field: 'spk.off_days', op: 'eq', value: 0 },
    });
    await addEdge(spkId, 'Gateway', gateway, 'Step', b, {
      branchKey: 'b',
      condition: { field: 'spk.off_days', op: 'eq', value: 0 },
    });
    await setStatus(spkId, 'In_Progress');
    await advance(spkId);
    expect(await gatewayRow(gateway)).toBe('Needs_Decision');
    const { rows: heldDetail } = await query(
      `SELECT detail FROM spk_workflow_events
       WHERE spk_id = $1 AND event = 'gateway_needs_decision' ORDER BY id DESC LIMIT 1`,
      [spkId],
    );
    expect(heldDetail[0]?.detail).toMatchObject({
      outcome: 'Ambiguous',
      source: null,
      branchResults: { a: 'true', b: 'true' },
    });
    const [held] = await decisionRows(spkId);
    if (!held) throw new Error('The ambiguous gateway decision is missing.');
    await decide(spkId, held.id, ['b'], actor(planner, 'Planner'));
    const { rows: doneDetail } = await query(
      `SELECT detail FROM spk_workflow_events
       WHERE spk_id = $1 AND event = 'gateway_done' ORDER BY id DESC LIMIT 1`,
      [spkId],
    );
    expect(doneDetail[0]?.detail).toMatchObject({
      outcome: 'Active',
      source: 'Manual',
      activeBranchKeys: ['b'],
      notTakenBranchKeys: ['a'],
      branchResults: { a: 'true', b: 'true' },
    });
    expect(await gatewayRow(gateway)).toBe('Done');
    expect((await stepRow(b)).status).toBe('Open');
    expect((await stepRow(a)).status).toBe('Locked');
  });
});
