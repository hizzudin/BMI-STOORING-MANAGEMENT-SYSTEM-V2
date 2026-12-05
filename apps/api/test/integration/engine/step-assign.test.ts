import type {
  SpkDetailResponse,
  StepAssignees,
  StepDecisionResponse,
  StepWorkspaceResponse,
} from '@bmi/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MODULES } from '../../../src/app.modules.js';
import { dummyModule } from '../../../src/modules/dummy/dummy-module.js';
import { testPool } from '../harness/database.js';
import { FakeClock } from '../harness/fake-clock.js';
import {
  insertModuleRow,
  insertSpkWithSteps,
  insertVehicle,
  startEngineApp,
  stepAction,
  submitStep,
  testModule,
  type EngineApp,
} from '../harness/modules.js';

/** The value a test needs; a missing one is a test failure. */
const fail = (): never => {
  throw new Error('A value the test needs is missing.');
};

// TASK-206 (specs/design.md 5.30, REQ-ENG-011, AC-ENG-006, DEC-59, DEC-156, DEC-157): assign,
// reassign, claim and release a step on real transactions.

const clock = FakeClock.atWib('2026-12-05 08:00');
const noTime = testModule('No_Time_Assign', {}, { tracksWorkTime: false, name: 'No time step' });

let engine: EngineApp;
let vehicleId = 0;
const id: Record<string, number> = {};
let keys = 0;
const key = () => `step-assign-${(keys += 1)}`;

const post = (who: string, path: string, body: unknown, k = key()) =>
  fetch(`${engine.baseUrl}${path}`, {
    method: 'POST',
    headers: { ...engine.auth(who), 'Content-Type': 'application/json', 'Idempotency-Key': k },
    body: JSON.stringify(body),
  });
const assign = (who: string, spkId: number, stepId: number, body: unknown, k = key()) =>
  post(who, `/spks/${spkId}/steps/${stepId}/assign`, body, k);
const release = (who: string, spkId: number, stepId: number, body: unknown, k = key()) =>
  post(who, `/spks/${spkId}/steps/${stepId}/release`, body, k);
const assignees = (who: string, spkId: number, stepId: number) =>
  fetch(`${engine.baseUrl}/spks/${spkId}/steps/${stepId}/assignees`, {
    headers: engine.auth(who),
  });
const start = (who: string, spkId: number, stepId: number) =>
  stepAction(engine, who, spkId, stepId, 'start', {}, key());
const pause = (who: string, spkId: number, stepId: number) =>
  stepAction(engine, who, spkId, stepId, 'pause', { reason: 'Waiting_Parts' }, key());
const resume = (who: string, spkId: number, stepId: number) =>
  stepAction(engine, who, spkId, stepId, 'resume', {}, key());
const messageOf = async (response: Response) =>
  ((await response.json()) as { message: string }).message;

const workspace = async (who: string, spkId: number, stepId: number) => {
  const response = await fetch(`${engine.baseUrl}/spks/${spkId}/steps/${stepId}`, {
    headers: engine.auth(who),
  });
  expect(response.status).toBe(200);
  return ((await response.json()) as StepWorkspaceResponse).workspace;
};

const stepRow = async (stepId: number) =>
  (
    await testPool().query<Record<string, unknown>>(
      `SELECT * FROM spk_assignments WHERE id = $1`,
      [stepId],
    )
  ).rows[0] ?? fail();
const holderOf = async (stepId: number) => {
  const value = (await stepRow(stepId)).assigned_to;
  return value === null ? null : Number(value);
};

const count = async (sql: string, params: unknown[]) =>
  Number((await testPool().query<{ n: string }>(sql, params)).rows[0]?.n ?? 0);

/** The notices of one user about one step, by the dedupe key the engine gives them. */
const noticesOf = async (userId: number, spkId: number, stepId: number, kind: string) =>
  (
    await testPool().query<{ title: string; body: string; link_record: string }>(
      `SELECT title, body, link_record FROM notifications
       WHERE user_id = $1 AND dedupe_key LIKE $2 ORDER BY id`,
      [userId, `spk:${spkId}:step:${stepId}:${kind}:%`],
    )
  ).rows;

const auditsOf = async (stepId: number, action: string) =>
  (
    await testPool().query<{
      before: unknown;
      after: unknown;
      reason: string | null;
      user_id: string;
    }>(
      `SELECT before, after, reason, user_id::text FROM audit_logs
       WHERE entity = 'spk_assignment' AND entity_id = $1 AND action = $2 ORDER BY id`,
      [stepId, action],
    )
  ).rows;

/** An SPK of Dummy steps (or the given modules); the first is Open, the others Locked. */
const spkWith = (modules: string[] = ['Dummy'], status = 'In_Progress') =>
  insertSpkWithSteps(vehicleId, id.rina ?? 0, modules, status, ['Mechanic']);

/** Assigns a step by SQL, as a fixture: the API path is what the tests below prove. */
const holdBy = (stepId: number, userId: number | null) =>
  testPool().query(
    `UPDATE spk_assignments SET assigned_to = $2, claimed_at = CASE WHEN $2::bigint IS NULL THEN NULL ELSE now() END WHERE id = $1`,
    [stepId, userId],
  );

const named = async (key: string, role: Parameters<EngineApp['account']>[1], name: string) => {
  id[key] = await engine.account(key, role);
  await testPool().query(`UPDATE users SET name = $2 WHERE id = $1`, [id[key], name]);
};

beforeAll(async () => {
  engine = await startEngineApp([...MODULES, noTime], clock);
  await named('rina', 'Planner', 'Rina Planner');
  await named('nina', 'Planner', 'Nina Planner');
  await named('agus', 'Mechanic', 'Agus');
  await named('dedi', 'Mechanic', 'Dedi');
  await named('tono', 'Mechanic', 'Tono');
  await named('wawan', 'Warehouse_Manager', 'Wawan');
  await named('budi', 'Supervisor', 'Budi Supervisor');
  await named('yusuf', 'System_Admin', 'Yusuf Admin');
  // DEC-157 [8]: Tono is inactive: never listed, never a target, never notified.
  await testPool().query(`UPDATE users SET is_active = false WHERE id = $1`, [id.tono]);
  vehicleId = await insertVehicle();
  await insertModuleRow(dummyModule.row);
  await insertModuleRow(noTime.contract.row);
});

afterAll(async () => {
  await engine.app.close();
});

describe('TASK-206 assign, reassign, claim and release a step (REQ-ENG-011)', () => {
  it('AC-ENG-006 Agus holds the step he started; the Planner reassigns it to Dedi with a reason and both are told', async () => {
    const { spkId, stepIds } = await spkWith();
    const step = stepIds[0] ?? fail();
    expect((await start('agus', spkId, step)).status).toBe(200);
    expect(await holderOf(step)).toBe(id.agus);

    const seen = await workspace('dedi', spkId, step);
    expect(seen.allowedActions).toEqual([]);
    expect(seen.step.assignee).toMatchObject({ name: 'Agus' });
    // The step is running, so Start is a state conflict; Pause reaches the assignee rule.
    const refused = await pause('dedi', spkId, step);
    expect(refused.status).toBe(403);
    expect(await messageOf(refused)).toBe('This step is assigned to Agus.');

    const response = await assign('rina', spkId, step, {
      userId: id.dedi,
      reason: 'Agus is sick',
      expectedAssigneeId: id.agus,
    });
    expect(response.status).toBe(200);
    const decision = (await response.json()) as StepDecisionResponse;
    expect(decision.step.assignee).toMatchObject({ name: 'Dedi', role: 'Mechanic' });
    expect(await holderOf(step)).toBe(id.dedi);

    const toDedi = await noticesOf(id.dedi ?? 0, spkId, step, 'assign');
    expect(toDedi).toHaveLength(1);
    expect(toDedi[0]?.title).toMatch(/step 1 .* is assigned to you$/);
    expect(toDedi[0]?.link_record).toBe(`/spk/${spkId}/steps/${step}`);
    const toAgus = await noticesOf(id.agus ?? 0, spkId, step, 'assign');
    expect(toAgus).toHaveLength(1);
    expect(toAgus[0]?.title).toMatch(/is now assigned to Dedi$/);
    expect(toAgus[0]?.body).toBe('Agus is sick');
    expect(toAgus[0]?.link_record).toBe(`/spk/${spkId}`);

    // DEC-157 [9]: the running step keeps its clock; only Dedi may act on it now.
    expect(
      await count(
        `SELECT count(*)::text AS n FROM step_time_events WHERE assignment_id = $1 AND event = 'Start'`,
        [step],
      ),
    ).toBe(1);
    expect((await pause('agus', spkId, step)).status).toBe(403);
    expect((await pause('dedi', spkId, step)).status).toBe(200);
  });

  it('REQ-ENG-011 reading the step page claims nothing', async () => {
    const { spkId, stepIds } = await spkWith();
    const step = stepIds[0] ?? fail();
    await workspace('agus', spkId, step);
    expect(await holderOf(step)).toBeNull();
  });

  it('REQ-ENG-011 the assignee list is the active executors and the System Admin, without the current assignee', async () => {
    const { spkId, stepIds } = await spkWith();
    const step = stepIds[0] ?? fail();
    const read = async () => {
      const response = await assignees('rina', spkId, step);
      expect(response.status).toBe(200);
      return (await response.json()) as StepAssignees;
    };
    const unassigned = await read();
    expect(unassigned.users.map((u) => u.name)).toEqual(['Agus', 'Dedi', 'Yusuf Admin']);
    expect(unassigned.assignee).toBeNull();
    await holdBy(step, id.agus ?? 0);
    const held = await read();
    expect(held.users.map((u) => u.name)).toEqual(['Dedi', 'Yusuf Admin']);
    // DEC-158: the dialog sends this id as expectedAssigneeId.
    expect(held.assignee).toEqual({ id: id.agus, name: 'Agus', role: 'Mechanic' });
  });

  it('DEC-157 [3] without the module capability on the Mechanic role Dedi is not listed and assigning him is 400', async () => {
    const { spkId, stepIds } = await spkWith();
    const step = stepIds[0] ?? fail();
    await testPool().query(
      `UPDATE role_permissions SET allowed = false WHERE role = 'Mechanic' AND permission_code = 'mechanic.execute'`,
    );
    try {
      const response = await assignees('rina', spkId, step);
      const names = ((await response.json()) as StepAssignees).users.map((u) => u.name);
      expect(names).toEqual(['Yusuf Admin']);
      const refused = await assign('rina', spkId, step, {
        userId: id.dedi,
        expectedAssigneeId: null,
      });
      expect(refused.status).toBe(400);
      expect(await messageOf(refused)).toBe('Pick an active user who can execute this step.');
    } finally {
      await testPool().query(
        `UPDATE role_permissions SET allowed = true WHERE role = 'Mechanic' AND permission_code = 'mechanic.execute'`,
      );
    }
  });

  it('REQ-ENG-011 a Locked step is assigned without a reason; the previous submit opens it and tells only its assignee', async () => {
    const { spkId, stepIds } = await spkWith(['Dummy', 'Dummy']);
    const [first, second] = stepIds as [number, number];
    const response = await assign('rina', spkId, second, {
      userId: id.dedi,
      expectedAssigneeId: null,
    });
    expect(response.status).toBe(200);
    expect(await auditsOf(second, 'step_assign')).toEqual([
      expect.objectContaining({
        before: { assignedTo: null },
        after: { assignedTo: { id: id.dedi, name: 'Dedi' } },
        reason: null,
      }),
    ]);
    expect((await start('agus', spkId, first)).status).toBe(200);
    expect((await submitStep(engine, 'agus', spkId, first, key())).status).toBe(200);
    expect(await noticesOf(id.dedi ?? 0, spkId, second, 'open')).toHaveLength(1);
    expect(await noticesOf(id.agus ?? 0, spkId, second, 'open')).toHaveLength(0);
  });

  it('AC-ENG-006 an assign is refused for a bad target, a missing reason or a stale view', async () => {
    const { spkId, stepIds } = await spkWith();
    const step = stepIds[0] ?? fail();
    await holdBy(step, id.agus ?? 0);
    const target = 'Pick an active user who can execute this step.';
    const cases: [unknown, number, string][] = [
      [
        { userId: id.dedi, expectedAssigneeId: id.agus },
        400,
        'Write a reason to reassign the step.',
      ],
      [
        { userId: id.dedi, reason: '  ', expectedAssigneeId: id.agus },
        400,
        'Write a reason to reassign the step.',
      ],
      [{ userId: id.rina, reason: 'x', expectedAssigneeId: id.agus }, 400, target],
      [{ userId: id.wawan, reason: 'x', expectedAssigneeId: id.agus }, 400, target],
      [{ userId: id.tono, reason: 'x', expectedAssigneeId: id.agus }, 400, target],
      [{ userId: 999999, reason: 'x', expectedAssigneeId: id.agus }, 400, target],
      [
        { userId: id.agus, reason: 'x', expectedAssigneeId: id.agus },
        400,
        'This step is already assigned to Agus.',
      ],
      [
        { userId: id.dedi, reason: 'x', expectedAssigneeId: null },
        409,
        'This step was assigned to someone else meanwhile. Reload the SPK.',
      ],
    ];
    for (const [body, status, message] of cases) {
      const response = await assign('rina', spkId, step, body);
      expect([response.status, await messageOf(response)], JSON.stringify(body)).toEqual([
        status,
        message,
      ]);
    }
    expect(await holderOf(step)).toBe(id.agus);
    expect(await auditsOf(step, 'step_reassign')).toEqual([]);
  });

  it('DEC-156 an assign is 409 while the SPK waits for an amendment or the step is Submitted; 403 without step.assign', async () => {
    const amended = await spkWith(['Dummy'], 'Pending_Amendment');
    const refused = await assign('rina', amended.spkId, amended.stepIds[0] ?? 0, {
      userId: id.dedi,
      expectedAssigneeId: null,
    });
    expect(refused.status).toBe(409);
    expect(await messageOf(refused)).toBe('The steps of this SPK cannot be assigned now.');

    const { spkId, stepIds } = await spkWith(['No_Time_Assign', 'Dummy']);
    const step = stepIds[0] ?? fail();
    expect((await submitStep(engine, 'agus', spkId, step, key())).status).toBe(200);
    const closed = await assign('rina', spkId, step, {
      userId: id.dedi,
      reason: 'x',
      expectedAssigneeId: id.agus,
    });
    expect(closed.status).toBe(409);
    expect(await messageOf(closed)).toBe('This step can no longer be assigned.');
    // DEC-157 [7]: the list answers the conflict and the capability apart.
    expect((await assignees('rina', spkId, step)).status).toBe(409);
    expect((await assignees('agus', spkId, stepIds[1] ?? 0)).status).toBe(403);
    expect(
      (
        await assign('agus', spkId, stepIds[1] ?? 0, {
          userId: id.dedi,
          expectedAssigneeId: null,
        })
      ).status,
    ).toBe(403);
  });

  it('DEC-59 a reassign changes only assigned_to, claimed_at and updated_at, and no time event', async () => {
    const { spkId, stepIds } = await spkWith();
    const step = stepIds[0] ?? fail();
    expect((await start('agus', spkId, step)).status).toBe(200);
    const before = await stepRow(step);
    const eventsSql = `SELECT count(*)::text AS n FROM step_time_events WHERE assignment_id = $1`;
    const events = await count(eventsSql, [step]);
    await engine.at(clock, '2026-12-05 09:30');
    const response = await assign('rina', spkId, step, {
      userId: id.dedi,
      reason: 'Shift change',
      expectedAssigneeId: id.agus,
    });
    expect(response.status).toBe(200);
    const after = await stepRow(step);
    const changed = Object.keys(after).filter(
      (column) => JSON.stringify(after[column]) !== JSON.stringify(before[column]),
    );
    expect(changed.sort()).toEqual(['assigned_to', 'claimed_at', 'updated_at']);
    expect((after.claimed_at as Date).toISOString()).toBe(
      FakeClock.atWib('2026-12-05 09:30').now().toISOString(),
    );
    expect(await count(eventsSql, [step])).toBe(events);
    expect(await auditsOf(step, 'step_reassign')).toEqual([
      expect.objectContaining({
        before: { assignedTo: { id: id.agus, name: 'Agus' } },
        after: { assignedTo: { id: id.dedi, name: 'Dedi' } },
        reason: 'Shift change',
        user_id: String(id.rina),
      }),
    ]);
  });

  it('DEC-156 releasing an Open step unassigns it and tells the active Planners, never the releaser', async () => {
    const { spkId, stepIds } = await spkWith();
    const step = stepIds[0] ?? fail();
    await holdBy(step, id.agus ?? 0);
    const missing = await release('agus', spkId, step, { reason: ' ' });
    expect(missing.status).toBe(400);
    const issues = ((await missing.json()) as { issues: { message: string }[] }).issues;
    expect(issues.map((issue) => issue.message)).toEqual(['Write a reason to release the step.']);

    const response = await release('agus', spkId, step, { reason: 'Shift ended' });
    expect(response.status).toBe(200);
    expect(await holderOf(step)).toBeNull();
    expect((await stepRow(step)).claimed_at).toBeNull();
    expect(await auditsOf(step, 'step_release')).toEqual([
      expect.objectContaining({
        before: { assignedTo: { id: id.agus, name: 'Agus' } },
        after: { assignedTo: null },
        reason: 'Shift ended',
      }),
    ]);
    for (const planner of [id.rina, id.nina]) {
      const notices = await noticesOf(planner ?? 0, spkId, step, 'release');
      expect(notices).toHaveLength(1);
      expect(notices[0]?.title).toMatch(/step 1 .* was released$/);
      expect(notices[0]?.body).toContain('Shift ended');
      expect(notices[0]?.body).toContain('Agus');
    }
    expect(await noticesOf(id.agus ?? 0, spkId, step, 'release')).toHaveLength(0);
    // Released, it is open to every executor again.
    expect((await workspace('dedi', spkId, step)).allowedActions).toContain('start');

    const unassigned = await release('agus', spkId, step, { reason: 'Again' });
    expect(unassigned.status).toBe(409);
    expect(await messageOf(unassigned)).toBe('This step is not assigned.');
  });

  it('DEC-156 a running step is paused before its release; another executor resumes and claims it', async () => {
    const { spkId, stepIds } = await spkWith();
    const step = stepIds[0] ?? fail();
    expect((await start('agus', spkId, step)).status).toBe(200);
    const running = await release('agus', spkId, step, { reason: 'Going home' });
    expect(running.status).toBe(409);
    expect(await messageOf(running)).toBe('Pause the step before you release it.');

    expect((await pause('agus', spkId, step)).status).toBe(200);
    const other = await release('dedi', spkId, step, { reason: 'Mine now' });
    expect(other.status).toBe(403);
    expect(await messageOf(other)).toBe('Only the assignee of this step may release it.');
    expect((await release('agus', spkId, step, { reason: 'Going home' })).status).toBe(200);
    expect((await resume('dedi', spkId, step)).status).toBe(200);
    expect(await holderOf(step)).toBe(id.dedi);
  });

  it('DEC-157 [1] an In_Progress step of a module without work time is released at any time', async () => {
    const { spkId, stepIds } = await spkWith(['No_Time_Assign']);
    const step = stepIds[0] ?? fail();
    await testPool().query(`UPDATE spk_assignments SET status = 'In_Progress' WHERE id = $1`, [
      step,
    ]);
    await holdBy(step, id.agus ?? 0);
    expect((await release('agus', spkId, step, { reason: 'Wrong person' })).status).toBe(200);
    expect(await holderOf(step)).toBeNull();
  });

  it('DEC-157 [13] the System Admin releases a held step; only the Planners are told; the audit keeps the holder', async () => {
    const { spkId, stepIds } = await spkWith();
    const step = stepIds[0] ?? fail();
    await holdBy(step, id.agus ?? 0);
    expect((await release('yusuf', spkId, step, { reason: 'Admin release' })).status).toBe(200);
    expect(await auditsOf(step, 'step_release')).toEqual([
      expect.objectContaining({
        before: { assignedTo: { id: id.agus, name: 'Agus' } },
        user_id: String(id.yusuf),
      }),
    ]);
    expect(await noticesOf(id.agus ?? 0, spkId, step, 'release')).toHaveLength(0);
    expect(await noticesOf(id.rina ?? 0, spkId, step, 'release')).toHaveLength(1);
  });

  it('DEC-157 [2] A to B to A to B tells B twice', async () => {
    const { spkId, stepIds } = await spkWith();
    const step = stepIds[0] ?? fail();
    const to = (userId: number | undefined, from: number | null) =>
      assign('rina', spkId, step, {
        userId,
        expectedAssigneeId: from,
        ...(from === null ? {} : { reason: 'Swap' }),
      });
    expect((await to(id.agus, null)).status).toBe(200);
    expect((await to(id.dedi, id.agus ?? 0)).status).toBe(200);
    expect((await to(id.agus, id.dedi ?? 0)).status).toBe(200);
    expect((await to(id.dedi, id.agus ?? 0)).status).toBe(200);
    const toDedi = (await noticesOf(id.dedi ?? 0, spkId, step, 'assign')).filter((n) =>
      n.title.endsWith('is assigned to you'),
    );
    expect(toDedi).toHaveLength(2);
  });

  it('NFR-01 a replay with the same key answers the same body and writes one audit record', async () => {
    const { spkId, stepIds } = await spkWith();
    const step = stepIds[0] ?? fail();
    const body = { userId: id.dedi, expectedAssigneeId: null };
    const first = await assign('rina', spkId, step, body, 'assign-replay');
    const second = await assign('rina', spkId, step, body, 'assign-replay');
    expect(first.status).toBe(200);
    expect(second.status).toBe(first.status);
    expect(await second.json()).toEqual(await first.json());
    expect(await auditsOf(step, 'step_assign')).toHaveLength(1);
  });

  it('DEC-93 SPKDetail lists Assign for the Planner and Release for the holder of an Open step', async () => {
    const { spkId, stepIds } = await spkWith();
    const step = stepIds[0] ?? fail();
    await holdBy(step, id.agus ?? 0);
    const detailOf = async (who: string) =>
      (
        (await (
          await fetch(`${engine.baseUrl}/spks/${spkId}/detail`, { headers: engine.auth(who) })
        ).json()) as SpkDetailResponse
      ).detail.steps[0]?.allowedActions;
    expect(await detailOf('rina')).toEqual(['assign']);
    expect(await detailOf('agus')).toContain('release');
    expect(await detailOf('dedi')).toEqual([]);
  });
});

describe('DEC-157 [4] assign and release on concurrent transactions', () => {
  const both = <T>(a: Promise<T>, b: Promise<T>) => Promise.all([a, b]);

  it('DEC-157 [4] two assigns at once: one 200, one 409', async () => {
    const { spkId, stepIds } = await spkWith();
    const step = stepIds[0] ?? fail();
    const [a, b] = await both(
      assign('rina', spkId, step, { userId: id.agus, expectedAssigneeId: null }),
      assign('nina', spkId, step, { userId: id.dedi, expectedAssigneeId: null }),
    );
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(await auditsOf(step, 'step_assign')).toHaveLength(1);
  });

  it('DEC-157 [4] an assign with a Start of an unassigned step: never both succeed', async () => {
    const { spkId, stepIds } = await spkWith();
    const step = stepIds[0] ?? fail();
    const [assigned, started] = await both(
      assign('rina', spkId, step, { userId: id.dedi, expectedAssigneeId: null }),
      start('agus', spkId, step),
    );
    expect([assigned.status, started.status]).not.toEqual([200, 200]);
    expect(await holderOf(step)).toBe(assigned.status === 200 ? id.dedi : id.agus);
  });

  it('DEC-157 [4] a release with a Resume: at most one Resume event and one holder', async () => {
    const { spkId, stepIds } = await spkWith();
    const step = stepIds[0] ?? fail();
    expect((await start('agus', spkId, step)).status).toBe(200);
    expect((await pause('agus', spkId, step)).status).toBe(200);
    const [released, resumed] = await both(
      release('agus', spkId, step, { reason: 'Done for today' }),
      resume('agus', spkId, step),
    );
    const resumes = await count(
      `SELECT count(*)::text AS n FROM step_time_events WHERE assignment_id = $1 AND event = 'Resume'`,
      [step],
    );
    expect(resumes).toBeLessThanOrEqual(1);
    if (resumed.status === 200) expect(await holderOf(step)).toBe(id.agus);
    else expect(released.status).toBe(200);
  });

  it('DEC-157 [4] an assign with a release: exactly one wins and the holder matches it', async () => {
    const { spkId, stepIds } = await spkWith();
    const step = stepIds[0] ?? fail();
    await holdBy(step, id.agus ?? 0);
    const [assigned, released] = await both(
      assign('rina', spkId, step, {
        userId: id.dedi,
        reason: 'Swap',
        expectedAssigneeId: id.agus,
      }),
      release('agus', spkId, step, { reason: 'Leaving' }),
    );
    expect([assigned.status, released.status].filter((s) => s === 200)).toHaveLength(1);
    expect(await holderOf(step)).toBe(assigned.status === 200 ? id.dedi : null);
  });

  it('DEC-157 [4] an approver cancel with an assign: no assign lands on the cancelled SPK', async () => {
    const { spkId, stepIds } = await spkWith(['Dummy'], 'Active');
    const step = stepIds[0] ?? fail();
    const { rows } = await testPool().query<{ version: number }>(
      `SELECT version FROM spks WHERE id = $1`,
      [spkId],
    );
    const [cancelled, assigned] = await both(
      post('budi', `/spks/${spkId}/approver-cancel`, {
        version: rows[0]?.version,
        reason: 'Vehicle sold',
      }),
      assign('rina', spkId, step, { userId: id.dedi, expectedAssigneeId: null }),
    );
    expect(cancelled.status).toBe(200);
    if (assigned.status === 200) {
      // The assign committed first; the cancel then notified the new assignee (DEC-156).
      expect(await auditsOf(step, 'step_assign')).toHaveLength(1);
    } else {
      expect(assigned.status).toBe(409);
      expect(await holderOf(step)).toBeNull();
    }
  });
});
