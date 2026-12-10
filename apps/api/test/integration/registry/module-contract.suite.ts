import {
  defaultRolePermissions,
  type Field,
  ModuleRowSchema,
  ROLES,
  type Role,
  type StepValue,
  stepValuesProblem,
} from '@bmi/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RegisteredModule } from '../../../src/engine/module-contract.js';
import { ModuleCatalogService } from '../../../src/engine/registry/module-catalog.js';
import type { TxHandle } from '../../../src/ports/registry.js';
import { testPool } from '../harness/database.js';
import { FakeClock } from '../harness/fake-clock.js';
import {
  startStep,
  insertModuleRow,
  insertSpkWithSteps,
  insertVehicle,
  startEngineApp,
  stepStatus,
  submitStep,
  type EngineApp,
} from '../harness/modules.js';

/**
 * TASK-203 (specs/design.md 5.26, REQ-REG-006, DEC-149): the one suite every module, current or
 * future, must pass. `insertRow` says which modules' rows the test inserts (the dummy's and
 * test-only modules); every other module's row must come from its migration.
 */
export interface ContractSuiteOptions {
  label: string;
  modules: readonly RegisteredModule[];
  insertRow: (module: RegisteredModule) => boolean;
  /** ADR-0002 merge review 3: how to prepare a valid submit of each module, by code. */
  fixtures?: Readonly<Record<string, SubmitFixture>>;
}

/** What a module's submit needs: the frozen step options and the files its executor attaches. */
export interface SubmitFixture {
  stepConfig?: unknown;
  prepare?: (ctx: { executorId: number }) => Promise<{ fileIds: number[] }>;
}

/**
 * A module with a `validateSubmit` must bring its fixture: a bare submit proves nothing for it, and
 * weakening the suite for it is not allowed.
 */
export function fixtureOf(
  module: RegisteredModule,
  fixtures: Readonly<Record<string, SubmitFixture>> = {},
): SubmitFixture {
  const fixture = fixtures[module.contract.code];
  if (!fixture && module.contract.validateSubmit) {
    throw new Error(
      `Module ${module.contract.code} has a validateSubmit: give the contract suite a submit fixture for it.`,
    );
  }
  return fixture ?? {};
}

interface StoredRow {
  ui_component: string;
  config_schema: unknown;
  creation_schema: unknown;
  executor_roles: string;
  scope_rules: unknown;
  completion_section: unknown;
  cost_kind: string;
  tracks_work_time: boolean;
}

/** DEC-160 S7: one value the composer accepts for each field, by its type. */
function composerValues(fields: readonly Field[]): Record<string, StepValue> {
  const sample = (field: Field): StepValue => {
    if (field.type === 'number') return 1;
    if (field.type === 'boolean') return true;
    if (field.type === 'select') return field.options?.[0] ?? '';
    return 'Sample';
  };
  return Object.fromEntries(fields.map((field) => [field.key, sample(field)]));
}

const holds = (role: Role, code: string) =>
  defaultRolePermissions().some(
    (cell) => cell.role === role && cell.permissionCode === code && cell.allowed,
  );

export function runModuleContractSuite({
  label,
  modules,
  insertRow,
  fixtures,
}: ContractSuiteOptions): void {
  describe(label, () => {
    const clock = FakeClock.atWib('2026-11-28 11:00');
    let engine: EngineApp;
    let vehicleId = 0;
    let planner = 0;
    let keys = 0;
    const executorIds = new Map<Role, number>();

    beforeAll(async () => {
      engine = await startEngineApp(modules, clock);
      planner = await engine.account('planner', 'Planner');
      for (const role of new Set(modules.flatMap((m) => m.contract.row.executorRoles))) {
        executorIds.set(role, await engine.account(role, role));
      }
      vehicleId = await insertVehicle();
      for (const module of modules) {
        if (insertRow(module)) await insertModuleRow(module.contract.row);
      }
    });

    afterAll(async () => {
      await engine.app.close();
    });

    it('REQ-REG-006 every module has its own code', () => {
      const codes = modules.map((m) => m.contract.code);
      expect(new Set(codes).size).toBe(codes.length);
    });

    describe.each(modules.map((m) => [m.contract.code, m] as const))('%s', (code, module) => {
      const { row, executeCapability } = module.contract;

      it(`REQ-REG-006 ${code} has a valid registry row with its own code`, () => {
        expect(ModuleRowSchema.parse(row)).toEqual(row);
        expect(row.code).toBe(code);
      });

      it(`REQ-REG-006 ${code} onVerify is a function or absent; the bound hooks always verify`, () => {
        const { onVerify } = module.contract;
        expect(onVerify === undefined || typeof onVerify === 'function').toBe(true);
        expect(typeof module.bind({} as never).verify).toBe('function');
      });

      // DEC-172 [B1]: a module's completion rows come through the catalog, bound to a transaction
      // and without any engine change.
      it(`REQ-REG-006 ${code} documentRows is a function or absent; the catalog returns its rows`, async () => {
        const catalog = new ModuleCatalogService(modules);
        const hook = catalog.documentRowsOf(code);
        if (!module.contract.documentRows) {
          expect(hook).toBeNull();
          return;
        }
        expect(hook).not.toBeNull();
        const rows = await (hook as NonNullable<typeof hook>)({} as TxHandle, {
          spkId: 1,
          stepId: 2,
          sequenceNo: 1,
          stepConfig: {},
          actor: null,
          now: new Date('2026-11-28T01:00:00Z'),
        });
        expect(Array.isArray(rows)).toBe(true);
        expect(rows.length).toBeGreaterThan(0);
      });

      it(`REQ-REG-006 ${code} every executor role holds its execute capability ${executeCapability}`, () => {
        for (const role of row.executorRoles)
          expect(holds(role, executeCapability), role).toBe(true);
      });

      it(`REQ-REG-006 ${code} the stored row equals the contract except name, sort_order and is_active`, async () => {
        const { rows } = await testPool().query<StoredRow>(
          `SELECT ui_component, config_schema, creation_schema, executor_roles::text, scope_rules,
             completion_section, cost_kind, tracks_work_time
           FROM assignment_modules WHERE code = $1`,
          [code],
        );
        expect(rows, `no registry row for ${code}: add it in the module's migration`).toHaveLength(
          1,
        );
        expect(rows[0]).toEqual({
          ui_component: row.uiComponent,
          config_schema: row.configSchema,
          creation_schema: row.creationSchema,
          executor_roles: `{${row.executorRoles.join(',')}}`,
          scope_rules: row.scopeRules,
          completion_section: row.completionSection,
          cost_kind: row.costKind,
          tracks_work_time: row.tracksWorkTime,
        });
      });

      it(`REQ-REG-006 ${code} a step is submitted through the engine by an executor and refused for another role`, async () => {
        const fixture = fixtureOf(module, fixtures);
        const executor = row.executorRoles[0] ?? 'Mechanic';
        // Merge review 7: a role that holds the capability but is not an executor reaches L2.
        const outsiders = ROLES.filter(
          (role) => !row.executorRoles.includes(role) && role !== 'System_Admin',
        );
        const holder = outsiders.find((role) => holds(role, executeCapability));
        const other = holder ?? outsiders[0];
        if (other) await engine.account(`other-${code}`, other);
        const refused = await insertSpkWithSteps(
          vehicleId,
          planner,
          [code],
          'Active',
          row.executorRoles,
          fixture.stepConfig,
        );
        // TASK-204 (DEC-152): a module that tracks work time is started by its executor first.
        if (row.tracksWorkTime) {
          keys += 1;
          await startStep(
            engine,
            executor,
            refused.spkId,
            refused.stepIds[0] ?? 0,
            `contract-start-${code}-${keys}`,
          );
        }
        if (other) {
          keys += 1;
          const response = await submitStep(
            engine,
            `other-${code}`,
            refused.spkId,
            refused.stepIds[0] ?? 0,
            `contract-${code}-${keys}`,
          );
          expect(response.status).toBe(403);
          if (holder) {
            expect(((await response.json()) as { message: string }).message).toBe(
              'Only an executor of this step may submit it.',
            );
          }
        }
        const { spkId, stepIds } = await insertSpkWithSteps(
          vehicleId,
          planner,
          [code],
          'Active',
          row.executorRoles,
          fixture.stepConfig,
        );
        if (row.tracksWorkTime) {
          keys += 1;
          await startStep(
            engine,
            executor,
            spkId,
            stepIds[0] ?? 0,
            `contract-start-${code}-${keys}`,
          );
        }
        const prepared = (await fixture.prepare?.({
          executorId: executorIds.get(executor) ?? 0,
        })) ?? {
          fileIds: [],
        };
        keys += 1;
        const response = await submitStep(
          engine,
          executor,
          spkId,
          stepIds[0] ?? 0,
          `contract-${code}-${keys}`,
          prepared.fileIds,
        );
        expect(response.status).toBe(200);
        expect(await stepStatus(stepIds[0] ?? 0)).toBe('Submitted');
      });

      it(`DEC-160 ${code} the module accepts every step_config the composer saves for its row`, async () => {
        const fixture = fixtureOf(module, fixtures);
        const executor = row.executorRoles[0] ?? 'Mechanic';
        const optionFields = row.configSchema?.fields ?? [];
        const detailFields = row.creationSchema?.fields ?? [];
        const options = composerValues(optionFields);
        const details = composerValues(detailFields);
        // The values are ones the composer itself accepts (S7), one per field.
        expect(stepValuesProblem(optionFields, options)).toBeNull();
        expect(stepValuesProblem(detailFields, details)).toBeNull();
        const base =
          typeof fixture.stepConfig === 'object' && fixture.stepConfig !== null
            ? fixture.stepConfig
            : {};
        const { spkId, stepIds } = await insertSpkWithSteps(
          vehicleId,
          planner,
          [code],
          'Active',
          row.executorRoles,
          { ...base, options, details },
        );
        if (row.tracksWorkTime) {
          keys += 1;
          await startStep(
            engine,
            executor,
            spkId,
            stepIds[0] ?? 0,
            `contract-start-${code}-${keys}`,
          );
        }
        const prepared = (await fixture.prepare?.({
          executorId: executorIds.get(executor) ?? 0,
        })) ?? { fileIds: [] };
        keys += 1;
        const response = await submitStep(
          engine,
          executor,
          spkId,
          stepIds[0] ?? 0,
          `contract-${code}-${keys}`,
          prepared.fileIds,
        );
        expect(response.status).toBe(200);
      });
    });
  });
}
