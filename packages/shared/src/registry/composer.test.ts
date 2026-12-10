import { describe, expect, it } from 'vitest';
import {
  canSubmit,
  ComposerStepSchema,
  composerChecks,
  sameSteps,
  StepConfigSchema,
  stepValuesProblem,
  type ComposerModule,
  type ComposerStep,
} from './composer.js';
import { unavailableModule } from './offerable.js';
import { ModuleRowSchema, type Field, type ModuleRow } from './index.js';

type CheckModule = Pick<ComposerModule, 'code' | 'name' | 'configSchema' | 'creationSchema'>;

const plain: CheckModule = {
  code: 'Plain',
  name: 'Plain',
  configSchema: null,
  creationSchema: null,
};
const listed: CheckModule = {
  code: 'Listed',
  name: 'Listed',
  configSchema: null,
  creationSchema: {
    required: true,
    lists: ['parts_with_quantity'],
    fields: [{ key: 'note', label: 'Note', type: 'text', required: false }],
  },
};
const fielded: CheckModule = {
  code: 'Fielded',
  name: 'Fielded',
  configSchema: { fields: [{ key: 'km', label: 'Odometer', type: 'number', required: true }] },
  creationSchema: {
    required: true,
    lists: [],
    fields: [{ key: 'what', label: 'Work to do', type: 'text', required: false }],
  },
};
const modules = [plain, listed, fielded];

const step = (module: string, change: Partial<ComposerStep> = {}): ComposerStep => ({
  module,
  executorRoles: ['Mechanic'],
  verifierRole: 'Planner',
  isOptional: false,
  options: {},
  details: {},
  ...change,
});

const errors = (steps: ComposerStep[], vehicleInactive = false) =>
  composerChecks({ vehicleInactive, steps, modules })
    .filter((check) => check.level === 'error')
    .map((check) => check.sentence);

describe('TASK-207 step composer checks (REQ-SPK-004, REQ-SPK-017, REQ-REG-004, DEC-159, DEC-160)', () => {
  it('REQ-SPK-017 composerChecks lists the checks in order with ok rows', () => {
    const checks = composerChecks({ vehicleInactive: false, steps: [step('Plain')], modules });
    expect(checks.map((check) => [check.level, check.sentence])).toEqual([
      ['ok', 'Vehicle is not Inactive'],
      ['ok', 'At least one step'],
      ['ok', 'Every step has an executor role'],
      ['ok', 'Every step has its details'],
    ]);
  });

  it('REQ-SPK-013 an Inactive vehicle is an error', () => {
    expect(errors([step('Plain')], true)).toEqual(['This vehicle is Inactive.']);
  });

  it('AC-REG-001 no step is an error "Add at least one step before submitting."', () => {
    expect(errors([])).toEqual(['Add at least one step before submitting.']);
    expect(canSubmit(composerChecks({ vehicleInactive: false, steps: [], modules }))).toBe(false);
  });

  it('AC-SPK-003 a required section with a list and no line is "Step 1 needs its details." even when its field is filled', () => {
    expect(errors([step('Listed', { details: { note: 'filled' } })])).toEqual([
      'Step 1 needs its details.',
    ]);
  });

  it('REQ-SPK-004 a fields-only required section is empty when no field has a value', () => {
    expect(errors([step('Plain'), step('Fielded', { options: { km: 10 } })])).toEqual([
      'Step 2 needs its details.',
    ]);
    expect(
      errors([step('Fielded', { options: { km: 10 }, details: { what: 'Service' } })]),
    ).toEqual([]);
  });

  it('REQ-SPK-004 a required step option without a value: "Step 2 needs Odometer."', () => {
    expect(errors([step('Plain'), step('Fielded', { details: { what: 'x' } })])).toEqual([
      'Step 2 needs Odometer.',
    ]);
  });

  it('DEC-160 a step without an executor role: "Step 1 has no executor role."', () => {
    expect(errors([step('Plain', { executorRoles: [] })])).toEqual([
      'Step 1 has no executor role.',
    ]);
  });

  it('REQ-REG-004 canSubmit ignores warnings', () => {
    expect(
      canSubmit([
        { key: 'a', level: 'ok', sentence: 'a' },
        { key: 'b', level: 'warning', sentence: 'b' },
      ]),
    ).toBe(true);
  });

  it('REQ-SPK-017 a step of a module not in the list has no details to check', () => {
    expect(errors([step('Gone')])).toEqual([]);
  });
});

describe('TASK-207 step values (DEC-159)', () => {
  const fields: Field[] = [
    { key: 'km', label: 'Odometer', type: 'number', required: false },
    { key: 'ok', label: 'Checked', type: 'boolean', required: false },
    { key: 'side', label: 'Side', type: 'select', required: false, options: ['Left', 'Right'] },
    { key: 'note', label: 'Note', type: 'text', required: false },
  ];

  it('DEC-159 stepValuesProblem accepts values of the right type and blanks', () => {
    expect(stepValuesProblem(fields, { km: 12.5, ok: true, side: 'Left', note: '' })).toBeNull();
    expect(stepValuesProblem(fields, { km: '' })).toBeNull();
  });

  it.each([
    [{ wheel: 'x' }, 'wheel is not a field of this step.'],
    [{ km: 'abc' }, 'Odometer must be a number.'],
    [{ km: Number.POSITIVE_INFINITY }, 'Odometer must be a number.'],
    [{ ok: 'yes' }, 'Checked must be yes or no.'],
    [{ side: 'Up' }, 'Side must be one of Left, Right.'],
    [{ note: 3 }, 'Note must be text.'],
  ])('DEC-159 stepValuesProblem refuses %j', (values, sentence) => {
    expect(stepValuesProblem(fields, values)).toBe(sentence);
  });

  it('DEC-159 StepConfigSchema reads {} as empty options and details', () => {
    expect(StepConfigSchema.parse({})).toEqual({ options: {}, details: {} });
  });

  it('DEC-160 ComposerStepSchema allows no executor role at save and refuses a repeated one', () => {
    expect(ComposerStepSchema.safeParse(step('Plain', { executorRoles: [] })).success).toBe(true);
    expect(
      ComposerStepSchema.safeParse(step('Plain', { executorRoles: ['Mechanic', 'Mechanic'] }))
        .success,
    ).toBe(false);
    expect(
      ComposerStepSchema.safeParse(step('Plain', { verifierRole: 'Mechanic' as 'Planner' }))
        .success,
    ).toBe(false);
  });

  it('DEC-160 sameSteps ignores the order of roles and blank values, not the order of steps', () => {
    const a = [step('Plain', { executorRoles: ['Mechanic', 'Field_Coordinator'] }), step('Listed')];
    const first = step('Plain', {
      executorRoles: ['Field_Coordinator', 'Mechanic'],
      details: { note: '' },
    });
    const second = step('Listed');
    expect(sameSteps(a, [first, second])).toBe(true);
    expect(sameSteps(a, [second, first])).toBe(false);
    expect(sameSteps(a, [first])).toBe(false);
    expect(sameSteps([step('Plain')], [step('Plain', { isOptional: true })])).toBe(false);
    expect(
      sameSteps(
        [step('Plain', { details: { a: '1', b: 2 } })],
        [step('Plain', { details: { b: 2, a: '1' } })],
      ),
    ).toBe(true);
  });
});

describe('TASK-207 offerable module (REQ-REG-005, DEC-160)', () => {
  const rows = [
    { code: 'On', isActive: true },
    { code: 'Off', isActive: false },
    { code: 'Codeless', isActive: true },
  ];
  const isImplemented = (code: string) => code !== 'Codeless';

  it.each([
    [['On'], null],
    [['On', 'Missing'], 'missing'],
    [['Off'], 'unavailable'],
    [['Codeless'], 'unavailable'],
  ] as const)('REQ-REG-005 unavailableModule(%j) is %s', (codes, answer) => {
    expect(unavailableModule(rows, codes, isImplemented)).toBe(answer);
  });
});

describe('TASK-207 registry row rules (DEC-159, DEC-160)', () => {
  const row: ModuleRow = {
    code: 'Dummy',
    name: 'Dummy step',
    uiComponent: 'DummyStep',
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
  };
  const field = (key: string, change: Partial<Field> = {}): Field => ({
    key,
    label: key,
    type: 'text',
    required: false,
    ...change,
  });

  it('DEC-159 the row takes a kit icon name or null', () => {
    expect(ModuleRowSchema.safeParse({ ...row, icon: 'box' }).success).toBe(true);
    expect(ModuleRowSchema.safeParse({ ...row, icon: 'Box Icon' }).success).toBe(false);
  });

  it('DEC-160 the row refuses a repeated field key and a select without options', () => {
    expect(
      ModuleRowSchema.safeParse({ ...row, configSchema: { fields: [field('a'), field('a')] } })
        .success,
    ).toBe(false);
    expect(
      ModuleRowSchema.safeParse({
        ...row,
        creationSchema: { required: false, lists: [], fields: [field('s', { type: 'select' })] },
      }).success,
    ).toBe(false);
  });
});
