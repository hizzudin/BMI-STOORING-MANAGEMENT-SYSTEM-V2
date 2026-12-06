import { describe, expect, it } from 'vitest';
import { nextPresetVersion, startFromPreset } from './presets.js';

const step = (module: string, sequenceNo: number) => ({
  module,
  executorRoles: ['Mechanic' as const],
  verifierRole: 'Planner' as const,
  isOptional: false,
  options: {},
  details: { note: `step ${sequenceNo}` },
  sequenceNo,
});

const modules = [
  { code: 'Stock', name: 'Stock', offered: true },
  { code: 'Purchase', name: 'Part Purchase', offered: false },
];

describe('REQ-REG-005 DEC-162 Start from preset', () => {
  it('copies the steps in order without their numbers', () => {
    const result = startFromPreset({ steps: [step('Stock', 2), step('Stock', 1)] }, modules);
    expect(result.steps.map((s) => s.details.note)).toEqual(['step 1', 'step 2']);
    expect(result.steps[0]).not.toHaveProperty('sequenceNo');
    expect(result.leftOut).toEqual([]);
  });

  it('leaves out a step whose module is no longer offered and names it', () => {
    const result = startFromPreset(
      { steps: [step('Stock', 1), step('Purchase', 2), step('Gone', 3)] },
      modules,
    );
    expect(result.steps).toHaveLength(1);
    expect(result.leftOut).toEqual([
      { stepNo: 2, name: 'Part Purchase' },
      { stepNo: 3, name: 'Gone' },
    ]);
  });
});

describe('REQ-REG-003 DEC-162 the version Save preset makes', () => {
  const presets = [
    { name: 'PM-1', version: 3 },
    { name: 'Body', version: 1 },
  ];
  it('is 1 for a new name and newest + 1 for a name matched regardless of case', () => {
    expect(nextPresetVersion(presets, 'PM-2')).toBe(1);
    expect(nextPresetVersion(presets, '  pm-1 ')).toBe(4);
  });
});
