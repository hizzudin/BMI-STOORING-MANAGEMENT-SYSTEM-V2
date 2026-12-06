import { describe, expect, it } from 'vitest';
import { SpkPresetSchema } from './spk-presets.js';
import {
  PmPackageCodeSchema,
  PmPackageNameSchema,
  PmPackageRequestSchema,
  PmPackageStatusRequestSchema,
  PmPackageUpdateRequestSchema,
  PmTaskSchema,
  pmIntervalProblem,
} from './pm-packages.js';

const request = {
  code: ' PM-1 ',
  name: ' TH 10.000 km ',
  vehicleClassId: 4,
  intervalKm: 10000,
  intervalDays: 180,
  tasks: ['Engine oil and filter', ' Diesel filter '],
};

const issue = (
  schema: { safeParse: (value: unknown) => { error?: { issues: { message: string }[] } } },
  body: unknown,
) => schema.safeParse(body).error?.issues[0]?.message;

describe('REQ-REG-007 DEC-164 a PM package code', () => {
  it('is trimmed, 1 to 20 characters, and allows lowercase, spaces, hyphens and underscores', () => {
    expect(PmPackageCodeSchema.parse(' PM-1 ')).toBe('PM-1');
    expect(PmPackageCodeSchema.parse('pm-hilux 2')).toBe('pm-hilux 2');
    expect(PmPackageCodeSchema.parse('PM_TRAILER')).toBe('PM_TRAILER');
    expect(issue(PmPackageCodeSchema, '')).toBe('Enter a package code.');
    expect(issue(PmPackageCodeSchema, 'P'.repeat(21))).toBe(
      'A package code has at most 20 characters.',
    );
  });

  it('DEC-164 refuses punctuation only, so a code always names something', () => {
    expect(issue(PmPackageCodeSchema, '---')).toBe(
      'Use letters, digits, spaces, hyphens or underscores in the package code.',
    );
    expect(issue(PmPackageCodeSchema, 'PM/1')).toBe(
      'Use letters, digits, spaces, hyphens or underscores in the package code.',
    );
  });
});

describe('REQ-REG-007 DEC-164 the package fields and tasks', () => {
  it('trims the name and refuses an empty or a long one', () => {
    expect(PmPackageNameSchema.parse(' TH 20.000 km ')).toBe('TH 20.000 km');
    expect(issue(PmPackageNameSchema, '')).toBe('Enter a package name.');
    expect(issue(PmPackageNameSchema, 'n'.repeat(101))).toBe(
      'A package name has at most 100 characters.',
    );
  });

  it('trims a task, refuses an empty line and a task over 200 characters', () => {
    expect(PmTaskSchema.parse(' Engine oil ')).toBe('Engine oil');
    expect(issue(PmTaskSchema, '  ')).toBe('Enter the task or remove the line.');
    expect(issue(PmTaskSchema, 't'.repeat(201))).toBe('A task has at most 200 characters.');
  });

  it('takes 1 to 50 tasks and defaults the preset to None', () => {
    expect(PmPackageRequestSchema.parse(request)).toMatchObject({
      code: 'PM-1',
      name: 'TH 10.000 km',
      intervalKm: 10000,
      intervalDays: 180,
      presetId: null,
      tasks: ['Engine oil and filter', 'Diesel filter'],
    });
    expect(issue(PmPackageRequestSchema, { ...request, tasks: [] })).toBe('Add at least one task.');
    expect(issue(PmPackageRequestSchema, { ...request, tasks: Array(51).fill('x') })).toBe(
      'A package has at most 50 tasks.',
    );
    expect(
      PmPackageRequestSchema.parse({ ...request, intervalKm: null, presetId: 7 }),
    ).toMatchObject({ intervalKm: null, presetId: 7 });
  });

  it('needs a class and whole positive intervals at the schema level', () => {
    const { vehicleClassId: _class, ...withoutClass } = request;
    expect(issue(PmPackageRequestSchema, withoutClass)).toBe(
      'Choose the vehicle class from the list.',
    );
    expect(issue(PmPackageRequestSchema, { ...request, intervalDays: 0 })).toBe(
      'The interval in days must be above 0.',
    );
    expect(issue(PmPackageRequestSchema, { ...request, intervalKm: 0 })).toBe(
      'The interval in km must be above 0.',
    );
  });
});

describe('DEC-164 DEC-165 the interval rule follows the class', () => {
  it('a Towed class uses days only', () => {
    expect(pmIntervalProblem('Towed', 10000, 90)).toBe('A Towed class uses days only.');
    expect(pmIntervalProblem('Towed', null, 90)).toBeNull();
  });

  it('a Powered class needs both intervals', () => {
    expect(pmIntervalProblem('Powered', null, 180)).toBe('Enter the interval in km.');
    expect(pmIntervalProblem('Powered', 10000, 180)).toBeNull();
    expect(pmIntervalProblem('Powered', 10000, null)).toBe('Enter the interval in days.');
  });

  it('refuses zero and negative intervals', () => {
    expect(pmIntervalProblem('Powered', 0, 180)).toBe('The interval in km must be above 0.');
    expect(pmIntervalProblem('Powered', 10000, 0)).toBe('The interval in days must be above 0.');
    expect(pmIntervalProblem('Towed', null, -1)).toBe('The interval in days must be above 0.');
  });
});

describe('DEC-165 an edit and a status change carry the version', () => {
  const edit = {
    code: 'PM-1',
    name: 'TH 10.000 km',
    intervalKm: 10000,
    intervalDays: 180,
    tasks: ['Engine oil'],
    version: 3,
  };

  it('leaves an absent presetId undefined, so the stored value is kept, and takes null to clear it', () => {
    const absent = PmPackageUpdateRequestSchema.parse(edit);
    expect(absent).not.toHaveProperty('presetId');
    expect(PmPackageUpdateRequestSchema.parse({ ...edit, presetId: null }).presetId).toBeNull();
    expect(PmPackageUpdateRequestSchema.parse({ ...edit, presetId: 9 }).presetId).toBe(9);
  });

  it('refuses a missing version', () => {
    const { version: _version, ...withoutVersion } = edit;
    expect(issue(PmPackageUpdateRequestSchema, withoutVersion)).toBe(
      'Reload the package before saving it again.',
    );
    expect(issue(PmPackageStatusRequestSchema, {})).toBe(
      'Reload the package before saving it again.',
    );
  });
});

describe('DEC-165 a preset is used by a PM package', () => {
  it('SpkPresetSchema accepts the PM package kind', () => {
    const preset = SpkPresetSchema.parse({
      id: 4,
      name: 'TH-20K',
      category: 'PM',
      requiresDowntime: true,
      version: 4,
      status: 'Active',
      steps: [
        {
          module: 'Dummy',
          executorRoles: ['Mechanic'],
          verifierRole: 'Planner',
          isOptional: false,
          options: {},
          details: {},
          sequenceNo: 1,
        },
      ],
      usedBy: [{ kind: 'PM package', id: 2, name: 'TH 20.000 km' }],
      allowedActions: ['rename', 'deactivate'],
    });
    expect(preset.usedBy[0]?.kind).toBe('PM package');
  });
});
