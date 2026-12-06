import {
  stepValuesProblem,
  unavailableModule,
  type ComposerStep,
  type StepValue,
} from '@bmi/shared';
import {
  ModuleUnavailableError,
  type ModuleCatalog,
  type ModuleUseGateway,
  type StoredModuleRow,
} from '../../ports/registry.js';

/**
 * TASK-207 (specs/design.md 5.31) and TASK-208 (5.32, DEC-163): the step validation an SPK and a
 * preset share, so both accept the same steps. Kept apart from `spk-service.ts` so `core/presets`
 * imports it without an import cycle.
 */

/** DEC-160 S2: a step of a code that has no registry row. */
export const UNKNOWN_MODULE = 'Choose the module from the palette.';

/** 400: a vehicle that does not exist or is Inactive (REQ-SPK-013), or a step that does not fit. */
export class SpkInvalidError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SpkInvalidError';
  }
}

/** DEC-160 nit 5: a blank string is no value, so it is neither stored nor compared. */
const filled = (values: Readonly<Record<string, StepValue>>): Record<string, StepValue> =>
  Object.fromEntries(
    Object.entries(values).filter(([, value]) => typeof value !== 'string' || value.trim() !== ''),
  );

/**
 * REQ-SPK-017, DEC-160: each step's module exists (400), its executor roles are the module's
 * (400), its values fit the module's fields (400); a module that gets more steps than it had is
 * a new use, refused when inactive or not in code (409, REQ-REG-005). The rows are held FOR SHARE
 * so a deactivation waits (DEC-151). Returns the steps as stored: roles in the module's order,
 * blank values dropped. A preset passes `saved = []`: every step is a new use (DEC-162 (6)).
 */
export async function composeSteps(
  modules: ModuleUseGateway,
  catalog: Pick<ModuleCatalog, 'isImplemented'>,
  steps: readonly ComposerStep[],
  saved: readonly ComposerStep[],
): Promise<{ steps: ComposerStep[]; rows: StoredModuleRow[] }> {
  const codes = steps.map((step) => step.module);
  const rows = await modules.holdForUse(codes);
  const stored = steps.map((step, index) => {
    const row = rows.find((found) => found.code === step.module);
    if (!row) throw new SpkInvalidError(UNKNOWN_MODULE);
    const stepNo = index + 1;
    const outside = step.executorRoles.filter((role) => !row.executorRoles.includes(role));
    if (outside.length > 0) {
      throw new SpkInvalidError(
        `Step ${stepNo} can be done only by ${row.executorRoles.join(', ').replaceAll('_', ' ')}.`,
      );
    }
    const problem =
      stepValuesProblem(row.configSchema?.fields ?? [], step.options) ??
      stepValuesProblem(row.creationSchema?.fields ?? [], step.details);
    if (problem) throw new SpkInvalidError(problem);
    return {
      ...step,
      executorRoles: row.executorRoles.filter((role) => step.executorRoles.includes(role)),
      options: filled(step.options),
      details: filled(step.details),
    };
  });
  const count = (list: readonly ComposerStep[], code: string) =>
    list.filter((step) => step.module === code).length;
  const newUse = codes.filter((code) => count(steps, code) > count(saved, code));
  if (unavailableModule(rows, newUse, (code) => catalog.isImplemented(code))) {
    throw new ModuleUnavailableError();
  }
  return { steps: stored, rows };
}
