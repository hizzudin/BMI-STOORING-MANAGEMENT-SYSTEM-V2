import { describe, expect, it } from 'vitest';
import {
  CompletionSectionSchema,
  CreationSchemaSchema,
  ModuleNameSchema,
  ModuleOrderRequestSchema,
  ModuleRenameRequestSchema,
  ModuleRowSchema,
  ModuleStatusChangeRequestSchema,
  ScopeRulesSchema,
  type ModuleRow,
} from './index.js';

const dummy: ModuleRow = {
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

describe('TASK-203 registry row shapes (REQ-REG-006, DEC-149)', () => {
  it('REQ-REG-006 ModuleRowSchema accepts the dummy row', () => {
    expect(ModuleRowSchema.parse(dummy)).toEqual(dummy);
  });

  it.each([
    ['a lower-case code', { code: 'stock' }],
    ['a one-letter code', { code: 'A' }],
    ['no executor role', { executorRoles: [] }],
    ['an unknown cost kind', { costKind: 'Fuel' }],
  ])('REQ-REG-006 ModuleRowSchema refuses %s', (_label, change) => {
    expect(ModuleRowSchema.safeParse({ ...dummy, ...change }).success).toBe(false);
  });

  it('REQ-REG-006 DEC-149 scope rules stay an empty strict object until TASK-306', () => {
    expect(ScopeRulesSchema.safeParse({}).success).toBe(true);
    expect(ScopeRulesSchema.safeParse({ vehicle: 'write' }).success).toBe(false);
  });

  it('REQ-REG-006 DEC-172 a completion section holds up to 20 label/value rows', () => {
    const section = { rows: [{ label: 'Parts', value: 'Oil filter × 1' }] };
    expect(CompletionSectionSchema.parse(section)).toEqual(section);
    expect(
      CompletionSectionSchema.safeParse({
        rows: Array.from({ length: 20 }, (_, i) => ({ label: `Row ${i}`, value: 'v' })),
      }).success,
    ).toBe(true);
    expect(
      CompletionSectionSchema.safeParse({
        rows: Array.from({ length: 21 }, (_, i) => ({ label: `Row ${i}`, value: 'v' })),
      }).success,
    ).toBe(false);
    expect(CompletionSectionSchema.safeParse({ rows: [{ label: ' ', value: 'v' }] }).success).toBe(
      false,
    );
    expect(CompletionSectionSchema.safeParse({ rows: 'nope' }).success).toBe(false);
  });

  it('REQ-REG-006 a creation section names the lists of the 4.3 contract table', () => {
    const stock = {
      required: true,
      lists: ['parts_with_quantity', 'tyre_sizes_with_quantity'],
      fields: [],
    };
    expect(CreationSchemaSchema.parse(stock)).toEqual(stock);
    expect(CreationSchemaSchema.safeParse({ ...stock, lists: ['tyres'] }).success).toBe(false);
  });

  it('REQ-REG-005 a deactivate or activate needs a reason of 1 to 500 characters', () => {
    const blank = ModuleStatusChangeRequestSchema.safeParse({ reason: '  ' });
    expect(blank.success).toBe(false);
    expect(blank.error?.issues[0]?.message).toBe('Give a reason.');
    expect(ModuleStatusChangeRequestSchema.safeParse({ reason: 'x'.repeat(501) }).success).toBe(
      false,
    );
    expect(ModuleStatusChangeRequestSchema.parse({ reason: ' Replaced ' })).toEqual({
      reason: 'Replaced',
    });
  });
});

describe('REQ-REG-008 DEC-150 the name and order requests', () => {
  it('REQ-REG-008 a module name is trimmed and 1 to 100 characters', () => {
    expect(ModuleNameSchema.parse('  Stock  ')).toBe('Stock');
    expect(ModuleNameSchema.safeParse('   ').success).toBe(false);
    expect(ModuleNameSchema.safeParse('x'.repeat(101)).success).toBe(false);
    expect(ModuleNameSchema.safeParse('x'.repeat(100)).success).toBe(true);
  });

  it('REQ-REG-008 a rename carries the version it was read at', () => {
    expect(ModuleRenameRequestSchema.parse({ name: ' Gudang ', version: 2 })).toEqual({
      name: 'Gudang',
      version: 2,
    });
    expect(ModuleRenameRequestSchema.safeParse({ name: 'Gudang', version: 0 }).success).toBe(false);
  });

  it('REQ-REG-008 an order lists at least one module with its version', () => {
    expect(ModuleOrderRequestSchema.safeParse({ items: [] }).success).toBe(false);
    expect(
      ModuleOrderRequestSchema.parse({ items: [{ code: 'Stock', version: 1 }] }).items,
    ).toHaveLength(1);
  });
});
