import { z } from 'zod';
import { parseDecimal } from '../money/index.js';

// TASK-318 (DEC-183, DEC-196, DEC-198): the closed, structured condition grammar and its
// read-only evaluator. No condition is ever evaluated as code.

export const CONDITION_FIELD_TYPES = [
  'text',
  'integer',
  'number',
  'boolean',
  'date',
  'datetime',
  'enum',
  'money',
  'quantity',
] as const;
export type ConditionFieldType = (typeof CONDITION_FIELD_TYPES)[number];

/** The providers that own a field; a later task connects the ones it owns. */
export const CONDITION_PROVIDERS = ['spk', 'vehicle', 'history', 'stock', 'cost', 'step'] as const;
export type ConditionProvider = (typeof CONDITION_PROVIDERS)[number];

export interface ConditionField {
  key: string;
  label: string;
  type: ConditionFieldType;
  unit?: string;
  enumValues?: readonly string[];
  provider: ConditionProvider;
}

/** Wire shape of one typed field offered by the condition builder (TASK-319). */
export const ConditionFieldSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  type: z.enum(CONDITION_FIELD_TYPES),
  unit: z.string().optional(),
  enumValues: z.array(z.string()).readonly().optional(),
  provider: z.enum(CONDITION_PROVIDERS),
});

/** The declaration a module persists in `assignment_modules.condition_fields`. */
export type ConditionFieldDeclaration = Omit<ConditionField, 'provider'>;

export interface ConditionFieldRegistry {
  list(): ConditionField[];
  resolve(key: string): ConditionField | undefined;
}

export const CONDITION_OPERATORS = ['eq', 'ne', 'in', 'not_in', 'gt', 'gte', 'lt', 'lte'] as const;
export type ConditionOperator = (typeof CONDITION_OPERATORS)[number];
export const ORDERED_CONDITION_TYPES: readonly ConditionFieldType[] = [
  'integer',
  'number',
  'money',
  'quantity',
  'date',
  'datetime',
];

export type ConditionLiteral = string | number | boolean;

/** The snapshot's typed value: the field type travels with the literal so "1.0" and "1.00"
 * compare as decimals for money/quantity, never as text. */
export interface FieldValue {
  type: ConditionFieldType;
  value: ConditionLiteral;
}
export type FieldValues = ReadonlyMap<string, FieldValue>;

export interface ConditionLeaf {
  field: string;
  op: ConditionOperator;
  value: ConditionLiteral | ConditionLiteral[];
}
export interface ConditionAll {
  all: ConditionExpr[];
}
export interface ConditionAny {
  any: ConditionExpr[];
}
export interface ConditionNot {
  not: ConditionExpr;
}
export type ConditionExpr = ConditionLeaf | ConditionAll | ConditionAny | ConditionNot;

export const CONDITION_MAX_DEPTH = 8;
export const CONDITION_MAX_LEAVES = 50;
export const CONDITION_MAX_LIST_VALUES = 100;

export interface Violation {
  code: string;
  message: string;
  nodeKeys?: string[];
  edgeKeys?: string[];
}

const literal = z.union([z.string().max(2000), z.number().finite(), z.boolean()]);
const leafSchema = z.strictObject({
  field: z.string().min(1).max(160),
  op: z.enum(CONDITION_OPERATORS),
  value: z.union([literal, z.array(literal).min(1).max(CONDITION_MAX_LIST_VALUES)]),
});

export const ConditionExprSchema: z.ZodType<ConditionExpr> = z.lazy(() =>
  z.union([
    leafSchema,
    z.strictObject({ all: z.array(ConditionExprSchema).min(1) }),
    z.strictObject({ any: z.array(ConditionExprSchema).min(1) }),
    z.strictObject({ not: ConditionExprSchema }),
  ]),
);

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATETIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?Z$/;

function validDate(value: string): boolean {
  const match = DATE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

/** DEC-205 (N2): canonical UTC datetime with a real calendar date and clock values. */
function validDatetime(value: string): boolean {
  const match = DATETIME.exec(value);
  if (!match) return false;
  if (!validDate(`${match[1]}-${match[2]}-${match[3]}`)) return false;
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6] ?? '0');
  if (hour > 23 || minute > 59 || second > 59) return false;
  return !Number.isNaN(Date.parse(value));
}

function scalarProblem(field: ConditionField, value: ConditionLiteral): string | null {
  switch (field.type) {
    case 'text':
      return typeof value === 'string' ? null : `${field.label} must be text.`;
    case 'enum':
      return typeof value === 'string' && (field.enumValues ?? []).includes(value)
        ? null
        : `${field.label} must be one of ${(field.enumValues ?? []).join(', ')}.`;
    case 'boolean':
      return typeof value === 'boolean' ? null : `${field.label} must be yes or no.`;
    case 'integer':
      return typeof value === 'number' && Number.isSafeInteger(value)
        ? null
        : `${field.label} must be a whole number.`;
    case 'number':
      return typeof value === 'number' && Number.isFinite(value)
        ? null
        : `${field.label} must be a number.`;
    case 'money':
    case 'quantity':
      if (typeof value !== 'string') {
        return `${field.label} must be a decimal value.`;
      }
      try {
        parseDecimal(value);
        return null;
      } catch {
        return `${field.label} must be a decimal value.`;
      }
    case 'date':
      return typeof value === 'string' && validDate(value)
        ? null
        : `${field.label} must be a date as YYYY-MM-DD.`;
    case 'datetime':
      return typeof value === 'string' && validDatetime(value)
        ? null
        : `${field.label} must be an ISO date-time.`;
  }
}

function shapeWalk(
  expr: ConditionExpr,
  depth: number,
  leaves: { count: number },
  issues: string[],
): void {
  if ('field' in expr) {
    leaves.count += 1;
    return;
  }
  const next = depth + 1;
  if (next > CONDITION_MAX_DEPTH) {
    issues.push(`A condition may nest at most ${CONDITION_MAX_DEPTH} levels.`);
    return;
  }
  if ('not' in expr) {
    shapeWalk(expr.not, next, leaves, issues);
    return;
  }
  const children = 'all' in expr ? expr.all : expr.any;
  for (const child of children) shapeWalk(child, next, leaves, issues);
}

/** Shape and limits only; `validateCondition` adds the registry/type checks. */
export function conditionShapeViolations(input: unknown): Violation[] {
  const parsed = ConditionExprSchema.safeParse(input);
  if (!parsed.success) {
    return [{ code: 'CONDITION_INVALID', message: 'The condition is not valid.' }];
  }
  const issues: string[] = [];
  const leaves = { count: 0 };
  shapeWalk(parsed.data, 0, leaves, issues);
  if (leaves.count > CONDITION_MAX_LEAVES) {
    issues.push(`A condition may contain at most ${CONDITION_MAX_LEAVES} fields.`);
  }
  return [...new Set(issues)].map((message) => ({ code: 'CONDITION_INVALID', message }));
}

/**
 * Validates the shape, limits, registered fields, operator/type fit, enum membership and literal
 * types. An absent registry entry is refused; no alias exists for a missing key.
 */
export function validateCondition(
  input: ConditionExpr,
  fields: ConditionFieldRegistry,
): Violation[] {
  const problems = conditionShapeViolations(input);
  if (problems.length > 0) return problems;
  const parsed = ConditionExprSchema.parse(input) as ConditionExpr;
  const violations: Violation[] = [];
  const add = (message: string) => violations.push({ code: 'CONDITION_INVALID', message });
  const walk = (expr: ConditionExpr): void => {
    if ('field' in expr) {
      const field = fields.resolve(expr.field);
      if (!field) {
        add(`Unknown condition field ${expr.field}.`);
        return;
      }
      const isList = expr.op === 'in' || expr.op === 'not_in';
      if (isList !== Array.isArray(expr.value)) {
        add(isList ? `${field.label} needs a list.` : `${field.label} needs one value.`);
        return;
      }
      if (isList && Array.isArray(expr.value) && expr.value.length > CONDITION_MAX_LIST_VALUES) {
        add(`A list may hold at most ${CONDITION_MAX_LIST_VALUES} values.`);
      }
      if (
        !['eq', 'ne', 'in', 'not_in'].includes(expr.op) &&
        !ORDERED_CONDITION_TYPES.includes(field.type)
      ) {
        add(`${field.label} cannot be compared with ${expr.op}.`);
      }
      const values = Array.isArray(expr.value) ? expr.value : [expr.value];
      for (const value of values) {
        const problem = scalarProblem(field, value);
        if (problem) add(problem);
      }
      return;
    }
    if ('not' in expr) {
      walk(expr.not);
      return;
    }
    for (const child of 'all' in expr ? expr.all : expr.any) walk(child);
  };
  walk(parsed);
  return violations;
}

function same(
  fieldType: ConditionFieldType,
  actual: ConditionLiteral,
  literalValue: ConditionLiteral,
) {
  if (actual === literalValue) return true;
  if (fieldType === 'money' || fieldType === 'quantity') {
    try {
      return parseDecimal(actual as string).eq(parseDecimal(literalValue as string));
    } catch {
      return false;
    }
  }
  if (fieldType === 'datetime' && typeof actual === 'string' && typeof literalValue === 'string') {
    return Date.parse(actual) === Date.parse(literalValue);
  }
  return false;
}

function ordered(
  fieldType: ConditionFieldType,
  actual: ConditionLiteral,
  literalValue: ConditionLiteral,
): number {
  if (fieldType === 'money' || fieldType === 'quantity') {
    return parseDecimal(actual as string).cmp(parseDecimal(literalValue as string));
  }
  if (fieldType === 'datetime') {
    return Date.parse(actual as string) - Date.parse(literalValue as string);
  }
  if (typeof actual === 'number' && typeof literalValue === 'number') {
    return actual - literalValue;
  }
  if (typeof actual === 'string' && typeof literalValue === 'string') {
    return actual === literalValue ? 0 : actual < literalValue ? -1 : 1;
  }
  return Number.NaN;
}

/** DEC-205 (N2): a snapshot value must parse as its declared type before any operator runs. */
function usable(fieldType: ConditionFieldType, actual: FieldValue['value']): boolean {
  if (!compatible(fieldType, actual)) return false;
  if (fieldType === 'money' || fieldType === 'quantity') {
    try {
      parseDecimal(actual as string | number);
      return true;
    } catch {
      return false;
    }
  }
  if (fieldType === 'date') return typeof actual === 'string' && validDate(actual);
  if (fieldType === 'datetime') return typeof actual === 'string' && validDatetime(actual);
  return true;
}

function compatible(fieldType: ConditionFieldType, actual: FieldValue['value']): boolean {
  if (fieldType === 'integer' || fieldType === 'number') return typeof actual === 'number';
  if (fieldType === 'boolean') return typeof actual === 'boolean';
  return typeof actual === 'string';
}

/**
 * Kleene three-valued evaluation. The optional registry gives the field's declared type; the
 * engine always passes it. Absent or incompatible values evaluate `unknown`, never true.
 */
export function evaluateCondition(
  expr: ConditionExpr,
  fieldValues: FieldValues,
  registry?: ConditionFieldRegistry,
): 'true' | 'false' | 'unknown' {
  if ('field' in expr) {
    const actual = fieldValues.get(expr.field);
    if (!actual) return 'unknown';
    const declared = registry?.resolve(expr.field) ?? actual;
    if (declared.type !== actual.type || !usable(declared.type, actual.value)) return 'unknown';
    const isList = expr.op === 'in' || expr.op === 'not_in';
    if (isList) {
      if (!Array.isArray(expr.value)) return 'unknown';
      const test =
        expr.op === 'in'
          ? expr.value.some((literalValue) => same(actual.type, actual.value, literalValue))
          : !expr.value.some((literalValue) => same(actual.type, actual.value, literalValue));
      return test ? 'true' : 'false';
    }
    if (Array.isArray(expr.value)) return 'unknown';
    if (expr.op === 'eq') return same(actual.type, actual.value, expr.value) ? 'true' : 'false';
    if (expr.op === 'ne') return !same(actual.type, actual.value, expr.value) ? 'true' : 'false';
    const comparison = ordered(actual.type, actual.value, expr.value);
    if (Number.isNaN(comparison)) return 'unknown';
    return (expr.op === 'gt' && comparison > 0) ||
      (expr.op === 'gte' && comparison >= 0) ||
      (expr.op === 'lt' && comparison < 0) ||
      (expr.op === 'lte' && comparison <= 0)
      ? 'true'
      : 'false';
  }
  if ('not' in expr) {
    const inner = evaluateCondition(expr.not, fieldValues, registry);
    return inner === 'unknown' ? 'unknown' : inner === 'true' ? 'false' : 'true';
  }
  const results = ('all' in expr ? expr.all : expr.any).map((child) =>
    evaluateCondition(child, fieldValues, registry),
  );
  if ('all' in expr) {
    if (results.includes('false')) return 'false';
    return results.includes('unknown') ? 'unknown' : 'true';
  }
  if (results.includes('true')) return 'true';
  return results.includes('unknown') ? 'unknown' : 'false';
}

/** Every leaf field key referenced by an expression, for the snapshot and missing list. */
export function conditionFieldKeys(expr: ConditionExpr): string[] {
  if ('field' in expr) return [expr.field];
  if ('not' in expr) return conditionFieldKeys(expr.not);
  return ('all' in expr ? expr.all : expr.any).flatMap(conditionFieldKeys);
}
