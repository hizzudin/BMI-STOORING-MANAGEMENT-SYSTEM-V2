import { wibCalendarDay } from '@bmi/shared';
import type { PmPackage, PmPackageListResponse, SpkPreset } from '@bmi/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MODULES } from '../../../src/app.modules.js';
import { testPool } from '../harness/database.js';
import { FakeClock } from '../harness/fake-clock.js';
import {
  insertModuleRow,
  insertVehicle,
  startEngineApp,
  type EngineApp,
} from '../harness/modules.js';

/**
 * TASK-209 (specs/design.md 5.33, REQ-REG-007, DEC-70, DEC-164, DEC-165): PM packages through
 * the API. A class decides the intervals; a preset is optional and follows its newest version;
 * every write is idempotent and versioned; Deactivate and Activate replace deletion.
 */

const clock = FakeClock.atWib('2026-12-06 10:00');
let engine: EngineApp;
let vehicleId = 0;
let poweredClass = 0;
let towedClass = 0;
let keys = 0;
let sequence = 0;

const nextKey = () => `pm-packages-${process.pid}-${(keys += 1)}`;
const unique = (prefix: string) => `${prefix}-${process.pid}-${(sequence += 1)}`;
const uniqueCode = () => `PM-${process.pid}-${(sequence += 1)}`;

const dummyStep = {
  module: 'Dummy',
  executorRoles: ['Mechanic'],
  verifierRole: 'Planner',
  isOptional: false,
  options: {},
  details: {},
};

function call(
  who: string,
  method: string,
  path: string,
  body?: unknown,
  key: string | null = nextKey(),
): Promise<Response> {
  return fetch(`${engine.baseUrl}${path}`, {
    method,
    headers: {
      ...engine.auth(who),
      'Content-Type': 'application/json',
      ...(key === null ? {} : { 'Idempotency-Key': key }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

const messageOf = async (response: Response) =>
  ((await response.json()) as { message: string }).message;
const listOf = async (response: Response) => (await response.json()) as PmPackageListResponse;
const packageOf = async (response: Response) =>
  ((await response.json()) as { pmPackage: PmPackage }).pmPackage;
const presetOf = async (response: Response) =>
  ((await response.json()) as { preset: SpkPreset }).preset;

const fields = (change: Record<string, unknown> = {}) => ({
  code: uniqueCode(),
  name: `PM ${unique('name')}`,
  vehicleClassId: poweredClass,
  intervalKm: 10000,
  intervalDays: 180,
  presetId: null,
  tasks: ['Engine oil and filter', 'Diesel filter'],
  ...change,
});

const createPackage = (change: Record<string, unknown> = {}, key = nextKey()) =>
  call('planner', 'POST', '/pm-packages', fields(change), key);
const createPreset = async (name: string): Promise<SpkPreset> => {
  const response = await call(
    'planner',
    'POST',
    '/spk-presets',
    { name, category: 'PM', requiresDowntime: true, steps: [dummyStep] },
    nextKey(),
  );
  expect(response.status).toBe(201);
  return presetOf(response);
};
const storedPackage = async (id: number): Promise<PmPackage> => {
  const listed = await listOf(await call('planner', 'GET', '/pm-packages'));
  const found = listed.packages.find((one) => one.id === id);
  if (!found) throw new Error(`package ${id} is not listed`);
  return found;
};
const pause = (ms = 50) => new Promise((resolve) => setTimeout(resolve, ms));

beforeAll(async () => {
  engine = await startEngineApp(MODULES, clock);
  for (const module of MODULES) await insertModuleRow(module.contract.row);
  await engine.account('planner', 'Planner');
  await engine.account('mechanic', 'Mechanic');
  await engine.account('admin', 'System_Admin');
  vehicleId = await insertVehicle();
  const { rows: powered } = await testPool().query<{ vehicle_class_id: string }>(
    'SELECT vehicle_class_id FROM vehicles WHERE id = $1',
    [vehicleId],
  );
  poweredClass = Number(powered[0]?.vehicle_class_id);
  const { rows: layout } = await testPool().query<{ id: string }>(
    `INSERT INTO chassis_layouts (code, name, definition, axle_count, tyre_count)
     VALUES ($1, $1, '{"frontDrawing":"None","spareCount":0,"axles":[{"role":"Steer","tyresPerSide":1}]}', 1, 2)
     RETURNING id`,
    [`TL_${process.pid}`],
  );
  const { rows: towed } = await testPool().query<{ id: string }>(
    `INSERT INTO vehicle_classes (code, name, unit_kind, default_chassis_layout_id)
     VALUES ($1, 'Trailer tail', 'Towed', $2) RETURNING id`,
    [`TC_${process.pid}`, layout[0]?.id],
  );
  towedClass = Number(towed[0]?.id);
});

afterAll(async () => {
  await engine.app.close();
});

describe('TASK-209 PM packages (REQ-REG-007, REQ-REG-005, DEC-164, DEC-165)', () => {
  it('REQ-REG-007 create, list, edit, deactivate and activate a package with one audit record each', async () => {
    const code = uniqueCode();
    const created = await createPackage({ code, name: 'TH 10.000 km' });
    expect(created.status).toBe(201);
    const before = await packageOf(created);
    expect(before).toMatchObject({
      code,
      name: 'TH 10.000 km',
      vehicleClassId: poweredClass,
      unitKind: 'Powered',
      intervalKm: 10000,
      intervalDays: 180,
      preset: null,
      status: 'Active',
      version: 1,
      allowedActions: ['edit', 'deactivate'],
    });
    expect(before.tasks.map((task) => task.description)).toEqual([
      'Engine oil and filter',
      'Diesel filter',
    ]);

    const listed = await listOf(await call('planner', 'GET', '/pm-packages'));
    expect(listed.allowedActions).toEqual(['create']);
    expect(listed.classes.some((one) => one.id === towedClass)).toBe(true);
    expect(listed.packages.find((one) => one.id === before.id)).toMatchObject({ code });

    const edited = await call(
      'planner',
      'PATCH',
      `/pm-packages/${before.id}`,
      {
        code,
        name: 'TH 20.000 km',
        intervalKm: 20000,
        intervalDays: 360,
        tasks: ['Air filter'],
        version: before.version,
      },
      nextKey(),
    );
    expect(edited.status).toBe(200);
    const after = await packageOf(edited);
    expect(after).toMatchObject({ name: 'TH 20.000 km', version: 2 });
    expect(after.tasks.map((task) => task.description)).toEqual(['Air filter']);

    const off = await call(
      'planner',
      'POST',
      `/pm-packages/${before.id}/deactivate`,
      { version: after.version },
      nextKey(),
    );
    expect(off.status).toBe(200);
    expect(await packageOf(off)).toMatchObject({
      status: 'Inactive',
      version: 3,
      allowedActions: ['edit', 'activate'],
    });
    const on = await call(
      'planner',
      'POST',
      `/pm-packages/${before.id}/activate`,
      { version: 3 },
      nextKey(),
    );
    expect(on.status).toBe(200);
    const active = await packageOf(on);
    expect(active).toMatchObject({ status: 'Active', version: 4 });

    const { rows: audits } = await testPool().query<{
      action: string;
      before: { tasks?: string[] } | null;
      after: { tasks?: string[] };
    }>(
      `SELECT action, before, after FROM audit_logs
       WHERE entity = 'pm_package' AND entity_id = $1 ORDER BY id`,
      [before.id],
    );
    expect(audits.map((row) => row.action).slice(0, 4)).toEqual([
      'create',
      'update',
      'deactivate',
      'activate',
    ]);
    expect(audits[0]?.after.tasks).toEqual(['Engine oil and filter', 'Diesel filter']);
    expect(audits[1]?.before?.tasks).toEqual(['Engine oil and filter', 'Diesel filter']);
    expect(audits[1]?.after.tasks).toEqual(['Air filter']);

    // DEC-165 S10: an interval change never rewrites the vehicle's schedule.
    await testPool().query(
      `INSERT INTO vehicle_pm_schedule
         (vehicle_id, package_id, last_done_odometer, last_done_date, next_due_km, next_due_date)
       VALUES ($1, $2, 0, '2026-01-01', $3, '2026-06-30')`,
      [vehicleId, before.id, 20000],
    );
    const changed = await call(
      'planner',
      'PATCH',
      `/pm-packages/${before.id}`,
      {
        code,
        name: 'TH 30.000 km',
        intervalKm: 30000,
        intervalDays: 540,
        tasks: ['Air filter'],
        version: active.version,
      },
      nextKey(),
    );
    expect(changed.status).toBe(200);
    const { rows: schedule } = await testPool().query<{
      next_due_km: number;
      next_due_date: string;
    }>(
      `SELECT next_due_km, to_char(next_due_date, 'YYYY-MM-DD') AS next_due_date
       FROM vehicle_pm_schedule WHERE package_id = $1`,
      [before.id],
    );
    expect(schedule[0]).toMatchObject({ next_due_km: 20000, next_due_date: '2026-06-30' });
  });

  it('REQ-IAM-007 NFR-02 the audit log names a PM package by its code in Settings', async () => {
    const code = uniqueCode();
    expect((await createPackage({ code })).status).toBe(201);
    // A wide window around today: the list filters by WIB day, the record is written with the
    // database's now(), and the local DB session may sit in another timezone (NFR-14). Fixed dates
    // made this test fail on every later day (found on 2026-12-08 in TASK-210's full run).
    const today = new Date();
    const from = wibCalendarDay(new Date(today.getTime() - 30 * 86_400_000));
    const to = wibCalendarDay(new Date(today.getTime() + 30 * 86_400_000));
    const response = await call(
      'admin',
      'GET',
      `/audit-logs?area=Settings&from=${from}&to=${to}&pageSize=100`,
      undefined,
      null,
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      items: { record: string; action: string }[];
    };
    expect(body.items.some((item) => item.record === code && item.action === 'create')).toBe(true);
  });

  it('DEC-164 the class decides the intervals, also from a raw request', async () => {
    const towedWithKm = await createPackage({ vehicleClassId: towedClass, intervalKm: 1000 });
    expect(towedWithKm.status).toBe(400);
    expect(await messageOf(towedWithKm)).toBe('A Towed class uses days only.');

    const poweredWithoutKm = await createPackage({ intervalKm: null });
    expect(poweredWithoutKm.status).toBe(400);
    expect(await messageOf(poweredWithoutKm)).toBe('Enter the interval in km.');

    const towedOnly = await createPackage({
      vehicleClassId: towedClass,
      intervalKm: null,
      intervalDays: 90,
    });
    expect(towedOnly.status).toBe(201);
    expect(await packageOf(towedOnly)).toMatchObject({
      unitKind: 'Towed',
      intervalKm: null,
      intervalDays: 90,
    });

    const unknown = await createPackage({ vehicleClassId: 999999 });
    expect(unknown.status).toBe(400);
    expect(await messageOf(unknown)).toBe('Choose the vehicle class from the list.');

    const withoutClass = await call('planner', 'POST', '/pm-packages', {
      ...fields(),
      vehicleClassId: undefined,
    });
    expect(withoutClass.status).toBe(400);
    const invalid = (await withoutClass.json()) as {
      message: string;
      issues: { path: string; message: string }[];
    };
    expect(invalid.message).toBe('Validation failed');
    expect(invalid.issues[0]).toEqual({
      path: 'vehicleClassId',
      message: 'Choose the vehicle class from the list.',
    });
  });

  it('DEC-164 DEC-165 B2 the code is unique per class regardless of case, also for two concurrent saves', async () => {
    const code = uniqueCode();
    expect((await createPackage({ code })).status).toBe(201);
    const duplicate = await createPackage({ code: code.toLowerCase() });
    expect(duplicate.status).toBe(409);
    expect(await messageOf(duplicate)).toBe('Another package of this class already has this code.');

    const otherClass = await createPackage({
      code,
      vehicleClassId: towedClass,
      intervalKm: null,
    });
    expect(otherClass.status).toBe(201);

    const raceCode = uniqueCode();
    const [first, second] = await Promise.all([
      createPackage({ code: raceCode, name: 'Race A' }),
      createPackage({ code: raceCode.toUpperCase(), name: 'Race B' }),
    ]);
    expect([first.status, second.status].sort()).toEqual([201, 409]);
    const { rows: codeCount } = await testPool().query<{ n: string }>(
      'SELECT count(*)::text AS n FROM pm_packages WHERE lower(package_code) = lower($1)',
      [raceCode],
    );
    expect(codeCount[0]?.n).toBe('1');
  });

  it('DEC-165 S6 a package follows the newest preset version; a preset deactivation keeps it and blocks a new pick', async () => {
    const name = unique(`PM preset ${process.pid}`);
    const preset = await createPreset(name);
    const created = await createPackage({ presetId: preset.id });
    expect(created.status).toBe(201);
    const pkg = await packageOf(created);
    expect(pkg.preset).toMatchObject({
      id: preset.id,
      name,
      version: 1,
      active: true,
    });

    const version2Response = await call(
      'planner',
      'POST',
      '/spk-presets',
      { name, category: 'PM', requiresDowntime: true, steps: [dummyStep] },
      nextKey(),
    );
    expect(version2Response.status).toBe(201);
    const version2 = await presetOf(version2Response);
    const moved = await storedPackage(pkg.id);
    expect(moved).toMatchObject({
      presetId: version2.id,
      preset: { id: version2.id, version: 2 },
    });
    // DEC-165 S6/S10: the preset save audit records the moved package ids.
    const { rows: presetAudits } = await testPool().query<{
      after: { movedPmPackages?: number[] };
    }>(
      `SELECT after FROM audit_logs
       WHERE entity = 'spk_preset' AND entity_id = $1 AND action = 'new_version'`,
      [version2.id],
    );
    expect(presetAudits[0]?.after.movedPmPackages).toContain(pkg.id);

    const presets = (await (await call('planner', 'GET', '/spk-presets')).json()) as {
      presets: SpkPreset[];
    };
    const listedPreset = presets.presets.find((one) => one.name === name);
    expect(listedPreset?.usedBy).toContainEqual({
      kind: 'PM package',
      id: pkg.id,
      name: pkg.name,
    });

    const off = await call(
      'planner',
      'POST',
      `/spk-presets/${version2.id}/deactivate`,
      {},
      nextKey(),
    );
    expect(off.status).toBe(200);
    const kept = await storedPackage(pkg.id);
    expect(kept).toMatchObject({ presetId: version2.id, preset: { active: false } });

    // An edit that does not touch the preset still saves (the named inactive preset is kept).
    const edit = await call(
      'planner',
      'PATCH',
      `/pm-packages/${pkg.id}`,
      {
        code: kept.code,
        name: kept.name,
        intervalKm: kept.intervalKm,
        intervalDays: kept.intervalDays,
        tasks: kept.tasks.map((task) => task.description),
        version: kept.version,
      },
      nextKey(),
    );
    expect(edit.status).toBe(200);
    expect(await packageOf(edit)).toMatchObject({ presetId: version2.id });

    const other = await packageOf(await createPackage());
    const refused = await call(
      'planner',
      'PATCH',
      `/pm-packages/${other.id}`,
      {
        code: other.code,
        name: other.name,
        intervalKm: other.intervalKm,
        intervalDays: other.intervalDays,
        presetId: version2.id,
        tasks: ['A task'],
        version: other.version,
      },
      nextKey(),
    );
    expect(refused.status).toBe(409);
    expect(await messageOf(refused)).toBe('This preset is no longer offered.');
  });

  it('NFR-01 NFR-03 a retried create replays, a stale version is 409, and a refused role is 403', async () => {
    const key = nextKey();
    const body = fields();
    const first = await call('planner', 'POST', '/pm-packages', body, key);
    expect(first.status).toBe(201);
    const again = await call('planner', 'POST', '/pm-packages', body, key);
    expect(again.status).toBe(201);
    const { rows: count } = await testPool().query<{ n: string }>(
      'SELECT count(*)::text AS n FROM pm_packages WHERE package_code = $1',
      [body.code],
    );
    expect(count[0]?.n).toBe('1');

    const pkg = await packageOf(first);
    const stale = await call(
      'planner',
      'PATCH',
      `/pm-packages/${pkg.id}`,
      {
        code: pkg.code,
        name: 'Stale name',
        intervalKm: pkg.intervalKm,
        intervalDays: pkg.intervalDays,
        tasks: ['A task'],
        version: 99,
      },
      nextKey(),
    );
    expect(stale.status).toBe(409);
    expect(await messageOf(stale)).toBe(
      'Someone else saved this record first. Reload it and try again.',
    );

    const forbidden = await call('mechanic', 'GET', '/pm-packages');
    expect(forbidden.status).toBe(403);
    const withoutKey = await call('planner', 'POST', '/pm-packages', fields(), null);
    expect(withoutKey.status).toBe(400);
    expect(await messageOf(withoutKey)).toContain('Idempotency-Key is required');
  });

  it('DEC-165 B1 a preset save and a package save in either order leave the package on the newest version', async () => {
    for (const presetFirst of [true, false]) {
      const name = unique(`Race preset ${process.pid} ${presetFirst ? 'P' : 'E'}`);
      const preset = await createPreset(name);
      const pkg = await packageOf(await createPackage({ presetId: preset.id }));
      const editBody = {
        code: pkg.code,
        name: pkg.name,
        intervalKm: pkg.intervalKm,
        intervalDays: pkg.intervalDays,
        presetId: preset.id,
        tasks: pkg.tasks.map((task) => task.description),
        version: pkg.version,
      };
      const save = () =>
        call(
          'planner',
          'POST',
          '/spk-presets',
          { name, category: 'PM', requiresDowntime: true, steps: [dummyStep] },
          nextKey(),
        );
      const edit = () => call('planner', 'PATCH', `/pm-packages/${pkg.id}`, editBody, nextKey());
      let saveResponse: Response;
      let editResponse: Response;
      if (presetFirst) {
        const saveStarted = save();
        await pause();
        [saveResponse, editResponse] = await Promise.all([saveStarted, edit()]);
      } else {
        const editStarted = edit();
        await pause();
        [editResponse, saveResponse] = await Promise.all([editStarted, save()]);
      }
      expect(saveResponse.status).toBe(201);
      expect(editResponse.status).toBe(200);
      const newest = await presetOf(saveResponse);
      const after = await storedPackage(pkg.id);
      expect(after.presetId).toBe(newest.id);
      expect(after.preset?.version).toBe(2);
    }
  });
});
