import type { ComposerStep, PermissionCode, SessionUser } from '@bmi/shared';
import { describe, expect, it } from 'vitest';
import type { AuditEntry } from '../../ports/accounts.js';
import { ConcurrentUpdateError } from '../../ports/errors.js';
import type { StoredResponse } from '../../ports/idempotency.js';
import type { ModuleUseGateway, StoredModuleRow } from '../../ports/registry.js';
import {
  PresetNameTakenError,
  PresetNotFoundError,
  type PresetRow,
  type SpkPresetGateway,
  type SpkPresetGateways,
  type StoredPreset,
} from '../../ports/spk-presets.js';
import type { UnitOfWork } from '../../ports/unit-of-work.js';
import { ActionRefusedError, type Actor } from '../iam/actions.js';
import { SpkPresetService } from './spk-preset-service.js';

const moduleRow: StoredModuleRow = {
  id: 1,
  code: 'Dummy',
  name: 'Dummy step',
  uiComponent: 'DummyStep',
  configSchema: null,
  creationSchema: {
    required: false,
    lists: [],
    fields: [{ key: 'note', label: 'Note', type: 'text', required: false }],
  },
  executorRoles: ['Mechanic'],
  scopeRules: {},
  completionSection: { rows: [] },
  costKind: 'None',
  tracksWorkTime: true,
  isActive: true,
  sortOrder: 1,
  icon: null,
  version: 1,
};

const step = (note: string): ComposerStep => ({
  module: 'Dummy',
  executorRoles: ['Mechanic'],
  verifierRole: 'Planner',
  isOptional: false,
  options: {},
  details: { note },
});

/** An in-memory spk_presets with steps, the document types that name a version, and the locks taken. */
class FakePresets {
  rows: (PresetRow & { steps: ComposerStep[] })[] = [];
  types: { id: number; name: string; presetId: number | null }[] = [];
  locks: string[] = [];
  audits: AuditEntry[] = [];
  writes: string[] = [];
  stored = new Map<string, StoredResponse>();
  private nextId = 100;

  private family = (name: string) =>
    this.rows
      .filter((row) => row.name.toLowerCase() === name.toLowerCase())
      .sort((a, b) => a.version - b.version);
  private plain = ({
    steps: _steps,
    ...row
  }: PresetRow & { steps: ComposerStep[] }): PresetRow => ({ ...row });
  private newestOfFamily = (name: string) => this.family(name).at(-1);

  presets: SpkPresetGateway = {
    holdForReference: (id) => {
      const row = this.rows.find((r) => r.id === id);
      const newest = row && this.newestOfFamily(row.name);
      return Promise.resolve(
        row && newest ? { row: this.plain(row), newest: this.plain(newest) } : null,
      );
    },
    newestOf: (id) => {
      const row = this.rows.find((r) => r.id === id);
      const newest = row && this.newestOfFamily(row.name);
      return Promise.resolve(newest ? this.plain(newest) : null);
    },
    choices: () => Promise.resolve([]),
    list: () => {
      const names = [...new Set(this.rows.map((r) => r.name.toLowerCase()))];
      return Promise.resolve(
        names.map((name): StoredPreset => {
          const newest = this.newestOfFamily(name);
          if (!newest) throw new Error('empty family');
          const ids = this.family(name).map((r) => r.id);
          return {
            ...this.plain(newest),
            steps: newest.steps.map((s, i) => ({ ...s, sequenceNo: i + 1 })),
            usedBy: this.types
              .filter((t) => t.presetId !== null && ids.includes(t.presetId))
              .map((t) => ({ kind: 'Document type', id: t.id, name: t.name })),
          };
        }),
      );
    },
    lockFamily: (name) => {
      this.locks.push(name.toLowerCase());
      return Promise.resolve(this.family(name).map((r) => this.plain(r)));
    },
    findNewest: (id) => {
      const row = this.rows.find((r) => r.id === id);
      const newest = row && this.newestOfFamily(row.name);
      return Promise.resolve(newest?.id === id ? this.plain(newest) : null);
    },
    insertVersion: (row, steps) => {
      this.nextId += 1;
      this.rows.push({ ...row, id: this.nextId, isActive: true, steps: [...steps] });
      this.writes.push(`insert v${row.version}`);
      return Promise.resolve(this.nextId);
    },
    rename: (ids, name) => {
      for (const row of this.rows) if (ids.includes(row.id)) row.name = name;
      this.writes.push(`rename ${ids.join(',')}`);
      return Promise.resolve();
    },
    deactivate: (ids) => {
      for (const row of this.rows) if (ids.includes(row.id)) row.isActive = false;
      this.writes.push(`deactivate ${ids.join(',')}`);
      return Promise.resolve();
    },
    moveReferences: (fromIds, toId) => {
      const moved = this.types.filter((t) => t.presetId !== null && fromIds.includes(t.presetId));
      for (const t of moved) t.presetId = toId;
      return Promise.resolve(moved.map((t) => t.id));
    },
    // TASK-209: the PM package side of the reference move, covered by the PM package suite.
    movePackageReferences: () => Promise.resolve([]),
  };

  modules: ModuleUseGateway = {
    holdForUse: (codes) => Promise.resolve(codes.includes('Dummy') ? [{ ...moduleRow }] : []),
    rows: () => Promise.resolve([{ ...moduleRow }]),
  };

  gateways: SpkPresetGateways = {
    presets: this.presets,
    modules: this.modules,
    audit: { write: (entry) => Promise.resolve(this.audits.push(entry)) },
    idempotency: {
      claim: (request) => {
        const response = this.stored.get(request.key);
        return Promise.resolve(response ? { kind: 'replay', response } : { kind: 'new' });
      },
      store: (request, response) => {
        this.stored.set(request.key, response);
        return Promise.resolve();
      },
    },
  };
  unitOfWork: UnitOfWork<SpkPresetGateways> = { run: (work) => work(this.gateways) };
}

const catalog = { isImplemented: (code: string) => code === 'Dummy' };
const actor = (codes: PermissionCode[] = ['registry.manage', 'spk.create']): Actor => ({
  user: { id: 3, role: 'Planner' } as SessionUser,
  capabilities: new Set(codes),
  systemMode: 'Live',
});
let keys = 0;
const key = () => ({ key: `k${(keys += 1)}`, requestHash: 'h' });
const request = (name: string, notes = ['a']) => ({
  name,
  category: 'PM' as const,
  requiresDowntime: true,
  steps: notes.map(step),
});

function setup() {
  const fake = new FakePresets();
  return { fake, presets: new SpkPresetService(fake.unitOfWork, catalog) };
}

type Body = { preset: { id: number; name: string; version: number; status: string } };
const bodyOf = (response: { body: unknown }) => response.body as Body;

describe('TASK-208 SPK preset service (REQ-REG-003, DEC-162, DEC-163)', () => {
  it('REQ-REG-003 the first save is version 1 with the typed name; audit create', async () => {
    const { fake, presets } = setup();
    const saved = await presets.save(actor(), request('PM-1'), key());
    expect(saved.status).toBe(201);
    expect(bodyOf(saved).preset).toMatchObject({ name: 'PM-1', version: 1, status: 'Active' });
    expect(fake.audits).toMatchObject([{ entity: 'spk_preset', action: 'create' }]);
  });

  it('DEC-162 (6) a name matched regardless of case makes the next version with the stored name, active again, and moves the references', async () => {
    const { fake, presets } = setup();
    const v1 = bodyOf(await presets.save(actor(), request('PM-1'), key())).preset.id;
    for (const row of fake.rows) row.isActive = false;
    fake.types.push({ id: 9, name: 'KIR', presetId: v1 });
    const v2 = bodyOf(await presets.save(actor(), request('pm-1', ['a', 'b']), key())).preset;
    expect(v2).toMatchObject({ name: 'PM-1', version: 2, status: 'Active' });
    expect(fake.types[0]?.presetId).toBe(v2.id);
    expect(fake.audits[1]).toMatchObject({
      action: 'new_version',
      before: { id: v1, version: 1 },
      after: { movedDocumentTypes: [9] },
    });
  });

  it('REQ-REG-005 a step of a module not in the registry is refused before anything is written', async () => {
    const { fake, presets } = setup();
    const bad = { ...request('X'), steps: [{ ...step('a'), module: 'Gone' }] };
    await expect(presets.save(actor(), bad, key())).rejects.toThrow(
      'Choose the module from the palette.',
    );
    expect(fake.writes).toEqual([]);
  });

  it('DEC-93 save needs registry.manage; the page offers compose only with spk.create too', async () => {
    const { presets } = setup();
    await expect(presets.save(actor(['spk.create']), request('A'), key())).rejects.toBeInstanceOf(
      ActionRefusedError,
    );
    expect((await presets.list(actor())).allowedActions).toEqual(['create', 'compose']);
    expect((await presets.list(actor(['registry.manage']))).allowedActions).toEqual(['create']);
    expect((await presets.list(actor(['spk.create']))).allowedActions).toEqual([]);
    await expect(presets.list(actor(['spk.view']))).rejects.toBeInstanceOf(ActionRefusedError);
  });

  it('DEC-162 (3) rename changes every version; a taken name is refused regardless of case', async () => {
    const { fake, presets } = setup();
    await presets.save(actor(), request('PM-1'), key());
    const v2 = bodyOf(await presets.save(actor(), request('PM-1'), key())).preset.id;
    await presets.save(actor(), request('Body'), key());
    await expect(
      presets.rename(actor(), v2, { name: 'BODY', currentName: 'PM-1' }, key()),
    ).rejects.toBeInstanceOf(PresetNameTakenError);
    const renamed = await presets.rename(actor(), v2, { name: 'PM-A', currentName: 'PM-1' }, key());
    expect(bodyOf(renamed).preset.name).toBe('PM-A');
    expect(fake.rows.filter((r) => r.name === 'PM-A')).toHaveLength(2);
    expect(fake.audits.at(-1)).toMatchObject({
      action: 'rename',
      before: { name: 'PM-1' },
      after: { name: 'PM-A' },
    });
  });

  it('DEC-163 a case-only rename takes one lock and leaves every version with the same name', async () => {
    const { fake, presets } = setup();
    await presets.save(actor(), request('pm-1'), key());
    const v2 = bodyOf(await presets.save(actor(), request('pm-1'), key())).preset.id;
    fake.locks = [];
    await presets.rename(actor(), v2, { name: 'PM-1', currentName: 'pm-1' }, key());
    expect(fake.locks).toEqual(['pm-1']);
    expect(new Set(fake.rows.map((r) => r.name))).toEqual(new Set(['PM-1']));
  });

  it('DEC-163 rename locks the two names in code-unit order', async () => {
    const { fake, presets } = setup();
    const id = bodyOf(await presets.save(actor(), request('Zeta'), key())).preset.id;
    fake.locks = [];
    await presets.rename(actor(), id, { name: 'Alpha', currentName: 'Zeta' }, key());
    expect(fake.locks).toEqual(['alpha', 'zeta']);
  });

  it('DEC-163 an unchanged name writes nothing and no audit record', async () => {
    const { fake, presets } = setup();
    const id = bodyOf(await presets.save(actor(), request('PM-1'), key())).preset.id;
    fake.writes = [];
    await presets.rename(actor(), id, { name: 'PM-1', currentName: 'PM-1' }, key());
    expect(fake.writes).toEqual([]);
    expect(fake.audits).toHaveLength(1);
  });

  it('NFR-03 DEC-163 a stale id or a stale current name is refused with 409 after the lock', async () => {
    const { presets } = setup();
    const v1 = bodyOf(await presets.save(actor(), request('PM-1'), key())).preset.id;
    const v2 = bodyOf(await presets.save(actor(), request('PM-1'), key())).preset.id;
    await expect(
      presets.rename(actor(), v1, { name: 'X', currentName: 'PM-1' }, key()),
    ).rejects.toBeInstanceOf(PresetNotFoundError);
    await expect(
      presets.rename(actor(), v2, { name: 'X', currentName: 'PM-0' }, key()),
    ).rejects.toBeInstanceOf(ConcurrentUpdateError);
    await expect(presets.deactivate(actor(), v1, key())).rejects.toBeInstanceOf(
      PresetNotFoundError,
    );
  });

  it('DEC-162 (3) deactivate changes every version; a second one is refused with its sentence', async () => {
    const { fake, presets } = setup();
    const v1 = bodyOf(await presets.save(actor(), request('PM-1'), key())).preset.id;
    const v2 = bodyOf(await presets.save(actor(), request('PM-1'), key())).preset.id;
    const done = await presets.deactivate(actor(), v2, key());
    expect(bodyOf(done).preset.status).toBe('Inactive');
    expect(fake.rows.every((r) => !r.isActive)).toBe(true);
    expect(fake.audits.at(-1)).toMatchObject({ action: 'deactivate', after: { ids: [v1, v2] } });
    await expect(presets.deactivate(actor(), v2, key())).rejects.toThrow(
      'This preset is already inactive.',
    );
  });

  it('NFR-01 a retried save replays its answer and writes once', async () => {
    const { fake, presets } = setup();
    const same = key();
    const first = await presets.save(actor(), request('PM-1'), same);
    const again = await presets.save(actor(), request('PM-1'), same);
    expect(again).toEqual({ ...first, replayed: true });
    expect(fake.rows).toHaveLength(1);
  });

  it('REQ-REG-003 list shows each preset at its newest version with its record actions', async () => {
    const { presets } = setup();
    await presets.save(actor(), request('PM-1'), key());
    await presets.save(actor(), request('PM-1', ['a', 'b']), key());
    const listed = await presets.list(actor());
    expect(listed.presets).toHaveLength(1);
    expect(listed.presets[0]).toMatchObject({
      version: 2,
      allowedActions: ['rename', 'deactivate'],
    });
    expect(listed.presets[0]?.steps.map((s) => s.sequenceNo)).toEqual([1, 2]);
  });
});
