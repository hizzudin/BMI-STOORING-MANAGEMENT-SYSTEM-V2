import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  SPK_PRESET_ACTIONS,
  type ComposerStep,
  type DocumentType,
  type DocumentTypeListResponse,
  type Spk,
  type SpkPreset,
  type SpkPresetAction,
  type SpkPresetListResponse,
} from '@bmi/shared';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MODULES } from '../../../src/app.modules.js';
import { findContractBreaks } from '../harness/allowed-actions-contract.js';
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
 * TASK-208 (specs/design.md 5.32, REQ-REG-003, REQ-REG-005, REQ-ENG-004, AC-ENG-003, AC-REG-005,
 * DEC-162, DEC-163): SPK presets through the API. An SPK copies a preset's steps and keeps the
 * version it started from; a document type follows the newest version.
 */

const SEED_FORMATS = /INSERT INTO app_settings[\s\S]*?;/.exec(
  readFileSync(join(import.meta.dirname, '../../../migrations/0009_spks.sql'), 'utf8'),
)?.[0];

/** Deactivated by the REQ-REG-005 test of a module no longer offered. */
const later = testModule('Pr_Later');
const MODULE_SET = [...MODULES, later];

const clock = FakeClock.atWib('2026-12-06 10:00');
let engine: EngineApp;
let vehicleId = 0;
let keys = 0;
let names = 0;
const nextKey = () => `presets-${process.pid}-${(keys += 1)}`;
const unique = (name: string) => `${name}-${process.pid}-${(names += 1)}`;

const step = (module = 'Dummy', change: Partial<ComposerStep> = {}): ComposerStep => ({
  module,
  executorRoles: ['Mechanic'],
  verifierRole: 'Planner',
  isOptional: false,
  options: {},
  details: {},
  ...change,
});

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
const presetOf = async (response: Response) =>
  ((await response.json()) as { preset: SpkPreset }).preset;
const spkOf = async (response: Response) => ((await response.json()) as { spk: Spk }).spk;
const listOf = async (who: string) =>
  (await (await call(who, 'GET', '/spk-presets', undefined, null)).json()) as SpkPresetListResponse;

const presetBody = (name: string, steps: ComposerStep[] = [step()]) => ({
  name,
  category: 'PM',
  requiresDowntime: true,
  steps,
});

async function save(name: string, steps?: ComposerStep[], who = 'planner'): Promise<SpkPreset> {
  const response = await call(who, 'POST', '/spk-presets', presetBody(name, steps));
  expect(response.status, await response.clone().text()).toBe(201);
  return presetOf(response);
}

const rename = (preset: SpkPreset, name: string, currentName = preset.name, key?: string) =>
  call('planner', 'PATCH', `/spk-presets/${preset.id}`, { name, currentName }, key);
const deactivate = (id: number, key?: string) =>
  call('planner', 'POST', `/spk-presets/${id}/deactivate`, {}, key);

const spkFields = (steps: ComposerStep[], change: Record<string, unknown> = {}) => ({
  vehicleId,
  title: 'PM 20.000 km',
  category: 'PM',
  priority: 'Normal',
  requiresDowntime: true,
  description: 'Service per preset.',
  steps,
  ...change,
});

const createSpk = (steps: ComposerStep[], presetId: number | null) =>
  call('planner', 'POST', '/spks', spkFields(steps, { presetId }));
const updateSpk = (spk: Spk, steps: ComposerStep[], change: Record<string, unknown> = {}) =>
  call('planner', 'PATCH', `/spks/${spk.id}`, {
    ...spkFields(steps, change),
    version: spk.version,
  });

const typeFields = (name: string, presetId: number | null) => ({
  name,
  usualValidityMonths: null,
  warningDays: 30,
  receiptRequired: true,
  classIds: [],
  presetId,
});
const createType = (presetId: number | null) => {
  const code = unique('DT').replaceAll('-', '_');
  return call('admin', 'POST', '/document-types', { code, ...typeFields(code, presetId) }, null);
};
const updateType = (type: DocumentType, presetId: number | null) =>
  call('admin', 'PATCH', `/document-types/${type.id}`, typeFields(type.name, presetId), null);
const typeOf = async (response: Response) =>
  ((await response.json()) as { documentType: DocumentType }).documentType;

const storedPresetOfType = async (id: number) => {
  const { rows } = await testPool().query<{ preset_id: string | null }>(
    'SELECT preset_id FROM document_types WHERE id = $1',
    [id],
  );
  return rows[0]?.preset_id == null ? null : Number(rows[0].preset_id);
};

const pause = (ms = 600) => new Promise((resolve) => setTimeout(resolve, ms));

/** A second connection that holds locks inside its own transaction until `end`. */
async function holder(): Promise<{ client: pg.PoolClient; end: () => Promise<void> }> {
  const client = await testPool().connect();
  await client.query('BEGIN');
  return {
    client,
    end: async () => {
      await client.query('COMMIT');
      client.release();
    },
  };
}

/** What Save as preset does under its lock: a new version row of `name`, with one step. */
async function insertVersionUnderLock(client: pg.PoolClient, name: string): Promise<number> {
  await client.query(
    `SELECT pg_advisory_xact_lock(hashtextextended('spk_preset:' || lower($1), 0))`,
    [name],
  );
  await client.query(
    `SELECT id FROM spk_presets WHERE lower(name) = lower($1) AND deleted_at IS NULL ORDER BY id FOR UPDATE`,
    [name],
  );
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO spk_presets (name, category, requires_downtime, version, created_by)
     SELECT name, category, requires_downtime, version + 1, created_by
     FROM spk_presets WHERE lower(name) = lower($1) ORDER BY version DESC LIMIT 1 RETURNING id`,
    [name],
  );
  const id = Number(rows[0]?.id);
  await client.query(
    `INSERT INTO spk_preset_steps (preset_id, sequence_no, module, executor_roles, verifier_role)
     VALUES ($1, 1, 'Dummy', '{Mechanic}', 'Planner')`,
    [id],
  );
  return id;
}

beforeAll(async () => {
  if (!SEED_FORMATS) throw new Error('migration 0009 has no INSERT of numbering_formats');
  engine = await startEngineApp(MODULE_SET, clock);
  await testPool().query(SEED_FORMATS);
  for (const module of MODULE_SET) await insertModuleRow(module.contract.row);
  // DEC-93: a role with spk.create and without registry.manage, which no default role is.
  await testPool().query(
    `INSERT INTO role_permissions (role, permission_code, allowed) VALUES ('Mechanic', 'spk.create', true)
     ON CONFLICT (role, permission_code) DO UPDATE SET allowed = EXCLUDED.allowed`,
  );
  await engine.account('planner', 'Planner');
  await engine.account('admin', 'System_Admin');
  await engine.account('mechanic', 'Mechanic');
  await engine.account('supervisor', 'Supervisor');
  vehicleId = await insertVehicle();
});

afterAll(async () => {
  await testPool().query(
    `DELETE FROM role_permissions WHERE role = 'Mechanic' AND permission_code = 'spk.create'`,
  );
  await engine.app.close();
});

describe('TASK-208 SPK presets (REQ-REG-003, DEC-162, DEC-163)', () => {
  it('AC-ENG-003 an SPK started on version 3 keeps its steps and preset_id after version 4 is saved', async () => {
    const name = unique('PM-1');
    await save(name, [step()]);
    await save(name, [step(), step()]);
    const v3 = await save(name, [step(), step(), step()]);
    expect(v3.version).toBe(3);
    const response = await createSpk(
      v3.steps.map(({ sequenceNo: _n, ...s }) => s),
      v3.id,
    );
    expect(response.status, await response.clone().text()).toBe(201);
    const spk = await spkOf(response);
    expect(spk.presetId).toBe(v3.id);
    const v4 = await save(name, [step()]);
    expect(v4.version).toBe(4);
    const read = await spkOf(await call('planner', 'GET', `/spks/${spk.id}`, undefined, null));
    expect(read.presetId).toBe(v3.id);
    expect(read.steps).toHaveLength(3);
  });

  it('AC-REG-005 changing the steps of an SPK started from a preset never changes the preset', async () => {
    const name = unique('PM-2');
    const v1 = await save(name, [step(), step()]);
    const spk = await spkOf(await createSpk([step(), step()], v1.id));
    const changed = await updateSpk(spk, [step()], { presetId: v1.id });
    expect(changed.status, await changed.clone().text()).toBe(200);
    expect((await listOf('planner')).presets.find((p) => p.id === v1.id)?.steps).toHaveLength(2);
    await save(name, [step(), step(), step()]);
    const read = await spkOf(await call('planner', 'GET', `/spks/${spk.id}`, undefined, null));
    expect(read.steps).toHaveLength(1);
  });

  it('AC-REG-002 a preset may use the same module in two steps', async () => {
    const preset = await save(unique('Twice'), [step(), step()]);
    expect(preset.steps.map((s) => [s.sequenceNo, s.module])).toEqual([
      [1, 'Dummy'],
      [2, 'Dummy'],
    ]);
  });

  it('REQ-REG-003 a name matched regardless of case makes the next version with the stored name', async () => {
    const name = unique('Body');
    await save(name);
    const v2 = await save(name.toUpperCase());
    expect(v2).toMatchObject({ name, version: 2, status: 'Active' });
  });

  it('REQ-REG-003 Save as preset refuses no step and no category', async () => {
    const none = await call('planner', 'POST', '/spk-presets', presetBody(unique('E'), []));
    expect(none.status).toBe(400);
    const { category: _category, ...noCategory } = presetBody(unique('E'));
    expect((await call('planner', 'POST', '/spk-presets', noCategory)).status).toBe(400);
  });

  it('REQ-REG-005 DEC-149 a preset step of an inactive module is refused with 409', async () => {
    await testPool().query(
      `UPDATE assignment_modules SET is_active = false WHERE code = 'Pr_Later'`,
    );
    try {
      const response = await call(
        'planner',
        'POST',
        '/spk-presets',
        presetBody(unique('Off'), [step('Pr_Later')]),
      );
      expect(response.status).toBe(409);
      expect(await messageOf(response)).toBe('This module is not available for new steps.');
    } finally {
      await testPool().query(
        `UPDATE assignment_modules SET is_active = true WHERE code = 'Pr_Later'`,
      );
    }
  });

  it('REQ-REG-005 DEC-163 a deactivated preset is refused as a new presetId; unchanged is kept; absent keeps; null clears', async () => {
    const name = unique('Gone');
    const v1 = await save(name);
    const kept = await spkOf(await createSpk([step()], v1.id));
    expect((await deactivate(v1.id)).status).toBe(200);

    const refused = await createSpk([step()], v1.id);
    expect(refused.status).toBe(409);
    expect(await messageOf(refused)).toBe('This preset is no longer offered.');

    const unknown = await createSpk([step()], 999_999_999);
    expect(unknown.status).toBe(400);
    expect(await messageOf(unknown)).toBe('Choose the preset from the list.');

    const unchanged = await updateSpk(kept, [step()], { presetId: v1.id });
    expect(unchanged.status, await unchanged.clone().text()).toBe(200);
    const absent = await call('planner', 'PATCH', `/spks/${kept.id}`, {
      ...spkFields([step()]),
      version: (await spkOf(unchanged)).version,
    });
    const afterAbsent = await spkOf(absent);
    expect(afterAbsent.presetId).toBe(v1.id);
    const cleared = await spkOf(await updateSpk(afterAbsent, [step()], { presetId: null }));
    expect(cleared.presetId).toBeNull();
  });

  it('DEC-163 Submit with no presetId keeps the stored preset', async () => {
    const v1 = await save(unique('Submit'));
    const draft = await spkOf(await createSpk([step()], v1.id));
    const submitted = await call('planner', 'POST', `/spks/${draft.id}/submit`, {
      ...spkFields([step()]),
      version: draft.version,
    });
    expect(submitted.status, await submitted.clone().text()).toBe(200);
    expect((await spkOf(submitted)).presetId).toBe(v1.id);
  });

  it('DEC-163 an older version of a family that is active again is accepted', async () => {
    const name = unique('Again');
    const v1 = await save(name);
    await deactivate(v1.id);
    await save(name);
    const response = await createSpk([step()], v1.id);
    expect(response.status, await response.clone().text()).toBe(201);
    expect((await spkOf(response)).presetId).toBe(v1.id);
  });

  it('DEC-162 (7) a document type stores the newest version, follows each new version, and keeps a stale untouched id', async () => {
    const name = unique('Doc');
    const v1 = await save(name);
    const v2 = await save(name);
    const created = await createType(v1.id);
    expect(created.status, await created.clone().text()).toBe(201);
    const type = await typeOf(created);
    expect(type.presetId).toBe(v2.id);
    const v3 = await save(name);
    expect(await storedPresetOfType(type.id)).toBe(v3.id);

    const types = (await (
      await call('admin', 'GET', '/document-types', undefined, null)
    ).json()) as DocumentTypeListResponse;
    expect(types.presets.find((p) => p.id === v3.id)).toMatchObject({ version: 3, active: true });
    expect((await listOf('planner')).presets.find((p) => p.id === v3.id)?.usedBy).toEqual([
      { kind: 'Document type', id: type.id, name: type.name },
    ]);

    await deactivate(v3.id);
    const stale = await updateType(type, v1.id);
    expect(stale.status, await stale.clone().text()).toBe(200);
    expect(await storedPresetOfType(type.id)).toBe(v3.id);

    const other = await save(unique('Other'));
    await deactivate(other.id);
    const refused = await updateType(type, other.id);
    expect(refused.status).toBe(409);
    expect((await updateType(type, 999_999_999)).status).toBe(400);
    expect((await typeOf(await updateType(type, null))).presetId).toBeNull();
  });

  it('DEC-162 (3) rename and deactivate change every version; a taken name is 409; Idempotency-Key replays', async () => {
    const name = unique('Ren');
    await save(name);
    const v2 = await save(name);
    const taken = await save(unique('Taken'));
    const clash = await rename(v2, taken.name.toLowerCase());
    expect(clash.status).toBe(409);
    expect(await messageOf(clash)).toBe('Another preset already has this name.');

    const key = nextKey();
    expect((await rename(v2, `${name}-new`, name, key)).status).toBe(200);
    expect((await rename(v2, `${name}-new`, name, key)).status).toBe(200);
    const rows = await testPool().query<{ name: string }>(
      'SELECT name FROM spk_presets WHERE lower(name) = lower($1)',
      [`${name}-new`],
    );
    expect(rows.rows).toHaveLength(2);

    expect((await deactivate(v2.id)).status).toBe(200);
    const again = await deactivate(v2.id);
    expect(again.status).toBe(403);
    expect(await messageOf(again)).toBe('This preset is already inactive.');
    const active = await testPool().query<{ n: string }>(
      'SELECT count(*) AS n FROM spk_presets WHERE lower(name) = lower($1) AND is_active',
      [`${name}-new`],
    );
    expect(Number(active.rows[0]?.n)).toBe(0);
  });

  it('DEC-163 a case-only rename leaves every version with exactly the same name', async () => {
    const name = unique('case');
    await save(name);
    const v2 = await save(name);
    expect((await rename(v2, name.toUpperCase())).status).toBe(200);
    const rows = await testPool().query<{ name: string }>(
      'SELECT DISTINCT name FROM spk_presets WHERE lower(name) = lower($1)',
      [name],
    );
    expect(rows.rows).toEqual([{ name: name.toUpperCase() }]);
  });

  it('NFR-03 DEC-163 an older version id and a stale current name are refused', async () => {
    const name = unique('Stale');
    const v1 = await save(name);
    const v2 = await save(name);
    expect((await rename(v1, 'X', name)).status).toBe(404);
    expect((await rename(v2, 'X', `${name}-old`)).status).toBe(409);
  });

  it('DEC-93 GET /spk-presets is readable with spk.create only; the page offers it nothing', async () => {
    const response = await call('mechanic', 'GET', '/spk-presets', undefined, null);
    expect(response.status).toBe(200);
    const list = (await response.json()) as SpkPresetListResponse;
    expect(list.allowedActions).toEqual([]);
    expect(list.presets.every((p) => p.allowedActions.length === 0)).toBe(true);
    expect((await call('supervisor', 'GET', '/spk-presets', undefined, null)).status).toBe(403);
    const save403 = await call('mechanic', 'POST', '/spk-presets', presetBody(unique('M')));
    expect(save403.status).toBe(403);
  });

  it('REQ-IAM-014 DEC-93 every listed action is accepted and every other is refused', async () => {
    const send = (who: string) => async (action: SpkPresetAction) => {
      const preset = await save(unique('Contract'));
      const response =
        action === 'rename'
          ? await call(who, 'PATCH', `/spk-presets/${preset.id}`, {
              name: preset.name,
              currentName: preset.name,
            })
          : await call(who, 'POST', `/spk-presets/${preset.id}/deactivate`, {});
      return response.status;
    };
    const listed = (who: string) => async () => {
      const preset = await save(unique('Contract'));
      return (await listOf(who)).presets.find((p) => p.id === preset.id)?.allowedActions ?? [];
    };
    const breaks = await findContractBreaks(SPK_PRESET_ACTIONS, [
      { label: 'Planner on an active preset', listed: listed('planner'), send: send('planner') },
      {
        label: 'Mechanic (spk.create only) on an active preset',
        listed: listed('mechanic'),
        send: send('mechanic'),
      },
    ]);
    expect(breaks).toEqual([]);
  });

  it('DEC-131 the audit records sit in Settings and name the preset by its name and version', async () => {
    const name = unique('Audit');
    const v1 = await save(name);
    const { rows } = await testPool().query<{ id: string; action: string }>(
      `SELECT id, action FROM audit_logs WHERE entity = 'spk_preset' AND entity_id = $1`,
      [v1.id],
    );
    expect(rows.map((r) => r.action)).toEqual(['create']);
    // The record itself, not the list: the list's date window follows the clock.
    const response = await call('admin', 'GET', `/audit-logs/${rows[0]?.id}`, undefined, null);
    const text = await response.text();
    expect(response.status, text).toBe(200);
    const { item } = JSON.parse(text) as { item: { area: string; record: string } };
    expect(item.area).toBe('Settings');
    expect(item.record).toBe(`${name} v1`);
  });
});

describe('TASK-208 races on real transactions (DEC-163)', () => {
  it('DEC-163 two parallel saves of one name make versions n+1 and n+2, no duplicate', async () => {
    const name = unique('Par');
    await save(name);
    const [a, b] = await Promise.all([save(name), save(name)]);
    expect([a.version, b.version].sort()).toEqual([2, 3]);
  });

  it('DEC-163 B1 Deactivate waiting behind a Save of the same preset gets 409', async () => {
    const name = unique('WaitD');
    const v1 = await save(name);
    const held = await holder();
    await insertVersionUnderLock(held.client, name);
    const pending = deactivate(v1.id);
    await pause();
    await held.end();
    expect((await pending).status).toBe(409);
    const active = await testPool().query<{ n: string }>(
      'SELECT count(*) AS n FROM spk_presets WHERE lower(name) = lower($1) AND is_active',
      [name],
    );
    expect(Number(active.rows[0]?.n)).toBe(2);
  });

  it('DEC-163 B1 Rename waiting behind a Save gets 409', async () => {
    const name = unique('WaitR');
    const v1 = await save(name);
    const held = await holder();
    await insertVersionUnderLock(held.client, name);
    const pending = rename(v1, `${name}-x`);
    await pause();
    await held.end();
    expect((await pending).status).toBe(409);
  });

  it('DEC-163 B1 Rename waiting behind a Rename of the same preset gets 409', async () => {
    const name = unique('WaitRR');
    const v1 = await save(name);
    const held = await holder();
    await held.client.query(
      `SELECT pg_advisory_xact_lock(hashtextextended('spk_preset:' || lower($1), 0))`,
      [name],
    );
    await held.client.query(`UPDATE spk_presets SET name = $2 WHERE lower(name) = lower($1)`, [
      name,
      `${name}-b`,
    ]);
    const pending = rename(v1, `${name}-c`);
    await pause();
    await held.end();
    expect((await pending).status).toBe(409);
  });

  it('DEC-163 B2 a document type holding the preset first, then a preset save: no deadlock, the type ends on the newest', async () => {
    const name = unique('OrderA');
    const v1 = await save(name);
    const type = await typeOf(await createType(null));
    const held = await holder();
    await held.client.query('SELECT id FROM spk_presets WHERE id = $1 FOR SHARE', [v1.id]);
    const pending = call('planner', 'POST', '/spk-presets', presetBody(name));
    await pause();
    await held.client.query('UPDATE document_types SET preset_id = $2 WHERE id = $1', [
      type.id,
      v1.id,
    ]);
    await held.end();
    const response = await pending;
    expect(response.status, await response.clone().text()).toBe(201);
    expect(await storedPresetOfType(type.id)).toBe((await presetOf(response)).id);
  });

  it('DEC-163 B2 a preset save first, then a save of a document type already naming it: no deadlock, the type ends on the newest', async () => {
    const name = unique('OrderB');
    const v1 = await save(name);
    // The type already names v1, so the holder's moveReferences UPDATE needs the type row: with the
    // preset hold after the type row lock this would deadlock (review I1).
    const type = await typeOf(await createType(v1.id));
    const held = await holder();
    const v2 = await insertVersionUnderLock(held.client, name);
    const pending = updateType(type, v1.id);
    await pause();
    await held.client.query('UPDATE document_types SET preset_id = $2 WHERE preset_id = $1', [
      v1.id,
      v2,
    ]);
    await held.end();
    const response = await pending;
    expect(response.status, await response.clone().text()).toBe(200);
    expect(await storedPresetOfType(type.id)).toBe(v2);
  });
});
