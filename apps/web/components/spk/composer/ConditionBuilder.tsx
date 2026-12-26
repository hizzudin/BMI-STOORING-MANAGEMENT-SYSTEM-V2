'use client';

import {
  CONDITION_OPERATORS,
  ORDERED_CONDITION_TYPES,
  type ConditionExpr,
  type ConditionField,
  type ConditionLeaf,
  type ConditionLiteral,
  type ConditionOperator,
} from '@bmi/shared';
import { useId } from 'react';

const NUMERIC_LITERAL = new Set(['integer', 'number']);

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

/**
 * TASK-319/REQ-SPK-022: a typed, structured condition only. There is no script or free-form
 * expression input; an empty field means the branch is always true.
 */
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
  const leaf: ConditionLeaf | null =
    value !== null && 'field' in value && 'op' in value && 'value' in value
      ? (value as ConditionLeaf)
      : null;
  const field = fields.find((one) => one.key === leaf?.field) ?? null;
  const operators = field
    ? CONDITION_OPERATORS.filter(
        (op) =>
          ['eq', 'ne', 'in', 'not_in'].includes(op) || ORDERED_CONDITION_TYPES.includes(field.type),
      )
    : CONDITION_OPERATORS;
  const shownValue = leaf
    ? Array.isArray(leaf.value)
      ? leaf.value.join(', ')
      : String(leaf.value)
    : '';

  const chooseField = (key: string) => {
    const nextField = fields.find((one) => one.key === key);
    if (!nextField) return onChange(null);
    const firstOp = CONDITION_OPERATORS.find(
      (op) =>
        ['eq', 'ne', 'in', 'not_in'].includes(op) ||
        ORDERED_CONDITION_TYPES.includes(nextField.type),
    ) as ConditionOperator;
    const raw = nextField.enumValues?.[0] ?? '';
    onChange({
      field: nextField.key,
      op: firstOp,
      value: literalOf(nextField, firstOp, raw),
    });
  };

  return (
    <fieldset className="composer-condition" aria-label={label}>
      <legend>{label}</legend>
      <label htmlFor={`${id}-field`}>Field</label>
      <select
        id={`${id}-field`}
        className="input"
        value={leaf?.field ?? ''}
        disabled={readOnly}
        onChange={(event) => chooseField(event.target.value)}
      >
        <option value="">Always true</option>
        {fields.map((one) => (
          <option key={one.key} value={one.key}>
            {one.label} ({one.key})
          </option>
        ))}
      </select>
      {leaf && field ? (
        <>
          <label htmlFor={`${id}-op`}>Operator</label>
          <select
            id={`${id}-op`}
            className="input"
            value={leaf.op}
            disabled={readOnly}
            onChange={(event) =>
              onChange({
                field: leaf.field,
                op: event.target.value as ConditionOperator,
                value:
                  event.target.value === 'in' || event.target.value === 'not_in' ? [] : leaf.value,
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
          {field.type === 'enum' ? (
            leaf.op === 'in' || leaf.op === 'not_in' ? (
              <input
                id={`${id}-value`}
                className="input"
                value={shownValue}
                disabled={readOnly}
                placeholder={field.enumValues?.join(', ')}
                onChange={(event) =>
                  onChange({
                    field: leaf.field,
                    op: leaf.op,
                    value: literalOf(field, leaf.op, event.target.value),
                  })
                }
              />
            ) : (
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
            )
          ) : field.type === 'boolean' && leaf.op !== 'in' && leaf.op !== 'not_in' ? (
            <select
              id={`${id}-value`}
              className="input"
              value={shownValue}
              disabled={readOnly}
              onChange={(event) =>
                onChange({
                  field: leaf.field,
                  op: leaf.op,
                  value: event.target.value === 'true',
                })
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
                field.type === 'date'
                  ? 'date'
                  : field.type === 'datetime'
                    ? 'datetime-local'
                    : 'text'
              }
              inputMode={NUMERIC_LITERAL.has(field.type) ? 'decimal' : undefined}
              value={shownValue}
              disabled={readOnly}
              placeholder={
                leaf.op === 'in' || leaf.op === 'not_in' ? 'value 1, value 2' : undefined
              }
              onChange={(event) =>
                onChange({
                  field: leaf.field,
                  op: leaf.op,
                  value: literalOf(field, leaf.op, event.target.value),
                })
              }
            />
          )}
        </>
      ) : (
        <p className="small muted">Always true</p>
      )}
    </fieldset>
  );
}
