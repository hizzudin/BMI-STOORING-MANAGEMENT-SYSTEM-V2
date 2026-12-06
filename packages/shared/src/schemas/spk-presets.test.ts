import { describe, expect, it } from 'vitest';
import {
  PresetNameSchema,
  SpkPresetListResponseSchema,
  SpkPresetRenameRequestSchema,
  SpkPresetRequestSchema,
} from './spk-presets.js';

const step = {
  module: 'Dummy',
  executorRoles: ['Mechanic'],
  verifierRole: 'Planner',
  isOptional: false,
  options: {},
  details: {},
};

const valid = { name: 'PM-1', category: 'PM', requiresDowntime: true, steps: [step] };

describe('REQ-REG-003 DEC-162 a preset request', () => {
  it('takes a name, a category, the workshop flag and 1 to 50 steps', () => {
    expect(SpkPresetRequestSchema.parse(valid)).toEqual(valid);
    expect(
      SpkPresetRequestSchema.safeParse({ ...valid, steps: Array(50).fill(step) }).success,
    ).toBe(true);
  });

  it('refuses no step, 51 steps and no category, with their sentences', () => {
    const none = SpkPresetRequestSchema.safeParse({ ...valid, steps: [] });
    expect(none.error?.issues[0]?.message).toBe('Add at least one step before saving a preset.');
    expect(
      SpkPresetRequestSchema.safeParse({ ...valid, steps: Array(51).fill(step) }).success,
    ).toBe(false);
    const noCategory = SpkPresetRequestSchema.safeParse({ ...valid, category: undefined });
    expect(noCategory.error?.issues[0]?.message).toBe('Choose a category before saving a preset.');
  });

  it('DEC-163 accepts a step with no executor role, as Save draft does', () => {
    const parsed = SpkPresetRequestSchema.parse({
      ...valid,
      steps: [{ ...step, executorRoles: [] }],
    });
    expect(parsed.steps[0]?.executorRoles).toEqual([]);
  });

  it('trims the name and refuses a blank or over-long one', () => {
    expect(PresetNameSchema.parse('  PM-1 ')).toBe('PM-1');
    expect(PresetNameSchema.safeParse('  ').error?.issues[0]?.message).toBe('Enter a preset name.');
    expect(PresetNameSchema.safeParse('x'.repeat(101)).error?.issues[0]?.message).toBe(
      'A preset name has at most 100 characters.',
    );
  });
});

describe('DEC-163 rename carries the name the panel shows (NFR-03)', () => {
  it('needs both the new and the current name', () => {
    expect(SpkPresetRenameRequestSchema.parse({ name: ' PM-2 ', currentName: 'PM-1' })).toEqual({
      name: 'PM-2',
      currentName: 'PM-1',
    });
    expect(SpkPresetRenameRequestSchema.safeParse({ name: 'PM-2' }).success).toBe(false);
  });
});

describe('REQ-REG-003 the preset list', () => {
  it('carries the page actions create and compose', () => {
    const parsed = SpkPresetListResponseSchema.parse({
      presets: [
        {
          id: 3,
          name: 'PM-1',
          category: 'PM',
          requiresDowntime: true,
          version: 2,
          status: 'Active',
          steps: [{ ...step, sequenceNo: 1 }],
          usedBy: [{ kind: 'Document type', id: 4, name: 'KIR' }],
          allowedActions: ['rename', 'deactivate'],
        },
      ],
      allowedActions: ['create', 'compose'],
    });
    expect(parsed.presets[0]?.steps[0]?.sequenceNo).toBe(1);
  });
});
