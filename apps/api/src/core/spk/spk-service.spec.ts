import { defaultRolePermissions, type ComposerStep, type ModuleRow } from '@bmi/shared';
import { describe, expect, it } from 'vitest';
import {
  ModuleUnavailableError,
  type ModuleCatalog,
  type StoredModuleRow,
} from '../../ports/registry.js';
import type { SavedStep, SpkGateways, SpkRow } from '../../ports/spks.js';
import type { UnitOfWork } from '../../ports/unit-of-work.js';
import type { Actor } from '../iam/actions.js';
import { effectiveCapabilities } from '../iam/capabilities.js';
import { SpkInvalidError, SpkService } from './spk-service.js';

// TASK-207 (specs/design.md 5.31, DEC-160): the composer's rules of the SPK service, with fakes.

const NOW = new Date('2026-12-06T02:00:00Z');

const PLANNER: Actor = {
  user: {
    id: 7,
    name: 'Planner',
    email: 'planner@bmi.test',
    role: 'Planner',
    mustChangePassword: false,
  },
  capabilities: effectiveCapabilities({
    role: 'Planner',
    allowedCodes: defaultRolePermissions()
      .filter((row) => row.role === 'Planner' && row.allowed)
      .map((row) => row.permissionCode),
    plannerApproval: { kinds: [], until: null },
    systemMode: 'Live',
    now: NOW,
  }),
  systemMode: 'Live',
};

const moduleRow = (code: string, change: Partial<ModuleRow> = {}): StoredModuleRow => ({
  id: code.length,
  version: 1,
  code,
  name: `${code} step`,
  uiComponent: `${code}Step`,
  configSchema: null,
  creationSchema: null,
  executorRoles: ['Mechanic', 'Field_Coordinator'],
  scopeRules: {},
  completionSection: { rows: [] },
  costKind: 'None',
  tracksWorkTime: true,
  isActive: true,
  sortOrder: 0,
  icon: null,
  ...change,
});

const step = (module: string, change: Partial<ComposerStep> = {}): ComposerStep => ({
  module,
  executorRoles: ['Mechanic'],
  verifierRole: 'Planner',
  isOptional: false,
  options: {},
  details: {},
  ...change,
});

const SPK: SpkRow = {
  id: 41,
  spkNumber: 'SPK-2612060001',
  vehicleId: 3,
  vehicle: { id: 3, licensePlate: 'B 1 X', className: 'Head' },
  title: 'Brakes',
  category: 'Corrective',
  requiresDowntime: false,
  requestSource: 'Manual_Planner',
  priority: 'Normal',
  description: 'Squeal',
  status: 'Draft',
  createdBy: 7,
  createdAt: new Date('2026-12-09T01:00:00Z'),
  stepCount: 0,
  presetId: null,
  completionRequestedAt: null,
  version: 3,
};

interface Audit {
  before?: { steps: unknown[] };
  after: { steps: unknown[] };
}

function service(rows: StoredModuleRow[], saved: SavedStep[] = []) {
  const replaced: ComposerStep[][] = [];
  const audits: Audit[] = [];
  let steps = saved;
  const gateways = {
    spks: {
      findById: () => Promise.resolve(SPK),
      vehicle: () =>
        Promise.resolve({ id: 3, licensePlate: 'B 1 X', className: 'Head', status: 'Active' }),
      update: () => Promise.resolve(),
    },
    steps: {
      list: () => Promise.resolve(steps),
      replace: (_id: number, next: ComposerStep[]) => {
        replaced.push(next);
        steps = next.map((item, index) => savedStep(item.module, index + 1, item));
        return Promise.resolve();
      },
      readPlan: () =>
        Promise.resolve({
          steps,
          gateways: [],
          edges: steps.slice(0, -1).map((item, index) => ({
            id: index + 1,
            fromKey: item.key,
            toKey: steps[index + 1]?.key ?? item.key,
            branchKey: null,
            condition: null,
            isDefault: false,
            active: null,
            conditionResult: null,
          })),
        }),
      replacePlan: (_id: number, plan: { steps: ComposerStep[] }) => {
        replaced.push(plan.steps);
        steps = plan.steps.map((item, index) => savedStep(item.module, index + 1, item));
        return Promise.resolve();
      },
    },
    modules: {
      holdForUse: (codes: readonly string[]) =>
        Promise.resolve(rows.filter((row) => codes.includes(row.code))),
    },
    audit: {
      write: (entry: Audit) => {
        audits.push(entry);
        return Promise.resolve(1);
      },
    },
    idempotency: {
      claim: () => Promise.resolve({ kind: 'new' as const }),
      store: () => Promise.resolve(),
    },
    workflow: {
      lockState: () => Promise.resolve({ steps: [], gateways: [], edges: [], decisions: [] }),
    },
    conditionsRegistry: { list: () => [], resolve: () => undefined },
  } as unknown as SpkGateways;
  const unitOfWork: UnitOfWork<SpkGateways> = { run: (work) => work(gateways) };
  const catalog = { isImplemented: (code: string) => code !== 'Rowonly' } as ModuleCatalog;
  const spks = new SpkService(
    unitOfWork,
    { now: () => NOW, wibToday: () => '2026-12-06' },
    catalog,
  );
  let keys = 0;
  const save = (next: ComposerStep[]) => {
    keys += 1;
    return spks.update(
      PLANNER,
      SPK.id,
      {
        vehicleId: 3,
        title: SPK.title,
        category: SPK.category,
        priority: 'Normal',
        requiresDowntime: false,
        description: SPK.description,
        steps: next,
        version: SPK.version,
      },
      { key: `k-${keys}`, requestHash: 'h' },
    );
  };
  return { save, replaced, audits };
}

const savedStep = (
  module: string,
  sequenceNo: number,
  change: Partial<ComposerStep> = {},
): SavedStep => ({
  ...step(module, change),
  id: sequenceNo,
  key: `Step:${sequenceNo}`,
  sequenceNo,
  title: null,
  instructions: null,
  nextUnlock: 'On_Submit',
  joinMode: 'AND',
  splitMode: 'AND',
  splitDeciderRole: null,
  splitDefaultBranchKey: null,
});

describe('TASK-207 the SPK service composes steps', () => {
  it('REQ-REG-005 only a module that gets more steps than it had is a new use', async () => {
    const off = moduleRow('Off', { isActive: false });
    const { save } = service([off, moduleRow('Dummy')], [savedStep('Off', 1)]);
    await expect(save([step('Dummy'), step('Off')])).resolves.toMatchObject({ status: 200 });
    await expect(save([step('Off'), step('Off')])).rejects.toBeInstanceOf(ModuleUnavailableError);
  });

  it('REQ-REG-005 a row with no module in code is unavailable for a new step', async () => {
    const { save } = service([moduleRow('Rowonly')]);
    await expect(save([step('Rowonly')])).rejects.toBeInstanceOf(ModuleUnavailableError);
  });

  it("REQ-SPK-017 executor roles are a subset of the module's, stored in its order", async () => {
    const { save, replaced } = service([moduleRow('Dummy')]);
    await expect(save([step('Dummy', { executorRoles: ['Driver'] })])).rejects.toBeInstanceOf(
      SpkInvalidError,
    );
    await save([step('Dummy', { executorRoles: ['Field_Coordinator', 'Mechanic'] })]);
    expect(replaced.at(-1)?.[0]?.executorRoles).toEqual(['Mechanic', 'Field_Coordinator']);
  });

  it('DEC-160 an unchanged list is not replaced, so the step ids stay', async () => {
    const { save, replaced } = service([moduleRow('Dummy')], [savedStep('Dummy', 1)]);
    await save([step('Dummy')]);
    expect(replaced).toEqual([]);
  });

  it('REQ-SPK-017 the audit record carries the steps before and after', async () => {
    const { save, audits } = service([moduleRow('Dummy')], [savedStep('Dummy', 1)]);
    await save([step('Dummy'), step('Dummy')]);
    expect(audits[0]?.before?.steps).toHaveLength(1);
    expect(audits[0]?.after.steps).toMatchObject([
      { sequenceNo: 1, ...step('Dummy') },
      { sequenceNo: 2, ...step('Dummy') },
    ]);
  });
});
