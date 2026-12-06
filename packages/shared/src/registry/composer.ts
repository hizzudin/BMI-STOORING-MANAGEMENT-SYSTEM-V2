import { z } from 'zod';
import { ROLES } from '../enums/index.js';
import { ModuleRowSchema, type Field } from './index.js';

/**
 * TASK-207 (specs/design.md 5.31, REQ-SPK-004, REQ-SPK-017, REQ-REG-001, REQ-REG-004, DEC-159,
 * DEC-160): the steps Create SPK composes and the checks the Checks panel shows live and the
 * server runs again at submit and at approval. Read from the registry rows only: no module name.
 */

export const StepValueSchema = z.union([z.string().max(2000), z.number(), z.boolean()]);
export type StepValue = z.infer<typeof StepValueSchema>;

const ValuesSchema = z.record(z.string().min(1).max(40), StepValueSchema);

/**
 * `spk_assignments.step_config` (DEC-159, DEC-160): the step options and the creation details.
 * Not strict at the top, so a module task may add its list keys by its own DEC.
 */
export const StepConfigSchema = z
  .object({ options: ValuesSchema.default({}), details: ValuesSchema.default({}) })
  .loose();
export type StepConfig = z.infer<typeof StepConfigSchema>;

/** The verifier of a step is a Planner or the System Admin (§9.6, REQ-REG-001). */
export const VERIFIER_ROLES = ['Planner', 'System_Admin'] as const;

/** One step as Create SPK sends it; its number is its place in the list (AC-REG-004). */
export const ComposerStepSchema = z
  .object({
    module: z.string().min(1).max(40),
    /** DEC-160 (review S6): may be empty at Save draft; Submit refuses it. */
    executorRoles: z.array(z.enum(ROLES)).refine((roles) => new Set(roles).size === roles.length, {
      error: 'Pick each executor role once.',
    }),
    verifierRole: z.enum(VERIFIER_ROLES, { error: 'Choose Planner or System Admin to verify.' }),
    isOptional: z.boolean(),
    options: ValuesSchema,
    details: ValuesSchema,
  })
  .strict();
export type ComposerStep = z.infer<typeof ComposerStepSchema>;

/** A registry row as Create SPK reads it, with whether the palette offers it (REQ-REG-002). */
export const ComposerModuleSchema = ModuleRowSchema.omit({
  scopeRules: true,
  completionSection: true,
}).extend({ offered: z.boolean() });
export type ComposerModule = z.infer<typeof ComposerModuleSchema>;

const isBlank = (value: StepValue | undefined) =>
  value === undefined || (typeof value === 'string' && value.trim() === '');

/** The first value that does not fit its field, as one sentence; a blank string is no value. */
export function stepValuesProblem(
  fields: readonly Field[],
  values: Readonly<Record<string, StepValue>>,
): string | null {
  for (const [key, value] of Object.entries(values)) {
    const field = fields.find((found) => found.key === key);
    if (!field) return `${key} is not a field of this step.`;
    if (isBlank(value)) continue;
    if (field.type === 'number' && !(typeof value === 'number' && Number.isFinite(value))) {
      return `${field.label} must be a number.`;
    }
    if (field.type === 'boolean' && typeof value !== 'boolean') {
      return `${field.label} must be yes or no.`;
    }
    if (field.type === 'select' && !(field.options ?? []).includes(String(value))) {
      return `${field.label} must be one of ${(field.options ?? []).join(', ')}.`;
    }
    if (field.type === 'text' && typeof value !== 'string') return `${field.label} must be text.`;
  }
  return null;
}

export interface ComposerCheck {
  key: string;
  level: 'ok' | 'error' | 'warning';
  sentence: string;
  stepNo?: number;
}

type CheckModule = Pick<ComposerModule, 'code' | 'name' | 'configSchema' | 'creationSchema'>;
type FieldValue = [Field, StepValue | undefined];

/** The problems of one step's module sections, each as one sentence (REQ-SPK-004, DEC-160 S5). */
function sectionProblems(step: ComposerStep, module: CheckModule, stepNo: number): string[] {
  const problems: string[] = [];
  const section = module.creationSchema;
  if (section?.required) {
    // A list has no line until its module task stores list data (DEC-159), so a section with
    // lists is empty; a fields-only section is empty when no field has a value.
    const empty =
      section.lists.length > 0 ||
      !section.fields.some((field) => !isBlank(step.details[field.key]));
    if (empty) problems.push(`Step ${stepNo} needs its details.`);
  }
  const fields: FieldValue[] = [
    ...(module.configSchema?.fields ?? []).map((f): FieldValue => [f, step.options[f.key]]),
    ...(section?.fields ?? []).map((f): FieldValue => [f, step.details[f.key]]),
  ];
  for (const [field, value] of fields) {
    if (field.required && isBlank(value)) problems.push(`Step ${stepNo} needs ${field.label}.`);
  }
  return problems;
}

/**
 * REQ-REG-004: the checks of Create SPK in a fixed order; a check without a problem is one `ok`
 * row with its general sentence (as on the artboard). The server passes `vehicleInactive: false`
 * and checks the vehicle itself (DEC-160 S3).
 */
export function composerChecks(input: {
  vehicleInactive: boolean;
  steps: readonly ComposerStep[];
  modules: readonly CheckModule[];
}): ComposerCheck[] {
  const checks: ComposerCheck[] = [
    input.vehicleInactive
      ? { key: 'vehicle', level: 'error', sentence: 'This vehicle is Inactive.' }
      : { key: 'vehicle', level: 'ok', sentence: 'Vehicle is not Inactive' },
    input.steps.length === 0
      ? { key: 'steps', level: 'error', sentence: 'Add at least one step before submitting.' }
      : { key: 'steps', level: 'ok', sentence: 'At least one step' },
  ];
  const withoutRole = input.steps.flatMap((step, index) =>
    step.executorRoles.length === 0 ? [index + 1] : [],
  );
  if (withoutRole.length === 0) {
    checks.push({ key: 'roles', level: 'ok', sentence: 'Every step has an executor role' });
  }
  for (const stepNo of withoutRole) {
    checks.push({
      key: `roles:${stepNo}`,
      level: 'error',
      sentence: `Step ${stepNo} has no executor role.`,
      stepNo,
    });
  }
  const details = input.steps.flatMap((step, index) => {
    const module = input.modules.find((found) => found.code === step.module);
    if (!module) return [];
    return sectionProblems(step, module, index + 1).map((sentence, at): ComposerCheck => ({
      key: `details:${index + 1}:${at}`,
      level: 'error',
      sentence,
      stepNo: index + 1,
    }));
  });
  if (details.length === 0) {
    checks.push({ key: 'details', level: 'ok', sentence: 'Every step has its details' });
  }
  return [...checks, ...details];
}

/** Submit for approval is allowed while no check is an error; a warning never blocks. */
export const canSubmit = (checks: readonly ComposerCheck[]) =>
  !checks.some((check) => check.level === 'error');

const normalValues = (values: Readonly<Record<string, StepValue>>) =>
  Object.entries(values)
    .filter(([, value]) => !isBlank(value))
    .sort(([a], [b]) => a.localeCompare(b));

const normalStep = (step: ComposerStep) =>
  JSON.stringify([
    step.module,
    [...step.executorRoles].sort(),
    step.verifierRole,
    step.isOptional,
    normalValues(step.options),
    normalValues(step.details),
  ]);

/** DEC-160 (review nit 5): the same steps in the same order; roles as a set, blanks dropped. */
export function sameSteps(a: readonly ComposerStep[], b: readonly ComposerStep[]): boolean {
  if (a.length !== b.length) return false;
  const right = b.map(normalStep);
  return a.every((step, i) => normalStep(step) === right[i]);
}
