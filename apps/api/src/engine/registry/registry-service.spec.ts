import type { PermissionCode, SessionUser } from '@bmi/shared';
import { describe, expect, it } from 'vitest';
import { ActionRefusedError, type Actor } from '../../core/iam/actions.js';
import type { AuditEntry } from '../../ports/accounts.js';
import { ConcurrentUpdateError } from '../../ports/errors.js';
import type { StoredResponse } from '../../ports/idempotency.js';
import {
  ModuleNameTakenError,
  type OpenSpks,
  type RegistryGateway,
  type RegistryGateways,
  type StoredModuleRow,
} from '../../ports/registry.js';
import type { UnitOfWork } from '../../ports/unit-of-work.js';
import { defineModule } from '../module-contract.js';
import { ModuleCatalogService } from './module-catalog.js';
import {
  ModuleNotFoundError,
  ModuleOrderInvalidError,
  ModuleUnavailableError,
  RegistryService,
} from './registry-service.js';

const row = (code: string, change: Partial<StoredModuleRow> = {}): StoredModuleRow => ({
  id: code.length,
  code,
  name: `${code} step`,
  uiComponent: `${code}Step`,
  configSchema: null,
  creationSchema: null,
  executorRoles: ['Mechanic'],
  scopeRules: {},
  completionSection: { rows: [] },
  costKind: 'None',
  tracksWorkTime: true,
  isActive: true,
  sortOrder: 0,
  icon: null,
  version: 1,
  ...change,
});

/** An in-memory assignment_modules with the optimistic lock of the real gateway. */
class FakeRegistry {
  rows: StoredModuleRow[] = [];
  open = new Map<string, OpenSpks>();
  audits: AuditEntry[] = [];
  writes: string[] = [];
  held: string[][] = [];
  stored = new Map<string, StoredResponse>();

  private update(id: number, version: number, change: Partial<StoredModuleRow>, what: string) {
    const found = this.rows.find((r) => r.id === id);
    if (!found || found.version !== version) throw new ConcurrentUpdateError();
    Object.assign(found, change, { version: found.version + 1 });
    this.writes.push(what);
    return Promise.resolve({ ...found });
  }

  modules: RegistryGateway = {
    rows: () => this.modules.list(),
    list: () =>
      Promise.resolve(
        [...this.rows]
          .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
          .map((r) => ({ ...r })),
      ),
    openSpks: () => Promise.resolve(this.open),
    lock: (code) => {
      const found = this.rows.find((r) => r.code === code);
      return Promise.resolve(found ? { ...found } : null);
    },
    lockAll: () =>
      Promise.resolve([...this.rows].sort((a, b) => a.id - b.id).map((r) => ({ ...r }))),
    holdForUse: (codes) => {
      this.held.push([...codes]);
      return Promise.resolve(
        this.rows.filter((r) => codes.includes(r.code)).map((r) => ({ ...r })),
      );
    },
    nameTaken: (name, exceptId) =>
      Promise.resolve(
        this.rows.some((r) => r.id !== exceptId && r.name.toLowerCase() === name.toLowerCase()),
      ),
    rename: (id, name, version) => this.update(id, version, { name }, `rename ${id}`),
    setOrder: (id, sortOrder, version) =>
      this.update(id, version, { sortOrder }, `order ${id}=${sortOrder}`),
    setActive: (id, isActive, version) => this.update(id, version, { isActive }, `active ${id}`),
  };

  gateways: RegistryGateways = {
    modules: this.modules,
    audit: {
      write: (entry) => {
        return Promise.resolve(this.audits.push(entry));
      },
    },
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
  unitOfWork: UnitOfWork<RegistryGateways> = { run: (work) => work(this.gateways) };
}

const catalog = new ModuleCatalogService([
  defineModule({
    contract: { code: 'Dummy', executeCapability: 'mechanic.execute', row: row('Dummy') },
    gateways: () => undefined,
  }),
]);
const actor = (codes: PermissionCode[] = ['registry.manage', 'spk.view']): Actor => ({
  user: { id: 3, role: 'Planner' } as SessionUser,
  capabilities: new Set(codes),
  systemMode: 'Live',
});
const key = (k: string) => ({ key: k, requestHash: 'h' });
const order = (...codes: [string, number][]) => ({
  items: codes.map(([code, version]) => ({ code, version })),
});

function service(rows: StoredModuleRow[]) {
  const fake = new FakeRegistry();
  fake.rows = rows;
  return { fake, registry: new RegistryService(fake.unitOfWork, catalog) };
}

describe('TASK-203 registry service (REQ-REG-002, REQ-REG-005, DEC-148)', () => {
  it('REQ-REG-002 list marks offered only for an active row with code, sorted by sort_order then id', async () => {
    const { registry } = service([
      row('Mechanic_Action', { sortOrder: 1 }),
      row('Dummy', { sortOrder: 2 }),
      row('Zeta_Module', { sortOrder: 1, name: 'A first' }),
    ]);
    const { items } = await registry.list(actor());
    expect(items.map((i) => [i.code, i.implemented, i.offered])).toEqual([
      ['Zeta_Module', false, false],
      ['Mechanic_Action', false, false],
      ['Dummy', true, true],
    ]);
    expect(items[0]).not.toHaveProperty('scopeRules');
    expect(items[0]).not.toHaveProperty('id');
  });

  it('REQ-REG-005 DEC-151 assertOfferable holds every code of one request at once on the caller transaction', async () => {
    const { fake, registry } = service([row('Dummy', { isActive: false }), row('Mechanic_Action')]);
    let runs = 0;
    fake.unitOfWork = { run: (work) => ((runs += 1), work(fake.gateways)) };
    const caller = { modules: fake.gateways.modules };
    await expect(registry.assertOfferable(caller, ['Dummy'])).rejects.toThrow(
      ModuleUnavailableError,
    );
    await expect(registry.assertOfferable(caller, ['Mechanic_Action'])).rejects.toThrow(
      'This module is not available for new steps.',
    );
    await expect(registry.assertOfferable(caller, ['Unknown_Module'])).rejects.toThrow(
      ModuleNotFoundError,
    );
    fake.rows[0] = row('Dummy');
    fake.held = [];
    await expect(registry.assertOfferable(caller, ['Dummy', 'Dummy'])).resolves.toBeUndefined();
    expect(fake.held).toEqual([['Dummy', 'Dummy']]);
    expect(runs).toBe(0);
  });

  it('REQ-REG-005 deactivate writes is_active false, one audit record with the reason, and returns the new version', async () => {
    const { fake, registry } = service([row('Dummy')]);
    const outcome = await registry.deactivate(actor(), 'Dummy', { reason: 'Replaced' }, key('k1'));
    expect(outcome.status).toBe(200);
    expect(outcome.body).toEqual(
      expect.objectContaining({ isActive: false, version: 2, status: 'Inactive' }),
    );
    expect(fake.rows[0]?.isActive).toBe(false);
    expect(fake.audits).toEqual([
      expect.objectContaining({
        entity: 'assignment_module',
        entityId: 5,
        action: 'deactivate',
        before: { isActive: true },
        after: { isActive: false },
        reason: 'Replaced',
        userId: 3,
        userRole: 'Planner',
      }),
    ]);
  });

  it('REQ-REG-005 DEC-151 deactivating an inactive module or activating an active one is refused by the policy (403)', async () => {
    const { registry } = service([row('Dummy', { isActive: false }), row('Other_Module')]);
    await expect(registry.deactivate(actor(), 'Dummy', { reason: 'x' }, key('k2'))).rejects.toThrow(
      ActionRefusedError,
    );
    await expect(
      registry.deactivate(actor(), 'Dummy', { reason: 'x' }, key('k2b')),
    ).rejects.toThrow('This module is already inactive.');
    await expect(
      registry.activate(actor(), 'Other_Module', { reason: 'x' }, key('k3')),
    ).rejects.toThrow('This module is already active.');
    await expect(
      registry.activate(actor(), 'Dummy', { reason: 'Back' }, key('k4')),
    ).resolves.toEqual(expect.objectContaining({ status: 200 }));
  });

  it('REQ-REG-005 an unknown code is 404 and an actor without registry.manage is refused', async () => {
    const { registry } = service([row('Dummy')]);
    await expect(
      registry.deactivate(actor(), 'Unknown_Module', { reason: 'x' }, key('k5')),
    ).rejects.toThrow('This module was not found.');
    await expect(
      registry.deactivate(actor(['spk.view']), 'Dummy', { reason: 'x' }, key('k6')),
    ).rejects.toThrow(ActionRefusedError);
  });
});

describe('TASK-215 Settings Modules in the registry service (REQ-REG-008, DEC-150, DEC-151)', () => {
  it('REQ-REG-008 list gives each module its status, open SPKs and actions, and the page its actions', async () => {
    const { fake, registry } = service([
      row('Dummy', { id: 1, sortOrder: 1 }),
      row('Codeless_Module', { id: 2, sortOrder: 2, isActive: false }),
    ]);
    fake.open.set('Dummy', { count: 2, items: [{ id: 9, spkNumber: 'SPK-2611280009' }] });
    const page = await registry.list(actor());
    expect(page.allowedActions).toEqual(['reorder', 'openSpk']);
    expect(page.items.map((i) => [i.code, i.status, i.openSpkCount, i.version])).toEqual([
      ['Dummy', 'Active', 2, 1],
      ['Codeless_Module', 'Not_in_code', 0, 1],
    ]);
    expect(page.items[0]?.openSpks).toEqual([{ id: 9, spkNumber: 'SPK-2611280009' }]);
    expect(page.items[0]?.allowedActions).toEqual(['rename', 'deactivate']);
    expect(page.items[1]?.openSpks).toEqual([]);

    fake.rows[0] = row('Dummy', { id: 1, sortOrder: 1, isActive: false });
    const after = await registry.list(actor());
    expect(after.items[0]?.status).toBe('Inactive');
    expect(after.items[0]?.allowedActions).toEqual(['rename', 'activate']);
  });

  it('REQ-REG-008 an empty registry lists nothing and still allows reorder for registry.manage', async () => {
    const { registry } = service([]);
    expect(await registry.list(actor(['registry.manage']))).toEqual({
      items: [],
      allowedActions: ['reorder'],
    });
  });

  it('REQ-REG-008 rename writes the trimmed name and one audit record, and returns the new version', async () => {
    const { fake, registry } = service([row('Dummy', { name: 'Stock' })]);
    const outcome = await registry.rename(
      actor(),
      'Dummy',
      { name: '  Gudang ', version: 1 },
      key('r1'),
    );
    expect(outcome.status).toBe(200);
    expect(outcome.body).toEqual(expect.objectContaining({ name: 'Gudang', version: 2 }));
    expect(fake.rows[0]?.name).toBe('Gudang');
    expect(fake.audits).toEqual([
      expect.objectContaining({
        entity: 'assignment_module',
        entityId: 5,
        action: 'rename',
        before: { name: 'Stock' },
        after: { name: 'Gudang' },
        userId: 3,
      }),
    ]);
  });

  it('REQ-REG-008 merge review 1 rename and deactivate answer the module with its open SPKs', async () => {
    const { fake, registry } = service([row('Dummy', { name: 'Stock' })]);
    fake.open.set('Dummy', { count: 3, items: [{ id: 7, spkNumber: 'SPK-2611280007' }] });
    const renamed = await registry.rename(
      actor(),
      'Dummy',
      { name: 'Gudang', version: 1 },
      key('m1'),
    );
    expect(renamed.body).toEqual(expect.objectContaining({ openSpkCount: 3 }));
    const same = await registry.rename(actor(), 'Dummy', { name: 'Gudang', version: 2 }, key('m2'));
    expect(same.body).toEqual(expect.objectContaining({ openSpkCount: 3 }));
    const off = await registry.deactivate(actor(), 'Dummy', { reason: 'x' }, key('m3'));
    expect(off.body).toEqual(
      expect.objectContaining({
        openSpkCount: 3,
        openSpks: [{ id: 7, spkNumber: 'SPK-2611280007' }],
      }),
    );
  });

  it('REQ-REG-008 an unchanged name is accepted with no write and no audit record', async () => {
    const { fake, registry } = service([row('Dummy', { name: 'Stock' })]);
    const outcome = await registry.rename(
      actor(),
      'Dummy',
      { name: ' Stock ', version: 1 },
      key('r2'),
    );
    expect(outcome.status).toBe(200);
    expect(fake.writes).toEqual([]);
    expect(fake.audits).toEqual([]);
  });

  it('REQ-REG-008 a name another module has, in any case, is refused', async () => {
    const { registry } = service([
      row('Dummy', { id: 1 }),
      row('Other', { id: 2, name: 'Gudang' }),
    ]);
    await expect(
      registry.rename(actor(), 'Dummy', { name: 'GUDANG', version: 1 }, key('r3')),
    ).rejects.toThrow(ModuleNameTakenError);
    await expect(
      registry.rename(actor(), 'Dummy', { name: 'gudang', version: 1 }, key('r3b')),
    ).rejects.toThrow('Another module already has this name.');
  });

  it('REQ-REG-008 NFR-03 a stale version, an unknown code and a missing capability are refused', async () => {
    const { registry } = service([row('Dummy', { version: 3 })]);
    await expect(
      registry.rename(actor(), 'Dummy', { name: 'New', version: 2 }, key('r4')),
    ).rejects.toThrow(ConcurrentUpdateError);
    await expect(
      registry.rename(actor(), 'Nope', { name: 'New', version: 1 }, key('r5')),
    ).rejects.toThrow(ModuleNotFoundError);
    await expect(
      registry.rename(actor(['spk.view']), 'Dummy', { name: 'New', version: 3 }, key('r6')),
    ).rejects.toThrow(ActionRefusedError);
  });

  it('REQ-REG-008 reorder numbers the modules 1 to n, writes only the changed rows and one audit record', async () => {
    const { fake, registry } = service([
      row('A_Module', { id: 1, sortOrder: 1 }),
      row('B_Module', { id: 2, sortOrder: 2 }),
      row('C_Module', { id: 3, sortOrder: 3 }),
    ]);
    const outcome = await registry.reorder(
      actor(),
      order(['A_Module', 1], ['C_Module', 1], ['B_Module', 1]),
      key('o1'),
    );
    expect(outcome.status).toBe(200);
    expect(fake.writes).toEqual(['order 3=2', 'order 2=3']);
    expect(fake.audits).toEqual([
      expect.objectContaining({
        entity: 'assignment_modules',
        entityId: 0,
        action: 'reorder',
        before: { order: ['A_Module', 'B_Module', 'C_Module'] },
        after: { order: ['A_Module', 'C_Module', 'B_Module'] },
      }),
    ]);
    const body = outcome.body as { items: { code: string; version: number }[] };
    expect(body.items.map((i) => [i.code, i.version])).toEqual([
      ['A_Module', 1],
      ['C_Module', 2],
      ['B_Module', 2],
    ]);
  });

  it('REQ-REG-008 the saved order again writes nothing and no audit record', async () => {
    const { fake, registry } = service([
      row('A_Module', { id: 1, sortOrder: 1 }),
      row('B_Module', { id: 2, sortOrder: 2 }),
    ]);
    await registry.reorder(actor(), order(['A_Module', 1], ['B_Module', 1]), key('o2'));
    expect(fake.writes).toEqual([]);
    expect(fake.audits).toEqual([]);
  });

  it('REQ-REG-008 an order with a code twice or an unknown code is 400; one that leaves a module out or is stale is 409', async () => {
    const { registry } = service([
      row('A_Module', { id: 1, sortOrder: 1 }),
      row('B_Module', { id: 2, sortOrder: 2 }),
    ]);
    await expect(
      registry.reorder(actor(), order(['A_Module', 1], ['A_Module', 1]), key('o3')),
    ).rejects.toThrow(ModuleOrderInvalidError);
    await expect(
      registry.reorder(actor(), order(['A_Module', 1], ['Nope', 1]), key('o4')),
    ).rejects.toThrow('The order must list every module once.');
    await expect(registry.reorder(actor(), order(['A_Module', 1]), key('o5'))).rejects.toThrow(
      ConcurrentUpdateError,
    );
    await expect(
      registry.reorder(actor(), order(['B_Module', 1], ['A_Module', 7]), key('o6')),
    ).rejects.toThrow(ConcurrentUpdateError);
    await expect(
      registry.reorder(actor(['spk.view']), order(['A_Module', 1]), key('o7')),
    ).rejects.toThrow(ActionRefusedError);
  });
});
