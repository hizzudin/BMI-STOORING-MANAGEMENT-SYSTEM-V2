import {
  MODULE_ACTIONS,
  MODULE_PAGE_ACTIONS,
  type AssignmentModule,
  type AssignmentModuleListResponse,
  type ModuleAction,
  type ModulePageAction,
} from '@bmi/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MODULES } from '../../../src/app.modules.js';
import { registryGateways } from '../../../src/infra/db/registry-gateways.js';
import { DrizzleUnitOfWork } from '../../../src/infra/db/unit-of-work.js';
import { dummyModule } from '../../../src/modules/dummy/dummy-module.js';
import { findContractBreaks } from '../harness/allowed-actions-contract.js';
import { testPool } from '../harness/database.js';
import { FakeClock } from '../harness/fake-clock.js';
import {
  codelessRow,
  insertModuleRow,
  insertSpkWithSteps,
  insertVehicle,
  startEngineApp,
  type EngineApp,
} from '../harness/modules.js';

// TASK-215 (specs/design.md 5.27, REQ-REG-008, REQ-REG-005, DEC-150, DEC-151): the Settings
// Modules routes: rename and palette order under the optimistic lock, the open SPKs of each
// module, and the allowedActions contract of the module and of the page.

const clock = FakeClock.atWib('2026-11-28 10:00');
let engine: EngineApp;
let planner = 0;
let keys = 0;
const key = () => `reg-edit-${(keys += 1)}`;
const json = (who: string, k = key()) => ({
  ...engine.auth(who),
  'Content-Type': 'application/json',
  'Idempotency-Key': k,
});

const list = async (who = 'rina') => {
  const response = await fetch(`${engine.baseUrl}/assignment-modules`, {
    headers: engine.auth(who),
  });
  return (await response.json()) as AssignmentModuleListResponse;
};
const moduleOf = async (code: string) =>
  (await list()).items.find((m) => m.code === code) as AssignmentModule;
const rename = (who: string, code: string, body: unknown, k = key()) =>
  fetch(`${engine.baseUrl}/assignment-modules/${code}`, {
    method: 'PATCH',
    headers: json(who, k),
    body: JSON.stringify(body),
  });
const reorder = (who: string, items: { code: string; version: number }[], k = key()) =>
  fetch(`${engine.baseUrl}/assignment-modules/order`, {
    method: 'PUT',
    headers: json(who, k),
    body: JSON.stringify({ items }),
  });
const messageOf = async (response: Response) =>
  ((await response.json()) as { message: string }).message;
const audits = async (entity: string, action: string) =>
  (
    await testPool().query<{ entity_id: string; before: unknown; after: unknown }>(
      `SELECT entity_id, before, after FROM audit_logs WHERE entity = $1 AND action = $2 ORDER BY id`,
      [entity, action],
    )
  ).rows;
const current = async () => (await list()).items.map((m) => ({ code: m.code, version: m.version }));

beforeAll(async () => {
  engine = await startEngineApp(MODULES, clock);
  planner = await engine.account('rina', 'Planner');
  await engine.account('yusuf', 'System_Admin');
  await engine.account('ani', 'Accounting');
  await insertModuleRow({ ...dummyModule.row, sortOrder: 1 });
  await insertModuleRow({ ...codelessRow('Alpha_Module', 'Alpha module'), sortOrder: 2 });
  await insertModuleRow({ ...codelessRow('Beta_Module', 'Beta module'), sortOrder: 3 });
});

afterAll(async () => {
  await engine.app.close();
});

describe('TASK-215 Settings Modules routes (REQ-REG-008, REQ-REG-005, DEC-150, DEC-151)', () => {
  it('REQ-REG-008 GET lists status, the open SPK count and the newest numbers, leaving out final and deleted SPKs and counting an SPK once', async () => {
    const vehicleId = await insertVehicle();
    const active = await insertSpkWithSteps(vehicleId, planner, ['Dummy', 'Dummy'], 'Active');
    const rejected = await insertSpkWithSteps(vehicleId, planner, ['Dummy'], 'Rejected');
    await insertSpkWithSteps(vehicleId, planner, ['Dummy'], 'Completed');
    const cancelled = await insertSpkWithSteps(vehicleId, planner, ['Dummy'], 'Draft');
    await testPool().query(
      `UPDATE spks SET status = 'Cancelled', cancel_reason = 'Not needed' WHERE id = $1`,
      [cancelled.spkId],
    );
    const deleted = await insertSpkWithSteps(vehicleId, planner, ['Dummy'], 'Draft');
    await testPool().query(`UPDATE spks SET deleted_at = now() WHERE id = $1`, [deleted.spkId]);

    const page = await list('rina');
    expect(page.allowedActions).toEqual(['reorder', 'openSpk']);
    const dummy = page.items.find((m) => m.code === 'Dummy');
    expect(dummy?.status).toBe('Active');
    expect(dummy?.openSpkCount).toBe(2);
    expect(dummy?.openSpks.map((s) => s.id)).toEqual([rejected.spkId, active.spkId]);
    expect(page.items.find((m) => m.code === 'Alpha_Module')).toEqual(
      expect.objectContaining({ status: 'Not_in_code', openSpkCount: 0, openSpks: [] }),
    );
    const refused = await fetch(`${engine.baseUrl}/assignment-modules`, {
      headers: engine.auth('ani'),
    });
    expect(refused.status).toBe(403);
  });

  it('REQ-REG-008 merge review 1 a rename and a deactivate answer the open SPK count the list shows', async () => {
    const listed = await moduleOf('Dummy');
    expect(listed.openSpkCount).toBeGreaterThan(0);
    const saved = await rename('rina', 'Dummy', { name: 'Dummy renamed', version: listed.version });
    const body = (await saved.json()) as AssignmentModule;
    expect([body.openSpkCount, body.openSpks]).toEqual([listed.openSpkCount, listed.openSpks]);
    const back = await rename('rina', 'Dummy', { name: listed.name, version: body.version });
    expect(((await back.json()) as AssignmentModule).openSpkCount).toBe(listed.openSpkCount);
  });

  it('REQ-REG-005 DEC-151 merge review 5 a deactivation waits while holdForUse holds the module, then runs', async () => {
    const unitOfWork = new DrizzleUnitOfWork(testPool(), registryGateways);
    let deactivated: Promise<Response> | undefined;
    let settledEarly = false;
    await unitOfWork.run(async ({ modules }) => {
      await modules.holdForUse(['Beta_Module', 'Alpha_Module']);
      deactivated = fetch(`${engine.baseUrl}/assignment-modules/Alpha_Module/deactivate`, {
        method: 'POST',
        headers: json('rina'),
        body: JSON.stringify({ reason: 'Held' }),
      });
      void deactivated.then(() => (settledEarly = true));
      await new Promise((resolve) => setTimeout(resolve, 800));
      expect(settledEarly).toBe(false);
    });
    expect((await (deactivated as Promise<Response>)).status).toBe(200);
    const back = await fetch(`${engine.baseUrl}/assignment-modules/Alpha_Module/activate`, {
      method: 'POST',
      headers: json('rina'),
      body: JSON.stringify({ reason: 'Back' }),
    });
    expect(back.status).toBe(200);
  });

  it('REQ-REG-008 PATCH renames with one audit record and answers the new version', async () => {
    const before = await moduleOf('Alpha_Module');
    const saved = await rename('rina', 'Alpha_Module', {
      name: ' Alpha renamed ',
      version: before.version,
    });
    expect(saved.status).toBe(200);
    const body = (await saved.json()) as AssignmentModule;
    expect(body).toEqual(
      expect.objectContaining({ name: 'Alpha renamed', version: before.version + 1 }),
    );
    const renames = (await audits('assignment_module', 'rename')).filter(
      (record) => JSON.stringify(record.after) === JSON.stringify({ name: 'Alpha renamed' }),
    );
    expect(renames).toEqual([
      expect.objectContaining({
        before: { name: 'Alpha module' },
        after: { name: 'Alpha renamed' },
      }),
    ]);
  });

  it('REQ-REG-008 PATCH refuses a blank name (400), a taken name (409), a stale version (409), an unknown code (404) and Accounting (403)', async () => {
    const alpha = await moduleOf('Alpha_Module');
    const blank = await rename('rina', 'Alpha_Module', { name: '  ', version: alpha.version });
    expect(blank.status).toBe(400);
    const taken = await rename('rina', 'Alpha_Module', {
      name: 'BETA MODULE',
      version: alpha.version,
    });
    expect(taken.status).toBe(409);
    expect(await messageOf(taken)).toBe('Another module already has this name.');
    const stale = await rename('rina', 'Alpha_Module', {
      name: 'Other',
      version: alpha.version + 1,
    });
    expect(stale.status).toBe(409);
    expect(await messageOf(stale)).toBe(
      'Someone else saved this record first. Reload it and try again.',
    );
    expect((await rename('rina', 'Nope_Module', { name: 'X', version: 1 })).status).toBe(404);
    const accounting = await rename('ani', 'Alpha_Module', { name: 'X', version: alpha.version });
    expect(accounting.status).toBe(403);
  });

  it('REQ-REG-008 NFR-01 the same Idempotency-Key twice replays the first answer', async () => {
    const alpha = await moduleOf('Alpha_Module');
    const k = key();
    const body = { name: 'Alpha again', version: alpha.version };
    const first = await rename('yusuf', 'Alpha_Module', body, k);
    const second = await rename('yusuf', 'Alpha_Module', body, k);
    expect([first.status, second.status]).toEqual([200, 200]);
    expect(await second.json()).toEqual(await first.json());
  });

  it('REQ-REG-008 NFR-03 two parallel renames of one module: one is saved, the other is 409', async () => {
    const alpha = await moduleOf('Alpha_Module');
    const answers = await Promise.all([
      rename('rina', 'Alpha_Module', { name: 'Alpha one', version: alpha.version }),
      rename('yusuf', 'Alpha_Module', { name: 'Alpha two', version: alpha.version }),
    ]);
    expect(answers.map((a) => a.status).sort()).toEqual([200, 409]);
  });

  it('REQ-REG-008 DEC-150 two modules renamed in parallel to one name: the unique index refuses the second', async () => {
    const [alpha, beta] = [await moduleOf('Alpha_Module'), await moduleOf('Beta_Module')];
    const answers = await Promise.all([
      rename('rina', 'Alpha_Module', { name: 'Same name', version: alpha.version }),
      rename('yusuf', 'Beta_Module', { name: 'same NAME', version: beta.version }),
    ]);
    expect(answers.map((a) => a.status).sort()).toEqual([200, 409]);
    const refused = answers.find((a) => a.status === 409) as Response;
    expect(await messageOf(refused)).toBe('Another module already has this name.');
    const names = (await list()).items.map((m) => m.name.toLowerCase());
    expect(names.filter((name) => name === 'same name')).toHaveLength(1);
  });

  it('REQ-REG-008 PUT order numbers the modules 1 to n and writes one audit record; 400 for a code twice; 409 for a missing or stale module', async () => {
    const now = await current();
    const reversed = [...now].reverse();
    const saved = await reorder('rina', reversed);
    expect(saved.status).toBe(200);
    const body = (await saved.json()) as AssignmentModuleListResponse;
    expect(body.items.map((m) => [m.code, m.sortOrder])).toEqual(
      reversed.map((m, index) => [m.code, index + 1]),
    );
    expect((await list()).items.map((m) => m.code)).toEqual(reversed.map((m) => m.code));
    const records = await audits('assignment_modules', 'reorder');
    expect(records).toEqual([
      {
        entity_id: '0',
        before: { order: now.map((m) => m.code) },
        after: { order: reversed.map((m) => m.code) },
      },
    ]);

    const fresh = await current();
    const [first, second] = fresh as [(typeof fresh)[number], (typeof fresh)[number]];
    const twice = await reorder('rina', [first, first, second]);
    expect(twice.status).toBe(400);
    expect(await messageOf(twice)).toBe('The order must list every module once.');
    expect((await reorder('rina', fresh.slice(1))).status).toBe(409);
    const stale = fresh.map((m) => ({ ...m, version: m.version + 5 }));
    expect((await reorder('rina', stale)).status).toBe(409);
    expect((await reorder('ani', fresh)).status).toBe(403);
  });

  it('REQ-REG-005 DEC-151 deactivating an inactive module is 403 with its sentence', async () => {
    const post = (action: string) =>
      fetch(`${engine.baseUrl}/assignment-modules/Beta_Module/${action}`, {
        method: 'POST',
        headers: json('rina'),
        body: JSON.stringify({ reason: 'Check' }),
      });
    expect((await post('deactivate')).status).toBe(200);
    const again = await post('deactivate');
    expect(again.status).toBe(403);
    expect(await messageOf(again)).toBe('This module is already inactive.');
    expect((await post('activate')).status).toBe(200);
  });

  it('REQ-REG-008 DEC-151 a reorder finishes while another transaction holds steps of two modules inserted in the opposite order', async () => {
    const vehicleId = await insertVehicle();
    const { spkId } = await insertSpkWithSteps(vehicleId, planner, [], 'Draft');
    const client = await testPool().connect();
    try {
      await client.query('BEGIN');
      for (const [sequence, module] of [
        [1, 'Beta_Module'],
        [2, 'Alpha_Module'],
      ] as const) {
        await client.query(
          `INSERT INTO spk_assignments (spk_id, sequence_no, module, executor_roles, verifier_role)
           VALUES ($1, $2, $3, '{Mechanic}', 'Planner')`,
          [spkId, sequence, module],
        );
      }
      const now = await current();
      const saved = await reorder('rina', [...now].reverse());
      expect(saved.status).toBe(200);
      await client.query('COMMIT');
    } finally {
      client.release();
    }
  });

  it('REQ-REG-008 DEC-93 the allowedActions of a module and of the page are exactly what the API accepts', async () => {
    const restore = (code: string, isActive: boolean) =>
      testPool().query(`UPDATE assignment_modules SET is_active = $2 WHERE code = $1`, [
        code,
        isActive,
      ]);
    const sendModule = (who: string, code: string) => async (action: ModuleAction) => {
      const row = await moduleOf(code);
      const response =
        action === 'rename'
          ? await rename(who, code, { name: row.name, version: row.version })
          : await fetch(`${engine.baseUrl}/assignment-modules/${code}/${action}`, {
              method: 'POST',
              headers: json(who),
              body: JSON.stringify({ reason: 'Contract' }),
            });
      await restore(code, row.isActive);
      return response.status;
    };
    const listedModule = (who: string, code: string) => async () =>
      (await list(who)).items.find((m) => m.code === code)?.allowedActions ?? [];
    await restore('Beta_Module', false);
    const moduleBreaks = await findContractBreaks(MODULE_ACTIONS, [
      {
        label: 'Planner on an active module',
        listed: listedModule('rina', 'Dummy'),
        send: sendModule('rina', 'Dummy'),
      },
      {
        label: 'System Admin on an inactive module',
        listed: listedModule('yusuf', 'Beta_Module'),
        send: sendModule('yusuf', 'Beta_Module'),
      },
    ]);
    await restore('Beta_Module', true);
    expect(moduleBreaks).toEqual([]);

    const vehicleId = await insertVehicle();
    const open = await insertSpkWithSteps(vehicleId, planner, ['Dummy'], 'Active');
    const sendPage = (who: string) => async (action: ModulePageAction) => {
      const response =
        action === 'reorder'
          ? await reorder(who, await current())
          : await fetch(`${engine.baseUrl}/spks/${open.spkId}/detail`, {
              headers: engine.auth(who),
            });
      return response.status;
    };
    const pageBreaks = await findContractBreaks(MODULE_PAGE_ACTIONS, [
      {
        label: 'Planner on the page',
        listed: async () => (await list('rina')).allowedActions,
        send: sendPage('rina'),
      },
      {
        label: 'System Admin on the page',
        listed: async () => (await list('yusuf')).allowedActions,
        send: sendPage('yusuf'),
      },
    ]);
    expect(pageBreaks).toEqual([]);
  });
});
