'use client';

import { CONDITION_OPERATORS, type ConditionExpr, type ConditionFieldOption } from '@bmi/shared';
import { validateCondition, type ConditionFieldRegistry } from '@bmi/shared';
import { useId } from 'react';
import { validatePlan, type ComposerPlan } from './model';

const defaultFor = (field: ConditionFieldOption | undefined): string | number | boolean => {
  if (!field) return '';
  if (field.type === 'boolean') return false;
  if (['integer', 'number', 'money'].includes(field.type)) return 0;
  if (field.type === 'enum') return field.enumValues?.[0] ?? '';
  return '';
};
const leafFor = (fields: readonly ConditionFieldOption[]): ConditionExpr => ({
  field: fields[0]?.key ?? '',
  op: 'eq',
  value: defaultFor(fields[0]),
});

function Builder({
  expr,
  fields,
  readOnly,
  onChange,
}: {
  expr: ConditionExpr;
  fields: readonly ConditionFieldOption[];
  readOnly: boolean;
  onChange: (expr: ConditionExpr) => void;
}) {
  const baseId = useId();
  if ('not' in expr) {
    return (
      <div className="condition-group">
        <div className="row">
          <b className="grow">Not</b>
          {!readOnly && (
            <button type="button" onClick={() => onChange(expr.not)}>
              Remove not
            </button>
          )}
        </div>
        <Builder
          expr={expr.not}
          fields={fields}
          readOnly={readOnly}
          onChange={(child) => onChange({ not: child })}
        />
      </div>
    );
  }
  if ('all' in expr || 'any' in expr) {
    const kind = 'all' in expr ? 'all' : 'any';
    const children = 'all' in expr ? expr.all : expr.any;
    return (
      <div className="condition-group">
        <div className="row">
          <b className="grow">{kind === 'all' ? 'Match all' : 'Match any'}</b>
          {!readOnly && (
            <button type="button" onClick={() => children[0] && onChange(children[0])}>
              Remove group
            </button>
          )}
        </div>
        {children.map((child, index) => (
          <div className="condition-child" key={index}>
            <Builder
              expr={child}
              fields={fields}
              readOnly={readOnly}
              onChange={(next) => {
                const updated = children.map((item, i) => (i === index ? next : item));
                onChange(kind === 'all' ? { all: updated } : { any: updated });
              }}
            />
            {!readOnly && children.length > 1 && (
              <button
                type="button"
                onClick={() =>
                  onChange(
                    kind === 'all'
                      ? { all: children.filter((_, i) => i !== index) }
                      : { any: children.filter((_, i) => i !== index) },
                  )
                }
              >
                Remove condition
              </button>
            )}
          </div>
        ))}
        {!readOnly && (
          <button
            type="button"
            onClick={() =>
              onChange(
                kind === 'all'
                  ? { all: [...children, leafFor(fields)] }
                  : { any: [...children, leafFor(fields)] },
              )
            }
          >
            Add condition
          </button>
        )}
      </div>
    );
  }
  const field = fields.find((item) => item.key === expr.field);
  const updateValue = (raw: string) => {
    let value: string | number | boolean = raw;
    if (field?.type === 'boolean') value = raw === 'true';
    else if (field && ['integer', 'number', 'money'].includes(field.type))
      value = raw === '' ? 0 : Number(raw);
    onChange({ ...expr, value });
  };
  const value = Array.isArray(expr.value) ? expr.value.join(',') : String(expr.value ?? '');
  return (
    <div className="condition-leaf grid">
      <div className="field">
        <label htmlFor={`${baseId}-field`}>Condition field</label>
        <select
          id={`${baseId}-field`}
          className="input"
          value={expr.field}
          disabled={readOnly}
          onChange={(event) => {
            const nextField = fields.find((item) => item.key === event.target.value);
            onChange({ field: event.target.value, op: 'eq', value: defaultFor(nextField) });
          }}
        >
          {fields.map((item) => (
            <option key={item.key} value={item.key}>
              {item.label}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor={`${baseId}-op`}>Operator</label>
        <select
          id={`${baseId}-op`}
          className="input"
          value={expr.op}
          disabled={readOnly}
          onChange={(event) => onChange({ ...expr, op: event.target.value as typeof expr.op })}
        >
          {CONDITION_OPERATORS.map((op) => (
            <option key={op} value={op}>
              {op.replace('_', ' ')}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor={`${baseId}-value`}>Value</label>
        {field?.type === 'enum' ? (
          <select
            id={`${baseId}-value`}
            className="input"
            value={String(expr.value)}
            disabled={readOnly}
            onChange={(event) => updateValue(event.target.value)}
          >
            {(field.enumValues ?? []).map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        ) : field?.type === 'boolean' ? (
          <select
            id={`${baseId}-value`}
            className="input"
            value={String(expr.value)}
            disabled={readOnly}
            onChange={(event) => updateValue(event.target.value)}
          >
            <option value="false">No</option>
            <option value="true">Yes</option>
          </select>
        ) : (
          <input
            id={`${baseId}-value`}
            className="input"
            type={field && ['integer', 'number', 'money'].includes(field.type) ? 'number' : 'text'}
            value={value}
            disabled={readOnly}
            onChange={(event) => updateValue(event.target.value)}
          />
        )}
      </div>
    </div>
  );
}

/** TASK-319 Task 6: recursive typed builder; only supplied catalogue fields can be selected. */
export function ConditionEditor({
  plan,
  edgeKey,
  catalogue,
  readOnly,
  onChange,
  onClose,
}: {
  plan: ComposerPlan;
  edgeKey: string | null;
  catalogue: readonly ConditionFieldOption[];
  readOnly: boolean;
  onChange: (plan: ComposerPlan) => void;
  onClose: () => void;
}) {
  const edge = plan.edges.find((item) => item.key === edgeKey);
  if (!edge) return null;
  const setCondition = (condition: ConditionExpr | null) =>
    onChange({
      ...plan,
      edges: plan.edges.map((item) => (item.key === edge.key ? { ...item, condition } : item)),
    });
  const registry: ConditionFieldRegistry = {
    list: () => catalogue.map((field) => ({ ...field })),
    resolve: (key) => catalogue.find((field) => field.key === key),
  };
  const conditionErrors = edge.condition
    ? validateCondition(edge.condition, registry).map((violation) => violation.message)
    : [];
  const planErrors = validatePlan(plan, catalogue).messagesByEdge[edge.key] ?? [];
  const messages = [...new Set([...conditionErrors, ...planErrors])];
  return (
    <div className="overlay-backdrop">
      <section
        className="condition-editor-overlay card white"
        role="dialog"
        aria-modal="true"
        aria-labelledby="condition-editor-title"
      >
        <header className="row">
          <h3 id="condition-editor-title" className="grow">
            Condition for {edge.from} → {edge.to}
          </h3>
          <button type="button" aria-label="Close condition editor" onClick={onClose}>
            Close
          </button>
        </header>
        {edge.condition === null && (
          <div>
            <p className="small muted">This arrow is always taken when there is no condition.</p>
            {!readOnly && (
              <button
                type="button"
                onClick={() => setCondition(leafFor(catalogue))}
                disabled={catalogue.length === 0}
              >
                Add condition
              </button>
            )}
          </div>
        )}
        {edge.condition !== null &&
          (() => {
            const current = edge.condition;
            return (
              <>
                <Builder
                  expr={current}
                  fields={catalogue}
                  readOnly={readOnly}
                  onChange={(next) => setCondition(next)}
                />
                {!readOnly && (
                  <div className="row">
                    <button type="button" onClick={() => setCondition({ all: [current] })}>
                      Group all
                    </button>
                    <button type="button" onClick={() => setCondition({ any: [current] })}>
                      Group any
                    </button>
                    <button type="button" onClick={() => setCondition({ not: current })}>
                      Negate
                    </button>
                    <button type="button" onClick={() => setCondition(null)}>
                      Remove condition
                    </button>
                  </div>
                )}
              </>
            );
          })()}
        {messages.length > 0 && (
          <ul role="alert">
            {messages.map((message) => (
              <li key={message}>{message}</li>
            ))}
          </ul>
        )}
        <footer className="row">
          <span className="grow" />
          <button type="button" onClick={onClose}>
            Done
          </button>
        </footer>
      </section>
    </div>
  );
}
