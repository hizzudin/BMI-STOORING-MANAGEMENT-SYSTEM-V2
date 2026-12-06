import type {
  PermissionCode,
  PmPackage,
  PmPackageRequest,
  PmPackageUpdateRequest,
} from '@bmi/shared';
import { describe, expect, it } from 'vitest';
import type { AuditEntry } from '../../ports/accounts.js';
import { ConcurrentUpdateError } from '../../ports/errors.js';
import type { StoredResponse } from '../../ports/idempotency.js';
import {
  PmPackageCodeTakenError,
  PmPackageNotFoundError,
  type PmPackageGateway,
  type PmPackageGateways,
  type PmPackageRow,
} from '../../ports/pm-packages.js';
import {
  PresetNotOfferedError,
  PresetUnknownError,
  type PresetRow,
  type PresetUseGateway,
} from '../../ports/spk-presets.js';
import type { UnitOfWork } from '../../ports/unit-of-work.js';
import { ActionRefusedError, type Actor } from '../iam/actions.js';
import { PmPackageService } from './pm-package-service.js';

const preset = (id: number, name: string, version: number, isActive = true): PresetRow => ({
  id,
  name,
  category: 'PM',
  requiresDowntime: true,
  version,
  isActive,
  createdBy: 3,
});

const classes = [
  {
    id: 1,
    code: 'Tractor_Head',
    name: 'Tractor head',
    unitKind: 'Powered' as const,
    isActive: true,
  },
  { id: 2, code: 'Trailer_Tail', name: 'Trailer tail', unitKind: 'Towed' as const, isActive: true },
  { id: 3, code: 'Old_Class', name: 'Old class', unitKind: 'Powered' as const, isActive: false },
];

/** An in-memory pm_packages with its tasks, the classes and the preset rows it holds. */
class Fake {
  rows: PmPackageRow[] = [];
  presets: PresetRow[] = [];
  audits: AuditEntry[] = [];
  stored = new Map<string, StoredResponse>();
  /** The lock order the service asks for: `hold:<presetId>` and `lock:<packageId>`. */
  order: string[] = [];
  private nextPackage = 100;
  private nextTask = 1;

  private copy = (row: PmPackageRow): PmPackageRow => ({
    ...row,
    tasks: row.tasks.map((task) => ({ ...task })),
  });
  private classOf = (id: number) => classes.find((one) => one.id === id);
  private family = (name: string) =>
    this.presets
      .filter((one) => one.name.toLowerCase() === name.toLowerCase())
      .sort((a, b) => a.version - b.version);
  private newestOf = (id: number): PresetRow | null => {
    const row = this.presets.find((one) => one.id === id);
    return row ? (this.family(row.name).at(-1) ?? null) : null;
  };

  pmPackages: PmPackageGateway = {
    list: () => Promise.resolve(this.rows.map((row) => this.copy(row))),
    findById: (id, options) => {
      if (options?.forUpdate) this.order.push(`lock:${id}`);
      const row = this.rows.find((one) => one.id === id);
      return Promise.resolve(row ? this.copy(row) : null);
    },
    codeTaken: (classId, code, exceptId) =>
      Promise.resolve(
        this.rows.some(
          (row) =>
            row.vehicleClassId === classId &&
            row.code.toLowerCase() === code.toLowerCase() &&
            row.id !== exceptId,
        ),
      ),
    insert: (classId, fields, tasks) => {
      const classRow = this.classOf(classId);
      if (!classRow) throw new Error('class missing');
      const id = (this.nextPackage += 1);
      this.rows.push({
        id,
        ...fields,
        vehicleClassId: classId,
        vehicleClassName: classRow.name,
        unitKind: classRow.unitKind,
        version: 1,
        tasks: tasks.map((description) => ({ id: (this.nextTask += 1), description })),
      });
      return Promise.resolve(id);
    },
    update: (id, fields, version, tasks) => {
      const row = this.rows.find((one) => one.id === id);
      if (!row) throw new Error('package missing');
      if (row.version !== version) throw new ConcurrentUpdateError();
      Object.assign(row, fields, {
        version: row.version + 1,
        tasks: tasks.map((description) => ({ id: (this.nextTask += 1), description })),
      });
      return Promise.resolve();
    },
    setActive: (id, isActive, version) => {
      const row = this.rows.find((one) => one.id === id);
      if (!row) throw new Error('package missing');
      if (row.version !== version) throw new ConcurrentUpdateError();
      row.isActive = isActive;
      row.version += 1;
      return Promise.resolve();
    },
  };

  presetUse: PresetUseGateway = {
    holdForReference: (id) => {
      this.order.push(`hold:${id}`);
      const row = this.presets.find((one) => one.id === id);
      const newest = this.newestOf(id);
      return Promise.resolve(row && newest ? { row: { ...row }, newest: { ...newest } } : null);
    },
    newestOf: (id) => {
      const newest = this.newestOf(id);
      return Promise.resolve(newest ? { ...newest } : null);
    },
    choices: (alsoIds) => {
      const families = new Set(
        alsoIds
          .map((id) => this.newestOf(id)?.name.toLowerCase())
          .filter((name): name is string => name !== undefined),
      );
      const newest = this.presets.filter((one) => this.newestOf(one.id)?.id === one.id);
      return Promise.resolve(
        newest
          .filter((one) => one.isActive || families.has(one.name.toLowerCase()))
          .map((one) => ({ ...one })),
      );
    },
  };

  gateways: PmPackageGateways = {
    pmPackages: this.pmPackages,
    vehicleClasses: {
      list: () => Promise.resolve(classes.map((one) => ({ ...one }))),
      findById: (id) => Promise.resolve(classes.find((one) => one.id === id) ?? null),
    },
    presets: this.presetUse,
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
  unitOfWork: UnitOfWork<PmPackageGateways> = { run: (work) => work(this.gateways) };
}

const actor = (codes: PermissionCode[] = ['registry.manage']): Actor => ({
  user: { id: 3, role: 'Planner' } as unknown as Actor['user'],
  capabilities: new Set(codes),
  systemMode: 'Live',
});
let keys = 0;
const key = () => ({ key: `k${(keys += 1)}`, requestHash: 'h' });
const createRequest = (change: Partial<PmPackageRequest> = {}): PmPackageRequest => ({
  code: 'PM-1',
  name: 'TH 10.000 km',
  vehicleClassId: 1,
  intervalKm: 10000,
  intervalDays: 180,
  presetId: null,
  tasks: ['Engine oil and filter', 'Diesel filter'],
  ...change,
});
const updateRequest = (change: Partial<PmPackageUpdateRequest> = {}): PmPackageUpdateRequest => ({
  code: 'PM-1',
  name: 'TH 10.000 km',
  intervalKm: 10000,
  intervalDays: 180,
  tasks: ['Engine oil and filter'],
  version: 1,
  ...change,
});

const presetAt = (fake: Fake) => {
  const row = fake.presets[0];
  if (!row) throw new Error('missing preset');
  return row;
};

const setup = () => {
  const fake = new Fake();
  return { fake, service: new PmPackageService(fake.unitOfWork) };
};
const bodyOf = (response: { body: unknown }) => response.body as { pmPackage: PmPackage };

describe('TASK-209 the PM package service (REQ-REG-007, DEC-164, DEC-165)', () => {
  it('REQ-REG-007 create stores the fields and tasks 1 to n with one audit record', async () => {
    const { fake, service } = setup();
    const saved = await service.create(actor(), createRequest(), key());
    expect(saved.status).toBe(201);
    const body = bodyOf(saved).pmPackage;
    expect(body).toMatchObject({
      code: 'PM-1',
      name: 'TH 10.000 km',
      vehicleClassId: 1,
      vehicleClassName: 'Tractor head',
      unitKind: 'Powered',
      intervalKm: 10000,
      intervalDays: 180,
      presetId: null,
      preset: null,
      status: 'Active',
      version: 1,
      allowedActions: ['edit', 'deactivate'],
    });
    expect(body.tasks.map((task) => task.description)).toEqual([
      'Engine oil and filter',
      'Diesel filter',
    ]);
    expect(fake.audits).toMatchObject([
      {
        entity: 'pm_package',
        action: 'create',
        after: { code: 'PM-1', tasks: ['Engine oil and filter', 'Diesel filter'] },
      },
    ]);
  });

  it('DEC-164 the class decides the intervals', async () => {
    const { service } = setup();
    await expect(
      service.create(actor(), createRequest({ vehicleClassId: 2 }), key()),
    ).rejects.toThrow('A Towed class uses days only.');
    await expect(
      service.create(actor(), createRequest({ intervalKm: null }), key()),
    ).rejects.toThrow('Enter the interval in km.');
    await expect(
      service.create(
        actor(),
        createRequest({ vehicleClassId: 2, intervalKm: null, intervalDays: 90 }),
        key(),
      ),
    ).resolves.toMatchObject({ status: 201 });
    await expect(
      service.create(actor(), createRequest({ vehicleClassId: 3 }), key()),
    ).rejects.toThrow('This vehicle class is not active.');
    await expect(
      service.create(actor(), createRequest({ vehicleClassId: 99 }), key()),
    ).rejects.toThrow('Choose the vehicle class from the list.');
  });

  it('DEC-164 a code another package of the class has is 409 regardless of case', async () => {
    const { service } = setup();
    await service.create(actor(), createRequest(), key());
    await expect(
      service.create(actor(), createRequest({ code: 'pm-1' }), key()),
    ).rejects.toBeInstanceOf(PmPackageCodeTakenError);
  });

  it('DEC-165 an active preset is stored at its newest version; an inactive one is 409', async () => {
    const { fake, service } = setup();
    fake.presets = [preset(8, 'TH-20K', 3), preset(9, 'TH-20K', 4)];
    const saved = await service.create(actor(), createRequest({ presetId: 8 }), key());
    expect(bodyOf(saved).pmPackage).toMatchObject({
      presetId: 9,
      preset: { id: 9, name: 'TH-20K', version: 4, active: true },
    });
    fake.presets = [preset(9, 'Old', 1, false)];
    await expect(
      service.create(actor(), createRequest({ presetId: 9 }), key()),
    ).rejects.toBeInstanceOf(PresetNotOfferedError);
    await expect(
      service.create(actor(), createRequest({ presetId: 99 }), key()),
    ).rejects.toBeInstanceOf(PresetUnknownError);
  });

  it('DEC-165 B1 update holds the preset before the row and replaces the tasks', async () => {
    const { fake, service } = setup();
    fake.presets = [preset(9, 'TH-20K', 4)];
    const id = bodyOf(await service.create(actor(), createRequest({ presetId: 9 }), key()))
      .pmPackage.id;
    fake.order = [];
    const saved = await service.update(
      actor(),
      id,
      updateRequest({ name: 'TH 20.000 km', presetId: 9, tasks: ['Air filter'] }),
      key(),
    );
    expect(fake.order).toEqual([`hold:9`, `lock:${id}`]);
    const body = bodyOf(saved).pmPackage;
    expect(body).toMatchObject({ name: 'TH 20.000 km', presetId: 9, version: 2 });
    expect(body.tasks.map((task) => task.description)).toEqual(['Air filter']);
    expect(fake.audits.at(-1)).toMatchObject({
      action: 'update',
      before: {
        name: 'TH 10.000 km',
        presetId: 9,
        tasks: ['Engine oil and filter', 'Diesel filter'],
      },
      after: { name: 'TH 20.000 km', presetId: 9, tasks: ['Air filter'] },
    });
  });

  it('DEC-165 S2 an absent presetId keeps the stored value and null clears it', async () => {
    const { fake, service } = setup();
    fake.presets = [preset(9, 'TH-20K', 4)];
    const id = bodyOf(await service.create(actor(), createRequest({ presetId: 9 }), key()))
      .pmPackage.id;
    fake.order = [];
    const kept = await service.update(actor(), id, updateRequest(), key());
    expect(bodyOf(kept).pmPackage.presetId).toBe(9);
    expect(fake.order.filter((step) => step.startsWith('hold:'))).toEqual([]);
    const cleared = await service.update(
      actor(),
      id,
      updateRequest({ presetId: null, version: 2 }),
      key(),
    );
    expect(bodyOf(cleared).pmPackage).toMatchObject({ presetId: null, preset: null });
  });

  it('DEC-165 B4 a named inactive preset stays on the package when the edit does not pick another', async () => {
    const { fake, service } = setup();
    fake.presets = [preset(9, 'Old', 1, false)];
    const id = bodyOf(await service.create(actor(), createRequest(), key())).pmPackage.id;
    presetAt(fake).isActive = true;
    await service.create(actor(), createRequest({ code: 'PM-X' }), key());
    const edited = await service.update(actor(), id, updateRequest({ presetId: 9 }), key());
    expect(bodyOf(edited).pmPackage).toMatchObject({
      presetId: 9,
      preset: { name: 'Old', active: true },
    });
    presetAt(fake).isActive = false;
    const again = await service.update(
      actor(),
      id,
      updateRequest({ version: 2, presetId: 9 }),
      key(),
    );
    expect(bodyOf(again).pmPackage).toMatchObject({ presetId: 9, preset: { active: false } });
  });

  it('NFR-03 a stale version is refused 409 and writes neither the fields nor the tasks', async () => {
    const { fake, service } = setup();
    const id = bodyOf(await service.create(actor(), createRequest(), key())).pmPackage.id;
    await expect(
      service.update(actor(), id, updateRequest({ version: 99, name: 'Changed' }), key()),
    ).rejects.toBeInstanceOf(ConcurrentUpdateError);
    expect(fake.rows[0]).toMatchObject({ name: 'TH 10.000 km', version: 1 });
    expect(fake.rows[0]?.tasks).toHaveLength(2);
  });

  it('DEC-164 DEC-165 N4 deactivate and activate change the state, audit it, and check the state before the version', async () => {
    const { fake, service } = setup();
    const id = bodyOf(await service.create(actor(), createRequest(), key())).pmPackage.id;
    const off = await service.deactivate(actor(), id, { version: 1 }, key());
    expect(bodyOf(off).pmPackage).toMatchObject({ status: 'Inactive', version: 2 });
    expect(fake.audits.at(-1)).toMatchObject({
      action: 'deactivate',
      before: { isActive: true },
      after: { isActive: false },
    });
    await expect(service.deactivate(actor(), id, { version: 2 }, key())).rejects.toThrow(
      'This package is already inactive.',
    );
    // N4: a stale page on an already inactive package gets the state 403, not a version 409.
    await expect(service.deactivate(actor(), id, { version: 1 }, key())).rejects.toBeInstanceOf(
      ActionRefusedError,
    );
    const on = await service.activate(actor(), id, { version: 2 }, key());
    expect(bodyOf(on).pmPackage).toMatchObject({ status: 'Active', version: 3 });
  });

  it('REQ-REG-007 list needs registry.manage and shows the classes, the presets and the record actions', async () => {
    const { fake, service } = setup();
    fake.presets = [preset(9, 'TH-20K', 4)];
    await service.create(actor(), createRequest({ presetId: 9 }), key());
    presetAt(fake).isActive = false;
    await service.create(
      actor(),
      createRequest({ code: 'PM-2', vehicleClassId: 2, intervalKm: null, intervalDays: 90 }),
      key(),
    );
    const listed = await service.list(actor());
    expect(listed.allowedActions).toEqual(['create']);
    expect(listed.classes).toHaveLength(3);
    expect(listed.packages).toHaveLength(2);
    const withPreset = listed.packages.find((one) => one.presetId === 9);
    expect(withPreset?.preset).toMatchObject({ name: 'TH-20K', active: false });
    expect(listed.presets).toContainEqual({
      id: 9,
      name: 'TH-20K',
      version: 4,
      active: false,
    });
    expect(() => service.list(actor(['spk.view']))).toThrow(ActionRefusedError);
  });

  it('NFR-01 a retried create replays its answer and writes once', async () => {
    const { fake, service } = setup();
    const same = key();
    const first = await service.create(actor(), createRequest(), same);
    const again = await service.create(actor(), createRequest(), same);
    expect(again).toEqual({ ...first, replayed: true });
    expect(fake.rows).toHaveLength(1);
  });

  it('REQ-REG-007 an unknown package is 404 on update and on a status change', async () => {
    const { service } = setup();
    await expect(service.update(actor(), 999, updateRequest(), key())).rejects.toBeInstanceOf(
      PmPackageNotFoundError,
    );
    await expect(service.deactivate(actor(), 999, { version: 1 }, key())).rejects.toBeInstanceOf(
      PmPackageNotFoundError,
    );
  });
});
