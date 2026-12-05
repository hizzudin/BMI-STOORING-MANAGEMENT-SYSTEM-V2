import type {
  SpkDetailResponse,
  StepAction,
  StepDecisionResponse,
  StepVerificationResponse,
  StepWorkspaceResponse,
} from '@bmi/shared';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MODULES } from '../../../src/app.modules.js';
import { findContractBreaks, type ContractCase } from '../harness/allowed-actions-contract.js';
import { testPool } from '../harness/database.js';
import { FakeClock } from '../harness/fake-clock.js';
import {
  codelessRow,
  insertModuleRow,
  insertSpkWithSteps,
  insertVehicle,
  startEngineApp,
  stepAction,
  submitStep,
  testModule,
  type EngineApp,
} from '../harness/modules.js';

// TASK-205 (specs/design.md 5.29, DEC-154, DEC-155): Verify and Return with attempts on real
// transactions (REQ-ENG-005, REQ-ENG-007, REQ-ENG-010, REQ-ENG-015, BR-03, T12, AC-ENG-004, AC-ENG-005).

const clock = FakeClock.atWib('2026-12-05 08:00');

interface VerifyCall {
  stepId: number;
  statusInTx: string;
  selfVerified: boolean;
  note: string | null;
}
/** DEC-155 [1]: what the onVerify hook of the test module saw, each call inside the transaction. */
const verifyCalls: VerifyCall[] = [];
const hooked = testModule('Hooked', {
  onVerify: async (ctx, tx) => {
    const result = await tx.execute<{ status: string }>(
      sql`SELECT status FROM spk_assignments WHERE id = ${ctx.stepId}`,
    );
    verifyCalls.push({
      stepId: ctx.stepId,
      statusInTx: result.rows[0]?.status ?? '',
      selfVerified: ctx.selfVerified,
      note: ctx.note,
    });
  },
});
const throwing = testModule('Throwing', {
  onVerify: () => Promise.reject(new Error('module failure')),
});

let engine: EngineApp;
let vehicleId = 0;
let rina = 0;
let joko = 0;
let yusuf = 0;
let keys = 0;
const key = () => `step-verify-${(keys += 1)}`;

const json = async <T>(response: Response) => (await response.json()) as T;
const messageOf = async (response: Response) => (await json<{ message: string }>(response)).message;

const post = (who: string, path: string, body: unknown, idempotencyKey = key()) =>
  fetch(`${engine.baseUrl}${path}`, {
    method: 'POST',
    headers: {
      ...engine.auth(who),
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(body),
  });
const get = (who: string, path: string) =>
  fetch(`${engine.baseUrl}${path}`, { headers: engine.auth(who) });

const verify = (who: string, spkId: number, stepId: number, body: unknown = {}, k = key()) =>
  post(who, `/spks/${spkId}/steps/${stepId}/verify`, body, k);
const giveBack = (who: string, spkId: number, stepId: number, body: unknown, k = key()) =>
  post(who, `/spks/${spkId}/steps/${stepId}/return`, body, k);
const start = async (who: string, spkId: number, stepId: number) => {
  const response = await stepAction(engine, who, spkId, stepId, 'start', {}, key());
  expect(response.status, await response.clone().text()).toBe(200);
};
const submit = async (who: string, spkId: number, stepId: number) => {
  const response = await submitStep(engine, who, spkId, stepId, key());
  expect(response.status, await response.clone().text()).toBe(200);
};
const workspace = async (who: string, spkId: number, stepId: number) =>
  (await json<StepWorkspaceResponse>(await get(who, `/spks/${spkId}/steps/${stepId}`))).workspace;
const detail = async (who: string, spkId: number) => {
  const response = await get(who, `/spks/${spkId}/detail`);
  expect(response.status, await response.clone().text()).toBe(200);
  return (await json<SpkDetailResponse>(response)).detail;
};

const one = async <T extends Record<string, unknown>>(text: string, params: unknown[]) =>
  (await testPool().query<T>(text, params)).rows[0];
const count = async (text: string, params: unknown[]) =>
  Number((await one<{ n: string }>(text, params))?.n ?? 0);
const spkRow = (spkId: number) =>
  one<{ status: string; version: number }>(`SELECT status, version FROM spks WHERE id = $1`, [
    spkId,
  ]);
const stepRow = (stepId: number) =>
  one<{
    status: string;
    attempt_no: number;
    return_note: string | null;
    started_at: Date | null;
    start_entered: boolean;
    submitted_at: Date | null;
    executed_by: string | null;
    assigned_to: string | null;
    verified_by: string | null;
    verified_at: Date | null;
    self_verified: boolean;
  }>(`SELECT * FROM spk_assignments WHERE id = $1`, [stepId]);
const eventsOf = async (stepId: number) =>
  (
    await testPool().query<{
      attempt_no: number;
      event: string;
      note: string | null;
      actor_id: string;
    }>(
      `SELECT attempt_no, event, note, actor_id FROM step_time_events WHERE assignment_id = $1 ORDER BY attempt_no, id`,
      [stepId],
    )
  ).rows;
const setting = (name: string, value: unknown) =>
  testPool().query(
    `INSERT INTO app_settings (setting_key, setting_value) VALUES ($1, $2::jsonb)
     ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value`,
    [name, JSON.stringify(value)],
  );
/** DEC-155 [4]: the test grants step.verify to the Mechanic role to reach the BR-03 rule. */
const grantMechanicVerify = (allowed: boolean) =>
  testPool().query(
    `INSERT INTO role_permissions (role, permission_code, allowed) VALUES ('Mechanic', 'step.verify', $1)
     ON CONFLICT (role, permission_code) DO UPDATE SET allowed = EXCLUDED.allowed`,
    [allowed],
  );

/** An SPK of `size` steps of `module`, step 1 started and submitted by `submitter`. */
async function submitted(
  size = 2,
  submitter = 'joko',
  module = 'Dummy',
): Promise<{ spkId: number; stepIds: number[]; stepId: number }> {
  const { spkId, stepIds } = await insertSpkWithSteps(
    vehicleId,
    rina,
    Array.from({ length: size }, () => module),
  );
  const stepId = stepIds[0] ?? 0;
  await start(submitter, spkId, stepId);
  await submit(submitter, spkId, stepId);
  return { spkId, stepIds, stepId };
}

beforeAll(async () => {
  engine = await startEngineApp([...MODULES, hooked, throwing], clock);
  rina = await engine.account('rina', 'Planner');
  joko = await engine.account('joko', 'Mechanic');
  await engine.account('agus', 'Mechanic');
  yusuf = await engine.account('yusuf', 'System_Admin');
  vehicleId = await insertVehicle();
  for (const module of [...MODULES, hooked, throwing]) await insertModuleRow(module.contract.row);
  await insertModuleRow(codelessRow('No_Code', 'No code step'));
}, 120_000);

afterAll(async () => {
  await engine.app.close();
});

describe('TASK-205 AC-ENG-004 REQ-ENG-007 BR-03: never verify your own submit (DEC-154)', () => {
  it('AC-ENG-004 the Mechanic who submitted is refused with BR-03 even with step.verify', async () => {
    await grantMechanicVerify(true);
    try {
      const { spkId, stepId } = await submitted();
      const response = await verify('joko', spkId, stepId);
      expect(response.status).toBe(403);
      expect(await messageOf(response)).toBe('You submitted this step, so you cannot verify it.');
    } finally {
      await grantMechanicVerify(false);
    }
  });

  it('AC-ENG-004 a Mechanic without step.verify is refused with the plain 403', async () => {
    const { spkId, stepId } = await submitted();
    const response = await verify('joko', spkId, stepId);
    expect(response.status).toBe(403);
    expect(await messageOf(response)).toBe('You do not have permission to do this.');
  });

  it('REQ-ENG-007 the System Admin who submitted is refused while Live and Self-verified in Setup', async () => {
    const live = await submitted(2, 'yusuf');
    const refused = await verify('yusuf', live.spkId, live.stepId);
    expect(refused.status).toBe(403);
    expect(await messageOf(refused)).toBe('You submitted this step, so you cannot verify it.');

    await setting('system_mode', 'Setup');
    try {
      const setup = await submitted(2, 'yusuf');
      const response = await verify('yusuf', setup.spkId, setup.stepId);
      expect(response.status, await response.clone().text()).toBe(200);
      expect((await json<StepDecisionResponse>(response)).step.selfVerified).toBe(true);
      expect((await stepRow(setup.stepId))?.self_verified).toBe(true);
      // Setup mode lets only the System Admin in (DEC-56).
      expect((await detail('yusuf', setup.spkId)).steps[0]?.selfVerified).toBe(true);
    } finally {
      await setting('system_mode', 'Live');
    }
  });

  it("REQ-ENG-007 an earlier attempt's submitter may verify a later attempt submitted by someone else", async () => {
    await grantMechanicVerify(true);
    try {
      const { spkId, stepId } = await submitted();
      expect((await giveBack('rina', spkId, stepId, { note: 'Redo the photo.' })).status).toBe(200);
      await start('yusuf', spkId, stepId);
      await submit('yusuf', spkId, stepId);
      const response = await verify('joko', spkId, stepId);
      expect(response.status, await response.clone().text()).toBe(200);
    } finally {
      await grantMechanicVerify(false);
    }
  });
});

describe('TASK-205 AC-ENG-005 REQ-ENG-015 Return with a note starts a new attempt', () => {
  it('AC-ENG-005 return without a note is 400', async () => {
    const { spkId, stepId } = await submitted();
    for (const body of [{}, { note: '   ' }]) {
      const response = await giveBack('rina', spkId, stepId, body);
      expect(response.status).toBe(400);
    }
    expect((await stepRow(stepId))?.status).toBe('Submitted');
  });

  it('AC-ENG-005 with a note the workspace shows it, attempt 2, and Start is needed again', async () => {
    const { spkId, stepId } = await submitted();
    const response = await giveBack('rina', spkId, stepId, { note: 'Photo is blurry.' });
    expect(response.status, await response.clone().text()).toBe(200);
    const decision = await json<StepDecisionResponse>(response);
    expect(decision.step).toMatchObject({ status: 'Open', returnCount: 1, returned: true });

    expect(await stepRow(stepId)).toMatchObject({
      status: 'Open',
      attempt_no: 2,
      return_note: 'Photo is blurry.',
      started_at: null,
      start_entered: false,
      submitted_at: null,
      executed_by: String(joko),
      assigned_to: String(joko),
    });
    const page = await workspace('joko', spkId, stepId);
    expect(page.step.attemptNo).toBe(2);
    expect(page.step.returned).toMatchObject({
      by: { role: 'Planner' },
      note: 'Photo is blurry.',
    });
    // DEC-156: the returned step stays with its holder, who may release it while it is Open.
    expect(page.allowedActions).toEqual(['start', 'startEarlier', 'release']);
    const resubmit = await submitStep(engine, 'joko', spkId, stepId, key());
    expect(resubmit.status).toBe(409);
    expect(await messageOf(resubmit)).toBe('Press Start before you submit this step.');
  });

  it('REQ-ENG-015 start earlier before the Return is refused', async () => {
    await engine.at(clock, '2026-12-05 09:00');
    const { spkId, stepId } = await submitted();
    expect((await giveBack('rina', spkId, stepId, { note: 'Again.' })).status).toBe(200);
    await engine.at(clock, '2026-12-05 09:20');
    const response = await stepAction(
      engine,
      'joko',
      spkId,
      stepId,
      'start-earlier',
      { startedAt: '2026-12-05T08:59:00+07:00', reason: 'Forgot_Start' },
      key(),
    );
    expect(response.status).toBe(400);
    expect(await messageOf(response)).toBe('A step cannot start before it opened or was returned.');
  });

  it('REQ-ENG-015 a correction across the Return is refused both ways', async () => {
    await engine.at(clock, '2026-12-05 10:00');
    const { spkId, stepId } = await submitted();
    await engine.at(clock, '2026-12-05 10:10');
    expect((await giveBack('rina', spkId, stepId, { note: 'Again.' })).status).toBe(200);
    await engine.at(clock, '2026-12-05 10:20');
    await start('joko', spkId, stepId);
    await engine.at(clock, '2026-12-05 10:30');
    const idOf = async (event: string, attempt: number) =>
      Number(
        (
          await one<{ id: string }>(
            `SELECT id FROM step_time_events WHERE assignment_id = $1 AND event = $2 AND attempt_no = $3`,
            [stepId, event, attempt],
          )
        )?.id,
      );
    const correct = (eventId: number, newAt: string) =>
      stepAction(
        engine,
        'yusuf',
        spkId,
        stepId,
        'time-corrections',
        { eventId, newAt, reason: 'Check' },
        key(),
      );
    const late = await correct(await idOf('Submit', 1), '2026-12-05T10:15:00+07:00');
    expect(late.status).toBe(400);
    expect(await messageOf(late)).toBe(
      'The new time must stay between the events before and after it.',
    );
    const early = await correct(await idOf('Start', 2), '2026-12-05T10:05:00+07:00');
    expect(early.status).toBe(400);
  });
});

describe('TASK-205 REQ-ENG-005 Verify and Return in the engine', () => {
  it('REQ-ENG-005 verify stamps verified_by, verified_at and the Verify event with its note', async () => {
    await engine.at(clock, '2026-12-05 11:00');
    const { spkId, stepId } = await submitted();
    const before = await spkRow(spkId);
    const response = await verify('rina', spkId, stepId, { note: ' Good work. ' });
    expect(response.status, await response.clone().text()).toBe(200);
    const decision = await json<StepDecisionResponse>(response);
    expect(decision.spk).toEqual({ id: spkId, status: 'In_Progress', version: before?.version });
    expect(decision.step).toMatchObject({
      id: stepId,
      status: 'Verified',
      verifiedBy: { role: 'Planner' },
      selfVerified: false,
      returnCount: 0,
      returned: false,
      allowedActions: [],
    });
    const row = await stepRow(stepId);
    expect(row?.verified_by).toBe(String(rina));
    expect(row?.verified_at?.toISOString()).toBe(clock.now().toISOString());
    expect((await eventsOf(stepId)).at(-1)).toMatchObject({
      attempt_no: 1,
      event: 'Verify',
      note: 'Good work.',
      actor_id: String(rina),
    });
    expect((await spkRow(spkId))?.status).toBe('In_Progress');
  });

  it('REQ-ENG-005 return keeps later steps as they are', async () => {
    const { spkId, stepIds, stepId } = await submitted(3);
    expect((await giveBack('rina', spkId, stepId, { note: 'Redo.' })).status).toBe(200);
    expect((await stepRow(stepIds[1] ?? 0))?.status).toBe('Open');
    expect((await stepRow(stepIds[2] ?? 0))?.status).toBe('Locked');
    expect((await eventsOf(stepId)).at(-1)).toMatchObject({
      attempt_no: 2,
      event: 'Return',
      note: 'Redo.',
    });
  });

  it('REQ-ENG-005 T12 a Return in Pending_Verification moves the SPK back to In_Progress', async () => {
    const { spkId, stepId } = await submitted(1);
    const before = await spkRow(spkId);
    expect(before?.status).toBe('Pending_Verification');
    const response = await giveBack('rina', spkId, stepId, { note: 'Redo.' });
    expect(response.status).toBe(200);
    expect((await json<StepDecisionResponse>(response)).spk).toEqual({
      id: spkId,
      status: 'In_Progress',
      version: (before?.version ?? 0) + 1,
    });
    expect(
      await count(
        `SELECT count(*) AS n FROM audit_logs WHERE entity = 'spk' AND entity_id = $1 AND action = 'step_returned'`,
        [spkId],
      ),
    ).toBe(1);
  });

  it('REQ-ENG-005 a resubmit after a return runs T11 again and notices Step submitted with a2', async () => {
    const { spkId, stepId } = await submitted(1);
    expect((await giveBack('rina', spkId, stepId, { note: 'Redo.' })).status).toBe(200);
    await start('joko', spkId, stepId);
    await submit('joko', spkId, stepId);
    expect((await spkRow(spkId))?.status).toBe('Pending_Verification');
    expect(
      await count(
        `SELECT count(*) AS n FROM notifications WHERE user_id = $1 AND dedupe_key = $2`,
        [rina, `spk:${spkId}:step:${stepId}:submitted:a2`],
      ),
    ).toBe(1);
  });

  it('REQ-ENG-005 the last step submitted while an earlier one is returned does not run T11', async () => {
    const { spkId, stepIds, stepId } = await submitted(2);
    expect((await giveBack('rina', spkId, stepId, { note: 'Redo.' })).status).toBe(200);
    const last = stepIds[1] ?? 0;
    await start('agus', spkId, last);
    await submit('agus', spkId, last);
    expect((await spkRow(spkId))?.status).toBe('In_Progress');
    await start('joko', spkId, stepId);
    await submit('joko', spkId, stepId);
    expect((await spkRow(spkId))?.status).toBe('Pending_Verification');
  });

  it('REQ-ENG-005 Pending_Amendment refuses verify and return with 409', async () => {
    const { spkId, stepId } = await submitted();
    await testPool().query(`UPDATE spks SET status = 'Pending_Amendment' WHERE id = $1`, [spkId]);
    for (const response of [
      await verify('rina', spkId, stepId),
      await giveBack('rina', spkId, stepId, { note: 'Redo.' }),
    ]) {
      expect(response.status).toBe(409);
      expect(await messageOf(response)).toBe('The steps of this SPK cannot be verified now.');
    }
  });

  it('REQ-ENG-005 verify of a Skipped, Locked or Open step is 409', async () => {
    const { spkId, stepIds } = await submitted(3);
    const [, open = 0, locked = 0] = stepIds;
    expect(await messageOf(await verify('rina', spkId, open))).toBe('This step is not submitted.');
    expect((await verify('rina', spkId, locked)).status).toBe(409);
    await testPool().query(`UPDATE spk_assignments SET status = 'Skipped' WHERE id = $1`, [locked]);
    expect((await verify('rina', spkId, locked)).status).toBe(409);
  });

  it('REQ-ENG-005 verify and return in parallel: one 200, one 409', async () => {
    const { spkId, stepId } = await submitted();
    const statuses = (
      await Promise.all([
        verify('rina', spkId, stepId),
        giveBack('yusuf', spkId, stepId, { note: 'Redo.' }),
      ])
    ).map((r) => r.status);
    expect(statuses.sort()).toEqual([200, 409]);
  });

  it('REQ-ENG-005 NFR-01 a replay with the same key gives the same answer and one Verify', async () => {
    const { spkId, stepId } = await submitted();
    const same = key();
    const first = await verify('rina', spkId, stepId, {}, same);
    const second = await verify('rina', spkId, stepId, {}, same);
    expect(second.status).toBe(first.status);
    expect(await second.json()).toEqual(await first.json());
    expect((await eventsOf(stepId)).filter((e) => e.event === 'Verify')).toHaveLength(1);
  });

  it('REQ-ENG-005 the return notice reaches the assignee and the submitter, each once', async () => {
    const { spkId, stepIds } = await insertSpkWithSteps(vehicleId, rina, ['Dummy', 'Dummy']);
    const stepId = stepIds[0] ?? 0;
    await start('joko', spkId, stepId);
    await submit('yusuf', spkId, stepId);
    expect((await giveBack('rina', spkId, stepId, { note: 'Redo.' })).status).toBe(200);
    for (const user of [joko, yusuf]) {
      const links = (
        await testPool().query<{ link_record: string }>(
          `SELECT link_record FROM notifications WHERE user_id = $1 AND dedupe_key = $2`,
          [user, `spk:${spkId}:step:${stepId}:returned:a2`],
        )
      ).rows.map((row) => row.link_record);
      expect(links).toEqual([`/spk/${spkId}/steps/${stepId}`]);
    }
  });

  it('REQ-ENG-005 NFR-02 the audit records step_verify and step_return', async () => {
    const verified = await submitted();
    expect((await verify('rina', verified.spkId, verified.stepId, { note: 'OK' })).status).toBe(
      200,
    );
    const audit = await one<{ after: { status: string; selfVerified: boolean; note: string } }>(
      `SELECT after FROM audit_logs WHERE entity = 'spk_assignment' AND entity_id = $1 AND action = 'step_verify'`,
      [verified.stepId],
    );
    expect(audit?.after).toMatchObject({ status: 'Verified', selfVerified: false, note: 'OK' });

    const returned = await submitted();
    expect(
      (await giveBack('rina', returned.spkId, returned.stepId, { note: 'Redo.' })).status,
    ).toBe(200);
    const back = await one<{
      before: { attempt: number };
      after: { attempt: number; note: string };
    }>(
      `SELECT before, after FROM audit_logs WHERE entity = 'spk_assignment' AND entity_id = $1 AND action = 'step_return'`,
      [returned.stepId],
    );
    expect(back?.before.attempt).toBe(1);
    expect(back?.after).toMatchObject({ attempt: 2, note: 'Redo.' });
  });

  it('REQ-ENG-005 DEC-155 onVerify runs once inside the transaction, never on return or a refused verify', async () => {
    verifyCalls.length = 0;
    const refused = await insertSpkWithSteps(vehicleId, rina, ['Hooked']);
    expect((await verify('rina', refused.spkId, refused.stepIds[0] ?? 0)).status).toBe(409);
    const returned = await submitted(2, 'joko', 'Hooked');
    expect(
      (await giveBack('rina', returned.spkId, returned.stepId, { note: 'Redo.' })).status,
    ).toBe(200);
    expect(verifyCalls).toEqual([]);
    const { spkId, stepId } = await submitted(2, 'joko', 'Hooked');
    expect((await verify('rina', spkId, stepId, { note: 'Fine' })).status).toBe(200);
    expect(verifyCalls).toEqual([
      { stepId, statusInTx: 'Verified', selfVerified: false, note: 'Fine' },
    ]);
  });

  it('REQ-ENG-005 DEC-155 a throwing onVerify rolls the verify back', async () => {
    const { spkId, stepId } = await submitted(2, 'joko', 'Throwing');
    expect((await verify('rina', spkId, stepId)).status).toBe(500);
    expect((await stepRow(stepId))?.status).toBe('Submitted');
    expect((await eventsOf(stepId)).some((e) => e.event === 'Verify')).toBe(false);
  });

  it('REQ-ENG-005 verify of a step whose module has no code is 403; return stays allowed', async () => {
    const { spkId, stepIds } = await insertSpkWithSteps(vehicleId, rina, ['No_Code', 'No_Code']);
    const stepId = stepIds[0] ?? 0;
    await testPool().query(
      `UPDATE spk_assignments SET status = 'Submitted', submitted_at = now(), executed_by = $2 WHERE id = $1`,
      [stepId, joko],
    );
    await testPool().query(`UPDATE spks SET status = 'In_Progress' WHERE id = $1`, [spkId]);
    const refused = await verify('rina', spkId, stepId);
    expect(refused.status).toBe(403);
    expect(await messageOf(refused)).toBe('The module of this step is not available yet.');
    expect((await giveBack('rina', spkId, stepId, { note: 'Redo.' })).status).toBe(200);
  });

  it('REQ-ENG-015 returnCount 1 and returned true on the SPK detail, false after the resubmit', async () => {
    const { spkId, stepId } = await submitted();
    expect((await giveBack('rina', spkId, stepId, { note: 'Redo.' })).status).toBe(200);
    expect((await detail('rina', spkId)).steps[0]).toMatchObject({
      returnCount: 1,
      returned: true,
    });
    await start('joko', spkId, stepId);
    expect((await detail('rina', spkId)).steps[0]).toMatchObject({ returned: true });
    await submit('joko', spkId, stepId);
    expect((await detail('rina', spkId)).steps[0]).toMatchObject({
      status: 'Submitted',
      returnCount: 1,
      returned: false,
      allowedActions: ['verify', 'return'],
    });
  });
});

describe('TASK-205 REQ-ENG-010 the verification read', () => {
  it('REQ-ENG-010 lists the attachments by slot with their views, and the attempt and total times', async () => {
    await engine.at(clock, '2026-12-05 13:00');
    const { spkId, stepIds } = await insertSpkWithSteps(vehicleId, rina, ['Dummy', 'Dummy']);
    const [stepId = 0, other = 0] = stepIds;
    await start('joko', spkId, stepId);
    await engine.at(clock, '2026-12-05 13:10');
    const paused = await stepAction(
      engine,
      'joko',
      spkId,
      stepId,
      'pause',
      { reason: 'Waiting_Parts' },
      key(),
    );
    expect(paused.status).toBe(200);
    await engine.at(clock, '2026-12-05 13:20');
    expect((await stepAction(engine, 'joko', spkId, stepId, 'resume', {}, key())).status).toBe(200);
    await engine.at(clock, '2026-12-05 13:30');
    await submit('joko', spkId, stepId);
    expect((await giveBack('rina', spkId, stepId, { note: 'Add the invoice.' })).status).toBe(200);
    await engine.at(clock, '2026-12-05 14:00');
    await start('joko', spkId, stepId);
    await engine.at(clock, '2026-12-05 14:15');
    await submit('joko', spkId, stepId);

    const attach = async (step: number, slot: string, name: string) => {
      const base = `local/2026/12/${spkId}/${step}/${name.replace('.jpg', '')}`;
      const storageKey = `${base}.jpg`;
      await testPool().query(
        `INSERT INTO stored_files (storage_key, thumb_key, profile, mime_type, original_name, status,
           sha256, uploaded_by, attached_at)
         VALUES ($1, $2, 'Photo', 'image/jpeg', $3, 'Ready', repeat('a', 64), $4, now())`,
        [storageKey, `${base}_thumb.jpg`, name, joko],
      );
      await testPool().query(
        `INSERT INTO spk_attachments (spk_id, assignment_id, attachment_type, file_url, file_name, uploaded_by)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [spkId, step, slot, storageKey, name, joko],
      );
    };
    await attach(stepId, 'Repair_Photo', 'brake.jpg');
    await attach(stepId, 'Invoice', 'invoice.jpg');
    await attach(other, 'Repair_Photo', 'other.jpg');

    const response = await get('rina', `/spks/${spkId}/steps/${stepId}/verification`);
    expect(response.status, await response.clone().text()).toBe(200);
    const { verification } = await json<StepVerificationResponse>(response);
    expect(verification.slots.map((s) => [s.slot, s.files.map((f) => f.originalName)])).toEqual([
      ['Invoice', ['invoice.jpg']],
      ['Repair_Photo', ['brake.jpg']],
    ]);
    expect(verification.slots[0]?.files[0]?.thumbnailUrl).not.toBeNull();
    expect(verification.submitted).toMatchObject({ by: { role: 'Mechanic' }, onBehalfOf: null });
    expect(verification.times).toEqual({
      attemptNo: 2,
      workedSeconds: 15 * 60,
      pausedSeconds: 0,
      pauseReasons: [],
      totalWorkedSeconds: 35 * 60,
      totalPausedSeconds: 10 * 60,
    });
    expect(verification.step).toMatchObject({ attemptNo: 2, stepCount: 2, status: 'Submitted' });
    expect(verification.allowedActions).toEqual(['verify', 'return']);
    expect(verification.verifyRefusal).toBeNull();

    const mechanic = await json<StepVerificationResponse>(
      await get('joko', `/spks/${spkId}/steps/${stepId}/verification`),
    );
    expect(mechanic.verification.allowedActions).toEqual([]);
    expect(mechanic.verification.verifyRefusal).toBeNull();
  });

  it('REQ-ENG-010 the submitter who may verify in principle sees why Verify is refused', async () => {
    const { spkId, stepId } = await submitted(2, 'yusuf');
    const { verification } = await json<StepVerificationResponse>(
      await get('yusuf', `/spks/${spkId}/steps/${stepId}/verification`),
    );
    expect(verification.allowedActions).not.toContain('verify');
    expect(verification.allowedActions).toContain('return');
    expect(verification.verifyRefusal).toBe('You submitted this step, so you cannot verify it.');
  });

  it('REQ-ENG-010 a step not submitted yet reads with no submitter, no times and no files', async () => {
    const { spkId, stepIds } = await insertSpkWithSteps(vehicleId, rina, ['Dummy', 'Dummy']);
    const response = await get('rina', `/spks/${spkId}/steps/${stepIds[0] ?? 0}/verification`);
    expect(response.status, await response.clone().text()).toBe(200);
    const { verification } = await json<StepVerificationResponse>(response);
    expect(verification.submitted).toBeNull();
    expect(verification.times).toBeNull();
    expect(verification.slots).toEqual([]);
    expect(verification.allowedActions).not.toContain('verify');
  });

  it('REQ-ENG-010 the verification of an unknown SPK is 404', async () => {
    const response = await get('rina', `/spks/2147483000/steps/1/verification`);
    expect(response.status).toBe(404);
  });
});

describe('TASK-205 REQ-IAM-014 DEC-93 verify and return pass the allowedActions contract', () => {
  const DECISIONS = ['verify', 'return'] as const satisfies readonly StepAction[];

  it('REQ-ENG-005 the listed decisions are the accepted ones, on the SPK detail and the step page', async () => {
    const caseOf = (
      who: string,
      submitter: string,
      label: string,
      read: 'detail' | 'workspace',
    ): ContractCase<StepAction> => ({
      label: `${label} (${read})`,
      listed: async () => {
        const { spkId, stepId } = await submitted(2, submitter);
        const actions =
          read === 'detail'
            ? ((await detail(who, spkId)).steps[0]?.allowedActions ?? [])
            : (await workspace(who, spkId, stepId)).allowedActions;
        return actions.filter((a) => (DECISIONS as readonly string[]).includes(a));
      },
      send: async (action) => {
        const { spkId, stepId } = await submitted(2, submitter);
        const response =
          action === 'verify'
            ? await verify(who, spkId, stepId)
            : await giveBack(who, spkId, stepId, { note: 'Contract.' });
        return response.status;
      },
    });
    const reads = ['detail', 'workspace'] as const;
    const live = reads.flatMap((read) => [
      caseOf('rina', 'joko', 'Planner on a Mechanic submit', read),
      caseOf('joko', 'joko', 'Mechanic on its own submit', read),
      caseOf('yusuf', 'yusuf', 'System Admin on its own submit, Live', read),
    ]);
    expect(await findContractBreaks<StepAction>(DECISIONS, live, [403, 409])).toEqual([]);

    await setting('system_mode', 'Setup');
    try {
      const setup = reads.map((read) =>
        caseOf('yusuf', 'yusuf', 'System Admin on its own submit, Setup', read),
      );
      expect(await findContractBreaks<StepAction>(DECISIONS, setup, [403, 409])).toEqual([]);
    } finally {
      await setting('system_mode', 'Live');
    }
  });
});
