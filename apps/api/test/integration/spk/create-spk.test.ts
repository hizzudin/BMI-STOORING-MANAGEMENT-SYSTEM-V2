import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  parseStoredDocument,
  type Role,
  type Spk,
  type SpkDetail,
  type SpkFormOptionsResponse,
} from '@bmi/shared';
import { documentChecksum } from '../../../src/core/spk/spk-document-checksum.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../../../src/app.module.js';
import {
  CLOCK,
  EMAIL,
  PASSWORD_HASHER,
  PG_POOL,
  PLANNER_APPROVAL_END,
} from '../../../src/app.tokens.js';
import { SPK_MESSAGES } from '../../../src/core/spk/spk-service.js';
import { ScryptPasswordHasher } from '../../../src/infra/crypto/scrypt-password-hasher.js';
import type { PlannerApprovalEndScheduler } from '../../../src/ports/planner-approval.js';
import { testPool } from '../harness/database.js';
import { FakeClock } from '../harness/fake-clock.js';
import { seedRolePermissions } from '../harness/role-permissions.js';
import { FakeEmail, insertAccount, postJson } from '../iam/auth-harness.js';

const SEED_FORMATS = /INSERT INTO app_settings[\s\S]*?;/.exec(
  readFileSync(join(import.meta.dirname, '../../../migrations/0009_spks.sql'), 'utf8'),
)?.[0];

class NoScheduler implements PlannerApprovalEndScheduler {
  scheduleEnd(): Promise<void> {
    return Promise.resolve();
  }
}

const clock = FakeClock.atWib('2026-11-12 08:00');
let app: INestApplication;
let baseUrl: string;
let auditFrom = 0;
const tokens = new Map<string, string>();
const ids = new Map<string, number>();
let active = 0;
let inactive = 0;

async function account(key: string, role: Role): Promise<void> {
  const created = await insertAccount({ role });
  ids.set(key, created.id);
  const response = await postJson(baseUrl, '/auth/sign-in', {
    email: created.email,
    password: created.password,
    client: 'mobile',
  });
  tokens.set(key, ((await response.json()) as { accessToken: string }).accessToken);
}

let keys = 0;

/** TASK-207 (NFR-01): every write of Create SPK carries its own Idempotency-Key. */
function call(who: string, method: string, path: string, body?: unknown): Promise<Response> {
  keys += 1;
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${tokens.get(who)}`,
      'content-type': 'application/json',
      ...(method === 'GET' ? {} : { 'idempotency-key': `create-spk-${process.pid}-${keys}` }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const json = async <T>(response: Response) => (await response.json()) as T;
const message = async (response: Response) => (await json<{ message: string }>(response)).message;

const fields = (overrides: Record<string, unknown> = {}) => ({
  vehicleId: active,
  title: 'PM 20.000 km',
  category: 'PM',
  priority: 'Normal',
  requiresDowntime: true,
  description: 'Service per PM package TH-20K.',
  ...overrides,
});

async function create(who: string, overrides: Record<string, unknown> = {}): Promise<Spk> {
  const response = await call(who, 'POST', '/spks', fields(overrides));
  expect(response.status).toBe(201);
  return (await json<{ spk: Spk }>(response)).spk;
}

async function insertVehicle(plate: string, status: string): Promise<number> {
  const code = plate.replace(/\W/g, '');
  const { rows: layout } = await testPool().query<{ id: string }>(
    `INSERT INTO chassis_layouts (code, name, definition, axle_count, tyre_count)
     VALUES ($1, $1, '{"frontDrawing":"None","spareCount":0,"axles":[{"role":"Steer","tyresPerSide":1}]}', 1, 2)
     RETURNING id`,
    [`L_${code}`],
  );
  const { rows: klass } = await testPool().query<{ id: string }>(
    `INSERT INTO vehicle_classes (code, name, default_chassis_layout_id) VALUES ($1, 'Tractor head', $2) RETURNING id`,
    [`C_${code}`, layout[0]?.id],
  );
  const { rows } = await testPool().query<{ id: string }>(
    `INSERT INTO vehicles (license_plate, vehicle_class_id, chassis_layout_id, status)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [plate, klass[0]?.id, layout[0]?.id, status],
  );
  return Number(rows[0]?.id);
}

/** DEC-126: the composer comes with TASK-207; until then a test writes the step itself. */
async function addStep(spkId: number): Promise<void> {
  await testPool().query(
    `INSERT INTO assignment_modules (code, name, ui_component, executor_roles, scope_rules, completion_section, cost_kind)
     VALUES ('Test_Step', 'Test step', 'TestStep', '{Mechanic}', '{}', '{"rows":[]}', 'None')
     ON CONFLICT (code) DO NOTHING`,
  );
  await testPool().query(
    `INSERT INTO spk_assignments (spk_id, sequence_no, module, executor_roles, verifier_role)
     VALUES ($1, 1, 'Test_Step', '{Mechanic}', 'Planner')`,
    [spkId],
  );
}

/** The step addStep writes, as Create SPK shows and sends it back with Submit (TASK-207). */
const TEST_STEP = {
  module: 'Test_Step',
  executorRoles: ['Mechanic'],
  verifierRole: 'Planner',
  isOptional: false,
  options: {},
  details: {},
};

/** TASK-207: Submit sends the fields and steps on screen with the version. */
const submitBody = (spk: Spk, steps: unknown[] = [TEST_STEP]) => ({
  ...fields(),
  steps,
  version: spk.version,
});

async function audits(spkId: number): Promise<string[]> {
  const { rows } = await testPool().query<{ action: string }>(
    `SELECT action FROM audit_logs WHERE entity = 'spk' AND entity_id = $1 AND id > $2 ORDER BY id`,
    [spkId, auditFrom],
  );
  return rows.map((row) => row.action);
}

async function notices(who: string): Promise<string[]> {
  const { rows } = await testPool().query<{ title: string }>(
    'SELECT title FROM notifications WHERE user_id = $1 ORDER BY id',
    [ids.get(who)],
  );
  return rows.map((row) => row.title);
}

beforeAll(async () => {
  if (!SEED_FORMATS) throw new Error('migration 0009 has no INSERT of numbering_formats');
  await seedRolePermissions();
  await testPool().query(SEED_FORMATS);
  await testPool().query(
    `INSERT INTO app_settings (setting_key, setting_value) VALUES ('system_mode', '"Live"'::jsonb)
     ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value`,
  );
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PG_POOL)
    .useValue(testPool())
    .overrideProvider(CLOCK)
    .useValue(clock)
    .overrideProvider(EMAIL)
    .useValue(new FakeEmail())
    .overrideProvider(PASSWORD_HASHER)
    .useValue(new ScryptPasswordHasher(2 ** 12))
    .overrideProvider(PLANNER_APPROVAL_END)
    .useValue(new NoScheduler())
    .compile();
  app = moduleRef.createNestApplication();
  await app.listen(0);
  baseUrl = await app.getUrl();
  await account('rina', 'Planner');
  await account('dewi', 'Planner');
  await account('yusuf', 'System_Admin');
  await account('budi', 'Supervisor');
  await account('hendra', 'GM');
  await account('andi', 'Mechanic');
  await account('am', 'Access_Manager');
  active = await insertVehicle('B 9012 KX', 'Active');
  inactive = await insertVehicle('B 3300 ZZ', 'Inactive');
});

beforeEach(async () => {
  const { rows } = await testPool().query<{ last: string | null }>(
    'SELECT max(id)::text AS last FROM audit_logs',
  );
  auditFrom = Number(rows[0]?.last ?? 0);
  await testPool().query('DELETE FROM notification_deliveries');
  await testPool().query('DELETE FROM notifications');
  await testPool().query(
    `DELETE FROM app_settings WHERE setting_key IN ('planner_approval_kinds', 'planner_approval_until')`,
  );
});

afterAll(async () => {
  await app.close();
});

describe('Create SPK (REQ-SPK-001, REQ-SPK-002, REQ-SPK-013, REQ-SPK-015, DEC-126)', () => {
  it('REQ-SPK-001 a Planner saves a Draft with a number and the source Manual_Planner; one audit record', async () => {
    const spk = await create('rina', { priority: 'High', requiresDowntime: false });
    expect(spk).toMatchObject({
      vehicle: { id: active, licensePlate: 'B 9012 KX', className: 'Tractor head' },
      title: 'PM 20.000 km',
      category: 'PM',
      priority: 'High',
      requiresDowntime: false,
      requestSource: 'Manual_Planner',
      status: 'Draft',
      stepCount: 0,
      version: 1,
      // T6, DEC-129: its creator may also cancel it.
      allowedActions: ['edit', 'submit', 'cancel'],
    });
    expect(spk.spkNumber).toMatch(/^SPK-261112\d{4,}$/);
    expect(await audits(spk.id)).toEqual(['create']);
  });

  it('REQ-SPK-002 the System Admin creates with the source Manual_Admin; a Mechanic cannot create', async () => {
    expect((await create('yusuf')).requestSource).toBe('Manual_Admin');
    expect((await call('andi', 'POST', '/spks', fields())).status).toBe(403);
  });

  it('REQ-SPK-013 an Inactive vehicle is refused and not offered', async () => {
    const refused = await call('rina', 'POST', '/spks', fields({ vehicleId: inactive }));
    expect(refused.status).toBe(400);
    expect(await message(refused)).toBe(SPK_MESSAGES.inactiveVehicle);
    const options = await json<SpkFormOptionsResponse>(await call('rina', 'GET', '/spks/options'));
    expect(options.vehicles.map((v) => v.licensePlate)).toEqual(['B 9012 KX']);
    expect(options.allowedActions).toEqual(['create']);
    expect((await call('andi', 'GET', '/spks/options')).status).toBe(403);
  });

  it('REQ-SPK-018/TASK-319 options exposes the typed condition catalogue for the builder', async () => {
    const options = await json<SpkFormOptionsResponse>(await call('rina', 'GET', '/spks/options'));
    const priority = options.conditionFields?.find((field) => field.key === 'spk.priority');
    expect(priority).toMatchObject({ type: 'enum', provider: 'spk', label: 'Priority' });
    expect(priority?.enumValues).toEqual(expect.arrayContaining(['Normal', 'Urgent']));
    expect(options.conditionFields?.some((field) => field.key === 'spk.off_days')).toBe(true);
  });

  it('C-15 Save draft keeps editing the draft with its version; only the creator edits it', async () => {
    const spk = await create('rina');
    const update = { ...fields({ title: 'PM 20.000 km and brakes' }), version: spk.version };
    const saved = await call('rina', 'PATCH', `/spks/${spk.id}`, update);
    expect(saved.status).toBe(200);
    expect((await json<{ spk: Spk }>(saved)).spk).toMatchObject({
      title: 'PM 20.000 km and brakes',
      version: 2,
    });
    expect((await call('rina', 'PATCH', `/spks/${spk.id}`, update)).status).toBe(409);
    const other = await call('dewi', 'PATCH', `/spks/${spk.id}`, { ...update, version: 2 });
    expect(other.status).toBe(403);
    expect(await message(other)).toBe(SPK_MESSAGES.onlyCreator);
    const shown = await json<{ spk: Spk }>(await call('dewi', 'GET', `/spks/${spk.id}`));
    expect(shown.spk.allowedActions).toEqual([]);
    expect((await call('rina', 'GET', '/spks/999999')).status).toBe(404);
    expect(await audits(spk.id)).toEqual(['create', 'update']);
  });

  it('DEC-126 Submit is refused while the SPK has no step', async () => {
    const spk = await create('rina');
    const refused = await call('rina', 'POST', `/spks/${spk.id}/submit`, submitBody(spk, []));
    expect(refused.status).toBe(403);
    expect(await message(refused)).toBe(SPK_MESSAGES.noStep);
  });

  it('REQ-NTF-005 T2 Submit: Pending approval, one Submit row, the Approvers notified; Planners only while the switch covers creation', async () => {
    const spk = await create('rina');
    await addStep(spk.id);
    const response = await call('rina', 'POST', `/spks/${spk.id}/submit`, submitBody(spk));
    expect(response.status).toBe(200);
    expect((await json<{ spk: Spk }>(response)).spk).toMatchObject({
      status: 'Pending_Approval',
      stepCount: 1,
      allowedActions: [],
    });
    const { rows } = await testPool().query(
      `SELECT stage, action, approver_role FROM spk_approvals WHERE spk_id = $1`,
      [spk.id],
    );
    expect(rows).toEqual([{ stage: 'Creation', action: 'Submit', approver_role: 'Planner' }]);
    const title = `${spk.spkNumber} waits for your approval`;
    for (const who of ['budi', 'hendra', 'yusuf']) expect(await notices(who), who).toEqual([title]);
    for (const who of ['rina', 'dewi', 'andi', 'am']) expect(await notices(who), who).toEqual([]);
    expect(await audits(spk.id)).toEqual(['create', 'submit']);
    const late = await call('rina', 'PATCH', `/spks/${spk.id}`, { ...fields(), version: 2 });
    expect(late.status).toBe(403);

    await call('am', 'PUT', '/planner-approval', {
      kinds: ['spk_creation'],
      until: null,
      reason: 'Supervisor on leave',
    });
    const covered = await create('rina', { priority: 'Urgent' });
    await addStep(covered.id);
    await call('rina', 'POST', `/spks/${covered.id}/submit`, submitBody(covered));
    expect(await notices('dewi')).toContain(`${covered.spkNumber} waits for your approval`);
  });

  it('REQ-SPK-015 the urgency is Low, Normal, High or Urgent; title, category and description are required', async () => {
    expect((await call('rina', 'POST', '/spks', fields({ priority: 'Critical' }))).status).toBe(
      400,
    );
    const empty = await call('rina', 'POST', '/spks', fields({ title: ' ' }));
    expect(empty.status).toBe(400);
    expect((await json<{ issues: { message: string }[] }>(empty)).issues[0]?.message).toBe(
      'Enter a title.',
    );
    expect((await call('rina', 'POST', '/spks', fields({ description: '' }))).status).toBe(400);
  });
});

async function ensureDummyModule(): Promise<void> {
  await testPool().query(
    `INSERT INTO assignment_modules
       (code, name, ui_component, executor_roles, scope_rules, completion_section, cost_kind)
     VALUES ('Dummy', 'Dummy', 'DummyStep', '{Mechanic}', '{}', '{"rows":[]}', 'None')
     ON CONFLICT (code) DO NOTHING`,
  );
}

const planStep = (key: string, change: Record<string, unknown> = {}) => ({
  key,
  module: 'Dummy',
  executorRoles: ['Mechanic'],
  verifierRole: 'Planner',
  isOptional: false,
  options: {},
  details: {},
  ...change,
});

async function detailOf(who: string, spkId: number): Promise<SpkDetail> {
  const response = await call(who, 'GET', `/spks/${spkId}/detail`);
  expect(response.status).toBe(200);
  return (await json<{ detail: SpkDetail }>(response)).detail;
}

async function heldXorSplit(defaultBranch: 'yes' | null = null, deciderRole: Role = 'Planner') {
  await ensureDummyModule();
  const steps = [
    planStep('split', { splitMode: 'XOR', splitDeciderRole: deciderRole }),
    planStep('yes'),
    planStep('no'),
  ];
  const edges = [
    {
      from: 'split',
      to: 'yes',
      branchKey: 'yes',
      condition: { field: 'spk.off_days', op: 'eq', value: 99 },
      ...(defaultBranch === 'yes' ? { isDefault: true } : {}),
    },
    {
      from: 'split',
      to: 'no',
      branchKey: 'no',
      condition: { field: 'spk.off_days', op: 'eq', value: 99 },
    },
  ];
  const spk = await create('rina', { steps, gateways: [], edges });
  const submitted = await call('rina', 'POST', `/spks/${spk.id}/submit`, {
    ...fields(),
    steps,
    gateways: [],
    edges,
    version: spk.version,
  });
  expect(submitted.status).toBe(200);
  const version = (await json<{ spk: { version: number } }>(submitted)).spk.version;
  const approved = await call('budi', 'POST', `/approvals/spk/${spk.id}/approve`, { version });
  expect(approved.status).toBe(200);
  const stepId = Number(
    (
      await testPool().query<{ id: string }>(
        `SELECT id FROM spk_assignments WHERE spk_id = $1 AND sequence_no = 1`,
        [spk.id],
      )
    ).rows[0]?.id,
  );
  expect((await call('andi', 'POST', `/spks/${spk.id}/steps/${stepId}/start`, {})).status).toBe(
    200,
  );
  expect(
    (await call('andi', 'POST', `/spks/${spk.id}/steps/${stepId}/submit`, { fileIds: [] })).status,
  ).toBe(200);
  return { spk, stepId, detail: await detailOf('rina', spk.id) };
}

describe('TASK-318 DAG plan save and read', () => {
  it('AC-ENG-011/AC-ENG-013/AC-031 validates before writing and returns every violation', async () => {
    await ensureDummyModule();
    const count = async () =>
      Number((await testPool().query<{ n: string }>(`SELECT count(*) AS n FROM spks`)).rows[0]?.n);
    const before = await count();
    const send = (body: Record<string, unknown>) => call('rina', 'POST', '/spks', fields(body));
    const violations = async (body: Record<string, unknown>) => {
      const response = await send(body);
      expect(response.status).toBe(400);
      return (await json<{ violations: { code: string }[] }>(response)).violations.map(
        (one) => one.code,
      );
    };
    const a = planStep('a');
    const b = planStep('b');
    expect(
      await violations({
        steps: [a, b],
        gateways: [],
        edges: [
          { from: 'a', to: 'b' },
          { from: 'b', to: 'a' },
        ],
      }),
    ).toContain('CYCLE');
    expect(
      await violations({ steps: [a, b], gateways: [], edges: [{ from: 'a', to: 'a' }] }),
    ).toContain('SELF_EDGE');
    expect(await violations({ steps: [a], gateways: [] })).toContain('WORKFLOW_INPUT_INCOMPLETE');
    expect(
      await violations({
        steps: [a, b],
        gateways: [],
        edges: [{ from: 'a', to: 'b', branchKey: 'x' }],
      }),
    ).toContain('BRANCH_KEY_NOT_ALLOWED');
    const noKey = planStep('a') as Record<string, unknown>;
    delete noKey.key;
    expect(await violations({ steps: [noKey], gateways: [], edges: [] })).toContain('KEY_REQUIRED');
    const splitA = planStep('a', { splitMode: 'XOR' });
    const c = planStep('c');
    expect(
      await violations({
        steps: [splitA, b, c],
        gateways: [],
        edges: [
          {
            from: 'a',
            to: 'b',
            branchKey: 'b',
            condition: { field: 'spk.title', op: 'eq', value: 'not registered' },
          },
          {
            from: 'a',
            to: 'c',
            branchKey: 'c',
            condition: { field: 'spk.off_days', op: 'eq', value: 0 },
          },
        ],
      }),
    ).toContain('CONDITION_INVALID');
    expect(
      await violations({
        steps: [planStep('a', { splitMode: 'XOR', splitDefaultBranchKey: 'c' }), b, c],
        gateways: [],
        edges: [
          { from: 'a', to: 'b', branchKey: 'b', isDefault: true },
          { from: 'a', to: 'c', branchKey: 'c' },
        ],
      }),
    ).toContain('DEFAULT_BRANCH_MISMATCH');
    expect(
      (
        await send({
          steps: [planStep('a', { splitMode: 'XOR', splitDeciderRole: 'Approver' }), b, c],
          gateways: [],
          edges: [
            { from: 'a', to: 'b', branchKey: 'b' },
            { from: 'a', to: 'c', branchKey: 'c' },
          ],
        })
      ).status,
    ).toBe(400);
    expect(await count()).toBe(before);
  });

  it('AC-ENG-011/AC-ENG-013/AC-ENG-019 saves a DAG with normalized split config and reads canonical keys', async () => {
    await ensureDummyModule();
    const steps = [
      planStep('service', { splitMode: 'XOR' }),
      planStep('brake'),
      planStep('road-test'),
    ];
    const edges = [
      {
        from: 'service',
        to: 'brake',
        branchKey: 'brakes',
        isDefault: true,
        condition: { field: 'spk.off_days', op: 'eq', value: 0 },
      },
      {
        from: 'service',
        to: 'road-test',
        branchKey: 'road-test',
        condition: { field: 'spk.off_days', op: 'eq', value: 1 },
      },
    ];
    const spk = await create('rina', { steps, gateways: [], edges });
    const savedIds = (
      await testPool().query<{ id: string }>(
        `SELECT id FROM spk_assignments WHERE spk_id = $1 ORDER BY sequence_no`,
        [spk.id],
      )
    ).rows.map((row) => Number(row.id));
    expect(spk.steps.map((step) => step.key)).toEqual(savedIds.map((id) => `Step:${id}`));
    expect(spk.steps[0]).toMatchObject({
      splitMode: 'XOR',
      splitDeciderRole: 'Planner',
      splitDefaultBranchKey: 'brakes',
    });
    expect(spk.workflow?.edges).toHaveLength(2);
    expect(spk.workflow?.edges[0]).toMatchObject({
      fromKey: `Step:${savedIds[0]}`,
      toKey: `Step:${savedIds[1]}`,
      branchKey: 'brakes',
      isDefault: true,
      active: null,
      conditionResult: null,
    });
    const { rows } = await testPool().query(
      `SELECT split_decider_role, split_default_branch_key FROM spk_assignments WHERE id = $1`,
      [savedIds[0]],
    );
    expect(rows[0]).toEqual({ split_decider_role: 'Planner', split_default_branch_key: 'brakes' });
  });

  it('AC-ENG-018/AC-ENG-019 round-trips gateway nodes with branch keys and reads the legacy linear chain', async () => {
    await ensureDummyModule();
    const steps = [planStep('one'), planStep('two'), planStep('three')];
    const spk = await create('rina', {
      steps,
      gateways: [{ key: 'fork', kind: 'And_Split' }],
      edges: [
        { from: 'one', to: 'fork' },
        { from: 'fork', to: 'two', branchKey: 'left' },
        { from: 'fork', to: 'three', branchKey: 'right' },
      ],
    });
    expect(spk.workflow?.gateways).toEqual([
      expect.objectContaining({
        key: expect.stringMatching(/^Gateway:\d+$/),
        kind: 'And_Split',
        status: 'Locked',
      }),
    ]);
    const legacy = await create('rina', { steps: [planStep('first'), planStep('second')] });
    expect(legacy.workflow?.edges).toHaveLength(1);
    expect(legacy.workflow?.edges[0]).toMatchObject({
      branchKey: null,
      condition: null,
      isDefault: false,
      active: null,
    });
  });

  it('AC-ENG-023/AC-ENG-028 T3 opens every start step and notices 1a/1b after the plan was saved', async () => {
    await ensureDummyModule();
    const steps = [planStep('one', { title: 'First step' }), planStep('two')];
    const spk = await create('rina', { steps, gateways: [], edges: [] });
    const submitted = await call('rina', 'POST', `/spks/${spk.id}/submit`, {
      ...fields(),
      steps,
      gateways: [],
      edges: [],
      version: spk.version,
    });
    expect(submitted.status).toBe(200);
    const version = (await json<{ spk: { version: number } }>(submitted)).spk.version;
    const approved = await call('budi', 'POST', `/approvals/spk/${spk.id}/approve`, { version });
    expect(approved.status).toBe(200);
    const { rows } = await testPool().query(
      `SELECT status FROM spk_assignments WHERE spk_id = $1 ORDER BY sequence_no`,
      [spk.id],
    );
    expect(rows.map((row) => row.status)).toEqual(['Open', 'Open']);
    const titles = await notices('andi');
    expect(titles.filter((title) => title.includes(spk.spkNumber))).toEqual(
      expect.arrayContaining([
        expect.stringContaining('step 1a is open'),
        expect.stringContaining('step 1b is open'),
      ]),
    );
    const detail = await detailOf('rina', spk.id);
    expect(
      detail.steps.map((step) => ({ label: step.label, title: step.title, name: step.name })),
    ).toEqual([
      { label: '1a', title: 'First step', name: 'Dummy' },
      { label: '1b', title: 'Dummy', name: 'Dummy' },
    ]);
    const openedEvents = detail.workflow.events.filter((event) => event.event === 'step_opened');
    expect(
      openedEvents.map((event) => ({ label: event.label, nodeTitle: event.nodeTitle })),
    ).toEqual([
      { label: '1a', nodeTitle: 'First step' },
      { label: '1b', nodeTitle: 'Dummy' },
    ]);
    const listResponse = await call('rina', 'GET', '/spks?tab=active');
    const { items } = await json<{
      items: {
        id: number;
        currentStep: { label?: string; title?: string } | null;
      }[];
    }>(listResponse);
    expect(items.find((item) => item.id === spk.id)?.currentStep).toMatchObject({
      label: '1a',
      title: 'First step',
    });
    const document = await call('rina', 'GET', `/spks/${spk.id}/document`);
    const { document: page } = await json<{ document: { html: string } }>(document);
    expect(page.html).toContain('<span class="spk-n">1a</span><b>First step</b>');
    expect(page.html).toContain('<span class="spk-n">1b</span><b>Dummy</b>');
  });

  it("AC-ENG-017/AC-ENG-021/AC-ENG-026 exposes the held decision read model and each decider's action", async () => {
    const { spk, detail } = await heldXorSplit();
    expect(detail.workflow.decisions).toHaveLength(1);
    const decision = detail.workflow.decisions[0];
    expect(decision).toMatchObject({
      ownerKind: 'Step',
      nodeTitle: 'Dummy',
      mode: 'XOR',
      direction: 'Split',
      status: 'Held',
      deciderRole: 'Planner',
      defaultBranchKey: null,
      decidedBy: null,
      decidedAt: null,
      source: null,
      activeBranchKeys: [],
    });
    expect(decision?.branches.map((branch) => branch.branchKey)).toEqual(['yes', 'no']);
    for (const branch of decision?.branches ?? []) {
      expect(branch).toMatchObject({
        toKey: expect.stringMatching(/^Step:\d+$/),
        toTitle: 'Dummy',
        conditionResult: false,
        active: null,
        isDefault: false,
      });
    }
    expect(detail.workflow.events.map((event) => event.event)).toContain('split_evaluated');
    expect((await detailOf('yusuf', spk.id)).workflow.decisions[0]?.allowedActions).toEqual([
      'decide',
    ]);
    expect((await detailOf('rina', spk.id)).workflow.decisions[0]?.allowedActions).toEqual([
      'decide',
    ]);
    expect((await detailOf('andi', spk.id)).workflow.decisions[0]?.allowedActions).toEqual([]);
    const { rows } = await testPool().query<{ user_id: string }>(
      `SELECT user_id FROM notifications WHERE title = $1 ORDER BY user_id`,
      [`${spk.spkNumber} needs a split decision`],
    );
    expect(rows.map((row) => Number(row.user_id)).sort()).toEqual(
      [ids.get('rina'), ids.get('dewi'), ids.get('yusuf')].sort(),
    );
    const document = await call('rina', 'GET', `/spks/${spk.id}/document`);
    expect(document.status).toBe(200);
    const { document: page } = await json<{
      document: { templateVersion: number; html: string };
    }>(document);
    expect(page.templateVersion).toBe(3);
    expect(page.html).toContain('WORKFLOW DECISIONS');
    expect(page.html).toContain('<td>Dummy</td><td>XOR split</td><td>Needs_Decision</td>');
    expect(page.html).toContain('Template v3');
  });

  it('AC-ENG-026/AC-ENG-027 checks 403, 400, 404, decides once with Manual source, keeps the snapshot and replays', async () => {
    const { spk, detail } = await heldXorSplit(null, 'System_Admin');
    const decision = detail.workflow.decisions[0];
    if (!decision) throw new Error('held decision missing');
    const beforeSnapshot = JSON.stringify(decision.conditionSnapshot);
    const path = `/spks/${spk.id}/junction-decisions/${decision.id}/decide`;
    const raw = (who: string, body: unknown, key: string) =>
      fetch(`${baseUrl}${path}`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${tokens.get(who)}`,
          'content-type': 'application/json',
          'idempotency-key': key,
        },
        body: JSON.stringify(body),
      });
    expect((await raw('rina', { branchKeys: ['yes'] }, 'dec-rina-1')).status).toBe(403);
    const bad = async (branchKeys: string[], key: string) => {
      const response = await raw('yusuf', { branchKeys }, key);
      expect(response.status).toBe(400);
    };
    await bad(['missing'], 'dec-bad-1');
    await bad(['yes', 'no'], 'dec-bad-2');
    await bad(['yes', 'yes'], 'dec-bad-3');
    const unknown = await call(
      'yusuf',
      'POST',
      `/spks/${spk.id}/junction-decisions/999999/decide`,
      { branchKeys: ['yes'] },
    );
    expect(unknown.status).toBe(404);
    await testPool().query(`UPDATE spks SET off_days = 5 WHERE id = $1`, [spk.id]);
    const first = await raw('yusuf', { branchKeys: ['yes'] }, 'dec-yes-1');
    expect(first.status).toBe(200);
    const answer = await json<{
      spk: { id: number; status: string; version: number };
      decision: typeof decision;
    }>(first);
    expect(answer.spk).toMatchObject({ id: spk.id });
    expect(answer.decision).toMatchObject({
      id: decision.id,
      status: 'Decided',
      source: 'Manual',
      activeBranchKeys: ['yes'],
      allowedActions: [],
    });
    expect(answer.decision.decidedBy).toMatchObject({ role: 'System_Admin' });
    expect(JSON.stringify(answer.decision.conditionSnapshot)).toBe(beforeSnapshot);
    const second = await raw('yusuf', { branchKeys: ['yes'] }, 'dec-yes-2');
    expect(second.status).toBe(409);
    expect(await message(second)).toBe('already decided or superseded — reload');
    const replay = await raw('yusuf', { branchKeys: ['yes'] }, 'dec-yes-1');
    expect(replay.status).toBe(200);
    expect(await json<unknown>(replay)).toEqual(answer);
    const { rows } = await testPool().query<{ active: boolean | null; branch_key: string }>(
      `SELECT active, branch_key FROM spk_workflow_edges WHERE spk_id = $1 ORDER BY id`,
      [spk.id],
    );
    expect(rows).toEqual([
      { active: true, branch_key: 'yes' },
      { active: false, branch_key: 'no' },
    ]);
    const after = await detailOf('rina', spk.id);
    expect(after.workflow.decisions).toHaveLength(1);
    expect(after.workflow.decisions[0]).toMatchObject({ status: 'Decided', source: 'Manual' });
    expect(
      after.workflow.events.filter((event) => event.event === 'decision_recorded'),
    ).toHaveLength(1);
    const document = await call('rina', 'GET', `/spks/${spk.id}/document`);
    const { document: page } = await json<{ document: { html: string } }>(document);
    expect(page.html).toContain('<td>Dummy</td><td>XOR split</td><td>Done</td>');
    expect(page.html).toContain('<td>yes</td><td>no</td>');
    expect(page.html).toContain('<td>Manual</td>');
    const noticeCount = await testPool().query<{ n: string }>(
      `SELECT count(*) AS n FROM notifications WHERE title = $1`,
      [`${spk.spkNumber} needs a split decision`],
    );
    expect(Number(noticeCount.rows[0]?.n)).toBe(1);
  });

  it('AC-ENG-027/AC-ENG-023 a default choice records Default and concurrent deciders leave one winner', async () => {
    const { spk, detail } = await heldXorSplit('yes');
    const decision = detail.workflow.decisions[0];
    if (!decision) throw new Error('held decision missing');
    expect(decision.defaultBranchKey).toBe('yes');
    expect(decision.branches.find((branch) => branch.branchKey === 'yes')?.isDefault).toBe(true);
    const path = `/spks/${spk.id}/junction-decisions/${decision.id}/decide`;
    const raw = (who: string, key: string) =>
      fetch(`${baseUrl}${path}`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${tokens.get(who)}`,
          'content-type': 'application/json',
          'idempotency-key': key,
        },
        body: JSON.stringify({ branchKeys: ['yes'] }),
      });
    const [one, two] = await Promise.all([raw('rina', 'dec-race-1'), raw('dewi', 'dec-race-2')]);
    expect([one.status, two.status].sort()).toEqual([200, 409]);
    const winner =
      one.status === 200
        ? await json<{ decision: typeof decision }>(one)
        : await json<{ decision: typeof decision }>(two);
    expect(winner.decision.source).toBe('Default');
    expect(winner.decision.status).toBe('Decided');
  });

  it('REQ-ENG-022/REQ-ENG-018 persists changed legacy general settings and keeps them on a fields-only save', async () => {
    await ensureDummyModule();
    const spk = await create('rina', {
      steps: [planStep('ignored', { title: 'Old title' })],
    });
    const changed = await call('rina', 'PATCH', `/spks/${spk.id}`, {
      ...fields(),
      steps: [
        planStep('ignored', {
          title: 'New title',
          instructions: 'Check torque',
          nextUnlock: 'After_Verified',
        }),
      ],
      version: spk.version,
    });
    expect(changed.status).toBe(200);
    const updated = (await json<{ spk: Spk }>(changed)).spk;
    expect(updated.steps[0]).toMatchObject({
      title: 'New title',
      instructions: 'Check torque',
      nextUnlock: 'After_Verified',
    });
    const fieldsOnly = await call('rina', 'PATCH', `/spks/${spk.id}`, {
      ...fields({ description: 'Changed fields only.' }),
      steps: [planStep('ignored')],
      version: updated.version,
    });
    expect(fieldsOnly.status).toBe(200);
    expect((await json<{ spk: Spk }>(fieldsOnly)).spk.steps[0]).toMatchObject({
      title: 'New title',
      instructions: 'Check torque',
      nextUnlock: 'After_Verified',
    });
  });
});

describe('TASK-318 post-merge DAG document snapshot (DEC-205)', () => {
  it('AC-ENG-027/AC-ENG-030 freezes a completed DAG with the inactive step excluded', async () => {
    const { spk, stepId, detail } = await heldXorSplit();
    const decision = detail.workflow.decisions[0];
    if (!decision) throw new Error('held decision missing');
    const decided = await call(
      'rina',
      'POST',
      `/spks/${spk.id}/junction-decisions/${decision.id}/decide`,
      { branchKeys: ['yes'] },
    );
    expect(decided.status, await decided.clone().text()).toBe(200);
    const verifiedSplit = await call('rina', 'POST', `/spks/${spk.id}/steps/${stepId}/verify`, {});
    expect(verifiedSplit.status, await verifiedSplit.clone().text()).toBe(200);
    const stepRows = await testPool().query<{ id: string; sequence_no: number; status: string }>(
      `SELECT id, sequence_no, status FROM spk_assignments WHERE spk_id = $1 ORDER BY sequence_no`,
      [spk.id],
    );
    const yesId = Number(stepRows.rows.find((row) => row.sequence_no === 2)?.id);
    const noId = Number(stepRows.rows.find((row) => row.sequence_no === 3)?.id);
    expect((await call('andi', 'POST', `/spks/${spk.id}/steps/${yesId}/start`, {})).status).toBe(
      200,
    );
    expect(
      (await call('andi', 'POST', `/spks/${spk.id}/steps/${yesId}/submit`, { fileIds: [] })).status,
    ).toBe(200);
    expect((await call('rina', 'POST', `/spks/${spk.id}/steps/${yesId}/verify`, {})).status).toBe(
      200,
    );
    const waiting = await testPool().query<{ status: string; version: number }>(
      `SELECT status, version FROM spks WHERE id = $1`,
      [spk.id],
    );
    expect(waiting.rows[0]?.status).toBe('Pending_Verification');
    const requested = await call('rina', 'POST', `/spks/${spk.id}/request-completion`, {
      version: Number(waiting.rows[0]?.version),
    });
    expect(requested.status, await requested.clone().text()).toBe(200);
    const requestedVersion = await testPool().query<{ version: number }>(
      `SELECT version FROM spks WHERE id = $1`,
      [spk.id],
    );
    const approved = await call('budi', 'POST', `/approvals/spk/${spk.id}/completion/approve`, {
      version: Number(requestedVersion.rows[0]?.version),
    });
    expect(approved.status, await approved.clone().text()).toBe(200);
    const { rows } = await testPool().query<{
      snapshot: {
        steps: { sequenceNo: number; label?: string; title?: string }[];
        workflowDecisions: Record<string, unknown>[];
      };
      checksum: string;
      template_version: number;
    }>(`SELECT snapshot, checksum, template_version FROM spk_documents WHERE spk_id = $1`, [
      spk.id,
    ]);
    expect(rows).toHaveLength(1);
    const snapshot = rows[0]?.snapshot;
    if (!snapshot || !rows[0]) throw new Error('stored snapshot missing');
    expect(rows[0].template_version).toBe(3);
    expect(snapshot.steps).toHaveLength(2);
    expect(snapshot.steps.every((step) => step.sequenceNo !== 3)).toBe(true);
    expect(snapshot.workflowDecisions).toEqual([
      expect.objectContaining({
        mode: 'XOR',
        direction: 'Split',
        status: 'Done',
        source: 'Manual',
        activeBranchKeys: ['yes'],
        notTakenBranchKeys: ['no'],
      }),
    ]);
    expect(documentChecksum(parseStoredDocument(snapshot, 3), 3)).toBe(rows[0].checksum);
    const { rows: inactive } = await testPool().query<{ status: string }>(
      `SELECT status FROM spk_assignments WHERE id = $1`,
      [noId],
    );
    expect(inactive[0]?.status).toBe('Locked');
  });
});
