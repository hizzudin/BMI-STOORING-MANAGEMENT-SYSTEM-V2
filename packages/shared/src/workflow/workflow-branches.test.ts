import { describe, expect, it } from 'vitest';
import {
  conditionFieldKeys,
  evaluateCondition,
  readinessLevels,
  validateCondition,
  validateDag,
  type ConditionExpr,
  type ConditionField,
  type ConditionFieldRegistry,
  type DagEdge,
  type FieldValue,
  type FieldValues,
  type GraphNode,
} from '../index.js';

// TASK-318: branch-level coverage for the condition grammar/evaluator and DAG validation edges.
// The AC-titled suite in workflow.test.ts proves the rule outcomes; this suite drives every
// literal type, operator and malformed plan shape through the same pure functions.

const fields: ConditionField[] = [
  { key: 't', label: 'Text', type: 'text', provider: 'spk' },
  { key: 'e', label: 'Enum', type: 'enum', enumValues: ['A', 'B'], provider: 'spk' },
  { key: 'e0', label: 'Empty enum', type: 'enum', provider: 'spk' },
  { key: 'b', label: 'Bool', type: 'boolean', provider: 'spk' },
  { key: 'i', label: 'Int', type: 'integer', provider: 'spk' },
  { key: 'n', label: 'Num', type: 'number', provider: 'spk' },
  { key: 'm', label: 'Money', type: 'money', provider: 'spk' },
  { key: 'q', label: 'Qty', type: 'quantity', provider: 'spk' },
  { key: 'd', label: 'Date', type: 'date', provider: 'spk' },
  { key: 'dt', label: 'DateTime', type: 'datetime', provider: 'spk' },
];
const registry: ConditionFieldRegistry = {
  list: () => fields,
  resolve: (key) => fields.find((field) => field.key === key),
};
const messages = (expr: unknown) =>
  validateCondition(expr as ConditionExpr, registry).map((violation) => violation.message);
const vals = (entries: Record<string, string | number | boolean>): FieldValues =>
  new Map(
    Object.entries(entries).map(([key, value]) => {
      const field = registry.resolve(key);
      if (!field) throw new Error(`Unknown test field ${key}`);
      return [key, { type: field.type, value }];
    }),
  );
const rawValues = (entries: [string, FieldValue][]) => new Map(entries);

const step = (
  key: string,
  extra: Partial<GraphNode> & Record<string, unknown> = {},
): GraphNode => ({ key, kind: 'Step', ...extra });
const gateway = (key: string, gatewayKind: NonNullable<GraphNode['gatewayKind']>): GraphNode => ({
  key,
  kind: 'Gateway',
  gatewayKind,
});
const edge = (fromKey: string, toKey: string, extra: Partial<DagEdge> = {}): DagEdge => ({
  fromKey,
  toKey,
  branchKey: null,
  condition: null,
  isDefault: false,
  ...extra,
});
const codes = (nodes: GraphNode[], edges: DagEdge[]) =>
  validateDag(nodes, edges).violations.map((violation) => violation.code);

describe('workflow condition literal and operator branches', () => {
  it('AC-ENG-031 validates every scalar field type, invalid literal and ordered operator', () => {
    expect(messages({ field: 't', op: 'eq', value: 'ok' })).toEqual([]);
    expect(messages({ field: 't', op: 'eq', value: 3 })).toEqual(['Text must be text.']);
    expect(messages({ field: 'e', op: 'eq', value: 'A' })).toEqual([]);
    expect(messages({ field: 'e', op: 'eq', value: 'C' })).toEqual(['Enum must be one of A, B.']);
    expect(messages({ field: 'e0', op: 'eq', value: 'A' })).toEqual([
      'Empty enum must be one of .',
    ]);
    expect(messages({ field: 'b', op: 'eq', value: true })).toEqual([]);
    expect(messages({ field: 'b', op: 'eq', value: 'true' })).toEqual(['Bool must be yes or no.']);
    expect(messages({ field: 'i', op: 'eq', value: 1 })).toEqual([]);
    expect(messages({ field: 'i', op: 'eq', value: 1.5 })).toEqual(['Int must be a whole number.']);
    expect(messages({ field: 'i', op: 'eq', value: '1' })).toEqual(['Int must be a whole number.']);
    expect(messages({ field: 'n', op: 'eq', value: 1.5 })).toEqual([]);
    expect(messages({ field: 'm', op: 'eq', value: '10.00' })).toEqual([]);
    expect(messages({ field: 'm', op: 'eq', value: 10 })).toEqual([
      'Money must be a decimal value.',
    ]);
    expect(messages({ field: 'm', op: 'eq', value: true })).toEqual([
      'Money must be a decimal value.',
    ]);
    expect(messages({ field: 'm', op: 'eq', value: 'abc' })).toEqual([
      'Money must be a decimal value.',
    ]);
    expect(messages({ field: 'q', op: 'eq', value: '1.5' })).toEqual([]);
    expect(messages({ field: 'q', op: 'eq', value: 2 })).toEqual(['Qty must be a decimal value.']);
    expect(messages({ field: 'q', op: 'eq', value: 'abc' })).toEqual([
      'Qty must be a decimal value.',
    ]);
    expect(messages({ field: 'd', op: 'eq', value: '2026-02-28' })).toEqual([]);
    expect(messages({ field: 'd', op: 'eq', value: 5 })).toEqual([
      'Date must be a date as YYYY-MM-DD.',
    ]);
    expect(messages({ field: 'd', op: 'eq', value: '2026-02-30' })).toEqual([
      'Date must be a date as YYYY-MM-DD.',
    ]);
    expect(messages({ field: 'd', op: 'eq', value: '2026-2-1' })).toEqual([
      'Date must be a date as YYYY-MM-DD.',
    ]);
    expect(messages({ field: 'dt', op: 'eq', value: '2026-12-20T10:00' })).toEqual([
      'DateTime must be an ISO date-time.',
    ]);
    expect(messages({ field: 'dt', op: 'eq', value: '2026-12-20T10:00:00Z' })).toEqual([]);
    expect(messages({ field: 'dt', op: 'eq', value: '2026-02-30T10:00:00Z' })).toEqual([
      'DateTime must be an ISO date-time.',
    ]);
    expect(messages({ field: 'dt', op: 'eq', value: 5 })).toEqual([
      'DateTime must be an ISO date-time.',
    ]);
    expect(messages({ field: 'dt', op: 'eq', value: 'not-date' })).toEqual([
      'DateTime must be an ISO date-time.',
    ]);
    expect(messages({ field: 'i', op: 'gt', value: 2 })).toEqual([]);
    expect(messages({ field: 't', op: 'in', value: ['a'] })).toEqual([]);
    expect(messages({ field: 't', op: 'gt', value: 'a' })).toEqual([
      'Text cannot be compared with gt.',
    ]);
    expect(messages({ field: 'd', op: 'lte', value: '2026-01-01' })).toEqual([]);
  });

  it('AC-ENG-031 walks all/any/not, rejects unknown fields and checks list-vs-scalar arity', () => {
    expect(messages({ field: 'missing', op: 'eq', value: 'x' })).toEqual([
      'Unknown condition field missing.',
    ]);
    expect(messages({ field: 't', op: 'eq', value: ['a'] })).toEqual(['Text needs one value.']);
    expect(messages({ field: 't', op: 'in', value: 'a' })).toEqual(['Text needs a list.']);
    expect(
      messages({
        all: [
          { field: 't', op: 'eq', value: 3 },
          { any: [{ not: { field: 'b', op: 'eq', value: 'yes' } }] },
        ],
      }),
    ).toEqual(['Text must be text.', 'Bool must be yes or no.']);
    expect(messages({ not: { field: 'missing', op: 'eq', value: 'x' } })).toEqual([
      'Unknown condition field missing.',
    ]);
    expect(
      messages({
        any: [
          { field: 'i', op: 'in', value: [1, 2] },
          { field: 't', op: 'eq', value: 'x' },
        ],
      }),
    ).toEqual([]);
  });

  it('AC-ENG-020 evaluates equality, membership and ordered operators on every literal type', () => {
    expect(evaluateCondition({ field: 't', op: 'eq', value: 'ok' }, vals({ t: 'ok' }))).toBe(
      'true',
    );
    expect(evaluateCondition({ field: 't', op: 'eq', value: 'no' }, vals({ t: 'ok' }))).toBe(
      'false',
    );
    expect(evaluateCondition({ field: 't', op: 'ne', value: 'no' }, vals({ t: 'ok' }))).toBe(
      'true',
    );
    expect(evaluateCondition({ field: 't', op: 'ne', value: 'ok' }, vals({ t: 'ok' }))).toBe(
      'false',
    );
    expect(evaluateCondition({ field: 'e', op: 'in', value: ['A', 'B'] }, vals({ e: 'A' }))).toBe(
      'true',
    );
    expect(evaluateCondition({ field: 'e', op: 'in', value: ['B'] }, vals({ e: 'A' }))).toBe(
      'false',
    );
    expect(evaluateCondition({ field: 'e', op: 'not_in', value: ['B'] }, vals({ e: 'A' }))).toBe(
      'true',
    );
    expect(evaluateCondition({ field: 'e', op: 'not_in', value: ['A'] }, vals({ e: 'A' }))).toBe(
      'false',
    );
    expect(
      evaluateCondition(
        { field: 'e', op: 'in', value: 'A' } as unknown as ConditionExpr,
        vals({ e: 'A' }),
      ),
    ).toBe('unknown');
    expect(
      evaluateCondition(
        { field: 'e', op: 'eq', value: ['A'] } as unknown as ConditionExpr,
        vals({ e: 'A' }),
      ),
    ).toBe('unknown');
    for (const [literal, expected] of [
      [2, { gt: 'true', gte: 'true', lt: 'false', lte: 'false' }],
      [3, { gt: 'false', gte: 'true', lt: 'false', lte: 'true' }],
      [4, { gt: 'false', gte: 'false', lt: 'true', lte: 'true' }],
    ] as const) {
      for (const op of ['gt', 'gte', 'lt', 'lte'] as const) {
        expect(evaluateCondition({ field: 'i', op, value: literal }, vals({ i: 3 }))).toBe(
          expected[op],
        );
      }
    }
    expect(evaluateCondition({ field: 't', op: 'gt', value: 'aa' }, vals({ t: 'ok' }))).toBe(
      'true',
    );
    expect(evaluateCondition({ field: 't', op: 'lt', value: 'zz' }, vals({ t: 'ok' }))).toBe(
      'true',
    );
    expect(
      evaluateCondition(
        { field: 'dt', op: 'eq', value: '2026-12-20T00:00:00.000Z' },
        vals({ dt: '2026-12-20T00:00:00Z' }),
      ),
    ).toBe('true');
    expect(
      evaluateCondition(
        { field: 'dt', op: 'eq', value: '2026-12-19T00:00:00.000Z' },
        vals({ dt: '2026-12-20T00:00:00Z' }),
      ),
    ).toBe('false');
    expect(
      evaluateCondition(
        { field: 'dt', op: 'gt', value: '2026-12-19T00:00:00.000Z' },
        vals({ dt: '2026-12-20T00:00:00Z' }),
      ),
    ).toBe('true');
    expect(
      evaluateCondition(
        { field: 'dt', op: 'ne', value: '2026-12-19T00:00:00.000Z' },
        vals({ dt: '2026-12-20T00:00' }),
      ),
    ).toBe('unknown');
    expect(
      evaluateCondition(
        { field: 'd', op: 'ne', value: '2026-12-19' },
        vals({ d: '2026-02-30' }),
      ),
    ).toBe('unknown');
    expect(
      evaluateCondition(
        { field: 'dt', op: 'gt', value: '2026-12-19T00:00:00.000Z' },
        vals({ dt: 'invalid' }),
      ),
    ).toBe('unknown');
    expect(evaluateCondition({ field: 'm', op: 'gt', value: '9.99' }, vals({ m: '10.00' }))).toBe(
      'true',
    );
    expect(evaluateCondition({ field: 'q', op: 'lte', value: '1.0' }, vals({ q: '1.00' }))).toBe(
      'true',
    );
    expect(evaluateCondition({ field: 'q', op: 'gt', value: '2.0' }, vals({ q: '1.00' }))).toBe(
      'false',
    );
    expect(evaluateCondition({ field: 'i', op: 'gt', value: '2' }, vals({ i: 3 }))).toBe('unknown');
    expect(
      evaluateCondition(
        { field: 'm', op: 'eq', value: 'x' },
        rawValues([['m', { type: 'money', value: 'bad' }]]),
      ),
    ).toBe('unknown');
    const badMoney = rawValues([['m', { type: 'money', value: 'bad' }]]);
    expect(evaluateCondition({ field: 'm', op: 'gt', value: '1.00' }, badMoney)).toBe('unknown');
    expect(evaluateCondition({ field: 'm', op: 'ne', value: '1.00' }, badMoney)).toBe('unknown');
    expect(evaluateCondition({ field: 'm', op: 'not_in', value: ['1.00'] }, badMoney)).toBe(
      'unknown',
    );
    for (const [op, expected] of [
      ['gt', 'false'],
      ['gte', 'true'],
      ['lt', 'false'],
      ['lte', 'true'],
    ] as const) {
      expect(
        evaluateCondition({ field: 'd', op, value: '2026-12-20' }, vals({ d: '2026-12-20' })),
      ).toBe(expected);
    }
  });

  it('AC-020/AC-025 treats missing, incompatible and malformed snapshots as unknown and evaluates boolean combinators', () => {
    expect(evaluateCondition({ field: 't', op: 'eq', value: 'a' }, vals({}))).toBe('unknown');
    expect(
      evaluateCondition(
        { field: 't', op: 'eq', value: 'a' },
        rawValues([['t', { type: 'integer', value: 1 }]]),
        registry,
      ),
    ).toBe('unknown');
    expect(
      evaluateCondition(
        { field: 't', op: 'eq', value: 'a' },
        rawValues([['t', { type: 'text', value: 1 }]]),
        registry,
      ),
    ).toBe('unknown');
    const truth: ConditionExpr = { field: 't', op: 'eq', value: 'a' };
    const missing: ConditionExpr = { field: 'missing', op: 'eq', value: 'x' };
    expect(evaluateCondition({ not: truth }, vals({ t: 'a' }))).toBe('false');
    expect(evaluateCondition({ not: truth }, vals({ t: 'b' }))).toBe('true');
    expect(
      evaluateCondition(
        { all: [truth, { field: 'i', op: 'eq', value: 1 }] },
        vals({ t: 'a', i: 1 }),
      ),
    ).toBe('true');
    expect(evaluateCondition({ all: [truth, missing] }, vals({ t: 'b' }))).toBe('false');
    expect(evaluateCondition({ all: [truth, missing] }, vals({ t: 'a' }))).toBe('unknown');
    expect(evaluateCondition({ any: [truth, missing] }, vals({ t: 'a' }))).toBe('true');
    expect(evaluateCondition({ any: [truth, missing] }, vals({ t: 'b' }))).toBe('unknown');
    expect(evaluateCondition({ any: [truth] }, vals({ t: 'b' }))).toBe('false');
    expect(conditionFieldKeys(truth)).toEqual(['t']);
    expect(conditionFieldKeys({ not: truth })).toEqual(['t']);
    expect(
      conditionFieldKeys({ all: [truth, { any: [{ field: 'i', op: 'eq', value: 1 }] }] }),
    ).toEqual(['t', 'i']);
  });
});

describe('workflow graph validation branches', () => {
  it('AC-ENG-011 reports duplicate nodes, both endpoint kind mismatches and cycle in readiness', () => {
    expect(codes([step('a'), step('a')], [])).toContain('DUPLICATE_NODE');
    expect(
      codes([step('Step:1'), gateway('Step:2', 'And_Split')], [edge('Step:1', 'Step:2')]),
    ).toContain('KIND_MISMATCH');
    expect(() =>
      readinessLevels({ nodes: [step('a'), step('b')], edges: [edge('a', 'b'), edge('b', 'a')] }),
    ).toThrow('acyclic');
    expect(Object.fromEntries(readinessLevels({ nodes: [step('a')], edges: [] }))).toEqual({
      a: 0,
    });
  });

  it('AC-ENG-013 reports invalid gateway/step mode fields and accepts every gateway kind with valid arity', () => {
    expect(codes([step('a'), { key: 'g', kind: 'Gateway' }], [edge('a', 'g')])).toContain(
      'INVALID_MODE',
    );
    expect(
      codes([step('a'), { ...gateway('g', 'And_Join'), joinMode: 'AND' }], [edge('a', 'g')]),
    ).toContain('INVALID_MODE');
    expect(
      codes(
        [step('a'), { ...gateway('g', 'And_Join'), nextUnlock: 'On_Submit' }],
        [edge('a', 'g')],
      ),
    ).toContain('INVALID_NEXT_UNLOCK');
    expect(
      codes(
        [step('a'), { ...gateway('g', 'And_Join'), splitDeciderRole: 'Planner' }],
        [edge('a', 'g')],
      ),
    ).toContain('INVALID_SPLIT_CONFIG');
    expect(
      codes(
        [step('a'), { ...gateway('g', 'And_Join'), splitDefaultBranchKey: 'x' }],
        [edge('a', 'g')],
      ),
    ).toContain('INVALID_SPLIT_CONFIG');
    expect(codes([step('a'), gateway('g', 'Xor_Join')], [edge('a', 'g')])).toContain(
      'GATEWAY_ARITY',
    );
    for (const kind of ['And_Split', 'Xor_Split', 'Or_Split'] as const) {
      const result = codes(
        [step('in'), gateway('g', kind), step('a'), step('b')],
        [edge('in', 'g'), edge('g', 'a', { branchKey: 'a' }), edge('g', 'b', { branchKey: 'b' })],
      );
      expect(result).not.toContain('GATEWAY_ARITY');
    }
    for (const kind of ['And_Join', 'Xor_Join', 'Or_Join'] as const) {
      const result = codes(
        [step('a'), step('b'), gateway('g', kind), step('out')],
        [edge('a', 'g'), edge('b', 'g'), edge('g', 'out')],
      );
      expect(result).not.toContain('GATEWAY_ARITY');
    }
    expect(
      codes(
        [step('a', { joinMode: 'BAD' as never }), step('b'), step('c')],
        [edge('a', 'b'), edge('a', 'c')],
      ),
    ).toContain('INVALID_MODE');
    expect(
      codes(
        [step('a', { splitMode: 'BAD' as never }), step('b'), step('c')],
        [edge('a', 'b'), edge('a', 'c')],
      ),
    ).toContain('INVALID_MODE');
  });

  it('AC-ENG-013 refuses split-only settings on non-splits, invalid roles and invalid branch/default settings', () => {
    expect(
      codes([step('a', { splitDeciderRole: 'Planner' }), step('b')], [edge('a', 'b')]),
    ).toContain('INVALID_SPLIT_CONFIG');
    expect(
      codes([step('a', { splitDefaultBranchKey: 'b' }), step('b')], [edge('a', 'b')]),
    ).toContain('INVALID_SPLIT_CONFIG');
    expect(codes([step('a'), step('b')], [edge('a', 'b', { branchKey: 'b' })])).toContain(
      'BRANCH_KEY_NOT_ALLOWED',
    );
    expect(
      codes(
        [step('a'), step('b')],
        [edge('a', 'b', { condition: { field: 't', op: 'eq', value: 'x' } })],
      ),
    ).toContain('CONDITION_NOT_ALLOWED');
    expect(codes([step('a'), step('b')], [edge('a', 'b', { isDefault: true })])).toContain(
      'DEFAULT_NOT_ALLOWED',
    );
    expect(
      codes(
        [step('a', { splitMode: 'XOR', splitDeciderRole: 'BadRole' }), step('b'), step('c')],
        [edge('a', 'b', { branchKey: 'b' }), edge('a', 'c', { branchKey: 'c' })],
      ),
    ).toContain('INVALID_SPLIT_CONFIG');
    expect(
      codes(
        [step('a', { splitMode: 'AND', splitDeciderRole: 'Planner' }), step('b'), step('c')],
        [edge('a', 'b', { branchKey: 'b' }), edge('a', 'c', { branchKey: 'c' })],
      ),
    ).toContain('INVALID_SPLIT_CONFIG');
    expect(
      codes(
        [step('a', { splitMode: 'AND', splitDefaultBranchKey: 'b' }), step('b'), step('c')],
        [edge('a', 'b', { branchKey: 'b' }), edge('a', 'c', { branchKey: 'c' })],
      ),
    ).toContain('INVALID_SPLIT_CONFIG');
    // A missing decider role on a step split is normalised by the service; it is not a violation here.
    expect(
      codes(
        [step('a', { splitMode: 'XOR', splitDeciderRole: null }), step('b'), step('c')],
        [edge('a', 'b', { branchKey: 'b' }), edge('a', 'c', { branchKey: 'c' })],
      ),
    ).not.toContain('INVALID_SPLIT_CONFIG');
    expect(
      codes(
        [step('a', { splitMode: 'XOR', splitDeciderRole: 'Planner' }), step('b'), step('c')],
        [edge('a', 'b', { branchKey: 'b' }), edge('a', 'c', { branchKey: 'c' })],
      ),
    ).not.toContain('INVALID_SPLIT_CONFIG');
  });

  it('AC-ENG-013 checks default branch identity and accepts OR/AND lane analysis without false AND-join errors', () => {
    expect(
      codes(
        [step('a', { splitMode: 'XOR', splitDefaultBranchKey: 'c' }), step('b'), step('c')],
        [edge('a', 'b', { branchKey: 'b', isDefault: true }), edge('a', 'c', { branchKey: 'c' })],
      ),
    ).toContain('DEFAULT_BRANCH_MISMATCH');
    expect(
      codes(
        [step('a', { splitMode: 'XOR', splitDefaultBranchKey: 'b' }), step('b'), step('c')],
        [edge('a', 'b', { branchKey: 'b', isDefault: true }), edge('a', 'c', { branchKey: 'c' })],
      ),
    ).not.toContain('DEFAULT_BRANCH_MISMATCH');
    expect(
      codes(
        [step('a', { splitMode: 'OR' }), step('b'), step('c'), step('j', { joinMode: 'OR' })],
        [
          edge('a', 'b', { branchKey: 'b' }),
          edge('a', 'c', { branchKey: 'c' }),
          edge('b', 'j'),
          edge('c', 'j'),
        ],
      ),
    ).not.toContain('AND_JOIN_CONDITIONAL_INPUT');
    expect(
      codes(
        [step('a'), gateway('g', 'And_Split'), step('b'), step('c')],
        [edge('a', 'g'), edge('g', 'b', { branchKey: 'b' }), edge('g', 'c', { branchKey: 'c' })],
      ),
    ).not.toContain('AND_JOIN_CONDITIONAL_INPUT');
  });
});
