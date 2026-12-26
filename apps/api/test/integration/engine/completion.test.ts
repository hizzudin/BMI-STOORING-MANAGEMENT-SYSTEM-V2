import type {
  CompletionReviewResponse,
  SpkDetailResponse,
  SpkStatus,
  AsgStatus,
} from '@bmi/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testPool } from '../harness/database.js';
import { insertLinearWorkflowEdges } from '../harness/workflow.js';
import { FakeClock } from '../harness/fake-clock.js';
import {
  codelessRow,
  insertModuleRow,
  insertVehicle,
  startEngineApp,
  testModule,
  type EngineApp,
} from '../harness/modules.js';
import { insertPart } from '../harness/parts.js';

// TASK-210 (specs/design.md 5.34, DEC-166, DEC-167, DEC-168): the completion request and the
// completion decisions on real transactions (REQ-ENG-006, AC-ENG-002, BR-05, BR-16, T13, T14,
// TX-13, FLW-PLN-07, FLW-APR-03).

const clock = FakeClock.atWib('2026-12-08 08:00');

let engine: EngineApp;
let vehicleId = 0;
let planner = 0;
let plannerTwo = 0;
let supervisor = 0;
let mechanic = 0;
let sequence = 0;
let keys = 0;
const key = () => `completion-${(keys += 1)}`;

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

const request = (who: string, spkId: number, version: number, k = key()) =>
  post(who, `/spks/${spkId}/request-completion`, { version }, k);
const approve = (who: string, spkId: number, version: number, k = key()) =>
  post(who, `/approvals/spk/${spkId}/completion/approve`, { version }, k);
const reject = (who: string, spkId: number, version: number, reason: string, k = key()) =>
  post(who, `/approvals/spk/${spkId}/completion/reject`, { version, reason }, k);

const detail = async (who: string, spkId: number) => {
  const response = await get(who, `/spks/${spkId}/detail`);
  expect(response.status, await response.clone().text()).toBe(200);
  return (await json<SpkDetailResponse>(response)).detail;
};
const review = async (who: string, spkId: number) => {
  const response = await get(who, `/approvals/spk/${spkId}/completion`);
  expect(response.status, await response.clone().text()).toBe(200);
  return (await json<CompletionReviewResponse>(response)).review;
};

const one = async <T extends Record<string, unknown>>(text: string, params: unknown[]) =>
  (await testPool().query<T>(text, params)).rows[0];
const spkRow = (spkId: number) =>
  one<{
    status: string;
    version: number;
    completion_requested_at: Date | null;
    completion_approved_by: string | null;
    completed_at: Date | null;
  }>(
    'SELECT status, version, completion_requested_at, completion_approved_by, completed_at FROM spks WHERE id = $1',
    [spkId],
  );
const approvalRows = async (spkId: number) =>
  (
    await testPool().query<{
      stage: string;
      action: string;
      acted_by: string;
      note: string | null;
    }>('SELECT stage, action, acted_by, note FROM spk_approvals WHERE spk_id = $1 ORDER BY id', [
      spkId,
    ])
  ).rows;
const noticeTitles = async (userId: number) =>
  (
    await testPool().query<{ title: string }>(
      'SELECT title FROM notifications WHERE user_id = $1 ORDER BY id',
      [userId],
    )
  ).rows.map((row) => row.title);

const setting = (key: string, value: unknown) =>
  testPool().query(
    `INSERT INTO app_settings (setting_key, setting_value) VALUES ($1, $2::jsonb)
     ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value`,
    [key, JSON.stringify(value)],
  );

/** An SPK written while Draft (the freeze trigger), then moved to `status`; every step Verified. */
async function seedSpk(
  options: {
    creator?: number;
    status?: SpkStatus;
    steps?: AsgStatus[];
    requestedAt?: Date | null;
  } = {},
): Promise<{ spkId: number; stepIds: number[]; version: number }> {
  sequence += 1;
  const status = options.status ?? 'Pending_Verification';
  const steps = options.steps ?? ['Verified', 'Verified'];
  const { rows } = await testPool().query<{ id: string }>(
    `INSERT INTO spks (spk_number, vehicle_id, title, category, request_source, description, status,
       priority, created_by)
     VALUES ($1, $2, 'Complete me', 'PM', 'Manual_Planner', 'PM service.', 'Draft', 'Normal', $3)
     RETURNING id`,
    [`SPK-CMP-E2E-${process.pid}-${sequence}`, vehicleId, options.creator ?? planner],
  );
  const spkId = Number(rows[0]?.id);
  const stepIds: number[] = [];
  for (const [index, stepStatus] of steps.entries()) {
    const { rows: step } = await testPool().query<{ id: string }>(
      `INSERT INTO spk_assignments (spk_id, sequence_no, module, executor_roles, verifier_role,
         status, opened_at, submitted_at, executed_by, verified_by, verified_at)
       VALUES ($1, $2, 'Dummy', '{Mechanic}', 'Planner', $3, $4, $4, $5, $6, $4) RETURNING id`,
      [spkId, index + 1, stepStatus, new Date('2026-12-07T02:00:00Z'), mechanic, supervisor],
    );
    stepIds.push(Number(step[0]?.id));
  }
  await insertLinearWorkflowEdges(spkId);
  const { rows: updated } = await testPool().query<{ version: number }>(
    `UPDATE spks SET status = $2, completion_requested_at = $3 WHERE id = $1 RETURNING version`,
    [spkId, status, options.requestedAt ?? null],
  );
  if (options.requestedAt) {
    await testPool().query(
      `INSERT INTO spk_approvals (spk_id, stage, action, acted_by, approver_role, acted_at)
       VALUES ($1, 'Completion', 'Request_Completion', $2, 'Planner', $3)`,
      [spkId, options.creator ?? planner, options.requestedAt],
    );
  }
  return { spkId, stepIds, version: Number(updated[0]?.version ?? 1) };
}

beforeAll(async () => {
  await insertModuleRow(codelessRow('Dummy', 'Dummy step'));
  vehicleId = await insertVehicle();
  engine = await startEngineApp([testModule('Dummy')], clock);
  planner = await engine.account('planner', 'Planner');
  plannerTwo = await engine.account('plannerTwo', 'Planner');
  supervisor = await engine.account('supervisor', 'Supervisor');
  mechanic = await engine.account('mechanic', 'Mechanic');
  await engine.account('admin', 'System_Admin');
  await setting('planner_approval_kinds', []);
  await setting('planner_approval_until', null);
});

afterAll(async () => {
  await engine.app.close();
});

describe('TASK-210 completion request and approval', () => {
  it('AC-ENG-002 a step not verified refuses the request 409 with the sentence and hides the action', async () => {
    const { spkId, version } = await seedSpk({ steps: ['Verified', 'Submitted'] });
    const before = await detail('planner', spkId);
    expect(before.completion.allowedActions).not.toContain('request');
    expect(before.completion.refusal).toBe(
      'Every required step, gateway and split decision must be complete before completion approval can be requested or approved.',
    );
    const response = await request('planner', spkId, version);
    expect(response.status).toBe(409);
    expect(await messageOf(response)).toBe(
      'Every required step, gateway and split decision must be complete before completion approval can be requested or approved.',
    );
    expect((await spkRow(spkId))?.completion_requested_at).toBeNull();
    expect(await approvalRows(spkId)).toHaveLength(0);
  });

  it('REQ-ENG-006 DEC-166 a Planner requests completion: the request row, the audit and the notice', async () => {
    const { spkId, version } = await seedSpk();
    const before = await detail('planner', spkId);
    expect(before.completion.allowedActions).toContain('request');
    const response = await request('planner', spkId, version);
    expect(response.status, await response.clone().text()).toBe(200);
    const body = await json<{ spk: { version: number; status: string } }>(response);
    expect(body.spk).toMatchObject({ status: 'Pending_Verification', version: version + 1 });
    const row = await spkRow(spkId);
    expect(row?.status).toBe('Pending_Verification');
    expect(row?.completion_requested_at).not.toBeNull();
    expect(await approvalRows(spkId)).toEqual([
      { stage: 'Completion', action: 'Request_Completion', acted_by: String(planner), note: null },
    ]);
    expect(await noticeTitles(supervisor)).toContain(
      `${
        (await one<{ spk_number: string }>('SELECT spk_number FROM spks WHERE id = $1', [spkId]))
          ?.spk_number
      } waits for completion approval`,
    );
    // After the request the Planner may not ask again, and the Supervisor sees the decision.
    const after = await detail('planner', spkId);
    expect(after.completion.allowedActions).not.toContain('request');
    expect(after.completion.refusal).toBe('This SPK is already waiting for completion approval.');
    const asApprover = await detail('supervisor', spkId);
    expect(asApprover.completion.allowedActions).toEqual(['approve', 'reject']);
  });

  it('T13 DEC-166 the Supervisor approves: Completed with the stamp and the notice', async () => {
    const { spkId } = await seedSpk({ requestedAt: new Date('2026-12-08T00:00:00Z') });
    const before = await spkRow(spkId);
    const response = await approve('supervisor', spkId, before?.version ?? 1);
    expect(response.status, await response.clone().text()).toBe(200);
    const row = await spkRow(spkId);
    expect(row?.status).toBe('Completed');
    expect(row?.completion_approved_by).toBe(String(supervisor));
    expect(row?.completed_at).not.toBeNull();
    const rows = await approvalRows(spkId);
    expect(rows.some((one) => one.stage === 'Completion' && one.action === 'Approve')).toBe(true);
    expect(await noticeTitles(planner)).toContain(
      `${
        (await one<{ spk_number: string }>('SELECT spk_number FROM spks WHERE id = $1', [spkId]))
          ?.spk_number
      } is completed`,
    );
    // DEC-167 [B3]: the decided review still opens, with its stamp.
    const decided = await review('supervisor', spkId);
    expect(decided.status).toBe('Completed');
    expect(decided.decision?.action).toBe('Approve');
    expect(decided.version).toBe((before?.version ?? 1) + 1);
  });

  it('T14 DEC-167 the Supervisor rejects with a reason: still Pending Verification, the request cleared', async () => {
    const { spkId } = await seedSpk({ requestedAt: new Date('2026-12-08T00:00:00Z') });
    const before = await spkRow(spkId);
    const response = await reject(
      'supervisor',
      spkId,
      before?.version ?? 1,
      'The air dryer is missing.',
    );
    expect(response.status, await response.clone().text()).toBe(200);
    const row = await spkRow(spkId);
    expect(row?.status).toBe('Pending_Verification');
    expect(row?.completion_requested_at).toBeNull();
    const rows = await approvalRows(spkId);
    expect(rows.find((one) => one.action === 'Reject')?.note).toBe('The air dryer is missing.');
    expect(await noticeTitles(planner)).toContain(
      `Completion of ${
        (await one<{ spk_number: string }>('SELECT spk_number FROM spks WHERE id = $1', [spkId]))
          ?.spk_number
      } was rejected`,
    );
  });

  it('AC-APR-004 a rejection without a reason is 400', async () => {
    const { spkId } = await seedSpk({ requestedAt: new Date('2026-12-08T00:00:00Z') });
    const before = await spkRow(spkId);
    const response = await post('supervisor', `/approvals/spk/${spkId}/completion/reject`, {
      version: before?.version ?? 1,
    });
    expect(response.status).toBe(400);
    expect(await messageOf(response)).toBe('Give a reason to reject.');
  });

  it('DEC-167 [S2] the requester may not approve its own request but may reject it', async () => {
    await setting('planner_approval_kinds', ['spk_completion']);
    try {
      const first = await seedSpk({ creator: planner });
      const firstVersion = (await spkRow(first.spkId))?.version ?? 1;
      expect((await request('plannerTwo', first.spkId, firstVersion)).status).toBe(200);
      const afterRequest = (await spkRow(first.spkId))?.version ?? 2;
      const refused = await approve('plannerTwo', first.spkId, afterRequest);
      expect(refused.status).toBe(403);
      expect(await messageOf(refused)).toBe(
        'You requested this completion, so you cannot approve it.',
      );

      const second = await seedSpk({ creator: plannerTwo });
      const secondVersion = (await spkRow(second.spkId))?.version ?? 1;
      expect((await request('planner', second.spkId, secondVersion)).status).toBe(200);
      const plannerVersion = (await spkRow(second.spkId))?.version ?? 2;
      // The creator (plannerTwo) never approves, whatever the switch says.
      const creator = await approve('plannerTwo', second.spkId, plannerVersion);
      expect(creator.status).toBe(403);
      expect(await messageOf(creator)).toBe('You cannot decide an item you created.');
      // The requester rejects, which is allowed.
      expect(
        (await reject('planner', second.spkId, plannerVersion, 'Not finished yet.')).status,
      ).toBe(200);
    } finally {
      await setting('planner_approval_kinds', []);
    }
  });

  it('DEC-167 [I4] a completion that was not requested is refused 409 with its sentence', async () => {
    const { spkId, version } = await seedSpk();
    const response = await approve('supervisor', spkId, version);
    expect(response.status).toBe(409);
    expect(await messageOf(response)).toBe('This SPK is not waiting for completion approval.');
  });

  it('DEC-167 [S10] two decisions in parallel: one 200 and one 403, one decision row', async () => {
    const { spkId } = await seedSpk({ requestedAt: new Date('2026-12-08T00:00:00Z') });
    const version = (await spkRow(spkId))?.version ?? 1;
    const [approveResponse, rejectResponse] = await Promise.all([
      approve('supervisor', spkId, version),
      reject('supervisor', spkId, version, 'Second decision.'),
    ]);
    expect([approveResponse.status, rejectResponse.status].sort()).toEqual([200, 403]);
    // Winner-agnostic: the state and the one decision row follow whichever call won.
    const winnerApprove = approveResponse.status === 200;
    const row = await spkRow(spkId);
    expect(row?.status).toBe(winnerApprove ? 'Completed' : 'Pending_Verification');
    const decisions = (await approvalRows(spkId)).filter(
      (one) => one.action === 'Approve' || one.action === 'Reject',
    );
    expect(decisions).toHaveLength(1);
    expect(decisions[0]?.action).toBe(winnerApprove ? 'Approve' : 'Reject');
  });

  it('NFR-03 a stale version on approve is 409', async () => {
    const { spkId } = await seedSpk({ requestedAt: new Date('2026-12-08T00:00:00Z') });
    const version = (await spkRow(spkId))?.version ?? 1;
    await testPool().query('UPDATE spks SET version = version + 1 WHERE id = $1', [spkId]);
    const response = await approve('supervisor', spkId, version);
    expect(response.status).toBe(409);
  });

  it('BR-16 a Completed SPK refuses the request, a verify and an approver cancel', async () => {
    const { spkId, stepIds } = await seedSpk({ status: 'Completed' });
    const version = (await spkRow(spkId))?.version ?? 1;
    expect((await request('planner', spkId, version)).status).toBe(409);
    const verify = await post('admin', `/spks/${spkId}/steps/${stepIds[0]}/verify`, {}, key());
    expect(verify.status, await verify.clone().text()).toBe(409);
    const cancel = await post(
      'supervisor',
      `/spks/${spkId}/approver-cancel`,
      { version, reason: 'Too late.' },
      key(),
    );
    // DEC-140: the state policy refuses a final SPK with 403 and its sentence.
    expect(cancel.status).toBe(403);
    expect(await messageOf(cancel)).toBe('This SPK is already Completed or Cancelled.');
  });

  it('DEC-167 [S12] an approver cancel on a waiting completion clears the request', async () => {
    const { spkId } = await seedSpk({ requestedAt: new Date('2026-12-08T00:00:00Z') });
    const version = (await spkRow(spkId))?.version ?? 1;
    const response = await post(
      'supervisor',
      `/spks/${spkId}/approver-cancel`,
      { version, reason: 'Vehicle sold.' },
      key(),
    );
    expect(response.status, await response.clone().text()).toBe(200);
    const row = await spkRow(spkId);
    expect(row?.status).toBe('Cancelled');
    expect(row?.completion_requested_at).toBeNull();
  });

  it('DEC-167 [B1, B2, N3] the review carries the verified times, the used parts and the empty evidence', async () => {
    const { spkId, stepIds } = await seedSpk({ requestedAt: new Date('2026-12-08T00:00:00Z') });
    await insertPart('FILTER-E2E');
    await testPool().query(
      `INSERT INTO spk_parts (spk_id, assignment_id, sku, part_name, for_step, planned_qty, qty, unit_price)
       VALUES ($1, $2, 'FILTER-E2E', 'Oil filter', 'Stock', 1, 1, 85000)`,
      [spkId, stepIds[0]],
    );
    const reviewBody = await review('supervisor', spkId);
    expect(reviewBody.steps[0]?.verifiedAt).toBe(new Date('2026-12-07T02:00:00Z').toISOString());
    expect(reviewBody.steps[0]?.verifiedBy?.name).toBeTruthy();
    expect(reviewBody.lines).toEqual([
      {
        item: 'Oil filter',
        source: 'Warehouse',
        quantity: '1',
        unit: null,
        price: '85000.0000',
        total: '85000.00',
        step: 'Dummy step',
      },
    ]);
    expect(reviewBody.evidence).toEqual([]);
    expect(reviewBody.costs.total).toBe('0.00');
    expect(reviewBody.allowedActions).toEqual(['approve', 'reject']);
  });

  it('REQ-APR-002 DEC-167 the inbox lists the completion item and its chip', async () => {
    const { spkId } = await seedSpk({ requestedAt: new Date('2026-12-08T00:00:00Z') });
    const response = await get('supervisor', '/approvals/spk');
    expect(response.status).toBe(200);
    const body = await json<{ items: { spkId: number; kind: string }[] }>(response);
    expect(body.items.some((item) => item.spkId === spkId && item.kind === 'Completion')).toBe(
      true,
    );
  });

  it('REQ-APR-007 DEC-167 [S5] History lists a completion decision with its requester', async () => {
    const { spkId } = await seedSpk({
      requestedAt: new Date('2026-12-08T00:00:00Z'),
      creator: plannerTwo,
    });
    const version = (await spkRow(spkId))?.version ?? 1;
    expect((await approve('supervisor', spkId, version)).status).toBe(200);
    const response = await get('supervisor', '/approvals/history');
    expect(response.status).toBe(200);
    const body = await json<{
      items: { spkId: number; kind: string; requestedBy: { name: string } }[];
    }>(response);
    const row = body.items.find((item) => item.spkId === spkId);
    expect(row?.kind).toBe('Completion');
    expect(row?.requestedBy.name).toBeTruthy();
  });

  it('NFR-01 the same key replays the request with one row', async () => {
    const { spkId, version } = await seedSpk();
    const same = key();
    expect((await request('planner', spkId, version, same)).status).toBe(200);
    const again = await request('planner', spkId, version, same);
    expect(again.status).toBe(200);
    const rows = await approvalRows(spkId);
    expect(rows.filter((one) => one.action === 'Request_Completion')).toHaveLength(1);
  });

  it('DEC-167 [C1] a rejected completion requested again waits with no decision', async () => {
    const { spkId } = await seedSpk();
    let version = (await spkRow(spkId))?.version ?? 1;
    expect((await request('planner', spkId, version)).status).toBe(200);
    version = (await spkRow(spkId))?.version ?? version + 1;
    expect((await reject('supervisor', spkId, version, 'Not finished.')).status).toBe(200);
    version = (await spkRow(spkId))?.version ?? version + 1;
    expect((await request('planner', spkId, version)).status).toBe(200);
    const second = await review('supervisor', spkId);
    expect(second.waiting).toBe(true);
    expect(second.decision).toBeNull();
    expect(second.allowedActions).toEqual(['approve', 'reject']);
  });

  it('DEC-166 [I3] the inbox kind filter reads only the asked kind', async () => {
    await seedSpk({ requestedAt: new Date('2026-12-08T00:00:00Z') });
    const completionResponse = await get('supervisor', '/approvals/spk?kind=Completion');
    expect(completionResponse.status).toBe(200);
    const completionBody = await json<{ items: { kind: string }[] }>(completionResponse);
    expect(completionBody.items.length).toBeGreaterThan(0);
    expect(completionBody.items.every((item) => item.kind === 'Completion')).toBe(true);
    const creationResponse = await get('supervisor', '/approvals/spk?kind=Creation');
    const creationBody = await json<{ items: { kind: string }[] }>(creationResponse);
    expect(creationBody.items.every((item) => item.kind === 'Creation')).toBe(true);
  });

  it('DEC-167 [I7] two concurrent requests: one 200 and one 409, one request row', async () => {
    const { spkId } = await seedSpk();
    const version = (await spkRow(spkId))?.version ?? 1;
    const [first, second] = await Promise.all([
      request('planner', spkId, version),
      request('planner', spkId, version),
    ]);
    expect([first.status, second.status].sort()).toEqual([200, 409]);
    expect(
      (await approvalRows(spkId)).filter((one) => one.action === 'Request_Completion'),
    ).toHaveLength(1);
  });

  it('DEC-205/DEC-206 [I7] a request after a Return is refused with the graph sentence while the SPK is In_Progress', async () => {
    const { spkId, stepIds } = await seedSpk({ steps: ['Verified', 'Submitted'] });
    const version = (await spkRow(spkId))?.version ?? 1;
    const returned = await post('admin', `/spks/${spkId}/steps/${stepIds[1]}/return`, {
      note: 'Wrong pad size.',
    });
    expect(returned.status, await returned.clone().text()).toBe(200);
    const after = (await spkRow(spkId))?.version ?? version + 1;
    const response = await request('planner', spkId, after);
    expect(response.status).toBe(409);
    expect(await messageOf(response)).toBe(
      'Every required step, gateway and split decision must be complete before completion approval can be requested or approved.',
    );
  });

  it('DEC-167 [I7] an approve with an unverified step is 409 with the approve sentence', async () => {
    const { spkId } = await seedSpk({
      steps: ['Verified', 'Submitted'],
      requestedAt: new Date('2026-12-08T00:00:00Z'),
    });
    const version = (await spkRow(spkId))?.version ?? 1;
    const response = await approve('supervisor', spkId, version);
    expect(response.status).toBe(409);
    expect(await messageOf(response)).toBe(
      'Every required step, gateway and split decision must be complete before completion approval can be requested or approved.',
    );
  });

  it('DEC-167 [I7] a verify and a request racing leave a request only when every step is Verified', async () => {
    const { spkId, stepIds } = await seedSpk({ steps: ['Verified', 'Submitted'] });
    const version = (await spkRow(spkId))?.version ?? 1;
    const [verified, requested] = await Promise.all([
      post('admin', `/spks/${spkId}/steps/${stepIds[1]}/verify`, {}),
      request('planner', spkId, version),
    ]);
    expect(verified.status).toBe(200);
    const row = await spkRow(spkId);
    if (row?.completion_requested_at !== null) {
      const steps = await testPool().query<{ status: string }>(
        'SELECT status FROM spk_assignments WHERE spk_id = $1',
        [spkId],
      );
      expect(steps.rows.every((one) => one.status === 'Verified' || one.status === 'Skipped')).toBe(
        true,
      );
    } else {
      expect(requested.status).toBe(409);
    }
  });

  it('DEC-167 [I8] the approve notice reaches the creator and the requester, and History names the requester', async () => {
    await setting('planner_approval_kinds', ['spk_completion']);
    try {
      const { spkId } = await seedSpk({ creator: plannerTwo });
      let version = (await spkRow(spkId))?.version ?? 1;
      expect((await request('planner', spkId, version)).status).toBe(200);
      version = (await spkRow(spkId))?.version ?? version + 1;
      expect((await approve('supervisor', spkId, version)).status).toBe(200);
      const spkNumber = (
        await one<{ spk_number: string }>('SELECT spk_number FROM spks WHERE id = $1', [spkId])
      )?.spk_number;
      const notices = await testPool().query<{ user_id: string }>(
        'SELECT user_id FROM notifications WHERE title = $1',
        [`${spkNumber} is completed`],
      );
      expect(notices.rows.map((row) => Number(row.user_id)).sort()).toEqual(
        [planner, plannerTwo].sort(),
      );
      const response = await get('supervisor', '/approvals/history');
      const body = await json<{ items: { spkId: number; requestedBy: { name: string } }[] }>(
        response,
      );
      const requesterName = (
        await one<{ name: string }>('SELECT name FROM users WHERE id = $1', [planner])
      )?.name;
      expect(body.items.find((item) => item.spkId === spkId)?.requestedBy.name).toBe(requesterName);
    } finally {
      await setting('planner_approval_kinds', []);
    }
  });

  it('DEC-167 [S12, I8] a Return after a request clears the request', async () => {
    const { spkId, stepIds } = await seedSpk({
      steps: ['Verified', 'Submitted'],
      requestedAt: new Date('2026-12-08T00:00:00Z'),
    });
    const returned = await post('admin', `/spks/${spkId}/steps/${stepIds[1]}/return`, {
      note: 'Redo.',
    });
    expect(returned.status, await returned.clone().text()).toBe(200);
    expect((await spkRow(spkId))?.completion_requested_at).toBeNull();
  });

  it('DEC-167 [B3, I8] a rejected review opens with its decision and the attachments', async () => {
    const { spkId, stepIds } = await seedSpk({
      requestedAt: new Date('2026-12-08T00:00:00Z'),
    });
    const storageKey = `cmp-final-${process.pid}-${spkId}.jpg`;
    await testPool().query(
      `INSERT INTO stored_files (storage_key, profile, mime_type, status, uploaded_by, attached_at, sha256)
       VALUES ($1, 'Photo', 'image/jpeg', 'Ready', $2, now() AT TIME ZONE 'UTC', $3)`,
      [storageKey, supervisor, 'b'.repeat(64)],
    );
    await testPool().query(
      `INSERT INTO spk_attachments (spk_id, assignment_id, attachment_type, file_url, uploaded_by)
       VALUES ($1, $2, 'Repair_Photo', $3, $4)`,
      [spkId, stepIds[0], storageKey, supervisor],
    );
    const version = (await spkRow(spkId))?.version ?? 1;
    expect((await reject('supervisor', spkId, version, 'Missing the invoice.')).status).toBe(200);
    const decided = await review('supervisor', spkId);
    expect(decided.waiting).toBe(false);
    expect(decided.status).toBe('Pending_Verification');
    expect(decided.decision?.action).toBe('Reject');
    expect(decided.decision?.reason).toBe('Missing the invoice.');
    expect(decided.evidence).toHaveLength(1);
    expect(decided.evidence[0]?.slots[0]?.files[0]?.id).toBeTruthy();
  });

  it('BR-16 a Completed SPK refuses edit too', async () => {
    const { spkId } = await seedSpk({ status: 'Completed' });
    const version = (await spkRow(spkId))?.version ?? 1;
    const response = await fetch(`${engine.baseUrl}/spks/${spkId}`, {
      method: 'PATCH',
      headers: {
        ...engine.auth('planner'),
        'Content-Type': 'application/json',
        'Idempotency-Key': key(),
      },
      body: JSON.stringify({
        vehicleId,
        title: 'Changed',
        category: 'PM',
        priority: 'Normal',
        requiresDowntime: false,
        description: 'Changed.',
        steps: [],
        version,
      }),
    });
    expect(response.status).toBe(403);
  });
});
