import { describe, expect, it } from 'vitest';
import {
  decideSplit,
  evaluateCondition,
  evaluateJoin,
  evaluateSplit,
  nextStepUnlock,
  readinessLevels,
  requiredNodeKeys,
  stepLabels,
  validateCondition,
  validateDag,
  workflowBlockers,
  type ConditionField,
  type ConditionFieldRegistry,
  type DagEdge,
  type GraphNode,
  type WorkflowRuntimeState,
} from '../index.js';

// TASK-318 (DEC-183, DEC-198): pure shared workflow rules. Every title carries its AC.

const fields: ConditionField[] = [
  { key: 'spk.title', label: 'Title', type: 'text', provider: 'spk' },
  { key: 'spk.off_days', label: 'OFF days', type: 'integer', provider: 'spk' },
  { key: 'spk.requires_downtime', label: 'Workshop', type: 'boolean', provider: 'spk' },
  {
    key: 'spk.priority',
    label: 'Priority',
    type: 'enum',
    enumValues: ['Low', 'Normal', 'High', 'Urgent'],
    provider: 'spk',
  },
  { key: 'vehicle.odometer', label: 'Odometer', type: 'integer', unit: 'km', provider: 'vehicle' },
  { key: 'cost.12.BRK-001.average_cost', label: 'Average cost', type: 'money', provider: 'cost' },
  {
    key: 'stock.12.BRK-001.qty_on_hand',
    label: 'Qty on hand',
    type: 'quantity',
    provider: 'stock',
  },
  { key: 'vehicle.last_service_date', label: 'Last service', type: 'date', provider: 'history' },
  { key: 'spk.submitted_at', label: 'Submitted at', type: 'datetime', provider: 'spk' },
];
const registry: ConditionFieldRegistry = {
  list: () => fields,
  resolve: (key) => fields.find((field) => field.key === key),
};

const step = (
  key: string,
  extra: Partial<GraphNode> & Record<string, unknown> = {},
): GraphNode => ({
  key,
  kind: 'Step',
  ...extra,
});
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
const values = (entries: Record<string, string | number | boolean>) =>
  new Map(
    Object.entries(entries).map(([key, value]) => {
      const field = registry.resolve(key);
      if (!field) throw new Error(`Unknown test field ${key}`);
      return [key, { type: field.type, value }];
    }),
  );
const withCondition = (fields: string[], condition: unknown) =>
  validateCondition(condition as never, {
    list: () =>
      fields
        .map((key) => registry.resolve(key))
        .filter((field): field is ConditionField => field !== undefined),
    resolve: (key) => (fields.includes(key) ? registry.resolve(key) : undefined),
  }).map((violation) => violation.message);

describe('workflow graph validation and readiness', () => {
  it('AC-ENG-011 accepts a linear graph and refuses self-edge, duplicate edge and cycle', () => {
    expect(validateDag([step('a'), step('b')], [edge('a', 'b')]).ok).toBe(true);
    expect(codes([step('a')], [edge('a', 'a')])).toContain('SELF_EDGE');
    expect(codes([step('a'), step('b')], [edge('a', 'b'), edge('a', 'b')])).toContain(
      'DUPLICATE_EDGE',
    );
    expect(codes([step('a'), step('b')], [edge('a', 'b'), edge('b', 'a')])).toContain('CYCLE');
  });

  it('AC-ENG-011 refuses unknown endpoints, kind mismatch, unknown gateway kind and empty or startless graphs', () => {
    expect(codes([step('a')], [edge('a', 'missing')])).toContain('UNKNOWN_NODE');
    expect(codes([step('Gateway:1'), step('Step:2')], [edge('Gateway:1', 'Step:2')])).toContain(
      'KIND_MISMATCH',
    );
    expect(codes([step('a'), { key: 'g', kind: 'Gateway' }], [edge('a', 'g')])).toContain(
      'INVALID_MODE',
    );
    expect(codes([], [])).toContain('EMPTY_GRAPH');
    expect(codes([gateway('g', 'And_Join')], [])).toContain('NO_START');
  });

  it('AC-ENG-011/AC-ENG-013 enforces gateway arity, modes, next unlock and branch keys', () => {
    expect(codes([step('a'), gateway('g', 'And_Split')], [edge('a', 'g')])).toContain(
      'GATEWAY_ARITY',
    );
    expect(
      codes(
        [step('a'), step('b', { joinMode: 'XOR' }), step('c')],
        [edge('a', 'b'), edge('a', 'c')],
      ),
    ).toContain('INVALID_MODE');
    expect(codes([step('a', { nextUnlock: 'Later' as never })], [])).toContain(
      'INVALID_NEXT_UNLOCK',
    );
    expect(codes([step('a'), step('b'), step('c')], [edge('a', 'b'), edge('a', 'c')])).toContain(
      'BRANCH_KEY_MISSING',
    );
    expect(
      codes(
        [step('a', { splitMode: 'AND' }), step('b'), step('c')],
        [edge('a', 'b', { branchKey: 'same' }), edge('a', 'c', { branchKey: 'same' })],
      ),
    ).toContain('DUPLICATE_BRANCH_KEY');
  });

  it('AC-ENG-013 rejects conditions and defaults outside an XOR/OR split and multiple defaults', () => {
    const cond = { field: 'spk.off_days', op: 'gte' as const, value: 2 };
    expect(
      codes(
        [step('a', { splitMode: 'AND' }), step('b'), step('c')],
        [edge('a', 'b', { branchKey: 'b', condition: cond }), edge('a', 'c', { branchKey: 'c' })],
      ),
    ).toContain('CONDITION_NOT_ALLOWED');
    expect(
      codes(
        [step('a', { splitMode: 'AND' }), step('b'), step('c')],
        [edge('a', 'b', { branchKey: 'b', isDefault: true }), edge('a', 'c', { branchKey: 'c' })],
      ),
    ).toContain('DEFAULT_NOT_ALLOWED');
    expect(
      codes(
        [step('a', { splitMode: 'XOR' }), step('b'), step('c')],
        [
          edge('a', 'b', { branchKey: 'b', isDefault: true }),
          edge('a', 'c', { branchKey: 'c', isDefault: true }),
        ],
      ),
    ).toContain('MULTIPLE_DEFAULTS');
  });

  it('AC-ENG-013 refuses an AND join that can receive a potentially inactive edge, but allows an OR join', () => {
    const split = step('s', { splitMode: 'XOR' });
    const joined = (b: DagEdge, c: DagEdge, join: GraphNode): DagEdge[] => [
      edge('s', 'b', { branchKey: 'b' }),
      edge('s', 'c', { branchKey: 'c' }),
      edge('b', join.key, b),
      edge('c', join.key, c),
    ];
    const j = step('j', { joinMode: 'AND' });
    expect(
      codes([split, step('b'), step('c'), j], joined(edge('b', 'j'), edge('c', 'j'), j)),
    ).toContain('AND_JOIN_CONDITIONAL_INPUT');
    const orJoin = step('j', { joinMode: 'OR' });
    expect(
      codes([split, step('b'), step('c'), orJoin], joined(edge('b', 'j'), edge('c', 'j'), orJoin)),
    ).not.toContain('AND_JOIN_CONDITIONAL_INPUT');
    const andSplit = step('s', { splitMode: 'AND' });
    expect(
      codes([andSplit, step('b'), step('c'), j], joined(edge('b', 'j'), edge('c', 'j'), j)),
    ).not.toContain('AND_JOIN_CONDITIONAL_INPUT');
    const orConditional = step('s', { splitMode: 'OR' });
    const cond = { field: 'spk.off_days', op: 'gte' as const, value: 2 };
    expect(
      codes(
        [orConditional, step('b'), step('c'), j],
        [
          edge('s', 'b', { branchKey: 'b', condition: cond }),
          edge('s', 'c', { branchKey: 'c' }),
          edge('b', 'j'),
          edge('c', 'j'),
        ],
      ),
    ).toContain('AND_JOIN_CONDITIONAL_INPUT');
  });

  it('AC-ENG-013 validates condition shape and reports its own code in validateDag', () => {
    expect(
      codes(
        [step('a', { splitMode: 'XOR' }), step('b'), step('c')],
        [
          edge('a', 'b', { branchKey: 'b', condition: { script: 'return true' } as never }),
          edge('a', 'c', { branchKey: 'c' }),
        ],
      ),
    ).toContain('CONDITION_INVALID');
  });

  it('AC-ENG-012 computes readiness as the longest dependency path including gateways', () => {
    const nodes = [
      step('start'),
      gateway('split', 'And_Split'),
      step('left'),
      step('right'),
      step('join', { joinMode: 'AND' }),
      step('finish'),
    ];
    const edges = [
      edge('start', 'split'),
      edge('split', 'left', { branchKey: 'left' }),
      edge('split', 'right', { branchKey: 'right' }),
      edge('left', 'join'),
      edge('right', 'join'),
      edge('join', 'finish'),
    ];
    expect(Object.fromEntries(readinessLevels({ nodes, edges }))).toEqual({
      start: 0,
      split: 1,
      left: 2,
      right: 2,
      join: 3,
      finish: 4,
    });
  });
});

describe('conditions', () => {
  it('AC-ENG-020 evaluates strict operators, exact decimals and Kleene unknown', () => {
    const eq = { field: 'spk.title', op: 'eq' as const, value: 'Brake' };
    expect(evaluateCondition(eq, values({ 'spk.title': 'Brake' }), registry)).toBe('true');
    expect(evaluateCondition(eq, values({}), registry)).toBe('unknown');
    expect(
      evaluateCondition(
        { all: [eq, { field: 'spk.off_days', op: 'gt', value: 2 }] },
        values({ 'spk.title': 'Brake', 'spk.off_days': 3 }),
        registry,
      ),
    ).toBe('true');
    expect(
      evaluateCondition(
        { any: [eq, { field: 'spk.off_days', op: 'gt', value: 2 }] },
        values({ 'spk.title': 'Brake' }),
        registry,
      ),
    ).toBe('true');
    expect(evaluateCondition({ not: eq }, values({}), registry)).toBe('unknown');
    expect(
      evaluateCondition(
        { field: 'cost.12.BRK-001.average_cost', op: 'eq', value: '10.00' },
        values({ 'cost.12.BRK-001.average_cost': '10' }),
        registry,
      ),
    ).toBe('true');
    expect(
      evaluateCondition(
        { field: 'spk.priority', op: 'in', value: ['High', 'Urgent'] },
        values({ 'spk.priority': 'High' }),
        registry,
      ),
    ).toBe('true');
    expect(
      evaluateCondition(
        { field: 'vehicle.last_service_date', op: 'lt', value: '2026-12-01' },
        values({ 'vehicle.last_service_date': '2026-11-30' }),
        registry,
      ),
    ).toBe('true');
  });

  it('AC-ENG-031/AC-ENG-020 refuses unknown fields, wrong types/operators, malformed expressions and limits', () => {
    expect(withCondition(['missing'], { field: 'missing', op: 'eq', value: 'x' })).not.toEqual([]);
    expect(withCondition(['spk.title'], { field: 'spk.title', op: 'gt', value: 'x' })).not.toEqual(
      [],
    );
    expect(
      withCondition(['spk.priority'], {
        field: 'spk.priority',
        op: 'eq',
        value: 'Critical',
      }),
    ).not.toEqual([]);
    expect(
      withCondition(['spk.off_days'], { field: 'spk.off_days', op: 'eq', value: '3' }),
    ).not.toEqual([]);
    expect(withCondition(['spk.title'], { all: [] })).not.toEqual([]);
    expect(withCondition(['spk.title'], { script: 'x' })).not.toEqual([]);
    expect(
      withCondition(['spk.off_days'], { field: 'spk.off_days', op: 'in', value: [] }),
    ).not.toEqual([]);
    let deep: unknown = { field: 'spk.off_days', op: 'eq', value: 1 };
    for (let i = 0; i < 9; i += 1) deep = { not: deep };
    expect(withCondition(['spk.off_days'], deep)).not.toEqual([]);
    const leaves = Array.from({ length: 51 }, () => ({
      field: 'spk.off_days',
      op: 'eq',
      value: 1,
    }));
    expect(withCondition(['spk.off_days'], { all: leaves })).not.toEqual([]);
  });
});

describe('split, join and next unlock', () => {
  const branches = (mode: 'AND' | 'XOR' | 'OR', entries: [string, unknown?][]) => ({
    mode,
    branches: entries.map(([branchKey, condition]) => ({
      branchKey,
      condition: condition === undefined ? null : (condition as never),
      isDefault: branchKey === 'default',
    })),
  });
  const now = new Date('2026-12-20T00:00:00.000Z');
  const always = { field: 'spk.off_days', op: 'gte' as const, value: 0 };
  const never = { field: 'spk.off_days', op: 'lt' as const, value: 0 };

  it('AC-ENG-014/AC-ENG-015 evaluates AND and XOR with per-branch results and never reads default', () => {
    expect(
      evaluateSplit('Step', 1, branches('AND', [['a'], ['b']]), values({}), now),
    ).toMatchObject({
      outcome: 'Active',
      activeBranchKeys: ['a', 'b'],
      branchResults: { a: 'true', b: 'true' },
    });
    const one = evaluateSplit(
      'Step',
      1,
      branches('XOR', [
        ['a', always],
        ['b', never],
        ['default', never],
      ]),
      values({ 'spk.off_days': 3 }),
      now,
    );
    expect(one).toMatchObject({
      outcome: 'Active',
      activeBranchKeys: ['a'],
      branchResults: { a: 'true', b: 'false', default: 'false' },
    });
    const none = evaluateSplit(
      'Gateway',
      9,
      branches('XOR', [
        ['a', never],
        ['default', never],
      ]),
      values({ 'spk.off_days': 3 }),
      now,
    );
    expect(none).toMatchObject({ outcome: 'Needs_Decision', activeBranchKeys: [] });
    const ambiguous = evaluateSplit(
      'Gateway',
      9,
      branches('XOR', [
        ['a', always],
        ['b', always],
      ]),
      values({ 'spk.off_days': 3 }),
      now,
    );
    expect(ambiguous).toMatchObject({ outcome: 'Ambiguous', activeBranchKeys: [] });
  });

  it('AC-ENG-015 records true and false branch results for an XOR decision', () => {
    const result = evaluateSplit(
      'Gateway',
      9,
      branches('XOR', [
        ['a', always],
        ['b', never],
      ]),
      values({ 'spk.off_days': 1 }),
      now,
    );
    expect(result).toMatchObject({
      outcome: 'Active',
      activeBranchKeys: ['a'],
      branchResults: { a: 'true', b: 'false' },
    });
  });

  it('AC-ENG-016/AC-ENG-020 evaluates OR, treats missing fields as not true and activates no branch when held', () => {
    const result = evaluateSplit(
      'Step',
      1,
      branches('OR', [
        ['a', always],
        ['b', { field: 'spk.title', op: 'eq', value: 'x' }],
        ['c', never],
      ]),
      values({ 'spk.off_days': 1 }),
      now,
    );
    expect(result).toMatchObject({
      outcome: 'Active',
      activeBranchKeys: ['a'],
      branchResults: { a: 'true', b: 'unknown', c: 'false' },
    });
    const held = evaluateSplit(
      'Step',
      1,
      branches('OR', [['a', { field: 'spk.title', op: 'eq', value: 'x' }]]),
      values({ 'spk.title': 'y' }),
      now,
    );
    expect(held).toMatchObject({ outcome: 'Needs_Decision', activeBranchKeys: [] });
  });

  it('AC-ENG-016/AC-ENG-019/DEC-205 activates every true OR branch and treats a condition-less branch as true', () => {
    const allTrue = evaluateSplit(
      'Gateway',
      1,
      branches('OR', [
        ['a', always],
        ['b', always],
        ['c', { field: 'spk.off_days', op: 'gte', value: 1 }],
      ]),
      values({ 'spk.off_days': 1 }),
      now,
    );
    expect(allTrue).toMatchObject({
      outcome: 'Active',
      activeBranchKeys: ['a', 'b', 'c'],
      branchResults: { a: 'true', b: 'true', c: 'true' },
    });
    expect(
      evaluateSplit(
        'Gateway',
        1,
        branches('XOR', [['a'], ['b', never]]),
        values({ 'spk.off_days': 3 }),
        now,
      ),
    ).toMatchObject({
      outcome: 'Active',
      activeBranchKeys: ['a'],
      branchResults: { a: 'true', b: 'false' },
    });
    expect(
      evaluateSplit(
        'Gateway',
        1,
        branches('OR', [['a'], ['b', never]]),
        values({ 'spk.off_days': 3 }),
        now,
      ),
    ).toMatchObject({ outcome: 'Active', activeBranchKeys: ['a'] });
  });

  it('AC-ENG-017/AC-ENG-018/AC-ENG-023 normalises manual choices, enforces arity/membership and records Default source', () => {
    const split = {
      mode: 'XOR' as const,
      validBranchKeys: ['a', 'default', 'c'] as const,
      defaultBranchKey: 'default',
    };
    expect(decideSplit(split, ['default'], 4, now)).toEqual({
      activeBranchKeys: ['default'],
      source: 'Default',
    });
    expect(decideSplit({ ...split, mode: 'OR' }, ['c', 'a'], 4, now)).toEqual({
      activeBranchKeys: ['a', 'c'],
      source: 'Manual',
    });
    expect(() => decideSplit(split, ['a', 'c'], 4, now)).toThrow();
    expect(() => decideSplit(split, ['a', 'a'], 4, now)).toThrow();
    expect(() => decideSplit(split, ['unknown'], 4, now)).toThrow();
    expect(() => decideSplit(split, [], 4, now)).toThrow();
  });

  it('AC-ENG-021 applies join rules for AND, OR and XOR with inactive branches', () => {
    const active = (satisfied: boolean) => ({
      edgeKey: 'e',
      activation: 'Active' as const,
      satisfied,
    });
    const inactive = { edgeKey: 'i', activation: 'Inactive' as const, satisfied: false };
    expect(evaluateJoin('AND', [active(true), active(true)])).toBe('Ready');
    expect(evaluateJoin('AND', [active(true), active(false)])).toBe('Waiting');
    expect(evaluateJoin('OR', [active(true), inactive])).toBe('Ready');
    expect(evaluateJoin('OR', [active(true), inactive, active(false)])).toBe('Waiting');
    expect(evaluateJoin('OR', [inactive])).toBe('Waiting');
    expect(
      evaluateJoin('OR', [active(true), { edgeKey: 'p', activation: 'Pending', satisfied: false }]),
    ).toBe('Waiting');
    expect(evaluateJoin('XOR', [active(true), inactive, active(false)])).toBe('Ready');
    expect(evaluateJoin('XOR', [active(false), inactive])).toBe('Waiting');
  });

  it('AC-ENG-029/AC-ENG-024/AC-ENG-025 keeps an opened successor Ready after Return, gates unopened successors by mode', () => {
    expect(
      nextStepUnlock({ nextUnlock: 'On_Submit', status: 'Submitted' }, { opened: false }),
    ).toBe('Ready');
    expect(nextStepUnlock({ nextUnlock: 'On_Submit', status: 'Open' }, { opened: false })).toBe(
      'Waiting',
    );
    expect(nextStepUnlock({ nextUnlock: 'On_Submit', status: 'Open' }, { opened: true })).toBe(
      'Ready',
    );
    expect(
      nextStepUnlock({ nextUnlock: 'After_Verified', status: 'Submitted' }, { opened: false }),
    ).toBe('Waiting');
    expect(
      nextStepUnlock({ nextUnlock: 'After_Verified', status: 'Verified' }, { opened: false }),
    ).toBe('Ready');
    expect(
      nextStepUnlock({ nextUnlock: 'After_Verified', status: 'Skipped' }, { opened: false }),
    ).toBe('Ready');
  });
});

describe('workflow obligations and start labels', () => {
  const state = (overrides: Partial<WorkflowRuntimeState> = {}): WorkflowRuntimeState => ({
    steps: [
      {
        id: 1,
        sequenceNo: 1,
        status: 'Submitted',
        nextUnlock: 'After_Verified',
        joinMode: 'AND',
        splitMode: 'XOR',
      },
      ...extraSteps(),
    ],
    gateways: [],
    edges: [
      { id: 1, fromKind: 'Step', fromId: 1, toKind: 'Step', toId: 2, active: null },
      { id: 2, fromKind: 'Step', fromId: 1, toKind: 'Step', toId: 3, active: null },
    ],
    decisions: [],
    ...overrides,
  });
  const extraSteps = () => [
    {
      id: 2,
      sequenceNo: 2,
      status: 'Locked' as const,
      nextUnlock: 'On_Submit' as const,
      joinMode: 'AND' as const,
      splitMode: 'AND' as const,
    },
    {
      id: 3,
      sequenceNo: 3,
      status: 'Locked' as const,
      nextUnlock: 'On_Submit' as const,
      joinMode: 'AND' as const,
      splitMode: 'AND' as const,
    },
  ];

  it('AC-ENG-024/DEC-205/AC-029 keeps the After_Verified successors required while the split is unevaluated', () => {
    const blockers = workflowBlockers(state(), 'T11');
    expect(blockers.map((blocker) => blocker.code)).toEqual([
      'STEP_NOT_SUBMITTED',
      'STEP_NOT_SUBMITTED',
    ]);
    expect(blockers.map((blocker) => blocker.id)).toEqual([2, 3]);
    expect(blockers.some((blocker) => blocker.code === 'SPLIT_UNDECIDED')).toBe(false);
  });

  it('AC-ENG-024/DEC-205/AC-029 counts a null edge from a required source and drops an inactive branch', () => {
    const base = state();
    expect([...requiredNodeKeys(base)]).toEqual(['Step:1', 'Step:2', 'Step:3']);
    const inactive: WorkflowRuntimeState = {
      ...base,
      edges: base.edges.map((edge, index) => (index === 0 ? { ...edge, active: false } : edge)),
    };
    expect([...requiredNodeKeys(inactive)]).toEqual(['Step:1', 'Step:3']);
  });

  it('AC-ENG-026/AC-ENG-029/AC-ENG-030 holds T11 and T13 for an open evaluated split, and excludes inactive branches', () => {
    const open = state({
      decisions: [
        {
          id: 9,
          ownerKind: 'Step',
          ownerId: 1,
          decisionSource: null,
          supersededAt: null,
        },
      ],
    });
    expect(workflowBlockers(open, 'T11').map((blocker) => blocker.code)).toContain(
      'SPLIT_UNDECIDED',
    );
    const verified = {
      ...open,
      steps: open.steps.map((step) =>
        step.id === 1 ? { ...step, status: 'Verified' as const } : step,
      ),
    };
    expect(workflowBlockers(verified, 'T13').map((blocker) => blocker.code)).toContain(
      'SPLIT_UNDECIDED',
    );
    const decidedInactive = {
      ...verified,
      steps: verified.steps.map((step) =>
        step.id === 2 ? { ...step, status: 'Verified' as const } : step,
      ),
      decisions: [
        {
          id: 9,
          ownerKind: 'Step' as const,
          ownerId: 1,
          decisionSource: 'Auto' as const,
          supersededAt: null,
        },
      ],
      edges: verified.edges.map((edge, index) => ({
        ...edge,
        active: index === 0,
      })),
    };
    expect(workflowBlockers(decidedInactive, 'T13')).toEqual([]);
  });

  it('AC-ENG-022/AC-ENG-029 requires every active OR-join branch and ignores the inactive one', () => {
    const gate: WorkflowRuntimeState = {
      steps: [
        {
          id: 1,
          sequenceNo: 1,
          status: 'Verified',
          nextUnlock: 'On_Submit',
          joinMode: 'AND',
          splitMode: 'AND',
        },
        {
          id: 2,
          sequenceNo: 2,
          status: 'Verified',
          nextUnlock: 'On_Submit',
          joinMode: 'AND',
          splitMode: 'AND',
        },
        {
          id: 3,
          sequenceNo: 3,
          status: 'Verified',
          nextUnlock: 'On_Submit',
          joinMode: 'AND',
          splitMode: 'AND',
        },
      ],
      gateways: [{ id: 1, kind: 'Or_Join', status: 'Done' }],
      edges: [
        { id: 1, fromKind: 'Step', fromId: 1, toKind: 'Gateway', toId: 1, active: true },
        { id: 2, fromKind: 'Step', fromId: 2, toKind: 'Gateway', toId: 1, active: false },
        { id: 3, fromKind: 'Step', fromId: 3, toKind: 'Step', toId: 4, active: null },
      ],
      decisions: [],
    };
    expect(workflowBlockers(gate, 'T13')).toEqual([]);
    expect(
      workflowBlockers(
        { ...gate, gateways: [{ id: 1, kind: 'Or_Join', status: 'Pending' }] },
        'T13',
      ).map((blocker) => blocker.code),
    ).toContain('GATEWAY_NOT_DONE');
  });

  it('AC-ENG-028 labels multiple starts 1a, 1b, 1c in frozen plan order and a single start 1', () => {
    const steps = [
      { id: 10, sequenceNo: 1 },
      { id: 11, sequenceNo: 2 },
      { id: 12, sequenceNo: 3 },
      { id: 13, sequenceNo: 4 },
    ];
    const labels = stepLabels({
      steps,
      edges: [edge('Step:10', 'Step:13'), edge('Step:11', 'Step:13'), edge('Step:12', 'Step:13')],
    });
    expect(Object.fromEntries(labels)).toEqual({ 10: '1a', 11: '1b', 12: '1c', 13: '4' });
    expect(Object.fromEntries(stepLabels({ steps: steps.slice(3), edges: [] }))).toEqual({
      13: '4',
    });
  });
});
