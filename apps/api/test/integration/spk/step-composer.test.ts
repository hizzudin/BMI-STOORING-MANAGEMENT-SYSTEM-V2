import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ComposerStep, Spk, SpkFormOptionsResponse } from '@bmi/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MODULES } from '../../../src/app.modules.js';
import { SPK_MESSAGES } from '../../../src/core/spk/spk-service.js';
import { testPool } from '../harness/database.js';
import { FakeClock } from '../harness/fake-clock.js';
import {
  insertModuleRow,
  insertVehicle,
  startEngineApp,
  testModule,
  type EngineApp,
} from '../harness/modules.js';

/**
 * TASK-207 (specs/design.md 5.31, REQ-SPK-004, REQ-SPK-017, REQ-REG-001, REQ-REG-004, DEC-159,
 * DEC-160): Create SPK saves the whole step list with the fields, and Submit checks it, in one
 * transaction. Test-only modules stand in for the module tasks (DEC-159).
 */

const SEED_FORMATS = /INSERT INTO app_settings[\s\S]*?;/.exec(
  readFileSync(join(import.meta.dirname, '../../../migrations/0009_spks.sql'), 'utf8'),
)?.[0];

/** A required creation section with a list and no fields: empty until its module task. */
const lists = testModule(
  'Ct_Lists',
  {},
  { creationSchema: { required: true, lists: ['parts_with_quantity'], fields: [] } },
);
/** A required section with a required text field, and one step option. */
const withFields = testModule(
  'Ct_Fields',
  {},
  {
    configSchema: { fields: [{ key: 'size', label: 'Size', type: 'number', required: false }] },
    creationSchema: {
      required: true,
      lists: [],
      fields: [{ key: 'what', label: 'What to do', type: 'text', required: true }],
    },
  },
);
/** Deactivated by the tests of REQ-REG-005. */
const later = testModule('Ct_Off');
const waiting = testModule('Ct_Wait');
const MODULE_SET = [...MODULES, lists, withFields, later, waiting];

const clock = FakeClock.atWib('2026-12-06 09:00');
let engine: EngineApp;
let vehicleId = 0;
let keys = 0;

const nextKey = () => {
  keys += 1;
  return `composer-${process.pid}-${keys}`;
};

const step = (module: string, change: Partial<ComposerStep> = {}): ComposerStep => ({
  module,
  executorRoles: ['Mechanic'],
  verifierRole: 'Planner',
  isOptional: false,
  options: {},
  details: {},
  ...change,
});

const fields = (steps: ComposerStep[], change: Record<string, unknown> = {}) => ({
  vehicleId,
  title: 'Brake check',
  category: 'Corrective',
  priority: 'Normal',
  requiresDowntime: false,
  description: 'Brakes squeal on the left.',
  steps,
  ...change,
});

function call(
  who: string,
  method: string,
  path: string,
  body: unknown,
  key: string | null = nextKey(),
): Promise<Response> {
  return fetch(`${engine.baseUrl}${path}`, {
    method,
    headers: {
      ...engine.auth(who),
      'Content-Type': 'application/json',
      ...(key === null ? {} : { 'Idempotency-Key': key }),
    },
    body: JSON.stringify(body),
  });
}

const spkOf = async (response: Response) => ((await response.json()) as { spk: Spk }).spk;
const messageOf = async (response: Response) =>
  ((await response.json()) as { message: string }).message;

async function create(steps: ComposerStep[]): Promise<Spk> {
  const response = await call('planner', 'POST', '/spks', fields(steps));
  expect(response.status, await response.clone().text()).toBe(201);
  return spkOf(response);
}

const update = (spk: Spk, steps: ComposerStep[], key?: string) =>
  call('planner', 'PATCH', `/spks/${spk.id}`, { ...fields(steps), version: spk.version }, key);

const submit = (spk: Spk, steps: ComposerStep[], key?: string) =>
  call(
    'planner',
    'POST',
    `/spks/${spk.id}/submit`,
    { ...fields(steps), version: spk.version },
    key,
  );

async function storedSteps(spkId: number) {
  const { rows } = await testPool().query<{ id: string; module: string; step_config: unknown }>(
    `SELECT id, module, step_config FROM spk_assignments WHERE spk_id = $1 ORDER BY sequence_no`,
    [spkId],
  );
  return rows;
}

const statusOf = async (spkId: number) =>
  (await testPool().query<{ status: string }>(`SELECT status FROM spks WHERE id = $1`, [spkId]))
    .rows[0]?.status;

const setActive = (code: string, active: boolean) =>
  testPool().query(`UPDATE assignment_modules SET is_active = $2 WHERE code = $1`, [code, active]);

const pause = () => new Promise((resolve) => setTimeout(resolve, 500));

beforeAll(async () => {
  if (!SEED_FORMATS) throw new Error('migration 0009 has no INSERT of numbering_formats');
  engine = await startEngineApp(MODULE_SET, clock);
  await testPool().query(SEED_FORMATS);
  for (const module of MODULE_SET) await insertModuleRow(module.contract.row);
  await engine.account('planner', 'Planner');
  await engine.account('admin', 'System_Admin');
  vehicleId = await insertVehicle();
});

afterAll(async () => {
  await engine.app.close();
});

describe('TASK-207 the step composer routes', () => {
  it('AC-REG-001 Submit with no step is refused and nothing is saved', async () => {
    const spk = await create([]);
    const response = await submit(spk, []);
    expect(response.status).toBe(403);
    expect(await messageOf(response)).toBe(SPK_MESSAGES.noStep);
    expect(await statusOf(spk.id)).toBe('Draft');
  });

  it('AC-SPK-003 a step whose required section is empty is refused with "Step 1 needs its details." and the draft keeps its last saved steps', async () => {
    const spk = await create([step('Dummy')]);
    const response = await submit(spk, [step('Ct_Lists'), step('Dummy')]);
    expect(response.status).toBe(403);
    expect(await messageOf(response)).toBe('Step 1 needs its details.');
    expect((await storedSteps(spk.id)).map((row) => row.module)).toEqual(['Dummy']);
    expect(await statusOf(spk.id)).toBe('Draft');

    const blank = await submit(spk, [step('Ct_Fields', { details: { what: '  ' } })]);
    expect(blank.status).toBe(403);
    expect(await messageOf(blank)).toBe('Step 1 needs its details.');
  });

  it('AC-REG-002 the same module in two steps is saved and submitted', async () => {
    const spk = await create([step('Dummy'), step('Dummy')]);
    expect(spk.steps.map((saved) => [saved.sequenceNo, saved.module])).toEqual([
      [1, 'Dummy'],
      [2, 'Dummy'],
    ]);
    const response = await submit(spk, [step('Dummy'), step('Dummy')]);
    expect(response.status, await response.clone().text()).toBe(200);
    expect((await spkOf(response)).status).toBe('Pending_Approval');
    expect(await storedSteps(spk.id)).toHaveLength(2);
  });

  it('AC-REG-004 saving two steps in the other order renumbers them and each keeps its options and details', async () => {
    const fieldsStep = step('Ct_Fields', { options: { size: 3 }, details: { what: 'Bleed' } });
    const spk = await create([fieldsStep, step('Dummy')]);
    const response = await update(spk, [step('Dummy'), fieldsStep]);
    expect(response.status, await response.clone().text()).toBe(200);
    expect((await spkOf(response)).steps).toMatchObject([
      { sequenceNo: 1, ...step('Dummy') },
      { sequenceNo: 2, ...fieldsStep },
    ]);
    expect((await storedSteps(spk.id)).map((row) => row.step_config)).toEqual([
      { options: {}, details: {} },
      { options: { size: 3 }, details: { what: 'Bleed' } },
    ]);
  });

  it('REQ-REG-005 a new step of an inactive module is refused 409 on create and update; a saved one is kept, moved and submitted', async () => {
    const spk = await create([step('Ct_Off')]);
    await setActive('Ct_Off', false);
    try {
      const created = await call('planner', 'POST', '/spks', fields([step('Ct_Off')]));
      expect(created.status).toBe(409);
      expect(await messageOf(created)).toBe('This module is not available for new steps.');
      expect((await update(spk, [step('Ct_Off'), step('Ct_Off')])).status).toBe(409);

      const moved = await update(spk, [step('Dummy'), step('Ct_Off')]);
      expect(moved.status, await moved.clone().text()).toBe(200);
      const submitted = await submit(await spkOf(moved), [step('Dummy'), step('Ct_Off')]);
      expect(submitted.status, await submitted.clone().text()).toBe(200);
    } finally {
      await setActive('Ct_Off', true);
    }
  });

  it('REQ-REG-005 a deactivation and a save on two connections wait for each other', async () => {
    const spk = await create([]);
    // The deactivation holds the row first: the save of a new step waits, then is refused.
    const deactivation = await testPool().connect();
    let saveAnswer: Response | undefined;
    try {
      await deactivation.query('BEGIN');
      await deactivation.query(
        `SELECT id FROM assignment_modules WHERE code = 'Ct_Wait' FOR NO KEY UPDATE`,
      );
      const save = update(spk, [step('Ct_Wait')]).then((response) => {
        saveAnswer = response;
        return response;
      });
      await pause();
      expect(saveAnswer).toBeUndefined();
      await deactivation.query(
        `UPDATE assignment_modules SET is_active = false WHERE code = 'Ct_Wait'`,
      );
      await deactivation.query('COMMIT');
      expect((await save).status).toBe(409);
    } finally {
      deactivation.release();
      await setActive('Ct_Wait', true);
    }

    // A save holding the row FOR SHARE makes the deactivation wait.
    const saving = await testPool().connect();
    let deactivated: Response | undefined;
    try {
      await saving.query('BEGIN');
      await saving.query(`SELECT id FROM assignment_modules WHERE code = 'Ct_Wait' FOR SHARE`);
      const off = call('admin', 'POST', '/assignment-modules/Ct_Wait/deactivate', {
        reason: 'Retired',
      }).then((response) => {
        deactivated = response;
        return response;
      });
      await pause();
      expect(deactivated).toBeUndefined();
      await saving.query('COMMIT');
      expect((await off).status).toBe(200);
    } finally {
      saving.release();
      await setActive('Ct_Wait', true);
    }
  });

  it("REQ-SPK-017 executor roles outside the module's, an unknown module and a value of the wrong type are refused 400", async () => {
    const roles = await call(
      'planner',
      'POST',
      '/spks',
      fields([step('Dummy', { executorRoles: ['Driver'] })]),
    );
    expect(roles.status).toBe(400);
    const unknown = await call('planner', 'POST', '/spks', fields([step('Ct_Nowhere')]));
    expect(unknown.status).toBe(400);
    expect(await messageOf(unknown)).toBe('Choose the module from the palette.');
    const wrong = await call(
      'planner',
      'POST',
      '/spks',
      fields([step('Ct_Fields', { options: { size: 'big' } })]),
    );
    expect(wrong.status).toBe(400);
    expect(await messageOf(wrong)).toBe('Size must be a number.');
  });

  it('REQ-SPK-017 a fields-only save keeps the step ids', async () => {
    const steps = [step('Dummy'), step('Ct_Fields', { details: { what: 'A' } })];
    const spk = await create(steps);
    const before = (await storedSteps(spk.id)).map((row) => row.id);
    const response = await call('planner', 'PATCH', `/spks/${spk.id}`, {
      ...fields(steps, { title: 'Brake check, both sides' }),
      version: spk.version,
    });
    expect(response.status, await response.clone().text()).toBe(200);
    expect((await spkOf(response)).title).toBe('Brake check, both sides');
    expect((await storedSteps(spk.id)).map((row) => row.id)).toEqual(before);
  });

  it('NFR-01 Idempotency-Key replays create, update and a refused submit', async () => {
    const createKey = nextKey();
    const first = await call('planner', 'POST', '/spks', fields([step('Dummy')]), createKey);
    const again = await call('planner', 'POST', '/spks', fields([step('Dummy')]), createKey);
    expect(first.status).toBe(201);
    expect(again.status).toBe(201);
    const spk = await spkOf(first);
    expect((await spkOf(again)).id).toBe(spk.id);

    const updateKey = nextKey();
    const updated = await update(spk, [step('Dummy'), step('Dummy')], updateKey);
    const replayed = await update(spk, [step('Dummy'), step('Dummy')], updateKey);
    expect(updated.status).toBe(200);
    expect(replayed.status).toBe(200);
    const after = await spkOf(updated);
    expect((await spkOf(replayed)).version).toBe(after.version);

    const submitKey = nextKey();
    const refused = await submit(after, [step('Ct_Lists')], submitKey);
    const refusedAgain = await submit(after, [step('Ct_Lists')], submitKey);
    expect(refused.status).toBe(403);
    expect(refusedAgain.status).toBe(403);
    expect(await messageOf(refusedAgain)).toBe('Step 1 needs its details.');

    expect((await call('planner', 'POST', '/spks', fields([]), null)).status).toBe(400);
  });

  it('NFR-03 a stale version is 409', async () => {
    const spk = await create([step('Dummy')]);
    expect((await update(spk, [step('Dummy'), step('Dummy')])).status).toBe(200);
    expect((await update(spk, [step('Dummy')])).status).toBe(409);
  });

  it('REQ-SPK-017 the audit record holds the steps before and after', async () => {
    const spk = await create([step('Dummy')]);
    expect((await update(spk, [step('Dummy'), step('Ct_Off')])).status).toBe(200);
    const { rows } = await testPool().query<{
      before: { steps: unknown[] };
      after: { steps: unknown[] };
    }>(
      `SELECT before, after FROM audit_logs WHERE entity = 'spk' AND entity_id = $1 AND action = 'update'`,
      [spk.id],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.before.steps).toEqual([expect.objectContaining({ module: 'Dummy' })]);
    expect(rows[0]?.after.steps).toEqual([
      expect.objectContaining({ module: 'Dummy', sequenceNo: 1 }),
      expect.objectContaining({ module: 'Ct_Off', sequenceNo: 2 }),
    ]);
  });

  it('DEC-145 a Pending_Approval SPK refuses a step save (edit policy 403)', async () => {
    const spk = await create([step('Dummy')]);
    const submitted = await submit(spk, [step('Dummy')]);
    expect(submitted.status).toBe(200);
    const response = await update(await spkOf(submitted), [step('Dummy'), step('Dummy')]);
    expect(response.status).toBe(403);
    expect(await messageOf(response)).toBe(SPK_MESSAGES.notDraft);
  });

  it('REQ-SPK-017 GET /spks/options lists the modules with offered', async () => {
    await setActive('Ct_Off', false);
    try {
      const response = await fetch(`${engine.baseUrl}/spks/options`, {
        headers: engine.auth('planner'),
      });
      expect(response.status).toBe(200);
      const { modules } = (await response.json()) as SpkFormOptionsResponse;
      const offered = new Map(modules.map((module) => [module.code, module.offered]));
      expect(offered.get('Dummy')).toBe(true);
      expect(offered.get('Ct_Lists')).toBe(true);
      expect(offered.get('Ct_Off')).toBe(false);
      const fieldsRow = modules.find((module) => module.code === 'Ct_Fields');
      expect(fieldsRow?.creationSchema?.fields).toHaveLength(1);
    } finally {
      await setActive('Ct_Off', true);
    }
  });

  it('DEC-93 a saved draft lists the same allowedActions as before the composer', async () => {
    const spk = await create([step('Dummy')]);
    expect([...spk.allowedActions].sort()).toEqual(['cancel', 'edit', 'submit']);
  });
});
