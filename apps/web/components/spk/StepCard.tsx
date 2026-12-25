'use client';

import {
  VERIFIER_ROLES,
  type ComposerModule,
  type ComposerStep,
  type Field,
  type StepValue,
} from '@bmi/shared';
import { useId, useState, type DragEvent } from 'react';
import { roleLabel } from '../access/UsersRoles';
import { Icon } from '../kit/Icon';
import { StatusPill } from '../kit/StatusPill';
import { ModuleIcon } from '../kit/ModuleIcon';

type Values = Record<string, StepValue>;

/** A blank value is no value: the key leaves the step (DEC-160, values are dropped when blank). */
const withValue = (values: Values, key: string, value: StepValue | null): Values => {
  const rest = Object.fromEntries(Object.entries(values).filter(([k]) => k !== key));
  return value === null ? rest : { ...rest, [key]: value };
};

/** "12,5" and "12.5" are both 12.5 (Indonesian decimals); text that is no number stays text. */
const numberFrom = (text: string): StepValue | null => {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const value = Number(trimmed.replace(',', '.'));
  return Number.isFinite(value) ? value : trimmed;
};

function NumberField({
  id,
  value,
  disabled,
  required,
  onChange,
}: {
  id: string;
  value: StepValue | undefined;
  disabled: boolean;
  required: boolean;
  onChange: (value: StepValue | null) => void;
}) {
  const [text, setText] = useState(value === undefined ? '' : String(value));
  return (
    <input
      id={id}
      className="input"
      inputMode="decimal"
      value={text}
      disabled={disabled}
      aria-required={required}
      onChange={(event) => {
        setText(event.target.value);
        onChange(numberFrom(event.target.value));
      }}
    />
  );
}

/** One free field of the step options or of its creation section, by its type (DEC-159). */
function StepField({
  field,
  value,
  disabled,
  onChange,
}: {
  field: Field;
  value: StepValue | undefined;
  disabled: boolean;
  onChange: (value: StepValue | null) => void;
}) {
  const id = useId();
  if (field.type === 'boolean') {
    return (
      <div className="field">
        <label className="row" htmlFor={id}>
          <input
            id={id}
            type="checkbox"
            checked={value === true}
            disabled={disabled}
            onChange={(event) => onChange(event.target.checked ? true : null)}
          />
          {field.label}
        </label>
      </div>
    );
  }
  return (
    <div className="field">
      <label htmlFor={id}>{field.label}</label>
      {field.type === 'number' ? (
        <NumberField
          id={id}
          value={value}
          disabled={disabled}
          required={field.required}
          onChange={onChange}
        />
      ) : field.type === 'select' ? (
        <select
          id={id}
          className="input"
          value={value === undefined ? '' : String(value)}
          disabled={disabled}
          aria-required={field.required}
          onChange={(event) => onChange(event.target.value === '' ? null : event.target.value)}
        >
          <option value="">Choose</option>
          {(field.options ?? []).map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      ) : (
        <input
          id={id}
          className="input"
          value={value === undefined ? '' : String(value)}
          maxLength={2000}
          disabled={disabled}
          aria-required={field.required}
          onChange={(event) => onChange(event.target.value === '' ? null : event.target.value)}
        />
      )}
    </div>
  );
}

/**
 * TASK-207 (REQ-SPK-017, REQ-REG-001, AC-REG-004): one step of the list and, under it, its
 * details from the module row: executor roles, verifier, Optional, and the row's free fields.
 */
export function StepCard({
  stepKey,
  step,
  module,
  number,
  count,
  readOnly,
  onChange,
  onMove,
  onRemove,
  onDragStart,
  onDragEnd,
  dragged = false,
  landed = false,
  onLanded,
  hideOptional = false,
}: {
  stepKey: string;
  step: ComposerStep;
  module: ComposerModule | undefined;
  number: number;
  count: number;
  readOnly: boolean;
  onChange: (step: ComposerStep) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
  onDragStart: (event: DragEvent) => void;
  onDragEnd: () => void;
  /** DEC-161: this card is being dragged; it just landed (settle animation, then onLanded). */
  dragged?: boolean;
  landed?: boolean;
  onLanded?: () => void;
  /** TASK-319 DEC-201: Optional is not offered on a shared step. */
  hideOptional?: boolean;
}) {
  const verifierId = useId();
  const optionalId = useId();
  const name = module?.name ?? step.module;
  // The module's roles in its own order; a saved role the row no longer lists still shows.
  const roles = [
    ...(module?.executorRoles ?? []),
    ...step.executorRoles.filter((role) => !module?.executorRoles.includes(role)),
  ];
  const toggleRole = (role: ComposerStep['executorRoles'][number]) => {
    const on = step.executorRoles.includes(role);
    const next = on ? step.executorRoles.filter((r) => r !== role) : [...step.executorRoles, role];
    onChange({ ...step, executorRoles: roles.filter((r) => next.includes(r)) });
  };
  const optionFields = module?.configSchema?.fields ?? [];
  const detailFields = module?.creationSchema?.fields ?? [];

  return (
    <div
      role="listitem"
      className={['step-item', dragged && 'is-dragging', landed && 'is-new']
        .filter(Boolean)
        .join(' ')}
      data-step-key={stepKey}
      onAnimationEnd={landed ? onLanded : undefined}
    >
      {/* DEC-161: the whole summary row drags; the details below stay for typing. */}
      <div
        className="stepcard"
        data-testid="step-row"
        draggable={readOnly ? undefined : 'true'}
        onDragStart={readOnly ? undefined : onDragStart}
        onDragEnd={readOnly ? undefined : onDragEnd}
      >
        {!readOnly && (
          <span
            className="small muted drag-handle"
            title="Drag to move"
            data-testid="drag-handle"
            aria-hidden="true"
          >
            <Icon name="grip" />
          </span>
        )}
        <span className="num">{number}</span>
        <ModuleIcon icon={module?.icon ?? null} />
        <div className="grow">
          <h4 className="step-name" tabIndex={-1} data-testid="step-name">
            {name}
          </h4>
        </div>
        {/* DEC-159 (4): the summary row names the chosen executor roles, as on the artboard. */}
        <span className="step-role-pills" data-testid="step-roles">
          {step.executorRoles.map((role) => (
            <StatusPill key={role} tone="info">
              {roleLabel(role)}
            </StatusPill>
          ))}
        </span>
        {!readOnly && (
          <>
            <button
              type="button"
              className="icon-btn"
              aria-label="Move step up"
              title="Move step up"
              disabled={number === 1}
              onClick={() => onMove(-1)}
            >
              <Icon name="up" />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label="Move step down"
              title="Move step down"
              disabled={number === count}
              onClick={() => onMove(1)}
            >
              <Icon name="down" />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label="Remove step"
              title="Remove step"
              onClick={onRemove}
            >
              <Icon name="close" />
            </button>
          </>
        )}
      </div>
      <div className="card white step-details">
        {/* S8: the executor roles are a fieldset of checkboxes. */}
        <fieldset className="step-roles">
          <legend className="small muted">Executor roles</legend>
          {roles.map((role) => (
            <label key={role} className="check flat">
              <input
                type="checkbox"
                checked={step.executorRoles.includes(role)}
                disabled={readOnly}
                onChange={() => toggleRole(role)}
              />
              {roleLabel(role)}
            </label>
          ))}
        </fieldset>
        <div className="grid ge step-fields">
          <div className="field">
            <label htmlFor={verifierId}>Verified by</label>
            <select
              id={verifierId}
              className="input"
              value={step.verifierRole}
              disabled={readOnly}
              onChange={(event) =>
                onChange({
                  ...step,
                  verifierRole: event.target.value as ComposerStep['verifierRole'],
                })
              }
            >
              {VERIFIER_ROLES.map((role) => (
                <option key={role} value={role}>
                  {roleLabel(role)}
                </option>
              ))}
            </select>
          </div>
          {optionFields.map((field) => (
            <StepField
              key={`o:${field.key}`}
              field={field}
              value={step.options[field.key]}
              disabled={readOnly}
              onChange={(value) =>
                onChange({ ...step, options: withValue(step.options, field.key, value) })
              }
            />
          ))}
          {detailFields.map((field) => (
            <StepField
              key={`d:${field.key}`}
              field={field}
              value={step.details[field.key]}
              disabled={readOnly}
              onChange={(value) =>
                onChange({ ...step, details: withValue(step.details, field.key, value) })
              }
            />
          ))}
        </div>
        {!hideOptional && (
          <div className="field">
            <label className="row" htmlFor={optionalId}>
              <input
                id={optionalId}
                type="checkbox"
                checked={step.isOptional}
                disabled={readOnly}
                onChange={(event) => onChange({ ...step, isOptional: event.target.checked })}
              />
              Optional
            </label>
          </div>
        )}
      </div>
    </div>
  );
}
