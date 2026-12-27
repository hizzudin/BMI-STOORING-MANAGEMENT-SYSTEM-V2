'use client';

import {
  CONDITION_MAX_DEPTH,
  CONDITION_MAX_LEAVES,
  CONDITION_OPERATORS,
  ORDERED_CONDITION_TYPES,
  validateCondition,
  type ConditionAll,
  type ConditionAny,
  type ConditionExpr,
  type ConditionField,
  type ConditionFieldRegistry,
  type ConditionLeaf,
  type ConditionLiteral,
  type ConditionOperator,
} from '@bmi/shared';
import { useId } from 'react';

const NUMERIC_LITERAL = new Set(['integer', 'number']);
const EQ_OPS: readonly string[] = ['eq', 'ne', 'in', 'not_in'];

function allowedOps(field: ConditionField | null): ConditionOperator[] {
  return CONDITION_OPERATORS.filter(
    (op) => !field || EQ_OPS.includes(op) || ORDERED_CONDITION_TYPES.includes(field.type),
  );
}

function literalOf(
  field: ConditionField,
  op: ConditionOperator,
  raw: string,
): ConditionLiteral | ConditionLiteral[] {
  const one = (text: string): ConditionLiteral => {
    if (NUMERIC_LITERAL.has(field.type)) return Number(text);
    if (field.type === 'boolean') return text === 'true';
    return text;
  };
  if (op === 'in' || op === 'not_in') {
    return raw
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part.length > 0)
      .map(one);
  }
  return one(raw);
}

function leafFor(field: ConditionField | undefined): ConditionLeaf | null {
  if (!field) return null;
  const op = allowedOps(field)[0];
  if (!op) return null;
  const raw = field.enumValues?.[0] ?? (field.type === 'boolean' ? 'true' : '');
  return { field: field.key, op, value: literalOf(field, op, raw) };
}

function countLeaves(expr: ConditionExpr): number {
  if ('field' in expr) return 1;
  if ('not' in expr) return countLeaves(expr.not);
  return ('all' in expr ? expr.all : expr.any).reduce((sum, child) => sum + countLeaves(child), 0);
}

function conditionText(expr: ConditionExpr, fields: readonly ConditionField[]): string {
  if ('field' in expr) {
    const field = fields.find((one) => one.key === expr.field);
    const value = Array.isArray(expr.value) ? expr.value.join(', ') : String(expr.value);
    const op = {
      eq: 'is',
      ne: 'is not',
      in: 'is one of',
      not_in: 'is none of',
      gt: '>',
      gte: '≥',
      lt: '<',
      lte: '≤',
    }[expr.op];
    return `${field?.label ?? expr.field} ${op} ${value}`;
  }
  if ('not' in expr) return `not (${conditionText(expr.not, fields)})`;
  const children = 'all' in expr ? expr.all : expr.any;
  return children.length === 0
    ? 'Always true'
    : `(${children.map((child) => conditionText(child, fields)).join(' all' in expr ? ' and ' : ' or ')})`;
}

export function ConditionBuilder({
  fields,
  value,
  onChange,
  label = 'Condition',
  readOnly = false,
}: {
  fields: readonly ConditionField[];
  value: ConditionExpr | null;
  onChange: (value: ConditionExpr | null) => void;
  label?: string;
  readOnly?: boolean;
}) {
  const id = useId();
  const registry: ConditionFieldRegistry = {
    list: () => [...fields],
    resolve: (key) => fields.find((field) => field.key === key),
  };
  const errors = value === null ? [] : validateCondition(value, registry);
  const first = leafFor(fields[0]);
  const addLeaf = (): void => {
    if (!first || value === null) return;
    if (value === null) onChange(first);
  };
  return (
    <fieldset className="composer-condition" aria-label={label}>
      <legend>{label}</legend>
      {value === null ? (
        <>
          <p className="small muted">Always true</p>
          {!readOnly && (
            <div className="composer-condition-actions">
              <button type="button" disabled={!first} onClick={() => addLeaf()}>
                Add condition
              </button>
              <button
                type="button"
                disabled={!first}
                onClick={() => onChange({ all: [first as ConditionLeaf] })}
              >
                Add all group
              </button>
              <button
                type="button"
                disabled={!first}
                onClick={() => onChange({ any: [first as ConditionLeaf] })}
              >
                Add any group
              </button>
            </div>
          )}
        </>
      ) : (
        <ExprEditor
          id={id}
          expr={value}
          depth={0}
          fields={fields}
          readOnly={readOnly}
          onChange={onChange}
          onRemove={() => onChange(null)}
          label={label}
        />
      )}
      {value !== null && (
        <p className="condition-preview small muted">Preview: {conditionText(value, fields)}</p>
      )}
      {errors.length > 0 && (
        <ul className="condition-errors" aria-live="polite">
          {errors.map((error, index) => (
            <li key={`${error.code}-${index}`}>{error.message}</li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}

function ExprEditor({
  id,
  expr,
  depth,
  fields,
  readOnly,
  onChange,
  onRemove,
  label,
}: {
  id: string;
  expr: ConditionExpr;
  depth: number;
  fields: readonly ConditionField[];
  readOnly: boolean;
  onChange: (value: ConditionExpr) => void;
  onRemove: () => void;
  label: string;
}) {
  if ('field' in expr) {
    return (
      <div className="composer-condition-leaf">
        <LeafEditor id={id} leaf={expr} fields={fields} readOnly={readOnly} onChange={onChange} />
        {!readOnly && (
          <div className="composer-condition-actions">
            <button type="button" aria-label={`Remove ${label}`} onClick={onRemove}>
              Remove
            </button>
            {depth < CONDITION_MAX_DEPTH && (
              <button type="button" onClick={() => onChange({ all: [expr] })}>
                Wrap in all
              </button>
            )}
            {depth < CONDITION_MAX_DEPTH && (
              <button type="button" onClick={() => onChange({ any: [expr] })}>
                Wrap in any
              </button>
            )}
            {depth < CONDITION_MAX_DEPTH && (
              <button type="button" onClick={() => onChange({ not: expr })}>
                Wrap in not
              </button>
            )}
          </div>
        )}
      </div>
    );
  }
  if ('not' in expr) {
    return (
      <fieldset className="composer-condition-group">
        <legend>Not</legend>
        <ExprEditor
          id={`${id}-not`}
          expr={expr.not}
          depth={depth + 1}
          fields={fields}
          readOnly={readOnly}
          onChange={(child) => onChange({ not: child })}
          onRemove={onRemove}
          label={`${label} not`}
        />
      </fieldset>
    );
  }
  const mode = 'all' in expr ? 'all' : 'any';
  const children = 'all' in expr ? expr.all : expr.any;
  const first = leafFor(fields[0]);
  const leaves = countLeaves(expr);
  const canAdd = depth < CONDITION_MAX_DEPTH && leaves < CONDITION_MAX_LEAVES;
  const replace = (index: number, child: ConditionExpr): void => {
    const next = [...children];
    next[index] = child;
    onChange(mode === 'all' ? ({ all: next } as ConditionAll) : ({ any: next } as ConditionAny));
  };
  const removeAt = (index: number): void => {
    const next = children.filter((_, at) => at !== index);
    const only = next[0];
    if (next.length === 0) {
      if (first) onChange(first);
      return;
    }
    if (next.length === 1 && only) {
      onChange(only);
      return;
    }
    onChange(mode === 'all' ? ({ all: next } as ConditionAll) : ({ any: next } as ConditionAny));
  };
  return (
    <fieldset className="composer-condition-group">
      <legend>{mode === 'all' ? 'All of' : 'Any of'}</legend>
      {!readOnly && (
        <div className="composer-condition-actions">
          <button
            type="button"
            disabled={!first || !canAdd}
            onClick={() =>
              first &&
              onChange(
                mode === 'all'
                  ? ({ all: [...children, first] } as ConditionAll)
                  : ({ any: [...children, first] } as ConditionAny),
              )
            }
          >
            Add condition
          </button>
          <button
            type="button"
            disabled={!first || !canAdd}
            onClick={() =>
              first &&
              onChange(
                mode === 'all'
                  ? ({ all: [...children, { any: [first] }] } as ConditionAll)
                  : ({ any: [...children, { all: [first] }] } as ConditionAny),
              )
            }
          >
            Add nested group
          </button>
          <button
            type="button"
            onClick={() =>
              onChange(
                mode === 'all'
                  ? ({ any: children } as ConditionAny)
                  : ({ all: children } as ConditionAll),
              )
            }
          >
            Use {mode === 'all' ? 'any' : 'all'}
          </button>
          <button type="button" aria-label={`Remove ${label}`} onClick={onRemove}>
            Remove group
          </button>
        </div>
      )}
      {children.map((child, index) => (
        <ExprEditor
          key={`${id}-child-${index}`}
          id={`${id}-child-${index}`}
          expr={child}
          depth={depth + 1}
          fields={fields}
          readOnly={readOnly}
          onChange={(next) => replace(index, next)}
          onRemove={() => removeAt(index)}
          label={`${label} child ${index + 1}`}
        />
      ))}
      {children.length >= CONDITION_MAX_LEAVES && (
        <p className="small muted">
          A condition may contain at most {CONDITION_MAX_LEAVES} fields.
        </p>
      )}
    </fieldset>
  );
}

function LeafEditor({
  id,
  leaf,
  fields,
  readOnly,
  onChange,
}: {
  id: string;
  leaf: ConditionLeaf;
  fields: readonly ConditionField[];
  readOnly: boolean;
  onChange: (value: ConditionExpr) => void;
}) {
  const field = fields.find((one) => one.key === leaf.field) ?? null;
  const operators = allowedOps(field);
  const effectiveOp = operators.includes(leaf.op) ? leaf.op : (operators[0] ?? leaf.op);
  const shownValue = Array.isArray(leaf.value) ? leaf.value.join(', ') : String(leaf.value);
  return (
    <>
      <label htmlFor={`${id}-field`}>Field</label>
      <select
        id={`${id}-field`}
        className="input"
        value={leaf.field}
        disabled={readOnly}
        onChange={(event) => {
          const nextField = fields.find((one) => one.key === event.target.value);
          const nextLeaf = leafFor(nextField);
          if (nextLeaf) onChange(nextLeaf);
        }}
      >
        {fields.map((one) => (
          <option key={one.key} value={one.key}>
            {one.label} ({one.key})
          </option>
        ))}
      </select>
      <label htmlFor={`${id}-op`}>Operator</label>
      <select
        id={`${id}-op`}
        className="input"
        value={effectiveOp}
        disabled={readOnly}
        onChange={(event) =>
          onChange({
            field: leaf.field,
            op: event.target.value as ConditionOperator,
            value:
              event.target.value === 'in' || event.target.value === 'not_in'
                ? []
                : field && event.target.value !== 'in' && event.target.value !== 'not_in'
                  ? literalOf(field, event.target.value as ConditionOperator, shownValue)
                  : leaf.value,
          })
        }
      >
        {operators.map((op) => (
          <option key={op} value={op}>
            {op}
          </option>
        ))}
      </select>
      <label htmlFor={`${id}-value`}>Value</label>
      {field?.type === 'enum' && leaf.op !== 'in' && leaf.op !== 'not_in' ? (
        <select
          id={`${id}-value`}
          className="input"
          value={shownValue}
          disabled={readOnly}
          onChange={(event) =>
            onChange({
              field: leaf.field,
              op: leaf.op,
              value: literalOf(field, leaf.op, event.target.value),
            })
          }
        >
          {(field.enumValues ?? []).map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      ) : field?.type === 'boolean' && leaf.op !== 'in' && leaf.op !== 'not_in' ? (
        <select
          id={`${id}-value`}
          className="input"
          value={shownValue}
          disabled={readOnly}
          onChange={(event) =>
            onChange({ field: leaf.field, op: leaf.op, value: event.target.value === 'true' })
          }
        >
          <option value="true">true</option>
          <option value="false">false</option>
        </select>
      ) : (
        <input
          id={`${id}-value`}
          className="input"
          type={
            field?.type === 'date' ? 'date' : field?.type === 'datetime' ? 'datetime-local' : 'text'
          }
          inputMode={field && NUMERIC_LITERAL.has(field.type) ? 'decimal' : undefined}
          value={shownValue}
          disabled={readOnly}
          placeholder={leaf.op === 'in' || leaf.op === 'not_in' ? 'value 1, value 2' : undefined}
          onChange={(event) => {
            if (!field) return;
            onChange({
              field: leaf.field,
              op: effectiveOp,
              value: literalOf(field, effectiveOp, event.target.value),
            });
          }}
        />
      )}
    </>
  );
}
